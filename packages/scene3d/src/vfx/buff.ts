/**
 * Ауры статусов на персонаже (пока статус висит): благословение — золотые искры по спирали, «ослаблен» (Sap) —
 * лиловые капли вниз, концентрация — мягкое кольцо у ног, яд — зелёный пар, общий — бледные искры.
 * Ключ — `instanceId` статуса; повторное наложение не плодит ауры.
 */
import * as THREE from 'three';
import type { EmitterSpec, ParticleSystem } from './particles';
import { SpellGeometry, TAU } from './spellGeometry';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

const AURAS: Record<string, EmitterSpec> = {
  bless: {
    layer: 'add',
    rate: 9,
    life: [1.2, 1.8],
    dir: UP,
    spread: 0.1,
    speed: [0.25, 0.5],
    radius: 0.42,
    shape: 'ring',
    color0: '#fff4b0',
    color1: '#e0a020',
    size: [0.09, 0.03],
    alpha: 1,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.4,
  },
  sapped: {
    layer: 'add',
    rate: 6,
    life: [0.8, 1.2],
    dir: DOWN,
    spread: 0.2,
    speed: [0.2, 0.5],
    radius: 0.35,
    color0: '#d6a0ff',
    color1: '#4a2080',
    size: [0.08, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  poisoned: {
    layer: 'alpha',
    rate: 5,
    life: [1, 1.6],
    dir: UP,
    spread: 0.5,
    speed: [0.1, 0.3],
    radius: 0.3,
    color0: '#9ccf4a',
    color1: '#3c5a18',
    size: [0.2, 0.45],
    alpha: 0.35,
    duration: Number.POSITIVE_INFINITY,
  },
  concentration: {
    layer: 'add',
    rate: 7,
    life: [0.8, 1.2],
    dir: UP,
    spread: 0.05,
    speed: [0.05, 0.12],
    radius: 0.5,
    shape: 'ring',
    color0: '#b8d8ff',
    color1: '#6a8ae0',
    size: [0.07, 0.02],
    alpha: 0.8,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.8,
  },
  generic: {
    layer: 'add',
    rate: 4,
    life: [0.8, 1.2],
    dir: UP,
    spread: 0.3,
    speed: [0.15, 0.3],
    radius: 0.35,
    color0: '#ffffff',
    color1: '#b0b0c0',
    size: [0.06, 0.02],
    alpha: 0.6,
    duration: Number.POSITIVE_INFINITY,
  },
};

/** Статусы без ауры (видны позой или ничем). */
const NO_AURA = new Set(['prone', 'dodging', 'hidden', 'dashing', 'disengaged', 'surprised']);

function guardians(follow: THREE.Object3D, height: number) {
  const halo = new SpellGeometry();
  halo.piece(new THREE.RingGeometry(1.11, 1.16, 64).rotateX(-Math.PI / 2), '#ffbd23');
  for (let i = 0; i < 5; i++) {
    const angle = (i * TAU) / 5;
    halo.piece(new THREE.ConeGeometry(0.13, 0.84, 4).rotateZ(-0.3).translate(1.13, 0.31, 0).rotateY(angle), '#fffacc');
    halo.piece(
      new THREE.OctahedronGeometry(1).scale(0.12, 0.09, 0.32).translate(1.04, -0.05, 0).rotateY(angle),
      '#ffae22',
    );
    halo.piece(
      new THREE.OctahedronGeometry(1).scale(0.07, 0.18, 0.07).translate(1, -0.22, 0).rotateY(angle),
      '#ffe966',
    );
  }
  const mesh = new THREE.Mesh(
    halo.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.87,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:spiritGuardians';
  mesh.position.y = height * 0.56;
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.set(0.16, time * 1.65, 0);
      mesh.position.y = height * 0.56 + 0.12 * Math.sin(time * 3);
    },
    stop() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

export interface AuraSet {
  update(time: number): void;
  add(key: string, statusId: string, follow: THREE.Object3D, height: number): void;
  remove(key: string): void;
  removeAll(prefix: string): void;
  clear(): void;
}

export function createAuras(ps: ParticleSystem): AuraSet {
  const active = new Map<string, { stop(): void; update?(time: number): void }>();
  return {
    update(time) {
      for (const aura of active.values()) aura.update?.(time);
    },
    add(key, statusId, follow, height) {
      if (active.has(key) || NO_AURA.has(statusId)) return;
      if (statusId === 'spiritGuardians') {
        active.set(key, guardians(follow, height));
        return;
      }
      const spec = AURAS[statusId] ?? (AURAS.generic as EmitterSpec);
      const y = spec.dir.y < 0 ? height * 0.95 : statusId === 'concentration' ? 0.05 : height * 0.15;
      active.set(key, ps.emit(spec, follow, new THREE.Vector3(0, y, 0)));
    },
    remove(key) {
      const e = active.get(key);
      if (!e) return;
      e.stop();
      active.delete(key);
    },
    removeAll(prefix) {
      for (const k of [...active.keys()]) if (k.startsWith(prefix)) this.remove(k);
    },
    clear() {
      for (const e of active.values()) e.stop();
      active.clear();
    },
  };
}
