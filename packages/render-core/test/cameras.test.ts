import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createIsoFixedRig } from '../src/cameras/isoFixed';
import { createOrbitRig } from '../src/cameras/orbit';
import { boundsFromMap, yawForward, yawRight } from '../src/cameras/rig';
import { createTabletopRig } from '../src/cameras/tabletop';
import { createCameraController, createTacticalRig } from '../src/cameras/tactical';
import { worldToScreen } from '../src/worldToScreen';
import { MINI, stubHost } from './fixtures';

const DEG = Math.PI / 180;
const settle = (rig: { update(dt: number): void }, frames = 240) => {
  for (let i = 0; i < frames; i++) rig.update(1 / 60);
};
/** Возвышение взгляда камеры над горизонтом (рад, положительное — вниз). */
const pitchDown = (cam: THREE.Camera) => {
  const f = cam.getWorldDirection(new THREE.Vector3());
  return Math.asin(-f.y);
};

describe('орбитальная камера (BG3)', () => {
  const opts = { minDist: 4, maxDist: 28, minPolar: 0.6, maxPolar: 1.2 };

  it('наклон зависит от зума: вблизи — к горизонту, издали — сверху; камера смотрит на цель', () => {
    const host = stubHost();
    const rig = createOrbitRig(host, { ...opts, initialDist: 4 });
    rig.activate();
    rig.focus({ x: 10, y: 0, z: 10 }, { instant: true });
    expect(rig.polar).toBeCloseTo(1.2, 9);
    expect(pitchDown(rig.camera)).toBeCloseTo(Math.PI / 2 - 1.2, 9);
    expect(rig.camera.position.distanceTo(new THREE.Vector3(10, 0, 10))).toBeCloseTo(4, 9);
    rig.zoom(-100);
    settle(rig, 600);
    expect(rig.zoomValue).toBeCloseTo(28, 3);
    expect(rig.polar).toBeCloseTo(0.6, 3);
    // Цель в центре кадра.
    const s = worldToScreen(rig.camera, host.size, { x: 10, y: 0, z: 10 });
    expect(s.x).toBeCloseTo(400, 6);
    expect(s.y).toBeCloseTo(300, 6);
    expect(host.camera).toBe(rig.camera);
  });

  it('зум ограничен, шаг > 0 — ближе', () => {
    const rig = createOrbitRig(stubHost(), { ...opts, initialDist: 10 });
    rig.zoom(1);
    expect(rig.goal.zoom).toBeLessThan(10);
    rig.zoom(1000);
    expect(rig.goal.zoom).toBe(4);
  });

  it('rotate(+90): взгляд поворачивается вправо по экрану; Q/E-клавиши — то же направление', () => {
    const rig = createOrbitRig(stubHost(), opts);
    const right0 = yawRight(rig.yaw, new THREE.Vector3());
    rig.rotate(90);
    settle(rig);
    const fwd = yawForward(rig.yaw, new THREE.Vector3());
    expect(fwd.x).toBeCloseTo(right0.x, 6);
    expect(fwd.z).toBeCloseTo(right0.z, 6);
    // Направление взгляда камеры по горизонтали совпадает с рысканием (как `facing`).
    const cf = rig.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    expect(cf.x).toBeCloseTo(fwd.x, 6);
    expect(cf.z).toBeCloseTo(fwd.z, 6);
  });

  it('pan вправо: прежняя цель уходит влево по экрану; рамка карты держит цель', () => {
    const host = stubHost();
    const rig = createOrbitRig(host, { ...opts, bounds: boundsFromMap(MINI) });
    rig.activate();
    rig.focus({ x: 4, y: 0, z: 4 }, { instant: true });
    rig.pan(1, 0);
    settle(rig);
    expect(worldToScreen(rig.camera, host.size, { x: 4, y: 0, z: 4 }).x).toBeLessThan(400);
    rig.focus({ x: 100, y: 0, z: -50 }, { instant: true });
    expect(rig.target.x).toBe(8);
    expect(rig.target.z).toBe(0);
  });

  it('heightAt: цель ложится на рельеф; NaN — высота не меняется', () => {
    const rig = createOrbitRig(stubHost(), { ...opts, heightAt: (x) => (x > 5 ? 3 : Number.NaN) });
    rig.focus({ x: 6, y: 0, z: 2 }, { instant: true });
    expect(rig.target.y).toBe(3);
    rig.focus({ x: 1, y: 0.5, z: 2 }, { instant: true });
    expect(rig.target.y).toBe(0.5);
  });
});

