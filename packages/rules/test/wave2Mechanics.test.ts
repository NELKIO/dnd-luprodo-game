import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyDamage,
  applyStatus,
  beginTurn,
  type ContentBundle,
  checkCombatEnd,
  d20Test,
  endConcentration,
  endTurn,
  type GameEvent,
  isGameState,
  killCreature,
  levelUp,
  ownActions,
  queries,
  resolveMove,
  rest,
  sharedTurnGroup,
  startCombat,
  switchTurnActor,
  turnEndRules,
  turnStartRules,
  usageOf,
  validateAction,
} from '../src';
import { insertSummon } from '../src/combat/summons';
import { required } from './fixtures/campaign';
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
const hit = seedWhere([20], ([r]) => r === 18);
const miss = seedWhere([20], ([r]) => r === 1);
const target = (action: string, ...ids: string[]) => ({
  actor: 'a',
  action,
  targets: { entities: ids.length ? ids : ['b'] },
});
const point = (action: string, z: number, slotLevel?: number) => ({
  actor: 'a',
  action,
  targets: { point: v(4, 0, z) },
  ...(slotLevel ? { slotLevel } : {}),
});
function setup(classId = 'wizard', distance = 9, level = 5) {
  const a = fighter('a', 'duel.fighter', v(4, 0, 2), { classes: [{ classId, level }], reactions: [] });
  a.abilities.wis = 18;
  a.actions.push(
    'spiritualWeapon',
    'fireBolt',
    'moonbeam',
    'callLightning',
    'hungerOfHadar',
    'tollTheDead',
    'quickenedSpell',
    'eldritchBlast',
    'hex',
    'huntersMark',
    'tripAttack',
    'stunningStrike',
    'divineSmite',
    'escapeGrapple',
    'wildShape',
    'hailOfThorns',
    'chromaticOrb',
    'fogCloud',
    'shillelagh',
    'web',
    'starryWisp',
    'preserveLife',
    'spiritGuardians',
  );
  slots(a, [4, 3, 3, 2]);
  const enemy = (id: string, x: number) =>
    fighter(id, 'duel.brute', v(x, 0, 2 + distance), { hp: { max: 200, current: 200, temp: 0 }, reactions: [] });
  const b = enemy('b', 4),
    c = enemy('c', 5.5);
  const s = duelState([a, b, c], content, hit);
  const out: GameEvent[] = [];
  const d = { s, content, map: duelMap(), out };
  const reset = () => giveTurn(s, 'a', content);
  const use = (action: string, variant?: string) =>
    act(s, content, { actor: 'a', action, ...(variant ? { variant } : {}) });
  return { a, b, c, s, d, out, reset, use };
}
const damage = (events: GameEvent[]) => eventsOf(events, 'damage');
const attacks = (events: GameEvent[]) =>
  eventsOf(events, 'roll')
    .map((e) => e.roll)
    .filter((r) => r.kind === 'attack');
function summon() {
  const env = setup('cleric');
  const events = act(env.s, content, point('spiritualWeapon', 6.5, 3), env.d.map);
  const token = Object.values(env.s.entities).find((x) => x.summon);
  if (!token) throw new Error('No token');
  return { ...env, events, token };
}

