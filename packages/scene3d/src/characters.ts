/**
 * Существа на сцене: создание и удаление по состоянию, живые позы из `session.live` каждый кадр, точки на теле,
 * повороты к цели, видимость. Существо, появившееся в состоянии раньше, чем показано его появление
 * (`spawned.<id>` в очереди подачи), создаётся скрытым и невыбираемым; показывает его подача — или, если подача
 * его так и не показала (`skipAll`/`reset` без `sync`, перехват скина), восстановление: появления больше нет в
 * `session.presentation.queued()` и подача не идёт.
 */
import type { GameSession } from '@luprodo/game';
import type { Creature, EntityId, GameState, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { CharacterView } from './characters/loadCharacter';
import { spawnChangeOf } from './present';
import type { AuraSet } from './vfx/buff';

export type BodyPoint = 'chest' | 'hand' | 'feet' | 'head';

/** Сэмпл процедуры 3D-прыжка в момент времени `elapsed` (без аллокаций). */
export interface JumpPoseSample {
  x: number;
  y: number;
  z: number;
  scaleY: number;
  scaleXZ: number;
  pitchX: number;
  phase: 'anticipation' | 'flight' | 'landing' | 'done';
}

export interface JumpTimings {
  anticipation: number;
  flight: number;
  landing: number;
  total: number;
}

/** Высота параболической дуги прыжка по горизонтальной дистанции, м. */
export function jumpArcHeight(dist: number): number {
  return THREE.MathUtils.clamp(dist * 0.34, 0.95, 2.1);
}

/** Длительности фаз прыжка (присед → полёт → мягкое приземление), с. */
export function jumpTimings(dist: number, speed = 1): JumpTimings {
  const k = Math.max(0.1, speed);
  const anticipation = 0.09 / k;
  const flight = THREE.MathUtils.clamp(0.38 + dist * 0.045, 0.42, 0.6) / k;
  const landing = 0.13 / k;
  return { anticipation, flight, landing, total: anticipation + flight + landing };
}

/**
 * Рассчитать позу 3D-прыжка в `out`:
 * 1) присед-толчок (`anticipation`), 2) параболическая дуга `y = lerp(y0, y1, t) + 4·arcH·t·(1 - t)` с наклоном
 * корпуса вперёд (`flight`), 3) мягкое приземление со сквишем (`landing`).
 */
export function sampleJumpPose(
  from: Vec3,
  to: Vec3,
  elapsed: number,
  timings: Pick<JumpTimings, 'anticipation' | 'flight' | 'landing'>,
  arcH: number,
  out: JumpPoseSample,
): JumpPoseSample {
  const t0 = timings.anticipation;
  const t1 = t0 + timings.flight;
  const t2 = t1 + timings.landing;
  if (elapsed < t0 && t0 > 0) {
    const u = Math.max(0, elapsed / t0);
    const s = Math.sin(u * Math.PI * 0.5);
    out.x = from.x;
    out.y = from.y;
    out.z = from.z;
    out.scaleY = 1 - 0.18 * s;
    out.scaleXZ = 1 + 0.1 * s;
    out.pitchX = 0.2 * u;
    out.phase = 'anticipation';
    return out;
  }
  if (elapsed < t1 && timings.flight > 0) {
    const t = THREE.MathUtils.clamp((elapsed - t0) / timings.flight, 0, 1);
    const arc = Math.sin(t * Math.PI);
    out.x = from.x + (to.x - from.x) * t;
    out.z = from.z + (to.z - from.z) * t;
    out.y = from.y + (to.y - from.y) * t + 4 * arcH * t * (1 - t);
    out.scaleY = 1 + 0.1 * arc;
    out.scaleXZ = 1 - 0.045 * arc;
    out.pitchX = 0.28 * arc + 0.12 * (1 - t);
    out.phase = 'flight';
    return out;
  }
  if (elapsed < t2 && timings.landing > 0) {
    const u = THREE.MathUtils.clamp((elapsed - t1) / timings.landing, 0, 1);
    const squash = Math.sin(u * Math.PI) * 0.2;
    out.x = to.x;
    out.y = to.y;
    out.z = to.z;
    out.scaleY = 1 - squash;
    out.scaleXZ = 1 + squash * 0.58;
    out.pitchX = 0.16 * (1 - u);
    out.phase = 'landing';
    return out;
  }
  out.x = to.x;
  out.y = to.y;
  out.z = to.z;
  out.scaleY = 1;
  out.scaleXZ = 1;
  out.pitchX = 0;
  out.phase = 'done';
  return out;
}

export interface CharacterSetDeps {
  session: GameSession;
  parent: THREE.Object3D;
  auras: AuraSet;
  /** Создать вид существа (`undefined` — не вышло: существо без вида). */
  create(c: Creature, state: GameState): CharacterView | undefined;
  /** Идёт ли подача (пока идёт — скрытых до появления не показываем: их покажет она). */
  presenting(): boolean;
  /** Период проверки восстановления в кадре, с (по умолчанию 0,25). */
  revealInterval?: number;
}

export interface CharacterSet {
  get(id: EntityId): CharacterView | undefined;
  readonly size: number;
  /** Плоский список активных существ для обхода без аллокаций. */
  readonly entries: readonly { readonly id: EntityId; readonly view: CharacterView }[];
  /** Привести набор к состоянию; `initial` — без скрытия до появления (старт, `sync`). */
  reconcile(state: GameState, initial: boolean): void;
  /** Показать/скрыть (подача появления/ухода). */
  setVisible(id: EntityId, visible: boolean): void;
  /** Скрыт ли (невидим и не выбирается). */
  hidden(id: EntityId): boolean;
  /** Скрытые до показа своего появления. */
  readonly spawnHidden: ReadonlySet<EntityId>;
  /** Показать скрытых до появления, чьё появление уже не в очереди, если подача не идёт. */
  revealSettledSpawns(): void;
  point(id: EntityId, where: BodyPoint): THREE.Vector3 | null;
  faceToward(id: EntityId, p: Vec3 | THREE.Vector3): void;
  /** Запустить настоящую 3D-анимацию прыжка по параболической дуге (присед → полёт → приземление). */
  playJump(id: EntityId, from: Vec3, to: Vec3, opts?: { speed?: number; onLand?: () => void }): Promise<void>;
  /** Прервать активный прыжок (или все прыжки) с восстановлением масштаба и наклона модели. */
  cancelJump(id?: EntityId): void;
  /** Коллайдеры видимых существ (пикинг). */
  colliders(): Map<EntityId, THREE.Object3D>;
  /** Кадр: живые позы, повороты, локомоция, аниматоры, восстановление скрытых. */
  update(dt: number, state: GameState): void;
  /** Мгновенно поставить по состоянию (`Renderer.sync`). */
  snap(state: GameState): void;
  dispose(): void;
}

type StealthVisual = 'none' | 'hidden' | 'invisible';

interface SavedMeshMat {
  orig: THREE.Material | THREE.Material[];
  clone: THREE.Material | THREE.Material[];
  castShadow: boolean;
}

interface Entry {
  id: EntityId;
  view: CharacterView;
  stealth: StealthVisual;
  baseScale: THREE.Vector3;
  basePosY: number;
  stealthSaved: Map<THREE.Mesh, SavedMeshMat> | null;
}

interface JumpMotion {
  from: Vec3;
  to: Vec3;
  facing: number;
  arcH: number;
  timings: JumpTimings;
  elapsed: number;
  baseScale: THREE.Vector3;
  airborneFired: boolean;
  landedFired: boolean;
  onLand?: (() => void) | undefined;
  resolve: () => void;
}

function stealthVisualOf(c: Creature): StealthVisual {
  if (c.life.state === 'dead') return 'none';
  let hidden = false;
  for (const s of c.statuses) {
    if (s.statusId === 'invisible') return 'invisible';
    if (s.statusId === 'hidden') hidden = true;
  }
  return hidden ? 'hidden' : 'none';
}

const STEALTH_HIDDEN_TINT = new THREE.Color('#3a4668');
const STEALTH_INVISIBLE_TINT = new THREE.Color('#9cb8e8');

function cloneStealthMaterial(mat: THREE.Material, mode: 'hidden' | 'invisible'): THREE.Material {
  const c = mat.clone();
  c.transparent = true;
  c.opacity = mode === 'invisible' ? 0.32 : 0.54;
  c.depthWrite = mode !== 'invisible';
  const tinted = c as THREE.Material & { color?: THREE.Color };
  if (tinted.color?.isColor) {
    tinted.color.lerp(
      mode === 'invisible' ? STEALTH_INVISIBLE_TINT : STEALTH_HIDDEN_TINT,
      mode === 'invisible' ? 0.32 : 0.38,
    );
  }
  c.needsUpdate = true;
  return c;
}

function disposeMaterialOrList(mat: THREE.Material | THREE.Material[]) {
  if (Array.isArray(mat)) for (const m of mat) m.dispose();
  else mat.dispose();
}

function clearStealthVisual(entry: Entry, restorePose = true) {
  if (entry.stealthSaved) {
    for (const [mesh, saved] of entry.stealthSaved) {
      mesh.material = saved.orig;
      mesh.castShadow = saved.castShadow;
      disposeMaterialOrList(saved.clone);
    }
    entry.stealthSaved.clear();
    entry.stealthSaved = null;
  }
  entry.stealth = 'none';
  if (restorePose && entry.view.model) {
    entry.view.model.scale.copy(entry.baseScale);
    entry.view.model.position.y = entry.basePosY;
  }
}

function applyStealthVisual(entry: Entry, mode: StealthVisual, jumping: boolean) {
  if (mode !== entry.stealth) {
    clearStealthVisual(entry, !jumping);
    if (mode !== 'none') {
      const saved = new Map<THREE.Mesh, SavedMeshMat>();
      for (const mesh of entry.view.meshes) {
        const orig = mesh.material;
        const clone = Array.isArray(orig)
          ? orig.map((m) => cloneStealthMaterial(m, mode))
          : cloneStealthMaterial(orig, mode);
        saved.set(mesh, { orig, clone, castShadow: mesh.castShadow });
        mesh.material = clone;
        if (mode === 'invisible') mesh.castShadow = false;
      }
      entry.stealthSaved = saved;
      entry.stealth = mode;
    }
  }
  if (!jumping && entry.view.model) {
    if (mode === 'hidden') {
      entry.view.model.scale.set(entry.baseScale.x * 1.03, entry.baseScale.y * 0.88, entry.baseScale.z * 1.03);
      entry.view.model.position.y = entry.basePosY - 0.04;
    } else {
      entry.view.model.scale.copy(entry.baseScale);
      entry.view.model.position.y = entry.basePosY;
    }
  }
}

function restingPose(c: Creature) {
  if (c.life.state === 'dead') return 'dead';
  if (c.life.state === 'downed' || c.life.state === 'stable' || c.statuses.some((s) => s.statusId === 'prone'))
    return 'downed';
  return 'idle';
}

export function createCharacterSet(deps: CharacterSetDeps): CharacterSet {
  const { session } = deps;
  const byId = new Map<EntityId, Entry>();
  /** Плоский список для кадра (без итераторов Map). */
  const list: Entry[] = [];
  const faceOverride = new Map<EntityId, number>();
  const activeJumps = new Map<EntityId, JumpMotion>();
  const jumpSample: JumpPoseSample = { x: 0, y: 0, z: 0, scaleY: 1, scaleXZ: 1, pitchX: 0, phase: 'done' };
  const hiddenIds = new Set<EntityId>();
  const spawnHidden = new Set<EntityId>();
  const interval = deps.revealInterval ?? 0.25;
  let revealClock = 0;

  function finishJump(id: EntityId, entry?: Entry) {
    const jm = activeJumps.get(id);
    if (!jm) return;
    activeJumps.delete(id);
    const view = entry?.view ?? byId.get(id)?.view;
    if (view?.model) {
      view.model.scale.copy(jm.baseScale);
      view.model.rotation.x = 0;
    }
    jm.resolve();
  }

  /** Есть ли в непоказанной очереди появление этого существа. */
  const spawnPending = (id: EntityId) =>
    session.presentation.queued().some((e) => {
      const sc = spawnChangeOf(e);
      return sc?.id === id && sc.op === 'spawn';
    });

  function add(c: Creature, state: GameState, initial: boolean) {
    let view: CharacterView | undefined;
    try {
      view = deps.create(c, state);
    } catch (err) {
      console.warn('scene3d.character', c.id, err);
      return;
    }
    if (!view) return;
    view.root.position.set(c.pos.x, c.pos.y, c.pos.z);
    view.root.rotation.y = c.facing;
    view.animator.setBase(restingPose(c), { instant: true });
    for (const s of c.statuses) deps.auras.add(`${c.id}:${s.id}`, s.statusId, view.root, view.height);
    if (c.concentration) deps.auras.add(`${c.id}:conc`, 'concentration', view.root, view.height);
    if (!initial && spawnPending(c.id)) {
      view.root.visible = false;
      hiddenIds.add(c.id);
      spawnHidden.add(c.id);
    }
    view.animator.update(0);
    deps.parent.add(view.root);
    const entry: Entry = {
      id: c.id,
      view,
      stealth: 'none',
      baseScale: view.model ? view.model.scale.clone() : new THREE.Vector3(1, 1, 1),
      basePosY: view.model ? view.model.position.y : 0,
      stealthSaved: null,
    };
    applyStealthVisual(entry, stealthVisualOf(c), false);
    byId.set(c.id, entry);
    list.push(entry);
  }

  function remove(id: EntityId) {
    const entry = byId.get(id);
    finishJump(id, entry);
    spawnHidden.delete(id);
    hiddenIds.delete(id);
    faceOverride.delete(id);
    if (!entry) return;
    clearStealthVisual(entry, false);
    deps.auras.removeAll(`${id}:`);
    deps.parent.remove(entry.view.root);
    entry.view.dispose();
    byId.delete(id);
    const i = list.indexOf(entry);
    if (i >= 0) list.splice(i, 1);
  }

  const set: CharacterSet = {
    get: (id) => byId.get(id)?.view,
    get size() {
      return list.length;
    },
    entries: list,
    spawnHidden,
    reconcile(state, initial) {
      for (const c of Object.values(state.entities)) {
        const e = byId.get(c.id);
        if (!e) add(c, state, initial);
        else e.view.equipment?.apply(c, state);
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const id = (list[i] as Entry).id;
        if (!state.entities[id]) remove(id);
      }
    },
    setVisible(id, visible) {
      const e = byId.get(id);
      if (e) e.view.root.visible = visible;
      spawnHidden.delete(id);
      if (visible) hiddenIds.delete(id);
      else hiddenIds.add(id);
    },
    hidden: (id) => hiddenIds.has(id),
    revealSettledSpawns() {
      if (!spawnHidden.size || deps.presenting()) return;
      for (const id of [...spawnHidden]) if (!spawnPending(id)) set.setVisible(id, true);
    },
    point(id, where) {
      const e = byId.get(id);
      if (!e) {
        const c = session.getState().entities[id];
        if (!c) return null;
        return new THREE.Vector3(c.pos.x, c.pos.y + (where === 'feet' ? 0 : 1.1), c.pos.z);
      }
      const v = e.view;
      const p = v.root.getWorldPosition(new THREE.Vector3());
      if (where === 'feet') return p;
      if (where === 'head') return p.set(p.x, p.y + v.height * 0.95, p.z);
      p.y += v.height * 0.55;
      if (where === 'chest') return p;
      const yaw = v.root.rotation.y;
      return p.set(p.x + Math.sin(yaw) * 0.4, p.y + 0.15, p.z + Math.cos(yaw) * 0.4);
    },
    faceToward(id, p) {
      const e = byId.get(id);
      if (!e) return;
      const dx = p.x - e.view.root.position.x;
      const dz = p.z - e.view.root.position.z;
      if (Math.hypot(dx, dz) > 1e-3) faceOverride.set(id, Math.atan2(dx, dz));
    },
    playJump(id, from, to, opts = {}) {
      const e = byId.get(id);
      if (!e) return Promise.resolve();
      finishJump(id, e);
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const dist = Math.hypot(dx, dz);
      const facing = dist > 1e-4 ? Math.atan2(dx, dz) : e.view.root.rotation.y;
      const timings = jumpTimings(dist, opts.speed ?? 1);
      const arcH = jumpArcHeight(dist);
      const baseScale = e.baseScale.clone();
      e.view.root.position.set(from.x, from.y, from.z);
      faceOverride.set(id, facing);
      return new Promise<void>((resolve) => {
        activeJumps.set(id, {
          from: { x: from.x, y: from.y, z: from.z },
          to: { x: to.x, y: to.y, z: to.z },
          facing,
          arcH,
          timings,
          elapsed: 0,
          baseScale,
          airborneFired: false,
          landedFired: false,
          onLand: opts.onLand,
          resolve,
        });
      });
    },
    cancelJump(id) {
      if (id !== undefined) {
        finishJump(id);
        return;
      }
      for (const k of [...activeJumps.keys()]) finishJump(k);
    },
    colliders() {
      const out = new Map<EntityId, THREE.Object3D>();
      for (const e of list) if (!hiddenIds.has(e.id)) out.set(e.id, e.view.root);
      return out;
    },
    update(dt, state) {
      const live = session.live;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i] as Entry;
        const { id, view: v } = entry;
        const jm = activeJumps.get(id);
        if (jm) {
          jm.elapsed += dt;
          const s = sampleJumpPose(jm.from, jm.to, jm.elapsed, jm.timings, jm.arcH, jumpSample);
          v.root.position.set(s.x, s.y, s.z);
          let d = jm.facing - v.root.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          v.root.rotation.y += d * Math.min(1, dt * 18);
          if (v.model) {
            v.model.scale.set(jm.baseScale.x * s.scaleXZ, jm.baseScale.y * s.scaleY, jm.baseScale.z * s.scaleXZ);
            v.model.rotation.x = s.pitchX;
          }
          if (!jm.airborneFired && s.phase === 'flight') {
            jm.airborneFired = true;
            v.animator.play('jump');
          }
          if (!jm.landedFired && (s.phase === 'landing' || s.phase === 'done')) {
            jm.landedFired = true;
            jm.onLand?.();
          }
          if (s.phase === 'done') {
            finishJump(id, entry);
          }
          v.animator.update(dt);
          continue;
        }
        const pose = live.get(id);
        if (pose) {
          v.root.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
          let goal = pose.facing;
          if (pose.moving) faceOverride.delete(id);
          else goal = faceOverride.get(id) ?? pose.facing;
          let d = goal - v.root.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          v.root.rotation.y += d * Math.min(1, dt * 12);
        }
        // Поза восстанавливается и без live-записи (например, после пропуска подачи).
        const c = state.entities[id];
        if (c) {
          applyStealthVisual(entry, stealthVisualOf(c), false);
          const base = restingPose(c);
          if (base === 'idle') {
            v.animator.setBase(pose?.moving ? (pose.kind === 'walk' ? 'walk' : 'run') : 'idle');
            if (pose?.moving) v.animator.setLocomotionScale(live.speed / 4.2);
          } else if (c.life.state === 'alive' || (!deps.presenting() && !v.animator.busy)) {
            // Смерть и потеря сознания имеют свои разовые клипы в очереди подачи.
            v.animator.setBase(base);
          }
        }
        v.animator.update(dt);
      }
      if (spawnHidden.size) {
        revealClock += dt;
        if (revealClock >= interval) {
          revealClock = 0;
          set.revealSettledSpawns();
        }
      }
    },
    snap(state) {
      set.cancelJump();
      set.reconcile(state, true);
      for (const entry of list) {
        const { id, view: v } = entry;
        const c = state.entities[id];
        if (!c) continue;
        if (spawnHidden.has(id) && !spawnPending(id)) set.setVisible(id, true);
        v.root.position.set(c.pos.x, c.pos.y, c.pos.z);
        v.animator.setBase(restingPose(c), { instant: true });
        applyStealthVisual(entry, stealthVisualOf(c), false);
      }
    },
    dispose() {
      for (let i = list.length - 1; i >= 0; i--) remove((list[i] as Entry).id);
    },
  };
  return set;
}
