import { describe, expect, it } from 'vitest';
import {
  activeStatusIds,
  applyStatus,
  type ContentBundle,
  collectModifiers,
  concentrationCheck,
  d20Test,
  endConcentration,
  evaluateValue,
  featuresOf,
  type GameEvent,
  movementCost,
  queries,
  turnEndRules,
  turnStartRules,
} from '../src';
import { arm, duelContent, duelState, eventsOf, fighter, giveTurn, reseed, seedWhere, slots, v } from './fixtures/duel';
import { act, reasons } from './pipeline/helpers';

// Content depends on rules, not vice versa. Load the real packs at test runtime only.
const packsPath = '../../content/src/index.ts';
const { loadBundle, PUBLIC_PACKS, STAGE0_PACKS } = await import(packsPath);
const content: ContentBundle = loadBundle(PUBLIC_PACKS);
Object.assign(content.creatures, duelContent().creatures);
const melee = { actor: 'hero', action: 'meleeAttack', targets: { entities: ['foe'] } };
const ranged = { ...melee, action: 'rangedAttack' };
const hitSeed = seedWhere([20], ([roll]) => roll === 18);
const failSeed = seedWhere([20], ([roll]) => roll === 2);

function setup(classId = 'wizard', distance = 1.5, level = 5) {
  const hero = fighter('hero', classId === 'wizard' ? 'duel.wizard' : 'duel.fighter', v(0, 0, 0), {
    classes: [{ classId, level }],
    reactions: [],
  });
  hero.features = featuresOf(hero, content);
  hero.actions.push('haste', 'fireball', 'web', 'lightningBolt', 'shatter', 'spiritGuardians', 'fireBolt');
  slots(hero, [4, 3, 2, 1]);
  const foe = fighter('foe', 'duel.brute', v(0, 0, distance), { hp: { max: 150, current: 150, temp: 0 } });
  const state = duelState([hero, foe], content, hitSeed);
  arm(state, 'hero', 'mainHand', 'longsword');
  arm(state, 'hero', 'ranged', 'longbow');
  return { state, hero, foe };
}

