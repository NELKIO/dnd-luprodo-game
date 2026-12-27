import type { BeatPlan } from '@luprodo/game';
import type { CameraController, ViewHost } from '@luprodo/render-core';
import type * as THREE from 'three';
import { Animator } from './characters/animator';
import { createImpactLens } from './combatCamera';
import type { PresentApi } from './present';
import { AnimeCombat } from './vfx/animeCombat';

const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** Real milliseconds since contact. The integral keeps shard travel identical at 30 and 60 Hz. */
export function killFrame(ms: number) {
  const t = Math.max(0, ms);
  const u = Math.min(1, Math.max(0, (t - 305) / 215));
  return {
    speed: t < 65 ? 0 : 0.32 + 0.68 * smooth(u),
    localMs: 0.32 * Math.max(0, t - 65) + 0.68 * (215 * u ** 3 * (1 - u / 2) + Math.max(0, t - 520)),
    zoom: 1 + 0.16 * smooth((t - 65) / 240) * (1 - smooth((t - 305) / 455)),
    done: t >= 760,
  };
}

/** Single scoped owner. Only the two pose mixers and the seal use local time. */
export function createKillBeat(host: ViewHost, controller: CameraController, root: THREE.Group, api: PresentApi) {
  const lens = createImpactLens();
  let active: { stop(): void; tick(dt: number): void; project(): void } | undefined;
  return {
    get active() {
      return !!active;
    },
    cancel() {
      active?.stop();
    },
    beforeUpdate(dt: number) {
      lens.clear();
      active?.tick(dt);
    },
    afterCamera() {
      active?.project();
    },
    start(plan: BeatPlan) {
      if (active || plan.profile !== 'bossFinish' || !plan.target || api.reducedMotion?.()) return;
      const target = plan.target;
      const camera = host.camera;
      const from = api.character(plan.actor);
      const to = api.character(target);
      const at = api.point(target, 'chest');
      if (!from || !to || !at) return;
      const safe = () => {
        if (
          host.camera !== camera ||
          api.reducedMotion?.() ||
          !from.root.visible ||
          !to.root.visible ||
          api.character(plan.actor) !== from ||
          api.character(target) !== to
        )
          return false;
        for (const id of [plan.actor, target]) {
          const head = api.point(id, 'head');
          const feet = api.point(id, 'feet');
          if (!head || !feet || !api.isInSafeFrame?.(head, 0.29) || !api.isInSafeFrame?.(feet, 0.34)) return false;
        }
        return true;
      };
      if (!safe()) return;
      const poses = [from.animator, to.animator].flatMap((a) =>
        a instanceof Animator ? [{ mixer: a.mixer, scale: a.mixer.timeScale }] : [],
      );
      const fx = new AnimeCombat();
      fx.breakSeal(at.clone(), !!plan.crit, !!plan.smite);
      root.add(fx.vfxGroup);
      let elapsed = 0;
      let frame = killFrame(0);
      const stop = () => {
        if (active?.stop !== stop) return;
        active = undefined;
        lens.clear();
        for (const p of poses) p.mixer.timeScale = p.scale;
        fx.vfxGroup.removeFromParent();
        fx.dispose();
      };
      for (const p of poses) p.mixer.timeScale = 0;
      active = {
        stop,
        tick(dt) {
          elapsed += dt * 1000;
          const next = killFrame(elapsed);
          if (next.done || !safe()) return stop();
          const local = (next.localMs - frame.localMs) / 1000;
          for (const p of poses) p.mixer.timeScale = p.scale * (dt > 0 ? local / dt : next.speed);
          fx.tick(local, camera);
          frame = next;
        },
        project() {
          if (camera !== host.camera) return stop();
          lens.apply(camera, controller.rig.target, frame.zoom);
          // Recheck the rendered projection after rig damping and the temporary lens.
          if (!safe()) stop();
        },
      };
      return stop;
    },
  };
}
