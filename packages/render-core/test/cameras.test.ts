import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createIsoFixedRig } from '../src/cameras/isoFixed';
import { createOrbitRig, heroicOrbit } from '../src/cameras/orbit';
import { boundsFromMap, createRig, mapHeightSamplers, yawForward, yawRight } from '../src/cameras/rig';
import { createTabletopRig } from '../src/cameras/tabletop';
import { createCameraController, createTacticalRig } from '../src/cameras/tactical';
import { pickMap } from '../src/picking';
import { worldToScreen } from '../src/worldToScreen';
import { ev, MINI, stubDom, stubHost } from './fixtures';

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
    expect(rig.pitch).toBeCloseTo(Math.PI / 2 - 1.2, 9);
    expect(pitchDown(rig.camera)).toBeCloseTo(rig.pitch, 9);
    expect(rig.camera.position.distanceTo(new THREE.Vector3(10, 0, 10))).toBeCloseTo(4, 9);
    rig.zoom(-100);
    settle(rig, 600);
    expect(rig.zoomValue).toBeCloseTo(28, 3);
    expect(rig.polar).toBeCloseTo(0.6, 3);
    expect(rig.pitch).toBeCloseTo(Math.PI / 2 - 0.6, 3);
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

describe('heroic boom and cinematic controls', () => {
  function setup(terrainAt = (_x: number, _z: number) => 0) {
    const host = stubHost();
    const { dom, el, win } = stubDom();
    dom.getBoundingClientRect = () => ({ left: 12, top: 25, width: 800, height: 600 }) as DOMRect;
    const common = {
      cinematic: true,
      bounds: boundsFromMap(MINI),
      heightAt: () => 0,
      terrainAt,
      yaw: 0,
      rotateSpeedDeg: 115,
      panSpeed: 0.9,
      damping: 22,
    };
    const free = createRig(host, {
      ...common,
      kind: 'orbit',
      camera: new THREE.PerspectiveCamera(40, 1, 0.08, 600),
      zoom: { min: 2.2, max: 56, step: 1.16, initial: 21 },
      ...heroicOrbit(2.2, 56),
      cursorMap: MINI,
    });
    const tactical = createRig(host, {
      ...common,
      kind: 'tactical',
      camera: new THREE.PerspectiveCamera(40, 1, 0.08, 600),
      zoom: { min: 2.2, max: 56, step: 1.16, initial: 34 },
      freePolar: { min: 0.08, max: 0.38, initial: 0.16 },
      polarFor: (_, p) => p,
    });
    const home = new THREE.Vector3(3, 0, 3);
    const ctl = createCameraController(host, { free, tactical, resolveHome: () => home });
    ctl.attach(dom);
    ctl.focus({ point: home }, { instant: true });
    const key = (code: string, down = true, shiftKey = false) =>
      win.dispatch(down ? 'keydown' : 'keyup', ev({ code, shiftKey }));
    const drag = (clientY: number, button = 2) => {
      el.dispatch('pointerdown', ev({ button }));
      el.dispatch('pointermove', ev({ clientY }));
      el.dispatch('pointerup', ev({ button }));
    };
    return { free, tactical, ctl, home, key, drag, el, host, cam: free.camera };
  }
  it('sweeps monotonically to chest height, keeps manual offset, and reaches the same pose at 30 and 120 Hz', () => {
    const { free, cam, drag, ctl } = setup();
    const other = setup();
    free.zoom(100);
    other.free.zoom(100);
    const start = free.polar;
    let last = start;
    for (let i = 0; i < 30; i++) {
      free.update(1 / 30);
      for (let j = 0; j < 4; j++) other.free.update(1 / 120);
      expect(free.zoomValue).toBeCloseTo(other.free.zoomValue, 5);
      expect(free.polar).toBeGreaterThanOrEqual(last - 1e-8);
      last = free.polar;
    }
    expect(free.polar / DEG).toBeCloseTo(85);
    expect(new THREE.Vector3(3, 1.42, 3).project(cam).y).toBeCloseTo(0, 3);
    drag(30, 1);
    settle(ctl);
    expect(free.polar).toBeCloseTo(85 * DEG - 0.15);
    ctl.zoom(-100);
    settle(ctl);
    expect(free.polar).toBeCloseTo(24 * DEG - 0.15);
    expect(free.polar).toBeLessThan(start);
    expect(new THREE.Vector3(3, 0, 3).project(cam).y).toBeCloseTo(0);
    ctl.dispose();
    other.ctl.dispose();
  });
  it('pivots through the horizon without submerging, including raised tiles, shake and return from flight', () => {
    const floor = (x: number) => (x > 4 ? 2 : 0);
    const { ctl, free, cam, drag, key } = setup(floor);
    ctl.zoom(100);
    settle(ctl);
    drag(-500);
    for (let i = 0; i < 120; i++) {
      const y = cam.position.y;
      ctl.update(1 / 120);
      expect(Math.abs(cam.position.y - y)).toBeLessThan(0.18);
      expect(cam.position.y).toBeGreaterThanOrEqual(0.55);
    }
    expect(free.polar / DEG).toBeCloseTo(116);
    expect(pitchDown(cam) / DEG).toBeCloseTo(-26);
    free.pan(-3, 0);
    ctl.shake(0.75, 0.5);
    for (let i = 0; i < 180; i++) {
      ctl.update(1 / 120);
      expect(cam.position.y).toBeGreaterThanOrEqual(floor(cam.position.x) + 0.55);
    }
    key('KeyV', true, true);
    key('KeyF');
    settle(ctl);
    key('KeyF', false);
    expect(cam.position.y).toBeCloseTo(2.55);
    key('Home');
    for (let i = 0; i < 180; i++) {
      ctl.update(1 / 120);
      expect(cam.position.y).toBeGreaterThanOrEqual(floor(cam.position.x) + 0.55);
    }
    ctl.dispose();
  });
  it('biases wheel-in toward the visible terrain only, with bounded and damped displacement', () => {
    const { free, cam, host, ctl, el } = setup();
    const at = worldToScreen(cam, host.size, { x: 4, y: 0, z: 3 });
    const wheel = { clientX: at.x + 12, clientY: at.y + 25, deltaY: -100 };
    el.dispatch('wheel', ev(wheel));
    const goal = free.goal.target.x;
    expect(goal).toBeGreaterThan(3);
    expect(goal).toBeLessThan(3.1);
    expect(free.target.x).toBe(3);
    ctl.update(1 / 60);
    expect(free.target.x).toBeGreaterThan(3);
    expect(free.target.x).toBeLessThan(goal);
    el.dispatch('wheel', ev({ ...wheel, deltaY: 100 }));
    el.dispatch('wheel', ev({ ...wheel, clientX: 0 }));
    el.dispatch('wheel', ev({ ...wheel, ctrlKey: true }));
    expect(free.goal.target.x).toBe(goal);
    settle(ctl);
    expect(free.target.x).toBeCloseTo(goal);
    ctl.dispose();
  });
  it('blends O both ways, flies vertically and H recalls the hero, yaw, distance and neutral tilt', () => {
    const { free, cam, host, ctl, home, key, drag } = setup();
    const initial = cam.position.clone();
    const angle = free.polar;
    ctl.zoom(60);
    drag(-80);
    ctl.rotate(32);
    settle(ctl);
    const close = cam.position.clone();
    key('KeyO');
    expect(host.camera.position.distanceTo(close)).toBeLessThan(1e-5);
    ctl.update(1 / 60);
    expect(host.camera.position.distanceTo(close)).toBeLessThan(0.5);
    settle(ctl);
    expect(pitchDown(host.camera)).toBeGreaterThan(79 * DEG);
    key('KeyO');
    settle(ctl);
    expect(cam.position.distanceTo(close)).toBeLessThan(1e-5);
    key('KeyV', true, true);
    drag(-1000);
    settle(ctl);
    expect(pitchDown(cam)).toBeCloseTo(-Math.PI / 2);
    const eye = cam.position.clone();
    for (const code of ['KeyW', 'Space', 'KeyC']) {
      key(code);
      ctl.update(0.1);
      key(code, false);
    }
    expect(cam.position.y - eye.y).toBeCloseTo(1.2);
    drag(1000, 1);
    settle(ctl);
    expect(pitchDown(cam)).toBeCloseTo(Math.PI / 2);
    key('KeyH');
    settle(ctl);
    expect(ctl.freeFly).toBe(false);
    expect(free.target).toEqual(home);
    expect(free.polar).toBeCloseTo(angle);
    expect(cam.position.distanceTo(initial)).toBeLessThan(1e-5);
    ctl.dispose();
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

describe('grounded camera tracking', () => {
  function setup() {
    const host = stubHost();
    const { el, dom, win } = stubDom();
    const free = createTacticalRig(host);
    const tactical = createTacticalRig(host);
    const onUserPan = vi.fn();
    const ctl = createCameraController(host, { free, tactical, onUserPan });
    ctl.attach(dom);
    const point = new THREE.Vector3(12, 8, 1);
    const source = vi.fn(() => point);
    ctl.follow(source);
    return { ctl, free, tactical, point, source, onUserPan, el, win };
  }

  it('manual portrait focus cancels a live track and notifies the director, not for missing ids', () => {
    const host = stubHost();
    const free = createTacticalRig(host, { heightAt: (x) => (x > 4 ? 3 : 0) });
    const ctl = createCameraController(host, {
      free,
      resolveEntity: (id) => (id === 'ally' ? { x: 8, y: 25, z: 2 } : undefined),
    });
    const stop = vi.fn();
    ctl.onUserPan(stop);
    ctl.follow(() => ({ x: 1, y: 15, z: 0 }));
    ctl.focus({ entity: 'missing' });
    ctl.update(1 / 60);
    expect(stop).not.toHaveBeenCalled();
    expect(free.goal.target.x).toBe(1);
    ctl.focus({ entity: 'ally' });
    ctl.update(1 / 60);
    expect(stop).toHaveBeenCalledOnce();
    expect(free.target.x).toBeLessThan(2);
    expect(free.target.y).toBeLessThan(1);
    settle(ctl);
    expect(free.target.toArray()).toEqual([8, 3, 2]);
    ctl.dispose();
  });

  it('samples once per frame, smooths XZ and transfers tracking across modes', () => {
    const { ctl, free, point, source, tactical } = setup();
    ctl.update(1 / 60);
    expect(free.target.x).toBeGreaterThan(0);
    expect(free.target.x).toBeLessThan(point.x);
    point.set(15, 42, 3);
    ctl.update(1 / 60);
    expect(source).toHaveBeenCalledTimes(2);
    expect(free.goal.target.toArray()).toEqual([15, 0, 3]);
    ctl.setMode('tactical');
    point.x = 18;
    settle(ctl);
    expect(tactical.target.x).toBeCloseTo(18);
    ctl.stopFollow();
    point.x = 45;
    settle(ctl);
    expect(tactical.target.x).toBeCloseTo(18);
  });

  it.each(['KeyW', 'ArrowUp', 'Alt+LMB', 'Shift+RMB'])(
    '%s yields from visible position, cancelling even pending travel',
    (input) => {
      const { ctl, free, point, onUserPan, win, el, source } = setup();
      ctl.update(1 / 60);
      const visible = free.target.clone();
      if (input.includes('+')) {
        el.dispatch(
          'pointerdown',
          ev({
            button: input === 'Alt+LMB' ? 0 : 2,
            altKey: input === 'Alt+LMB',
            stopPropagation: vi.fn(),
            clientX: 0,
            clientY: 0,
          }),
        );
        el.dispatch('pointermove', ev({ clientX: 12, clientY: 0, shiftKey: input === 'Shift+RMB' }));
      } else {
        win.dispatch('keydown', ev({ code: input }));
        ctl.update(1 / 60);
        win.dispatch('keyup', ev({ code: input }));
      }
      expect(onUserPan).toHaveBeenCalledOnce();
      point.x = 99;
      source.mockClear();
      settle(ctl);
      expect(source).not.toHaveBeenCalled();
      expect(visible.distanceTo(free.target)).toBeGreaterThan(0);
      expect(visible.distanceTo(free.target)).toBeLessThan(2);
    },
  );

  it('wheel, pinch, horizontal swipe, Q/E, orbit drag and programmatic pan do not signal user pan', () => {
    const { ctl, free, point, onUserPan, el, win } = setup();
    free.pan(2, 1);
    for (const wheel of [{ deltaY: 10 }, { deltaY: 15, ctrlKey: true }, { deltaX: 50 }])
      el.dispatch('wheel', ev(wheel));
    for (const button of [1, 2]) {
      el.dispatch('pointerdown', ev({ button, clientX: 0, clientY: 0 }));
      el.dispatch('pointermove', ev({ clientX: 50, clientY: 20 }));
      el.dispatch('pointerup', ev({ button }));
    }
    for (const code of ['KeyQ', 'KeyE']) {
      win.dispatch('keydown', ev({ code }));
      ctl.update(0.1);
      win.dispatch('keyup', ev({ code }));
    }
    point.x = 11;
    settle(ctl);
    expect(free.target.x).toBeCloseTo(point.x);
    expect(onUserPan).not.toHaveBeenCalled();
  });

  it('clamps before sampling the floor and retains the last valid elevation over a column', () => {
    const host = stubHost();
    const free = createTacticalRig(host, { ...mapHeightSamplers(MINI), bounds: boundsFromMap(MINI) });
    const ctl = createCameraController(host, { free });
    const p = new THREE.Vector3(2.25, 30, 7);
    ctl.follow(() => p);
    settle(ctl);
    expect(free.target.y).toBeCloseTo(3);
    p.set(5.5, 50, 3.5);
    settle(ctl);
    expect(free.target.y).toBeCloseTo(3);
    p.set(-30, 90, 2);
    settle(ctl);
    expect(free.target.toArray()).toEqual([0, 0, 2]);
  });
});

describe('independent tilt, elevation and flight', () => {
  function setup() {
    const host = stubHost();
    const { el, dom, win } = stubDom();
    const free = createTacticalRig(host, {
      initialDist: 15,
      polar: 0.9,
      bounds: boundsFromMap(MINI),
      heightAt: () => 0,
    });
    const home = new THREE.Vector3(2, 0, 3);
    const ctl = createCameraController(host, { free, tactical: createTacticalRig(host), resolveHome: () => home });
    ctl.attach(dom);
    ctl.focus({ point: home }, { instant: true });
    const key = (code: string, down = true) => win.dispatch(down ? 'keydown' : 'keyup', ev({ code }));
    const drag = (button: number, clientX: number, clientY: number) => {
      el.dispatch('pointerdown', ev({ button }));
      el.dispatch('pointermove', ev({ clientX, clientY }));
      el.dispatch('pointerup', ev({ button }));
      settle(ctl);
    };
    return { ctl, free, home, key, drag, win, cam: free.camera };
  }
  it.each([1, 2])('button %i covers the full orbit and maintains tilt while zooming', (button) => {
    const { ctl, free, drag } = setup();
    drag(button, 1000, 800);
    expect(free.yaw).toBeCloseTo(8);
    expect(free.polar / DEG).toBeCloseTo(8);
    ctl.zoom(100);
    settle(ctl);
    expect(free.zoomValue).toBeCloseTo(2.2);
    expect(free.polar / DEG).toBeCloseTo(8);
    drag(button, 0, -800);
    ctl.zoom(-100);
    settle(ctl);
    expect(free.zoomValue).toBeCloseTo(56);
    expect(free.polar / DEG).toBeCloseTo(82);
    ctl.dispose();
  });
  it('plain V stays available for inspection; Shift+V detaches tracking and H returns to the hero', () => {
    const { ctl, free, home, key, win, cam, drag } = setup();
    const start = cam.position.clone();
    const track = vi.fn(() => home);
    ctl.follow(track);
    key('KeyV');
    expect(ctl.freeFly).toBe(false);
    win.dispatch('keydown', ev({ code: 'KeyV', shiftKey: true }));
    win.dispatch('keydown', ev({ code: 'KeyV', shiftKey: true, repeat: true }));
    expect(ctl.freeFly).toBe(true);
    expect(free.freeFly).toBe(true);
    ctl.update(0.01);
    expect(track).not.toHaveBeenCalled();
    expect(cam.position).toEqual(start);
    key('KeyW');
    const direction = cam.getWorldDirection(new THREE.Vector3());
    ctl.update(0.1);
    expect(cam.position.clone().sub(start).distanceTo(direction.multiplyScalar(1.2))).toBeLessThan(1e-8);
    expect(cam.position.y).toBeLessThan(start.y);
    key('KeyW', false);
    const eye = cam.position.clone();
    drag(2, 40, -240);
    expect(cam.position).toEqual(eye);
    expect(free.pitch).toBeLessThan(0);
    key('ShiftLeft');
    key('ArrowUp');
    ctl.update(0.1);
    expect(cam.position.distanceTo(eye)).toBeCloseTo(1.2 * 2.2);
    expect(cam.position.y).toBeGreaterThan(eye.y);
    key('ArrowUp', false);
    key('KeyD');
    settle(ctl);
    expect(cam.position.x).toBe(-80);
    win.dispatch('blur', ev({}));
    const distant = cam.position.clone();
    home.set(6, 0, 5);
    key('KeyH');
    expect(ctl.freeFly).toBe(false);
    ctl.update(1 / 120);
    expect(cam.position.distanceTo(distant)).toBeLessThan(10);
    settle(ctl);
    expect(free.target).toEqual(home);
    expect(free.polar / DEG).toBeCloseTo(82);
    ctl.dispose();
  });
  it('R/F and Page keys preserve manual height across pans; Home clears it and flight respects the world box', () => {
    const { ctl, key, free, cam, home } = setup();
    key('KeyR');
    settle(ctl, 60);
    key('KeyR', false);
    free.pan(1, 1);
    settle(ctl);
    expect(free.target.y).toBeCloseTo(9);
    key('KeyF');
    settle(ctl, 30);
    key('KeyF', false);
    settle(ctl);
    expect(free.target.y).toBeCloseTo(4.5);
    key('PageUp');
    settle(ctl, 400);
    key('PageUp', false);
    expect(free.target.y).toBeCloseTo(32);
    key('Home');
    settle(ctl);
    expect(free.target).toEqual(home);
    ctl.toggleFreeFly();
    key('PageDown');
    settle(ctl);
    key('PageDown', false);
    expect(cam.position.y).toBe(0.5);
    key('KeyR');
    settle(ctl, 400);
    key('KeyR', false);
    expect(cam.position.y).toBe(65);
    key('KeyO');
    expect(ctl.mode).toBe('tactical');
    expect(ctl.freeFly).toBe(false);
    ctl.dispose();
  });
  it('filters stair steps, holds the last valid floor over voids and never pitches the camera for a wall', () => {
    const host = stubHost();
    const heightAt = (x: number) => (x < 1 ? 0 : x < 2 ? 3 : Number.NaN);
    const free = createTacticalRig(host, { heightAt, terrainAt: heightAt, polar: 1.2, initialDist: 12 });
    free.pan(-1.5, 0);
    free.update(0.1);
    expect(free.target.y).toBe(0);
    free.update(1 / 60);
    free.update(1 / 60);
    expect(free.goal.target.y).toBeLessThan(1);
    settle(free);
    expect(free.target.y).toBeCloseTo(3);
    free.pan(-2, 0);
    settle(free);
    expect(free.target.y).toBeCloseTo(3);
    expect(free.polar).toBeCloseTo(1.2);
    free.dispose();
  });
  it('pre-lifts the eye before a ledge during rotation without tilting or clipping', () => {
    const terrainAt = (x: number) => (x > 1 ? 2 : 0);
    const rig = createTacticalRig(stubHost(), { terrainAt, polar: 80 * DEG, initialDist: 6 });
    const eye = rig.camera.position;
    const y0 = eye.y;
    let preLift = false;
    for (let i = 0; i < 80; i++) {
      const previous = eye.y;
      rig.rotate(0.35);
      rig.update(1 / 120);
      if (eye.x < 1 && eye.y > y0 + 0.1) preLift = true;
      expect(eye.y).toBeGreaterThanOrEqual(terrainAt(eye.x) + 0.35);
      expect(eye.y - previous).toBeLessThan(0.3);
      expect(pitchDown(rig.camera)).toBeCloseTo(10 * DEG);
    }
    expect(eye.x).toBeGreaterThan(1);
    expect(preLift).toBe(true);
    rig.rotate(-28);
    settle(rig);
    expect(eye.y).toBeCloseTo(y0);
    rig.dispose();
  });
  it('leaves modal, editable, and modified shortcuts alone', () => {
    const { ctl, win, cam } = setup();
    const before = cam.position.clone();
    for (const props of [
      { target: { tagName: 'INPUT' } },
      { target: { tagName: 'BUTTON', closest: () => ({}) } },
      { ctrlKey: true },
      { defaultPrevented: true },
      { lpCameraBlocked: true },
      { repeat: true },
    ]) {
      for (const code of ['KeyV', 'KeyO', 'KeyR', 'PageUp', 'KeyW', 'KeyQ'])
        win.dispatch('keydown', ev({ code, shiftKey: true, ...props }));
      ctl.update(0.1);
      expect(ctl.freeFly).toBe(false);
      expect(ctl.mode).toBe('free');
      expect(cam.position).toEqual(before);
    }
    ctl.dispose();
  });
  it('decays procedural shake with zero target drift, including reduced motion and flight', () => {
    const { ctl, free, cam } = setup();
    for (const flying of [false, true]) {
      ctl.setFreeFly(flying);
      const target = free.target.clone();
      const eye = cam.position.clone();
      ctl.shake(0.25, 0.2);
      ctl.update(0.02);
      const early = cam.position.distanceTo(eye);
      expect(early).toBeGreaterThan(0.1);
      ctl.update(0.1);
      expect(cam.position.distanceTo(eye)).toBeLessThan(early);
      ctl.update(0.1);
      expect(cam.position).toEqual(eye);
      expect(free.target).toEqual(target);
    }
    ctl.dispose();
    const host = stubHost();
    const quiet = createCameraController(host, { free: createTacticalRig(host), reducedMotion: () => true });
    const at = host.camera.position.clone();
    quiet.shake(1, 1);
    quiet.update(0.02);
    expect(host.camera.position).toEqual(at);
    quiet.dispose();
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

describe('камера не уходит в рельеф (terrainAt)', () => {
  const { terrainAt } = mapHeightSamplers(MINI);
  const base = { minDist: 3, maxDist: 28, minPolar: 0.6, maxPolar: 1.2 };
  const center = (host: ReturnType<typeof stubHost>) => pickMap(host, MINI, 400, 300, new Map()).point;

  it('стрела задевает галерею — камера поднимается над ней: дистанция та же, цель в прямой видимости', () => {
    const host = stubHost();
    const goal = { x: 2.25, y: 0, z: 5.25 };
    // Смотрим на юг: камера к северу от цели, стрела идёт сквозь массив галереи (z 6–8, верх 3 м).
    const opts = { ...base, initialDist: 6, yaw: Math.PI };
    const free = createOrbitRig(host, opts);
    free.activate();
    free.focus(goal, { instant: true });
    const blocked = center(host);
    expect(Math.abs((blocked?.z ?? 99) - goal.z)).toBeGreaterThan(0.5); // без terrainAt в центре кадра — галерея

    const rig = createOrbitRig(host, { ...opts, terrainAt });
    rig.activate();
    rig.focus(goal, { instant: true });
    const p = rig.camera.position;
    expect(p.distanceTo(new THREE.Vector3(goal.x, goal.y, goal.z))).toBeCloseTo(6, 6);
    expect(rig.polar).toBeLessThan(free.polar - 0.5);
    expect(p.y).toBeGreaterThan(terrainAt(p.x, p.z));
    const seen = center(host);
    expect(seen?.x).toBeCloseTo(goal.x, 1);
    expect(seen?.z).toBeCloseTo(goal.z, 1);
  });

  it('колонну скрывает вырез: ни стрела, ни страховка под камерой не меняют наклон', () => {
    const host = stubHost();
    const goal = { x: 5.5, y: 0, z: 0.6 };
    const opts = { ...base, initialDist: 3.2, yaw: Math.PI };
    const free = createOrbitRig(host, opts);
    free.activate();
    free.focus(goal, { instant: true });
    const fp = free.camera.position;
    expect(fp.y).toBeLessThan(4); // камера в колонне (5–6 × 3–4, 4 м)
    expect(mapHeightSamplers(MINI).heightAt(fp.x, fp.z)).toBeNaN();
    expect(terrainAt(fp.x, fp.z)).toBe(0);
    expect(center(host)?.z).toBeCloseTo(goal.z, 1);

    const rig = createOrbitRig(host, { ...opts, terrainAt });
    rig.activate();
    rig.focus(goal, { instant: true });
    expect(rig.camera.position).toEqual(fp);
    expect(center(host)?.z).toBeCloseTo(goal.z, 1);
    rig.focus({ ...goal, y: -10 }, { instant: true });
    expect(rig.camera.position.y).toBeGreaterThan(0);
  });

  it('свободная стрела не меняется; после препятствия угол плавно возвращается', () => {
    const opts = { ...base, initialDist: 10 };
    const plain = createOrbitRig(stubHost(), opts);
    const rig = createOrbitRig(stubHost(), { ...opts, terrainAt });
    plain.focus({ x: 4, y: 0, z: 2 }, { instant: true });
    rig.focus({ x: 4, y: 0, z: 2 }, { instant: true });
    expect(rig.camera.position.distanceTo(new THREE.Vector3(4, 0, 2))).toBeCloseTo(10, 6);
    expect(rig.polar).toBeCloseTo(plain.polar, 9);

    // Повернулись к галерее за спиной (камера над ней) — подъём сразу; отвернулись — плавный возврат, и ни в одном
    // кадре камера не ниже рельефа.
    const at = { x: 2.25, y: 0, z: 5.25 };
    rig.setView({ target: at, yaw: Math.PI }, { instant: true });
    const lifted = rig.polar;
    expect(lifted).toBeLessThan(plain.polar - 0.3);
    rig.setView({ target: at, yaw: 0 });
    rig.update(1 / 60);
    expect(rig.polar).toBeLessThan(plain.polar);
    for (let i = 0; i < 120; i++) {
      rig.update(1 / 60);
      const c = rig.camera.position;
      expect(c.y).toBeGreaterThan(terrainAt(c.x, c.z));
    }
    expect(rig.polar).toBeCloseTo(plain.polar, 4);
  });
});

describe('ввод мыши и отписка', () => {
  it('перетаскивание средней кнопкой не сбрасывает недоигранный поворот Q/E', () => {
    const { el, dom } = stubDom();
    const rig = createOrbitRig(stubHost(), { minDist: 4, maxDist: 28, minPolar: 0.6, maxPolar: 1.2 });
    rig.attach(dom);
    rig.rotate(90);
    rig.update(1 / 60);
    const y0 = rig.yaw;
    expect(y0).toBeGreaterThan(-Math.PI / 2 + 0.5);
    el.dispatch('pointerdown', ev({ button: 1, clientX: 100 }));
    el.dispatch('pointermove', ev({ clientX: 110 }));
    expect(rig.yaw).toBeCloseTo(y0 + 0.08, 9);
    expect(rig.goal.yaw).toBeCloseTo(-Math.PI / 2 + 0.08, 9);
  });

  it('attach/detach рига и контроллера снимают все подписки (DOM и окно)', () => {
    const { el, win, dom } = stubDom();
    const host = stubHost();
    const free = createOrbitRig(host, { minDist: 4, maxDist: 28, minPolar: 0.6, maxPolar: 1.2 });
    const detach = free.attach(dom);
    expect(el.count()).toBeGreaterThan(0);
    expect(win.count()).toBeGreaterThan(0);
    detach();
    expect(el.count()).toBe(0);
    expect(win.count()).toBe(0);

    const ctl = createCameraController(host, { free, tactical: createTacticalRig(host) });
    const off = ctl.attach(dom);
    win.dispatch('keydown', ev({ code: 'KeyO' }));
    expect(ctl.mode).toBe('tactical');
    off();
    expect(el.count()).toBe(0);
    expect(win.count()).toBe(0);
    ctl.attach(dom);
    ctl.dispose();
    expect(el.count() + win.count()).toBe(0);
  });

  it('правая кнопка: короткий клик не вращает; drag >= 5px вращает, Shift+right и Alt+left сдвигают по земле', () => {
    const { el, dom } = stubDom();
    const rig = createOrbitRig(stubHost(), { minDist: 8, maxDist: 30, minPolar: 0.48, maxPolar: 0.98 });
    rig.attach(dom);
    const y0 = rig.goal.yaw;

    // Короткий правый клик (< 5px) не начинает перетаскивание.
    el.dispatch('pointerdown', ev({ button: 2, pointerId: 1, clientX: 200, clientY: 200 }));
    el.dispatch('pointermove', ev({ pointerId: 1, clientX: 203, clientY: 202 }));
    el.dispatch('pointerup', ev({ pointerId: 1, button: 2 }));
    expect(rig.goal.yaw).toBe(y0);

    // Правый drag >= 5px вращает камеру (и меняет наклон pitch).
    el.dispatch('pointerdown', ev({ button: 2, pointerId: 2, clientX: 200, clientY: 200 }));
    el.dispatch('pointermove', ev({ pointerId: 2, clientX: 230, clientY: 215 }));
    el.dispatch('pointerup', ev({ pointerId: 2, button: 2 }));
    expect(rig.goal.yaw).toBeGreaterThan(y0);
    expect(rig.goal.pitch).not.toBe(0);

    // Alt + левая кнопка — drag-pan по земле с stopPropagation.
    let stopped = false;
    const t0 = rig.goal.target.clone();
    el.dispatch(
      'pointerdown',
      ev({
        button: 0,
        altKey: true,
        pointerId: 3,
        clientX: 300,
        clientY: 300,
        stopPropagation: () => {
          stopped = true;
        },
      }),
    );
    el.dispatch('pointermove', ev({ pointerId: 3, clientX: 360, clientY: 340 }));
    el.dispatch('pointerup', ev({ pointerId: 3, button: 0 }));
    expect(stopped).toBe(true);
    expect(rig.goal.target.distanceTo(t0)).toBeGreaterThan(0.5);
  });

  it('тачпад macOS: вертикальный скролл с паразитным deltaX только зумирует; только явный свайп вращает', () => {
    const { el, dom } = stubDom();
    const rig = createOrbitRig(stubHost(), { minDist: 8, maxDist: 30, minPolar: 0.48, maxPolar: 0.98 });
    rig.attach(dom);
    const y0 = rig.goal.yaw;
    const z0 = rig.goal.zoom;

    // Вертикальная прокрутка двумя пальцами с утечкой deltaX → чистый зум, yaw не шелохнётся.
    el.dispatch('wheel', ev({ deltaMode: 0, deltaX: 18, deltaY: 60 }));
    expect(rig.goal.zoom).toBeGreaterThan(z0);
    expect(rig.goal.yaw).toBe(y0);

    // Pinch (ctrlKey) → только зум.
    const z1 = rig.goal.zoom;
    el.dispatch('wheel', ev({ deltaMode: 0, ctrlKey: true, deltaX: 50, deltaY: -20 }));
    expect(rig.goal.zoom).toBeLessThan(z1);
    expect(rig.goal.yaw).toBe(y0);

    // Явный горизонтальный свайп (|dx| > 1.8 * |dy| и |dx| > 4) → только вращение, зум не меняется.
    const z2 = rig.goal.zoom;
    el.dispatch('wheel', ev({ deltaMode: 0, deltaX: 60, deltaY: 5 }));
    expect(rig.goal.yaw).not.toBe(y0);
    expect(rig.goal.zoom).toBe(z2);
  });

  it('диагональный WASD нормирован (W+D проходит столько же, сколько W)', () => {
    const { win, dom } = stubDom();
    const a = createOrbitRig(stubHost(), { minDist: 8, maxDist: 30, minPolar: 0.48, maxPolar: 0.98 });
    a.attach(dom);
    const a0 = a.goal.target.clone();
    win.dispatch('keydown', ev({ code: 'KeyW' }));
    a.update(0.1);
    win.dispatch('keyup', ev({ code: 'KeyW' }));
    const distStraight = a.goal.target.distanceTo(a0);

    const b = createOrbitRig(stubHost(), { minDist: 8, maxDist: 30, minPolar: 0.48, maxPolar: 0.98 });
    b.attach(dom);
    const b0 = b.goal.target.clone();
    win.dispatch('keydown', ev({ code: 'KeyW' }));
    win.dispatch('keydown', ev({ code: 'KeyD' }));
    b.update(0.1);
    win.dispatch('keyup', ev({ code: 'KeyW' }));
    win.dispatch('keyup', ev({ code: 'KeyD' }));
    const distDiag = b.goal.target.distanceTo(b0);

    expect(distDiag).toBeCloseTo(distStraight, 5);
  });

  it('стрела над рельефом в живом кадре поднимается плавно, а не рывком за 1 кадр', () => {
    let wall = false;
    const rig = createOrbitRig(stubHost(), {
      minDist: 8,
      maxDist: 30,
      minPolar: 0.48,
      maxPolar: 0.98,
      initialDist: 17,
      yaw: 0,
      terrainAt: (_x, z) => (wall && z < -3 && z > -6 ? 5 : 0),
    });
    const pOpen = rig.polar;
    wall = true;
    for (let i = 0; i < 5; i++) rig.update(1 / 60);
    const pEarly = rig.polar;
    for (let i = 0; i < 60; i++) rig.update(1 / 60);
    const pSettled = rig.polar;
    expect(pEarly).toBeLessThan(pOpen);
    expect(pSettled).toBeLessThan(pEarly);
  });
});

describe('сенсорное управление камерой', () => {
  const touch = (pointerId: number, clientX: number, clientY: number) =>
    ev({ pointerType: 'touch', pointerId, clientX, clientY });

  it('порог 9 CSS px от начала тапа; после порога учитываются и малые сдвиги', () => {
    const { el, dom } = stubDom();
    const capture = vi.spyOn(dom, 'setPointerCapture');
    const host = stubHost();
    host.size.pixelRatio = 3;
    const rig = createTacticalRig(host);
    const pan = vi.fn();
    rig.onUserPan?.(pan);
    rig.attach(dom);
    el.dispatch('pointerdown', touch(4, 100, 100));
    expect(capture).toHaveBeenCalledWith(4);
    el.dispatch('pointermove', touch(4, 105, 107));
    el.dispatch('pointermove', touch(4, 108, 100));
    expect(pan).not.toHaveBeenCalled();
    expect(rig.target.length()).toBe(0);
    el.dispatch('pointermove', touch(4, 109, 100));
    expect(pan).toHaveBeenCalledOnce();
    const x = rig.target.x;
    expect(x).toBeGreaterThan(0);
    el.dispatch('pointermove', touch(4, 110, 100));
    expect(rig.target.x).toBeCloseTo((x * 10) / 9);
    el.dispatch('pointerup', touch(4, 110, 100));
    el.dispatch('pointermove', touch(4, 310, 100));
    expect(pan).toHaveBeenCalledTimes(2);
  });

  for (const create of [
    () => createOrbitRig(stubHost(), { minDist: 4, maxDist: 28, minPolar: 0.6, maxPolar: 1.2 }),
    () => createTacticalRig(stubHost()),
    () => createTabletopRig(stubHost()),
    () => createIsoFixedRig(stubHost(), { angleDeg: 30, zoomRange: [4, 20] }),
  ]) {
    const rig = create();
    it(`${rig.kind}: разведение пальцев и поворот одновременно, без сдвига цели`, () => {
      const { el, dom } = stubDom();
      const pan = vi.fn();
      rig.onUserPan?.(pan);
      rig.attach(dom);
      const { zoom, yaw } = rig.goal;
      el.dispatch('pointerdown', touch(1, 200, 200));
      el.dispatch('pointerdown', touch(2, 300, 200));
      el.dispatch('pointermove', touch(2, 200, 400));
      expect(rig.goal.zoom).toBeCloseTo(zoom / 2);
      expect(rig.goal.yaw).toBeCloseTo(yaw + Math.PI / 2);
      el.dispatch('pointerup', touch(1, 200, 200));
      el.dispatch('pointermove', touch(2, 200, 407));
      expect(pan).not.toHaveBeenCalled();
      el.dispatch('pointermove', touch(2, 200, 411));
      expect(pan).toHaveBeenCalledOnce();
    });
  }

  it('изометрия: шаговый поворот не дрожит у границы между двумя видами', () => {
    const { el, dom } = stubDom();
    const rig = createIsoFixedRig(stubHost(), { angleDeg: 30, zoomRange: [4, 20] });
    rig.attach(dom);
    const start = rig.goal.yaw;
    el.dispatch('pointerdown', touch(1, 200, 200));
    el.dispatch('pointerdown', touch(2, 300, 200));
    const twist = (deg: number) =>
      el.dispatch('pointermove', touch(2, 200 + 100 * Math.cos(deg * DEG), 200 + 100 * Math.sin(deg * DEG)));
    twist(40);
    expect(rig.goal.yaw).toBe(start);
    twist(55);
    twist(44);
    expect(rig.goal.yaw).toBeCloseTo(start + Math.PI / 2);
    twist(30);
    expect(rig.goal.yaw).toBeCloseTo(start);
  });

  it('пересечение ±π, пределы зума и почти совпавшие пальцы не вызывают скачка', () => {
    const { el, dom } = stubDom();
    const rig = createTacticalRig(stubHost());
    rig.attach(dom);
    el.dispatch('pointerdown', touch(1, 200, 200));
    el.dispatch('pointerdown', touch(2, 100, 201));
    el.dispatch('pointermove', touch(2, 100, 199));
    expect(rig.goal.yaw).toBeCloseTo(0.02, 4);
    el.dispatch('pointermove', touch(2, 200, 200));
    el.dispatch('pointermove', touch(2, 220, 200));
    expect(rig.goal.yaw).toBeCloseTo(0.02, 4);
    expect(rig.goal.zoom).toBeCloseTo(34);
    el.dispatch('pointermove', touch(2, 700, 200));
    expect(rig.goal.zoom).toBe(2.2);
    el.dispatch('pointermove', touch(2, 220, 200));
    expect(rig.goal.zoom).toBeCloseTo(55);
    el.dispatch('pointermove', touch(2, 216, 200));
    expect(rig.goal.zoom).toBe(56);
  });

  it('отмена, потеря захвата, blur и смена рига не оставляют активных пальцев', () => {
    const { el, dom, win } = stubDom();
    const host = stubHost();
    const free = createTabletopRig(host);
    const tactical = createTacticalRig(host);
    const ctl = createCameraController(host, { free, tactical });
    ctl.attach(dom);
    for (const type of ['pointercancel', 'lostpointercapture', 'blur']) {
      el.dispatch('pointerdown', touch(1, 200, 200));
      if (type === 'blur') win.dispatch(type, ev({}));
      else el.dispatch(type, touch(1, 200, 200));
      el.dispatch('pointermove', touch(1, 300, 200));
      expect(free.target.length()).toBe(0);
    }
    el.dispatch('pointerdown', touch(1, 200, 200));
    ctl.setMode('tactical');
    el.dispatch('pointermove', touch(1, 300, 200));
    expect(tactical.target.length()).toBe(0);
    el.dispatch('pointerdown', touch(2, 200, 200));
    el.dispatch('pointermove', touch(2, 300, 200));
    expect(tactical.target.length()).toBeGreaterThan(0);
    ctl.dispose();
    expect(el.count() + win.count()).toBe(0);
  });
});
