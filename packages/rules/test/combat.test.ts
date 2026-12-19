import { expect, it } from 'vitest';
import { applyCommand, applyStatus, startConcentration } from '../src';
import { campaign, required } from './fixtures/campaign';
import { eventsOf, seedWhere } from './fixtures/duel';
import { v } from './fixtures/miniMap';

it('initiative uses dex, surprise and checkRolled; only the second is still marked', () => {
  const { s, start, content } = campaign();
  applyStatus(s, 'x', 'assisted', {}, content, []);
  const ev = start(undefined, ['a']);
  const [a, x] = eventsOf(ev, 'roll').map((e) => e.roll);
  expect(a?.mode).toBe('disadvantage');
  expect(a?.total).toBe(Math.min(...required(a).d20));
  expect(x?.total).toBe(required(x).kept + 1);
  expect(s.entities.x?.statuses.some((i) => i.statusId === 'assisted')).toBe(false);
  const first = required(s.combat?.order[0]),
    second = required(s.combat?.order[1]);
  expect(first.initiative).toBeGreaterThanOrEqual(second.initiative);
  expect(s.entities[first.entityId]?.statuses).toHaveLength(0);
  expect(s.entities[second.entityId]?.statuses[0]?.statusId).toBe('notYetActed');
});
it('initiative tie breaks by dex, then seeded rng', () => {
  const seed = seedWhere([20, 20], ([a, b]) => a === required(b) + 1);
  const { s, start } = campaign(seed);
  start();
  expect(s.combat?.turn.actorId).toBe('x');
  const tied = seedWhere([20, 20], ([a, b]) => a === b);
  const order = () => {
    const f = campaign(tied);
    f.start(['a', 'b', 'x']);
    return required(f.s.combat).order;
  };
  expect(order()).toEqual(order());
  expect(
    new Set(
      order()
        .filter((o) => o.entityId !== 'x')
        .map((o) => o.tiebreak),
    ).size,
  ).toBe(2);
});
it('turn restores economy after slow expires, dash adds speed', () => {
  const { s, start, play, content, map, send } = campaign();
  start();
  const combat = required(s.combat);
  const actor = combat.turn.actorId;
  const next = required(combat.order[1]).entityId;
  expect(send({ t: 'endTurn', actor: next })).toEqual({ ok: false, reasons: [{ code: 'notYourTurn' }] });
  required(s.entities[next]).actions.push('dash');
  combat.turn.reactionUsed[next] = true;
  applyStatus(s, next, 'slowed', { duration: { rounds: 1 } }, content, []);
  const { state } = play({ t: 'endTurn', actor });
  expect(state.combat?.turn).toMatchObject({
    actorId: next,
    movementLeft: 9,
    actionUsed: 0,
    bonusUsed: false,
    reactionUsed: {},
  });
  const r = applyCommand(state, { t: 'useAction', actor: next, action: 'dash', targets: {} }, content, map);
  expect(r).toMatchObject({ ok: true, state: { combat: { turn: { movementLeft: 18, actionUsed: 1 } } } });
});
it('dragging a grappled target costs double and moves the target without provoking', () => {
  const { s, start, send, play, content } = campaign(seedWhere([20, 20], ([a, b]) => required(a) > required(b) + 1));
  start();
  required(s.entities.x).pos = v(1.5, 0, 4);
  applyStatus(s, 'x', 'grappled', { sourceId: 'a' }, content, []);
  expect(send({ t: 'moveTo', actor: 'a', dest: v(3, 0, 9) })).toMatchObject({
    ok: false,
    reasons: [{ code: 'notEnoughMovement' }],
  });
  const r = play({ t: 'moveTo', actor: 'a', dest: v(3, 0, 8) });
  expect(r.state.entities.x?.pos).toEqual(v(1.5, 0, 8));
  expect(r.state.combat?.turn.movementLeft).toBeCloseTo(1);
  expect(eventsOf(r.events, 'moved').map((e) => e.kind)).toEqual(['walk', 'forced']);
});
it('10 rounds of bless and concentration end at the caster turn', () => {
  const f = campaign();
  f.start();
  let s = f.s;
  const who = required(s.combat).turn.actorId;
  startConcentration(s, who, 'bless', f.content, []);
  applyStatus(s, 'b', 'bless', { sourceId: who, concentrationOf: who, duration: { rounds: 10 } }, f.content, []);
  for (let i = 0; i < 20; i++) {
    expect(s.entities[who]?.concentration).toBeDefined();
    const r = applyCommand(s, { t: 'endTurn', actor: required(s.combat).turn.actorId }, f.content, f.map);
    if (!r.ok) throw Error();
    s = r.state;
  }
  expect(s.entities[who]?.concentration).toBeUndefined();
  expect(s.entities.b?.statuses).toHaveLength(0);
});
it('combat checks movement budget with difficult surfaces', () => {
  const { s, start, send, content } = campaign();
  start();
  const actor = required(s.combat).turn.actorId;
  content.hazards.mud = {
    id: 'mud',
    name: 'test',
    description: 'test',
    source: 'test',
    license: 'project',
    layer: 'ground',
    difficultTerrain: true,
  };
  s.hazards.push({ id: 'm', hazard: 'mud', center: v(5, 0, 6), radius: 10 });
  expect(send({ t: 'moveTo', actor, dest: v(required(s.entities[actor]).pos.x, 0, 10) })).toMatchObject({
    ok: false,
    reasons: [{ code: 'notEnoughMovement' }],
  });
});
it.each(['victory', 'defeat'] as const)('ends combat: %s', (result) => {
  const { s, start, play } = campaign();
  start();
  if (result === 'victory') required(s.entities.x).life.state = 'dead';
  else required(s.entities.a).life.state = 'downed';
  const r = play({ t: 'endTurn', actor: required(s.combat).turn.actorId });
  expect(r.events).toContainEqual(expect.objectContaining({ t: 'combatEnded', result }));
  expect(r.state.mode).toBe(result === 'victory' ? 'exploration' : 'ended');
  expect(r.state.xp - s.xp).toBe(result === 'victory' ? 25 : 0);
});
