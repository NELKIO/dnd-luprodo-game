import {
  type ContentBundle,
  type Creature,
  compileMap,
  createInitialState,
  createRng,
  MAX_CHARACTER_LEVEL,
  type Modifier,
  nextU32,
  rest,
} from '@luprodo/rules';
import { buildCreatureTemplate, MAGIC_ITEM_OPTIONS } from '../creator/builder';
import { advanceTowerHero, ascentLevel, POTION, type TowerHero, type TowerRunState, towerContent } from './towerRun';

export const TOWER_BOONS = {
  heart: 'common',
  ward: 'common',
  dawn: 'common',
  elixir: 'common',
  panacea: 'rare',
  boots: 'common',
  blade: 'rare',
  aegis: 'rare',
  ember: 'common',
  winter: 'common',
  stars: 'rare',
  focus: 'common',
  oath: 'rare',
  recovery: 'rare',
  valor: 'common',
  spring: 'rare',
  phoenix: 'legendary',
  wisdom: 'rare',
  crown: 'legendary',
  blessing: 'legendary',
  bastion: 'legendary',
} as const;
export type TowerBoonId = keyof typeof TOWER_BOONS;
export type ShrineChoice = 'rest' | 'brew' | 'ritual';
export const BOON_MODIFIERS: Partial<Record<TowerBoonId, Modifier[]>> = {
  dawn: [{ m: 'rollBonus', on: { roll: 'initiative' }, value: 4 }],
  boots: [{ m: 'speed', add: { m: 3 } }],
  blade: [{ m: 'damageBonus', on: { attack: 'weapon' }, value: 2 }],
  aegis: [{ m: 'ac', add: 1 }],
  ember: [{ m: 'resistance', types: ['fire', 'lightning'], level: 'resist' }],
  winter: [{ m: 'resistance', types: ['cold', 'acid'], level: 'resist' }],
  stars: [{ m: 'damageBonus', on: { attack: 'spell' }, value: 3 }],
  focus: [{ m: 'rollMode', on: { roll: 'concentration' }, mode: 'advantage' }],
  oath: [{ m: 'rollBonus', on: { roll: 'save' }, value: 2 }],
  bastion: [{ m: 'ac', add: 2 }],
};

function missingSlots(hero: TowerHero) {
  const pool = hero.resources.spellSlot;
  return !!pool && pool.current < pool.max;
}
function restoreSlots(resources: Creature['resources'], count: number) {
  const pool = resources.spellSlot;
  if (!pool?.byLevel || !pool.byLevelMax) return;
  for (let i = pool.byLevelMax.length - 1; i >= 0 && count > 0; i--) {
    const cur = pool.byLevel[i] ?? 0;
    const gain = Math.min(count, (pool.byLevelMax[i] ?? 0) - cur);
    pool.byLevel[i] = cur + gain;
    pool.current += gain;
    count -= gain;
  }
}
function canGrantPanacea(hero: TowerHero) {
  const items = hero.draft.magicItems ?? [];
  return !items.includes('potionOfSuperiorHealing') && items.length < MAGIC_ITEM_OPTIONS.length;
}
function brew(hero: TowerHero, amount: number) {
  for (let i = 0; i < amount && hero.draft.consumables.length < 20; i++) hero.draft.consumables.push(POTION);
}

