import { describe, expect, it } from 'vitest';
import { applyStatus } from '../../src';
import { arm, duelContent, duelState, eventsOf, fighter, reseed, seedWhere, v } from '../fixtures/duel';
import { act } from './helpers';

const content = duelContent();

/** Плут 3-го уровня с рапирой против громилы; `ally` — союзник в 1,5 м от цели. */
function setup(ally: boolean) {
  const r = fighter('r', 'duel.rogue', v(0, 0, 0), { actions: ['meleeAttack', 'rangedAttack'] });
  // живучая цель: второй удар не должен её добить (иначе урон Sneak Attack не дойдёт и тест «раз в ход» вырожден)
  const b = fighter('b', 'duel.brute', v(1, 0, 0), { hp: { current: 100, max: 100, temp: 0 } });
  const list = [r, b];
  if (ally) list.push(fighter('f', 'duel.fighter', v(2, 0, 0)));
  const state = duelState(list, content);
  arm(state, 'r', 'mainHand', 'rapier');
  return state;
}

const hits2 = seedWhere(
  [20, 8, 6, 6, 20, 8],
  (r) => (r[0] ?? 0) >= 10 && (r[0] ?? 0) < 20 && (r[4] ?? 0) >= 10 && (r[4] ?? 0) < 20,
);

describe('Sneak Attack', () => {
  it('союзник в 1,5 м от цели — +2d6 на 3-м уровне, раз в ход', () => {
    const state = setup(true);
    reseed(state, hits2);
    const first = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    const dmg = eventsOf(first, 'damage');
    expect(dmg).toHaveLength(2);
    expect(dmg[1]?.parts[0]?.dice).toBe('2d6');
    expect(dmg[1]?.type).toBe('piercing');
    // вторая атака в тот же ход (вне экономии — через Action Surge-подобную добавку действия) — без Sneak Attack
    const turn = state.combat?.turn;
    if (turn) turn.actionUsed = 0;
    const second = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(second, 'damage')).toHaveLength(1);
  });

  it('без преимущества и без союзника рядом с целью — нет', () => {
    const state = setup(false);
    reseed(state, hits2);
    const events = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'damage')).toHaveLength(1);
  });

  it('с преимуществом (цель лежит) — есть и без союзника', () => {
    const state = setup(false);
    applyStatus(state, 'b', 'prone', {}, content, []);
    reseed(
      state,
      seedWhere([20, 20, 8, 6, 6], (r) => Math.max(r[0] ?? 0, r[1] ?? 0) >= 10 && Math.max(r[0] ?? 0, r[1] ?? 0) < 20),
    );
    const events = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.mode).toBe('advantage');
    expect(eventsOf(events, 'damage')).toHaveLength(2);
  });

  it('помеха отменяет Sneak Attack даже с союзником рядом', () => {
    const state = setup(true);
    applyStatus(state, 'r', 'sapped', {}, content, []);
    reseed(
      state,
      seedWhere([20, 20], (r) => Math.min(r[0] ?? 0, r[1] ?? 0) >= 10 && Math.min(r[0] ?? 0, r[1] ?? 0) < 20),
    );
    const events = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.mode).toBe('disadvantage');
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('success');
    expect(eventsOf(events, 'damage')).toHaveLength(1);
  });

  it('не Finesse и не дальнобойное — нет', () => {
    const state = setup(true);
    arm(state, 'r', 'mainHand', 'longsword');
    reseed(state, hits2);
    const events = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('success');
    expect(eventsOf(events, 'damage')).toHaveLength(1);
  });
});
