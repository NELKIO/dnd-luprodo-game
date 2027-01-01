import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyStatus,
  type ContentBundle,
  createRng,
  type GameEvent,
  type GameState,
  resolveMove,
  resumeAfterReaction,
  rollDie,
  startCombat,
  type TargetSpec,
  toMeters,
  validateAction,
} from '../src';
import { damageProp, expireHazards } from '../src/combat/hazards';
import { preparePortent } from '../src/pipeline/decisions';
import { makeSession, turnStartRules } from '../src/pipeline/resolve';
import { rollSave } from '../src/rolls/save';
import { concentrationCheck, endConcentration } from '../src/statuses/concentration';
import { rest } from '../src/world/progression';
import { campaign, meta, required } from './fixtures/campaign';
import {
  arm,
  duelContent,
  duelMap,
  duelState,
  eventsOf,
  fighter,
  giveTurn,
  reseed,
  seedWhere,
  slots,
  v,
} from './fixtures/duel';
import { act, reasons } from './pipeline/helpers';

const path = '../../content/src/index.ts';
const { loadBundle, PUBLIC_PACKS } = await import(path);
const content: ContentBundle = loadBundle([...PUBLIC_PACKS, 'extended-2024']);
Object.assign(content.creatures, duelContent().creatures);
const target = { entities: ['b'] };
const hit = seedWhere([20], ([n]) => n === 17);
const miss = seedWhere([20, 20], ([n, m]) => n === 1 && m === 1);
const map = duelMap();
function setup(classId = 'fighter', level = 5, ...features: string[]) {
  const a = fighter('a', 'duel.fighter', v(10, 0, 10), {
    classes: [{ classId, level }],
    features,
    reactions: [],
    hp: { current: 150, max: 150, temp: 0 },
  });
  a.abilities = { str: 16, dex: 18, con: 12, int: 20, wis: 18, cha: 18 };
  a.actions.push(
    'unarmedStrike',
    'flurryOfBlows',
    'trueStrike',
    'steelWindStrike',
    'wallOfStone',
    'fireBolt',
    'chargeStrike',
    'magicalCunning',
  );
  const b = fighter('b', 'duel.brute', v(11.5, 0, 10), { reactions: [], hp: { current: 500, max: 500, temp: 0 } });
  const s = duelState([a, b], content, hit);
  arm(s, 'a', 'mainHand', 'greatsword');
  const out: GameEvent[] = [];
  const use = (action = 'meleeAttack', targets: TargetSpec = target, variant?: string, slotLevel?: number) => {
    out.push(...act(s, content, { actor: 'a', action, targets, variant, slotLevel }));
    return out;
  };
  const move = (...path: (typeof a.pos)[]) =>
    resolveMove(s, { actor: 'a', kind: 'walk', path }, content, undefined, out);
  const answer = (option?: string) => {
    const p = s.pendingReaction;
    if (!p) throw Error('missing prompt');
    return resumeAfterReaction(s, { promptId: p.id, accept: !!option, option }, content, undefined, out);
  };
  const outside = () => {
    delete s.combat;
    s.mode = 'exploration';
  };
  const takeRest = (kind: 'long' | 'short') => rest({ s, content, map, out }, kind);
  return { a, b, s, out, use, answer, move, outside, takeRest };
}
function has(s: GameState, id: string, status: string) {
  return s.entities[id]?.statuses.some((st) => st.statusId === status);
}
const parts = (events: GameEvent[]) => eventsOf(events, 'damage').flatMap((e) => e.parts);

