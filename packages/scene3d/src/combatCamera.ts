import { type CameraController, type ViewHost, worldToScreen } from '@luprodo/render-core';
import type { EntityId, GameEvent, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { PresentApi } from './present';

const finite = (p: Vec3) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

/** Render-only lens. Remove before the next rig update, without ever changing the user's zoom goal. */
export function createImpactLens() {
  const direction = new THREE.Vector3();
  let undo: (() => void) | undefined;
  const clear = () => {
    undo?.();
    undo = undefined;
  };
  return {
    clear,
    apply(camera: THREE.Camera, target: Vec3, multiplier: number) {
      clear();
      if (!(multiplier > 1) || !finite(target)) return;
      const factor = Math.min(1.16, multiplier);
      if (camera instanceof THREE.OrthographicCamera) {
        const initial = camera.zoom;
        camera.zoom *= factor;
        camera.updateProjectionMatrix();
        undo = () => {
          if (camera.zoom !== initial * factor) return;
          camera.zoom = initial;
          camera.updateProjectionMatrix();
        };
      } else if (camera instanceof THREE.PerspectiveCamera) {
        // Move along the optical axis: no pitch or horizon change, even on elevated terrain.
        const offset = camera
          .getWorldDirection(direction)
          .multiplyScalar(camera.position.distanceTo(target) * (1 - 1 / factor));
        camera.position.add(offset);
        camera.updateMatrixWorld();
        undo = () => {
          camera.position.sub(offset);
          camera.updateMatrixWorld();
        };
      }
    },
  };
}

/** Scene bindings. Both the projection and the rig follow mode switches and resize. */
export function createCombatCamera(
  host: ViewHost,
  controller: CameraController,
  position: (id: EntityId) => Vec3 | undefined,
  reducedMotion: () => boolean = () => false,
) {
  const screen = { x: 0, y: 0, visible: false };
  const isInSafeFrame = (p: Vec3, margin = 0.2) => {
    const { width, height } = host.size;
    if (!(width > 0 && height > 0) || !finite(p)) return false;
    margin = Number.isFinite(margin) ? THREE.MathUtils.clamp(margin, 0, 0.42) : 0.2;
    const { x, y, visible } = worldToScreen(host.camera, host.size, p, screen);
    // CSS fractions, not render pixels. Reserve initiative, portraits and the taller
    // bottom dock even for a loose movement shot. A tighter shot still contains centre.
    const portrait = width < height;
    return (
      visible &&
      x >= width * Math.max(margin, portrait ? 0.17 : 0.22) &&
      x <= width * (1 - Math.max(margin, 0.17)) &&
      y >= height * margin &&
      y <= height * (1 - Math.max(margin, portrait || height < 600 ? 0.33 : 0.3))
    );
  };
  function focusPoint(p: Vec3) {
    if (!finite(p)) return;
    controller.stopFollow();
    const rig = controller.rig;
    rig.focus(p, {
      grounded: true,
      easeIn: reducedMotion() || distance(p, rig.target) > 3,
      damping: reducedMotion() ? 6 : 19,
    });
  }
  return {
    isInSafeFrame,
    isOnScreen: (point: Vec3) => worldToScreen(host.camera, host.size, point, screen).visible,
    onCameraPan: (fn: () => void) => controller.onUserPan(fn),
    focusPoint,
    // Automatic focus must stop tracking without signalling a manual takeover.
    focus(id: EntityId) {
      const p = position(id);
      if (p) focusPoint(p);
    },
    followPoint: (source: () => Vec3 | null | undefined, damping: number) => controller.follow(source, { damping }),
    followEntity(id: EntityId, { onlyIfOffCenter = false } = {}) {
      // Latch once outside the dead zone: repeatedly stopping at the threshold causes stutter.
      let tracking = !onlyIfOffCenter;
      return controller.follow(
        () => {
          const p = position(id);
          if (!p || !finite(p)) return null;
          if (!tracking && !isInSafeFrame(p)) tracking = true;
          return tracking ? p : null;
        },
        { damping: onlyIfOffCenter ? 7 : 14 },
      );
    },
  };
}

/** One owner per presentation packet. Never let a delayed impact undo manual input. */
export function createDirector(api: PresentApi, opts?: { initiallySuppressed?: boolean; onTurn?: () => void }) {
  let enabled = !opts?.initiallySuppressed;
  let release: (() => void) | undefined;
  let gentlyFramed = false;
  let finish: (() => void) | undefined;
  function dispose() {
    finish?.();
    finish = undefined;
    enabled = false;
    release?.();
  }
  function own(stop?: () => void) {
    release?.();
    if (!stop) return;
    const end = () => {
      if (release !== end) return;
      release = undefined;
      stop();
    };
    release = end;
    return end;
  }
  const remote = (id: EntityId) => {
    const state = api.session.getState?.();
    return state?.entities?.[id]?.controller === 'ai' || (state?.mode === 'combat' && api.session.input?.actor !== id);
  };
  const visible = (p: Vec3, centre = false) => api.isInSafeFrame?.(p, centre ? 0.29 : 0.2);
  function frame(p: Vec3 | null | undefined, centre = true) {
    if (!enabled || !p || !finite(p) || !api.focusPoint) return false;
    if (api.reducedMotion?.()) {
      if (gentlyFramed || (api.isOnScreen?.(p) ?? visible(p))) return false;
      gentlyFramed = true;
    } else if (visible(p, centre)) return false;
    api.focusPoint(p);
    return true;
  }
  // Wait only for travel from outside the usable field. Wall time, not NPC animation
  // time: the rig smooths in real seconds. Bound the wait for clamped/unrendered points.
  async function acquire(p: Vec3 | null | undefined, centre = true) {
    if (!p || !frame(p, centre)) return false;
    for (let i = 0; i < 3 && enabled && visible(p) === false; i++) await api.wait(50);
    return enabled;
  }
  function pair(from: THREE.Vector3 | null, to: THREE.Vector3 | null) {
    if (!to || !from) return to ?? from;
    return distance(from, to) <= 3.5 ? from.clone().lerp(to, 0.5) : to;
  }
  function launch(actor: EntityId, from: THREE.Vector3 | null, to: THREE.Vector3 | null) {
    if (api.reducedMotion?.()) return acquire(to ?? from, false);
    if (!enabled || !from) return;
    // A player often casts from outside the viewport. Keep the chosen composition,
    // rather than backing up to the hand only to retrace the same path a moment later.
    if (to && visible(to) && !visible(from)) return acquire(to);
    if (to && distance(from, to) <= 3.5) return acquire(pair(from, to));
    return acquire(from, remote(actor));
  }
  function targets(ids: readonly EntityId[], events: GameEvent[]) {
    const unique = new Set(ids);
    if (!unique.size) {
      for (const e of events) {
        if (e.t === 'healed' || e.t === 'tempHp' || e.t === 'damage' || e.t === 'statusApplied') unique.add(e.target);
        if (e.t === 'roll' && e.roll.kind === 'save') unique.add(e.roll.who);
      }
    }
    const box = new THREE.Box3();
    for (const id of unique) {
      const p = api.point(id, 'chest');
      if (p && finite(p)) box.expandByPoint(p);
    }
    return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
  }
  function beam(start: THREE.Vector3, dir: THREE.Vector3, length: number, events: GameEvent[]) {
    // Project affected targets onto the beam. A 30 m lightning bolt may hit only at 3 m.
    const centre = targets([], events);
    const d = centre ? THREE.MathUtils.clamp(centre.sub(start).dot(dir), 0, length) : length / 2;
    return start.clone().addScaledVector(dir, d - Math.min(1.5, d * 0.35));
  }
  function flight(from: THREE.Vector3, to: THREE.Vector3, speed: number, previous?: THREE.Vector3 | null) {
    if (!enabled || !finite(from) || !finite(to) || (!api.followPoint && !api.focusPoint)) return;
    if (api.reducedMotion?.()) {
      frame(to, false);
      return;
    }
    const start = previous ?? from;
    // Already watching the destination, or a very short shot: let it enter frame.
    // Keep an impact beat even if there's no reason to follow the projectile.
    const hold = visible(to, true) || distance(start, to) <= 3.5 || (!previous && !visible(from) && visible(to));
    if (hold) frame(to);
    const point = start.clone();
    const end = hold ? undefined : own(api.followPoint?.(() => point, 24 * speed));
    return {
      onUpdate(p: THREE.Vector3, progress: number) {
        // Never lerp back toward the hand for successive rays. Lead the last part
        // slightly to compensate for rig damping before the flash.
        if (api.reducedMotion?.()) {
          end?.();
          frame(to, false);
          return;
        }
        if (!finite(p) || !Number.isFinite(progress)) return;
        if (previous) point.lerpVectors(previous, to, THREE.MathUtils.smoothstep(progress, 0, 0.92));
        else point.copy(p).lerp(to, THREE.MathUtils.smoothstep(progress, 0.65, 1));
      },
      end,
      impact() {
        if (!enabled || api.reducedMotion?.()) return false;
        if (!hold) api.focusPoint?.(to);
        return true;
      },
    };
  }
  return {
    dispose,
    killBeat(plan: Parameters<NonNullable<PresentApi['killBeat']>>[0]) {
      if (!enabled || release || finish || api.reducedMotion?.()) return;
      finish = api.killBeat?.(plan);
    },
    frame,
    acquire,
    pair,
    launch,
    targets,
    beam,
    flight,
    turn(id: EntityId) {
      opts?.onTurn?.();
      enabled = true;
      if (api.reducedMotion?.()) frame(api.point(id, 'chest'), false);
      else api.focus(id);
    },
    move(id: EntityId, forced: boolean) {
      if (enabled && !api.reducedMotion?.())
        return own(api.followEntity?.(id, { onlyIfOffCenter: !forced && !remote(id) }));
    },
  };
}
