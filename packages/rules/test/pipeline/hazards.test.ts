import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src';
import { resolveMove, roundStartRules, turnStartRules } from '../../src';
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
} from '../fixtures/duel';
import { act } from './helpers';

const content = duelContent();

function setup() {
  const w = fighter('w', 'duel.wizard', v(0, 0, 0), { actions: ['grease', 'fireBolt', 'burningHands'] });
  slots(w, [3]);
  const b = fighter('b', 'duel.brute', v(4, 0, 0));
  const f = fighter('f', 'duel.fighter', v(0, 0, 6));
  return duelState([w, b, f], content);
}

describe('поверхности', () => {
  it('Grease создаёт поверхность grease радиусом 1,5 м со сроком 1 минута', () => {
    const state = setup();
    const events = act(state, content, { actor: 'w', action: 'grease', slotLevel: 1, targets: { point: v(4, 0, 0) } });
    expect(eventsOf(events, 'hazard')).toEqual([
      expect.objectContaining({
        op: 'created',
        hazard: expect.objectContaining({ hazard: 'grease', radius: 1.5, ownerId: 'w' }),
      }),
    ]);
    expect(state.hazards[0]).toMatchObject({ hazard: 'grease', center: v(4, 0, 0), expiresAtRound: 11 });
  });

  it('огонь по жиру — transform ignite: горящая поверхность (срок 3 раунда)', () => {
    const state = setup();
    act(state, content, { actor: 'w', action: 'grease', slotLevel: 1, targets: { point: v(4, 0, 0) } });
    giveTurn(state, 'w', content);
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 10 && (r[0] ?? 0) < 20),
    );
    const events = act(state, content, { actor: 'w', action: 'fireBolt', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'damage')[0]?.type).toBe('fire');
    expect(eventsOf(events, 'hazard')).toEqual([
      expect.objectContaining({ op: 'changed', hazard: expect.objectContaining({ hazard: 'fire' }) }),
    ]);
    expect(state.hazards[0]).toMatchObject({ hazard: 'fire', expiresAtRound: 4 });
  });

  it('огненная область поджигает задетый жир', () => {
    const state = setup();
    act(state, content, { actor: 'w', action: 'grease', slotLevel: 1, targets: { point: v(0, 0, 3) } });
    giveTurn(state, 'w', content);
    act(state, content, { actor: 'w', action: 'burningHands', slotLevel: 1, targets: { point: v(0, 0, 3) } });
    expect(state.hazards[0]?.hazard).toBe('fire');
  });

  it('горящая поверхность: 1d4 огнём при входе и в начале хода', () => {
    const state = setup();
    state.hazards.push({ id: 'hz1', hazard: 'fire', center: v(0, 0, 3), radius: 1.5, ownerId: 'w', expiresAtRound: 4 });
    giveTurn(state, 'f', content);
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'f', path: [v(0, 0, 3)], kind: 'walk' }, content, undefined, out);
    const enter = eventsOf(out, 'damage');
    expect(enter).toEqual([expect.objectContaining({ target: 'f', type: 'fire', source: 'w' })]);
    expect(enter[0]?.parts[0]?.dice).toBe('1d4');
    // вход — в точке, где след задел круг: первый отрезок кончается там
    const moved = eventsOf(out, 'moved');
    expect(moved.length).toBe(2);
    expect(moved[0]?.path[moved[0].path.length - 1]?.z).toBeCloseTo(5, 1);

    const start: GameEvent[] = [];
    turnStartRules(state, 'f', content, undefined, start);
    expect(eventsOf(start, 'damage')).toEqual([expect.objectContaining({ target: 'f', type: 'fire' })]);
  });

  it('поверхность истекает в начале раунда expiresAtRound', () => {
    const state = setup();
    state.hazards.push({ id: 'hz1', hazard: 'fire', center: v(0, 0, 3), radius: 1.5, expiresAtRound: 2 });
    const combat = state.combat;
    if (combat) combat.round = 2;
    const out: GameEvent[] = [];
    roundStartRules(state, out);
    expect(state.hazards).toEqual([]);
    expect(eventsOf(out, 'hazard')).toEqual([expect.objectContaining({ op: 'removed' })]);
  });

  it('трудная поверхность (жир) — движение стоит вдвое', () => {
    const state = setup();
    state.hazards.push({ id: 'hz1', hazard: 'grease', center: v(0, 0, 3), radius: 1.5 });
    giveTurn(state, 'f', content);
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'f', path: [v(0, 0, 3)], kind: 'walk' }, content, undefined, out);
    const cost = eventsOf(out, 'moved').reduce((s, e) => s + e.cost, 0);
    expect(cost).toBeGreaterThan(3.5);
  });
});

