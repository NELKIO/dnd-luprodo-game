/**
 * Снаряды: огненный снаряд (Fire Bolt — ядро со шлейфом), стрела, арбалетный болт, магический снаряд, луч.
 * Полёт по дуге от точки выстрела к цели; Promise разрешается в момент попадания.
 */
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import type { Emitter, EmitterSpec, ParticleSystem } from './particles';

export type ProjectileKind =
  | 'fireBolt'
  | 'arrow'
  | 'bolt'
  | 'javelin'
  | 'boulder'
  | 'dagger'
  | 'force'
  | 'frost'
  | 'radiant'
  | 'eldritch'
  | 'lightning'
  | 'thunder'
  | 'necrotic'
  | 'acid'
  | 'poison'
  | 'psychic'
  | 'potion'
  | 'generic';

export interface FlightOptions {
  speed?: number;
  orb?: boolean;
  /** Borrowed vector, reused between flights. Copy coordinates if needed after the call. */
  onUpdate?: (pos: THREE.Vector3, progress: number) => void;
}

interface Flight {
  onUpdate: FlightOptions['onUpdate'];
  obj: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  arc: number;
  t: number;
  dur: number;
  trail: Emitter | null;
  resolve: () => void;
  spin: boolean;
  tumble: boolean;
  glow: Emitter | null;
  light: THREE.PointLight | null;
}

/** Пул заранее добавленных в сцену точечных источников (число источников постоянно — без перекомпиляции). */
export interface LightPool {
  acquire(): THREE.PointLight | null;
  release(l: THREE.PointLight): void;
}

/** Цвет света снаряда (у стрел и болтов света нет). */
const LIGHT_OF: Partial<Record<ProjectileKind, string>> = {
  fireBolt: '#ff7a24',
  force: '#b48cff',
  frost: '#8fd8ff',
  radiant: '#ffd770',
  eldritch: '#c654ff',
  lightning: '#5eeeff',
  thunder: '#8faaff',
  necrotic: '#58d87a',
  acid: '#a8f038',
  poison: '#82d63c',
  psychic: '#e878ff',
  potion: '#ff5c72',
};

/** Мягкое гало вокруг ядра снаряда: короткоживущие крупные частицы. */
const GLOW: EmitterSpec = {
  layer: 'add',
  rate: 70,
  life: [0.06, 0.12],
  dir: new THREE.Vector3(0, 1, 0),
  spread: 0.2,
  speed: [0, 0.05],
  radius: 0.02,
  color0: '#ffc46a',
  color1: '#ff5a10',
  size: [0.75, 0.5],
  alpha: 0.35,
  duration: Number.POSITIVE_INFINITY,
};

const TRAILS: Partial<Record<ProjectileKind, EmitterSpec>> = {
  fireBolt: {
    layer: 'add',
    rate: 160,
    life: [0.18, 0.4],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.1, 0.6],
    radius: 0.06,
    color0: '#ff9a3a',
    color1: '#b0240a',
    size: [0.34, 0.06],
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
  eldritch: {
    layer: 'add',
    rate: 175,
    life: [0.18, 0.36],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.5,
    speed: [0.1, 0.55],
    radius: 0.06,
    color0: '#f5b8ff',
    color1: '#5a1ec8',
    size: [0.28, 0.05],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
  },
  lightning: {
    layer: 'add',
    rate: 170,
    life: [0.14, 0.3],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.5,
    speed: [0.2, 0.8],
    radius: 0.05,
    color0: '#ebffff',
    color1: '#1eb8ff',
    size: [0.22, 0.04],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
  },
  thunder: {
    layer: 'add',
    rate: 150,
    life: [0.16, 0.34],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.5,
    speed: [0.18, 0.65],
    radius: 0.06,
    color0: '#e0f4ff',
    color1: '#5a68e8',
    size: [0.26, 0.05],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
  },
  necrotic: {
    layer: 'add',
    rate: 155,
    life: [0.22, 0.46],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.1, 0.45],
    radius: 0.06,
    color0: '#8cf59a',
    color1: '#173822',
    size: [0.28, 0.05],
    alpha: 0.92,
    duration: Number.POSITIVE_INFINITY,
  },
  acid: {
    layer: 'add',
    rate: 140,
    life: [0.2, 0.45],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.3,
    speed: [0.1, 0.4],
    radius: 0.05,
    color0: '#dbff66',
    color1: '#3a8c14',
    size: [0.24, 0.05],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  poison: {
    layer: 'alpha',
    rate: 110,
    life: [0.25, 0.5],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.1, 0.35],
    radius: 0.06,
    color0: '#b6eb54',
    color1: '#2f5e16',
    size: [0.24, 0.4],
    alpha: 0.65,
    duration: Number.POSITIVE_INFINITY,
  },
  psychic: {
    layer: 'add',
    rate: 130,
    life: [0.18, 0.4],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.4,
    speed: [0.08, 0.35],
    radius: 0.05,
    color0: '#ffb8ff',
    color1: '#7d20b8',
    size: [0.24, 0.04],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  potion: {
    layer: 'add',
    rate: 135,
    life: [0.22, 0.46],
    dir: new THREE.Vector3(0, 1, 0),
    spread: 1.2,
    speed: [0.15, 0.55],
    radius: 0.06,
    gravity: 2.2,
    color0: '#ff6482',
    color1: '#ffe078',
    size: [0.18, 0.04],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
  },
};

