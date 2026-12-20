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
  /** Коллайдеры видимых существ (пикинг). */
  colliders(): Map<EntityId, THREE.Object3D>;
  /** Кадр: живые позы, повороты, локомоция, аниматоры, восстановление скрытых. */
  update(dt: number, state: GameState): void;
  /** Мгновенно поставить по состоянию (`Renderer.sync`). */
  snap(state: GameState): void;
  dispose(): void;
}

interface Entry {
  id: EntityId;
  view: CharacterView;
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
  const hiddenIds = new Set<EntityId>();
  const spawnHidden = new Set<EntityId>();
  const interval = deps.revealInterval ?? 0.25;
  let revealClock = 0;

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
    const entry = { id: c.id, view };
    byId.set(c.id, entry);
    list.push(entry);
  }

  function remove(id: EntityId) {
    const entry = byId.get(id);
    spawnHidden.delete(id);
    hiddenIds.delete(id);
    faceOverride.delete(id);
    if (!entry) return;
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
    colliders() {
      const out = new Map<EntityId, THREE.Object3D>();
      for (const e of list) if (!hiddenIds.has(e.id)) out.set(e.id, e.view.root);
      return out;
    },
    update(dt, state) {
      const live = session.live;
      for (let i = 0; i < list.length; i++) {
        const { id, view: v } = list[i] as Entry;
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
      set.reconcile(state, true);
      for (const { id, view: v } of list) {
        const c = state.entities[id];
        if (!c) continue;
        if (spawnHidden.has(id) && !spawnPending(id)) set.setVisible(id, true);
        v.root.position.set(c.pos.x, c.pos.y, c.pos.z);
        v.animator.setBase(restingPose(c), { instant: true });
      }
    },
    dispose() {
      for (let i = list.length - 1; i >= 0; i--) remove((list[i] as Entry).id);
    },
  };
  return set;
}
