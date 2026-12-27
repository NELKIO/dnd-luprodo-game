import type { GameEvent, GameState, MapDef } from '@luprodo/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSession, type GameSession } from '../src';
import { createTurnFork } from '../src/client/turnFork';

const base = createSession({ checkpoint: 'combat', autoAi: false });
base.dispose();
const pos = (x: number, z: number) => ({ x, y: 0, z });
const sessions: GameSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose?.();
  vi.useRealTimers();
});

function arena() {
  const state: GameState = structuredClone(base.getState());
  const { pim, bandit1 } = state.entities;
  const combat = state.combat;
  if (!pim || !bandit1 || !combat) throw Error('missing fixture');
  state.scenarioId = 'battle-sim:test';
  state.entities = { pim, bandit1 };
  state.party = { members: ['pim'], leader: 'pim', groups: [['pim']] };
  combat.order = ['pim', 'bandit1'].map((id) => {
    const e = combat.order.find((c) => c.entityId === id);
    if (!e) throw Error(id);
    return e;
  });
  combat.index = 0;
  Object.assign(combat.turn, { actorId: 'pim', movementLeft: 9, actionUsed: 0, bonusUsed: false, reactionUsed: {} });
  delete combat.groupDone;
  pim.pos = pos(8.25, 8.25);
  pim.hp = { ...pim.hp, current: 100, max: 100 };
  pim.reactions = [];
  pim.statuses = [];
  bandit1.statuses = [];
  bandit1.hp = { ...bandit1.hp, current: 100, max: 100 };
  bandit1.pos = pos(6.25, 8.25);
  bandit1.reactions = ['opportunityAttack'];
  bandit1.reactionPolicy.opportunityAttack = 'ask';
  const map: MapDef = {
    id: state.mapId,
    name: 'arena',
    size: { w: 24, d: 22 },
    cell: 0.5,
    brushes: [],
    props: [],
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day' },
  };
  const content = { ...base.content, maps: { ...base.content.maps, [state.mapId]: map } };
  const open = () => {
    const s = createSession({ saveState: state, initialEvents: [...base.debug.events()], content, autoAi: false });
    sessions.push(s);
    return s;
  };
  return { state, open, bandit1 };
}
function play(s: GameSession, z = 8.25) {
  expect(s.send({ t: 'moveTo', actor: 'pim', dest: pos(12.25, z) }).ok).toBe(true);
  expect(
    s.send({
      t: 'useAction',
      actor: 'pim',
      action: 'magicMissile',
      targets: { entities: ['bandit1', 'bandit1', 'bandit1'] },
      slotLevel: 1,
    }).ok,
  ).toBe(true);
  expect(s.send({ t: 'endTurn', actor: 'pim' }).ok).toBe(true);
  expect(s.send({ t: 'endTurn', actor: 'bandit1' }).ok).toBe(true);
}
function branch(a: GameSession) {
  const b = a.turnFork?.branch();
  expect.assert(b);
  sessions.push(b);
  return b;
}