describe('Diviner: stored faces and deterministic pre-roll decisions', () => {
  it.each([
    [3, 2],
    [13, 2],
    [14, 3],
    [16, 3],
  ])('wizard %i prepares %i dice on a long rest', (level, count) => {
    const { a, takeRest, outside } = setup('wizard', level, 'portent');
    outside();
    const rng = createRng(hit);
    const next = () => Array.from({ length: count }, () => rollDie(rng, 20));
    takeRest('long');
    expect(a.portentDice).toEqual(next());
    expect(a.resources.portentDice).toMatchObject({ max: count, current: count });
    const previous = a.portentDice?.slice();
    takeRest('short');
    expect(a.portentDice).toEqual(previous);
    takeRest('long');
    expect(a.portentDice).toEqual(next());
  });
  it('pauses before RNG, rejects invented faces and consumes exactly one even on a miss', () => {
    const { s, a, use, answer, out } = setup('wizard', 14, 'portent');
    a.portentDice = [1, 16, 16];
    a.resources.portentDice = { current: 3, max: 3 };
    const before = structuredClone(s.rng);
    use();
    expect(s.pendingReaction).toMatchObject({
      reaction: 'portent',
      window: 'beforeRoll',
      options: ['1', '16'],
      trigger: { rollKind: 'attack', actor: 'a' },
    });
    expect(eventsOf(out, 'roll')).toHaveLength(0);
    expect(s.rng).toEqual(before);
    expect(() => answer('18')).toThrow(/badReactionOption/);
    answer('1');
    expect(eventsOf(out, 'roll')[0]?.roll).toMatchObject({ d20: [1], kept: 1 });
    expect(s.rng).toEqual(before);
    const wizard = s.entities.a;
    expect(wizard?.portentDice).toEqual([16, 16]);
    expect(wizard?.resources.portentDice?.current).toBe(2);
    expect(s.combat?.turn.reactionUsed.a).not.toBe(true);
    const session = makeSession(content, undefined, []);
    rollSave(
      s,
      { who: 'b', kind: 'save', ability: 'dex', target: { kind: 'DC', value: 15 } },
      content,
      out,
      session.hooks(),
    );
    expect(wizard?.portentDice).toEqual([16, 16]);
  });
  it('declining retains both faces and the untouched original roll', () => {
    const { a, s, out, use, answer } = setup('wizard', 3, 'portent');
    a.resources.portentDice = { current: 2, max: 2 };
    a.portentDice = [5, 12];
    use();
    answer();
    expect(s.entities.a?.portentDice).toEqual([5, 12]);
    expect(eventsOf(out, 'roll')[0]?.roll.kept).toBe(17);
  });
  it.each(['dialogue', 'lock'])('replays a %s check and its result exactly once', (kind) => {
    const f = campaign();
    const wizard = required(f.s.entities.a);
    wizard.features.push('portent');
    wizard.portentDice = [2, 19];
    wizard.resources.portentDice = { current: 2, max: 2 };
    f.content.dialogues.talk = {
      ...meta,
      id: 'talk',
      start: 'check',
      nodes: {
        check: { kind: 'check', ability: 'cha', dc: 12, onSuccess: 'end', onFail: 'end' },
        end: { kind: 'end' },
      },
    };
    const first = f.play(
      kind === 'lock'
        ? { t: 'interact', verb: 'pickLock', actor: 'a', target: { prop: 'safe' } }
        : { t: 'triggerZone', zoneId: 'entry', actor: 'a' },
    );
    expect(first.state.pendingReaction?.window).toBe('beforeRoll');
    expect(eventsOf(first.events, 'roll')).toHaveLength(0);
    const r = applyCommand(
      first.state,
      { t: 'reaction', promptId: required(first.state.pendingReaction).id, accept: true, option: '19' },
      f.content,
      f.map,
    );
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    expect(eventsOf(r.events, 'roll').map((e) => e.roll.kept)).toEqual([19]);
    if (kind === 'lock') expect(r.state.props.safe?.locked).toBe(false);
    else expect(r.state.dialogue?.lastCheck?.roll.kept).toBe(19);
  });
  it('a prepared enemy save substitution is not an after-roll modifier', () => {
    const { s, a, out } = setup('wizard', 3, 'portent');
    a.reactionPolicy.portent = 'auto';
    a.portentDice = [4, 19];
    a.resources.portentDice = { current: 2, max: 2 };
    const r = rollSave(
      s,
      { who: 'b', kind: 'save', ability: 'wis', target: { kind: 'DC', value: 15 } },
      content,
      out,
      makeSession(content, undefined, []).hooks(),
    );
    expect(r.kept).toBe(4);
    expect(a.portentDice).toEqual([19]);
    preparePortent(s, a, content);
    expect(a.portentDice).toEqual([19]);
  });
});

