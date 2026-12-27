import {
  applyStatus,
  type ContentBundle,
  createInitialState,
  type GameEvent,
  type GameState,
  startCombat,
} from '@luprodo/rules';
import type { BattleConfig } from '../battle/config';
import { type BattleSession, type BattleSessionOptions, buildBattleScenario } from '../battle/scenarioBuilder';
import { matchSide } from '../control';
import { relicKey, selectedRelics } from '../creator/builder';
import { createSession } from '../session';
import type { GameSession } from '../types';
import { applyTowerRelics, BOON_MODIFIERS, restoreTowerHero } from './towerBoons';
import { generateTowerFloor, TOWER_LAWS } from './towerFloors';
import { POTION, type TowerRunState } from './towerRun';

export function buildFloorBattleConfig(run: TowerRunState, content: ContentBundle): BattleConfig {
  if (run.phase !== 'ready') throw new Error('tower.notReady');
  const { arena, seed, foes } = generateTowerFloor(run, content);
  return {
    arenaId: arena.id,
    preset: arena.defaultAtmosphere,
    mode: 'pve',
    localPlayerId: 'p1',
    seed,
    alpha: run.party.map((h) => ({
      slotId: h.slotId,
      team: 'alpha',
      controller: 'p1',
      source: { kind: 'custom', draft: structuredClone(h.draft) },
    })),
    beta: foes.map((foe, i) => ({
      slotId: `guard_${i}`,
      team: 'beta',
      controller: 'ai',
      source: { kind: 'template', templateId: foe.templateId },
    })),
  };
}

/** BattleConfig has no current HP, resources or pre-initiative hook. Keep its validated map,
 * appearances and templates, but start a clean state so only the real initiative consumes resources. */
export function createTowerBattleSession(
  run: TowerRunState,
  bundle: ContentBundle,
  opts: Omit<BattleSessionOptions, 'transport'> = {},
): BattleSession {
  const config = buildFloorBattleConfig(run, bundle);
  const { content, map, appearances, state: preview } = buildBattleScenario(config, opts.packs);
  const scenario = content.scenarios[preview.scenarioId ?? ''];
  if (!scenario) throw new Error('tower.noScenario');
  const state = createInitialState({ content, map, scenario, seed: config.seed });
  const events: GameEvent[] = [];
  const modifiers = run.boons.flatMap((id) => BOON_MODIFIERS[id] ?? []);
  if (modifiers.length) {
    const id = 'towerRelics';
    content.features = {
      ...content.features,
      [id]: {
        id,
        source: 'tower',
        license: 'project',
        origin: 'item',
        name: id,
        description: id,
        modifiers: structuredClone(modifiers),
        hidden: true,
      },
    };
    content.loc.ru[id] = 'Реликвии Академии';
    content.loc.en[id] = 'Academy relics';
  }
  for (const hero of run.party) {
    const actor = state.entities[hero.slotId];
    restoreTowerHero(actor, hero);
    applyTowerRelics(actor, run.boons);
    for (const id of actor.inventory) {
      const item = state.items[id];
      if (item && Object.hasOwn(hero.charges, item.defId)) item.charges = hero.charges[item.defId];
    }
    if (modifiers.length) actor.features.push('towerRelics');
    if (run.boons.includes('blessing'))
      applyStatus(state, actor.id, 'bless', { duration: { rounds: 3 } }, content, events);
  }
  const { healthFactor, law } = generateTowerFloor(run, bundle);
  content.features = {
    ...content.features,
    towerLaw: {
      id: 'towerLaw',
      source: 'tower',
      license: 'project',
      origin: 'monster',
      name: 'towerLaw',
      description: 'towerLaw',
      modifiers: structuredClone(TOWER_LAWS[law]),
      hidden: true,
    },
  };
  content.loc.ru.towerLaw = 'Закон этажа';
  content.loc.en.towerLaw = 'Floor law';
  for (const slot of config.beta) {
    const enemy = state.entities[slot.slotId];
    if (!enemy) throw new Error('tower.noEnemy');
    if (law !== 'sovereign' || slot === config.beta[0]) enemy.features.push('towerLaw');
    enemy.hp.max = enemy.hp.current = Math.max(1, Math.round(enemy.hp.max * healthFactor));
  }
  startCombat(state, { participants: [...config.alpha, ...config.beta].map((s) => s.slotId) }, content, events, map);
  const session = createSession({
    ...opts,
    content,
    saveState: state,
    initialEvents: events,
    localPlayerId: config.localPlayerId,
  });
  return Object.assign(session, { config, appearances });
}