/** Материалы снарядов — из фабрики сцены (вид `vfx`, хук скина), каждый меш — через `onMesh`. */
export interface ProjectileLook {
  mats?: MaterialFactory;
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void;
}

/** Цвет и яркость свечения ядра заклинания. */
const CORE_GLOW: Partial<Record<ProjectileKind, [string, number]>> = {
  fireBolt: ['#ffa04a', 1.8],
  force: ['#e6d4ff', 2.5],
  frost: ['#eaffff', 2.5],
  radiant: ['#fff4c0', 3],
  eldritch: ['#e078ff', 2.8],
  lightning: ['#9ef8ff', 3],
  thunder: ['#b8d4ff', 2.6],
  necrotic: ['#78ee8c', 2.4],
  acid: ['#ccff54', 2.3],
  poison: ['#9ce84a', 1.8],
  psychic: ['#ff96f5', 2.5],
};

const isPhysicalProjectile = (kind: ProjectileKind) =>
  kind === 'arrow' || kind === 'bolt' || kind === 'javelin' || kind === 'dagger';

/** Базовая скорость полёта снаряда (м/с) для данного вида. */
export function defaultProjectileSpeed(kind: ProjectileKind): number {
  return isPhysicalProjectile(kind) ? 26 : kind === 'eldritch' ? 20 : kind === 'potion' ? 12.5 : 18;
}

export function flightDuration(kind: ProjectileKind, dist: number, speed = defaultProjectileSpeed(kind)) {
  if (!Number.isFinite(speed) || speed <= 0) speed = defaultProjectileSpeed(kind);
  if (!Number.isFinite(dist)) dist = 0;
  const speedRatio = Math.max(1, speed / defaultProjectileSpeed(kind));
  return Math.max((isPhysicalProjectile(kind) ? 0.16 : kind === 'potion' ? 0.34 : 0.24) / speedRatio, dist / speed);
}

export interface ProjectileSystem {
  readonly group: THREE.Group;
  fire(kind: ProjectileKind, from: THREE.Vector3, to: THREE.Vector3, opts?: FlightOptions): Promise<void>;
  update(dt: number): void;
  dispose(): void;
}

