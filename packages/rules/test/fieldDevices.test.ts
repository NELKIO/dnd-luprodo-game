import { describe, expect, it } from 'vitest';
import { applyCommand, compileMap, type GameState, roundStartRules, validEncounterState } from '../src';
import { fieldAt, previewDevice } from '../src/combat/fieldQueries';
import { duelContent, duelState, eventsOf, fighter, giveTurn, seedWhere, v } from './fixtures/duel';
import { makeMapDef } from './fixtures/miniMap';

function setup() {
  const content = duelContent();
  const start = v(2.25, 0, 2.25),
    exit = v(9.25, 0, 2.25);
  const a = fighter('a', 'duel.fighter', { ...start }),
    b = fighter('b', 'duel.brute', v(10, 0, 10));
  const map = compileMap(
    makeMapDef({
      id: 'test',
      brushes: [],
      props: ['in', 'back', 'gate', 'valve'].map((id) => ({
        id,
        kind: 'lever',
        pos: id === 'back' ? exit : start,
        rotY: 0,
        interact: ['use'],
      })),
      field: {
        weather: 'rain',
        allowed: ['rain'],
        patches: [{ id: 'wet', kind: 'water', x0: 1, x1: 4, z0: 1, z1: 4, floorY: 0, disabledBy: 'gate' }],
        anchors: [
          { id: 'one', at: start },
          { id: 'two', at: exit },
        ],
        devices: [
          { kind: 'relay', prop: 'in', exit },
          { kind: 'relay', prop: 'back', exit: start },
          { kind: 'drain', prop: 'gate', patch: 'wet' },
          { kind: 'quench', prop: 'valve', anchor: 'one' },
        ],
      },
    }),
  );
  content.maps.test = map.def;
  const s = duelState(
    [a, b],
    content,
    seedWhere([20], ([n]) => n === 2),
  );
  const combat = s.combat;
  if (!combat) throw Error('missing combat');
  combat.field = { weather: 'rain', last20: 0, warnings: [], usedRound: {} };
  for (const p of map.def.props) s.props[p.id] = {};
  roundStartRules(s, [], content);
  const use = (prop: string, state: GameState = s) =>
    applyCommand(state, { t: 'interact', verb: 'use', actor: a.id, target: { prop } }, content, map);
  const paid = (prop: string) => {
    const r = use(prop);
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    return r;
  };
  return { s, a, b, map, content, combat, field: combat.field, exit, start, use, paid };
}

