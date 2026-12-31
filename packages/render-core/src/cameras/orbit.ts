/**
 * Орбитальная камера в духе BG3: цель на земле, Q/E или средняя кнопка — вращение, колесо — зум,
 * наклон зависит от зума (вблизи — ближе к горизонту, издали — ближе к виду сверху), WASD — сдвиг.
 */
import * as THREE from 'three';
import type { CameraBounds, ViewHost } from '../types';
import { createRig, type RigInternals } from './rig';

export interface OrbitRigOptions {
  /** Дистанция до цели, м. */
  minDist: number;
  maxDist: number;
  /** Полярный угол от вертикали, рад: `minPolar` — на `maxDist` (сверху), `maxPolar` — на `minDist` (у горизонта). */
  minPolar: number;
  maxPolar: number;
  /** Q/E шагами на этот угол вместо непрерывного вращения. */
  rotateStepDeg?: number;
  initialDist?: number;
  /** When supplied, both drags control tilt independently of zoom. */
  initialPolar?: number;
  /** Начальное рыскание (0 — взгляд на +Z, на север). */
  yaw?: number;
  fov?: number;
  bounds?: CameraBounds | null;
  heightAt?: (x: number, z: number) => number;
  /** Проходимый пол для пружины стрелы (`mapHeightSamplers(map).terrainAt`). */
  terrainAt?: (x: number, z: number) => number;
}

const smoothstep = (t: number) => t * t * (3 - 2 * t);

export function createOrbitRig(ctx: ViewHost, opts: OrbitRigOptions): RigInternals {
  const camera = new THREE.PerspectiveCamera(opts.fov ?? 40, 1, 0.1, 600);
  return createRig(ctx, {
    kind: 'orbit',
    camera,
    zoom: {
      min: opts.minDist,
      max: opts.maxDist,
      initial: opts.initialDist ?? (opts.minDist + opts.maxDist) / 2,
      step: 1.2,
    },
    ...(opts.initialPolar === undefined
      ? {}
      : { freePolar: { min: opts.minPolar, max: opts.maxPolar, initial: opts.initialPolar } }),
    polarFor: (t, angle) =>
      opts.initialPolar === undefined ? opts.maxPolar + (opts.minPolar - opts.maxPolar) * smoothstep(t) : angle,
    yaw: opts.yaw ?? 0,
    ...(opts.rotateStepDeg !== undefined ? { rotateStepDeg: opts.rotateStepDeg } : {}),
    rotateSpeedDeg: 140,
    panSpeed: 2.2,
    damping: 14,
    bounds: opts.bounds ?? null,
    ...(opts.heightAt ? { heightAt: opts.heightAt } : {}),
    ...(opts.terrainAt ? { terrainAt: opts.terrainAt } : {}),
  });
}