describe('summons', () => {
  it('shares initiative, not action economy; moves, attacks with caster snapshot, restores owner turn', () => {
    const { s, d, a, token: t, events, out } = summon();
    expect(t).toMatchObject({
      templateId: 'spiritualWeaponToken',
      controller: a.controller,
      faction: a.faction,
      summon: {
        ownerId: a.id,
        sourceAction: 'spiritualWeapon',
        slotLevel: 3,
        spellMod: 4,
        proficiency: 3,
        concentrationOf: a.id,
        expiresAtRound: 11,
      },
    });
    expect(isGameState(JSON.parse(JSON.stringify(s)))).toBe(true);
    expect(s.party.members).not.toContain(t.id);
    expect(eventsOf(events, 'flag')).toContainEqual(expect.objectContaining({ key: `spawn:spawn:${t.id}` }));
    expect(damage(events)).toEqual([]);
    expect(s.combat?.order[1]).toMatchObject({ entityId: t.id, initiative: 20 });
    expect(sharedTurnGroup(s)).toEqual([a.id, t.id]);
    switchTurnActor(d, t.id);
    expect(s.combat?.turn.movementLeft).toBe(6);
    const strike = { ...target('spiritualWeaponStrike'), actor: t.id };
    expect(reasons(s, content, strike)).toContain('tooFar');
    resolveMove(s, { actor: t.id, kind: 'walk', path: [t.pos, v(4, 0, 9.5)] }, content, undefined, out);
    a.abilities.wis = 8;
    applyStatus(s, 'a', 'poisoned', {}, content, out);
    reseed(s, hit);
    const e = act(s, content, strike);
    expect(attacks(e)[0]).toMatchObject({ mode: 'normal', total: 25 });
    const packet = damage(e)[0];
    const dice = packet?.parts.flatMap((x) => x.rolls) ?? [];
    expect(dice).toHaveLength(2);
    expect(packet?.amount).toBe(4 + dice.reduce((x, y) => x + y, 0));
    expect(reasons(s, content, strike)).toContain('noActionLeft');
    switchTurnActor(d, a.id);
    expect(s.combat?.turn).toMatchObject({ actionUsed: 0, bonusUsed: true });
    endConcentration(s, a.id, content, out);
    expect(s.combat?.groupTurns?.[t.id]).toBeUndefined();
    expect(eventsOf(out, 'flag')).toContainEqual(expect.objectContaining({ key: `spawn:despawn:${t.id}` }));
    endTurn(d, a.id);
    expect(s.combat?.turn.actorId).toBe('b');
  });
  it('resumes a paused owner when the active token dies to a turn-start hazard', () => {
    const { s, d, a, token: t } = summon();
    t.hp.current = 1;
    s.hazards.push({ id: 'cold', hazard: 'voidHunger', center: t.pos, radius: 1, ownerId: 'b', slotLevel: 3 });
    const result = applyCommand(s, { t: 'switchTurnActor', actor: t.id }, content, d.map);
    if (!result.ok) throw new Error(JSON.stringify(result.reasons));
    expect(result.state.entities[t.id]).toBeUndefined();
    expect(result.state.combat?.turn).toMatchObject({ actorId: a.id, bonusUsed: true });
    expect(result.state.combat?.order.map((x) => x.entityId)).toEqual(['a', 'b', 'c']);
  });
  it.each(['death', 'expiry', 'replace', 'end', 'owner'] as const)('cleans up on %s', (kind) => {
    const { s, d, a, token: t, out, reset } = summon();
    if (kind === 'death') applyDamage(s, t.id, { type: 'force', amount: 100, parts: [], crit: false }, content, out);
    if (kind === 'expiry' && s.combat) {
      s.combat.round = 11;
      beginTurn(s, content, out, undefined, true);
    }
    if (kind === 'replace') {
      reset();
      out.push(...act(s, content, point('spiritualWeapon', 11, 2)));
    }
    if (kind === 'end') {
      killCreature(s, 'b', content, out);
      killCreature(s, 'c', content, out);
      expect(checkCombatEnd(d)).toBe(true);
    }
    if (kind === 'owner') killCreature(s, 'a', content, out);
    expect(s.entities[t.id]).toBeUndefined();
    expect(s.combat?.order.some((x) => x.entityId === t.id)).not.toBe(true);
    expect(eventsOf(out, 'despawned')).toHaveLength(1);
    if (kind === 'replace') {
      const tokens = Object.values(s.entities).filter((c) => c.summon);
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.pos).not.toEqual(s.entities.b?.pos);
    } else expect(a.concentration).toBeUndefined();
  });
});