describe('Monk choices', () => {
  it('Uncanny Metabolism restores all Focus and level + one die at initiative only once per long rest', () => {
    const { a, s, out, outside, answer } = setup('monk', 2, 'uncannyMetabolism');
    a.hp.current = 40;
    a.resources.focus = { current: 0, max: 2 };
    outside();
    const begin = () => startCombat(s, { participants: ['a', 'b'] }, content, out);
    begin();
    expect(s.pendingReaction).toMatchObject({ window: 'initiative', reaction: 'uncannyMetabolism' });
    expect(eventsOf(out, 'roll')).toHaveLength(0);
    answer('restore');
    const monk = s.entities.a;
    if (!monk?.resources.focus) throw Error('missing monk');
    expect(monk.resources.focus.current).toBe(2);
    expect(monk.hp.current).toBe(42 + rollDie(createRng(hit), 6));
    expect(s.combat?.order).toHaveLength(2);
    expect(eventsOf(out, 'combatStarted')).toHaveLength(1);
    outside();
    monk.resources.focus.current = 0;
    begin();
    expect(s.pendingReaction).toBeUndefined();
    expect(monk.resources.focus.current).toBe(0);
  });
  function flurry() {
    const f = setup('monk', 5, 'martialArts', 'openHandTechnique');
    delete f.a.equipment.mainHand;
    f.a.resources.focus = { current: 5, max: 5 };
    reseed(
      f.s,
      seedWhere([20, 8, 20, 8], ([n, , m]) => n === 17 && m === 12),
    );
    return f;
  }
  it('ordinary unarmed attacks cannot activate Open Hand', () => {
    const { s, use } = flurry();
    use('unarmedStrike');
    expect(s.pendingReaction).toBeUndefined();
    expect(has(s, 'b', 'prone')).toBe(false);
  });
  it('each Flurry hit is optional, Addle does not grant another save or cost more Focus', () => {
    const { s, use, out, answer } = flurry();
    use('flurryOfBlows');
    expect(s.pendingReaction?.options).toEqual(['addle', 'push', 'topple']);
    answer('addle');
    expect(s.pendingReaction?.reaction).toBe('openHandTechnique');
    answer();
    expect(has(s, 'b', 'addled')).toBe(true);
    expect(eventsOf(out, 'roll').map((e) => e.roll.kind)).toEqual(['attack', 'attack']);
    expect(s.entities.a?.resources.focus?.current).toBe(4);
  });
  it.each(['push', 'topple'])('Open Hand %s uses the appropriate save and effect', (choice) => {
    const { s, use, out, answer } = flurry();
    reseed(
      s,
      seedWhere([20, 8, 20], ([n, , m]) => n === 17 && m === 2),
    );
    use('flurryOfBlows');
    answer(choice);
    if (s.pendingReaction) answer();
    expect(eventsOf(out, 'roll').find((e) => e.roll.kind === 'save')?.roll.ability).toBe(
      choice === 'push' ? 'str' : 'dex',
    );
    if (choice === 'push') {
      expect(s.entities.b?.pos.x).toBeCloseTo(16);
      expect(eventsOf(out, 'roll').filter((e) => e.roll.kind === 'attack')).toHaveLength(1);
    } else expect(has(s, 'b', 'prone')).toBe(true);
  });
  function deflect(ranged = false) {
    const f = setup('monk', 5, 'deflectAttacks', 'martialArts');
    f.a.reactions = ['deflectAttacks'];
    f.a.reactionPolicy.deflectAttacks = 'auto';
    f.a.resources.focus = { current: 2, max: 5 };
    f.a.resources.reaction = { current: 1, max: 1 };
    delete f.a.equipment.mainHand;
    arm(f.s, 'b', ranged ? 'ranged' : 'mainHand', ranged ? 'longbow' : 'rapier');
    if (ranged) {
      f.b.pos = v(29, 0, 10);
      f.b.abilities.dex = 14;
    }
    giveTurn(f.s, 'b', content);
    reseed(
      f.s,
      seedWhere([20, 8, 10, 20], ([atk, dmg, , save]) => atk === 19 && dmg === 2 && save === 1),
    );
    const attack = () =>
      f.out.push(
        ...act(f.s, content, {
          actor: 'b',
          action: ranged ? 'rangedAttack' : 'meleeAttack',
          targets: { entities: ['a'] },
        }),
      );
    return { ...f, attack };
  }
  it.each([true, false])('zeroed attack allows redirect within the correct reach (ranged=%s)', (ranged) => {
    const { s, attack, answer, out } = deflect(ranged);
    s.entities.c = fighter('c', 'duel.brute', v(ranged ? 29.1 : 12.6, 0, 10));
    attack();
    expect(s.pendingReaction).toMatchObject({ reaction: 'deflectRedirect', options: ['b'] });
    answer('b');
    expect(s.entities.a?.hp.current).toBe(150);
    expect(s.entities.a?.resources.focus?.current).toBe(1);
    expect(eventsOf(out, 'roll').at(-1)?.roll).toMatchObject({ ability: 'dex', kind: 'save', kept: 1 });
    const damage = eventsOf(out, 'damage').at(-1);
    expect(damage?.parts[0]).toMatchObject({ dice: '2d8', type: 'piercing' });
    expect(damage?.amount).toBe((damage?.parts[0]?.rolls.reduce((x, y) => x + y, 0) ?? 0) + 4);
  });
  it('declining redirection still spends the original reaction, not Focus', () => {
    const { s, attack, answer } = deflect();
    attack();
    answer();
    expect(s.entities.a?.resources.focus?.current).toBe(2);
    expect(s.entities.b?.hp.current).toBe(500);
  });
});

