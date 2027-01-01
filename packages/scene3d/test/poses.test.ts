import { createMockSession } from '@luprodo/game';
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterSet, type JumpPoseSample, jumpArcHeight, jumpTimings, sampleJumpPose } from '../src/characters';
import { Animator } from '../src/characters/animator';
import { makeBow } from '../src/characters/equipmentVisuals';
import { type CharacterView, clipMapFor } from '../src/characters/loadCharacter';
import { createPresenter, type PresentApi } from '../src/present';

function fixture() {
  const session = createMockSession('combat');
  const source = session.getState();
  const actor = structuredClone(Object.values(source.entities)[0] as Creature);
  const state = { ...source, entities: { [actor.id]: actor } };
  const root = new THREE.Group();
  const clips = ['Idle', 'Walking_A', 'Running_A', 'Lie_Down', 'Lie_Idle', 'Death_A'].map(
    (name) => new THREE.AnimationClip(name, 1, []),
  );
  const animator = new Animator(root, clips, clipMapFor('kaykit'));
  const view = { root, animator, dispose: () => animator.dispose() } as unknown as CharacterView;
  const auras = { add: vi.fn(), remove: vi.fn(), removeAll: vi.fn(), clear: vi.fn(), update: vi.fn() };
  const characters = createCharacterSet({
    session,
    parent: new THREE.Group(),
    auras,
    create: () => view,
    presenting: () => false,
  });
  const prone = { id: 'trip', statusId: 'prone', sourceId: actor.id, appliedSeq: 1, duration: 'permanent' } as const;
  return { actor, animator, view, session, state, characters, prone, auras };
}

it('recovers from prone on add, snap and movement, including a fall interrupted before its last frame', async () => {
  const { actor, animator, session, state, characters, prone } = fixture();
  actor.statuses = [prone];
  characters.reconcile(state, true);
  expect(animator.baseState).toBe('downed');
  actor.statuses = [];
  const live = vi.spyOn(session.live, 'get').mockReturnValue(undefined);
  characters.update(1 / 60, state);
  expect(animator.baseState).toBe('idle');
  actor.statuses = [prone];
  characters.snap(state);
  expect(animator.baseState).toBe('downed');
  for (const kind of ['walk', 'dash'] as const) {
    live.mockReturnValue({ pos: actor.pos, facing: 0, moving: true, kind, progress: 0.3 });
    actor.statuses = [prone];
    characters.update(0.1, state);
    expect(animator.baseState).toBe('downed');
    actor.statuses = [];
    characters.update(0.1, state);
    expect(animator.baseState).toBe(kind === 'walk' ? 'walk' : 'run');
  }
  const fall = animator.play('downed');
  animator.update(0.15);
  characters.update(0.05, state);
  characters.update(1.2, state);
  expect(animator.state).toBe('run');
  await fall.done;
  for (const life of ['downed', 'stable', 'dead', 'alive'] as const) {
    actor.life.state = life;
    characters.snap(state);
    expect(animator.baseState).toBe(life === 'dead' ? 'dead' : life === 'alive' ? 'idle' : 'downed');
  }
  live.mockRestore();
  characters.dispose();
});

it('applies and clears the prone base immediately in the presenter, except on unconscious actors', async () => {
  const { actor, animator, view, state, characters, auras } = fixture();
  characters.snap(state);
  const api = { character: () => view, session: { getState: () => state }, auras } as unknown as PresentApi;
  const presenter = createPresenter(api, {}, { followTurns: false, speed: 1 });
  const status = { statusId: 'prone', instanceId: 'trip', target: actor.id };
  for (const life of ['alive', 'stable'] as const) {
    actor.life.state = life;
    await presenter.present([{ t: 'statusApplied', seq: 1, ...status }]);
    expect(animator.baseState).toBe('downed');
    await presenter.present([{ t: 'statusRemoved', seq: 2, ...status }]);
    expect(animator.baseState).toBe(life === 'alive' ? 'idle' : 'downed');
  }
  characters.dispose();
});