describe('2024 combat regressions', () => {
  it('Counterspell stops Haste after Bless ends but preserves the caster’s slot', () => {
    const { state, hero, foe } = setup();
    hero.actions.push('bless');
    const targets = { entities: ['hero'] };
    act(state, content, { actor: 'hero', action: 'bless', targets });
    expect(hero.statuses.some((st) => st.statusId === 'bless')).toBe(true);
    giveTurn(state, hero.id, content);
    foe.reactions.push('counterspell');
    foe.reactionPolicy.counterspell = 'auto';
    foe.classes = [{ classId: 'wizard', level: 5 }];
    slots(foe, [0, 0, 1]);
    reseed(state, failSeed);
    const events = act(state, content, { actor: 'hero', action: 'haste', slotLevel: 3, targets });
    expect(eventsOf(events, 'reactionUsed')).toMatchObject([{ who: 'foe', reaction: 'counterspell' }]);
    expect(foe.resources.spellSlot?.byLevel?.[2]).toBe(0);
    expect(hero.resources.spellSlot?.byLevel?.[2]).toBe(2);
    expect(hero.concentration).toBeUndefined();
    expect(hero.statuses.filter((st) => ['bless', 'haste'].includes(st.statusId))).toEqual([]);
    expect(state.combat?.turn).toMatchObject({ actionUsed: 1, spellSlotSpentThisTurn: false });
  });

  it('Banishment has no end-of-turn retry and ends on loss of concentration', () => {
    const { state, hero, foe } = setup();
    hero.actions.push('banishment');
    reseed(state, failSeed);
    act(state, content, { ...melee, action: 'banishment', slotLevel: 4 });
    giveTurn(state, 'foe', content);
    reseed(state, hitSeed);
    const out: GameEvent[] = [];
    turnEndRules(state, 'foe', content, undefined, out);
    expect(eventsOf(out, 'roll')).toEqual([]);
    expect(activeStatusIds(foe, content, state).has('banished')).toBe(true);
    endConcentration(state, 'hero', content, []);
    expect(activeStatusIds(foe, content, state).has('banished')).toBe(false);
  });

  it('Countercharm detects implied Charmed from the save effects, not a spell name', () => {
    const { state, hero, foe } = setup('wizard', 9);
    const pattern = content.actions.hypnoticPattern;
    if (!pattern) throw new Error('missing pattern');
    const pack = { ...content, actions: { ...content.actions, customPattern: { ...pattern, id: 'customPattern' } } };
    hero.actions.push('customPattern');
    foe.reactions.push('countercharm');
    foe.reactionPolicy.countercharm = 'auto';
    reseed(
      state,
      seedWhere([20, 20, 20], ([a, b, c]) => a === 2 && b === 3 && c === 19),
    );
    const events = act(state, pack, { actor: 'hero', action: 'customPattern', targets: { point: foe.pos } });
    expect(eventsOf(events, 'reactionUsed')).toMatchObject([{ who: 'foe', reaction: 'countercharm' }]);
    expect(foe.statuses.some((st) => st.statusId === 'hypnotized')).toBe(false);
  });

  it('Hunter’s Mark works on spell attack hits without Favored Enemy and ends with concentration', () => {
    const { state, hero } = setup('wizard', 6);
    hero.actions.push('huntersMark');
    act(state, content, { ...melee, action: 'huntersMark', slotLevel: 3 });
    expect(hero.concentration?.expiresAtRound).toBe(4801);
    const attack = { ...melee, action: 'fireBolt' };
    const damage = eventsOf(act(state, content, attack), 'damage');
    expect(damage.filter((d) => d.type === 'force')).toMatchObject([{ target: 'foe', parts: [{ dice: '1d6' }] }]);
    endConcentration(state, 'hero', content, []);
    giveTurn(state, 'hero', content);
    reseed(state, hitSeed);
    expect(eventsOf(act(state, content, attack), 'damage').map((d) => d.type)).toEqual(['fire']);
  });

  it('Font restores just one use, not an action or a spell cast, and rejects a full pool', () => {
    const { state, hero } = setup('bard');
    hero.resources.bardicInspiration = { current: 1, max: 2 };
    const recharge = { actor: 'hero', action: 'fontOfInspiration', slotLevel: 2 };
    act(state, content, recharge);
    expect(hero.resources.bardicInspiration.current).toBe(2);
    expect(hero.resources.spellSlot?.byLevel).toEqual([4, 2, 2, 1]);
    expect(state.combat?.turn).toMatchObject({ actionUsed: 0, bonusUsed: false, spellSlotSpentThisTurn: false });
    expect(reasons(state, content, recharge)).toContain('actionUnavailable');
  });

  it('both grapple commands check size and hand; the hold stores its DC and occupies the free hand', () => {
    const { state, hero, foe } = setup('fighter');
    hero.actions.push('unarmedStrike', 'grapple');
    const grapple = { ...melee, action: 'grapple' };
    const variant = { ...melee, action: 'unarmedStrike', variant: 'grapple' };
    arm(state, 'hero', 'offHand', 'shield');
    for (const cmd of [grapple, variant]) expect(reasons(state, content, cmd)).toContain('wielding');
    delete hero.equipment.offHand;
    foe.size = 'huge';
    for (const cmd of [grapple, variant]) expect(reasons(state, content, cmd)).not.toEqual([]);
    foe.size = 'medium';
    reseed(state, failSeed);
    const save = eventsOf(act(state, content, variant), 'roll')[0]?.roll;
    expect(foe.statuses.find((st) => st.statusId === 'grappled')?.params).toMatchObject({
      dc: save?.target?.value,
      hand: 'offHand',
      reach: 1.5,
    });
    expect(reasons(state, content, grapple)).toContain('wielding');
    hero.abilities.str = 8;
    giveTurn(state, 'foe', content);
    foe.actions.push('escapeGrapple');
    const attempt = act(state, content, { actor: 'foe', action: 'escapeGrapple', targets: { entities: ['hero'] } });
    expect(eventsOf(attempt, 'roll')[0]?.roll.target).toEqual(save?.target);
  });

  it('Frightened checks the whole path and Dodge ends at speed zero, not zero movement left', () => {
    const { state, hero, foe } = setup('fighter', 3);
    applyStatus(state, 'hero', 'frightened', { sourceId: foe.id }, content, []);
    const cost = (z: number) => movementCost(state, content, undefined, hero.id, [hero.pos, v(0, 0, z)]);
    expect(cost(-2)).toBe(2);
    expect(cost(7)).toBe(Infinity);
    if (state.combat) state.combat.turn.movementLeft = 0;
    applyStatus(state, 'hero', 'dodging', { sourceId: hero.id }, content, []);
    expect(activeStatusIds(hero, content, state).has('dodging')).toBe(true);
    applyStatus(state, 'hero', 'restrained', { sourceId: foe.id }, content, []);
    expect(activeStatusIds(hero, content, state).has('dodging')).toBe(false);
  });
});

