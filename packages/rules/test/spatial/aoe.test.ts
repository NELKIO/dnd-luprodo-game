import { describe, expect, it } from 'vitest';
import { HIGH_GROUND_MIN_DELTA, heightDelta, inArea } from '../../src';
import { v } from '../fixtures/miniMap';

const O = v(0, 0, 0);
const deg = (a: number) => (a * Math.PI) / 180;
/** Точка на расстоянии `r` под углом `a` (градусы) от оси +Z в плоскости XZ. */
const polar = (r: number, a: number) => v(r * Math.sin(deg(a)), 0, r * Math.cos(deg(a)));

describe('inArea: конус 2024 (ширина = расстоянию от точки происхождения)', () => {
  const dirZ = v(0, 0, 1);
  it('конус 4,5 м: на оси 4 м — внутри, 5 м — снаружи', () => {
    expect(inArea('cone', O, dirZ, 4.5, undefined, v(0, 0, 4))).toBe(true);
    expect(inArea('cone', O, dirZ, 4.5, undefined, v(0, 0, 5))).toBe(false);
  });

  it('60° от оси — снаружи; полуугол ≈ 26,57°', () => {
    expect(inArea('cone', O, dirZ, 4.5, undefined, polar(3, 60))).toBe(false);
    expect(inArea('cone', O, dirZ, 4.5, undefined, polar(3, 26))).toBe(true);
    expect(inArea('cone', O, dirZ, 4.5, undefined, polar(3, 27))).toBe(false);
  });

  it('позади точки происхождения — снаружи; длина — по оси (плоский торец)', () => {
    expect(inArea('cone', O, dirZ, 4.5, undefined, v(0, 0, -1))).toBe(false);
    // на торце ширина 4,5 м: край торца (±2,25 м) внутри
    expect(inArea('cone', O, dirZ, 4.5, undefined, v(2.25, 0, 4.5))).toBe(true);
  });

  it('направление не нормировано и может быть любым', () => {
    expect(inArea('cone', O, v(10, 0, 0), 4.5, undefined, v(4, 0, 0))).toBe(true);
    expect(inArea('cone', O, v(10, 0, 0), 4.5, undefined, v(0, 0, 4))).toBe(false);
  });

  it('без направления конус не определён — false', () => {
    expect(inArea('cone', O, undefined, 4.5, undefined, v(0, 0, 1))).toBe(false);
  });
});

describe('inArea: сфера и эманация', () => {
  it('сфера 6 м (20 фт): граница включительна, в 3D', () => {
    const c = v(5, 0, 5);
    expect(inArea('sphere', c, undefined, 6, undefined, v(11, 0, 5))).toBe(true);
    expect(inArea('sphere', c, undefined, 6, undefined, v(11.01, 0, 5))).toBe(false);
    expect(inArea('sphere', c, undefined, 6, undefined, v(5, 6, 5))).toBe(true);
    expect(inArea('sphere', c, undefined, 6, undefined, v(9, 3, 9))).toBe(false);
    expect(inArea('sphere', c, undefined, 6, undefined, c)).toBe(true);
  });

  it('эманация — сфера вокруг источника', () => {
    expect(inArea('emanation', O, undefined, 4.5, undefined, v(4.5, 0, 0))).toBe(true);
    expect(inArea('emanation', O, undefined, 4.5, undefined, v(4.6, 0, 0))).toBe(false);
  });
});

describe('inArea: куб, линия, цилиндр', () => {
  it('куб с направлением: точка происхождения — центр грани, куб тянется вдоль направления', () => {
    const d = v(0, 0, 1);
    expect(inArea('cube', O, d, 4.5, undefined, v(0, 0, 4.4))).toBe(true);
    expect(inArea('cube', O, d, 4.5, undefined, v(2.25, 0, 2))).toBe(true);
    expect(inArea('cube', O, d, 4.5, undefined, v(2.3, 0, 2))).toBe(false);
    expect(inArea('cube', O, d, 4.5, undefined, v(0, 0, -0.1))).toBe(false);
    expect(inArea('cube', O, d, 4.5, undefined, v(0, 0, 4.6))).toBe(false);
  });

  it('куб без направления — с центром в точке происхождения', () => {
    expect(inArea('cube', O, undefined, 3, undefined, v(1.5, 1.5, -1.5))).toBe(true);
    expect(inArea('cube', O, undefined, 3, undefined, v(1.6, 0, 0))).toBe(false);
  });

  it('линия 30 м × 1,5 м', () => {
    const d = v(1, 0, 0);
    expect(inArea('line', O, d, 30, 1.5, v(29, 0, 0.7))).toBe(true);
    expect(inArea('line', O, d, 30, 1.5, v(29, 0, 0.8))).toBe(false);
    expect(inArea('line', O, d, 30, 1.5, v(31, 0, 0))).toBe(false);
    expect(inArea('line', O, d, 30, 1.5, v(-0.5, 0, 0))).toBe(false);
    // ширина по умолчанию — 1,5 м (5 фт)
    expect(inArea('line', O, d, 30, undefined, v(10, 0, 0.75))).toBe(true);
    expect(inArea('line', O, d, 30, undefined, v(10, 0, 0.76))).toBe(false);
  });

  it('цилиндр: радиус = size, высота = width, основание в точке происхождения', () => {
    const c = v(5, 0, 5);
    expect(inArea('cylinder', c, undefined, 1.5, 12, v(6.5, 0, 5))).toBe(true);
    expect(inArea('cylinder', c, undefined, 1.5, 12, v(6.6, 0, 5))).toBe(false);
    expect(inArea('cylinder', c, undefined, 1.5, 12, v(5, 12, 5))).toBe(true);
    expect(inArea('cylinder', c, undefined, 1.5, 12, v(5, 12.1, 5))).toBe(false);
    expect(inArea('cylinder', c, undefined, 1.5, 12, v(5, -0.1, 5))).toBe(false);
  });
});

describe('heightDelta', () => {
  it('положительна, если a выше b; порог преимущества высоты — 2,5 м', () => {
    expect(heightDelta(v(0, 3, 0), v(5, 0, 5))).toBe(3);
    expect(heightDelta(v(5, 0, 5), v(0, 3, 0))).toBe(-3);
    expect(HIGH_GROUND_MIN_DELTA).toBe(2.5);
    expect(heightDelta(v(0, 3, 0), v(0, 0, 0)) >= HIGH_GROUND_MIN_DELTA).toBe(true);
  });
});