/** Rolls are isolated from combat RNG. Repeatables keep the pool viable indefinitely. */
export function towerBoonChoices(run: TowerRunState): TowerBoonId[] {
  if (run.phase !== 'boon') return [];
  const rng = createRng(`${run.seed}:boons:${run.floor}`);
  const casters = run.party.some((h) => h.resources.spellSlot);
  const candidates = (Object.keys(TOWER_BOONS) as TowerBoonId[]).filter((id) => {
    if (id === 'panacea') return run.party.some(canGrantPanacea);
    if (id === 'elixir') return run.party.some((h) => h.draft.consumables.length < 20);
    if (id === 'heart' || id === 'ward' || id === 'valor') return true;
    if (id === 'phoenix') return run.party.some((h) => h.hp < h.maxHp || h.hitDiceSpent > 0);
    if (run.boons.includes(id)) return false;
    if (id === 'wisdom' || id === 'crown') {
      const scheduled = run.startLevel === 'ascending' ? ascentLevel(run.floor + 1) - ascentLevel(run.floor) : 0;
      return run.party.some((h) => h.draft.level + scheduled < MAX_CHARACTER_LEVEL);
    }
    if (id === 'recovery') return run.party.some(missingSlots);
    if (id === 'focus' || id === 'stars' || id === 'spring') return casters;
    return true;
  });
  const weights = { common: 6, rare: 4, legendary: run.floor % 3 === 0 || run.floor === 7 ? 5 : 1 };
  return candidates
    .map((id) => ({ id, rank: -Math.log((1 + nextU32(rng)) / 4294967297) / weights[TOWER_BOONS[id]] }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3)
    .map((e) => e.id);
}

export function chooseTowerBoon(run: TowerRunState, id: TowerBoonId, content: ContentBundle): TowerRunState {
  if (!towerBoonChoices(run).includes(id)) throw new Error('tower.invalidBoon');
  const next = structuredClone(run);
  next.boons.push(id);
  for (const hero of next.party) {
    switch (id) {
      case 'heart':
        hero.maxHp += 8;
        hero.hp += 8;
        break;
      case 'panacea':
        if (canGrantPanacea(hero)) {
          hero.draft.magicItems ??= [];
          hero.draft.magicItems.push('potionOfSuperiorHealing');
        }
        break;
      case 'elixir':
        brew(hero, 3);
        break;
      case 'recovery':
        restoreSlots(hero.resources, Number.POSITIVE_INFINITY);
        break;
      case 'phoenix':
        hero.hp = hero.maxHp;
        hero.hitDiceSpent = 0;
        break;
      case 'wisdom':
      case 'crown':
        advanceTowerHero(hero, id === 'wisdom' ? 1 : 2, content, run.seed);
        break;
    }
  }
  next.phase = 'shrine';
  return next;
}

/** Apply repeatable combat effects before initiative, not when previewing the floor. */
export function applyTowerRelics(actor: Creature, boons: TowerBoonId[]) {
  for (const id of boons) {
    if (id === 'ward') actor.hp.temp += 6;
    if (id === 'spring') restoreSlots(actor.resources, 1);
  }
}

export function shrineAvailable(run: TowerRunState, choice: ShrineChoice) {
  return (
    run.phase === 'shrine' &&
    (choice === 'rest' ||
      (choice === 'brew' && run.party.some((h) => h.draft.consumables.length < 20)) ||
      (choice === 'ritual' && run.party.some(missingSlots)))
  );
}

/** Use the actual rest rules (hit dice, recharge limits, pact slots and class-specific recovery). */
function shortRest(run: TowerRunState, content: ContentBundle) {
  const arena = content.maps.academyHall;
  if (!arena) throw new Error('tower.noArena');
  const creatures = { ...content.creatures };
  const local = { ...towerContent(content), creatures };
  const party = run.party.map(({ slotId, draft }) => {
    const templateId = `tower:${slotId}`;
    creatures[templateId] = { ...buildCreatureTemplate(draft, local), id: templateId };
    return { templateId, spawnId: slotId, controller: 'p1' };
  });
  const map = compileMap({
    ...arena,
    props: [],
    spawns: party.map(({ templateId, spawnId }, i) => ({
      id: spawnId,
      entityTemplate: templateId,
      faction: 'party',
      facing: 0,
      pos: { x: 10 + i * 2, y: 0, z: 10 },
    })),
  });
  const state = createInitialState({
    content: local,
    map,
    seed: `${run.seed}:rest:${run.floor}`,
    scenario: { id: 'towerShrine', mapId: arena.id, party, npcs: [], encounters: {}, dialogues: [] },
  });
  for (const hero of run.party) restoreTowerHero(state.entities[hero.slotId], hero);
  rest({ s: state, content: local, map, out: [] }, 'short');
  for (const hero of run.party) {
    const actor = state.entities[hero.slotId];
    if (!actor) throw new Error('tower.noHero');
    syncTowerConsequences(hero, actor);
    hero.hp = actor.hp.current;
    hero.hitDiceSpent = actor.classes[0]?.hitDiceSpent ?? 0;
    hero.resources = actor.resources;
    hero.usage = actor.usage ?? {};
  }
}
export function syncTowerConsequences(target: TowerHero | Creature, source: TowerHero | Creature) {
  // Copy even an exhausted []: the newly spawned actor otherwise carries a fresh set of faces.
  if (source.portentDice) target.portentDice = [...source.portentDice];
  else delete target.portentDice;
  if (source.wishLost) target.wishLost = true;
  if (source.wishStress) target.wishStress = { ...source.wishStress };
  else delete target.wishStress;
  if (source.divineInterventionCooldown) target.divineInterventionCooldown = source.divineInterventionCooldown;
  else delete target.divineInterventionCooldown;
}

export function restoreTowerHero(actor: Creature | undefined, hero: TowerHero): asserts actor is Creature {
  if (!actor?.classes[0]) throw new Error('tower.noHero');
  syncTowerConsequences(actor, hero);
  actor.hp = { current: hero.hp, max: hero.maxHp, temp: 0 };
  actor.resources = structuredClone(hero.resources);
  actor.usage = { ...hero.usage };
  actor.classes[0].hitDiceSpent = hero.hitDiceSpent;
}
export function chooseTowerShrine(run: TowerRunState, choice: ShrineChoice, content: ContentBundle): TowerRunState {
  if (!shrineAvailable(run, choice)) throw new Error('tower.invalidShrine');
  const next = structuredClone(run);
  if (choice === 'rest') shortRest(next, content);
  for (const hero of next.party) {
    // Each new seven-floor cycle clears temporary consequences, never permanent Wish loss.
    if (next.floor % 7 === 0) {
      delete hero.wishStress;
      delete hero.divineInterventionCooldown;
    }
    if (choice === 'brew') brew(hero, 2);
    if (choice === 'ritual') restoreSlots(hero.resources, 2);
    if (next.startLevel === 'ascending') {
      const levels = ascentLevel(next.floor + 1) - ascentLevel(next.floor);
      advanceTowerHero(hero, levels, content, run.seed);
    }
  }
  next.floor++;
  next.phase = 'ready';
  return next;
}