describe('Rogue: decisions at Sneak Attack, not on declaration', () => {
  function rogue(level = 14) {
    const f = setup(
      'rogue',
      level,
      'sneakAttack',
      'cunningStrike',
      ...(level >= 11 ? ['improvedCunningStrike'] : []),
      ...(level >= 14 ? ['deviousStrikes'] : []),
    );
    arm(f.s, 'a', 'mainHand', 'rapier');
    f.s.entities.ally = fighter('ally', 'duel.fighter', v(11.5, 0, 11.5));
    return f;
  }
  it('no choice on misses or ineligible hits; decline retains all dice', () => {
    const m = rogue();
    reseed(m.s, miss);
    m.use();
    expect(m.s.pendingReaction).toBeUndefined();
    const n = rogue();
    delete n.s.entities.ally;
    n.use();
    expect(n.s.pendingReaction).toBeUndefined();
    const f = rogue();
    f.use();
    expect(f.s.pendingReaction?.trigger.remainingDice).toBe(7);
    expect(f.s.pendingReaction?.options).not.toContain('cunningStrikePoison');
    f.answer();
    expect(parts(f.out).some((p) => p.dice === '7d6')).toBe(true);
  });
  it('two options debit 2 + 3 dice and cannot repeat', () => {
    const { s, out, use, answer } = rogue();
    use();
    answer('cunningStrikeDaze');
    expect(s.pendingReaction?.trigger.remainingDice).toBe(5);
    expect(s.pendingReaction?.options).not.toContain('cunningStrikeKnockOut');
    expect(s.pendingReaction?.options).not.toContain('cunningStrikeDaze');
    answer('cunningStrikeObscure');
    expect(parts(out).map((p) => p.dice)).toContain('2d6');
    expect(eventsOf(out, 'roll').filter((e) => e.roll.kind === 'save')).toHaveLength(2);
  });
  it('spending all 7 dice keeps weapon damage and immediately withdraws without an extra action', () => {
    const { s, out, use, answer } = rogue();
    const withdrawTo = v(10, 0, 6);
    use('meleeAttack', { ...target, withdrawTo });
    answer('cunningStrikeKnockOut');
    answer('cunningStrikeWithdraw');
    expect(parts(out).map((p) => p.dice)).toContain('1d8');
    expect(parts(out).some((p) => p.dice.endsWith('d6'))).toBe(false);
    expect(s.entities.a?.pos).toEqual(withdrawTo);
    expect(s.entities.a?.grantedActions?.some((g) => g.action === 'withdrawStep')).not.toBe(true);
    expect(eventsOf(out, 'moved')).toHaveLength(1);
    expect(s.combat?.turn.movementLeft).toBe(9);
  });
  it('lets a player pick one free Withdraw destination after the on-hit window', () => {
    const { s, use, answer } = rogue(5);
    use();
    answer('cunningStrikeWithdraw');
    expect(s.entities.a?.pos).toEqual(v(10, 0, 10));
    const point = v(10, 0, 6);
    use('withdrawStep', { point });
    expect(s.entities.a?.pos).toEqual(point);
    expect(s.combat?.turn.movementLeft).toBe(9);
    expect(s.entities.a?.grantedActions?.some((g) => g.action === 'withdrawStep')).not.toBe(true);
  });
  it('level 5 with poisoner’s kit can trade only one die and only for a basic effect', () => {
    const { s, a, out, use, answer } = rogue(5);
    s.items.kit = { id: 'kit', defId: 'poisonersKit' };
    a.inventory.push('kit');
    use();
    expect(s.pendingReaction?.options?.slice().sort()).toEqual([
      'cunningStrikePoison',
      'cunningStrikeTrip',
      'cunningStrikeWithdraw',
    ]);
    answer('cunningStrikePoison');
    expect(parts(out).map((p) => p.dice)).toContain('2d6');
    expect(s.pendingReaction).toBeUndefined();
  });
});

