/**
 * Фиксированная изометрия (S1): ортографическая камера, возвышение 30° (игровая «2:1»-подобная) или 35,264°
 * (истинная изометрия, atan(1/√2)), рыскание по диагонали 45° + шаги по 90° на Q/E, зум — полувысота кадра.
 */
import * as THREE from 'three';
import type { CameraBounds, ViewHost } from '../types';
import { createRig, type RigInternals } from './rig';

export interface IsoFixedRigOptions {
  /** Угол возвышения над горизонтом, градусы. */
  angleDeg: 30 | 35.264;
  /** Полувысота кадра, м: [ближе, дальше]. */
  zoomRange: [number, number];
  initialZoom?: number;
  /** Начальное рыскание, рад (по умолчанию 45° — диагональ). */
  yaw?: number;
  /** Шаг поворота Q/E, градусы (по умолчанию 90). */
  rotateStepDeg?: number;
  /** Пиксельный стиль: снап позиции камеры к пикселям кадра высотой столько пикселей рендера. */
  snapPixels?: number;
  bounds?: CameraBounds | null;
  heightAt?: (x: number, z: number) => number;
}

export function createIsoFixedRig(ctx: ViewHost, opts: IsoFixedRigOptions): RigInternals {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  const polar = ((90 - opts.angleDeg) * Math.PI) / 180;
  const [near, far] = opts.zoomRange;
  return createRig(ctx, {
    kind: 'isoFixed',
    camera,
    zoom: { min: near, max: far, initial: opts.initialZoom ?? (near + far) / 2, step: 1.12 },
    polarFor: () => polar,
    yaw: opts.yaw ?? Math.PI / 4,
    rotateStepDeg: opts.rotateStepDeg ?? 90,
    rotateSpeedDeg: 0,
    panSpeed: 1.6,
    damping: 12,
    orthoDistance: 120,
    ...(opts.snapPixels ? { snapPixels: opts.snapPixels } : {}),
    bounds: opts.bounds ?? null,
    ...(opts.heightAt ? { heightAt: opts.heightAt } : {}),
  });
}