describe('2024 extended combat actions', () => {
  const extended: ContentBundle = loadBundle(STAGE0_PACKS);
  Object.assign(extended.creatures, duelContent().creatures);
  it.each(['drowsy', 'deepSleep', 'hypnotized'])(
    'shakeAwake clears %s without removing unrelated conditions',
    (status) => {
      const { state, foe } = setup();
      foe.faction = 'party';
      state.entities.enemy = fighter('enemy', 'duel.brute', v(3, 0, 0));
      applyStatus(state, 'foe', 'prone', { sourceId: 'enemy' }, extended, []);
      applyStatus(state, 'foe', status, { sourceId: 'enemy' }, extended, []);
      act(state, extended, { ...melee, action: 'shakeAwake' });
      expect(foe.statuses.map((st) => st.statusId)).toEqual(['prone']);
      expect(state.combat?.turn.actionUsed).toBe(1);
    },
  );

  it('Dual Wielder permits a different non-Light melee weapon, with no free AC or Light extra reset', () => {
    const { state, hero } = setup('fighter');
    arm(state, 'hero', 'mainHand', 'dagger');
    arm(state, 'hero', 'offHand', 'longsword');
    const ac = queries.ac(state, 'hero', extended);
    hero.features.push('dualWielder');
    expect(queries.ac(state, 'hero', extended)).toBe(ac);
    const bonus = { ...melee, action: 'enhancedDualWielding' };
    expect(reasons(state, extended, bonus)).toContain('noLightAttack');
    act(state, extended, melee);
    if (state.combat) state.combat.turn.lightExtraUsed = true;
    reseed(state, hitSeed);
    const damage = eventsOf(act(state, extended, bonus), 'damage')[0];
    expect(damage?.parts[0]?.dice).toBe('1d8');
    expect(damage?.amount).toBe(damage?.parts[0]?.rolls[0]);
    expect(state.combat?.turn).toMatchObject({ bonusUsed: true, lightExtraUsed: true });
  });
});

