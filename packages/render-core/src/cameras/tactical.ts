/**
 * Тактическая камера (вид почти сверху, клавиша `O`) и контроллер, который реализует `Renderer.camera`
 * (контракты §7): переключение свободная ↔ тактическая с переносом цели и рыскания, фокус на существе.
 */
import type { EntityId, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { CameraBounds, CameraMode, CameraRig, RendererCamera, ViewHost } from '../types';
import { createRig, type RigInternals } from './rig';

export interface TacticalRigOptions {
  minDist?: number;
  maxDist?: number;
  initialDist?: number;
  /** Наклон от вертикали, рад (небольшой — чтобы читались высоты). */
  polar?: number;
  fov?: number;
  bounds?: CameraBounds | null;
  heightAt?: (x: number, z: number) => number;
  /** Проходимый пол для пружины стрелы (`mapHeightSamplers(map).terrainAt`). */
  terrainAt?: (x: number, z: number) => number;
}

export function createTacticalRig(ctx: ViewHost, opts: TacticalRigOptions = {}): RigInternals {
  const camera = new THREE.PerspectiveCamera(opts.fov ?? 40, 1, 0.1, 600);
  const polar = opts.polar ?? 0.14;
  const minDist = opts.minDist ?? 14;
  const maxDist = opts.maxDist ?? 52;
  return createRig(ctx, {
    kind: 'tactical',
    camera,
    zoom: { min: minDist, max: maxDist, initial: opts.initialDist ?? 34, step: 1.15 },
    polarFor: () => polar,
    yaw: 0,
    rotateSpeedDeg: 110,
    panSpeed: 2,
    damping: 10,
    bounds: opts.bounds ?? null,
    ...(opts.heightAt ? { heightAt: opts.heightAt } : {}),
    ...(opts.terrainAt ? { terrainAt: opts.terrainAt } : {}),
  });
}

export interface CameraControllerOptions {
  free: CameraRig;
  tactical?: CameraRig;
  /** `KeyboardEvent.code` переключения режима; `null` — без клавиши. По умолчанию `KeyO`. */
  toggleKey?: string | null;
  /** Позиция существа для `focus({ entity })` (обычно `session.live.get(id)?.pos`). */
  resolveEntity?: (id: EntityId) => Vec3 | undefined;
  onUserPan?: () => void;
}

export interface CameraController extends RendererCamera {
  readonly mode: CameraMode;
  /** Активный риг. */
  readonly rig: CameraRig;
  /** Sample before smoothing each frame. The release function only stops this particular track. */
  follow(source: () => Vec3 | null | undefined, opts?: { damping?: number }): () => void;
  stopFollow(): void;
  /** Manual takeover: physical pan or an explicit focus (e.g. portrait click). */
  onUserPan(listener: () => void): () => void;
  update(dt: number): void;
  /** Ввод активного рига + клавиша режима. Возвращает отписку. */
  attach(dom: HTMLElement): () => void;
  dispose(): void;
}

export function createCameraController(_host: ViewHost, opts: CameraControllerOptions): CameraController {
  let mode: CameraMode = 'free';
  let rig: CameraRig = opts.free;
  let dom: HTMLElement | null = null;
  let detachRig: (() => void) | null = null;
  let detachKey: (() => void) | null = null;
  const toggleKey = opts.toggleKey === undefined ? 'KeyO' : opts.toggleKey;

  const listeners = new Set<() => void>();
  if (opts.onUserPan) listeners.add(opts.onUserPan);
  let track: (() => void) | undefined;
  const userPan = () => {
    track = undefined;
    for (const listener of listeners) listener();
  };
  let offPan = rig.onUserPan?.(userPan);
  rig.activate();

  const ctl: CameraController = {
    get mode() {
      return mode;
    },
    get rig() {
      return rig;
    },
    setMode(m) {
      const next = m === 'tactical' && opts.tactical ? opts.tactical : opts.free;
      if (next === rig) return;
      next.setView(rig.getView(), { instant: true });
      offPan?.();
      rig = next;
      offPan = rig.onUserPan?.(userPan);
      mode = next === opts.free ? 'free' : 'tactical';
      rig.activate();
      if (dom) {
        detachRig?.();
        detachRig = rig.attach(dom);
      }
    },
    focus(t, o) {
      const p = t.point ?? (t.entity !== undefined ? opts.resolveEntity?.(t.entity) : undefined);
      if (p) {
        userPan();
        rig.focus(p, { ...o, easeIn: true, grounded: t.point === undefined });
      }
    },
    onUserPan(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    follow(source, options) {
      const config = { ...options, grounded: true };
      const sample = () => {
        const p = source();
        if (p) rig.focus(p, config);
      };
      track = sample;
      return () => {
        if (track === sample) ctl.stopFollow();
      };
    },
    stopFollow() {
      track = undefined;
    },
    rotate(deg) {
      rig.rotate(deg);
    },
    zoom(d) {
      rig.zoom(d);
    },
    update(dt) {
      track?.();
      rig.update(dt);
    },
    attach(el) {
      detachRig?.();
      detachKey?.();
      dom = el;
      detachRig = rig.attach(el);
      const win = el.ownerDocument?.defaultView;
      if (win && toggleKey) {
        const onKey = (e: KeyboardEvent) => {
          if (e.code !== toggleKey || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
          const t = e.target as HTMLElement | null;
          if (
            t &&
            typeof t.tagName === 'string' &&
            (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
          )
            return;
          ctl.setMode(mode === 'free' ? 'tactical' : 'free');
        };
        win.addEventListener('keydown', onKey);
        detachKey = () => win.removeEventListener('keydown', onKey);
      }
      return () => {
        detachRig?.();
        detachKey?.();
        detachRig = null;
        detachKey = null;
        dom = null;
      };
    },
    dispose() {
      ctl.stopFollow();
      offPan?.();
      listeners.clear();
      detachRig?.();
      detachKey?.();
      opts.free.dispose();
      opts.tactical?.dispose();
    },
  };
  return ctl;
}