describe('makeBow geometry', () => {
  it.each([
    ['shortbow', false, 0.58, 0.24],
    ['longbow', true, 0.76, 0.29],
  ] as const)(
    '%s — вертикальная дуга (Y > X), вертикальная тетива соединяет концы дуги',
    (_name, long, halfH, depth) => {
      const bow = makeBow(long);
      const frame = bow.getObjectByName('bow:frame') as THREE.Mesh;
      const arrow = bow.getObjectByName('bow:arrow') as THREE.Object3D;
      expect(frame).toBeInstanceOf(THREE.Mesh);
      expect(arrow.visible).toBe(false);
      let draws = 0;
      bow.traverse((o) => {
        if (o instanceof THREE.Mesh) draws++;
      });
      expect(draws).toBe(2);

      const pos = frame.geometry.getAttribute('position');
      const color = frame.geometry.getAttribute('color');
      const limbBox = new THREE.Box3();
      const strBox = new THREE.Box3();
      const point = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        point.fromBufferAttribute(pos, i);
        // The pale string and wooden limbs share a draw, but not a pigment.
        if (color.getX(i) > 0.8) strBox.expandByPoint(point);
        else if (color.getX(i) < 0.4) limbBox.expandByPoint(point);
      }
      const limbSize = limbBox.getSize(new THREE.Vector3());
      expect(limbSize.y).toBeGreaterThan(limbSize.x);
      expect(limbSize.y).toBeGreaterThan(limbSize.z);
      expect(limbSize.y).toBeCloseTo(halfH * 2, 1);

      const strSize = strBox.getSize(new THREE.Vector3());
      const strCenter = strBox.getCenter(new THREE.Vector3());
      const tipZ = -0.9 * depth;

      // Тетива строго вертикальна (ось Y, минимальный разброс по X и Z).
      // CylinderGeometry с 5 гранями смещает центр AABB по Z на доли радиуса (0.007).
      expect(strSize.x).toBeLessThan(0.02);
      expect(strSize.z).toBeLessThan(0.02);
      expect(strSize.y).toBeCloseTo(halfH * 2, 3);
      expect(strCenter.x).toBeCloseTo(0, 4);
      expect(Math.abs(strCenter.z - tipZ)).toBeLessThan(0.002);

      // Концы тетивы совпадают с верхним и нижним кончиками дуги.
      expect(strBox.max.y).toBeCloseTo(halfH, 3);
      expect(strBox.min.y).toBeCloseTo(-halfH, 3);
      let hasTopTip = false;
      let hasBotTip = false;
      for (let i = 0; i < pos.count; i++) {
        if (color.getX(i) >= 0.4) continue;
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (Math.abs(y - halfH) < 0.04 && Math.abs(z - tipZ) < 0.05) hasTopTip = true;
        if (Math.abs(y + halfH) < 0.04 && Math.abs(z - tipZ) < 0.05) hasBotTip = true;
      }
      expect(hasTopTip).toBe(true);
      expect(hasBotTip).toBe(true);

      // Освобождение созданной тестовой геометрии/материалов.
      bow.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      });
    },
  );
});

