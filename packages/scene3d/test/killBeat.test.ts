import { planBeats } from '@luprodo/game/src/client/combatBeats';
import type { CameraController, ViewHost } from '@luprodo/render-core';
import type { GameEvent } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createDirector, createImpactLens } from '../src/combatCamera';
import { createKillBeat, killFrame } from '../src/killBeat';
import { createPresenter, type PresentApi } from '../src/present';

const packet: GameEvent[] = [
  { seq: 1, t: 'damage', source: 'actor', target: 'boss', type: 'fire', amount: 3, crit: false, parts: [], hpLost: 3 },
  {
    seq: 2,
    t: 'damage',
    source: 'actor',
    target: 'boss',
    type: 'radiant',
    amount: 5,
    crit: true,
    parts: [],
    hpLost: 4,
  },
  { seq: 3, t: 'life', who: 'boss', state: 'dead', finisher: { source: 'actor', damageSeq: 2, owner: true } },
  { seq: 4, t: 'combatEnded', result: 'victory' },
];

describe('local kill beat', () => {
  it('holds, slows, recovers and returns the camera by 760ms', () => {
    expect(killFrame(0)).toMatchObject({ speed: 0, zoom: 1, localMs: 0 });
    expect(killFrame(64).speed).toBe(0);
    expect(killFrame(65).speed).toBe(0.32);
    expect(killFrame(305).localMs).toBeCloseTo(76.8);
    expect(killFrame(305).zoom).toBeCloseTo(1.16);
    expect(killFrame(400).speed).toBeGreaterThan(0.32);
    expect(killFrame(520).speed).toBe(1);
    expect(killFrame(760)).toMatchObject({ done: true, zoom: 1, speed: 1 });
    for (let i = 0; i < 800; i++) expect(killFrame(i).zoom).toBeLessThanOrEqual(1.16);
  });
  it('layers over manual zoom without multiplying it twice or turning the horizon', () => {
    const lens = createImpactLens();
    const ortho = new THREE.OrthographicCamera();
    ortho.zoom = 2;
    const target = new THREE.Vector3();
    lens.apply(ortho, target, 1.15);
    lens.apply(ortho, target, 3);
    expect(ortho.zoom).toBeCloseTo(2.32);
    lens.clear();
    expect(ortho.zoom).toBe(2);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(1, 6, 8);
    camera.lookAt(target);
    const before = camera.position.clone();
    const q = camera.quaternion.clone();
    lens.apply(camera, target, 1.16);
    expect(camera.position.length()).toBeCloseTo(before.length() / 1.16);
    expect(camera.quaternion.equals(q)).toBe(true);
    lens.clear();
    lens.clear();
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-10);
  });
  it('removes only this shot on pan, suppression, lost models and disposal', () => {
    const plan = planBeats(packet);
    expect.assert(plan);
    const root = new THREE.Group();
    const untouched = new THREE.Group();
    root.add(untouched);
    const camera = new THREE.OrthographicCamera();
    const host = { camera } as ViewHost;
    const controller = { rig: { target: new THREE.Vector3() }, zoom: vi.fn() } as unknown as CameraController;
    const actor = { root: new THREE.Group(), animator: {} };
    let reduced = false;
    const api = {
      character: () => actor,
      point: () => new THREE.Vector3(),
      isInSafeFrame: () => true,
      reducedMotion: () => reduced,
    } as unknown as PresentApi;
    const beat = createKillBeat(host, controller, root, api);
    api.killBeat = beat.start;
    const director = createDirector(api);
    director.killBeat(plan);
    expect(root.children.length).toBe(2);
    beat.beforeUpdate(0.305);
    beat.afterCamera();
    expect(camera.zoom).toBeCloseTo(1.16);
    director.dispose();
    expect(root.children).toEqual([untouched]);
    expect(camera.zoom).toBe(1);
    director.killBeat(plan);
    expect(beat.active).toBe(false);
    reduced = true;
    expect(beat.start(plan)).toBeUndefined();
    reduced = false;
    const old = beat.start(plan);
    actor.root.visible = false;
    beat.beforeUpdate(0.01);
    expect(beat.active).toBe(false);
    actor.root.visible = true;
    beat.start(plan);
    old?.();
    expect(beat.active).toBe(true);
    beat.beforeUpdate(0.76);
    expect(beat.active).toBe(false);
    expect(controller.zoom).not.toHaveBeenCalled();
    expect(root.children).toEqual([untouched]);
  });
  it('one matching contact, no second attack or timer; always releases on finally', async () => {
    const marks: string[] = [];
    let pan: (() => void) | undefined;
    let panAt = 0;
    const api = {
      onCameraPan(fn: () => void) {
        pan = fn;
        return () => {
          pan = undefined;
        };
      },
      session: {
        getState: () => ({ entities: { actor: { statuses: [] }, boss: { statuses: [] } } }),
        content: { actions: {} },
      },
      point: () => null,
      character: () => undefined,
      wait: async () => {},
      shake: () => {},
      killBeat: () => {
        marks.push('start');
        return () => {
          marks.push('stop');
        };
      },
    } as unknown as PresentApi;
    const presenter = createPresenter(
      api,
      {},
      {
        speed: 1,
        followTurns: true,
        onImpact: (events) => {
          marks.push(String(events[0]?.seq));
          if (events[0]?.seq === panAt) pan?.();
        },
      },
    );
    await presenter.present(packet);
    expect(marks).toEqual(['1', '2', 'start', '3', '4', 'stop']);
    marks.length = 0;
    panAt = 1;
    await presenter.present(packet);
    expect(marks).toEqual(['1', '2', '3', '4']);
    marks.length = 0;
    panAt = 3;
    await presenter.present(packet);
    expect(marks).toEqual(['1', '2', 'start', '3', 'stop', '4']);
    marks.length = 0;
    panAt = 0;
    api.reducedMotion = () => true;
    await presenter.present(packet);
    expect(marks).not.toContain('start');
    presenter.cancel();
    expect(pan).toBeUndefined();
  });
});