describe('forms and class resources', () => {
  it('wolf: no Moon-only form or spells; Pack Tactics, voluntary reversion and incapacitation', () => {
    const { s, a, c, out, reset, use } = setup('druid', 1.5);
    a.resources.wildShape = { current: 2, max: 2 };
    expect(reasons(s, content, { actor: 'a', action: 'wildShape', variant: 'direWolf' }).length).toBeGreaterThan(0);
    use('wildShape', 'wolf');
    expect(a.hp.temp).toBe(5);
    expect(queries.speed(s, 'a', content)).toBe(12);
    expect(a.statuses.find((x) => x.statusId === 'wildShape')?.params?.form).toBe('wolf');
    expect(reasons(s, content, target('fireBolt'))).toContain('spellcastingBlocked');
    c.faction = 'party';
    expect(attacks(act(s, content, target('beastBite')))[0]?.mode).toBe('advantage');
    reset();
    use('revertWildShape');
    expect(ownActions(s, a, content)).not.toContain('beastBite');
    reset();
    a.features.push('circleForms');
    use('wildShape', 'direWolf');
    expect(queries.speed(s, 'a', content)).toBe(15);
    expect(a.hp.temp).toBe(15);
    expect(reasons(s, content, target('starryWisp'))).toEqual([]);
    applyStatus(s, 'a', 'holdPerson', { sourceId: 'b' }, content, out);
    expect(a.statuses.some((x) => x.statusId === 'wildShape')).toBe(false);
    expect(a.grantedActions).toEqual([]);
  });
  it('dire bite ignores the equipped whip, uses Wisdom and adds radiant damage', () => {
    const { s, a, b, use } = setup('druid', 3.5);
    a.features.push('circleForms');
    a.resources.wildShape = { current: 1, max: 1 };
    arm(s, 'a', 'mainHand', 'whip');
    a.proficiencies.weapons = [];
    use('wildShape', 'direWolf');
    expect(reasons(s, content, target('direBite'))).toContain('tooFar');
    b.pos = v(4, 0, 3.5);
    reseed(s, hit);
    const events = act(s, content, target('direBite'));
    expect(attacks(events)[0]).toMatchObject({ ability: 'wis', total: 25 });
    expect(damage(events).map((e) => e.type)).toEqual(['piercing', 'radiant']);
  });
  it.each([true, false])('Shield against Magic Missile respects Wild Shape (%s)', (transformed) => {
    const { s, a, b, use } = setup('druid', 6);
    a.reactions = ['shield'];
    a.reactionPolicy.shield = 'auto';
    a.resources.wildShape = { current: 1, max: 1 };
    if (transformed) use('wildShape', 'wolf');
    b.actions.push('magicMissile');
    b.classes = [{ classId: 'wizard', level: 3 }];
    slots(b, [1]);
    giveTurn(s, 'b', content);
    const events = act(s, content, { actor: 'b', action: 'magicMissile', targets: { entities: ['a', 'a', 'a'] } });
    expect(eventsOf(events, 'reactionUsed')).toHaveLength(transformed ? 0 : 1);
    expect(damage(events)).toHaveLength(transformed ? 3 : 0);
  });
  it('quickening is consumed only by one action spell', () => {
    const { a, s, use } = setup('sorcerer');
    a.resources.sorceryPoints = { max: 4, current: 4 };
    use('dash');
    use('quickenedSpell');
    expect(reasons(s, content, { actor: 'a', action: 'dash' })).toContain('noActionLeft');
    act(s, content, target('fireBolt'));
    expect(reasons(s, content, target('fireBolt'))).toContain('noActionLeft');
    expect(a.resources.sorceryPoints.current).toBe(2);
  });
  it.each([
    ['fighter', 'tripAttack', 'superiorityDice'],
    ['monk', 'stunningStrike', 'focus'],
  ] as const)('%s spends on hit only', (cls, action, res) => {
    const { a, s, b, d } = setup(cls, 1.5);
    arm(s, 'a', 'mainHand', 'quarterstaff');
    a.weaponMasteries = [];
    const pool = { max: 2, current: 2 };
    a.resources[res] = pool;
    reseed(s, miss);
    act(s, content, target(action));
    expect(pool.current).toBe(2);
    endTurn(d, 'a');
    endTurn(d, 'b');
    endTurn(d, 'c');
    if (action === 'tripAttack') b.size = 'huge';
    reseed(s, hit);
    const e = act(s, content, target(action));
    expect(pool.current).toBe(1);
    expect(damage(e).length).toBeGreaterThan(0);
    if (action === 'tripAttack') expect(eventsOf(e, 'roll')).toHaveLength(1);
  });
  it('a missed Stunning Strike can be retried; a successful save still halves speed', () => {
    const { s, a } = setup('monk', 1.5);
    a.resources.focus = { current: 2, max: 2 };
    reseed(s, miss);
    act(s, content, target('stunningStrike'));
    reseed(
      s,
      seedWhere([20, 8, 20], (r) => r[0] === 18 && r[2] === 20),
    );
    const events = act(s, content, target('stunningStrike'));
    expect(eventsOf(events, 'roll').at(-1)?.roll.outcome).toBe('success');
    expect(a.resources.focus.current).toBe(1);
    expect(queries.speed(s, 'b', content)).toBe(4.5);
    expect(reasons(s, content, target('stunningStrike'))).toContain('limitReached');
  });
  it('grappling and shoving share an Extra Attack action', () => {
    const { s, a } = setup('fighter', 1.5);
    s.houseRules.shoveAsBonusAction = false;
    a.actions.push('grapple', 'shove');
    act(s, content, target('grapple'));
    expect(s.combat?.turn.attacksLeft).toBe(1);
    act(s, content, target('shove'));
    expect(s.combat?.turn.attacksLeft).toBe(0);
    expect(reasons(s, content, target('grapple'))).toContain('noActionLeft');
  });
  it('the BG3 bonus-action shove does not consume an attack', () => {
    const { s, a } = setup('fighter', 1.5);
    a.actions.push('grapple', 'shove');
    act(s, content, target('grapple'));
    act(s, content, target('shoveBonus'));
    expect(s.combat?.turn).toMatchObject({ attacksLeft: 1, bonusUsed: true });
  });
  it('Preserve Life heals an ally at zero, up to half HP, not enemies', () => {
    const { s, a, b, c } = setup('cleric', 3);
    a.resources.channelDivinity = { max: 2, current: 2 };
    b.hp = { max: 30, current: 0, temp: 0 };
    b.life.state = 'downed';
    expect(reasons(s, content, target('preserveLife')).length).toBeGreaterThan(0);
    b.faction = 'party';
    c.faction = 'party';
    c.hp.current = 1;
    act(s, content, target('preserveLife', 'b', 'c'));
    expect(b.hp.current).toBe(15);
    expect(c.hp.current).toBe(11); // 25 shared points, 15 used on b.
  });
  it('partial short rest, long rest and incremental HP modifiers', () => {
    const { a, d, s } = setup('fighter');
    delete s.combat;
    s.mode = 'exploration';
    for (const id of ['channelDivinity', 'wildShape']) a.resources[id] = { max: 3, current: 0 };
    rest(d, 'short');
    expect(a.resources.channelDivinity?.current).toBe(1);
    expect(a.resources.wildShape?.current).toBe(1);
    rest(d, 'long');
    expect(a.resources.channelDivinity?.current).toBe(3);
    expect(a.resources.wildShape?.current).toBe(3);
    a.features.push('tough', 'dwarvenToughness');
    s.xp = 20000;
    const before = a.hp.max;
    levelUp(d, { t: 'levelUp', actor: 'a' });
    expect(a.hp.max - before).toBe(6 + 2 + 2 + 1);
  });
  it('Thaumaturge adds one not already known cleric cantrip', () => {
    const { s, a } = setup('cleric');
    a.actions.push('sacredFlame', 'wordOfRadiance');
    const base = ownActions(s, a, content);
    a.features.push('divineOrderThaumaturge');
    expect(ownActions(s, a, content).filter((id) => !base.includes(id))).toEqual(['guidance']);
  });
});