describe('one local turn fork', () => {
  it('only captures the first stable point, never a reaction or the same turn again', () => {
    const { state, bandit1, open } = arena();
    bandit1.controller = 'p2';
    const s = open();
    expect(s.turnFork).toBeUndefined();
    expect(s.send({ t: 'moveTo', actor: 'pim', dest: pos(12.25, 8.25) }).ok).toBe(true);
    const pending = s.getState().pendingReaction;
    expect.assert(pending);
    const fork = createTurnFork();
    fork.observe(s.getState(), s.debug.events());
    expect(s.send({ t: 'reaction', promptId: pending.id, accept: false }).ok).toBe(true);
    const stable = structuredClone(s.getState());
    fork.observe(stable, s.debug.events());
    fork.observe({ ...stable, seq: stable.seq + 5 }, s.debug.events());
    fork.observe({ ...state, mode: 'ended' }, s.debug.events());
    expect(fork.completed?.checkpoint.state).toEqual(stable);
    expect(fork.completed?.checkpoint.state).not.toBe(stable);
    expect(fork.completed?.checkpoint.startSeq).toBe(stable.seq);
    expect(fork.completed?.checkpoint.eventsLength).toBe(s.debug.events().length);
    fork.clear();
    expect(fork.completed).toBeUndefined();
  });
  it('replays the same RNG, OA, commands, starting history, HP and slots in a new session', () => {
    const a = arena().open();
    const start = structuredClone(a.getState());
    const prefix = structuredClone(a.debug.events());
    play(a);
    const b = branch(a);
    expect(b.getState()).toEqual(start);
    expect(b.debug.events()).toEqual(prefix);
    expect(b.input.overlay.forkGhostPath?.at(-1)).toEqual(pos(12.25, 8.25));
    b.turnFork?.toggleGhost();
    expect(b.input.overlay.forkGhostPath).toBeUndefined();
    expect(b.debug.events()).toEqual(prefix);
    play(b);
    expect(
      b.debug
        .events()
        .slice(prefix.length)
        .some((e) => e.t === 'roll'),
    ).toBe(true);
    expect(b.debug.events()).toEqual(a.debug.events());
    expect(b.getState()).toEqual(a.getState());
    expect(b.turnFork?.comparison?.before.slotsSpent[0]).toBe(1);
    expect(b.turnFork?.comparison?.after).toEqual(b.turnFork?.comparison?.before);
    expect(b.turnFork?.branch()).toBeUndefined();
    expect(a.turnFork?.branch()).toBeUndefined();
    b.turnFork?.dismiss();
    expect(b.turnFork?.comparison).toBeUndefined();
  });
  it('keeps A immutable, hiding B until every packet has actually been presented', async () => {
    const a = arena().open();
    play(a);
    const frozen = structuredClone(a.getState());
    const log = structuredClone(a.debug.events());
    const b = branch(a);
    const shown: GameEvent[] = [];
    b.presentation.attach({
      async present(events) {
        shown.push(...events);
      },
    });
    play(b, 11.25);
    expect(b.turnFork?.comparison).toBeUndefined();
    await b.presentation.idle();
    expect(shown.at(-1)?.seq).toEqual(b.getState().seq);
    expect(b.turnFork?.comparison?.before.position).toEqual(pos(12.25, 8.25));
    expect(b.turnFork?.comparison?.after.position).toEqual(pos(12.25, 11.25));
    expect(a.getState()).toEqual(frozen);
    expect(a.debug.events()).toEqual(log);
    expect(b.input.overlay.forkGhostPath).toBeUndefined();
  });
  it('retires all saved boundaries on reset/disposal and never enables campaign or network branches', () => {
    const a = arena().open();
    play(a);
    expect(a.turnFork?.available).toBe(true);
    a.debug.load(a.getState());
    expect(a.turnFork?.branch()).toBeUndefined();
    const next = arena().open();
    expect(next.turnFork?.available).toBe(false);
    play(next);
    next.dispose();
    expect(next.turnFork?.branch()).toBeUndefined();
    expect(base.turnFork).toBeUndefined();
    const online = createSession({
      saveState: arena().state,
      content: a.content,
      transport: { submit: () => ({ ok: false, reasons: [] }) },
    });
    expect(online.turnFork).toBeUndefined();
    online.dispose();
  });
  it('compares a terminal victory against a continuing round', () => {
    const { bandit1, open } = arena();
    bandit1.hp.current = 1;
    const a = open();
    expect(
      a.send({ t: 'useAction', action: 'magicMissile', actor: 'pim', targets: { entities: ['bandit1'] }, slotLevel: 1 })
        .ok,
    ).toBe(true);
    expect(a.getState().mode).toBe('ended');
    const b = branch(a);
    b.input.endTurn();
    expect(b.send({ t: 'endTurn', actor: 'bandit1' }).ok).toBe(true);
    expect(b.turnFork?.comparison).toMatchObject({ before: { outcome: 'victory' }, after: { outcome: 'nextRound' } });
  });
});
