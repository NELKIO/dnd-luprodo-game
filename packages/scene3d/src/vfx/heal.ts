/** Лечение: золотисто-зелёные искры поднимаются от ног, кольцо света; временные хиты — голубоватое мерцание. */
import * as THREE from 'three';
import type { ParticleSystem } from './particles';

const UP = new THREE.Vector3(0, 1, 0);

export function healBurst(ps: ParticleSystem, feet: THREE.Vector3, height = 1.7, temp = false, speed = 1): void {
  const s = Math.max(0.1, speed);
  if (!temp) ps.combat?.halo(feet, height, s);
  const c0 = temp ? '#d8f0ff' : '#f6ffb0';
  const c1 = temp ? '#4a90d8' : '#46c25a';
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 60,
      life: [0.8, 1.5],
      dir: UP,
      spread: 0.15,
      speed: [0.8, 1.8],
      radius: 0.45,
      shape: 'disk',
      drag: 0.6,
      color0: c0,
      color1: c1,
      size: [0.14, 0.04],
      alpha: 1,
      duration: 0.05,
      swirl: 0.9,
    },
    feet.clone().add(new THREE.Vector3(0, 0.1, 0)),
  );
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 40,
      life: [0.4, 0.7],
      dir: UP,
      spread: 0.05,
      speed: [0.1, 0.3],
      radius: 0.6,
      shape: 'ring',
      color0: c0,
      color1: c1,
      size: [0.2, 0.08],
      alpha: 0.9,
      duration: 0.05,
    },
    feet.clone().add(new THREE.Vector3(0, 0.05, 0)),
  );
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 1,
      life: [0.35, 0.35],
      dir: UP,
      spread: 0,
      speed: [0, 0],
      radius: 0,
      color0: c0,
      color1: c1,
      size: [height * 0.9, height * 1.3],
      alpha: 0.35,
      duration: 0.05,
    },
    feet.clone().add(new THREE.Vector3(0, height * 0.55, 0)),
  );
}

/** Разбивание брошенного зелья лечения: брызги рубиново-золотой жидкости, осколки стекла и искрящееся кольцо исцеления. */
export function potionSplash(ps: ParticleSystem, at: THREE.Vector3, radius = 1.6, speed = 1): void {
  ps.combat?.potionSplash(at, radius, speed);
  const impactPt = at.clone().add(new THREE.Vector3(0, 0.16, 0));
  // Сочный фонтан рубиновых и золотых капель зелья.
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 64,
      life: [0.38, 0.82],
      dir: UP,
      spread: 1.35,
      speed: [1.8, 4.4],
      radius: 0.18,
      shape: 'sphere',
      drag: 1.4,
      gravity: 7.5,
      color0: '#ff5c7c',
      color1: '#ffd966',
      size: [0.22, 0.05],
      alpha: 1,
      duration: 0.05,
    },
    impactPt,
  );
  // Сверкающие стеклянные брызги.
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 24,
      life: [0.25, 0.55],
      dir: UP,
      spread: 1.45,
      speed: [2.4, 5.2],
      radius: 0.1,
      drag: 1.2,
      gravity: 9.5,
      color0: '#ffffff',
      color1: '#a8ecff',
      size: [0.09, 0.02],
      alpha: 0.95,
      duration: 0.05,
    },
    impactPt,
  );
  // Искрящийся вихрь исцеляющих частиц по всей площади лужи.
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 52,
      life: [0.75, 1.4],
      dir: UP,
      spread: 0.2,
      speed: [0.6, 1.6],
      radius: Math.max(0.5, radius * 0.75),
      shape: 'disk',
      drag: 0.7,
      color0: '#fff5b0',
      color1: '#56e682',
      size: [0.16, 0.04],
      alpha: 0.95,
      duration: 0.05,
      swirl: 1.1,
    },
    at.clone().add(new THREE.Vector3(0, 0.06, 0)),
  );
}
