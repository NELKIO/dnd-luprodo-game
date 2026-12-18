import { describe, expect, it } from 'vitest';
import {
  DIE_KINDS,
  type DieKind,
  dieShape,
  parseDice,
  type Q4,
  qmul,
  rotate,
  type V3,
  valueUp,
} from '../src/dice/polyhedra';
import { type DieThrow, hashSeed, simulateThrow } from '../src/dice/sim';

const SIDES: Record<DieKind, { faces: number; verts: number; group: number; sides: number }> = {
  d4: { faces: 4, verts: 3, group: 12, sides: 4 },
  d6: { faces: 6, verts: 4, group: 24, sides: 6 },
  d8: { faces: 8, verts: 3, group: 24, sides: 8 },
  d10: { faces: 10, verts: 4, group: 10, sides: 10 },
  d12: { faces: 12, verts: 5, group: 60, sides: 12 },
  d20: { faces: 20, verts: 3, group: 60, sides: 20 },
};
const TRAY = { halfW: 7.5, halfD: 5 };

const finalQuat = (t: ReturnType<typeof simulateThrow>, i: number): Q4 => {
  const k = ((t.frames - 1) * t.n + i) * 4;
  return [t.rot[k] as number, t.rot[k + 1] as number, t.rot[k + 2] as number, t.rot[k + 3] as number];
};
const fixQuat = (t: ReturnType<typeof simulateThrow>, i: number): Q4 => [
  t.fix[i * 4] as number,
  t.fix[i * 4 + 1] as number,
  t.fix[i * 4 + 2] as number,
  t.fix[i * 4 + 3] as number,
];

describe('dice polyhedra', () => {
  for (const kind of DIE_KINDS) {
    it(`${kind}: faces, numbering and symmetry group`, () => {
      const s = dieShape(kind);
      const want = SIDES[kind];
      expect(s.faces.length).toBe(want.faces);
      for (const f of s.faces) expect(f.length).toBe(want.verts);
      expect(s.symmetries.length).toBe(want.group);
      expect(s.sides).toBe(want.sides);
      if (kind !== 'd4') {
        expect([...s.faceValue].sort((a, b) => a - b)).toEqual(Array.from({ length: want.sides }, (_, i) => i + 1));
        // Противоположные грани в сумме дают sides + 1.
        s.normals.forEach((n, i) => {
          const j = s.normals.findIndex((m) => n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < -0.9999);
          expect(j).toBeGreaterThanOrEqual(0);
          expect((s.faceValue[i] as number) + (s.faceValue[j] as number)).toBe(want.sides + 1);
        });
        // Грани обходятся против часовой стрелки снаружи: нормаль по правилу правой руки смотрит наружу.
        s.faces.forEach((f, i) => {
          const [a, b, c] = f.map((k) => s.vertices[k] as V3) as [V3, V3, V3];
          const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          const nn = s.normals[i] as V3;
          expect(n[0] * nn[0] + n[1] * nn[1] + n[2] * nn[2]).toBeGreaterThan(0);
        });
      }
    });

    it(`${kind}: the fix table moves every value onto every landed feature`, () => {
      const s = dieShape(kind);
      const features: V3[] =
        kind === 'd4'
          ? s.vertices.map((v) => {
              const l = Math.hypot(...v);
              return [v[0] / l, v[1] / l, v[2] / l];
            })
          : s.normals;
      for (let v = 1; v <= s.sides; v++)
        features.forEach((f, k) => {
          const d = rotate((s.fix[v - 1] as Q4[])[k] as Q4, s.upDirs[v - 1] as V3);
          expect(d[0] * f[0] + d[1] * f[1] + d[2] * f[2]).toBeGreaterThan(0.9999);
        });
    });
  }

  it('parses dice strings', () => {
    expect(parseDice('3d6')).toEqual({ count: 3, kind: 'd6' });
    expect(parseDice('d20')).toEqual({ count: 1, kind: 'd20' });
    expect(parseDice('1d100')).toBeNull();
  });
});

describe('dice throw simulation', () => {
  it('is deterministic for a seed and independent of the forced values', () => {
    const a = simulateThrow(
      [
        { kind: 'd20', value: 17 },
        { kind: 'd6', value: 2 },
      ],
      hashSeed('roll-1'),
      TRAY,
    );
    const b = simulateThrow(
      [
        { kind: 'd20', value: 17 },
        { kind: 'd6', value: 2 },
      ],
      hashSeed('roll-1'),
      TRAY,
    );
    const c = simulateThrow(
      [
        { kind: 'd20', value: 3 },
        { kind: 'd6', value: 5 },
      ],
      hashSeed('roll-1'),
      TRAY,
    );
    expect(Array.from(a.pos)).toEqual(Array.from(b.pos));
    expect(Array.from(a.rot)).toEqual(Array.from(b.rot));
    expect(Array.from(a.fix)).toEqual(Array.from(b.fix));
    expect(Array.from(c.pos)).toEqual(Array.from(a.pos));
    const d = simulateThrow(
      [
        { kind: 'd20', value: 17 },
        { kind: 'd6', value: 2 },
      ],
      hashSeed('roll-2'),
      TRAY,
    );
    expect(Array.from(d.pos)).not.toEqual(Array.from(a.pos));
  });

  for (const kind of DIE_KINDS) {
    it(`${kind}: lands showing the forced value, flat and inside the tray`, () => {
      const sides = dieShape(kind).sides;
      for (let seed = 0; seed < 6; seed++) {
        const dice: DieThrow[] = [
          { kind, value: 1 + ((seed * 7) % sides) },
          { kind, value: sides - (seed % sides) },
        ];
        const t = simulateThrow(dice, hashSeed(kind, seed), TRAY);
        expect(t.settled).toBeLessThan(t.frames + 1);
        expect(t.quality).toBeGreaterThan(0.95);
        dice.forEach((d, i) => {
          const q = qmul(finalQuat(t, i), fixQuat(t, i));
          expect(valueUp(dieShape(kind), q)).toBe(d.value);
          const k = ((t.frames - 1) * t.n + i) * 3;
          expect(Math.abs(t.pos[k] as number)).toBeLessThan(TRAY.halfW);
          expect(Math.abs(t.pos[k + 2] as number)).toBeLessThan(TRAY.halfD);
          expect(t.pos[k + 1] as number).toBeGreaterThan(0);
          expect(t.pos[k + 1] as number).toBeLessThan(1.5);
        });
      }
    });
  }

  it('settles a typical throw in under ~2.6 s and handles a big initiative throw', () => {
    const times: number[] = [];
    for (let s = 0; s < 10; s++) {
      const t = simulateThrow([{ kind: 'd20', value: 10 }], hashSeed('t', s), TRAY);
      times.push(t.settled / 60);
    }
    expect(Math.max(...times)).toBeLessThan(2.7);
    const big = simulateThrow(
      Array.from({ length: 11 }, (_, i) => ({ kind: 'd20' as const, value: 1 + i })),
      hashSeed('init'),
      TRAY,
    );
    for (let i = 0; i < 11; i++) expect(valueUp(dieShape('d20'), qmul(finalQuat(big, i), fixQuat(big, i)))).toBe(1 + i);
  });
});
