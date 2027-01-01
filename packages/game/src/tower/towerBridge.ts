import { loadBundle } from '@luprodo/content';
import {
  applyStatus,
  type ContentBundle,
  compileMap,
  createInitialState,
  type GameEvent,
  type GameState,
  startCombat,
} from '@luprodo/rules';
import { type BattleConfig, validateBattleConfig } from '../battle/config';
import type { BattleSession, BattleSessionOptions } from '../battle/scenarioBuilder';
import { matchSide, ownsCommand } from '../control';
import { inferOutfitStyle } from '../creator/appearance';
import { buildCreatureTemplate, MAGIC_ITEM_OPTIONS, relicKey, selectedRelics } from '../creator/builder';
import { relicId } from '../creator/magicItems';
import { createSession } from '../session';
import type { GameSession } from '../types';
import { AWAKEN, installSpireCurios, spireItems } from './spireCurios';
import { spireScenario } from './spireGenerator';
import { applyTowerRelics, BOON_MODIFIERS, restoreTowerHero, syncTowerConsequences } from './towerBoons';
import { generateTowerFloor, TOWER_LAWS } from './towerFloors';
import { POTION, type TowerRunState } from './towerRun';

export function buildFloorBattleConfig(run: TowerRunState, content: ContentBundle): BattleConfig {
  if (run.phase !== 'ready') throw new Error('tower.notReady');
  return configFor(run, generateTowerFloor(run, content));
}
function configFor(
  run: TowerRunState,
  { arena, seed, foes, spireMap }: ReturnType<typeof generateTowerFloor>,
): BattleConfig {
  return {
    arenaId: arena.id,
    preset: arena.defaultAtmosphere,
    field: { weather: spireMap.field?.weather, lair: !!spireMap.field?.lair },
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

/** The simulator only accepts pack maps or the editor namespace. Tower maps and their
 * slot templates belong to this session alone; initiative must follow restoration. */
export function createTowerBattleSession(
  run: TowerRunState,
  bundle: ContentBundle,
  opts: Omit<BattleSessionOptions, 'transport'> & { scout?: boolean } = {},
): BattleSession {
  if (run.phase !== 'ready') throw new Error('tower.notReady');
  const base = opts.packs ? loadBundle(opts.packs) : bundle;
  const floor = generateTowerFloor(run, base);
  const config = configFor(run, floor);
  const { spireMap: def, healthFactor, law } = floor;
  const content: ContentBundle = {
    ...spireItems(base),
    maps: { ...base.maps, [def.id]: def },
    creatures: { ...base.creatures },
    scenarios: { ...base.scenarios },
  };
  if (!validateBattleConfig(config, content).ok) throw new Error('tower.invalidConfig');
  const appearances: BattleSession['appearances'] = {};
  for (const [index, slot] of [...config.alpha, ...config.beta].entries()) {
    const spawn = def.spawns[index];
    if (!spawn || spawn.id !== slot.slotId) throw new Error('tower.noSpawn');
    const id = `battle:${slot.slotId}`;
    if (slot.source.kind === 'custom') {
      const { draft } = slot.source;
      const name = `battle.${slot.slotId}.name`;
      content.loc.ru[name] = content.loc.en[name] = draft.name;
      appearances[slot.slotId] = {
        ...draft.appearance,
        speciesId: draft.speciesId,
        outfitStyle: inferOutfitStyle({ bodyItemId: draft.equipment.body, classId: draft.classId, content }),
      };
      content.creatures[id] = {
        ...buildCreatureTemplate(draft, content),
        id,
        name,
        portrait: draft.appearance.portraitId,
      };
    } else {
      const template = content.creatures[slot.source.templateId];
      if (!template) throw new Error('tower.noEnemy');
      const empowered = law !== 'sovereign' || slot === config.beta[0];
      content.creatures[id] = {
        ...template,
        id,
        tags: [`sourceTemplate:${template.id}`, ...(template.tags ?? [])],
        hp: { ...template.hp, max: Math.max(1, Math.round(template.hp.max * healthFactor)) },
        features: [...(template.features ?? []), ...(empowered ? ['towerLaw'] : [])],
      };
      if (opts.scout) spawn.hidden = true;
    }
    spawn.entityTemplate = id;
  }
  installSpireCurios(content, def, floor.biome);
  const scenario = spireScenario(def);
  content.scenarios[scenario.id] = scenario;
  const map = compileMap(def);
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
      if (!item) continue;
      const charge = hero.charges[relicId(item.defId)] ?? hero.charges[item.defId];
      if (charge !== undefined) item.charges = charge;
    }
    if (modifiers.length) actor.features.push('towerRelics');
    if (run.boons.includes('blessing'))
      applyStatus(state, actor.id, 'bless', { duration: { rounds: 3 } }, content, events);
  }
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
  const field = def.field;
  const devices = field?.devices ?? [];
  if (opts.scout && field) field.devices = [];
  else
    startCombat(
      state,
      { participants: def.spawns.map((s) => s.id), field: scenario.encounters[AWAKEN]?.field },
      content,
      events,
      map,
    );
  const session = createSession({
    ...opts,
    content,
    saveState: state,
    initialEvents: events,
    localPlayerId: opts.scout ? undefined : config.localPlayerId,
  });
  // compileMap has a static list of built-in cover caps; apply runtime PropDef caps to this map only.
  const capCover = () => {
    for (const b of session.map.blockers) {
      if (!b.propId) continue;
      const kind = def.props.find((p) => p.id === b.propId)?.kind;
      const cover = kind && content.props?.[kind]?.cover;
      if (cover) b.cover = cover;
    }
  };
  capCover();
  session.subscribe(capCover);
  if (opts.scout && field) {
    // In exploration the standard device preview rejects every use before dispatch. Present
    // plain handles until the seal is crossed, then hand them back to the field engine.
    const send = session.send;
    session.send = (cmd) => {
      const s = session.getState();
      if (s.mode === 'dialogue' && (cmd.t === 'dialogueChoose' || cmd.t === 'dialogueContinue')) return send(cmd);
      if (!ownsCommand(s, cmd, 'p1') && !(s.mode === 'exploration' && cmd.t === 'setGroups'))
        return { ok: false, reasons: [{ code: 'notYourTurn' }] };
      if (s.mode === 'exploration') {
        if (cmd.t === 'interact' && cmd.verb === 'use' && 'prop' in cmd.target) {
          const encounter = cmd.target.prop;
          if (devices.some((d) => d.prop === encounter))
            return send({ t: 'continueEncounter', actor: cmd.actor, encounter });
        }
        if (cmd.t === 'triggerZone' && cmd.zoneId === AWAKEN) {
          field.devices = devices;
          const result = send(cmd);
          if (!result.ok) field.devices = [];
          return result;
        }
      }
      return send(cmd);
    };
  }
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
    syncTowerConsequences(hero, actor);
    hero.resources = structuredClone(actor.resources);
    hero.usage = Object.fromEntries(
      Object.entries(actor.usage ?? {}).filter(([key]) => /^(shortRest|longRest)\|/.test(key)),
    );
    hero.hitDiceSpent = actor.classes[0]?.hitDiceSpent ?? 0;
    // A custom character can bring charged items and single-use potions outside the ordinary bag.
    const inventory = actor.inventory.flatMap((id) => state.items[id] ?? []);
    hero.charges = {};
    const equipment = selectedRelics(hero.draft.magicItems).filter((item) => !item.consumable);
    for (const relic of equipment) {
      const item = inventory.find((entry) => relicId(entry.defId) === relicKey(relic.id));
      if (item?.charges !== undefined) hero.charges[relicKey(relic.id)] = item.charges;
    }
    // One instance per remaining potion or scroll, including loot and transfers. Never restore spent copies.
    const consumables = inventory.flatMap((item) => {
      if (item.charges === 0) return [];
      const relic = MAGIC_ITEM_OPTIONS.find((r) => r.consumable && relicKey(r.id) === item.defId);
      return relic ? [relic.id] : [];
    });
    if (hero.draft.magicItems || consumables.length)
      hero.draft.magicItems = [...equipment.map((r) => r.id), ...consumables].slice(0, MAGIC_ITEM_OPTIONS.length);
    // Resolve inventory instances back to definitions, never carry arena-local item IDs.
    hero.draft.consumables = inventory
      .map((item) => item.defId)
      .filter((id) => id === POTION || hero.draft.consumables.includes(id))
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
