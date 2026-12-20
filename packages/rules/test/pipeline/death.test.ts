import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from '../../src';
import { applyDamage, resolveMove, rollDeathSave, turnStartRules } from '../../src';
import { duelContent, duelState, eventsOf, fighter, giveTurn, reseed, seedWhere, v } from '../fixtures/duel';
import { act } from './helpers';

const content = duelContent();

/** Боец отряда на 0 хитов (`downed`), плут рядом. */
function downed(): GameState {
  const f = fighter('f', 'duel.fighter', v(0, 0, 0));
  const r = fighter('r', 'duel.rogue', v(1, 0, 0));
  const b = fighter('b', 'duel.brute', v(5, 0, 0));
  const state = duelState([r, f, b], content);
  applyDamage(state, 'f', { amount: 30, type: 'slashing', crit: false, parts: [] }, content, []);
  return state;
}

function startTurn(state: GameState, who: string, d20: (n: number) => boolean): GameEvent[] {
  giveTurn(state, who, content);
  reseed(
    state,
    seedWhere([20], (r) => d20(r[0] ?? 0)),
  );
  const out: GameEvent[] = [];
  turnStartRules(state, who, content, undefined, out);
  return out;
}

describe('спасброски от смерти', () => {
  it('в начале хода: 10+ — успех', () => {
    const state = downed();
    expect(state.entities.f?.life.state).toBe('downed');
    const out = startTurn(state, 'f', (n) => n >= 10 && n < 20);
    const roll = eventsOf(out, 'roll')[0]?.roll;
    expect(roll).toMatchObject({ kind: 'deathSave', who: 'f', target: { kind: 'DC', value: 10 }, outcome: 'success' });
    expect(eventsOf(out, 'deathSaves')).toEqual([expect.objectContaining({ who: 'f', s: 1, f: 0 })]);
  });

  it('меньше 10 — провал', () => {
    const state = downed();
    startTurn(state, 'f', (n) => n > 1 && n < 10);
    expect(state.entities.f?.life.deathSaves).toEqual({ s: 0, f: 1 });
  });

  it('натуральная 20 — 1 хит, существо в сознании, счётчики сброшены', () => {
    const state = downed();
    const c = state.entities.f;
    if (c) c.life.deathSaves = { s: 1, f: 2 };
    const out = startTurn(state, 'f', (n) => n === 20);
    expect(eventsOf(out, 'healed')).toEqual([expect.objectContaining({ target: 'f', amount: 1 })]);
    expect(state.entities.f?.life.state).toBe('alive');
    expect(state.entities.f?.hp.current).toBe(1);
    expect(state.entities.f?.life.deathSaves).toEqual({ s: 0, f: 0 });
  });

  it('очнувшийся на натуральной 20 в начале хода может двигаться: движение хода пересчитано', () => {
    const state = downed();
    startTurn(state, 'f', (n) => n === 20);
    expect(state.combat?.turn.movementLeft).toBe(9);
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'f', path: [v(0, 0, 3)], kind: 'walk' }, content, undefined, out);
    expect(eventsOf(out, 'statusRemoved')).toMatchObject([{ target: 'f', statusId: 'prone' }]);
    expect(state.entities.f?.pos).toEqual(v(0, 0, 3));
    expect(state.combat?.turn.movementLeft).toBeCloseTo(9 - 4.5 - 3, 5);
  });

  it('натуральная 1 — два провала', () => {
    const state = downed();
    startTurn(state, 'f', (n) => n === 1);
    expect(state.entities.f?.life.deathSaves).toEqual({ s: 0, f: 2 });
  });

  it('три успеха — stable', () => {
    const state = downed();
    const c = state.entities.f;
    if (c) c.life.deathSaves = { s: 2, f: 1 };
    const out = startTurn(state, 'f', (n) => n >= 10 && n < 20);
    expect(state.entities.f?.life.state).toBe('stable');
    expect(state.entities.f?.life.deathSaves).toEqual({ s: 0, f: 0 });
    expect(eventsOf(out, 'life')).toEqual([expect.objectContaining({ who: 'f', state: 'stable' })]);
    // стабильный больше не бросает
    const again = startTurn(state, 'f', () => true);
    expect(eventsOf(again, 'roll')).toEqual([]);
  });

  it('три провала — dead', () => {
    const state = downed();
    const c = state.entities.f;
    if (c) c.life.deathSaves = { s: 1, f: 2 };
    startTurn(state, 'f', (n) => n > 1 && n < 10);
    expect(state.entities.f?.life.state).toBe('dead');
  });

  it('rollDeathSave у существа в сознании — ничего', () => {
    const state = downed();
    expect(rollDeathSave(state, 'r', content, [])).toBeUndefined();
  });
});

describe('Help по упавшему', () => {
  it('helpRevivesDowned: поднимает с 1 хитом', () => {
    const state = downed();
    state.houseRules.helpRevivesDowned = true;
    const events = act(state, content, { actor: 'r', action: 'help', targets: { entities: ['f'] } });
    expect(eventsOf(events, 'healed')).toEqual([expect.objectContaining({ target: 'f', amount: 1 })]);
    expect(state.entities.f?.life.state).toBe('alive');
  });

  it('без флага — проверка Мудрости (Медицина) Сл 10: успех стабилизирует', () => {
    const state = downed();
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 10),
    );
    const events = act(state, content, { actor: 'r', action: 'help', targets: { entities: ['f'] } });
    const roll = eventsOf(events, 'roll')[0]?.roll;
    expect(roll).toMatchObject({
      kind: 'check',
      who: 'r',
      ability: 'wis',
      skill: 'medicine',
      target: { kind: 'DC', value: 10 },
    });
    expect(eventsOf(events, 'healed')).toEqual([]);
    expect(state.entities.f?.life.state).toBe('stable');
    expect(state.entities.f?.hp.current).toBe(0);
  });

  it('без флага, провал проверки — остаётся downed', () => {
    const state = downed();
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) < 10),
    );
    act(state, content, { actor: 'r', action: 'help', targets: { entities: ['f'] } });
    expect(state.entities.f?.life.state).toBe('downed');
  });
});
