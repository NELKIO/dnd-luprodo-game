import { type CameraController, type ViewHost, worldToScreen } from '@luprodo/render-core';
import type { EntityId, GameEvent, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { PresentApi } from './present';

/** Scene bindings. Both the projection and the rig follow mode switches and resize. */
export function createCombatCamera(
  host: ViewHost,
  controller: CameraController,
  position: (id: EntityId) => Vec3 | undefined,
) {
  const screen = { x: 0, y: 0, visible: false };
  const isInSafeFrame = (p: Vec3, margin = 0.2) => {
    const { width, height } = host.size;
    const { x, y, visible } = worldToScreen(host.camera, host.size, p, screen);
    return (
      visible &&
      Math.abs(x - width / 2) <= width * (0.5 - margin) &&
      Math.abs(y - height / 2) <= height * (0.5 - margin)
    );
  };
  return {
    isInSafeFrame,
    onCameraPan: (fn: () => void) => controller.onUserPan(fn),
    focusPoint(p: Vec3) {
      const target = controller.rig.target;
      const easeIn = Math.hypot(p.x - target.x, p.z - target.z) > 3;
      controller.rig.focus(p, { grounded: true, easeIn });
    },
    followPoint: (source: () => Vec3 | null | undefined, damping: number) => controller.follow(source, { damping }),
    followEntity(id: EntityId, { onlyIfOffCenter = false } = {}) {
      // Latch once outside the dead zone: repeatedly stopping at the threshold causes stutter.
      let tracking = !onlyIfOffCenter;
      return controller.follow(
        () => {
          const p = position(id);
          if (p && !tracking && !isInSafeFrame(p)) tracking = true;
          return tracking ? p : null;
        },
        { damping: onlyIfOffCenter ? 7 : 14 },
      );
    },
  };
}

/** One owner per presentation packet. A pan relinquishes remaining beats in the active turn. */
export function createDirector(
  api: PresentApi,
  opts?: { initiallySuppressed?: boolean; onPan?: () => void; onTurn?: () => void },
) {
  let enabled = !opts?.initiallySuppressed;
  let release: (() => void) | undefined;
  let unsub: (() => void) | undefined;
  const subscribePan = () => {
    if (unsub || !enabled) return;
    unsub = api.onCameraPan?.(() => {
      opts?.onPan?.();
      dispose();
    });
  };
  subscribePan();
  function dispose() {
    enabled = false;
    release?.();
    unsub?.();
    unsub = undefined;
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
  // AI beats prefer the centre but even they leave small, already centred steps alone.
  function frame(p: Vec3 | null | undefined, centre = false) {
    if (!enabled || !p || !api.focusPoint || api.isInSafeFrame?.(p, centre ? 0.41 : 0.2)) return false;
    api.focusPoint(p);
    return true;
  }
  function action(actor: EntityId, from: THREE.Vector3 | null, to: THREE.Vector3 | null, melee: boolean) {
    if (!enabled || !from) return;
    const close = melee && to && from.distanceTo(to) <= 5.5;
    if (close) frame(from.clone().lerp(to, 0.5), remote(actor) || !api.isInSafeFrame?.(to));
    else frame(from, remote(actor));
  }
  function beam(start: THREE.Vector3, dir: THREE.Vector3, length: number, events: GameEvent[]) {
    if (!enabled) return;
    // Project affected targets onto the beam. A 30 m lightning bolt may only hit someone 3 m away.
    const targets = new Set<EntityId>();
    for (const e of events) {
      if (e.t === 'damage') targets.add(e.target);
      if (e.t === 'roll' && e.roll.kind === 'save') targets.add(e.roll.who);
    }
    let distance = 0;
    let count = 0;
    for (const id of targets) {
      const p = api.point(id, 'chest');
      if (!p) continue;
      distance += (p.x - start.x) * dir.x + (p.z - start.z) * dir.z;
      count++;
    }
    const d = count ? THREE.MathUtils.clamp(distance / count, 0, length) : length / 2;
    return frame(start.clone().addScaledVector(dir, d - Math.min(1.5, d * 0.35)), true);
  }
  function flight(from: THREE.Vector3, to: THREE.Vector3, speed: number, previous?: THREE.Vector3 | null) {
    if (!enabled || (!api.followPoint && !api.focusPoint)) return;
    const far = !api.isInSafeFrame?.(to);
    const originDist = Math.hypot(to.x - from.x, to.z - from.z);
    const prevDist = previous ? Math.hypot(to.x - previous.x, to.z - previous.z) : Number.POSITIVE_INFINITY;
    if (!far && (originDist <= 3.5 || prevDist <= 3.5)) return;
    // Only copy into private storage: projectiles share one scratch vector, and can outlive a timeout.
    // A rapid second beam has no new wind-up. Blend from its predecessor's impact rather
    // than whipping all the way back to the hand on the first frame.
    const point = (previous ?? from).clone();
    const end = own(api.followPoint?.(() => point, 22 * speed));
    return {
      onUpdate(p: THREE.Vector3, progress: number) {
        if (previous) point.lerpVectors(previous, p, progress);
        else point.copy(p);
      },
      end,
      impact() {
        if (!enabled) return false;
        api.focusPoint?.(to);
        return far;
      },
    };
  }
  return {
    dispose,
    frame,
    action,
    beam,
    flight,
    turn(id: EntityId) {
      opts?.onTurn?.();
      enabled = true;
      subscribePan();
      api.focus(id);
    },
    move(id: EntityId) {
      if (enabled) return own(api.followEntity?.(id, { onlyIfOffCenter: !remote(id) }));
    },
    event(p: Vec3 | null, actor?: EntityId) {
      if (!enabled) return false;
      const turn = actor ?? api.session.getState?.()?.combat?.turn.actorId;
      return frame(p, !!turn && remote(turn));
    },
  };
}
