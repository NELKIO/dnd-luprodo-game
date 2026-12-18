import { describe, expect, it } from 'vitest';
import { createAdaptiveResolution } from '../src/adaptiveResolution';
import type { PixelRatioSource } from '../src/types';

/** Поддельные часы + запись `setPixelRatio`; `run(ms, frameMs)` — кадры по 1/60 с заданной длительностью. */
function rig(opts: { dpr?: number; start?: number } = {}) {
  let t = 0;
  const set: (PixelRatioSource | null)[] = [];
  const ar = createAdaptiveResolution(
    { setPixelRatio: (r) => set.push(r) },
    {
      min: 1,
      max: 1.5,
      start: opts.start ?? 1.25,
      targetMs: 16.7,
      hysteresisMs: 2,
      now: () => t,
      devicePixelRatio: () => opts.dpr ?? 2,
    },
  );
  const run = (ms: number, frameMs: number) => {
    const end = t + ms;
    while (t < end) {
      t += 1000 / 60;
      ar.update(frameMs);
    }
  };
  return { ar, set, run };
}

describe('createAdaptiveResolution', () => {
  it('ставит начальный DPR сразу', () => {
    const { ar, set } = rig();
    expect(ar.ratio).toBe(1.25);
    expect(set).toEqual([1.25]);
  });

  it('медленные кадры — шаг вниз до min, не ниже', () => {
    const { ar, run } = rig();
    run(1500, 25);
    expect(ar.ratio).toBe(1.125);
    run(10_000, 25);
    expect(ar.ratio).toBe(1);
  });

  it('гистерезис: кадр чуть выше цели не трогает DPR', () => {
    const { ar, run } = rig();
    run(20_000, 18.2);
    expect(ar.ratio).toBe(1.25);
  });

  it('запас — пробы вверх до max (ограничен DPR устройства)', () => {
    const { ar, run } = rig();
    run(60_000, 16.7);
    expect(ar.ratio).toBe(1.5);
    const low = rig({ dpr: 1 });
    expect(low.ar.ratio).toBe(1);
    low.run(30_000, 8);
    expect(low.ar.ratio).toBe(1);
  });

  it('неудачная проба — откат и удвоение паузы (без пилы)', () => {
    let t = 0;
    let ratio = 0;
    const changes: number[] = [];
    const ar = createAdaptiveResolution(
      {
        setPixelRatio: (r) => {
          ratio = r as number;
          changes.push(t);
        },
      },
      { min: 1, max: 1.5, start: 1.25, targetMs: 16.7, hysteresisMs: 2, now: () => t, devicePixelRatio: () => 2 },
    );
    // «Сцена»: при DPR > 1,25 кадр 22 мс, иначе 16,7 (vsync).
    for (let i = 0; i < 60 * 120; i++) {
      t += 1000 / 60;
      ar.update(ratio > 1.25 ? 22 : 16.7);
    }
    expect(ar.ratio).toBe(1.25);
    // Пары «вверх → вниз»: паузы между пробами растут.
    const ups: number[] = [];
    for (let i = 1; i < changes.length; i += 2) ups.push(changes[i] as number);
    expect(ups.length).toBeGreaterThan(2);
    expect(ups.length).toBeLessThan(12);
    const gaps = ups.slice(1).map((u, i) => u - (ups[i] as number));
    for (let i = 1; i < gaps.length; i++) expect(gaps[i] as number).toBeGreaterThan(gaps[i - 1] as number);
  });

  it('pin закрепляет DPR, null — снова адаптация; dispose снимает переопределение', () => {
    const { ar, set, run } = rig();
    ar.pin(0.5);
    expect(ar.ratio).toBe(0.5);
    run(5000, 40);
    expect(ar.ratio).toBe(0.5);
    ar.pin(null);
    expect(ar.ratio).toBe(1);
    ar.dispose();
    expect(set.at(-1)).toBeNull();
    run(5000, 40);
    expect(set.at(-1)).toBeNull();
  });
});