describe('бочка с маслом', () => {
  const map = duelMap();

  function barrelSetup() {
    const w = fighter('w', 'duel.wizard', v(1, 0, 6), { actions: ['fireBolt'] });
    const f = fighter('f', 'duel.fighter', v(2, 0, 3));
    const b = fighter('b', 'duel.brute', v(3, 0, 1.5));
    const far = fighter('far', 'duel.brute', v(1, 0, 10));
    const state = duelState([w, f, b, far], content);
    arm(state, 'f', 'mainHand', 'longsword');
    return state;
  }

  it('огонь: взрыв 3d6 огнём, спасбросок Лов Сл 13 в радиусе 3 м, горящая поверхность; цепная реакция', () => {
    const state = barrelSetup();
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 8 && (r[0] ?? 0) < 20),
    );
    const events = act(state, content, { actor: 'w', action: 'fireBolt', targets: { props: ['barrel1'] } }, map);
    const props = eventsOf(events, 'prop');
    expect(props.map((p) => [p.prop, p.fx])).toEqual([
      ['barrel1', 'explode'],
      ['barrel2', 'explode'],
    ]);
    expect(state.props.barrel1?.destroyed).toBe(true);
    const saves = eventsOf(events, 'roll').filter((e) => e.roll.kind === 'save');
    const who = saves.map((s) => s.roll.who);
    expect(who).toContain('f');
    expect(who).toContain('b');
    expect(who).not.toContain('far');
    for (const s of saves) expect(s.roll).toMatchObject({ ability: 'dex', target: { kind: 'DC', value: 13 } });
    const burst = eventsOf(events, 'damage').filter((d) => d.parts[0]?.dice === '3d6');
    expect(burst.length).toBeGreaterThan(0);
    for (const d of burst) expect(d).toMatchObject({ type: 'fire', source: 'w' });
    expect(state.hazards.filter((h) => h.hazard === 'fire').map((h) => h.radius)).toEqual([1.5, 1.5]);
  });

  it('урон ≥ 5 любого типа разрушает бочку; меньше — только хиты', () => {
    const state = barrelSetup();
    giveTurn(state, 'f', content);
    reseed(
      state,
      seedWhere([20, 10], (r) => (r[0] ?? 0) >= 10 && (r[0] ?? 0) < 20 && (r[1] ?? 0) + 3 >= 5),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { props: ['barrel1'] } }, map);
    expect(eventsOf(events, 'prop')[0]).toMatchObject({ prop: 'barrel1', fx: 'explode' });

    const weak = barrelSetup();
    const f = weak.entities.f;
    if (f) f.abilities.str = 4;
    giveTurn(weak, 'f', content);
    reseed(
      weak,
      seedWhere([20, 10], (r) => (r[0] ?? 0) >= 15 && (r[0] ?? 0) < 20 && (r[1] ?? 0) - 3 > 0 && (r[1] ?? 0) - 3 < 5),
    );
    const e2 = act(weak, content, { actor: 'f', action: 'meleeAttack', targets: { props: ['barrel1'] } }, map);
    const change = eventsOf(e2, 'prop')[0];
    expect(change?.fx).toBeUndefined();
    expect(weak.props.barrel1?.destroyed).toBeUndefined();
    expect(weak.props.barrel1?.hp).toBeLessThan(5);
  });
});
