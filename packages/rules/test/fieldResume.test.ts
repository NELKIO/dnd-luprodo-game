import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  type Command,
  compileMap,
  emit,
  finishField20,
  type GameEvent,
  type GameState,
  isGameState,
  parseResume,
  registerEncounterHandlers,
  runOp,
  startConcentration,
  validEncounterState,
} from '../src';
import { duelContent, duelState, eventsOf, fighter, seedWhere, v } from './fixtures/duel';
import { makeMapDef } from './fixtures/miniMap';

function need<T>(x: T | undefined): T {
  if (x === undefined) throw Error('missing fixture');
  return x;
}
function copy<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}
const end: Command = { t: 'endTurn', actor: 'boss' };
const use: Command = { t: 'interact', actor: 'boss', target: { prop: 'switch' }, verb: 'use' };
const decision = (s: GameState, accept: boolean): Command => ({
  t: 'reaction',
  promptId: need(s.pendingReaction).id,
  accept,
});
function fixture(phase: 'mixed' | 'high' | 'low' = 'mixed') {
  const content = duelContent();
  const anchors = [
    { anchor: 'left', at: v(4, 0, 4) },
    { anchor: 'right', at: v(5, 0, 4) },
  ];
  const action = 'volley';
  content.actions[action] = {
    ...need(content.actions.oilBarrelBurst),
    id: action,
    outcomes: { onSaveFail: [{ e: 'damage', type: 'force', amount: { dice: '1d6' } }], onSaveSuccess: 'half' },
  };
  const map = compileMap(
    makeMapDef({
      id: 'test',
      brushes: [],
      props: [{ id: 'switch', kind: 'lever', pos: v(5, 0, 5), rotY: 0, interact: ['use'] }],
      field: {
        weather: 'clear',
        allowed: ['clear'],
        patches: [],
        anchors: anchors.map(({ anchor, at }) => ({ id: anchor, at })),
        devices: [{ kind: 'quench', prop: 'switch', anchor: 'left' }],
        lair: {
          ownerTemplate: 'duel.brute',
          patterns: [{ id: 'pair', action, anchors: anchors.map((a) => a.anchor) }],
        },
      },
    }),
  );
  content.maps.test = map.def;
  content.reactions.luck = {
    ...need(content.reactions.precision),
    id: 'luck',
    if: {
      all: [
        { not: { p: 'attack' } },
        { p: 'outcome', is: 'saveFailed' },
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
      ],
    },
    do: [{ e: 'adjustRoll', add: { dice: '1d10' } }],
  };
  const boss = fighter('boss', 'duel.brute', v(4, 0, 5));
  const one = fighter('a', 'duel.fighter', v(3, 0, 4));
  const two = fighter('b', 'duel.fighter', v(6, 0, 4), {
    reactions: ['luck'],
    resources: { superiorityDice: { current: 2, max: 2 } },
  });
  const state = duelState(
    [boss, one, two],
    content,
    seedWhere([6, 20, 20, 20], ([d, a, b, c]) => d === 5 && !!a && a < 9 && b === 6 && c === 6),
  );
  state.props.switch = {};
  const b = need(state.combat);
  b.round = 2;
  b.order.forEach((e, i) => {
    e.initiative = need((phase === 'high' ? [24, 23, 21] : phase === 'low' ? [18, 16, 10] : [20, 16, 10])[i]);
  });
  if (phase === 'high') {
    b.order.push(need(b.order.shift()));
    b.index = 2;
    need(b.order[2]).initiative = 20;
  }
  if (phase === 'low') {
    b.order.push(need(b.order.shift()));
    b.index = 2;
    need(b.order[2]).initiative = 5;
    b.round = 1;
  }
  const events: GameEvent[] = [];
  b.field = { weather: 'clear', owner: 'boss', last20: 1, lastPattern: 'pair', usedRound: {}, warnings: [] };
  for (const a of anchors) {
    const warning = {
      ...a,
      id: String(state.seq + 1),
      action,
      kind: 'lair' as const,
      pattern: 'pair',
      owner: 'boss',
      dueRound: 2,
    };
    b.field.warnings.push(warning);
    emit(state, events, { t: 'fieldWarning', warning: copy(warning) });
  }
  registerEncounterHandlers(content, {
    resolveField20(s, session, out, resolveAreas) {
      const field = need(s.combat?.field);
      if (field.last20 !== 2) return;
      const centers = field.warnings.splice(0);
      for (const w of centers) emit(s, out, { t: 'fieldResolved', kind: w.kind, id: w.id, at: { ...w.at }, action });
      resolveAreas(s, session, { action, centers, sourceId: 'boss', exclude: 'boss' }, out);
    },
    useFieldDevice(s, session, op, out) {
      const turn = need(s.combat).turn;
      turn.deviceUsed = true;
      turn.bonusUsed = true;
      session.burst(s, action, anchors[0]?.at ?? one.pos, op.actor, out);
    },
  });
  function run(s: GameState, cmd: Command) {
    const r = applyCommand(s, cmd, content, map);
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    return r;
  }
  return { state, content, map, run, two };
}

