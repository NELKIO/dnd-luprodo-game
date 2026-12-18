import { describe, expect, it } from 'vitest';
import { createRng, nextU32, rollDie } from '../src';

describe('sfc32', () => {
  it('sfc32 детерминирован', () => {
    const a = createRng('trial');
    const b = createRng('trial');
    expect([nextU32(a), nextU32(a)]).toEqual([nextU32(b), nextU32(b)]);
  });

  it('разные сиды дают разные последовательности', () => {
    const a = createRng('trial');
    const b = createRng('trial2');
    const sa = [nextU32(a), nextU32(a), nextU32(a)];
    const sb = [nextU32(b), nextU32(b), nextU32(b)];
    expect(sa).not.toEqual(sb);
  });

  it('состояние — чистый JSON из u32; после JSON-круга поток продолжается так же', () => {
    const a = createRng('json');
    nextU32(a);
    expect(a.seed).toBe('json');
    expect(a.s).toHaveLength(4);
    for (const v of a.s) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(2 ** 32);
    }
    const b = JSON.parse(JSON.stringify(a)) as typeof a;
    expect([nextU32(a), nextU32(a)]).toEqual([nextU32(b), nextU32(b)]);
  });

  it('nextU32 мутирует переданный rng и возвращает u32', () => {
    const r = createRng('mut');
    const before = [...r.s];
    const v = nextU32(r);
    expect(r.s).not.toEqual(before);
    expect(Number.isInteger(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(2 ** 32);
  });

  it('эталонные значения (фиксируют алгоритм: смена сида или формулы ломает реплеи)', () => {
    const r = createRng('trial');
    expect([nextU32(r), nextU32(r), nextU32(r)]).toEqual(GOLDEN_TRIAL);
  });
});

describe('rollDie', () => {
  it('d20 выдаёт все грани 1..20 и только их, распределение близко к равномерному', () => {
    const r = createRng('uniform');
    const counts = new Array<number>(21).fill(0);
    for (let i = 0; i < 4000; i++) {
      const v = rollDie(r, 20);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(20);
      counts[v] = (counts[v] ?? 0) + 1;
    }
    for (let face = 1; face <= 20; face++) {
      expect(counts[face]).toBeGreaterThan(140);
      expect(counts[face]).toBeLessThan(260);
    }
  });

  it('d1 всегда 1', () => {
    const r = createRng('d1');
    expect(rollDie(r, 1)).toBe(1);
  });

  it('некорректное число граней — ошибка', () => {
    const r = createRng('bad');
    expect(() => rollDie(r, 0)).toThrow();
    expect(() => rollDie(r, -6)).toThrow();
    expect(() => rollDie(r, 2.5)).toThrow();
  });
});

// Эталон: сверено с независимой эталонной реализацией cyrb128 + sfc32 (bryc, PractRand) с 12 холостыми шагами.
// Регрессионный якорь для реплеев и golden-тестов: менять только вместе с версией состояния.
const GOLDEN_TRIAL: number[] = [121906870, 1861474727, 393787068];