describe('2024 area spells', () => {
  it.each([
    { action: 'fireball', type: 'fire', ability: 'dex', dice: '8d6', level: 3, radius: 6 },
    { action: 'lightningBolt', type: 'lightning', ability: 'dex', dice: '8d6', level: 3, radius: 0.75 },
    { action: 'shatter', type: 'thunder', ability: 'con', dice: '3d8', level: 2, radius: 3 },
  ])(
    '$action: one shared $dice packet; successful $ability save halves odd totals',
    ({ action, type, ability, dice, level, radius }) => {
      const { state } = setup('wizard', 10);
      const line = action === 'lightningBolt';
      const second = fighter('second', 'duel.brute', line ? v(0, 0, 28) : v(radius - 0.1, 0, 10));
      state.entities.second = second;
      state.entities.outside = fighter('outside', 'duel.brute', v(radius + 2, 0, 10));
      state.entities.beyond = fighter('beyond', 'duel.brute', v(0, 0, 33));
      const sides = Array(action === 'shatter' ? 3 : 8).fill(action === 'shatter' ? 8 : 6);
      reseed(
        state,
        seedWhere(
          [...sides, 20, 20],
          (rolls) =>
            (rolls.at(-2) ?? 20) < 5 &&
            (rolls.at(-1) ?? 0) >= 18 &&
            rolls.slice(0, -2).reduce((a, b) => a + b, 0) % 2 === 1,
        ),
      );
      const targets = line ? { direction: v(0, 0, 1) } : { point: v(0, 0, 10) };
      const events = act(state, content, { actor: 'hero', action, slotLevel: level, targets });
      expect(eventsOf(events, 'roll').map((e) => e.roll)).toMatchObject([
        { kind: 'save', who: 'foe', ability, outcome: 'failure' },
        { kind: 'save', who: 'second', ability, outcome: 'success' },
      ]);
      const damage = eventsOf(events, 'damage');
      const full = damage[0]?.parts[0]?.rolls.reduce((a, b) => a + b, 0) ?? 0;
      expect(full % 2).toBe(1);
      expect(damage).toMatchObject([
        { target: 'foe', type, amount: full, parts: [{ dice }] },
        { target: 'second', type, amount: Math.floor(full / 2) },
      ]);
      expect(damage[1]?.parts).toEqual(damage[0]?.parts);
    },
  );

  it('fireball adds one d6 for a fourth-level slot', () => {
    const { state } = setup('wizard', 10, 7);
    const events = act(state, content, {
      actor: 'hero',
      action: 'fireball',
      slotLevel: 4,
      targets: { point: v(0, 0, 10) },
    });
    expect(eventsOf(events, 'damage')[0]?.parts.map((p) => p.dice)).toEqual(['8d6', '1d6']);
  });

  it('web restrains on a failed DEX save and releases the victim with the surface', () => {
    const { state, foe } = setup('wizard', 9);
    reseed(state, failSeed);
    const events = act(state, content, { actor: 'hero', action: 'web', slotLevel: 2, targets: { point: foe.pos } });
    expect(eventsOf(events, 'roll')).toEqual([]);
    expect(foe.statuses).toEqual([]);
    giveTurn(state, 'foe', content);
    turnStartRules(state, 'foe', content, undefined, events);
    expect(eventsOf(events, 'roll').map((e) => e.roll)).toMatchObject([{ ability: 'dex', outcome: 'failure' }]);
    expect(state.hazards).toMatchObject([{ hazard: 'web', center: foe.pos, radius: 3, concentrationOf: 'hero' }]);
    expect(foe.statuses).toMatchObject([{ statusId: 'restrained', concentrationOf: 'hero' }]);
    expect(queries.speed(state, 'foe', content)).toBe(0);
    endConcentration(state, 'hero', content, events);
    expect(foe.statuses).toEqual([]);
    expect(state.hazards).toEqual([]);
  });
});

