/** Лечение: золотисто-зелёные искры поднимаются от ног, кольцо света; временные хиты — голубоватое мерцание. */
import * as THREE from 'three';
import type { ParticleSystem } from './particles';

const UP = new THREE.Vector3(0, 1, 0);

export function healBurst(ps: ParticleSystem, feet: THREE.Vector3, height = 1.7, temp = false): void {
  if (!temp) ps.combat?.halo(feet, height);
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