describe('Weapon spells, placement and lasting terrain', () => {
  it.each([
    [1, 0],
    [5, 1],
    [11, 2],
    [17, 3],
  ])('True Strike at %i: greatsword dice and INT plus %i radiant dice', (level, extra) => {
    const { use } = setup('wizard', level);
    const ev = use('trueStrike');
    expect(eventsOf(ev, 'roll')[0]?.roll.ability).toBe('int');
    const dmg = parts(ev);
    expect(dmg[0]).toMatchObject({ dice: '2d6', type: 'slashing' });
    expect(dmg.reduce((sum, p) => sum + p.bonus, 0)).toBe(5);
    expect(dmg.filter((p) => p.type === 'radiant').flatMap((p) => p.rolls)).toHaveLength(extra);
  });
  it.each([undefined, 'rangedRadiant'])('True Strike: bow range, actual damage, optional radiant (%s)', (variant) => {
    const { a, b, s, use } = setup('wizard', 5);
    delete a.equipment.mainHand;
    arm(s, 'a', 'ranged', 'longbow');
    b.pos = v(25, 0, 10);
    const ev = use('trueStrike', target, variant);
    expect(eventsOf(ev, 'roll')[0]?.roll.ability).toBe('int');
    expect(parts(ev)[0]).toMatchObject({ dice: '1d8', type: variant ? 'radiant' : 'piercing' });
    expect(parts(ev)).toContainEqual(expect.objectContaining({ dice: '1d6', type: 'radiant' }));
    giveTurn(s, 'a', content);
    b.pos = v(45, 0, 10);
    expect(reasons(s, content, { actor: 'a', action: 'trueStrike', targets: target, variant })).not.toHaveLength(0);
  });
  it('True Strike requires a real weapon', () => {
    const { a, s } = setup('wizard', 3);
    delete a.equipment.mainHand;
    expect(validateAction(s, 'a', 'trueStrike', target, {}, content).ok).toBe(false);
  });
  it.each([true, false])('Steel Wind Strike: optional landing by the second target (%s)', (teleport) => {
    const { a, s, use } = setup('wizard', 11);
    slots(a, [4, 3, 3, 3, 2]);
    s.entities.c = fighter('c', 'duel.brute', v(10, 0, 17));
    const entities = ['b', 'c'];
    const point = v(11.5, 0, 17);
    for (const bad of [v(10, 0, 17), v(16, 0, 15)])
      expect(validateAction(s, 'a', 'steelWindStrike', { entities, point: bad }, { slotLevel: 5 }, content).ok).toBe(
        false,
      );
    const ev = use('steelWindStrike', { entities, ...(teleport ? { point } : {}) }, undefined, 5);
    expect(eventsOf(ev, 'roll')).toHaveLength(2);
    expect(a.pos).toEqual(teleport ? point : v(10, 0, 10));
    expect(eventsOf(ev, 'moved').filter((e) => e.kind === 'teleport')).toHaveLength(teleport ? 1 : 0);
  });
  it.each([true, false])('Wall of Stone only persists after the entire duration (natural=%s)', (natural) => {
    const { a, s, out, use, outside, takeRest } = setup('wizard', 11);
    slots(a, [4, 3, 3, 3, 2]);
    use('wallOfStone', { point: v(16, 0, 16) }, undefined, 5);
    const wall = s.hazards.find((h) => h.hazard === 'wallOfStone');
    if (!wall || !s.combat) throw Error('wall not placed');
    expect(wall.concentrationOf).toBe('a');
    // Undamaged panels have no entry in props. Damage one before expiry to verify its HP survives.
    damageProp(s, makeSession(content, undefined, []), wall.id, 23, 'force', 'b', out);
    expect(s.props[wall.id]?.hp).toBe(157);
    if (!natural) {
      endConcentration(s, 'a', content, out);
      expect(s.hazards).not.toContain(wall);
      expect(s.props[wall.id]).toBeUndefined();
      return;
    }
    expect(a.concentration?.expiresAtRound).toBe(101);
    s.combat.round = 101;
    expireHazards(s, out, content);
    turnStartRules(s, 'a', content, undefined, out);
    expect(a.concentration).toBeUndefined();
    expect(s.hazards).toContain(wall);
    expect(wall.expiresAtRound).toBeUndefined();
    expect(wall.concentrationOf).toBeUndefined();
    outside();
    takeRest('long');
    expect(s.hazards).toContain(wall);
    expect(s.props[wall.id]?.hp).toBe(157);
  });
  it.each(['chainLightning', 'sunburst', 'incendiaryCloud', 'earthquake'])('%s has a 45 m casting range', (id) => {
    const t = content.actions[id]?.targeting;
    if (!t || !('range' in t) || typeof t.range !== 'object') throw Error('missing range');
    expect(toMeters(t.range)).toBe(45);
  });
});

