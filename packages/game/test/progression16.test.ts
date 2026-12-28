import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  actionRange,
  applyCommand,
  applyDamage,
  applyStatus,
  compileMap,
  createInitialState,
  createRng,
  effectiveAction,
  endStatusesOnEvent,
  type GameEvent,
  newTurnState,
  queries,
  resolveAction,
  rest,
  rollDie,
  startCombat,
  validateAction,
  XP_FOR_LEVEL,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  ALL_BATTLE_PRESETS,
  buildCreatureTemplate,
  createArchetypeDraft,
  createDefaultDraft,
  levelChoices,
  levelOptions,
  MAX_PLAYABLE_LEVEL,
  validateCharacterDraft,
} from '../src';

const content = loadBundle(STAGE0_PACKS);
const templatePos = { x: 0, y: 0, z: 0 };
function options(d: ReturnType<typeof createDefaultDraft>) {
  const cls = content.classes[d.classId];
  if (!cls) throw Error('class');
  return levelOptions(content, cls, d.level, d);
}
const map = compileMap({
  id: 'high',
  name: 'high',
  size: { w: 30, d: 30 },
  cell: 0.5,
  brushes: [],
  props: [],
  zones: [],
  lighting: { timeOfDay: 'day', sunDir: { x: 0, y: 1, z: 0 } },
  spawns: ['hero', 'ally', 'foe'].map((id, i) => ({
    id,
    entityTemplate: id,
    faction: i === 2 ? 'hostile' : 'party',
    pos: { x: [5, 5, 6.5][i] ?? 5, y: 0, z: i === 1 ? 6.5 : 5 },
    facing: 0,
  })),
});
function setup(classId: string, subclassId?: string, level = 16) {
  const d = createDefaultDraft(classId, content, { level, subclassId });
  const template = buildCreatureTemplate(d, content);
  const other = buildCreatureTemplate(
    createDefaultDraft('fighter', content, { level: 8, subclassId: 'champion' }),
    content,
  );
  const bundle = {
    ...content,
    creatures: { ...content.creatures, hero: { ...template, id: 'hero' }, other: { ...other, id: 'other' } },
  };
  const state = createInitialState({
    seed: 'tier16',
    map,
    content: bundle,
    scenario: {
      id: 'tier16',
      mapId: map.def.id,
      party: [
        { templateId: 'hero', spawnId: 'hero', controller: 'p1' },
        { templateId: 'other', spawnId: 'ally', controller: 'p1' },
      ],
      npcs: [{ templateId: 'other', spawnId: 'foe', faction: 'hostile' }],
      encounters: {},
      dialogues: [],
    },
  });
  const { hero, foe, ally } = state.entities;
  if (!hero || !foe || !ally) throw Error('missing');
  const out: GameEvent[] = [];
  for (const c of [hero, ally, foe])
    c.reactionPolicy = Object.fromEntries(Object.keys(bundle.reactions).map((id) => [id, 'off']));
  const turn = (actorId = 'hero') => {
    state.mode = 'combat';
    state.combat = {
      round: 1,
      index: 0,
      order: [{ entityId: actorId, initiative: 15, tiebreak: 0 }],
      turn: newTurnState(state, actorId, bundle),
    };
  };
  function act(action: string, entities: string[] = [], actor = 'hero', variant?: string, point?: typeof templatePos) {
    const targets = { entities, point };
    expect(validateAction(state, actor, action, targets, { variant }, bundle, map).reasons, action).toEqual([]);
    resolveAction(state, { t: 'useAction', actor, action, targets, variant }, bundle, map, out);
    expect(state.pendingReaction).toBeUndefined();
  }
  return { state, hero, ally, foe, out, bundle, turn, act };
}
function seedFor(n: number) {
  for (let i = 0; i < 1000; i++) {
    const rng = createRng(`tier-${i}`);
    if (rollDie({ ...rng }, 20) === n) return rng;
  }
  throw Error('seed');
}