describe('field20 continuation', () => {
  it.each(['mixed', 'high', 'low'] as const)(
    'replays a second-target decision in %s order, once per id and one damage roll',
    (phase) => {
      const { state, content, map, run } = fixture(phase);
      const first = run(state, end);
      const paused = first.state;
      expect(paused.pendingReaction?.who).toBe('b');
      expect(paused.combat?.field?.last20).toBe(2);
      expect(paused.combat?.field?.warnings).toEqual([]);
      expect(eventsOf(first.events, 'damage').map((e) => e.target)).toEqual(['a']);
      expect(eventsOf(first.events, 'turnEnded')).toHaveLength(1);
      expect(eventsOf(first.events, 'fieldResolved')).toHaveLength(2);
      expect(eventsOf(first.events, 'turnStarted')).toHaveLength(0);
      expect(applyCommand(paused, end, content, map).ok).toBe(false);
      const rec = parseResume(paused.pendingReaction?.resume);
      expect(rec.snapshot.combat?.field?.last20).toBe(1);
      expect(rec.snapshot.combat?.field?.warnings).toHaveLength(2);
      expect(rec.op).toMatchObject({
        t: 'field20',
        round: 2,
        continuation: { phase: phase === 'low' ? 'beforeFirst' : 'afterHigh', next: phase === 'high' ? 'wrap' : 'low' },
      });
      for (const accept of [true, false]) {
        const saved = copy(paused);
        expect(isGameState(saved)).toBe(true);
        expect(validEncounterState(saved, content)).toBe(true);
        const resolved = run(paused, decision(paused, accept));
        expect(run(saved, decision(saved, accept))).toStrictEqual(resolved);
        // Independent reference: supply the decision up front, with no pause/restore/flush filtering.
        const direct = copy(rec.snapshot);
        const out: GameEvent[] = [];
        if (rec.op.t !== 'field20') throw Error('not field20');
        expect(runOp(direct, rec.op, content, map, [{ promptId: need(paused.pendingReaction).id, accept }], out)).toBe(
          'continue',
        );
        finishField20({ s: direct, content, map, out }, rec.op.continuation);
        expect(resolved.state).toStrictEqual(direct);
        expect([...first.events.filter((e) => e.seq > rec.snapshot.seq), ...resolved.events]).toStrictEqual(out);
        expect(resolved.state.pendingReaction).toBeUndefined();
        expect(resolved.state.combat?.turn.actorId).toBe('a');
        expect(resolved.state.combat?.round).toBe(phase === 'high' ? 3 : 2);
        expect(resolved.state.combat?.field?.last20).toBe(2);
        expect(resolved.state.entities.b?.resources.superiorityDice?.current).toBe(accept ? 1 : 2);
        const all = [...first.events, ...resolved.events];
        expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => state.seq + i + 1));
        expect(eventsOf(all, 'turnStarted')).toHaveLength(1);
        expect(eventsOf(all, 'roundStarted')).toHaveLength(phase === 'mixed' ? 0 : 1);
        expect(eventsOf(all, 'legendaryAction')).toEqual([]);
        expect(eventsOf(all, 'damage').map((e) => [e.target, e.amount])).toEqual([
          ['a', 5],
          ['b', accept ? 2 : 5],
        ]);
        expect(eventsOf(all, 'reactionPrompt')).toHaveLength(1);
        expect(eventsOf(resolved.events, 'fieldResolved')).toHaveLength(0);
      }
    },
  );
  it('replays again after HP loss without re-running turnEnd or damage', () => {
    const { state, content, run } = fixture();
    startConcentration(state, 'b', 'grease', content, []);
    const first = run(state, end);
    const second = run(copy(first.state), decision(first.state, false));
    expect(second.state.pendingReaction?.trigger.roll?.kind).toBe('concentration');
    expect(validEncounterState(second.state, content)).toBe(true);
    const final = run(copy(second.state), decision(second.state, true));
    expect(final).toEqual(run(second.state, decision(second.state, true)));
    const all = [...first.events, ...second.events, ...final.events];
    for (const t of ['damage', 'reactionPrompt', 'fieldResolved'] as const) expect(eventsOf(all, t)).toHaveLength(2);
    for (const t of ['turnEnded', 'turnStarted'] as const) expect(eventsOf(all, t)).toHaveLength(1);
    expect(final.state.combat?.turn.actorId).toBe('a');
  });
  it('rejects forged continuation, action, point, clock and device (including snapshot only)', () => {
    const { state, content, run, map } = fixture();
    const paused = run(state, end).state;
    const bad = copy(paused);
    const rec = parseResume(bad.pendingReaction?.resume);
    if (rec.op.t !== 'field20') throw Error('not field20');
    rec.op.continuation.next = 'wrap';
    expect(isGameState(bad)).toBe(false);
    expect(() => parseResume(bad.pendingReaction?.resume)).toThrow('invalidTarget');
    for (const patch of [{ action: 'bite' }, { at: v(7, 0, 4) }, { anchor: 'fake' }]) {
      const edited = copy(paused);
      Object.assign(need(parseResume(edited.pendingReaction?.resume).snapshot.combat?.field?.warnings[0]), patch);
      expect(validEncounterState(edited, content)).toBe(false);
      expect(applyCommand(edited, decision(edited, false), content, map).ok).toBe(false);
    }
    const corrupt = copy(state);
    need(corrupt.combat?.field).last20 = 3;
    expect(isGameState(corrupt)).toBe(false);
    const device = run(state, use).state;
    const deviceOp = parseResume(device.pendingReaction?.resume).op;
    if (deviceOp.t !== 'device') throw Error('not device');
    deviceOp.prop = 'other';
    expect(validEncounterState(device, content)).toBe(false);
  });
  it('device replay is an ordinary action, never an implicit advance', () => {
    const { state, run, content } = fixture();
    const first = run(state, use);
    const paused = first.state;
    expect(paused.pendingReaction?.who).toBe('b');
    expect(validEncounterState(paused, content)).toBe(true);
    const done = run(copy(paused), decision(paused, false));
    expect(done).toEqual(run(paused, decision(paused, false)));
    expect(done.state.combat?.turn).toMatchObject({ actorId: 'boss', bonusUsed: true, deviceUsed: true });
    expect(done.state.combat?.field?.last20).toBe(1);
    expect(eventsOf(done.events, 'turnStarted')).toHaveLength(0);
  });
});