describe('3D jump arc animation', () => {
  it('sampleJumpPose строит параболическую дугу по Y со сквишем при толчке и мягким приземлением', () => {
    const from = { x: 1, y: 0, z: 2 };
    const to = { x: 5, y: 0.5, z: 2 };
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const arcH = jumpArcHeight(dist);
    const t = jumpTimings(dist, 1);
    const out: JumpPoseSample = { x: 0, y: 0, z: 0, scaleY: 1, scaleXZ: 1, pitchX: 0, phase: 'done' };

    sampleJumpPose(from, to, t.anticipation * 0.6, t, arcH, out);
    expect(out.phase).toBe('anticipation');
    expect(out.scaleY).toBeLessThan(1);
    expect(out.y).toBeCloseTo(from.y, 5);

    sampleJumpPose(from, to, t.anticipation + t.flight * 0.5, t, arcH, out);
    expect(out.phase).toBe('flight');
    expect(out.x).toBeCloseTo((from.x + to.x) * 0.5, 5);
    expect(out.y).toBeCloseTo((from.y + to.y) * 0.5 + arcH, 5);
    expect(out.scaleY).toBeGreaterThan(1);

    sampleJumpPose(from, to, t.anticipation + t.flight + t.landing * 0.5, t, arcH, out);
    expect(out.phase).toBe('landing');
    expect(out.x).toBeCloseTo(to.x, 5);
    expect(out.y).toBeCloseTo(to.y, 5);
    expect(out.scaleY).toBeLessThan(1);

    sampleJumpPose(from, to, t.total + 0.01, t, arcH, out);
    expect(out.phase).toBe('done');
    expect(out.x).toBeCloseTo(to.x, 5);
    expect(out.y).toBeCloseTo(to.y, 5);
    expect(out.scaleY).toBe(1);
    expect(out.scaleXZ).toBe(1);
    expect(out.pitchX).toBe(0);
  });

  it('playJump поднимает персонажа по параболе, вызывает onLand и мягко возвращает масштаб и наклон', async () => {
    const { actor, view, session, state, characters } = fixture();
    const live = vi.spyOn(session.live, 'get').mockReturnValue(undefined);
    const model = new THREE.Group();
    model.scale.set(1.2, 1.1, 1.2);
    view.model = model;
    view.root.add(model);
    characters.snap(state);

    const from = { x: actor.pos.x, y: actor.pos.y, z: actor.pos.z };
    const to = { x: from.x + 4, y: from.y, z: from.z };
    const onLand = vi.fn(() => {
      actor.pos = { ...to };
    });
    let resolved = false;
    const promise = characters.playJump(actor.id, from, to, { onLand }).then(() => {
      resolved = true;
    });

    const t = jumpTimings(4, 1);
    let maxY = 0;
    let landedOnce = false;
    const step = 0.02;
    for (let elapsed = 0; elapsed <= t.total + step * 2; elapsed += step) {
      characters.update(step, state);
      maxY = Math.max(maxY, view.root.position.y);
      if (onLand.mock.calls.length === 1) landedOnce = true;
    }

    await promise;
    expect(resolved).toBe(true);
    expect(maxY).toBeGreaterThan(from.y + jumpArcHeight(4) * 0.9);
    expect(landedOnce).toBe(true);
    expect(onLand).toHaveBeenCalledOnce();
    expect(view.root.position.x).toBeCloseTo(to.x, 4);
    expect(view.root.position.y).toBeCloseTo(to.y, 4);
    expect(model.scale.x).toBeCloseTo(1.2, 5);
    expect(model.scale.y).toBeCloseTo(1.1, 5);
    expect(model.scale.z).toBeCloseTo(1.2, 5);
    expect(model.rotation.x).toBe(0);

    // cancelJump прерывает полёт и восстанавливает масштаб и наклон.
    const cancelled = characters.playJump(actor.id, to, from);
    characters.update(t.anticipation + t.flight * 0.4, state);
    expect(view.root.position.y).toBeGreaterThan(from.y + 0.1);
    characters.cancelJump(actor.id);
    await cancelled;
    expect(model.scale.y).toBeCloseTo(1.1, 5);
    expect(model.rotation.x).toBe(0);

    live.mockRestore();
    characters.dispose();
  });

  it('presenter передаёт событие moved (kind: jump) в api.jump', async () => {
    const { actor, view, state, characters, auras } = fixture();
    characters.snap(state);
    const jump = vi.fn().mockResolvedValue(undefined);
    const faceToward = vi.fn();
    const api = {
      character: () => view,
      session: { getState: () => state, live: { speed: 6, arrival: () => Promise.resolve() } },
      auras,
      particles: { emit: vi.fn() },
      faceToward,
      jump,
    } as unknown as PresentApi;
    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1 });
    const from = { x: 0, y: 0, z: 0 };
    const to = { x: 3, y: 0, z: 1 };
    await presenter.present([{ t: 'moved', seq: 1, actor: actor.id, path: [from, to], kind: 'jump', cost: 10 }]);
    expect(faceToward).toHaveBeenCalledWith(actor.id, to);
    expect(jump).toHaveBeenCalledOnce();
    expect(jump.mock.calls[0]?.[0]).toBe(actor.id);
    expect(jump.mock.calls[0]?.[1]).toEqual(from);
    expect(jump.mock.calls[0]?.[2]).toEqual(to);
    characters.dispose();
  });

  it('moved (kind: jump) поднимает root.position.y > max(from.y, to.y) + 0.7 в середине полёта даже когда live.pos уже === to', async () => {
    const { actor, view, session, state, characters, auras } = fixture();
    const model = new THREE.Group();
    model.scale.set(1, 1, 1);
    view.model = model;
    view.root.add(model);
    characters.snap(state);

    const from = { x: 2, y: 0, z: 3 };
    const to = { x: 6, y: 0.4, z: 3 };
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    // Сессия уже телепортировала live.pos в целевую точку `to` до начала/во время 3D-подачи прыжка.
    const liveSpy = vi.spyOn(session.live, 'get').mockReturnValue({
      pos: { ...to },
      facing: 0,
      moving: false,
      kind: 'jump',
      progress: 1,
    });
    const wave = vi.fn();
    const emit = vi.fn();
    const api = {
      character: () => view,
      session: { getState: () => state, live: { speed: 6, arrival: () => Promise.resolve() } },
      auras,
      particles: { emit, combat: { wave } },
      faceToward: (id: string, p: { x: number; y: number; z: number }) => characters.faceToward(id, p),
      jump: (
        id: string,
        f: { x: number; y: number; z: number },
        t: { x: number; y: number; z: number },
        o?: { speed?: number; onLand?: () => void },
      ) => characters.playJump(id, f, t, o),
    } as unknown as PresentApi;
    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1 });

    const timings = jumpTimings(dist, 1);
    expect(timings.flight).toBeGreaterThanOrEqual(0.42);
    expect(timings.flight).toBeLessThanOrEqual(0.6);

    const presentPromise = presenter.present([
      { t: 'moved', seq: 1, actor: actor.id, path: [from, to], kind: 'jump', cost: 10 },
    ]);

    // Проматываем до середины фазы полёта: live.pos === to НЕ должен перетирать root.position.
    characters.update(timings.anticipation + timings.flight * 0.5, state);
    expect(view.root.position.y).toBeGreaterThan(Math.max(from.y, to.y) + 0.7);
    expect(view.root.position.x).toBeCloseTo((from.x + to.x) * 0.5, 2);

    // Доводим прыжок до приземления и завершения.
    characters.update(timings.flight * 0.5 + timings.landing + 0.05, state);
    await presentPromise;

    expect(view.root.position.x).toBeCloseTo(to.x, 4);
    expect(view.root.position.y).toBeCloseTo(to.y, 4);
    expect(wave).toHaveBeenCalledOnce();
    expect(emit).toHaveBeenCalled();

    // A longer live interpolation must not drag the model and tracking camera back after landing.
    liveSpy.mockReturnValue({ pos: from, facing: 0, moving: true, kind: 'jump', progress: 0.8 });
    characters.update(1 / 60, state);
    expect(view.root.position.x).toBeCloseTo(to.x, 4);
    liveSpy.mockReturnValue({ pos: from, facing: 0, moving: true, kind: 'walk', progress: 0.1 });
    characters.update(1 / 60, state);
    expect(view.root.position.x).toBeCloseTo(from.x, 4);
    liveSpy.mockRestore();
    characters.dispose();
  });
});