describe('Wave 2D progression', () => {
  it('builds every preset with all feat slots and appropriate spell tiers', () => {
    expect(MAX_PLAYABLE_LEVEL).toBe(18);
    for (const level of [15, 16])
      for (const p of ALL_BATTLE_PRESETS) {
        const d = createArchetypeDraft(p.id, content, { level });
        expect(validateCharacterDraft(d, content).errors, `${p.id} ${level}`).toEqual([]);
        const o = options(d);
        expect(o?.featLevels.length).toBe(
          (p.classId === 'fighter' ? 5 : p.classId === 'rogue' ? 4 : 3) + Number(level === 16),
        );
        if (level === 16) expect(d.extraFeats?.[16]?.featId).toBe('asi');
        if (content.classes[p.classId]?.spellcasting?.progression === 'full') {
          expect(o?.spellSlots).toEqual([4, 3, 3, 3, 2, 1, 1, 1]);
          expect(
            (d.preparedSpells ?? d.spells).some((id) => content.actions[id]?.spell?.level === 8),
            p.id,
          ).toBe(true);
        }
        if (p.classId === 'wizard') {
          expect(d.spells).toHaveLength(2 * level + 4 + Number(d.subclassId === 'bellWarden'));
          expect(d.preparedSpells).toHaveLength(level === 15 ? 19 : 21);
        }
        if (['ranger', 'paladin'].includes(p.classId)) expect(o?.spellSlots).toEqual([4, 3, 3, 2]);
        if (p.classId === 'warlock') {
          expect(d.invocationIds).toHaveLength(9);
          expect(d.invocationIds).toContain('witchSight');
        }
      }
    for (const sub of Object.values(content.subclasses)) {
      const d = createDefaultDraft(sub.classId, content, { level: 16, subclassId: sub.id });
      expect(validateCharacterDraft(d, content).errors, sub.id).toEqual([]);
      const o = options(d);
      if (['arcaneTrickster', 'eldritchKnight'].includes(sub.id)) expect(o?.spellSlots).toEqual([4, 3, 3]);
      if (sub.id === 'battleMaster') expect(o?.maneuverIds).toHaveLength(9);
      if (sub.classId === 'fighter') expect(o?.masteryLimit).toBe(6);
      if (sub.classId === 'rogue')
        expect(buildCreatureTemplate(d, content).proficiencies?.saves).toEqual(expect.arrayContaining(['wis', 'cha']));
    }
  });
  it('advances every subclass from 14 through 18 using campaign defaults', () => {
    for (const sub of Object.values(content.subclasses)) {
      const ctx = setup(sub.classId, sub.id, 14);
      let state = ctx.state;
      for (const level of [15, 16, 17, 18]) {
        state.xp = XP_FOR_LEVEL[level] ?? 0;
        const result = applyCommand(state, { t: 'levelUp', actor: 'hero' }, ctx.bundle, map);
        expect(result.ok, `${sub.id} at ${level}`).toBe(true);
        if (!result.ok) return;
        state = result.state;
        const hero = state.entities.hero;
        expect(hero?.classes[0]?.level).toBe(level);
        if (sub.classId === 'fighter') expect(hero?.weaponMasteries).toHaveLength(level >= 16 ? 6 : 5);
        if (sub.classId === 'rogue') expect(hero?.proficiencies.saves).toEqual(expect.arrayContaining(['wis', 'cha']));
        if (sub.classId === 'ranger') expect(hero?.features.includes('preciseHunter')).toBe(level >= 17);
      }
    }
  });
  it('advances to VIII, rejects an invalid selection, casts without pact slots and recharges only on long rest', () => {
    const { state, bundle, hero } = setup('warlock', 'fiend', 14);
    state.xp = XP_FOR_LEVEL[15] ?? 0;
    const choices = levelChoices(state, bundle, hero.id);
    expect(choices?.mysticArcanum?.circle).toBe(8);
    expect(choices?.invocations?.some((i) => i.id === 'witchSight')).toBe(true);
    const up = (id: string) =>
      applyCommand(
        state,
        { t: 'levelUp', actor: hero.id, choice: { invocationIds: ['witchSight'], mysticArcanum: { 8: id } } },
        bundle,
        map,
      );
    expect(up('fingerOfDeath').ok).toBe(false);
    const result = up('powerWordStun');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const lock = result.state.entities.hero;
    expect(lock?.features).toContain('witchSight');
    expect(lock?.mysticArcanum?.[8]).toBe('powerWordStun');
    const ctx = setup('warlock', 'fiend');
    ctx.turn();
    ctx.act('powerWordStun', ['foe']);
    expect(ctx.hero.resources.mysticArcanum8?.current).toBe(0);
    expect(ctx.hero.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
    delete ctx.state.combat;
    ctx.state.mode = 'exploration';
    for (const kind of ['short', 'long'] as const) {
      rest({ s: ctx.state, content: ctx.bundle, map, out: ctx.out }, kind);
      expect(ctx.hero.resources.mysticArcanum8?.current).toBe(Number(kind === 'long'));
    }
  });
});
describe('Wave 2D class features in combat', () => {
  it.each([
    ['barbarian', 'rage'],
    ['monk', 'focus'],
  ])('restores %s resources on initiative', (cls, res) => {
    const { state, hero, bundle, out } = setup(cls);
    const pool = hero.resources[res];
    if (!pool) throw Error(res);
    pool.current = 1;
    startCombat(state, { participants: ['hero', 'foe'] }, bundle, out, map);
    expect(pool.current).toBe(res === 'rage' ? pool.max : 4);
  });
  it('extends Rage to ten minutes and ends it on unconsciousness', () => {
    const { hero, state, out, turn, act, bundle } = setup('barbarian');
    turn();
    act('rage');
    expect(hero.statuses.find((s) => s.statusId === 'rage')?.duration).toEqual({ rounds: 100 });
    applyStatus(state, 'hero', 'unconscious', { sourceId: 'foe' }, bundle, out);
    endStatusesOnEvent(state, 'hero', 'statusApplied', { as: 'target' }, bundle, out);
    expect(hero.statuses.some((s) => s.statusId === 'rage')).toBe(false);
  });
  it.each([15, 16])('restores half of Sorcery Points once per day at %i', (level) => {
    const { hero, state, bundle, out } = setup('sorcerer', undefined, level);
    const pool = hero.resources.sorceryPoints;
    if (!pool) throw Error('missing');
    pool.current = 0;
    for (let i = 0; i < 2; i++) {
      rest({ s: state, content: bundle, map, out }, 'short');
      expect(pool.current).toBe(Math.floor(level / 2));
    }
  });
  it('improves Primal Strike damage and adds 300 ft to long-range druid cantrips only for Potent Spellcasting', () => {
    const { state, hero, turn, act, bundle, out } = setup('druid');
    turn();
    state.rng.bias = 'max';
    act('meleeAttack', ['foe']);
    expect(out).toContainEqual(expect.objectContaining({ t: 'damage', type: 'lightning', amount: 32 }));
    const spell = bundle.actions.thornWhip;
    if (!spell) throw Error('cantrip');
    const range = () => actionRange(state, hero, spell, { hand: 'main' }, bundle);
    const old = range();
    hero.features.push('potentSpellcastingDruid');
    expect(range()).toBe(old + 90);
  });
  it('scores critical hits on 18', () => {
    const { turn, act, state, out } = setup('fighter', 'champion');
    turn();
    state.rng = seedFor(18);
    act('meleeAttack', ['foe']);
    expect(out).toContainEqual(
      expect.objectContaining({ t: 'roll', roll: expect.objectContaining({ outcome: 'critSuccess' }) }),
    );
  });
  it('uses a free d8 on the first maneuver hit only', () => {
    const { state, bundle, hero, turn, act } = setup('fighter', 'battleMaster');
    turn();
    state.rng.bias = 'max';
    const trip = bundle.actions.tripAttack;
    if (!trip) throw Error('trip');
    expect(JSON.stringify(effectiveAction(trip, {}, hero))).toContain('1d8');
    act('tripAttack', ['foe']);
    expect(hero.resources.superiorityDice?.current).toBe(6);
    act('tripAttack', ['foe']);
    expect(hero.resources.superiorityDice?.current).toBe(5);
  });
  it('grants a single free Arcane Charge after Action Surge', () => {
    const { turn, act, hero } = setup('fighter', 'eldritchKnight');
    turn();
    act('actionSurge');
    act('arcaneCharge', [], 'hero', undefined, { x: 10, y: 0, z: 5 });
    expect(hero.pos.x).toBe(10);
    expect(hero.grantedActions?.some((g) => g.action === 'arcaneCharge')).toBeFalsy();
  });
  it('gives cover to a selected ally, then pays a psionic die', () => {
    const { hero, state, turn, act, bundle } = setup('fighter', 'psiWarrior');
    turn();
    const ac = queries.ac(state, 'ally', bundle);
    const dice = hero.resources.psionicDice?.current ?? 0;
    act('bulwarkOfForce', ['ally']);
    expect(queries.ac(state, 'ally', bundle)).toBe(ac + 2);
    turn();
    act('bulwarkOfForce', ['ally']);
    expect(hero.resources.psionicDice?.current).toBe(dice - 1);
  });
  it('smite protects allies in the aura', () => {
    const { state, bundle, turn, act } = setup('paladin', 'oathOfDevotion');
    turn();
    const ac = queries.ac(state, 'ally', bundle);
    state.rng.bias = 'max';
    act('meleeAttack', ['foe']);
    act('divineSmite', ['foe']);
    expect(queries.ac(state, 'ally', bundle)).toBe(ac + 2);
  });
  it('survives one otherwise lethal hit without bypassing massive damage', () => {
    const { hero, state, bundle, out } = setup('paladin', 'oathOfTheAncients');
    const hit = () =>
      applyDamage(
        state,
        'hero',
        { source: 'foe', type: 'force', amount: hero.hp.current, crit: false, parts: [] },
        bundle,
        out,
      );
    hit();
    expect(hero.hp.current).toBe(48);
    hit();
    expect(hero.hp.current).toBe(0);
    const massive = setup('paladin', 'oathOfTheAncients');
    applyDamage(
      massive.state,
      'hero',
      { source: 'foe', type: 'force', amount: 2 * massive.hero.hp.max, crit: false, parts: [] },
      massive.bundle,
      massive.out,
    );
    expect(massive.hero.life.state).toBe('dead');
  });
  it.each([
    ['oathOfGlory', 'gloriousDefense'],
    ['oathOfVengeance', 'soulOfVengeance'],
  ])('retaliates using %s', (sub, reaction) => {
    const { state, hero, turn, act, bundle, out } = setup('paladin', sub);
    turn('foe');
    hero.reactionPolicy[reaction] = 'auto';
    applyStatus(state, 'foe', 'enmityMark', { sourceId: 'hero' }, bundle, out);
    state.rng = seedFor(queries.ac(state, 'hero', bundle) - 7);
    act('meleeAttack', ['hero'], 'foe');
    expect(out).toContainEqual(expect.objectContaining({ t: 'reactionUsed', who: 'hero', reaction }));
    expect(out.some((e) => e.t === 'roll' && e.roll.who === 'hero' && e.roll.kind === 'attack')).toBe(true);
  });
  it.each([16, 17])('checks Precise Hunter against the ranger’s own mark at level %i', (level) => {
    const { turn, act, state, bundle, out } = setup('ranger', 'hunter', level);
    turn();
    applyStatus(state, 'foe', 'huntersMark', { sourceId: 'hero' }, bundle, out);
    act('meleeAttack', ['foe']);
    expect(out.find((e) => e.t === 'roll' && e.roll.kind === 'attack')).toMatchObject({
      roll: { mode: level === 17 ? 'advantage' : 'normal' },
    });
  });
  it('applies disadvantage before the roll', () => {
    const { hero, turn, act, out } = setup('ranger', 'gloomStalker');
    turn('foe');
    hero.reactionPolicy.shadowyDodge = 'auto';
    act('meleeAttack', ['hero'], 'foe');
    expect(out.find((e) => e.t === 'roll')).toMatchObject({ roll: { mode: 'disadvantage' } });
  });
  it('resists the triggering hit and subsequent damage of that type', () => {
    const { hero, state, turn, act, out, bundle } = setup('ranger', 'hunter');
    turn('foe');
    hero.reactionPolicy.superiorHuntersDefense = 'auto';
    state.rng.bias = 'max';
    act('meleeAttack', ['hero'], 'foe');
    const amount = hero.hp.current;
    const status = hero.statuses.find((s) => s.statusId === 'superiorHuntersDefense');
    expect(status?.params?.type).toBe('slashing');
    applyDamage(state, 'hero', { source: 'foe', type: 'slashing', amount: 10, crit: false, parts: [] }, bundle, out);
    expect(hero.hp.current).toBe(amount - 5);
  });
  it('shares a self spell with a nearby primal companion', () => {
    const { hero, ally, turn, act } = setup('ranger', 'beastMaster');
    turn();
    ally.summon = { ownerId: hero.id, sourceAction: 'summonPrimalBeast', slotLevel: 1 } as NonNullable<
      typeof ally.summon
    >;
    hero.actions.push('conjureMinorElementals');
    act('conjureMinorElementals');
    expect(ally.statuses.find((s) => s.statusId === 'conjureMinorElementals')?.concentrationOf).toBe(hero.id);
  });
  it('brings a nearby ally on a free Misty Step', () => {
    const { hero, ally, turn, act } = setup('ranger', 'feyWanderer');
    turn();
    const uses = hero.resources.mistyWanderer?.current ?? 0;
    act('mistyStep', ['ally'], 'hero', 'mistyWanderer', { x: 11, y: 0, z: 5 });
    expect(hero.pos.x).toBe(11);
    expect(ally.pos.x).toBeGreaterThan(8);
    expect(hero.resources.mistyWanderer?.current).toBe(uses - 1);
    expect(hero.resources.spellSlot?.byLevel?.[1]).toBe(3);
  });
});
