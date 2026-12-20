import { expect, it } from 'vitest';
import { applyCommand, compileMap, coverBetween, findPath, hasLineOfSight, mapView } from '../src';
import { campaign } from './fixtures/campaign';
import { v } from './fixtures/miniMap';

it('group, loose companion, stop only on last path', () => {
  const { s, content, map, play } = campaign();
  s.party.groups = [['a', 'b'], ['c']];
  const r = play({ t: 'moveTo', actor: 'a', dest: v(3, 0, 10), group: true });
  // Спутник занимает позицию клина позади и сбоку от лидера (не «паровозик»).
  expect(r.state.entities.b?.pos.x).toBeCloseTo(4.15, 2);
  expect(r.state.entities.b?.pos.z).toBeCloseTo(8.55, 2);
  expect(r.state.entities.c?.pos).toEqual(s.entities.c?.pos);
  const stop = (x: number) => applyCommand(r.state, { t: 'stop', actor: 'a', at: v(x, 0, 6) }, content, map);
  expect(stop(4)).toMatchObject({ ok: false, reasons: [{ code: 'notOnPath' }] });
  const stopped = stop(3);
  expect(stopped).toMatchObject({ ok: true, state: { entities: { a: { pos: v(3, 0, 6) } } } });
  // Emits a 1-point moved event at the stopped spot (never a backwards walk from old destination).
  if (stopped.ok) {
    const moved = stopped.events.find((e) => e.t === 'moved');
    expect(moved?.t === 'moved' ? moved.path : []).toEqual([v(3, 0, 6)]);
  }
  // Tiny floating-point drift (<= 1e-3) snaps cleanly onto the path instead of rejecting with notOnPath.
  const slightDrift = applyCommand(r.state, { t: 'stop', actor: 'a', at: v(3.0004, 0, 6) }, content, map);
  expect(slightDrift).toMatchObject({ ok: true, state: { entities: { a: { pos: v(3, 0, 6) } } } });
});
it('door and destroyed prop no longer obstruct paths, cover or sight; base map is immutable', () => {
  const { s, map } = campaign();
  const base = compileMap({
    ...map.def,
    props: [{ id: 'door', kind: 'door', pos: v(4, 0, 5), rotY: 0, blocks: { min: v(-2, 0, -0.5), max: v(2, 3, 0.5) } }],
  });
  const a = v(4, 0, 3),
    b = v(4, 0, 8);
  for (const change of [{ open: true }, { destroyed: true }]) {
    s.props.door = change;
    const view = mapView(base, s);
    expect(findPath(view, a, b)?.length).toBe(5);
    expect(hasLineOfSight(view, a, b)).toBe(true);
    expect(coverBetween(view, a, b)).toBe('none');
  }
  expect(hasLineOfSight(base, a, b)).toBe(false);
  expect(findPath(base, a, b)?.length).toBeGreaterThan(5);
});