describe('arena devices use the ordinary command and replay pipeline', () => {
  it('accepts a device as the first command on a cold catalog without round-start hooks', () => {
    const { s, a, content, map } = setup();
    const loaded = applyCommand(
      structuredClone(s),
      { t: 'interact', verb: 'use', actor: a.id, target: { prop: 'gate' } },
      { ...content, maps: { ...content.maps } },
      map,
    );
    expect(loaded.ok && loaded.state.props.gate?.active).toBe(true);
  });
  it('drains until the end of the episode, never toggles, and spends only the bonus', () => {
    const { s, a, paid, use, content } = setup();
    expect(fieldAt(s, content, a, a.pos).wet).toBe(true);
    const { state, events } = paid('gate');
    expect(state.combat?.turn).toMatchObject({ bonusUsed: true, deviceUsed: true, actionUsed: 0 });
    expect(eventsOf(events, 'prop')).toMatchObject([{ prop: 'gate', change: { active: true } }]);
    expect(fieldAt(state, content, a, a.pos).wet).toBe(false);
    expect(use('in', state).ok).toBe(false);
    giveTurn(state, a.id, content);
    expect(use('gate', state).ok).toBe(false);
    expect(s.props.gate).toEqual({});
  });
  it('quench only cancels its own anchor', () => {
    const { field, exit, paid } = setup();
    field.warnings = ['one', 'two'].map((anchor) => ({
      anchor,
      id: anchor,
      kind: 'lair',
      owner: 'b',
      action: 'oilBarrelBurst',
      pattern: 'seal',
      dueRound: 2,
      at: exit,
    }));
    const { state, events } = paid('valve');
    expect(eventsOf(events, 'fieldCancelled')).toMatchObject([{ id: 'one', reason: 'quench' }]);
    expect(state.combat?.field?.warnings.map((w) => w.anchor)).toEqual(['two']);
    expect(state.props.valve?.active).toBe(true);
  });
  it('uses the preview landing, never crosses the intermediate fire, and locks both entrances', () => {
    const { s, a, b, exit, content, map, paid, use } = setup();
    b.pos = exit;
    const dest = previewDevice(s, content, a, 'in', map)?.exit;
    expect(dest).toBeDefined();
    expect(dest).not.toEqual(exit);
    if (!dest) throw Error('no landing');
    s.hazards = [
      { id: 'mid', hazard: 'fire', center: v(5, 0, 2.25), radius: 0.5 },
      { id: 'end', hazard: 'fire', center: dest, radius: 0.5 },
    ];
    const { state, events } = paid('in');
    expect(eventsOf(events, 'moved')).toMatchObject([{ actor: 'a', kind: 'teleport', cost: 0, path: [a.pos, dest] }]);
    expect(eventsOf(events, 'damage')).toHaveLength(1);
    expect(state.entities.a?.pos).toEqual(dest);
    expect(state.combat?.field?.usedRound).toEqual({ in: 1, back: 1 });
    giveTurn(state, a.id, content);
    expect(use('back', state).ok).toBe(false);
    if (state.combat) state.combat.round++;
    expect(use('back', state).ok).toBe(true);
  });
  it('pays for a failed cage escape without moving or allowing a reroll', () => {
    const { s, a, b, paid, start, use } = setup();
    s.hazards = [{ id: 'cage', hazard: 'forcecage', center: start, radius: 1.5, ownerId: b.id }];
    const { state, events } = paid('in');
    expect(eventsOf(events, 'roll')).toHaveLength(1);
    expect(eventsOf(events, 'moved')).toHaveLength(0);
    expect(state.entities[a.id]?.pos).toEqual(start);
    expect(state.combat?.turn.bonusUsed).toBe(true);
    expect(use('in', state).ok).toBe(false);
  });
  it('resumes an actual relay cage save from JSON with exactly one bonus and one roll', () => {
    const { s, a, b, start, content, map, paid } = setup();
    const precision = content.reactions.precision;
    if (!precision) throw Error('missing precision');
    content.reactions.luck = {
      ...precision,
      id: 'luck',
      if: {
        all: [
          { p: 'outcome', is: 'saveFailed' },
          { p: 'relation', a: 'self', b: 'target', is: 'self' },
        ],
      },
      do: [{ e: 'adjustRoll', add: 20 }],
    };
    a.reactions = ['luck'];
    a.resources.superiorityDice = { current: 2, max: 2 };
    s.hazards = [{ id: 'cage', hazard: 'forcecage', center: start, radius: 1.5, ownerId: b.id }];
    const first = paid('in');
    const pending = first.state.pendingReaction;
    if (!pending) throw Error('no cage reaction');
    const loaded: GameState = JSON.parse(JSON.stringify(first.state));
    expect(validEncounterState(loaded, content)).toBe(true);
    for (const accept of [true, false]) {
      const resume = (st: GameState) => applyCommand(st, { t: 'reaction', promptId: pending.id, accept }, content, map);
      const result = resume(loaded);
      expect(result).toStrictEqual(resume(first.state));
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      expect(result.state.combat?.turn).toMatchObject({ actorId: a.id, bonusUsed: true, deviceUsed: true });
      expect(result.state.combat?.field?.usedRound).toEqual({ in: 1, back: 1 });
      expect(result.state.entities.a?.resources.superiorityDice?.current).toBe(accept ? 1 : 2);
      const events = [...first.events, ...result.events];
      expect(new Set(eventsOf(events, 'roll').map((e) => e.roll.id)).size).toBe(1);
      expect(eventsOf(events, 'moved')).toHaveLength(accept ? 1 : 0);
    }
  });
  it.each(['explore', 'blocked', 'occupied', 'destroyed', 'locked', 'range', 'confused', 'spent'])(
    'rejects %s without consuming RNG or economy',
    (kind) => {
      const { s, a, b, combat, use, exit, start } = setup();
      if (kind === 'explore') {
        delete s.combat;
        s.mode = 'exploration';
      }
      if (kind === 'blocked') s.hazards.push({ id: 'sanctum', hazard: 'privateSanctum', center: start, radius: 2 });
      if (kind === 'occupied') {
        b.pos = exit;
        b.size = 'gargantuan';
      }
      if (kind === 'destroyed') s.props.in = { destroyed: true };
      if (kind === 'locked') s.props.in = { locked: true };
      if (kind === 'range') a.pos = exit;
      if (kind === 'confused') combat.turn.confusedLocked = true;
      if (kind === 'spent') combat.turn.bonusUsed = true;
      const snapshot = structuredClone(s);
      expect(use('in').ok).toBe(false);
      expect(s).toEqual(snapshot);
    },
  );
});
