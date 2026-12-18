import type { Vec3 } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildRingPatch, MAX_RING_DROP } from '../src/overlay/highlights';
import { createOverlayLayer } from '../src/overlay/layer';
import { DEFAULT_OVERLAY_STYLE } from '../src/overlay/style';
import { buildSurfaceArrays } from '../src/overlay/surface';
import { MINI } from './fixtures';

const surface = buildSurfaceArrays(MINI);

/** Высота поверхности в вершине квада клетки: угол, прижатый внутрь клетки (центр — среднее четырёх вершин). */
function expectOnSurface(pos: ArrayLike<number>, quads: number): number[] {
  const ys: number[] = [];
  for (let q = 0; q < quads; q++) {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < 4; k++) {
      cx += (pos[(q * 4 + k) * 3] as number) / 4;
      cz += (pos[(q * 4 + k) * 3 + 2] as number) / 4;
    }
    for (let k = 0; k < 4; k++) {
      const x = pos[(q * 4 + k) * 3] as number;
      const y = pos[(q * 4 + k) * 3 + 1] as number;
      const z = pos[(q * 4 + k) * 3 + 2] as number;
      const inX = x + Math.sign(cx - x) * 1e-6;
      const inZ = z + Math.sign(cz - z) * 1e-6;
      expect(y).toBeCloseTo(groundHeightAt(MINI, inX, inZ), 4);
      ys.push(y);
    }
  }
  return ys;
}

describe('кольца подсветки по рельефу', () => {
  it('над лестницей вершины кольца лежат на ступенях (а не плоско на уровне ног)', () => {
    const at = { x: 0.5, z: 4 };
    const y0 = groundHeightAt(MINI, at.x, at.z);
    const out = new Float32Array(4096 * 3);
    const quads = buildRingPatch(surface, MINI, at.x, y0, at.z, 0.9, out, 0, 1024);
    // Квадрат кольца: столбцы 0–2, строки 6–9; столбец 2 — пол двора на 1,5 м ниже ступени — исключён.
    expect(quads).toBe(8);
    const ys = expectOnSurface(out, quads);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.9);
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < quads * 4; i++) maxZ = Math.max(maxZ, out[i * 3 + 2] as number);
    expect(maxZ).toBeGreaterThanOrEqual(at.z + 0.9);
  });

  it('у края галереи кольцо не «стекает» на двор на 3 м ниже и не лезет на стены', () => {
    const out = new Float32Array(4096 * 3);
    const quads = buildRingPatch(surface, MINI, 2.25, 3, 6.25, 0.9, out, 0, 1024);
    expect(quads).toBeGreaterThan(0);
    const ys = expectOnSurface(out, quads);
    for (const y of ys) expect(Math.abs(y - 3)).toBeLessThanOrEqual(MAX_RING_DROP);
    // Рядом с колонной (верх 4 м) — колонна исключена.
    const q2 = buildRingPatch(surface, MINI, 4.75, 0, 3.5, 0.9, out, 0, 1024);
    for (let i = 0; i < q2 * 4; i++) expect(out[i * 3 + 1]).toBe(0);
  });

  it('ёмкость: квады сверх лимита не пишутся', () => {
    const out = new Float32Array(4096 * 3);
    expect(buildRingPatch(surface, MINI, 4, 0, 1.5, 2, out, 0, 5)).toBe(5);
  });

  it('слой: кольцо существа на лестнице лежит на поверхности и едет вместе с ним', () => {
    const scene = new THREE.Scene();
    const pos: Vec3 = { x: 0.5, y: groundHeightAt(MINI, 0.5, 3.5), z: 3.5 };
    const layer = createOverlayLayer({ scene, camera: new THREE.PerspectiveCamera() }, MINI, DEFAULT_OVERLAY_STYLE, {
      resolveEntity: () => ({ pos, radius: 0.4 }),
    });
    layer.set({ selection: ['pim'], rangeRings: [], highlights: [{ entity: 'pim', kind: 'ally' }], markers: [] });
    layer.update(1 / 60);
    const mesh = layer.group.getObjectByName('overlay.highlights') as THREE.Mesh;
    const g = mesh.geometry;
    const quads = g.drawRange.count / 6;
    expect(quads).toBeGreaterThan(8);
    expectOnSurface(g.getAttribute('position').array, quads);
    // Существо поднялось по лестнице — кольцо перестроено на новом месте.
    pos.z = 5;
    pos.y = groundHeightAt(MINI, 0.5, 5);
    layer.update(1 / 60);
    const ys = expectOnSurface(g.getAttribute('position').array, g.drawRange.count / 6);
    expect(Math.max(...ys)).toBeGreaterThan(2.5);
    layer.dispose();
  });
});
