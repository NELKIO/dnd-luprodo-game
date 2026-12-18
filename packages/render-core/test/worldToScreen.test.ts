import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ScreenPoint } from '../src/types';
import { projectToScreen, screenToRay, worldToScreen } from '../src/worldToScreen';
import { lookCamera, rng } from './fixtures';

const size = { width: 1600, height: 900 };

function distToRay(p: THREE.Vector3, o: THREE.Vector3, d: THREE.Vector3): number {
  const v = p.clone().sub(o);
  return v.sub(d.clone().multiplyScalar(v.dot(d))).length();
}

describe('worldToScreen', () => {
  it('центр кадра, известная точка, верх экрана — меньший y', () => {
    const cam = lookCamera({ x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: 0 }, 1, 90);
    const s = { width: 200, height: 200 };
    expect(worldToScreen(cam, s, { x: 0, y: 0, z: 0 })).toEqual({ x: 100, y: 100, visible: true });
    // fov 90° на дистанции 10: полувысота кадра 10 → (5, 5) — это NDC (0,5; 0,5).
    const q = worldToScreen(cam, s, { x: 5, y: 5, z: 0 });
    expect(q.x).toBeCloseTo(150, 9);
    expect(q.y).toBeCloseTo(50, 9);
    expect(q.visible).toBe(true);
  });

  it('за камерой, за дальней плоскостью и вне кадра — не видно', () => {
    const cam = lookCamera({ x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: 0 }, 1, 90);
    const s = { width: 200, height: 200 };
    expect(worldToScreen(cam, s, { x: 0, y: 0, z: 20 }).visible).toBe(false);
    expect(worldToScreen(cam, s, { x: 0, y: 0, z: -1000 }).visible).toBe(false);
    const off = worldToScreen(cam, s, { x: 30, y: 0, z: 0 });
    expect(off.visible).toBe(false);
    expect(off.x).toBeGreaterThan(200);
  });

  it('`out` переиспользуется (без аллокаций в кадре) и совпадает с `projectToScreen`', () => {
    const cam = lookCamera({ x: 16, y: 14, z: -4 }, { x: 16, y: 0, z: 12 }, size.width / size.height);
    const out: ScreenPoint = { x: 0, y: 0, visible: false };
    const r = worldToScreen(cam, size, { x: 15, y: 0, z: 10 }, out);
    expect(r).toBe(out);
    const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    expect(projectToScreen(m.elements, size.width, size.height, { x: 15, y: 0, z: 10 })).toEqual(r);
  });

  it('круговой путь: экран → луч проходит через исходную точку (перспектива и орто)', () => {
    const rand = rng(7);
    const ortho = new THREE.OrthographicCamera(-16, 16, 9, -9, 0.1, 400);
    for (let k = 0; k < 60; k++) {
      const target = new THREE.Vector3(rand() * 32, 0, rand() * 32);
      const pos = target.clone().add(new THREE.Vector3(rand() * 20 - 10, 5 + rand() * 25, rand() * 20 - 10));
      const persp = lookCamera(pos, target, size.width / size.height, 30 + rand() * 30);
      ortho.position.copy(pos);
      ortho.lookAt(target);
      ortho.updateMatrixWorld(true);
      for (const cam of [persp, ortho]) {
        const p = target.clone().add(new THREE.Vector3(rand() * 6 - 3, rand() * 3, rand() * 6 - 3));
        const s = worldToScreen(cam, size, p);
        if (!s.visible) continue;
        const o = new THREE.Vector3();
        const d = new THREE.Vector3();
        screenToRay(cam, size, s.x, s.y, o, d);
        expect(d.length()).toBeCloseTo(1, 9);
        expect(distToRay(p, o, d)).toBeLessThan(1e-6 * (1 + p.distanceTo(o)));
        // И обратно: точка луча на той же глубине проецируется в тот же пиксель.
        const back = worldToScreen(cam, size, o.clone().addScaledVector(d, p.clone().sub(o).dot(d)));
        expect(back.x).toBeCloseTo(s.x, 5);
        expect(back.y).toBeCloseTo(s.y, 5);
      }
    }
  });
});