describe('Optional mastery and weapon feat resolution', () => {
  it.each(['charmed', 'unconscious', 'skip', 'auto'])('Graze on a miss: %s', (mode) => {
    const { a, b, s, out, use } = setup();
    a.weaponMasteries = ['greatsword'];
    reseed(s, miss);
    if (mode === 'skip' || mode === 'auto') a.masteryPolicy = { graze: mode };
    else applyStatus(s, 'b', mode, { sourceId: 'a', duration: 'permanent' }, content, out);
    use();
    expect(b.hp.current).toBe(mode === 'auto' ? 497 : 500);
  });
  it.each(['cleave', 'push', 'topple'] as const)('skip disables %s but does not suppress the base hit', (mastery) => {
    const { a, b, s, use } = setup();
    const weapon = mastery === 'cleave' ? 'greataxe' : mastery === 'push' ? 'heavyCrossbow' : 'quarterstaff';
    arm(s, 'a', mastery === 'push' ? 'ranged' : 'mainHand', weapon);
    a.weaponMasteries = [weapon];
    a.masteryPolicy = { [mastery]: 'skip' };
    if (mastery === 'push') b.pos = v(15, 0, 10);
    const before = { ...b.pos };
    s.entities.other = fighter('other', 'duel.brute', v(11.5, 0, 11.5));
    const ev = use(mastery === 'push' ? 'rangedAttack' : 'meleeAttack');
    expect(eventsOf(ev, 'roll')).toHaveLength(1);
    expect(b.hp.current).toBeLessThan(500);
    expect(b.pos).toEqual(before);
    expect(s.entities.other.hp.current).toBe(30);
  });
  it('Savage Attacker keeps the better complete set of weapon dice only once a turn', () => {
    const { s, use, a } = setup('fighter', 5, 'savageAttacker', 'extraAttack');
    a.weaponMasteries = [];
    reseed(
      s,
      seedWhere(
        [20, 6, 6, 6, 6, 20],
        ([n, x, y, u, w, m]) => n === 17 && x === 1 && y === 2 && u === 5 && (w ?? 0) >= 4 && (m ?? 0) >= 13,
      ),
    );
    const ev = use();
    expect(parts(ev)[0]?.rolls[0]).toBe(5);
    expect(parts(ev).some((p) => p.dice === '1d4')).toBe(false);
    const next = seedWhere([20, 6, 6, 6, 6], ([n, x, y, u]) => n === 17 && x === 1 && y === 1 && u === 6);
    reseed(s, next);
    use();
    expect(eventsOf(ev, 'damage').at(-1)?.parts[0]?.rolls).toEqual([1, 1]);
  });
  it.each([true, false])('Tavern Brawler rerolls a 1 once; push is a separate choice (%s)', (push) => {
    const { s, use, out, answer } = setup('fighter', 5, 'tavernBrawler');
    reseed(
      s,
      seedWhere([20, 4, 4], ([n, x, y]) => n === 17 && x === 1 && y === 4),
    );
    use('unarmedStrike');
    expect(s.pendingReaction?.reaction).toBe('tavernBrawler');
    answer(push ? 'push' : undefined);
    expect(parts(out)[0]).toMatchObject({ dice: '1d4', rolls: [4] });
    expect(eventsOf(out, 'damage')[0]?.amount).toBe(7);
    expect(s.entities.b?.pos.x).toBeCloseTo(push ? 13 : 11.5);
  });
  it('Sentinel stops a real opportunity attack victim', () => {
    const { a, s, out } = setup('fighter', 5, 'sentinel');
    a.reactions = ['opportunityAttack'];
    a.reactionPolicy.opportunityAttack = 'auto';
    a.resources.reaction = { current: 1, max: 1 };
    giveTurn(s, 'b', content);
    resolveMove(s, { actor: 'b', kind: 'walk', path: [v(18, 0, 10)] }, content, undefined, out);
    expect(has(s, 'b', 'sentinelStop')).toBe(true);
    expect(s.combat?.turn.movementLeft).toBe(0);
  });
  it('Sentinel does not stop a foe hit by Riposte', () => {
    const { a, s, out, b } = setup('fighter', 5, 'sentinel', 'riposte');
    a.reactions = ['riposte'];
    a.reactionPolicy.riposte = 'auto';
    a.resources.reaction = { current: 1, max: 1 };
    a.resources.superiorityDice = { current: 1, max: 1 };
    giveTurn(s, 'b', content);
    arm(s, 'b', 'mainHand', 'dagger');
    reseed(
      s,
      seedWhere([20, 20], ([n, m]) => n === 1 && m === 18),
    );
    out.push(...act(s, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['a'] } }));
    expect(b.hp.current).toBeLessThan(500);
    expect(has(s, 'b', 'sentinelStop')).toBe(false);
  });
  it('Charger rejects standing, short, bent and sideways approaches', () => {
    const { s, b, move } = setup('fighter', 5, 'charger');
    b.pos = v(14.5, 0, 10);
    const valid = () => validateAction(s, 'a', 'chargeStrike', target, { variant: 'push' }, content).ok;
    expect(valid()).toBe(false);
    move(v(12.5, 0, 10));
    expect(valid()).toBe(false);
    move(v(12.5, 0, 11), v(13, 0, 11));
    expect(valid()).toBe(false);
    const side = setup('fighter', 5, 'charger');
    side.b.pos = v(13, 0, 11.5);
    side.move(v(13, 0, 10));
    expect(validateAction(side.s, 'a', 'chargeStrike', target, { variant: 'push' }, content).ok).toBe(false);
  });
  it('Charger accepts consecutive straight segments totaling 3 m, adds 1d8 once', () => {
    const { b, move, use, s } = setup('fighter', 5, 'charger');
    b.pos = v(14.5, 0, 10);
    move(v(11, 0, 10));
    move(v(13, 0, 10));
    use('chargeStrike', {}, 'damage');
    expect(parts(use()).map((p) => p.dice)).toContain('1d8');
    expect(has(s, 'a', 'chargerMomentum')).toBe(false);
    expect(s.combat?.turn.chargeFrom).toBeUndefined();
  });
});