describe('spells and persistent effects', () => {
  it.each([
    [1, 1],
    [5, 2],
    [11, 3],
    [17, 4],
  ] as const)('level %i fires %i independent beams', (level, n) => {
    const { s } = setup('warlock', 9, level);
    expect(attacks(act(s, content, target('eldritchBlast')))).toHaveLength(n);
  });
  it('splits beams and adds hex only against the marked enemy without pact magic', () => {
    const { s } = setup();
    act(s, content, target('hex'));
    reseed(
      s,
      seedWhere([20, 10, 6, 20], (r) => r[0] === 18 && r[3] === 18),
    );
    const e = act(s, content, target('eldritchBlast', 'b', 'c'));
    expect(damage(e).map((x) => [x.target, x.type])).toEqual([
      ['b', 'force'],
      ['b', 'necrotic'],
      ['c', 'force'],
    ]);
  });
  it.each(['hex', 'huntersMark'])('moves %s after zero HP without a slot', (mark) => {
    const { s, a, reset, out } = setup('ranger');
    a.resources.huntersMarkFree = { current: 2, max: 2 };
    const before = a.resources.spellSlot?.current;
    act(s, content, mark === 'hex' ? { ...target(mark), variant: 'wis' } : target(mark));
    reset();
    if (mark === 'huntersMark') {
      expect(a.resources.huntersMarkFree.current).toBe(1);
      expect(a.resources.spellSlot?.current).toBe(before);
    }
    const remaining = a.resources.spellSlot?.current;
    const move = target(mark === 'hex' ? 'moveHex' : 'moveHuntersMark', 'c');
    expect(reasons(s, content, move)).toContain('actionUnavailable');
    killCreature(s, 'b', content, out);
    act(s, content, move);
    expect(a.concentration?.markedId).toBe('c');
    expect(a.resources.spellSlot?.current).toBe(remaining);
    expect(s.entities.c?.statuses.some((x) => x.statusId === mark)).toBe(true);
    if (mark === 'hex') {
      expect(d20Test(s, { who: 'c', kind: 'check', ability: 'wis' }, content).mode).toBe('disadvantage');
      expect(d20Test(s, { who: 'c', kind: 'save', ability: 'wis' }, content).mode).toBe('normal');
      expect(d20Test(s, { who: 'c', kind: 'check', ability: 'str' }, content).mode).toBe('normal');
    }
    endConcentration(s, 'a', content, out);
    expect(s.entities.c?.statuses).toEqual([]);
  });
  it('labels Potent Cantrip damage after a missed Fire Bolt in both locales', () => {
    const { a, s } = setup();
    a.features.push('potentCantrip');
    a.actions.push('fireBolt');
    reseed(s, miss);
    const events = act(s, content, target('fireBolt'));
    expect(attacks(events)[0]?.outcome).toBe('critFailure');
    const label = required(damage(events)[0]?.parts[0]?.label);
    if (typeof label !== 'string') throw new Error('Expected a localization key for Potent Cantrip');
    expect(content.loc.ru[label]).toBe('Мощный заговор');
    expect(content.loc.en[label]).toBe('Potent Cantrip');
  });
  it('Toll selects 2d12 before the successful save and Potent Cantrip halves it', () => {
    const { a, b, s } = setup();
    a.features.push('potentCantrip');
    b.hp.current--;
    reseed(
      s,
      seedWhere([12, 12, 20], (r) => r[2] === 20),
    );
    const e = act(s, content, target('tollTheDead'));
    expect(eventsOf(e, 'roll')[0]?.roll.outcome).toBe('success');
    const dmg = damage(e)[0];
    expect(dmg?.parts[0]?.dice).toBe('2d12');
    expect(dmg?.amount).toBe(Math.floor((dmg?.parts[0]?.rolls.reduce((x, y) => x + y, 0) ?? 0) / 2));
  });
  it('Hadar blinds and ticks on start/end, not on creation', () => {
    const { s, b, out } = setup();
    expect(damage(act(s, content, point('hungerOfHadar', 11, 4)))).toEqual([]);
    expect(b.statuses.some((x) => x.statusId === 'blinded')).toBe(true);
    giveTurn(s, 'b', content);
    turnStartRules(s, 'b', content, undefined, out);
    reseed(s, miss);
    turnEndRules(s, 'b', content, undefined, out);
    expect(damage(out).map((x) => [x.type, x.parts.flatMap((p) => p.rolls).length])).toEqual([
      ['cold', 3],
      ['acid', 2],
    ]);
    endConcentration(s, 'a', content, out);
    expect(b.statuses).toEqual([]);
  });
  it.each([
    ['moonbeam', 'moveMoonbeam'],
    ['callLightning', 'callLightningBolt'],
  ])('%s follow-up uses original slot and center', (spell, follow) => {
    const { s, a, reset } = setup('druid');
    act(s, content, point(spell, 6, 4));
    reset();
    expect(reasons(s, content, point(follow, 25))).toContain('tooFar');
    const slots = a.resources.spellSlot?.current;
    reseed(s, miss);
    const e = act(s, content, point(follow, 11));
    expect(damage(e)[0]?.parts.flatMap((p) => p.rolls)).toHaveLength(4);
    expect(a.resources.spellSlot?.current).toBe(slots);
    if (spell === 'moonbeam') expect(s.hazards).toMatchObject([{ center: v(4, 0, 11), slotLevel: 4 }]);
  });
  it('web burns for 2d4 and frees creatures even at the corner of the cube', () => {
    const { s, c, reset, a } = setup();
    c.pos = v(6.9, 0, 13.9);
    act(s, content, point('web', 11, 2));
    reset();
    reseed(s, hit);
    const e = act(s, content, target('fireBolt'));
    expect(
      damage(e)
        .filter((x) => x.parts[0]?.dice === '2d4')
        .map((x) => x.target),
    ).toEqual(['b', 'c']);
    expect(s.hazards).toEqual([]);
    expect(a.concentration).toBeUndefined();
    expect(c.statuses).toEqual([]);
  });
  it('fog scales without preventing melee attacks', () => {
    const { s, reset } = setup('wizard', 1.5);
    arm(s, 'a', 'mainHand', 'longsword');
    act(s, content, point('fogCloud', 4, 3));
    reset();
    expect(s.hazards[0]?.radius).toBe(18);
    expect(attacks(act(s, content, target('meleeAttack')))[0]?.mode).toBe('normal');
  });
  it('necrotic Guardians retain their variant on later turns', () => {
    const { s, out, use } = setup('cleric', 3);
    expect(damage(use('spiritGuardians', 'necrotic'))[0]?.type).toBe('necrotic');
    giveTurn(s, 'b', content);
    turnStartRules(s, 'b', content, undefined, out);
    turnEndRules(s, 'b', content, undefined, out);
    expect(damage(out)).toMatchObject([{ type: 'necrotic', target: 'b' }]);
  });
  it('orb poison bounces on duplicate d8s without hitting the same target twice', () => {
    const { s } = setup();
    reseed(
      s,
      seedWhere([20, 8, 8, 8, 20], (r) => r[0] === 18 && r[1] === r[2] && r[4] === 18),
    );
    expect(
      damage(act(s, content, { ...target('chromaticOrb'), variant: 'poison' })).map((x) => [x.target, x.type]),
    ).toEqual([
      ['b', 'poison'],
      ['c', 'poison'],
    ]);
  });
  it('Hail requires a ranged hit by this shooter and bursts around the victim', () => {
    const { s } = setup('ranger');
    arm(s, 'a', 'ranged', 'longbow');
    expect(reasons(s, content, target('hailOfThorns')).length).toBeGreaterThan(0);
    act(s, content, target('rangedAttack'));
    expect(damage(act(s, content, target('hailOfThorns'))).map((x) => x.target)).toEqual(['b', 'c']);
  });
  it('Shillelagh requires a suitable weapon and supports force', () => {
    const { s, use } = setup('druid', 1.5);
    expect(reasons(s, content, { actor: 'a', action: 'shillelagh' }).length).toBeGreaterThan(0);
    arm(s, 'a', 'mainHand', 'club');
    use('shillelagh', 'force');
    expect(damage(act(s, content, target('meleeAttack')))[0]?.type).toBe('force');
  });
});

