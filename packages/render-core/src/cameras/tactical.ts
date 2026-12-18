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
  /** Рельеф с верхом стен для пружины стрелы (`mapHeightSamplers(map).terrainAt`). */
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
    panSpeed: 1.2,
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
}

export interface CameraController extends RendererCamera {
  readonly mode: CameraMode;
  /** Активный риг. */
  readonly rig: CameraRig;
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
      rig = next;
      mode = next === opts.free ? 'free' : 'tactical';
      rig.activate();
      if (dom) {
        detachRig?.();
        detachRig = rig.attach(dom);
      }
    },
    focus(t, o) {
      const p = t.point ?? (t.entity !== undefined ? opts.resolveEntity?.(t.entity) : undefined);
      if (p) rig.focus(p, o);
    },
    rotate(deg) {
      rig.rotate(deg);
    },
    zoom(d) {
      rig.zoom(d);
    },
    update(dt) {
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
      detachRig?.();
      detachKey?.();
      opts.free.dispose();
      opts.tactical?.dispose();
    },
  };
  return ctl;
}
