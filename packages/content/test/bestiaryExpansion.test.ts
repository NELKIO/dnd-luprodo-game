import {
  applyStatus,
  compileMap,
  createInitialState,
  type GameEvent,
  resolveAction,
  type TargetSpec,
  turnEndRules,
  turnStartRules,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  bestiaryActions,
  bestiaryCreatures,
  bestiaryFeatures,
  bestiaryReactions,
  bestiaryStatuses,
} from '../packs/original/bestiary12';
import { bestiaryLoc } from '../packs/original/bestiary12Loc';
import {
  academyHall,
  BATTLE_ENEMIES,
  ENCOUNTER_PRESETS,
  loadBundle,
  PUBLIC_PACKS,
  STAGE0_PACKS,
  validateBundle,
} from '../src';

const bundle = loadBundle(STAGE0_PACKS);
const map = compileMap(academyHall);
const specs = [
  ['orcBerserker', 1, 200, 30, 13],
  ['cultistPyromancer', 1, 200, 27, 12],
  ['minotaurCharger', 3, 700, 76, 14],
  ['wraithReaper', 3, 700, 58, 13],
  ['stoneGargoyle', 4, 1100, 84, 16],
  ['manticoreHunter', 4, 1100, 78, 14],
  ['flameElemental', 5, 1800, 102, 14],
  ['trollRegenerator', 5, 1800, 94, 15],
  ['boneGolem', 9, 5000, 165, 17],
  ['abyssalHydra', 10, 5900, 184, 15],
  ['deathKnightMarshal', 14, 11500, 210, 20],
  ['chronoArchon', 17, 18000, 265, 19],
] as const;
function duel(attacker: string, defender = 'trollRegenerator', distance = 2.5, seed = 'bestiary') {
  const state = createInitialState({
    seed,
    content: bundle,
    map,
    scenario: {
      id: 'bestiary',
      mapId: academyHall.id,
      party: [{ templateId: attacker, spawnId: 'teamA_1', controller: 'ai' }],
      npcs: [{ templateId: defender, spawnId: 'teamB_1', faction: 'hostile' }],
      dialogues: [],
      encounters: {},
    },
  });
  const a = state.entities.teamA_1,
    b = state.entities.teamB_1;
  expect.assert(a && b);
  a.pos = { x: 5, y: 0, z: 12 };
  b.pos = { x: 5 + distance, y: 0, z: 12 };
  const events: GameEvent[] = [];
  const use = (action: string, targets: TargetSpec = { entities: [b.id] }) => {
    expect(validateAction(state, a.id, action, targets, {}, bundle).reasons, action).toEqual([]);
    resolveAction(state, { t: 'useAction', actor: a.id, action, targets }, bundle, undefined, events);
    expect(state.pendingReaction).toBeUndefined();
  };
  return { state, a, b, events, use, start: () => turnStartRules(state, b.id, bundle, undefined, events) };
}
describe('bestiary expansion', () => {
  it('compiles both packs and registers every stat block and preset', () => {
    expect(BATTLE_ENEMIES).toHaveLength(53);
    for (const content of [bundle, loadBundle(PUBLIC_PACKS)]) {
      expect(validateBundle(content)).toEqual({ errors: [], warnings: [] });
      for (const [id, cr, xp, hp, ac] of specs) {
        expect(BATTLE_ENEMIES.filter((e) => e.templateId === id)).toEqual([expect.objectContaining({ cr })]);
        const t = content.creatures[id];
        expect(t).toMatchObject({
          kind: 'monster',
          modelKey: id,
          portrait: id,
          cr,
          xp,
          hp: { max: hp },
          ac: { value: ac },
        });
        expect.assert(t?.actions?.length);
        for (const action of t.actions) expect(content.actions[action], action).toBeDefined();
      }
      const presets = ENCOUNTER_PRESETS.filter((p) => p.nameKey.startsWith('content.original.enc.'));
      expect(presets.map((p) => p.recommendedLevel)).toEqual([3, 6, 11, 16]);
      expect(presets.flatMap((p) => p.templateIds).sort()).toEqual(specs.map(([id]) => id).sort());
      for (const p of presets) for (const loc of [content.loc.ru, content.loc.en]) expect(loc[p.nameKey]).toBeTruthy();
    }
  });
  it('ships bilingual metric descriptions for the entire expansion', () => {
    expect(Object.keys(bestiaryLoc.ru).sort()).toEqual(Object.keys(bestiaryLoc.en).sort());
    for (const loc of [bestiaryLoc.ru, bestiaryLoc.en]) {
      for (const rec of [
        ...bestiaryActions,
        ...bestiaryCreatures,
        ...bestiaryFeatures,
        ...bestiaryReactions,
        ...bestiaryStatuses,
      ]) {
        expect(loc[rec.name], rec.id).toBeTruthy();
        expect(rec.description && loc[rec.description], rec.id).toBeTruthy();
      }
      for (const text of Object.values(loc))
        expect(text).not.toMatch(/(?<!\p{L})(?:ft|feet|foot|фт|фут\p{L}*)(?!\p{L})/iu);
    }
  });
  it.each([
    ['trollRegenerator', 'cultistPyromancer', 'fireBolt', 10, true],
    ['trollRegenerator', 'abyssalHydra', 'hydraBite', 10, true],
    ['trollRegenerator', 'orcBerserker', 'orcGreataxe', 10, false],
    ['abyssalHydra', 'cultistPyromancer', 'fireBolt', 15, true],
    ['abyssalHydra', 'abyssalHydra', 'hydraBite', 15, false],
  ] as const)('%s regenerates correctly after %s uses %s', (id, attacker, action, heal, blocked) => {
    const { state, b, use, start } = duel(attacker, id);
    b.hp.current -= 30;
    start();
    expect(b.hp.current).toBe(b.hp.max - 30 + heal);
    state.rng.bias = 'max';
    use(action);
    const hp = b.hp.current;
    expect(hp).toBeLessThan(b.hp.max - 30 + heal);
    expect(b.statuses.some((s) => s.statusId === 'cauterized')).toBe(blocked);
    start();
    expect(b.hp.current).toBe(hp + (blocked ? 0 : heal));
    start();
    expect(b.hp.current).toBe(hp + (blocked ? heal : 2 * heal));
  });
  it('limits the pyromancer’s cone to two uses per combat', () => {
    const { state, a, b, use } = duel('cultistPyromancer', 'trollRegenerator');
    const targets = { point: b.pos };
    use('cultistFireWave', targets);
    expect(b.hp.current).toBeLessThan(b.hp.max);
    use('cultistFireWave', targets);
    expect(validateAction(state, a.id, 'cultistFireWave', targets, {}, bundle).ok).toBe(false);
  });
  it('drains life on a failed save and steps through shadows', () => {
    const { a, b, use } = duel('wraithReaper', 'cultistPyromancer', 2);
    a.hp.current -= 20;
    use('wraithLifeDrain');
    expect(b.hp.current).toBeLessThan(b.hp.max);
    expect(a.hp.current).toBeGreaterThan(a.hp.max - 20);
    use('wraithShadowStep', { point: { x: 10, y: 0, z: 12 } });
    expect(a.pos.x).toBeCloseTo(10);
  });
  it('survives lethal damage just once even before its first turn', () => {
    const { state, b, use } = duel('minotaurCharger', 'orcBerserker');
    state.rng.bias = 'max';
    use('minotaurGreataxe');
    expect(b.hp.current).toBe(1);
    expect(b.life.state).toBe('alive');
    use('minotaurGreataxe');
    expect(b.hp.current).toBe(0);
  });
  it('gore pushes 3 m and knocks down on a failed Strength save', () => {
    const { b, use } = duel('minotaurCharger', 'cultistPyromancer');
    const before = b.pos.x;
    use('minotaurGore');
    expect(b.pos.x - before).toBeCloseTo(3);
    expect(b.statuses.map((s) => s.statusId)).toContain('prone');
  });
  it('swoops into melee and knocks a target prone on a failed save', () => {
    const { state, a, b, use } = duel('stoneGargoyle', 'cultistPyromancer', 8);
    state.rng.bias = 'min';
    use('gargoyleSwoop');
    expect(b.pos.x - a.pos.x).toBeLessThan(3);
    expect(b.statuses.map((s) => s.statusId)).toContain('prone');
  });
  it('burns a melee attacker and ignites a victim for ongoing damage', () => {
    const melee = duel('minotaurCharger', 'flameElemental');
    melee.state.rng.bias = 'max';
    melee.use('minotaurGreataxe');
    expect(melee.a.hp.current).toBe(melee.a.hp.max - 6);
    const flame = duel('flameElemental', 'minotaurCharger');
    flame.state.rng.bias = 'max';
    flame.use('flameTouch');
    const hp = flame.b.hp.current;
    flame.start();
    expect(flame.b.hp.current).toBe(hp - 6);
  });
  it('spends a legendary charge on a ray when healthy', () => {
    const { state, a, b, events } = duel('chronoArchon', 'trollRegenerator', 8);
    state.rng.bias = 'max';
    turnEndRules(state, b.id, bundle, undefined, events);
    expect(b.hp.current).toBeLessThan(b.hp.max);
    expect(a.resources.legendaryActions?.current).toBe(2);
    turnStartRules(state, a.id, bundle, undefined, events);
    expect(a.resources.legendaryActions?.current).toBe(3);
  });
  it('parries a melee hit that the AC boost can prevent', () => {
    const { b, use, events } = duel('boneGolem', 'deathKnightMarshal');
    use('boneFist');
    expect(events.filter((e) => e.t === 'reactionUsed' && e.reaction === 'deathKnightParry')).toHaveLength(1);
    expect(b.hp.current).toBe(b.hp.max);
  });
  it('resolves both components of the orb once per fight', () => {
    const { state, a, b, events, use } = duel('deathKnightMarshal', 'trollRegenerator', 12);
    state.rng.bias = 'min';
    const targets = { point: b.pos };
    use('deathKnightHellfireOrb', targets);
    expect(b.hp.current).toBe(b.hp.max - 20);
    expect(events.filter((e) => e.t === 'damage').map((e) => e.type)).toEqual(['fire', 'necrotic']);
    expect(validateAction(state, a.id, 'deathKnightHellfireOrb', targets, {}, bundle).ok).toBe(false);
  });
  it.each([false, true])('rewinds with teleport, healing and cleanse (legendary: %s)', (legendary) => {
    const { state, a, b, events, use } = duel('chronoArchon', 'trollRegenerator', 8);
    a.hp.current -= 50;
    applyStatus(state, a.id, 'poisoned', { duration: 'permanent' }, bundle, events);
    if (legendary) turnEndRules(state, b.id, bundle, undefined, events);
    else use('chronoRewind');
    expect(a.pos.x).toBeGreaterThan(5);
    expect(a.hp.current).toBe(a.hp.max - 25);
    expect(a.statuses.some((s) => s.statusId === 'poisoned')).toBe(false);
    expect(a.resources.legendaryActions?.current).toBe(legendary ? 1 : 3);
  });
  it.each([
    ['manticoreHunter', 'manticoreTailSpikes', 3],
    ['stoneGargoyle', 'gargoyleClaws', 2],
    ['trollRegenerator', 'trollMultiattack', 3],
    ['abyssalHydra', 'hydraMultiBite', 3],
    ['chronoArchon', 'chronoTimeBolt', 3],
    ['deathKnightMarshal', 'deathKnightMultiattack', 3],
  ] as const)('%s rolls each attack separately', (id, action, count) => {
    const { events, use } = duel(id, 'abyssalHydra');
    use(action);
    expect(events.filter((e) => e.t === 'roll' && e.roll.kind === 'attack')).toHaveLength(count);
  });
});