describe('conditions and openings', () => {
  it('grapple escape checks actual source; orphan restraint uses DC 10 without skill', () => {
    const { s, out, reset } = setup('fighter', 1.5);
    applyStatus(s, 'a', 'grappled', { sourceId: 'b' }, content, out);
    expect(reasons(s, content, target('escapeGrapple', 'c')).length).toBeGreaterThan(0);
    act(s, content, target('escapeGrapple'));
    reset();
    applyStatus(s, 'a', 'restrained', { sourceId: 'missing' }, content, out);
    const e = act(s, content, { actor: 'a', action: 'escapeRestraint' });
    const roll = eventsOf(e, 'roll')[0]?.roll;
    expect(roll?.target).toEqual({ kind: 'DC', value: 10 });
    expect(roll?.skill).toBeUndefined();
  });
  it('immune to implied conditions', () => {
    const { s, token, out } = summon();
    for (const id of ['turned', 'hypnotized', 'holdPerson'])
      applyStatus(s, token.id, id, { sourceId: 'b' }, content, out);
    expect(token.statuses).toEqual([]);
  });
  it('critical opening survives a normal hit; free smite spends no spell slot', () => {
    const { s, a, b, out } = setup('paladin', 1.5);
    a.resources.paladinsSmiteFree = { current: 1, max: 1 };
    const slots = a.resources.spellSlot?.current;
    for (const crit of [true, false])
      applyStatus(s, 'b', 'smiteOpening', { sourceId: 'a', params: { crit } }, content, out);
    expect(b.statuses[0]?.params?.crit).toBe(true);
    expect(damage(act(s, content, target('divineSmite')))[0]?.parts[0]?.rolls).toHaveLength(4);
    expect(a.resources.paladinsSmiteFree.current).toBe(0);
    expect(a.resources.spellSlot?.current).toBe(slots);
  });
  it('free innate Rebuke uses level 2 even without a casting class', () => {
    const { s, a } = setup('fighter', 1.5);
    a.features.push('infernalLegacy');
    a.resources.hellishRebuke = { current: 1, max: 1 };
    a.reactionPolicy.hellishRebuke = 'auto';
    giveTurn(s, 'b', content);
    arm(s, 'b', 'mainHand', 'longsword');
    reseed(s, hit);
    const e = act(s, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['a'] } });
    expect(damage(e).find((x) => x.type === 'fire')?.parts[0]?.dice).toBe('3d10');
    expect(a.resources.hellishRebuke.current).toBe(0);
  });
  it.each([
    [1.5, 1],
    [3.5, 0],
  ])('Riposte checks defender reach against a whip at %i m', (distance, count) => {
    const { s, a } = setup('fighter', distance);
    a.reactions = ['riposte'];
    a.resources.superiorityDice = { current: 1, max: 1 };
    a.reactionPolicy.riposte = 'auto';
    arm(s, 'b', 'mainHand', 'whip');
    arm(s, 'a', 'mainHand', 'longsword');
    giveTurn(s, 'b', content);
    reseed(s, miss);
    const e = act(s, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['a'] } });
    expect(eventsOf(e, 'reactionUsed')).toHaveLength(count);
  });
  it('revealed invisibility no longer cancels Faerie Fire advantage', () => {
    const { s, out } = setup('fighter', 1.5);
    arm(s, 'a', 'mainHand', 'longsword');
    for (const id of ['invisible', 'faerieFire']) applyStatus(s, 'b', id, { sourceId: 'a' }, content, out);
    expect(attacks(act(s, content, target('meleeAttack')))[0]?.mode).toBe('advantage');
  });
});