describe('reactions and concentration', () => {
  it('counterspell forces CON, spending the reaction and interrupting before slot payment', () => {
    const { state, hero, foe } = setup('wizard', 9);
    foe.classes = [{ classId: 'wizard', level: 5 }];
    foe.reactions = ['counterspell'];
    foe.reactionPolicy.counterspell = 'auto';
    slots(foe, [0, 0, 1]);
    reseed(state, failSeed);
    const events = act(state, content, {
      actor: 'hero',
      action: 'fireball',
      slotLevel: 3,
      targets: { point: foe.pos },
    });
    expect(eventsOf(events, 'reactionUsed')).toMatchObject([{ who: 'foe', reaction: 'counterspell' }]);
    expect(eventsOf(events, 'roll').map((e) => e.roll)).toMatchObject([
      { who: 'hero', ability: 'con', outcome: 'failure' },
    ]);
    expect(eventsOf(events, 'damage')).toEqual([]);
    expect(state.combat?.turn).toMatchObject({ actionUsed: 1, reactionUsed: { foe: true } });
    expect(foe.resources.spellSlot?.byLevel?.[2]).toBe(0);
    expect(hero.resources.spellSlot?.byLevel?.[2]).toBe(2);
  });

  const haste = { actor: 'hero', action: 'haste', slotLevel: 3, targets: { entities: ['hero'] } };
  it('haste gives +2 AC, double speed, DEX advantage and only one additional weapon attack', () => {
    const { state } = setup();
    const ac = queries.ac(state, 'hero', content);
    act(state, content, haste);
    expect(queries.ac(state, 'hero', content)).toBe(ac + 2);
    expect(queries.speed(state, 'hero', content)).toBe(18);
    expect(d20Test(state, { who: 'hero', kind: 'save', ability: 'dex' }, content).mode).toBe('advantage');
    expect(reasons(state, content, { ...melee, action: 'fireBolt' })).toContain('noActionLeft');
    act(state, content, melee);
    expect(state.combat?.turn.hasteUsed).toBe(true);
    expect(reasons(state, content, melee)).toContain('noActionLeft');
    endConcentration(state, 'hero', content, []);
    expect(queries.ac(state, 'hero', content)).toBe(ac);
  });

  it('ending haste prevents movement and actions through the next turn', () => {
    const { state, hero } = setup();
    act(state, content, haste);
    endConcentration(state, 'hero', content, []);
    expect(activeStatusIds(hero, content, state).has('incapacitated')).toBe(true);
    giveTurn(state, 'hero', content);
    expect(state.combat?.turn.movementLeft).toBe(0);
    expect(reasons(state, content, melee)).not.toEqual([]);
  });

  const guardians = { actor: 'hero', action: 'spiritGuardians', slotLevel: 3 };
  it('guardians damage enemies on contact and at turn end without a second slot', () => {
    const { state, hero } = setup('cleric', 3);
    const first = act(state, content, guardians);
    expect(eventsOf(first, 'roll')[0]?.roll).toMatchObject({ ability: 'wis', who: 'foe' });
    expect(eventsOf(first, 'damage')).toMatchObject([{ target: 'foe', type: 'radiant', parts: [{ dice: '3d8' }] }]);
    giveTurn(state, 'foe', content);
    const end: GameEvent[] = [];
    turnStartRules(state, 'foe', content, undefined, end);
    turnEndRules(state, 'foe', content, undefined, end);
    expect(eventsOf(end, 'damage')).toMatchObject([{ target: 'foe', type: 'radiant', parts: [{ dice: '3d8' }] }]);
    expect(hero.resources.spellSlot?.byLevel?.[2]).toBe(1);
  });

  // Known rules gaps: keep the actual 2024 contracts executable until the engine implements them.
  it('guardians halve enemy speed only inside the emanation', () => {
    const { state, foe } = setup('cleric', 3);
    act(state, content, guardians);
    expect(queries.speed(state, 'foe', content)).toBe(4.5);
    foe.pos = v(0, 0, 10);
    expect(queries.speed(state, 'foe', content)).toBe(9);
  });
});

describe('half-casters', () => {
  it.each(['paladin', 'ranger'])('%s gets a second attack at level 5, not 4', (classId) => {
    for (const level of [4, 5]) {
      const { state } = setup(classId, 1.5, level);
      act(state, content, melee);
      if (level === 5) act(state, content, melee);
      expect(reasons(state, content, melee)).toContain('noActionLeft');
      expect(state.combat?.turn.actionUsed).toBe(1);
    }
  });
  it('lay on hands spends exactly the points selected and a bonus action', () => {
    const { state, hero } = setup('paladin');
    hero.resources.layOnHands = { current: 25, max: 25 };
    hero.hp.current = 4;
    act(state, content, { actor: 'hero', action: 'layOnHands', variant: 'hp15', targets: { entities: ['hero'] } });
    expect(hero.hp.current).toBe(19);
    expect(hero.resources.layOnHands.current).toBe(10);
    expect(state.combat?.turn.bonusUsed).toBe(true);
  });
  it('divine smite needs a melee hit, then adds 2d8 radiant', () => {
    const { state } = setup('paladin');
    const smite = { ...melee, action: 'divineSmite', slotLevel: 1 };
    expect(reasons(state, content, smite)).not.toEqual([]);
    act(state, content, melee);
    expect(eventsOf(act(state, content, smite), 'damage')).toMatchObject([
      { target: 'foe', type: 'radiant', parts: [{ dice: '2d8' }] },
    ]);
  });
  it('hunter’s mark adds force damage only while concentrated', () => {
    const { state } = setup('ranger', 9);
    act(state, content, { ...ranged, action: 'huntersMark', slotLevel: 1 });
    expect(eventsOf(act(state, content, ranged), 'damage')).toMatchObject([
      { type: 'piercing' },
      { type: 'force', parts: [{ dice: '1d6' }] },
    ]);
    endConcentration(state, 'hero', content, []);
    reseed(state, hitSeed);
    expect(eventsOf(act(state, content, ranged), 'damage')).toMatchObject([{ type: 'piercing' }]);
  });
});

