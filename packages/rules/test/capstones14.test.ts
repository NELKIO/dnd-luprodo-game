import { describe, expect, it } from 'vitest';
import {
  activeStatusIds,
  applyStatus,
  type ContentBundle,
  type Creature,
  collectModifiers,
  d20Test,
  evaluateValue,
  type GameEvent,
  resistanceOf,
  type TargetSpec,
  tickStatuses,
} from '../src';
import { dealDamage } from '../src/pipeline/damage';
import { makeSession } from '../src/pipeline/resolve';
import { openWindowIn } from '../src/pipeline/windows';
import { speedOf } from '../src/queries/speed';
import { arm, duelContent, duelState, eventsOf, fighter, giveTurn, reseed, seedWhere, slots, v } from './fixtures/duel';
import { act, reasons } from './pipeline/helpers';

const path = '../../content/src/index.ts';
const { loadBundle, PUBLIC_PACKS } = await import(path);
const content: ContentBundle = loadBundle([...PUBLIC_PACKS, 'extended-2024']);
Object.assign(content.creatures, duelContent().creatures);
const pool = (current = 1) => ({ current, max: current });
const target = { entities: ['b'] };
const point = { point: v(4, 0, 9) };
function setup(classId: string, ...features: string[]) {
  const a = fighter('a', 'duel.fighter', v(4, 0, 2), {
    classes: [{ classId, level: 14 }],
    features,
    reactions: [],
    hp: { max: 500, current: 500, temp: 0 },
  });
  a.abilities = { str: 20, dex: 18, con: 18, wis: 20, int: 20, cha: 20 };
  const b = fighter('b', 'duel.brute', v(4, 0, 3.5), { reactions: [], hp: { max: 500, current: 500, temp: 0 } });
  const ally = fighter('friend', 'duel.fighter', v(5.5, 0, 2), { reactions: [] });
  for (const id of features) {
    for (const grant of content.features[id]?.grants?.resources ?? []) a.resources[grant.res] = pool();
    a.reactionPolicy[id] = 'auto';
  }
  a.actions.push(
    'rage',
    'fireball',
    'summonAberration',
    'mirrorImage',
    'moonlightStep',
    'resonantToll',
    'magicMissile',
    'fireBolt',
  );
  slots(a, [4, 3, 3, 3, 2, 1]);
  const s = duelState([a, b, ally], content);
  s.rng.bias = 'min';
  arm(s, 'a', 'mainHand', 'longsword');
  const out: GameEvent[] = [];
  const session = makeSession(content, undefined, []);
  const use = (action: string, targets: TargetSpec = {}, variant?: string) =>
    act(s, content, { actor: 'a', action, targets, variant });
  const status = (c: Creature, id: string) => activeStatusIds(c, content).has(id);
  const add = (c: Creature, id: string) => applyStatus(s, c.id, id, { duration: { minutes: 1 } }, content, out);
  const turn = (id = 'a') => giveTurn(s, id, content);
  const wound = (c: Creature) =>
    dealDamage(
      s,
      session,
      { source: 'b', target: c.id, groups: [{ type: 'force', amount: c.hp.current, parts: [] }], crit: false },
      out,
    );
  return { a, b, ally, s, out, session, use, status, add, turn, wound };
}