describe('Wave 2 QA audit regressions', () => {
  it('short rest expires short concentration, spiritualWeaponToken and short hazards while preserving 1h hex', () => {
    const { s, d, a, b, token: t } = summon();
    s.party.members = [a.id];
    s.hazards.push({ id: 'hz-moon', hazard: 'moonbeam', center: v(4, 0, 11), radius: 1.5, ownerId: a.id });
    s.hazards.push({ id: 'hz-grease', hazard: 'grease', center: v(6, 0, 11), radius: 1.5, ownerId: a.id });
    s.hazards.push({ id: 'hz-web', hazard: 'web', center: v(8, 0, 11), radius: 3, ownerId: a.id });
    delete s.combat;
    s.mode = 'exploration';
    rest(d, 'short');
    expect(s.entities[t.id]).toBeUndefined();
    expect(a.concentration).toBeUndefined();
    expect(s.hazards.map((h) => h.id)).toEqual(['hz-web']);

    // 1h concentration (hex) survives short rest.
    s.mode = 'exploration';
    a.concentration = { actionId: 'hex', statusIds: [] };
    applyStatus(s, b.id, 'hex', { sourceId: a.id, concentrationOf: a.id, duration: 'concentration' }, content, []);
    rest(d, 'short');
    expect(a.concentration?.actionId).toBe('hex');
  });

  it('insertSummon and startCombat never insert dead, fled, or duplicate summons', () => {
    const { s, a, token: t } = summon();
    const combat = required(s.combat);
    const lenBefore = combat.order.length;
    insertSummon(combat, t);
    expect(combat.order).toHaveLength(lenBefore);

    t.life.state = 'dead';
    delete s.combat;
    const deadOut: GameEvent[] = [];
    startCombat(s, { participants: [a.id, 'b'] }, content, deadOut);
    const deadCombat = s.combat as typeof combat | undefined;
    expect(deadCombat?.order.some((o) => o.entityId === t.id)).toBe(false);

    t.life.state = 'alive';
    t.fled = true;
    delete s.combat;
    startCombat(s, { participants: [a.id, 'b'] }, content, []);
    const fledCombat = s.combat as typeof combat | undefined;
    expect(fledCombat?.order.some((o) => o.entityId === t.id)).toBe(false);
  });

  it('web ignites when fire damage hits an enemy standing alone at the cube corner', () => {
    const { s, b, c, reset } = setup('wizard', 9);
    // Place web centered at (4, 0, 11) with radius 3 (cube x in [1,7], z in [8,14]).
    // Put b outside the web, and c right at the far corner (6.9, 0, 13.9): flatDistance = 4.10m > 3m + 0.45m!
    b.pos = v(20, 0, 20);
    c.pos = v(6.9, 0, 13.9);
    act(s, content, point('web', 11, 2));
    expect(s.hazards).toHaveLength(1);
    reset();
    reseed(s, hit);
    const e = act(s, content, target('fireBolt', 'c'));
    expect(s.hazards).toEqual([]);
    expect(damage(e).some((x) => x.target === 'c' && x.parts[0]?.dice === '2d4')).toBe(true);
  });

  it('validateAction and applyCommand handle omitted targets without throwing', () => {
    const { s, d, a } = setup('druid', 9);
    a.features.push('circleForms');
    a.resources.wildShape = { current: 2, max: 2 };
    const omittedTargets = undefined as unknown as Record<string, never>;
    expect(validateAction(s, 'a', 'wildShape', omittedTargets, { variant: 'direWolf' }, content, d.map).ok).toBe(true);
    const res = applyCommand(
      s,
      { t: 'useAction', actor: 'a', action: 'wildShape', variant: 'direWolf' } as unknown as Parameters<
        typeof applyCommand
      >[1],
      content,
      d.map,
    );
    expect(res.ok).toBe(true);
  });

  it('moveMoonbeam does not re-trigger onEnter for creatures already touching the beam (0m move)', () => {
    const { s, b, c, reset } = setup('druid', 9);
    act(s, content, point('moonbeam', 11, 2));
    reset();
    reseed(s, miss);
    // 0m stationary move: b is already inside -> no damage!
    const stationary = act(s, content, point('moveMoonbeam', 11));
    expect(damage(stationary)).toEqual([]);
    // Move slightly right to also touch c (not previously touching): only c takes onEnter damage!
    reset();
    reseed(s, miss);
    c.pos = v(7.2, 0, 11);
    const slide = act(s, content, { actor: 'a', action: 'moveMoonbeam', targets: { point: v(6, 0, 11) } });
    expect(damage(slide).map((x) => x.target)).toEqual(['c']);
    expect(b.id).toBe('b');
  });

  it('switchTurnActor only resets turn usage for the newly activated actor', () => {
    const { s, d, a, b } = setup('monk', 1.5);
    const ally = fighter('ally', 'duel.fighter', v(5.5, 0, 2), { reactions: [] });
    s.entities.ally = ally;
    required(s.combat).order.splice(1, 0, { entityId: 'ally', initiative: 20, tiebreak: 0 });
    a.usage = { 'turn|action:stunningStrike': 1 };
    b.usage = { 'turn|guardians:a': 1 };
    ally.usage = { 'turn|action:stale': 1 };
    switchTurnActor(d, 'ally');
    expect(usageOf(a, 'turn', 'action:stunningStrike')).toBe(1);
    expect(usageOf(b, 'turn', 'guardians:a')).toBe(1);
    expect(usageOf(ally, 'turn', 'action:stale')).toBe(0);
  });
});
