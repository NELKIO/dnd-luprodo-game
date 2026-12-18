import { describe, expect, it } from 'vitest';
import { createRng, parseDice, rollDice } from '../src';

describe('parseDice', () => {
  it('кости в диапазоне и разбор выражения', () => {
    const r = createRng('x');
    for (let i = 0; i < 1000; i++) {
      const { total } = rollDice(r, '2d6+3');
      expect(total).toBeGreaterThanOrEqual(5);
      expect(total).toBeLessThanOrEqual(15);
    }
    expect(parseDice('1d8+2')).toEqual([{ count: 1, sides: 8, bonus: 2 }]);
  });

  it('варианты записи', () => {
    expect(parseDice('2d6')).toEqual([{ count: 2, sides: 6, bonus: 0 }]);
    expect(parseDice('d20')).toEqual([{ count: 1, sides: 20, bonus: 0 }]);
    expect(parseDice('1d4-1')).toEqual([{ count: 1, sides: 4, bonus: -1 }]);
    expect(parseDice(' 1d6 + 2 ')).toEqual([{ count: 1, sides: 6, bonus: 2 }]);
    expect(parseDice('2D6')).toEqual([{ count: 2, sides: 6, bonus: 0 }]);
  });

  it('несколько групп костей: константы складываются в бонус первой группы', () => {
    expect(parseDice('2d6+1d4+3')).toEqual([
      { count: 2, sides: 6, bonus: 3 },
      { count: 1, sides: 4, bonus: 0 },
    ]);
    expect(parseDice('3+1d8')).toEqual([{ count: 1, sides: 8, bonus: 3 }]);
  });

  it('чистая константа и вычитаемые кости', () => {
    expect(parseDice('5')).toEqual([{ count: 0, sides: 0, bonus: 5 }]);
    expect(parseDice('-1d4')).toEqual([{ count: -1, sides: 4, bonus: 0 }]);
  });

  it('некорректные выражения — ошибка', () => {
    for (const bad of ['', 'abc', '1d', '1d0', '2x6', '1d6+', '+', '1d6++2', '0d6']) {
      expect(() => parseDice(bad), bad).toThrow();
    }
  });
});

describe('rollDice', () => {
  it('rolls содержит каждый кубик, total = сумма + бонус', () => {
    const r = createRng('rolls');
    for (let i = 0; i < 200; i++) {
      const { total, rolls } = rollDice(r, '2d6+1d4+3');
      expect(rolls).toHaveLength(3);
      const [a = 0, b = 0, c = 0] = rolls;
      expect(a).toBeGreaterThanOrEqual(1);
      expect(a).toBeLessThanOrEqual(6);
      expect(b).toBeGreaterThanOrEqual(1);
      expect(b).toBeLessThanOrEqual(6);
      expect(c).toBeGreaterThanOrEqual(1);
      expect(c).toBeLessThanOrEqual(4);
      expect(total).toBe(a + b + c + 3);
    }
  });

  it('константа без костей не трогает RNG', () => {
    const r = createRng('const');
    const before = [...r.s];
    expect(rollDice(r, '5')).toEqual({ total: 5, rolls: [] });
    expect(r.s).toEqual(before);
  });

  it('вычитаемые кости уменьшают итог', () => {
    const r = createRng('minus');
    for (let i = 0; i < 100; i++) {
      const { total, rolls } = rollDice(r, '-1d4');
      expect(rolls).toHaveLength(1);
      expect(total).toBe(-(rolls[0] ?? 0));
      expect(total).toBeGreaterThanOrEqual(-4);
      expect(total).toBeLessThanOrEqual(-1);
    }
  });

  it('одинаковый сид — одинаковые броски', () => {
    const a = createRng('same');
    const b = createRng('same');
    expect([rollDice(a, '4d6'), rollDice(a, '1d20+5')]).toEqual([rollDice(b, '4d6'), rollDice(b, '1d20+5')]);
  });
});
