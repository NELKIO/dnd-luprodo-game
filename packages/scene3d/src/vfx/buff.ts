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

function enchant(color0: string, color1: string): EmitterSpec {
  return {
    layer: 'add',
    rate: 8,
    life: [0.5, 1.1],
    dir: UP,
    spread: 0.14,
    speed: [0.45, 0.87],
    radius: 0.42,
    shape: 'ring',
    color0,
    color1,
    size: [0.109, 0.026],
    alpha: 0.95,
    duration: Infinity,
    swirl: 2.6,
  };
}
const AURAS: Record<string, EmitterSpec> = {
  sacredWeapon: enchant('#fff9dc', '#ffac18'),
  shillelagh: enchant('#d9ff87', '#1cbf75'),
  frightened: {
    ...enchant('#391554', '#933bc4'),
    layer: 'alpha',
    rate: 9,
    size: [0.28, 0.068],
    speed: [0.72, 1.23],
    life: [1, 1.5],
    swirl: 0.8,
    alpha: 0.82,
  },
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
  rage: {
    layer: 'add',
    rate: 13,
    life: [0.65, 1.1],
    dir: UP,
    spread: 0.25,
    speed: [0.5, 1.1],
    radius: 0.44,
    shape: 'ring',
    color0: '#ff6a28',
    color1: '#b81414',
    size: [0.13, 0.04],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.9,
  },
  wildShape: {
    layer: 'add',
    rate: 10,
    life: [1.0, 1.6],
    dir: UP,
    spread: 0.2,
    speed: [0.25, 0.6],
    radius: 0.48,
    shape: 'ring',
    color0: '#a8f882',
    color1: '#2a8c4a',
    size: [0.11, 0.04],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.3,
  },
  innateSorcery: {
    layer: 'add',
    rate: 12,
    life: [0.75, 1.25],
    dir: UP,
    spread: 0.18,
    speed: [0.35, 0.75],
    radius: 0.44,
    shape: 'ring',
    color0: '#f5a6ff',
    color1: '#7a34ff',
    size: [0.1, 0.03],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
    swirl: 2.3,
  },
  bardicInspiration: {
    layer: 'add',
    rate: 9,
    life: [1.0, 1.6],
    dir: UP,
    spread: 0.16,
    speed: [0.25, 0.55],
    radius: 0.45,
    shape: 'ring',
    color0: '#ffec98',
    color1: '#ff82c4',
    size: [0.1, 0.03],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.1,
  },
  hex: {
    layer: 'add',
    rate: 9,
    life: [0.85, 1.3],
    dir: DOWN,
    spread: 0.22,
    speed: [0.22, 0.55],
    radius: 0.38,
    color0: '#d466ff',
    color1: '#3b0a54',
    size: [0.1, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  huntersMark: {
    layer: 'add',
    rate: 7,
    life: [0.75, 1.15],
    dir: DOWN,
    spread: 0.18,
    speed: [0.2, 0.45],
    radius: 0.35,
    color0: '#ffa84a',
    color1: '#c42828',
    size: [0.09, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  shieldOfFaith: {
    layer: 'add',
    rate: 8,
    life: [0.9, 1.4],
    dir: UP,
    spread: 0.1,
    speed: [0.2, 0.4],
    radius: 0.46,
    shape: 'ring',
    color0: '#d8f0ff',
    color1: '#f0c868',
    size: [0.09, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.9,
  },
  armorOfAgathys: {
    layer: 'add',
    rate: 8,
    life: [0.9, 1.4],
    dir: UP,
    spread: 0.18,
    speed: [0.18, 0.42],
    radius: 0.46,
    shape: 'ring',
    color0: '#e8ffff',
    color1: '#4cb8f5',
    size: [0.09, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.2,
  },
  hidden: {
    layer: 'alpha',
    rate: 4.5,
    life: [0.9, 1.5],
    dir: UP,
    spread: 0.25,
    speed: [0.08, 0.22],
    radius: 0.42,
    shape: 'ring',
    color0: '#6472a0',
    color1: '#1a1e33',
    size: [0.22, 0.36],
    alpha: 0.42,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.6,
  },
  invisible: {
    layer: 'add',
    rate: 5,
    life: [0.75, 1.2],
    dir: UP,
    spread: 0.2,
    speed: [0.12, 0.28],
    radius: 0.4,
    shape: 'ring',
    color0: '#d8eeff',
    color1: '#7098d8',
    size: [0.08, 0.02],
    alpha: 0.55,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.0,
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
const NO_AURA = new Set(['prone', 'dodging', 'dashing', 'disengaged', 'surprised']);

function guardians(follow: THREE.Object3D, height: number) {
  const halo = new SpellGeometry();
  const baseY = height * 0.54;
  // Внешнее кольцо эманации ближе к реальному радиусу 15 фт (~4.0 м) у пола + внутренний хоровод духов на 2.35 м.
  halo.piece(new THREE.RingGeometry(3.88, 4.02, 64).rotateX(-Math.PI / 2).translate(0, -baseY + 0.1, 0), '#ffbd23');
  halo.piece(new THREE.RingGeometry(2.26, 2.36, 64).rotateX(-Math.PI / 2), '#ffd95e');
  for (let i = 0; i < 6; i++) {
    const angle = (i * TAU) / 6;
    halo.piece(new THREE.ConeGeometry(0.16, 0.96, 4).rotateZ(-0.28).translate(2.35, 0.34, 0).rotateY(angle), '#fffacc');
    halo.piece(
      new THREE.OctahedronGeometry(1).scale(0.15, 0.11, 0.38).translate(2.22, -0.04, 0).rotateY(angle),
      '#ffae22',
    );
    halo.piece(
      new THREE.OctahedronGeometry(1).scale(0.08, 0.22, 0.08).translate(2.18, -0.24, 0).rotateY(angle),
      '#ffe966',
    );
  }
  const mesh = new THREE.Mesh(
    halo.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:spiritGuardians';
  mesh.position.y = baseY;
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.set(0, time * 1.15, 0);
      mesh.position.y = baseY + 0.06 * Math.sin(time * 2.6);
    },
    stop() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Ледяная кристаллическая броня Агатиса: вращающееся кольцо осколков льда вокруг персонажа. */
function agathysFrost(ps: ParticleSystem, follow: THREE.Object3D, height: number) {
  const shards = new SpellGeometry();
  shards.piece(new THREE.RingGeometry(0.58, 0.63, 32).rotateX(-Math.PI / 2), '#7ad8ff');
  for (let i = 0; i < 6; i++) {
    const angle = (i * TAU) / 6;
    shards.piece(
      new THREE.OctahedronGeometry(1).scale(0.08, 0.24, 0.08).rotateZ(0.22).translate(0.6, 0.16, 0).rotateY(angle),
      i % 2 ? '#e8ffff' : '#64ccff',
    );
  }
  const mesh = new THREE.Mesh(
    shards.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:armorOfAgathys';
  mesh.position.y = height * 0.48;
  follow.add(mesh);
  const emitter = ps.emit(AURAS.armorOfAgathys as EmitterSpec, follow, new THREE.Vector3(0, height * 0.2, 0));
  return {
    update(time: number) {
      mesh.rotation.set(0.1, -time * 1.35, 0);
      mesh.position.y = height * 0.48 + 0.08 * Math.sin(time * 2.6);
    },
    stop() {
      emitter.stop();
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

// Use one local-space batch per status, even for a cluster of orbiting stars.
const ORBITS = new Set(['hypnotized', 'holdPerson', 'paralyzed', 'stunned', 'faerieFire']);
function orbit(status: string, follow: THREE.Object3D, height: number) {
  const g = new SpellGeometry();
  const high = status === 'stunned' || status === 'hypnotized';
  const baseY = high ? height + 0.21 : height * 0.52;
  if (status === 'stunned') {
    for (let i = 0; i < 3; i++) {
      const shape = new THREE.Shape();
      for (let j = 0; j < 10; j++) {
        const a = (j * Math.PI) / 5,
          r = j % 2 ? 0.068 : 0.169;
        if (!j) shape.moveTo(0, r);
        else shape.lineTo(r * Math.sin(a), r * Math.cos(a));
      }
      g.piece(
        new THREE.ExtrudeGeometry(shape, { depth: 0.054, bevelEnabled: false })
          .rotateX(-0.74)
          .translate(0, 0, 0.39)
          .rotateY((i * TAU) / 3),
        '#ffdf45',
      );
    }
  } else if (status === 'hypnotized') {
    for (let i = 0; i < 3; i++)
      g.piece(
        new THREE.TorusGeometry(0.39, 0.035, 5, 20, 4.52)
          .rotateZ((i * TAU) / 3)
          .rotateX(1.23)
          .rotateY((i * TAU) / 3),
        ['#ff7dfa', '#7ffaff', '#e9a1ff'][i] as string,
      );
  } else if (status === 'faerieFire') {
    for (let i = 0; i < 14; i++) {
      const y = height * (((i * 0.618) % 1) - 0.44);
      for (const side of [false, true])
        g.piece(
          new THREE.OctahedronGeometry()
            .scale(0.038, 0.098, 0.038)
            .rotateZ(side ? Math.PI / 2 : 0)
            .translate(0, y, 0.53)
            .rotateY(i * 2.35),
          i % 3 ? '#d977ff' : '#ffdb68',
        );
    }
  } else {
    for (const k of [-1, 1]) {
      g.piece(
        new THREE.TorusGeometry(0.52, 0.041, 5, 32)
          .rotateX(Math.PI / 2)
          .rotateZ(k * 0.31)
          .translate(0, k * 0.132, 0),
        '#ffa521',
      );
      for (let i = 0; i < 8; i++)
        g.piece(
          new THREE.OctahedronGeometry()
            .scale(0.054, 0.103, 0.054)
            .translate(0, 0, 0.52)
            .rotateY((i * TAU) / 8)
            .rotateZ(k * 0.31)
            .translate(0, k * 0.132, 0),
          '#fff4a8',
        );
    }
  }
  const mesh = new THREE.Mesh(
    g.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = `vfx:${status}`;
  follow.add(mesh);
  mesh.position.y = baseY;
  return {
    update(time: number) {
      mesh.rotation.y = time * (high ? 2.36 : 1.04);
      mesh.position.y = baseY + 0.051 * Math.sin(time * 3);
      mesh.material.opacity = 0.86 + 0.14 * Math.sin(time * 6);
    },
    stop() {
      mesh.removeFromParent();
      mesh.material.dispose();
      mesh.geometry.dispose();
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
      if (ORBITS.has(statusId)) {
        active.set(key, orbit(statusId, follow, height));
        return;
      }
      if (statusId === 'spiritGuardians') {
        active.set(key, guardians(follow, height));
        return;
      }
      if (statusId === 'armorOfAgathys') {
        active.set(key, agathysFrost(ps, follow, height));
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