export function createProjectiles(ps: ParticleSystem, lights?: LightPool, look: ProjectileLook = {}): ProjectileSystem {
  const group = new THREE.Group();
  group.name = 'vfx:projectiles';
  /** Полёты — массив (кадр без итераторов), удаление перестановкой с последним. */
  const flights: Flight[] = [];
  const shaftGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.75, 4);
  shaftGeo.rotateX(Math.PI / 2);
  const headGeo = new THREE.ConeGeometry(0.03, 0.1, 4);
  headGeo.rotateX(Math.PI / 2);
  headGeo.translate(0, 0, 0.42);
  const boulderGeo = new THREE.DodecahedronGeometry(0.39);
  boulderGeo.scale(1.12, 0.84, 1);
  const coreGeo = new THREE.SphereGeometry(0.15, 12, 8);
  const orbitGeo = new THREE.TorusGeometry(0.314, 0.023, 5, 20);
  // Геометрия склянки зелья лечения (бросок по дуге).
  const flaskBulbGeo = new THREE.SphereGeometry(0.115, 10, 8);
  const flaskNeckGeo = new THREE.CylinderGeometry(0.04, 0.052, 0.085, 8);
  flaskNeckGeo.translate(0, 0.125, 0);
  const flaskRingGeo = new THREE.TorusGeometry(0.052, 0.014, 5, 10);
  flaskRingGeo.rotateX(Math.PI / 2);
  flaskRingGeo.translate(0, 0.105, 0);
  const flaskCorkGeo = new THREE.CylinderGeometry(0.042, 0.036, 0.055, 8);
  flaskCorkGeo.translate(0, 0.18, 0);
  /** Свои материалы (без фабрики) — освобождаются здесь; из фабрики — фабрикой. */
  const ownMats: THREE.Material[] = [];
  const matCache = new Map<string, THREE.Material>();
  const material = (key: string, make: () => THREE.Material, req: Parameters<MaterialFactory['get']>[0]) => {
    let m = matCache.get(key);
    if (!m) {
      if (look.mats) m = look.mats.get({ ...req, key: `scene3d.vfx.${key}` });
      else {
        m = make();
        ownMats.push(m);
      }
      matCache.set(key, m);
    }
    return m;
  };
  const wood = () =>
    material('arrow.wood', () => new THREE.MeshStandardMaterial({ color: '#7a5634', roughness: 0.8 }), {
      kind: 'vfx',
      color: '#7a5634',
      roughness: 0.8,
    });
  const iron = () =>
    material('arrow.iron', () => new THREE.MeshStandardMaterial({ color: '#57585c', roughness: 0.4, metalness: 0.7 }), {
      kind: 'vfx',
      color: '#57585c',
      roughness: 0.4,
      metalness: 0.7,
    });
  const core = (kind: ProjectileKind) => {
    const [c, k] = CORE_GLOW[kind] ?? (CORE_GLOW.fireBolt as [string, number]);
    // Ядро светится само: чёрная база + яркое свечение (в любом режиме материалов; HDR — для тонмаппинга).
    return material(
      `core.${kind in CORE_GLOW ? kind : 'fireBolt'}`,
      () => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false }),
      { kind: 'vfx', color: '#000000', emissive: c, emissiveIntensity: k, roughness: 1 },
    );
  };
  const flaskRuby = () =>
    material(
      'potion.ruby',
      () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3e5e').multiplyScalar(1.9), toneMapped: false }),
      { kind: 'vfx', color: '#8a1228', emissive: '#ff3858', emissiveIntensity: 2.1, roughness: 0.2 },
    );
  const flaskGold = () =>
    material(
      'potion.gold',
      () => new THREE.MeshStandardMaterial({ color: '#f2c864', roughness: 0.3, metalness: 0.8 }),
      {
        kind: 'vfx',
        color: '#f2c864',
        emissive: '#e6a832',
        emissiveIntensity: 0.6,
        roughness: 0.3,
        metalness: 0.8,
      },
    );
  const flaskCork = () =>
    material('potion.cork', () => new THREE.MeshStandardMaterial({ color: '#b88552', roughness: 0.85 }), {
      kind: 'vfx',
      color: '#b88552',
      roughness: 0.85,
    });
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = false;
    look.onMesh?.('vfx', m);
    return m;
  };

  const physical = isPhysicalProjectile;
  const makeObj = (kind: ProjectileKind): THREE.Object3D => {
    if (physical(kind)) {
      const g = new THREE.Group();
      g.add(mesh(shaftGeo, kind === 'dagger' ? iron() : wood()), mesh(headGeo, iron()));
      if (kind === 'bolt') g.scale.setScalar(0.6);
      if (kind === 'javelin') g.scale.set(2, 2, 1.65);
      if (kind === 'dagger') g.scale.set(2.4, 1, 0.58);
      return g;
    }
    if (kind === 'boulder') {
      const rock = mesh(
        boulderGeo,
        material(
          'boulder',
          () => new THREE.MeshStandardMaterial({ color: '#827b76', roughness: 1, flatShading: true }),
          { kind: 'vfx', color: '#827b76', roughness: 1 },
        ),
      );
      rock.name = 'vfx:boulder';
      return rock;
    }
    if (kind === 'potion') {
      const g = new THREE.Group();
      g.name = 'vfx:potionFlask';
      g.add(
        mesh(flaskBulbGeo, flaskRuby()),
        mesh(flaskNeckGeo, flaskRuby()),
        mesh(flaskRingGeo, flaskGold()),
        mesh(flaskCorkGeo, flaskCork()),
      );
      return g;
    }
    return mesh(coreGeo, core(kind));
  };

  const _p = new THREE.Vector3();
  const _n = new THREE.Vector3();

  return {
    group,
    fire(kind, from, to, opts = {}) {
      if (!Number.isFinite(from.distanceToSquared(to))) return Promise.resolve();
      const obj = makeObj(kind);
      if (opts.orb) {
        obj.name = 'vfx:chromaticOrb';
        obj.scale.setScalar(1.48);
        for (const k of [-1, 1]) {
          const band = mesh(orbitGeo, core(kind));
          band.rotation.x = k * 0.91;
          obj.add(band);
        }
      }
      group.add(obj);
      const dist = from.distanceTo(to);
      // Заклинания летят медленнее стрел: глаз успевает прочитать снаряд и его след.
      const speed = opts.speed;
      const trailSpec = TRAILS[kind];
      const trail = trailSpec ? ps.emit(trailSpec, obj) : null;
      const lightColor = LIGHT_OF[kind];
      const glow = lightColor
        ? ps.emit({ ...GLOW, color0: lightColor, color1: trailSpec?.color1 ?? lightColor }, obj)
        : null;
      const light = lightColor ? (lights?.acquire() ?? null) : null;
      if (light) {
        light.color.set(lightColor as string);
        light.intensity = 7;
        light.distance = 7;
      }
      obj.position.copy(from);
      const arc =
        kind === 'potion' || kind === 'boulder'
          ? THREE.MathUtils.clamp(dist * 0.24, 0.85, 2.2)
          : physical(kind)
            ? Math.min(1.2, dist * 0.06)
            : Math.min(0.8, dist * 0.04);
      return new Promise<void>((resolve) => {
        flights.push({
          onUpdate: opts.onUpdate,
          obj,
          from: from.clone(),
          to: to.clone(),
          arc,
          t: 0,
          dur: flightDuration(kind, dist, speed),
          trail,
          resolve,
          spin: !physical(kind),
          tumble: kind === 'potion' || kind === 'boulder',
          glow,
          light,
        });
      });
    },
    update(dt) {
      if (!Number.isFinite(dt) || dt < 0) return;
      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i] as Flight;
        f.t += dt;
        const k = Math.min(1, f.t / f.dur);
        _p.lerpVectors(f.from, f.to, k);
        _p.y += Math.sin(Math.PI * k) * f.arc;
        // Направление по касательной.
        const k2 = Math.min(1, k + 0.02);
        _n.lerpVectors(f.from, f.to, k2);
        _n.y += Math.sin(Math.PI * k2) * f.arc;
        f.obj.position.copy(_p);
        f.light?.position.copy(_p);
        if (f.tumble) {
          f.obj.rotation.x += dt * 9.5;
          f.obj.rotation.z += dt * 4.5;
        } else if (f.spin) {
          f.obj.rotation.set(k * 2, k * 6, k * 4);
        } else if (!f.spin && _n.distanceToSquared(_p) > 1e-8) {
          f.obj.lookAt(_n);
        }
        f.onUpdate?.(_p, k);
        if (k >= 1) {
          flights[i] = flights[flights.length - 1] as Flight;
          flights.pop();
          f.trail?.stop();
          if (f.trail) f.trail.follow = null;
          f.glow?.stop();
          if (f.glow) f.glow.follow = null;
          if (f.light) {
            f.light.intensity = 0;
            lights?.release(f.light);
          }
          group.remove(f.obj);
          f.resolve();
        }
      }
    },
    dispose() {
      for (const f of flights) {
        f.trail?.stop();
        if (f.trail) f.trail.follow = null;
        f.glow?.stop();
        if (f.glow) f.glow.follow = null;
        if (f.light) {
          f.light.intensity = 0;
          lights?.release(f.light);
        }
        group.remove(f.obj);
        f.resolve();
      }
      flights.length = 0;
      shaftGeo.dispose();
      headGeo.dispose();
      boulderGeo.dispose();
      coreGeo.dispose();
      orbitGeo.dispose();
      flaskBulbGeo.dispose();
      flaskNeckGeo.dispose();
      flaskRingGeo.dispose();
      flaskCorkGeo.dispose();
      for (const m of ownMats) m.dispose();
      ownMats.length = 0;
      matCache.clear();
    },
  };
}