describe('level 14 paths: action windows and resource boundaries', () => {
  it('Presence uses Strength and repeats at victim turn end, then recharges from Rage', () => {
    const { a, b, s, ally, use, status, turn, out } = setup('barbarian', 'intimidatingPresence');
    a.resources.rage = pool();
    const ev = use('intimidatingPresence');
    expect(eventsOf(ev, 'roll')[0]?.roll.target?.value).toBe(18);
    expect(status(b, 'frightened')).toBe(true);
    expect(status(ally, 'frightened')).toBe(false);
    s.rng.bias = 'max';
    tickStatuses(s, { phase: 'turnEnd', actor: b.id }, content, out);
    expect(status(b, 'frightened')).toBe(false);
    turn();
    use('intimidatingPresence');
    expect(a.resources.rage.current).toBe(0);
  });
  it('Ram is chosen once after entering rage and knocks down without a second roll', () => {
    const { a, b, s, use, status } = setup('barbarian', 'powerOfTheWilds');
    a.resources.rage = pool();
    use('rage');
    use('powerOfTheWilds', {}, 'wildRam');
    expect(reasons(s, content, { actor: 'a', action: 'powerOfTheWilds' })).toContain('actionUnavailable');
    s.rng.bias = 'max';
    use('meleeAttack', target);
    expect(status(b, 'prone')).toBe(true);
  });
  it('Tree carries neighbours on the free opening but cannot carry again that rage', () => {
    const { a, ally, s, use, turn } = setup('barbarian', 'travelAlongTheTree');
    a.resources.rage = pool();
    use('rage');
    use('travelAlongTheTree', point, 'group');
    expect(a.pos.z).toBe(9);
    expect(ally.pos.z).toBeGreaterThan(6);
    turn();
    expect(
      reasons(s, content, {
        actor: 'a',
        action: 'travelAlongTheTree',
        targets: { point: v(4, 0, 13) },
        variant: 'group',
      }),
    ).toContain('limitReached');
    use('travelAlongTheTree', { point: v(4, 0, 13) });
    expect(s.combat?.turn.bonusUsed).toBe(true);
  });
  it('Divine form revives a nearby ally at the cost of a reaction and a real zealot die', () => {
    const { a, s, use, ally, wound, add } = setup('barbarian', 'rageOfTheGods');
    a.resources.zealotDice = pool();
    add(a, 'rage');
    use('rageOfTheGods');
    expect(resistanceOf(s, 'a', 'radiant', content).resist).toBe(true);
    wound(ally);
    expect(ally.hp.current).toBe(1);
    expect(a.resources.zealotDice.current).toBe(0);
    expect(s.combat?.turn.reactionUsed.a).toBe(true);
  });
  it('Peerless Skill pays only on a changed outcome, never on a save', () => {
    const { s, a, session, out } = setup('bard', 'peerlessSkill');
    a.resources.bardicInspiration = pool();
    const attempt = (kind: 'check' | 'save', dc: number) => {
      const roll = d20Test(s, { kind, who: 'a', ability: 'str', target: { kind: 'DC', value: dc } }, content);
      openWindowIn(s, session, 'afterRoll', { actor: 'a', roll }, out);
      return roll;
    };
    expect(attempt('save', 40).mods.some((x) => x.label === 'rules.roll.reaction')).toBe(false);
    expect(attempt('check', 40).total).toBe(9);
    expect(a.resources.bardicInspiration.current).toBe(1);
    expect(attempt('check', 9).outcome).toBe('success');
    expect(a.resources.bardicInspiration.current).toBe(0);
  });
  it('Evasion aura reaches allies, not enemies, and ends on incapacitation', () => {
    const { s, a, ally, b, add } = setup('bard', 'leadingEvasion');
    const evade = (c: Creature) =>
      collectModifiers(s, c.id, content).some((x) => x.mod.m === 'tag' && x.mod.tags.includes('evasion'));
    expect([evade(a), evade(ally), evade(b)]).toEqual([true, true, false]);
    add(a, 'stunned');
    expect(evade(ally)).toBe(false);
  });
  it('Majesty intercepts the first attack and rejects further attempts after a failed save', () => {
    const { s, use, turn, b } = setup('bard', 'unbreakableMajesty');
    use('unbreakableMajesty');
    turn('b');
    arm(s, 'b', 'mainHand', 'longsword');
    b.actions.push('meleeAttack');
    const cmd = { actor: 'b', action: 'meleeAttack', targets: { entities: ['a'] } };
    expect(eventsOf(act(s, content, cmd), 'roll').map((x) => x.roll.kind)).toEqual(['save']);
    expect(reasons(s, content, cmd)).toContain('invalidTarget');
  });
  it('Battle Magic grants one weapon attack even after a cantrip', () => {
    const { s, use } = setup('bard', 'battleMagic');
    use('fireBolt', target);
    use('battleMagic', target);
    expect(s.combat?.turn.bonusUsed).toBe(true);
    expect(reasons(s, content, { actor: 'a', action: 'battleMagic', targets: target })).toContain('actionUnavailable');
  });
  it('Moonlight Step carries an ally and wild attacks gain radiant dice once per turn', () => {
    const { a, s, use, ally, add, b } = setup('druid', 'lunarForm');
    a.resources.moonlightStep = pool();
    use('moonlightStep', point, 'companion');
    expect(ally.pos.z).toBeGreaterThan(6);
    b.pos = v(4, 0, 10.5);
    add(a, 'wildShape');
    s.rng.bias = 'max';
    const hit = use('beastBite', target);
    expect(eventsOf(hit, 'damage').some((e) => e.type === 'radiant' && e.parts.some((p) => p.dice === '4d10'))).toBe(
      true,
    );
  });
  it('Vines move cover and resistance without granting either to enemies', () => {
    const { a, b, s, use, ally } = setup('druid', 'naturesSanctuary');
    a.resources.wildShape = pool();
    use('naturesSanctuary', { point: { ...ally.pos } });
    expect(resistanceOf(s, ally.id, 'fire', content).resist).toBe(true);
    expect(resistanceOf(s, b.id, 'fire', content).resist).toBe(false);
    expect(collectModifiers(s, ally.id, content).some((x) => x.mod.m === 'ac' && x.mod.add === 2)).toBe(true);
    use('moveSanctuary', point);
    expect(resistanceOf(s, ally.id, 'fire', content).resist).toBe(false);
  });
  it('Oceanic Gift grants real wide auras to both for two uses; Starry Form alone grants physical resistance', () => {
    const { a, ally, use, status, s, add } = setup('druid', 'oceanicGift', 'fullOfStars');
    a.resources.wildShape = pool(2);
    use('oceanicGift', { entities: [ally.id] }, 'both');
    expect(status(ally, 'seaAuraWide') && status(a, 'seaAuraWide')).toBe(true);
    expect(a.resources.wildShape.current).toBe(0);
    expect(resistanceOf(s, a.id, 'piercing', content).resist).toBe(false);
    add(a, 'starDragon');
    expect(resistanceOf(s, a.id, 'piercing', content).resist).toBe(true);
  });
  it('Dragon Wings recharges at 3 SP and gives a 60 ft flight budget', () => {
    const { a, use, s, turn } = setup('sorcerer', 'dragonWings');
    a.resources.sorceryPoints = pool(4);
    use('dragonWings');
    expect(speedOf(s, a.id, content)).toBe(18);
    turn();
    use('dragonWings');
    expect(a.resources.sorceryPoints.current).toBe(1);
  });
  it('Revelation charges per selected mutation and escapes grapples', () => {
    const { a, s, use, status, add } = setup('sorcerer', 'revelationInFlesh');
    a.resources.sorceryPoints = pool(4);
    add(a, 'grappled');
    use('revelationInFlesh', {}, 'all');
    expect(a.resources.sorceryPoints.current).toBe(1);
    expect(status(a, 'grappled')).toBe(false);
    expect(speedOf(s, a.id, content)).toBe(15);
    expect(status(a, 'fleshSight')).toBe(true);
  });
  it('Trance floors checks and suppresses advantage without cancelling disadvantage', () => {
    const { s, use } = setup('sorcerer', 'tranceOfOrder');
    use('tranceOfOrder');
    expect(d20Test(s, { who: 'a', kind: 'check', ability: 'int' }, content).kept).toBe(10);
    expect(
      d20Test(
        s,
        { who: 'b', kind: 'attack', attack: { kind: 'unarmed' }, against: 'a', advantage: true, disadvantage: true },
        content,
      ).mode,
    ).toBe('disadvantage');
  });
  it('Controlled Chaos recharges Tides and never blasts allies', () => {
    const { a, ally, use, b } = setup('sorcerer', 'controlledChaos', 'wildMagicSurge');
    a.resources.tidesOfChaos = { current: 0, max: 1 };
    a.hp.temp = 12;
    const before = ally.hp.current;
    use('magicMissile', { entities: ['b', 'b', 'b'] });
    expect(a.resources.tidesOfChaos.current).toBe(1);
    expect(ally.hp.current).toBe(before);
    expect(b.hp.current).toBeLessThan(494);
  });
  it('Hurl includes the hit before temporary banishment, then returns the target after next turn', () => {
    const { s, use, b, out, status } = setup('warlock', 'hurlThroughHell');
    reseed(
      s,
      seedWhere([20, 20], ([hit, save]) => hit === 19 && save === 1),
    );
    const ev = use('meleeAttack', target);
    expect(eventsOf(ev, 'damage').some((x) => x.type === 'psychic')).toBe(true);
    expect(eventsOf(ev, 'damage').some((x) => x.type === 'slashing')).toBe(true);
    expect(status(b, 'banished')).toBe(true);
    tickStatuses(s, { phase: 'turnEnd', actor: 'a' }, content, out);
    expect(status(b, 'banished')).toBe(true);
    tickStatuses(s, { phase: 'turnEnd', actor: 'a' }, content, out);
    expect(status(b, 'banished')).toBe(false);
    expect(b.fled).not.toBe(true);
  });
  it('A single slotted Illusion opens free Misty Step and one short-rest solid wall', () => {
    const { a, s, use } = setup('warlock', 'bewitchingMagic', 'illusoryReality');
    use('mirrorImage');
    const left = a.resources.spellSlot?.current;
    use('bewitchingMagic', point);
    expect(a.resources.spellSlot?.current).toBe(left);
    expect(s.combat?.turn.bonusUsed).toBe(false);
    use('illusoryReality', { point: v(4, 0, 12) });
    expect(s.hazards[0]).toMatchObject({ hazard: 'wallOfForce', radius: 3, shape: 'line' });
  });
  it('Searing Vengeance heals and stands up an ally only once, blinding nearby enemies', () => {
    const { a, b, ally, wound, status, add } = setup('warlock', 'searingVengeance');
    add(ally, 'prone');
    wound(ally);
    expect(ally.hp.current).toBe(Math.floor(ally.hp.max / 2));
    expect(status(ally, 'prone')).toBe(false);
    expect(status(b, 'blinded')).toBe(true);
    expect(b.hp.current).toBe(493);
    wound(a);
    expect(a.hp.current).toBe(0);
  });
  it('Thrall spawns without concentration, expires in ten rounds and augments attacks in reach', () => {
    const { s, a, b, use } = setup('warlock', 'createThrall');
    use('createThrall');
    use('summonAberration', { point: v(5.5, 0, 3.5) });
    const pet = Object.values(s.entities).find((x) => x.summon);
    expect(a.concentration).toBeUndefined();
    expect(pet?.hp.temp).toBe(14);
    expect(pet?.summon?.expiresAtRound).toBe((s.combat?.round ?? 1) + 10);
    giveTurn(s, 'a', content);
    s.rng.bias = 'max';
    expect(
      eventsOf(use('meleeAttack', target), 'damage').some(
        (e) => e.target === b.id && e.type === 'psychic' && e.amount === 12,
      ),
    ).toBe(true);
  });
  it('Overchannel maximizes each dart, then scales backlash by cast level and repeat count', () => {
    const { a, b, use, turn } = setup('wizard', 'overchannel');
    for (let i = 0; i < 3; i++) {
      turn();
      use('overchannel');
      use('magicMissile', { entities: ['b', 'b', 'b'] });
    }
    expect(b.hp.current).toBe(455);
    expect(a.hp.current).toBe(494);
  });
  it('Spell Resistance is spell-only, Greater Portent scales at 14', () => {
    const { s, a } = setup('wizard', 'spellResistance', 'greaterPortent');
    expect(resistanceOf(s, a.id, 'fire', content, 'b', { action: 'fireball' }).resist).toBe(true);
    expect(resistanceOf(s, a.id, 'fire', content, 'b', { action: 'meleeAttack' }).resist).toBe(false);
    expect(d20Test(s, { who: a.id, kind: 'save', ability: 'dex', event: { action: 'fireball' } }, content).mode).toBe(
      'advantage',
    );
    const max = content.resources.portentDice?.max ?? 0;
    const ctx = { state: s, content, roles: { self: a.id } };
    expect(evaluateValue(max, ctx)).toBe(3);
    const cl = a.classes[0];
    if (cl) cl.level = 13;
    expect(evaluateValue(max, ctx)).toBe(2);
  });
  it('Grand Carillon splits foes and friends; expanded Toll targets two enemies', () => {
    const { s, a, b, ally, use, status, add, turn } = setup('wizard', 'grandCarillon', 'echoingSanctuary');
    add(ally, 'charmed');
    add(ally, 'frightened');
    use('grandCarillon');
    expect(ally.hp.temp).toBe(28);
    expect(status(ally, 'frightened') || status(ally, 'charmed')).toBe(false);
    expect(b.hp.current).toBe(490);
    expect(status(b, 'stunned')).toBe(true);
    expect(b.pos.z).toBeGreaterThan(7);
    turn();
    ally.faction = 'hostile';
    a.resources.resonantToll = pool();
    const ev = use('resonantToll', { entities: ['b', 'friend'] });
    expect(eventsOf(ev, 'damage').map((x) => x.amount)).toEqual([4, 4]);
    expect(reasons(s, content, { actor: 'a', action: 'grandCarillon', slotLevel: 4 })).toContain('slotTooLow');
  });
});