describe('Mage Slayer, Spell Sniper and Pact Magic', () => {
  it.each(['int', 'wis', 'cha'] as const)(
    'Mage Slayer rescues a failed %s save once per short rest, not physical saves',
    (ability) => {
      const { s, a, out, takeRest } = setup('fighter', 5, 'mageSlayer');
      a.reactionPolicy.mageSlayer = 'auto';
      s.rng.bias = 'min';
      const save = (ab: typeof ability | 'dex') =>
        rollSave(s, { who: 'a', kind: 'save', ability: ab, target: { kind: 'DC', value: 30 } }, content, out).outcome;
      expect(save('dex')).not.toBe('success');
      expect(save(ability)).toBe('success');
      expect(save(ability)).not.toBe('success');
      takeRest('short');
      expect(save(ability)).toBe('success');
    },
  );
  it('Mage Slayer imposes disadvantage only on concentration saves caused by its owner', () => {
    const { s, b, out } = setup('fighter', 5, 'mageSlayer');
    for (const source of [undefined, 'a']) {
      b.concentration = { actionId: 'bless', statusIds: [] };
      concentrationCheck(s, 'b', 5, content, out, undefined, source);
    }
    expect(eventsOf(out, 'roll').map((e) => e.roll.mode)).toEqual(['normal', 'disadvantage']);
  });
  it('Spell Sniper ignores creature cover and adds 18 m without a flat +1', () => {
    const f = setup('wizard', 5, 'spellSniper');
    const plain = setup('wizard', 5);
    for (const { b, s } of [f, plain]) {
      b.pos = v(60, 0, 10);
      s.entities.c = fighter('c', 'duel.fighter', v(15, 0, 10));
    }
    expect(validateAction(plain.s, 'a', 'fireBolt', target, {}, content).ok).toBe(false);
    const far = eventsOf(f.use('fireBolt'), 'roll')[0]?.roll;
    plain.b.pos = v(25, 0, 10);
    const near = eventsOf(plain.use('fireBolt'), 'roll')[0]?.roll;
    expect(far?.total).toBe(near?.total);
    expect(far?.target?.value).toBe((near?.target?.value ?? 0) - 2);
    giveTurn(f.s, 'a', content);
    f.b.pos = v(66, 0, 10);
    expect(validateAction(f.s, 'a', 'fireBolt', target, {}, content).ok).toBe(false);
  });
  it.each([
    [2, 1, 2],
    [5, 3, 2],
    [11, 5, 3],
    [16, 5, 3],
  ])('Magical Cunning at warlock level %i restores ceil(max/2) pact slots', (level, circle, count) => {
    const { s, a, outside, use, takeRest } = setup('warlock', level, 'magicalCunning');
    const byLevelMax = Array(circle).fill(0);
    byLevelMax[circle - 1] = count;
    const pool = { current: 0, max: count, byLevel: Array(circle).fill(0), byLevelMax };
    a.resources.spellSlot = pool;
    const valid = () => validateAction(s, 'a', 'magicalCunning', {}, {}, content).ok;
    expect(valid()).toBe(false);
    outside();
    expect(valid()).toBe(true);
    use('magicalCunning', {});
    expect(pool.current).toBe(Math.ceil(count / 2));
    expect(pool.byLevel[circle - 1]).toBe(Math.ceil(count / 2));
    expect(valid()).toBe(false);
    takeRest('short');
    pool.current = 0;
    pool.byLevel.fill(0);
    expect(valid()).toBe(false);
    takeRest('long');
    pool.current = 0;
    pool.byLevel.fill(0);
    expect(valid()).toBe(true);
  });
});