describe('level four feats', () => {
  it('offers ASI alongside all five other choices at level four', () => {
    expect(content.classes.fighter?.levels.find((l) => l.level === 4)?.choices).toContainEqual({
      c: 'feature',
      id: 'feat',
      from: 'levelFourFeats',
      count: 1,
    });
    expect(content.lists.levelFourFeats?.items).toEqual(
      expect.arrayContaining(['asi', 'tough', 'alert', 'warCaster', 'greatWeaponMaster', 'sharpshooter']),
    );
    expect(content.features.asi?.origin).toBe('feat');
  });
  it.each([4, 5])('tough includes previous levels at level %i', (level) => {
    const { state, hero } = setup('fighter', 1.5, level);
    hero.features.push('tough');
    const mod = collectModifiers(state, 'hero', content).find((m) => m.source.id === 'tough')?.mod;
    if (mod?.m !== 'hpMax') throw new Error('missing hpMax');
    expect(evaluateValue(mod.add, { state, content, roles: { self: 'hero' } })).toBe(2 * level);
  });
  it('alert adds PB to initiative', () => {
    const { state, hero } = setup('fighter', 1.5, 4);
    const roll = () => d20Test(state, { kind: 'initiative', who: 'hero' }, content).total;
    const initial = roll();
    hero.features.push('alert');
    reseed(state, hitSeed);
    expect(roll()).toBe(initial + 2);
  });
  it('war caster rolls concentration with advantage', () => {
    const { state, hero } = setup('wizard', 9, 4);
    hero.features.push('warCaster');
    act(state, content, { actor: 'hero', action: 'web', slotLevel: 2, targets: { point: v(0, 0, 9) } });
    const out: GameEvent[] = [];
    concentrationCheck(state, 'hero', 10, content, out);
    expect(eventsOf(out, 'roll')[0]?.roll).toMatchObject({ kind: 'concentration', mode: 'advantage' });
  });
  it('great weapon master adds PB to heavy melee damage, not a longsword', () => {
    const damage = (weapon: string, feat: boolean) => {
      const { state, hero } = setup('fighter', 1.5, 4);
      if (feat) hero.features.push('greatWeaponMaster');
      arm(state, 'hero', 'mainHand', weapon);
      return eventsOf(act(state, content, melee), 'damage')[0]?.amount ?? 0;
    };
    expect(damage('greatsword', true)).toBe(damage('greatsword', false) + 2);
    expect(damage('longsword', true)).toBe(damage('longsword', false));
  });
  it('sharpshooter ignores long range disadvantage and creature cover', () => {
    const shot = (feat: boolean) => {
      const { state, hero } = setup('fighter', 30, 4);
      if (feat) hero.features.push('sharpshooter');
      state.entities.blocker = fighter('blocker', 'duel.brute', v(0, 0, 15));
      return eventsOf(act(state, content, ranged), 'roll')[0]?.roll;
    };
    expect(shot(false)).toMatchObject({ mode: 'disadvantage', target: { value: 16 } });
    expect(shot(true)).toMatchObject({ mode: 'normal', target: { value: 14 } });
  });
});