describe('фиксированная изометрия (S1)', () => {
  for (const angle of [30, 35.264] as const) {
    it(`возвышение ${angle}°, рыскание 45°, орто; Q/E — шаг 90°`, () => {
      const host = stubHost(1600, 900);
      const rig = createIsoFixedRig(host, { angleDeg: angle, zoomRange: [6, 20] });
      rig.activate();
      rig.focus({ x: 16, y: 0, z: 16 }, { instant: true });
      expect((rig.camera as THREE.OrthographicCamera).isOrthographicCamera).toBe(true);
      expect(pitchDown(rig.camera)).toBeCloseTo(angle * DEG, 9);
      expect(rig.yaw).toBeCloseTo(Math.PI / 4, 12);
      const oc = rig.camera as THREE.OrthographicCamera;
      expect(oc.top).toBeCloseTo(13, 9);
      expect(oc.right / oc.top).toBeCloseTo(1600 / 900, 9);
      rig.rotate(90);
      settle(rig);
      expect(rig.yaw).toBeCloseTo(Math.PI / 4 - Math.PI / 2, 6);
      const s = worldToScreen(rig.camera, host.size, { x: 16, y: 0, z: 16 });
      expect(s.x).toBeCloseTo(800, 6);
      expect(s.y).toBeCloseTo(450, 6);
    });
  }

  it('снап к пикселям: сдвиг камеры по экрану кратен размеру пикселя', () => {
    const host = stubHost(1600, 900);
    const rig = createIsoFixedRig(host, { angleDeg: 30, zoomRange: [10, 10], snapPixels: 200 });
    rig.activate();
    const wpp = 20 / 200;
    for (const x of [16, 16.013, 16.37]) {
      rig.focus({ x, y: 0, z: 16 }, { instant: true });
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.camera.quaternion);
      const r = rig.camera.position.dot(right) / wpp;
      expect(Math.abs(r - Math.round(r))).toBeLessThan(1e-6);
    }
  });
});

describe('тактическая камера и контроллер (клавиша O)', () => {
  it('setMode переносит цель и рыскание, меняет активную камеру; почти сверху', () => {
    const host = stubHost();
    const free = createOrbitRig(host, { minDist: 4, maxDist: 28, minPolar: 0.6, maxPolar: 1.2 });
    const tactical = createTacticalRig(host);
    const ctl = createCameraController(host, { free, tactical, resolveEntity: () => ({ x: 7, y: 0, z: 3 }) });
    ctl.focus({ entity: 'pim' }, { instant: true });
    ctl.rotate(30);
    ctl.update(1);
    ctl.setMode('tactical');
    expect(ctl.mode).toBe('tactical');
    expect(host.camera).toBe(tactical.camera);
    expect(tactical.target.x).toBeCloseTo(7, 9);
    expect(tactical.yaw).toBeCloseTo(free.getView().yaw, 9);
    expect(pitchDown(tactical.camera)).toBeGreaterThan(80 * DEG);
    ctl.setMode('free');
    expect(host.camera).toBe(free.camera);
  });
});

describe('стол (S5)', () => {
  it('наклон свободный (не от зума), узкий FOV', () => {
    const rig = createTabletopRig(stubHost(), { initialPolar: 0.9 });
    rig.zoom(-3);
    settle(rig);
    expect(rig.polar).toBeCloseTo(0.9, 9);
    expect((rig.camera as THREE.PerspectiveCamera).fov).toBeLessThan(35);
  });
});