export interface TowerBattleResult {
  state: Readonly<GameState>;
  result: 'victory' | 'defeat' | 'fled';
  turns: number;
}
export function towerBattleResult(session: GameSession): TowerBattleResult | undefined {
  const events = session.debug.events();
  const end = events.find((e) => e.t === 'combatEnded');
  if (end?.t !== 'combatEnded') return;
  return { state: session.getState(), result: end.result, turns: events.filter((e) => e.t === 'turnStarted').length };
}

export function applyTowerPostBattle(run: TowerRunState, battle: TowerBattleResult): TowerRunState {
  const { state, result, turns } = battle;
  if (
    run.phase !== 'ready' ||
    state.rng.seed !== `${run.seed}:spire:${run.floor}` ||
    !Number.isSafeInteger(turns) ||
    turns < 0
  )
    throw new Error('tower.invalidResult');
  const next = structuredClone(run);
  let survivors = 0;
  for (const hero of next.party) {
    const actor = state.entities[hero.slotId];
    if (!actor || matchSide(actor).faction !== 'party') throw new Error('tower.noHero');
    if (actor.hp.current > 0 && actor.life.state === 'alive' && !actor.fled) survivors++;
    hero.hp = Math.min(hero.maxHp, actor.hp.current);
    hero.resources = structuredClone(actor.resources);
    hero.usage = Object.fromEntries(
      Object.entries(actor.usage ?? {}).filter(([key]) => /^(shortRest|longRest)\|/.test(key)),
    );
    hero.hitDiceSpent = actor.classes[0]?.hitDiceSpent ?? 0;
    // A custom character can bring charged items and single-use potions outside the ordinary bag.
    const inventory = actor.inventory.flatMap((id) => state.items[id] ?? []);
    hero.charges = {};
    if (hero.draft.magicItems) {
      hero.draft.magicItems = selectedRelics(hero.draft.magicItems).flatMap((relic) => {
        const item = inventory.find((entry) => entry.defId === relicKey(relic.id));
        if (relic.consumable && (!item || item.charges === 0)) return [];
        if (item?.charges !== undefined) hero.charges[item.defId] = item.charges;
        return [relic.id];
      });
    }
    // Resolve inventory instances back to definitions, never carry arena-local item IDs.
    hero.draft.consumables = actor.inventory
      .flatMap((id) => {
        const def = state.items[id]?.defId;
        return def && (def === POTION || hero.draft.consumables.includes(def)) ? [def] : [];
      })
      .slice(0, 20);
  }
  next.turns += turns;
  if (result !== 'victory' || !survivors || (run.difficulty === 'iron' && survivors < run.party.length)) {
    next.phase = 'fallen';
    return next;
  }
  const multiplier = { normal: 1, trial: 1.35, iron: 1.75 }[run.difficulty];
  const health = next.party.reduce((sum, h) => sum + h.hp / h.maxHp, 0) / next.party.length;
  next.score += Math.round(
    (run.floor * 100 + 100 * health + Math.max(0, 100 - turns * 2) + (run.floor % 7 === 0 ? 500 : 0)) * multiplier,
  );
  for (const hero of next.party) {
    // Survivors carry the wounded back to the shrine. Iron requires every hero to stand.
    hero.hp = Math.min(hero.maxHp, Math.max(1, hero.hp) + run.boons.filter((id) => id === 'valor').length * 5);
  }
  next.phase = next.floor === 7 ? 'summit' : 'boon';
  return next;
}
