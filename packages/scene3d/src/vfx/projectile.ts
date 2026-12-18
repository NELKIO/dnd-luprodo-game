/**
 * Снаряды: огненный снаряд (Fire Bolt — ядро со шлейфом), стрела, арбалетный болт, магический снаряд, луч.
 * Полёт по дуге от точки выстрела к цели; Promise разрешается в момент попадания.
 */
import * as THREE from 'three';
import type { Emitter, EmitterSpec, ParticleSystem } from './particles';

export type ProjectileKind = 'fireBolt' | 'arrow' | 'bolt' | 'force' | 'frost' | 'radiant' | 'generic';

interface Flight {
  obj: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  arc: number;
  t: number;
  dur: number;
  trail: Emitter | null;
  resolve: () => void;
  spin: boolean;
}

const TRAILS: Partial<Record<ProjectileKind, EmitterSpec>> = {
  fireBolt: {
    layer: 'add',
    rate: 160,
    life: [0.18, 0.4],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.1, 0.6],
    radius: 0.06,
    color0: '#ffe08a',
    color1: '#d2380a',
    size: [0.32, 0.06],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
  },
  force: {
    layer: 'add',
    rate: 120,
    life: [0.2, 0.4],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.05, 0.3],
    radius: 0.04,
    color0: '#e2c8ff',
    color1: '#6a3cd8',
    size: [0.22, 0.04],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  frost: {
    layer: 'add',
    rate: 140,
    life: [0.2, 0.45],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.05, 0.3],
    radius: 0.05,
    color0: '#e8fbff',
    color1: '#3f8fd8',
    size: [0.22, 0.05],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  radiant: {
    layer: 'add',
    rate: 120,
    life: [0.2, 0.45],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.05, 0.3],
    radius: 0.05,
    color0: '#fff6c8',
    color1: '#e0a020',
    size: [0.25, 0.05],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
};

export interface ProjectileSystem {
  readonly group: THREE.Group;
  fire(kind: ProjectileKind, from: THREE.Vector3, to: THREE.Vector3, opts?: { speed?: number }): Promise<void>;
  update(dt: number): void;
  dispose(): void;
}

export function createProjectiles(ps: ParticleSystem): ProjectileSystem {
  const group = new THREE.Group();
  group.name = 'vfx:projectiles';
  const flights = new Set<Flight>();
  const shaftGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.75, 4);
  shaftGeo.rotateX(Math.PI / 2);
  const headGeo = new THREE.ConeGeometry(0.03, 0.1, 4);
  headGeo.rotateX(Math.PI / 2);
  headGeo.translate(0, 0, 0.42);
  const wood = new THREE.MeshStandardMaterial({ color: '#7a5634', roughness: 0.8 });
  const iron = new THREE.MeshStandardMaterial({ color: '#57585c', roughness: 0.4, metalness: 0.7 });
  const coreGeo = new THREE.SphereGeometry(0.11, 10, 8);
  const coreMats: Partial<Record<ProjectileKind, THREE.MeshBasicMaterial>> = {
    fireBolt: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe9a8').multiplyScalar(3), toneMapped: false }),
    force: new THREE.MeshBasicMaterial({ color: new THREE.Color('#e6d4ff').multiplyScalar(2.5), toneMapped: false }),
    frost: new THREE.MeshBasicMaterial({ color: new THREE.Color('#eaffff').multiplyScalar(2.5), toneMapped: false }),
    radiant: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4c0').multiplyScalar(3), toneMapped: false }),
  };

  const makeObj = (kind: ProjectileKind): THREE.Object3D => {
    if (kind === 'arrow' || kind === 'bolt') {
      const g = new THREE.Group();
      const s = new THREE.Mesh(shaftGeo, wood);
      const h = new THREE.Mesh(headGeo, iron);
      g.add(s, h);
      if (kind === 'bolt') g.scale.setScalar(0.6);
      return g;
    }
    const m = new THREE.Mesh(coreGeo, coreMats[kind] ?? coreMats.fireBolt);
    return m;
  };

  const _p = new THREE.Vector3();
  const _n = new THREE.Vector3();

  return {
    group,
    fire(kind, from, to, opts = {}) {
      const obj = makeObj(kind);
      group.add(obj);
      const dist = from.distanceTo(to);
      const speed = opts.speed ?? (kind === 'arrow' || kind === 'bolt' ? 28 : 18);
      const trailSpec = TRAILS[kind];
      const trail = trailSpec ? ps.emit(trailSpec, obj) : null;
      obj.position.copy(from);
      return new Promise<void>((resolve) => {
        flights.add({
          obj,
          from: from.clone(),
          to: to.clone(),
          arc: kind === 'arrow' || kind === 'bolt' ? Math.min(1.2, dist * 0.06) : Math.min(0.8, dist * 0.04),
          t: 0,
          dur: Math.max(0.18, dist / speed),
          trail,
          resolve,
          spin: kind !== 'arrow' && kind !== 'bolt',
        });
      });
    },
    update(dt) {
      for (const f of flights) {
        f.t += dt;
        const k = Math.min(1, f.t / f.dur);
        _p.lerpVectors(f.from, f.to, k);
        _p.y += Math.sin(Math.PI * k) * f.arc;
        // Направление по касательной.
        const k2 = Math.min(1, k + 0.02);
        _n.lerpVectors(f.from, f.to, k2);
        _n.y += Math.sin(Math.PI * k2) * f.arc;
        f.obj.position.copy(_p);
        if (!f.spin && _n.distanceToSquared(_p) > 1e-8) f.obj.lookAt(_n);
        if (k >= 1) {
          flights.delete(f);
          f.trail?.stop();
          if (f.trail) f.trail.follow = null;
          group.remove(f.obj);
          f.resolve();
        }
      }
    },
    dispose() {
      for (const f of flights) f.resolve();
      flights.clear();
      shaftGeo.dispose();
      headGeo.dispose();
      coreGeo.dispose();
      wood.dispose();
      iron.dispose();
      for (const m of Object.values(coreMats)) m?.dispose();
    },
  };
}
