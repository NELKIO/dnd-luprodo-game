/**
 * Камера «настольной диорамы» (S5): узкий FOV (ощущение макета), свободный наклон средней кнопкой
 * (вертикально) независимо от зума, непрерывное вращение вокруг стола, цель держится в пределах стола.
 */
import * as THREE from 'three';
import type { CameraBounds, ViewHost } from '../types';
import { createRig, type RigInternals } from './rig';

export interface TabletopRigOptions {
  minDist?: number;
  maxDist?: number;
  initialDist?: number;
  /** Наклон от вертикали, рад: пределы и начальный. */
  minPolar?: number;
  maxPolar?: number;
  initialPolar?: number;
  yaw?: number;
  fov?: number;
  bounds?: CameraBounds | null;
  /** Рельеф с верхом стен для пружины стрелы (`mapHeightSamplers(map).terrainAt`). */
  terrainAt?: (x: number, z: number) => number;
}

export function createTabletopRig(ctx: ViewHost, opts: TabletopRigOptions = {}): RigInternals {
  const camera = new THREE.PerspectiveCamera(opts.fov ?? 28, 1, 0.1, 800);
  const minPolar = opts.minPolar ?? 0.35;
  const maxPolar = opts.maxPolar ?? 1.15;
  const minDist = opts.minDist ?? 14;
  const maxDist = opts.maxDist ?? 70;
  return createRig(ctx, {
    kind: 'tabletop',
    camera,
    zoom: { min: minDist, max: maxDist, initial: opts.initialDist ?? 52, step: 1.12 },
    freePolar: { min: minPolar, max: maxPolar, initial: opts.initialPolar ?? 0.85 },
    polarFor: (_t, free) => free,
    yaw: opts.yaw ?? 0,
    rotateSpeedDeg: 70,
    panSpeed: 0.6,
    damping: 6,
    bounds: opts.bounds ?? null,
    ...(opts.terrainAt ? { terrainAt: opts.terrainAt } : {}),
  });
}
