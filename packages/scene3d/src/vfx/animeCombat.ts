import * as THREE from 'three';
import { type HighCast, paintHighSpell } from './highSpells';
import { crossLight, steelWind, trueSight } from './signatureSpells';
import { Spectacle } from './spectacle';
import { SpellGeometry, TAU } from './spellGeometry';
import { corona, grasp, radialBurst, shower, trace } from './spellShapes';
import type { Wave4aPool } from './wave4aSpells';

const COLORS: Record<string, string> = {
  abjuration: '#7bacff',
  conjuration: '#9ad1ff',
  divination: '#ffdf88',
  enchantment: '#ff82cc',
  evocation: '#ff9667',
  illusion: '#ce8eff',
  necromancy: '#aa67ff',
  transmutation: '#70efd7',
  primal: '#63ff93',
  fire: '#ff8c38',
  cold: '#7de3ff',
  lightning: '#42eaff',
  thunder: '#8faaff',
  radiant: '#ffe478',
  necrotic: '#72e09b',
  force: '#ff7ad9',
  psychic: '#e87aff',
  acid: '#b6ff4a',
  poison: '#8ee654',
  healing: '#7ef2a6',
  slashing: '#ff365b',
  piercing: '#76deff',
  bludgeoning: '#ffb452',
};

// Полосы одного рисунка (включая руны) — один индексный буфер, один draw call.
class Glyph {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  strip(steps: number, inner: string, outer: string, radii: (u: number) => [number, number], start = 0, arc = TAU) {
    const a = new THREE.Color(inner);
    const b = new THREE.Color(outer);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = Math.cos(start + arc * u);
      const y = Math.sin(start + arc * u);
      const [r, s] = radii(u);
      const j = this.positions.length / 3;
      this.positions.push(x * r, y * r, 0, x * s, y * s, 0);
      this.colors.push(a.r, a.g, a.b, b.r, b.g, b.b);
      if (i) this.indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    return g;
  }
}

const WAVE_FLASH = new THREE.Color('#fff3b0');
const SHIELD_CYAN = new THREE.Color('#62efff');
const FIREBALL_CORE_END = new THREE.Color('#ffb321');
const FIREBALL_OUTER_END = new THREE.Color('#c31a06');

type Flash = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
type Animate = (mesh: Flash, t: number, ease: number) => void;
interface Layer {
  mesh: Flash;
  age: number;
  duration: number;
  billboard: boolean;
  sharedGeometry: boolean;
  animate: Animate;
}

export class AnimeCombat {
  constructor(private readonly reducedMotion?: () => boolean) {}
  readonly vfxGroup = new THREE.Group();
  readonly spectacle = new Spectacle(this.vfxGroup, this.add.bind(this));
  private active = new Set<Layer>();
  private steelBeat = 0;
  private sharedSphereGeo: THREE.BufferGeometry | null = null;
  private sharedWaveGeo: THREE.BufferGeometry | null = null;
  private warmMaterial: THREE.MeshBasicMaterial | null = null;
  private readonly ninth: Wave4aPool = {
    wave: () => this.waveGeometry(),
    sphere: () => this.sphereGeometry(),
  };

  /** Общая геометрия сферы (`IcosahedronGeometry(1, 1)`) — освобождается только в `dispose()`. */
  private sphereGeometry(): THREE.BufferGeometry {
    if (!this.sharedSphereGeo) this.sharedSphereGeo = new THREE.IcosahedronGeometry(1, 1);
    return this.sharedSphereGeo;
  }

  /** Общая геометрия ударного кольца (`RingGeometry`) — освобождается только в `dispose()`. */
  private waveGeometry(): THREE.BufferGeometry {
    if (!this.sharedWaveGeo) this.sharedWaveGeo = new THREE.RingGeometry(0.91, 1, 36);
    return this.sharedWaveGeo;
  }

  /** Прогреть общие геометрии и базовую WebGL-программу до первого взрыва (убирает микрофриз первого каста). */
  warmup(renderer?: THREE.WebGLRenderer, camera?: THREE.Camera) {
    const sphere = this.sphereGeometry();
    this.waveGeometry();
    if (!renderer || !camera || typeof renderer.compile !== 'function') return;
    if (this.warmMaterial) return;
    const tmpScene = new THREE.Scene();
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
      fog: false,
    });
    // Retain the program until teardown. Disposing immediately evicts it while
    // ANGLE may still be linking it (GL_INVALID_VALUE on the first frame).
    this.warmMaterial = mat;
    tmpScene.add(new THREE.Mesh(sphere, mat));
    renderer.compile(tmpScene, camera);
  }

  private add(
    at: THREE.Vector3,
    geometry: THREE.BufferGeometry,
    duration: number,
    animate: Animate,
    billboard = false,
    sharedGeometry = geometry === this.sharedWaveGeo || geometry === this.sharedSphereGeo,
  ) {
    const material = new THREE.MeshBasicMaterial({
      vertexColors: geometry.hasAttribute('color'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
      fog: false,
    });
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0.35;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(
      Number.isFinite(at.x) ? at.x : 0,
      Number.isFinite(at.y) ? at.y : 0,
      Number.isFinite(at.z) ? at.z : 0,
    );
    if (billboard) material.depthTest = false;
    if (!billboard) mesh.rotation.x = -Math.PI / 2;
    animate(mesh, 0, 0);
    this.vfxGroup.add(mesh);
    this.active.add({ mesh, duration: safeDuration, age: 0, animate, billboard, sharedGeometry });
    return material;
  }

  highSpell(cast: HighCast) {
    const reduced = cast.reducedMotion || this.reducedMotion?.();
    paintHighSpell(reduced ? { ...cast, reducedMotion: true } : cast, this.add.bind(this), this.ninth);
  }

  tick(dt: number, camera?: THREE.Camera) {
    if (Number.isNaN(dt) || dt < 0) return;
    this.spectacle.tick(dt);
    for (const layer of this.active) {
      layer.age += dt;
      if (!Number.isFinite(layer.age) || layer.age >= layer.duration) {
        this.remove(layer);
        continue;
      }
      const t = THREE.MathUtils.clamp(layer.age / Math.max(1e-5, layer.duration), 0, 1);
      const mesh = layer.mesh;
      if (layer.billboard) {
        if (camera) camera.getWorldQuaternion(mesh.quaternion);
        else mesh.quaternion.identity();
      }
      mesh.material.opacity = 1 - t * t;
      layer.animate(mesh, t, 1 - (1 - t) ** 3);
    }
  }

  private remove(layer: Layer) {
    this.active.delete(layer);
    layer.mesh.removeFromParent();
    if (!layer.sharedGeometry) layer.mesh.geometry.dispose();
    layer.mesh.material.dispose();
  }

  /** Seek/skip cancels even delayed layers, retaining the warmed scene-owned primitives. */
  cancel() {
    this.steelBeat = 0;
    this.spectacle.cancel();
    for (const layer of this.active) this.remove(layer);
  }

  dispose() {
    this.cancel();
    this.warmMaterial?.dispose();
    this.warmMaterial = null;
    this.sharedSphereGeo?.dispose();
    this.sharedSphereGeo = null;
    this.sharedWaveGeo?.dispose();
    this.sharedWaveGeo = null;
  }

  /** Sweep in the attacker's frame, not the camera's. A moving index window cuts the tail off the blade. */
  strike(from: THREE.Vector3, at: THREE.Vector3, beat: number, ranged: boolean, critical: boolean, speed: number) {
    const delta = at.clone().sub(from);
    if (!Number.isFinite(delta.lengthSq()) || delta.lengthSq() < 1e-6) return;
    const yaw = Math.atan2(delta.x, delta.z);
    const finisher = beat >= 3;
    const hot = critical || finisher;
    const sign = beat % 2 ? 1 : -1;
    const ink = critical ? '#ff3916' : finisher ? '#ffae21' : '#58cfff';
    if (!ranged) {
      const radius = THREE.MathUtils.clamp(Math.hypot(delta.x, delta.z), 0.7, 2.4);
      const blade = new Glyph();
      // Interleave the bright cutting edge and its thin wake in one indexed ribbon.
      for (let j = 0; j < 36; j++) {
        const start = -1.24 + j * 0.065;
        for (const wake of [false, true])
          blade.strip(
            1,
            wake ? ink : '#fffad0',
            wake ? '#fff29f' : ink,
            (u) => {
              const taper = Math.sin((Math.PI * (j + u)) / 36);
              return wake ? [1.046, 1.046 + 0.029 * taper] : [1 - (hot ? 0.26 : 0.145) * taper, 1];
            },
            start,
            0.065,
          );
      }
      const ribbon = blade.geometry().rotateY(-Math.PI / 2);
      this.add(at, ribbon, (hot ? 0.34 : 0.245) / speed, (m, t, e) => {
        m.name = 'vfx:strike:ribbon';
        const tail = Math.floor(35 * t * t),
          head = Math.min(36, 18 + Math.ceil(36 * e));
        ribbon.setDrawRange(tail * 12, (head - tail) * 12);
        m.rotation.set(0, yaw, 0);
        m.position.copy(at).y += 0.08 * Math.sin(t * Math.PI);
        m.position.x -= radius * Math.sin(yaw);
        m.position.z -= radius * Math.cos(yaw);
        m.rotateZ(sign * (beat === 4 ? 0.21 : 1.07));
        m.scale.set(radius, radius * sign, radius);
        m.material.opacity = 0.93 * (1 - t * t);
      });
    }
    const sparks = new SpellGeometry();
    for (let i = 0; i < (hot ? 25 : 11); i++) {
      const angle = i * 2.4,
        reach = 0.44 + (i % 7) * 0.18;
      sparks.shard(
        0.65 * Math.cos(angle) * reach,
        Math.sin(angle) * reach * 0.68,
        reach,
        0.023,
        0.1 + (i % 3) * 0.09,
        ink,
        '#fffada',
        angle,
      );
    }
    this.add(at, sparks.build(), (hot ? 0.47 : 0.31) / speed, (m, t, e) => {
      m.name = 'vfx:strike:sparks';
      m.rotation.set(0, yaw, 0);
      m.scale.setScalar(0.09 + e * (hot ? 1.45 : 0.81));
      m.position.y = at.y + 0.53 * e - 1.09 * t * t;
      m.material.opacity = 1 - t * t;
    });
  }

  /** A rolling pressure front and the hot cap lag behind the initial sphere. */
  detonation(at: THREE.Vector3, radius: number, speed: number, meteor: boolean) {
    const r = THREE.MathUtils.clamp(radius, 1, 12);
    this.add(at, new THREE.TorusGeometry(1, 0.031, 5, 52), 0.76 / speed, (m, t, e) => {
      m.name = 'vfx:blast:pressure';
      const size = r * (0.14 + 0.79 * e);
      m.scale.set(size, size, size * 1.6);
      m.position.y = at.y + 0.14 + 0.67 * Math.sin(t * Math.PI);
      m.material.color.setHex(0xffbb39);
      m.material.opacity = (1 - t) ** 2;
    });
    const plume = new SpellGeometry();
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4,
        y = i < 6 ? 0.12 + i * 0.112 : 0.79 + (i % 3) * 0.055;
      const spread = i < 6 ? 0.052 : 0.56;
      plume.piece(
        new THREE.IcosahedronGeometry(i < 6 ? 0.24 : 0.42)
          .scale(1, 0.5, 1)
          .translate(Math.cos(a) * spread, y, Math.sin(a) * spread),
        i < 6 ? '#fff090' : i % 2 ? '#ff6314' : '#ffae20',
      );
      plume.shard(1.34 * Math.sin(a), y, 1.34 * Math.cos(a), 0.018, 0.12, '#ff4018', '#fff695', 0.38);
    }
    this.add(at, plume.build(), (meteor ? 1.03 : 0.89) / speed, (m, t, e) => {
      m.name = 'vfx:blast:fireCap';
      m.rotation.set(0, t * 2.3, 0);
      const width = (meteor ? 3.2 : 2.45) * (0.08 + e);
      m.scale.set(width, (meteor ? 9 : 4.7) * (0.04 + e), width);
      m.material.color.setHex(0xfffce9).lerp(FIREBALL_OUTER_END, t);
      m.material.opacity = 0.76 * (1 - t * t);
      m.position.y = at.y + t * t;
    }).side = THREE.FrontSide;
  }

  slash(at: THREE.Vector3, type: string, speed = 1) {
    const glyph = new Glyph();
    glyph.strip(32, COLORS[type] ?? '#ff365b', '#ffffff', (u) => [1 - 0.21 * Math.sin(Math.PI * u), 1], -1.35, 2.7);
    if (type === 'radiant') {
      glyph.strip(44, '#ffa622', '#fffcd9', (u) => [1.13 - 0.09 * Math.sin(Math.PI * u), 1.13], -1.79, 3.54);
      glyph.strip(34, '#72ddff', '#ffffff', (u) => [1.21 - 0.045 * Math.sin(Math.PI * u), 1.21], -1.6, 2.94);
      for (let i = 0; i < 8; i++)
        glyph.strip(
          4,
          '#ffe175',
          '#ffffff',
          (u) => [1.32, 1.32 + 0.125 * Math.sin(Math.PI * u)],
          i * 0.36 - 1.35,
          0.12,
        );
    }
    const geometry = glyph.geometry().translate(-0.74, 0, 0);
    this.add(
      at,
      geometry,
      (type === 'radiant' ? 0.36 : 0.22) / speed,
      (m, t, e) => {
        m.rotateZ(-1.25 + 0.95 * e);
        m.position.copy(at);
        m.translateY(e - 0.55);
        m.scale.setScalar(0.7 + 0.55 * e - 0.5 * t * t);
      },
      true,
    );
  }

  /** Vanish contracts into a dark seam; reveal opens a bright, broken ring. */
  veil(feet: THREE.Vector3, reveal: boolean, speed = 1) {
    const glyph = new Glyph();
    for (let i = 0; i < 6; i++)
      glyph.strip(8, '#39345f', reveal ? '#ffdc86' : '#8780cb', () => [0.83, 1], (i * TAU) / 6, 0.82);
    this.add(feet, glyph.geometry(), 0.42 / speed, (m, t, e) => {
      m.rotation.z = (reveal ? 1 : -1) * e;
      m.scale.setScalar(reveal ? 0.1 + e : 1.2 - e);
      m.position.y = feet.y + 0.12 + 0.8 * (reveal ? 1 - e : e);
      m.material.opacity = 0.85 * (1 - t * t);
    }).blending = THREE.NormalBlending;
  }

  fallMark(feet: THREE.Vector3, speed = 1) {
    const cracks = new SpellGeometry();
    for (let i = 0; i < 9; i++) {
      const a = (i * TAU) / 9;
      const tip = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
      cracks.stroke(tip.clone().multiplyScalar(0.13), tip.multiplyScalar(0.55 + (i % 3) * 0.18), 0.035, '#472430');
    }
    this.add(feet, cracks.build(), 1.7 / speed, (m, t, e) => {
      m.position.y = feet.y + 0.04;
      m.scale.setScalar(0.3 + 0.7 * Math.min(1, e * 4));
      m.material.opacity = 0.82 * (1 - t * t);
    }).blending = THREE.NormalBlending;
  }

  /** A curved, tapered lash. The hot section travels back along the tether on a pull. */
  fireWhip(from: THREE.Vector3, to: THREE.Vector3, speed = 1) {
    const delta = to.clone().sub(from);
    const len = delta.length();
    if (!Number.isFinite(len) || len < 1e-4) return;
    const side = new THREE.Vector3(-delta.z, 0, delta.x).normalize();
    const lash = new SpellGeometry();
    let prev = new THREE.Vector3();
    for (let i = 1; i <= 20; i++) {
      const u = i / 20;
      const p = delta
        .clone()
        .multiplyScalar(u)
        .addScaledVector(side, Math.sin(u * TAU) * Math.min(0.55, len * 0.15));
      p.y += 0.36 * Math.sin(u * Math.PI);
      lash.stroke(prev, p, 0.09 - 0.05 * u, i % 3 ? '#ff4b0d' : '#fff496');
      prev = p;
    }
    this.add(from, lash.build(), 0.44 / speed, (m, t) => {
      m.rotation.set(0, 0, 0);
      m.scale.setScalar(1 - 0.85 * t * t);
      m.material.opacity = 1 - t * t;
    });
  }

  crit(at: THREE.Vector3, speed = 1) {
    this.add(
      at,
      crossLight('#ff7c25'),
      0.38 / speed,
      (m, t, e) => {
        m.name = 'vfx:crit:doubleCross';
        m.rotateZ(0.34 - e * 0.49);
        m.scale.setScalar((0.5 + 0.94 * e) * (1 - t * t));
        m.material.opacity = 0.93 * (1 - t * t);
      },
      true,
    ).side = THREE.FrontSide;
    this.wave(at, '#ffad38', 1.92, 0.38 / speed, true);
  }

  wave(at: THREE.Vector3, color = '#ff6824', radius = 2.6, duration = 0.35, billboard = false) {
    if (!Number.isFinite(radius) || radius <= 0) return;
    const endColor = new THREE.Color(color);
    this.add(
      at,
      this.waveGeometry(),
      duration,
      (m, t, e) => {
        m.scale.setScalar(0.18 + radius * e);
        m.material.color.copy(WAVE_FLASH).lerp(endColor, Math.min(1, t * 2.2));
        m.material.opacity = 1 - t;
        if (!billboard) m.position.y = at.y + 0.06;
      },
      billboard,
      true,
    );
  }

  shield(at: THREE.Vector3, height = 1.7, speed = 1) {
    const s = Math.max(0.1, speed);
    const sphere = this.sphereGeometry();
    const expand: Animate = (m, _, e) => {
      m.rotation.set(0, e * 0.45, 0);
      m.scale.setScalar(height * (0.39 + 0.28 * e));
    };
    this.add(
      at,
      sphere,
      0.45 / s,
      (m, t, e) => {
        expand(m, t, e);
        m.material.color.set('#288aff');
        m.material.opacity = 0.15 * (1 - t * t);
      },
      false,
      true,
    );
    this.add(
      at,
      sphere,
      0.45 / s,
      (m, t, e) => {
        expand(m, t, e);
        m.material.color.set('#ffe478').lerp(SHIELD_CYAN, e);
        m.material.opacity = 0.85 * (1 - t * t);
      },
      false,
      true,
    ).wireframe = true;
  }

  cast(feet: THREE.Vector3, element = 'radiant', speed = 1) {
    this.steelBeat = element === 'force' && Number.isFinite(speed) && speed > 0 ? 0.09 / speed : 0;
    const color = COLORS[element] ?? '#ffe478';
    // Weapon and radiant True Strike variants arrive as school and damage type respectively.
    if (element === 'divination' || element === 'radiant') {
      this.add(feet, trueSight(), 0.42 / speed, (m, t, e) => {
        m.name = 'vfx:cast:sight';
        m.position.y = feet.y + 0.12 + e * 1.14;
        m.rotation.set(-Math.PI * 0.5 * (1 - e), t * 0.5, 0);
        m.scale.setScalar(1.05 - 0.42 * e);
        m.material.opacity = 0.74 * (1 - t * t);
      });
    }
    const glyph = new Glyph();
    glyph.strip(64, color, '#ffffff', () => [0.96, 1]);
    glyph.strip(48, color, color, () => [0.75, 0.78]);
    for (let i = 0; i < 24; i++) {
      glyph.strip(2, color, color, (u) => [0.81, u === 0.5 ? 0.94 : 0.85], (i * TAU) / 24, 0.14);
    }
    if (element === 'primal') {
      for (let i = 0; i < 6; i++)
        glyph.strip(
          10,
          color,
          '#fff6b8',
          (u) => [0.31 + u * 0.38, 0.31 + u * 0.38 + 0.17 * Math.sin(Math.PI * u)],
          (i * TAU) / 6,
          0.8,
        );
    } else if (element === 'radiant' || element === 'healing') {
      glyph.strip(24, '#fffced', color, (u) => [0.36, Math.round(u * 24) % 2 ? 0.44 : 0.73]);
    } else for (const angle of [0, Math.PI]) glyph.strip(3, color, color, () => [0.65, 0.73], angle);
    this.add(feet, glyph.geometry(), 0.42 / speed, (m, t, e) => {
      m.position.y = feet.y + 0.045;
      m.rotation.z = t * 0.9;
      m.scale.setScalar(0.45 + e * 0.65);
    });
  }

  fireball(at: THREE.Vector3, radius: number, speed = 1) {
    const s = Math.max(0.1, speed);
    this.wave(at, '#ff4714', radius, 0.58 / s);
    const sphere = this.sphereGeometry();
    // An opaque-hot seed collapses before the red outer shell dissipates.
    for (const core of [false, true]) {
      const end = core ? FIREBALL_CORE_END : FIREBALL_OUTER_END;
      const mat = this.add(
        at,
        sphere,
        (core ? 0.34 : 0.64) / s,
        (m, t, e) => {
          m.rotation.set(0, e, 0);
          m.position.y = at.y + 0.25 + 0.65 * t;
          m.scale.setScalar(radius * (0.08 + 0.92 * e) * (core ? 0.58 : 1));
          m.material.color.set(core ? '#ffffed' : '#ff790b').lerp(end, t);
          m.material.opacity = (core ? 1 : 0.68) * (1 - t * t);
        },
        false,
        true,
      );
      mat.side = THREE.FrontSide;
      if (!core) mat.blending = THREE.NormalBlending;
    }
  }

  lightning(from: THREE.Vector3, dir: THREE.Vector3, length: number, speed = 1) {
    const s = Math.max(0.1, speed);
    if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(dir.lengthSq()) || dir.lengthSq() < 1e-8) return;
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    if (side.lengthSq() === 0) side.set(1, 0, 0);
    const up = side.clone().cross(dir);
    const segments = THREE.MathUtils.clamp(Math.ceil(length / 0.85), 1, 128);
    // Two distinct traces strobe in opposition; no per-frame geometry rebuilds.
    for (const phase of [0, 1]) {
      const bolt = new SpellGeometry();
      const glow = new SpellGeometry();
      let prev = new THREE.Vector3();
      for (let i = 1; i <= segments; i++) {
        const p = dir.clone().multiplyScalar((i * length) / segments);
        if (i !== segments)
          p.addScaledVector(side, 0.42 * Math.sin(i * 2.35 + phase * 3)).addScaledVector(
            up,
            0.29 * Math.sin(i * 4.3 + phase),
          );
        bolt.stroke(prev, p, 0.066, '#eaffff');
        glow.stroke(prev, p, 0.16, '#00afff');
        if (i % 4 === 2) {
          const sign = (i % 8 === 2 ? 1 : -1) * (phase ? -1 : 1);
          const fork = p
            .clone()
            .addScaledVector(side, 0.65 * sign)
            .addScaledVector(dir, 0.38);
          bolt.stroke(p, fork, 0.045, '#65fbff');
          bolt.stroke(fork, fork.clone().addScaledVector(dir, 1.1).addScaledVector(up, 0.53), 0.032, '#7dbaff');
        }
        prev = p;
      }
      for (const g of [bolt, glow]) {
        const alpha = g === bolt ? 1 : 0.28;
        this.add(from, g.build(), 0.46 / s, (m, t) => {
          m.rotation.set(0, 0, 0);
          const active = Math.floor(t * 9) % 2 === phase;
          m.material.opacity = (active ? 1 : 0.09) * (1 - t * t) * alpha;
        });
      }
    }
  }

  shatter(at: THREE.Vector3, radius: number, speed = 1) {
    const s = Math.max(0.1, speed);
    for (let i = 0; i < 3; i++)
      this.wave(at.clone().setY(at.y + 0.12 * i), '#70ceff', radius - i * 0.24, (0.4 + i * 0.18) / s);
    const facets = this.sphereGeometry();
    for (const wire of [false, true]) {
      const mat = this.add(
        at,
        facets,
        0.55 / s,
        (m, t, e) => {
          m.rotation.set(0, t * 0.6, 0);
          m.scale.setScalar(radius * (0.1 + 0.9 * e));
          m.material.color.set(wire ? '#bcffff' : '#886cff');
          m.material.opacity = (wire ? 0.9 : 0.24) * (1 - t * t);
        },
        false,
        true,
      );
      mat.wireframe = wire;
    }
    this.shards(at, radius, '#98eaff', s);
  }

  /** Called on a dedicated, locally clocked layer, never on the ambient particle pool. */
  breakSeal(at: THREE.Vector3, crit: boolean, smite: boolean) {
    const edge = smite ? '#ffe478' : crit ? '#ff5269' : '#f49859';
    this.wave(at, edge, 1.24, 0.22, true);
    this.shards(at, 1.35, edge, 1.6);
    if (crit || smite) this.slash(at, smite ? 'radiant' : 'slashing', 1.2);
  }

  private shards(at: THREE.Vector3, radius: number, color: string, speed = 1) {
    const shards = new SpellGeometry();
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16;
      const r = radius * (0.67 + 0.21 * Math.sin(i * 4));
      const piece = new THREE.OctahedronGeometry(1).scale(0.08, 0.12, 0.42).rotateX(-0.45).rotateY(a);
      shards.piece(
        piece.translate(r * Math.sin(a), 0.55 + 0.35 * Math.cos(3 * a), r * Math.cos(a)),
        i % 3 ? color : '#fffbe6',
      );
    }
    this.add(at, shards.build(), 0.64 / speed, (m, t, e) => {
      m.rotation.set(0, 0.3 * t, 0);
      m.scale.setScalar(0.08 + e);
      m.position.y = at.y + 0.12 + t;
    });
  }

  counterspell(at: THREE.Vector3, speed = 1) {
    const s = Math.max(0.1, speed);
    const glyph = new Glyph();
    glyph.strip(6, '#5936ff', '#f4bdff', () => [0.87, 1]);
    for (let i = 0; i < 12; i++)
      glyph.strip(8, '#6441ff', '#eb99ff', (u) => [1.05, 1.14 + 0.2 * Math.sin(Math.PI * u)], (i * TAU) / 12, 0.42);
    this.add(
      at,
      glyph.geometry(),
      0.56 / s,
      (m, t, e) => {
        m.rotateZ(0.7 * e);
        m.scale.setScalar(0.45 + e * 0.84 + 0.6 * t * t);
        m.material.opacity = 1 - t * t;
      },
      true,
    );
    this.shards(at, 1.9, '#a04bff', s);
  }

  haste(feet: THREE.Vector3, speed = 1) {
    const s = Math.max(0.1, speed);
    for (let i = 0; i < 3; i++) {
      const slash = new Glyph();
      for (const a of [0, Math.PI]) slash.strip(28, '#ff850b', '#fff8bf', (u) => [1 - 0.18 * u, 1], a, 2.52);
      this.add(feet, slash.geometry(), (0.55 + i * 0.12) / s, (m, t, e) => {
        m.rotation.set(-Math.PI / 2, 0, i * 1.7 + t * 8);
        m.position.y = feet.y + 0.09 + i * 0.35 + t * 1.3;
        m.scale.setScalar(0.55 + 0.58 * e - 0.35 * t * t);
      });
    }
  }

  smite(feet: THREE.Vector3, fire: boolean, speed = 1) {
    if (!fire) {
      this.highSpell({ action: 'divineSmite', from: feet, at: feet, speed });
      return;
    }
    const s = Math.max(0.1, speed);
    const color = '#ff4612';
    this.wave(feet, color, 1.8, 0.46 / s);
    this.shards(feet, 1.45, color, s);
    for (const core of [false, true]) {
      const column = new THREE.CylinderGeometry(0.62, 0.35, 1, 8, 1, true).translate(0, 0.5, 0);
      this.add(feet, column, (core ? 0.31 : 0.54) / s, (m, t, e) => {
        const width = (core ? 0.64 : 1.65) * (1 - t * t);
        m.rotation.set(0, e, 0);
        m.position.y = feet.y + 0.05;
        m.scale.set(width, 8 - 5 * t * t, width);
        m.material.color.set(core ? '#ffffdc' : color);
        m.material.opacity = (core ? 1 : 0.43) * (1 - t);
      });
    }
  }

  halo(feet: THREE.Vector3, height: number, speed = 1) {
    const s = Math.max(0.1, speed);
    const glyph = new Glyph();
    glyph.strip(48, '#45ec99', '#ffea80', () => [0.88, 1]);
    this.add(feet, glyph.geometry(), 0.45 / s, (m, t, e) => {
      m.position.y = feet.y + 0.08 + height * t;
      m.scale.setScalar(0.42 + 0.24 * e);
      m.material.opacity = 0.82 * (1 - t * t);
    });
  }

  /** Всплеск разбившегося зелья лечения: рубиново-золотое кольцо брызг и изумрудный ореол исцеления. */
  potionSplash(at: THREE.Vector3, radius = 1.6, speed = 1) {
    const s = Math.max(0.1, speed);
    this.wave(at, '#ff4868', radius * 1.05, 0.5 / s);
    this.wave(at.clone().setY(at.y + 0.04), '#5ef29d', radius * 0.82, 0.62 / s);
    const glyph = new Glyph();
    glyph.strip(48, '#ff5c7a', '#ffe888', () => [0.68, 1]);
    this.add(at, glyph.geometry(), 0.56 / s, (m, t, e) => {
      m.position.y = at.y + 0.05;
      m.scale.setScalar(0.25 + radius * 0.85 * e);
      m.material.opacity = 0.72 * (1 - t * t);
    });
  }

  /** Мистический залп (Eldritch Blast): резкая фиолетово-пурпурная волна попадания. */
  eldritchImpact(at: THREE.Vector3, speed = 1) {
    this.wave(at, '#c84cff', 1.35, 0.34 / speed, true);
    this.add(at, corona(1.05), 0.32 / speed, (m, t, e) => {
      m.rotation.set(0, t * 2, 0);
      m.scale.setScalar(0.18 + e);
    });
    const glyph = new Glyph();
    glyph.strip(10, '#ffffff', '#b842ff', (u) => [0, Math.round(u * 10) % 2 ? 0.16 : 0.95]);
    this.add(
      at,
      glyph.geometry(),
      0.32 / speed,
      (m, t, e) => {
        m.rotateZ(0.4 + t * 0.8);
        m.scale.setScalar((0.45 + 0.7 * e) * (1 - t * t));
      },
      true,
    );
  }

  /** Лунный луч (Moonbeam): высокий серебристо-голубой столб света с лунной руной на земле. */
  moonbeam(at: THREE.Vector3, radius = 1.6, speed = 1, from?: THREE.Vector3) {
    const glide = (m: Flash, t: number) => {
      m.position.lerpVectors(from ?? at, at, THREE.MathUtils.smoothstep(t, 0, 0.4));
    };
    this.add(at, shower(radius, 'moon'), 0.85 / speed, (m, t) => {
      glide(m, t);
      m.rotation.set(0, t * 1.65, 0);
      m.position.y += t * 1.65;
      m.material.opacity = (0.73 + 0.26 * Math.sin(t * 21)) * (1 - t * t);
    });
    const glyph = new Glyph();
    glyph.strip(56, '#bfeaff', '#ffffff', () => [0.88, 1]);
    glyph.strip(48, '#7cc6ff', '#e8f7ff', () => [0.62, 0.68]);
    this.add(at, glyph.geometry(), 0.85 / speed, (m, t, e) => {
      glide(m, t);
      m.position.y += 0.05;
      m.rotation.z = t * 0.7;
      m.scale.setScalar(radius * (0.4 + 0.62 * e));
      m.material.opacity = 0.88 * (1 - t * t);
    });
    for (const core of [false, true]) {
      const col = new THREE.CylinderGeometry(
        radius * (core ? 0.42 : 0.92),
        radius * (core ? 0.48 : 0.98),
        1,
        14,
        1,
        true,
      ).translate(0, 0.5, 0);
      this.add(at, col, 0.85 / speed, (m, t, e) => {
        glide(m, t);
        const w = 0.7 + 0.32 * e - 0.35 * t * t;
        m.rotation.set(0, t * (core ? 1.2 : -0.7), 0);
        m.position.y += 0.04;
        m.scale.set(w, 9.5 - 1.5 * t, w);
        m.material.color.set(core ? '#ffffff' : '#8ed6ff');
        m.material.opacity = (core ? 0.85 : 0.36) * (1 - t * t);
      });
    }
  }

  /** Призыв молнии (Call Lightning): вертикальный зигзаг с неба + ударная волна и электрические осколки. */
  callLightning(at: THREE.Vector3, radius = 1.8, speed = 1) {
    const s = Math.max(0.1, speed);
    this.wave(at, '#4eeaff', radius * 1.15, 0.48 / s);
    this.shards(at, radius * 0.95, '#6cf4ff', s);
    const skyH = 12;
    const segments = 11;
    for (const phase of [0, 1]) {
      const bolt = new SpellGeometry();
      const glow = new SpellGeometry();
      let prev = new THREE.Vector3(0, skyH, 0);
      for (let i = 1; i <= segments; i++) {
        const y = skyH * (1 - i / segments);
        const jitter = i === segments ? 0 : 0.48;
        const p = new THREE.Vector3(
          jitter * Math.sin(i * 2.7 + phase * 3.1),
          y,
          jitter * Math.cos(i * 3.3 + phase * 2.4),
        );
        bolt.stroke(prev, p, 0.085, '#f0ffff');
        glow.stroke(prev, p, 0.22, '#00b4ff');
        if (i % 3 === 1 && i < segments - 1) {
          const sign = phase ? -1 : 1;
          const fork = p.clone().add(new THREE.Vector3(0.75 * sign, -1.1, 0.45 * -sign));
          bolt.stroke(p, fork, 0.045, '#72f6ff');
        }
        prev = p;
      }
      for (const g of [bolt, glow]) {
        const alpha = g === bolt ? 1 : 0.32;
        this.add(at, g.build(), 0.5 / s, (m, t) => {
          m.rotation.set(0, 0, 0);
          const on = Math.floor(t * 10) % 2 === phase;
          m.material.opacity = (on ? 1 : 0.12) * (1 - t * t) * alpha;
        });
      }
    }
  }

  /** Гипнотический узор (Hypnotic Pattern): вращающиеся радужно-призматические кольца в воздухе. */
  hypnoticPattern(at: THREE.Vector3, radius = 3.2, speed = 1) {
    const s = Math.max(0.1, speed);
    const palette: [string, string][] = [
      ['#ff6be8', '#ffe478'],
      ['#66f0ff', '#c270ff'],
      ['#ffe066', '#ff64a8'],
    ];
    this.wave(at, '#e87aff', radius * 0.9, 0.72 / s);
    for (let i = 0; i < 3; i++) {
      const [c0, c1] = palette[i] as [string, string];
      const glyph = new Glyph();
      glyph.strip(48, c0, c1, (u) => [0.76 + 0.12 * Math.sin(u * TAU * 4), 1]);
      this.add(at, glyph.geometry(), (0.78 + i * 0.1) / s, (m, t, e) => {
        m.position.y = at.y + 1.05 + 0.25 * Math.sin(t * 6 + i);
        m.rotation.set(0.45 + i * 0.8 + t * 2.2, i * 1.1 + t * 2.8, t * 3.1);
        m.scale.setScalar(radius * (0.28 + 0.56 * e) * (1 - 0.18 * t * t));
        m.material.opacity = 0.85 * (1 - t * t);
      });
    }
  }

  /** Голод Хадара (Hunger of Hadar): мрачная сфера пустоты с фиолетово-ледяной решёткой бездны. */
  hungerOfHadar(at: THREE.Vector3, radius = 3.2, speed = 1) {
    const s = Math.max(0.1, speed);
    this.wave(at, '#7c38e8', radius * 0.95, 0.75 / s);
    const sphere = this.sphereGeometry();
    const voidMat = this.add(
      at,
      sphere,
      0.82 / s,
      (m, t, e) => {
        m.rotation.set(0, t * 0.5, 0);
        m.position.y = at.y + 0.25;
        m.scale.setScalar(radius * (0.18 + 0.76 * e));
        m.material.color.set('#140826');
        m.material.opacity = 0.72 * (1 - t * t);
      },
      false,
      true,
    );
    voidMat.blending = THREE.NormalBlending;
    voidMat.side = THREE.FrontSide;
    const wireMat = this.add(
      at,
      sphere,
      0.85 / s,
      (m, t, e) => {
        m.rotation.set(t * 0.4, -t * 0.9, 0);
        m.position.y = at.y + 0.3;
        m.scale.setScalar(radius * (0.24 + 0.82 * e));
        m.material.color.set('#9c52ff');
        m.material.opacity = 0.78 * (1 - t * t);
      },
      false,
      true,
    );
    wireMat.wireframe = true;
  }

  /** Злая насмешка (Vicious Mockery): фиолетово-пурпурные психические импульсы вокруг головы цели. */
  viciousMockery(at: THREE.Vector3, speed = 1) {
    const s = Math.max(0.1, speed);
    for (let i = 0; i < 2; i++) {
      this.wave(at, i === 0 ? '#ff6ee8' : '#9642ff', 0.95 + i * 0.4, (0.36 + i * 0.12) / s, true);
    }
    this.shards(at.clone().setY(at.y - 0.35), 1.05, '#e878ff', s);
  }

  /** Ярость варвара (Rage): взрыв ало-огненной волны и столб боевого жара. */
  rageBurst(feet: THREE.Vector3, speed = 1) {
    this.wave(feet, '#ff163d', 2.2, 0.52 / speed);
    this.shards(feet, 1.4, '#ff4824', speed);
    const col = new THREE.CylinderGeometry(0.75, 0.48, 1, 10, 1, true).translate(0, 0.5, 0);
    this.add(feet, col, 0.46 / speed, (m, t, e) => {
      m.rotation.set(0, t * 2.5, 0);
      m.position.y = feet.y + 0.04;
      const w = 0.85 + 0.65 * e;
      m.scale.set(w, 2.4 + 1.4 * e, w);
      m.material.color.set('#ff4518');
      m.material.opacity = 0.62 * (1 - t * t);
    });
  }

  /** Дикий облик друида (Wild Shape): изумрудно-золотой вихрь природы. */
  wildShapeBurst(feet: THREE.Vector3, speed = 1) {
    const s = Math.max(0.1, speed);
    this.wave(feet, '#5ce67e', 1.9, 0.56 / s);
    for (let i = 0; i < 3; i++) {
      const swirl = new Glyph();
      for (const a of [0, Math.PI]) swirl.strip(24, '#4ee072', '#fff09c', (u) => [1 - 0.2 * u, 1], a, 2.4);
      this.add(feet, swirl.geometry(), (0.52 + i * 0.12) / s, (m, t, e) => {
        m.rotation.set(-Math.PI / 2, 0, i * 2 + t * 7);
        m.position.y = feet.y + 0.1 + i * 0.36 + t * 1.25;
        m.scale.setScalar(0.5 + 0.65 * e - 0.3 * t * t);
      });
    }
  }

  /** Шквал ударов монаха (Flurry of Blows): быстрый золотистый импульс ци. */
  flurryWave(at: THREE.Vector3, speed = 1) {
    const s = Math.max(0.1, speed);
    this.slash(at, 'bludgeoning', s);
    this.wave(at, '#ffd978', 1.25, 0.26 / s, true);
  }

  /** Погребальный звон (Toll the Dead): тёмно-зелёные призрачные кольца колокола и некротические осколки. */
  tollBell(at: THREE.Vector3, speed = 1) {
    const s = Math.max(0.1, speed);
    this.wave(at, '#6cf08a', 1.55, 0.44 / s, true);
    this.wave(at.clone().setY(at.y + 0.12), '#2b7a48', 1.15, 0.56 / s, false);
    const glyph = new Glyph();
    glyph.strip(48, '#286e42', '#9affad', (u) => [0.76 + 0.08 * Math.sin(u * TAU * 6), 1]);
    this.add(at, glyph.geometry(), 0.52 / s, (m, t, e) => {
      m.position.y = at.y + 0.1 + t * 0.55;
      m.rotation.z = -t * 1.6;
      m.scale.setScalar(0.35 + 1.05 * e);
      m.material.opacity = 0.88 * (1 - t * t);
    });
    this.shards(at.clone().setY(at.y - 0.35), 1.1, '#5ae07c', s);
  }

  thunder(at: THREE.Vector3, radius: number, speed = 1) {
    this.wave(at, '#38dfff', radius, 0.41 / speed);
    this.wave(at, '#ddffff', radius * 0.82, 0.52 / speed);
    this.add(at, corona(radius), 0.44 / speed, (m, t, e) => {
      m.rotation.set(0, -t * 1.2, 0);
      m.scale.set(0.14 + e, 1, 0.14 + e);
      m.material.opacity = (0.7 + 0.3 * Math.sin(t * 32)) * (1 - t * t);
    });
  }

  dawn(at: THREE.Vector3, radius: number, speed = 1) {
    this.wave(at, '#ffb432', radius, 0.56 / speed);
    const dome = new THREE.SphereGeometry(1, 24, 9, 0, TAU, 0, Math.PI / 2);
    this.add(at, dome, 0.62 / speed, (m, t, e) => {
      m.rotation.set(0, 0, 0);
      m.scale.setScalar(radius * (0.14 + 0.86 * e));
      m.material.color.set('#ffb829');
      m.material.opacity = 0.34 * (1 - t);
    });
    this.add(at, shower(radius, 'motes'), 0.82 / speed, (m, t, e) => {
      m.rotation.set(0, 0.45 * t, 0);
      m.scale.set(e, 1, e);
      m.position.y = at.y + t * 1.36;
    });
  }

  burst(
    kind: 'hailOfThorns' | 'entangle' | 'thornWhip' | 'web' | 'grease' | 'acidSplash' | 'chillTouch',
    at: THREE.Vector3,
    radius: number,
    speed = 1,
  ) {
    if (kind === 'chillTouch') {
      this.add(at, grasp(), 0.55 / speed, (m, _t, e) => {
        const pinch = 1.6 - e;
        m.rotation.set(0, e * 1.4, 0);
        m.position.y = at.y - 0.55 + e * 0.7;
        m.scale.set(pinch, 0.55 + 0.72 * e, pinch);
      });
      return;
    }
    if (kind === 'web' || kind === 'entangle' || kind === 'hailOfThorns') {
      this.add(at, radialBurst(kind, radius), 0.54 / speed, (m, t, e) => {
        m.rotation.set(0, 0.3 * e, 0);
        m.scale.set(e, kind === 'web' ? 1 - t : e, e);
      });
      if (kind === 'web') return;
    }
    const liquid = kind === 'acidSplash' || kind === 'grease';
    const mat = this.add(
      at,
      shower(radius, kind === 'grease' ? 'grease' : liquid ? 'acid' : 'leaves'),
      0.68 / speed,
      (m, t, e) => {
        m.rotation.set(0, liquid ? 0 : t * 1.32, 0);
        m.position.y = at.y + (liquid ? 0 : t * 0.72);
        m.scale.set(e, liquid ? 4 * t * (1 - t) : e, e);
      },
    );
    mat.blending = THREE.NormalBlending;
    if (liquid) {
      const ring = this.add(
        at,
        this.waveGeometry(),
        0.46 / speed,
        (m, t, e) => {
          m.scale.setScalar(radius * e);
          m.position.y = at.y + 0.085;
          m.material.color.set(kind === 'grease' ? '#362440' : '#96ff30');
          m.material.opacity = 1 - t;
        },
        false,
        true,
      );
      ring.blending = THREE.NormalBlending;
    }
  }

  link(
    kind: 'thornWhip' | 'eldritchBlast' | 'chromaticOrb' | 'steelWindStrike',
    from: THREE.Vector3,
    to: THREE.Vector3,
    duration: number,
    ...options: [phase?: number, element?: string]
  ) {
    const [phase = 0, element = 'force'] = options;
    const delta = to.clone().sub(from);
    if (!Number.isFinite(delta.lengthSq())) return;
    // Only the presenter’s force wind-up + five-argument link uses the 90 ms beat at that speed.
    // Real blasts pass six arguments (even if element is undefined); Forceful Hand passes four.
    if (
      kind === 'steelWindStrike' ||
      (kind === 'eldritchBlast' && options.length === 1 && this.steelBeat > 0 && duration === this.steelBeat)
    ) {
      const tempo = THREE.MathUtils.clamp(Number.isFinite(duration) && duration > 0 ? 0.09 / duration : 1, 0.1, 8);
      steelWind(
        from,
        [to],
        (p, geo, seconds, animate, billboard) =>
          this.add(
            p,
            geo,
            seconds / tempo,
            (m, t, e) => {
              if (!billboard) m.rotation.set(0, 0, 0);
              animate(m, t, e);
            },
            billboard,
          ),
        phase,
      );
      return;
    }
    if (delta.lengthSq() < 0.001) return;
    const color = kind === 'eldritchBlast' ? '#51ffff' : (COLORS[element] ?? '#fff4dc');
    const geo = trace(delta, kind, color, phase);
    const count = geo.index?.count ?? 0;
    this.add(from, geo, duration * 1.34, (m, t) => {
      m.rotation.set(0, 0, 0);
      // Trace the route to contact, then let the arc sputter out.
      const progress = Math.min(1, t * 1.34);
      geo.setDrawRange(0, Math.floor((count * progress) / 3) * 3);
      m.material.opacity = (1 - t ** 5) * (0.82 + 0.17 * Math.sin(phase + t * 25));
    });
  }

  empower(kind: 'secondWind' | 'innateSorcery' | 'sacredWeapon' | 'actionSurge', at: THREE.Vector3, speed = 1) {
    const wind = kind === 'secondWind',
      prism = kind === 'innateSorcery',
      blade = kind === 'sacredWeapon';
    const color = wind ? '#3effad' : prism ? '#d85aff' : '#ffc02e';
    if (blade) {
      this.add(at, new THREE.OctahedronGeometry().scale(0.16, 1.04, 0.16), 0.48 / speed, (m, t, e) => {
        m.rotation.set(0, 0, -0.23);
        m.position.y = at.y + e * 0.66;
        m.scale.set(1 - t * t, e, 1 - t * t);
        m.material.color.set('#ffdc59');
      });
      this.wave(at, color, 0.74, 0.44 / speed, true);
      return;
    }
    const mark = new Glyph();
    if (wind) {
      for (let i = 0; i < 3; i++)
        mark.strip(18, color, '#efffff', (u) => [0.7, 0.7 + 0.19 * Math.sin(Math.PI * u)], (i * TAU) / 3, 1.82);
    } else {
      mark.strip(48, color, '#fffada', () => [0.94, 1]);
      for (let i = 0; i < 12; i++)
        mark.strip(2, color, '#ffffff', () => [i % 3 ? 0.79 : 0.53, 0.89], (i * TAU) / 12, 0.08);
    }
    this.add(at, mark.geometry(), 0.64 / speed, (m, t, e) => {
      m.position.y = at.y + 0.09 + (wind ? 1.97 * t : 0);
      m.scale.setScalar((wind ? 1.12 : 1.75) * (e + 0.12));
      m.rotation.z = e * (wind ? 5 : -2.6);
    });
    if (prism || wind)
      this.add(at, shower(1, prism ? 'prism' : 'leaves'), 0.66 / speed, (m, t, e) => {
        m.rotation.set(0, t * 3, 0);
        m.position.y = at.y + t;
        m.scale.setScalar(e);
      });
  }

  /** Чёткое тонкое кольцо промаха / отражения заклинания. */
  missRing(at: THREE.Vector3, color = '#ffe2a8', speed = 1) {
    this.wave(at, color, 0.88, 0.26 / Math.max(0.1, speed), true);
  }

  // ─── Levels 6–8 & Level 4 Spell Signature VFX ─────────────────────────────

  /** Wall of Fire cast burst: erupting crimson-gold curtain along a line segment or ring circumference. */
  wallOfFireBurst(
    from: THREE.Vector3,
    toOrRadius: THREE.Vector3 | number,
    shape: 'line' | 'ring' = 'line',
    width = 1.5,
    speed = 1,
  ) {
    const g = new SpellGeometry();
    const anchor = new THREE.Vector3();
    if (shape === 'line' && toOrRadius instanceof THREE.Vector3) {
      const delta = toOrRadius.clone().sub(from);
      const len = Math.max(1.5, Math.hypot(delta.x, delta.z));
      const yaw = Math.atan2(delta.x, delta.z);
      anchor.lerpVectors(from, toOrRadius, 0.5);
      const count = Math.min(26, Math.max(8, Math.round(len * 2)));
      for (let i = 0; i < count; i++) {
        const z = ((i + 0.5) / count - 0.5) * len;
        const h = 2.6 + 1.1 * Math.sin(i * 1.9);
        g.piece(
          new THREE.ConeGeometry(Math.min(0.55, width * 0.4), h, 5).translate(0, h * 0.48, z),
          i % 3 === 0 ? '#ffe878' : i % 2 ? '#ff6a18' : '#e02408',
        );
      }
      this.add(anchor, g.build(), 0.72 / speed, (m, t, e) => {
        m.rotation.set(0, yaw, 0);
        m.position.y = anchor.y + 0.04;
        m.scale.set(1, 0.15 + 1.15 * e - 0.35 * t * t, 1);
      });
      this.wave(anchor, '#ff5a14', Math.min(4.2, len * 0.35), 0.55 / speed);
    } else {
      const r = typeof toOrRadius === 'number' ? Math.max(1.2, toOrRadius) : Math.max(1.2, from.distanceTo(toOrRadius));
      anchor.copy(from);
      const count = 24;
      for (let i = 0; i < count; i++) {
        const a = (i * TAU) / count;
        const h = 2.6 + 0.9 * Math.sin(i * 2.1);
        g.piece(
          new THREE.ConeGeometry(0.42, h, 5).translate(Math.cos(a) * r, h * 0.48, Math.sin(a) * r),
          i % 3 === 0 ? '#ffe878' : i % 2 ? '#ff6a18' : '#e02408',
        );
      }
      this.add(anchor, g.build(), 0.74 / speed, (m, t, e) => {
        m.rotation.set(0, t * 0.4, 0);
        m.position.y = anchor.y + 0.04;
        m.scale.set(1, 0.15 + 1.15 * e - 0.35 * t * t, 1);
      });
      this.wave(anchor, '#ff5a14', r * 1.12, 0.62 / speed);
    }
  }

  /** Ice Storm: falling jagged hail icicles streaking down from sky + frosty shatter shockwaves. */
  iceStorm(at: THREE.Vector3, radius = 6, speed = 1) {
    const icicles = new SpellGeometry();
    const count = 28;
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996;
      const r = radius * 0.88 * Math.sqrt((i + 0.5) / count);
      const yOffset = (i * 1.73) % 4.5;
      const len = 0.85 + 0.55 * ((i * 0.37) % 1);
      icicles.piece(
        new THREE.ConeGeometry(0.11, len, 4)
          .rotateX(Math.PI + 0.12)
          .translate(Math.cos(a) * r, yOffset, Math.sin(a) * r),
        i % 3 === 0 ? '#ffffff' : i % 2 ? '#b4f0ff' : '#5ac4ff',
      );
    }
    this.add(at, icicles.build(), 0.68 / speed, (m, t) => {
      m.rotation.set(0, 0, 0);
      m.position.set(at.x, at.y + 10.5 * (1 - t * t), at.z);
      m.material.opacity = Math.min(1, t * 4) * (1 - Math.max(0, (t - 0.72) / 0.28));
    });
    this.wave(at, '#9ce8ff', radius * 1.02, 0.56 / speed);
    this.wave(at.clone().setY(at.y + 0.08), '#ffffff', radius * 0.72, 0.68 / speed);
    this.shards(at, Math.min(radius * 0.85, 4.5), '#8ce4ff', speed);
  }

  /** Vitriolic Sphere splash: bubbling caustic emerald-lime acid nova dome + sizzle rings. */
  vitriolicSplash(at: THREE.Vector3, radius = 6, speed = 1) {
    this.wave(at, '#b8ff38', radius * 1.05, 0.58 / speed);
    this.wave(at.clone().setY(at.y + 0.05), '#3ae062', radius * 0.78, 0.7 / speed);
    const sphere = this.sphereGeometry();
    const domeMat = this.add(
      at,
      sphere,
      0.56 / speed,
      (m, t, e) => {
        m.rotation.set(0, t * 1.4, 0);
        m.position.y = at.y + 0.2;
        m.scale.set(radius * (0.14 + 0.82 * e), radius * 0.38 * (0.2 + 0.8 * e), radius * (0.14 + 0.82 * e));
        m.material.color.set('#a8ff34');
        m.material.opacity = 0.42 * (1 - t * t);
      },
      false,
      true,
    );
    domeMat.side = THREE.FrontSide;
    const mat = this.add(at, shower(Math.min(radius, 5.5), 'acid'), 0.74 / speed, (m, t, e) => {
      m.rotation.set(0, t * 0.8, 0);
      m.position.y = at.y + 0.1 + 1.2 * Math.sin(t * Math.PI);
      m.scale.set(e, 0.3 + 1.1 * Math.sin(t * Math.PI), e);
    });
    mat.blending = THREE.NormalBlending;
  }

  /** Blight: dark necrotic tendrils writhing upward from target + emerald-black wither burst. */
  blightWither(at: THREE.Vector3, speed = 1) {
    this.wave(at, '#52e078', 1.65, 0.52 / speed);
    const tendrils = new SpellGeometry();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      let prev = new THREE.Vector3(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55);
      for (let s = 1; s <= 6; s++) {
        const u = s / 6;
        const r = 0.55 * (1 - 0.45 * u);
        const ang = a + u * 1.45;
        const p = new THREE.Vector3(Math.cos(ang) * r, u * 1.85, Math.sin(ang) * r);
        tendrils.stroke(prev, p, 0.055 * (1 - 0.5 * u), s % 2 ? '#1e4228' : '#74ff98');
        prev = p;
      }
    }
    this.add(at, tendrils.build(), 0.64 / speed, (m, t, e) => {
      m.rotation.set(0, t * 1.8, 0);
      m.position.y = at.y;
      m.scale.set(1.25 - 0.35 * e, 0.15 + 0.95 * e, 1.25 - 0.35 * e);
    });
    this.shards(at, 1.35, '#4ee07a', speed);
  }

  /** Psychic Lance: razor-sharp luminous violet crystalline lance beam + mental shatter rings. */
  psychicLance(from: THREE.Vector3, to: THREE.Vector3, speed = 1) {
    const delta = to.clone().sub(from);
    const dist = delta.length();
    if (dist > 0.05) {
      const g = new SpellGeometry();
      const origin = new THREE.Vector3();
      g.stroke(origin, delta, 0.055, '#ffffff');
      g.stroke(origin, delta, 0.145, '#c65cff');
      const dir = delta.clone().normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      if (perp.lengthSq() < 1e-4) perp.set(1, 0, 0);
      else perp.normalize();
      const up = perp.clone().cross(dir);
      const rings = Math.min(10, Math.max(3, Math.floor(dist / 1.4)));
      for (let i = 1; i <= rings; i++) {
        const p = delta.clone().multiplyScalar(i / (rings + 1));
        const r = 0.28 + 0.08 * (i % 2);
        for (let k = 0; k < 4; k++) {
          const a0 = (k * TAU) / 4;
          const a1 = ((k + 1) * TAU) / 4;
          const v0 = p
            .clone()
            .addScaledVector(perp, Math.cos(a0) * r)
            .addScaledVector(up, Math.sin(a0) * r);
          const v1 = p
            .clone()
            .addScaledVector(perp, Math.cos(a1) * r)
            .addScaledVector(up, Math.sin(a1) * r);
          g.stroke(v0, v1, 0.025, '#f2b4ff');
        }
      }
      this.add(from, g.build(), 0.5 / speed, (m, t, e) => {
        m.rotation.set(0, 0, 0);
        m.material.opacity = (1 - t * t) * (0.88 + 0.12 * Math.sin(t * 28));
        m.scale.setScalar(0.95 + 0.08 * e);
      });
    }
    this.wave(to, '#e474ff', 1.65, 0.42 / speed, true);
    this.wave(to, '#ffffff', 1.1, 0.3 / speed, true);
    this.shards(to.clone().setY(to.y - 0.3), 1.35, '#df78ff', speed);
  }

  /** Banishment: shattering golden-violet dimensional fracture rift (implosion or return tear). */
  banishmentRift(at: THREE.Vector3, returning = false, speed = 1) {
    this.wave(at, '#ffd86b', 1.8, 0.5 / speed, true);
    this.wave(at, '#9848ff', 2.2, 0.62 / speed, true);
    const rift = new Glyph();
    rift.strip(8, '#ffe688', '#ffffff', (u) => [0.1, Math.round(u * 8) % 2 ? 0.42 : 1.3]);
    for (let i = 0; i < 6; i++) {
      rift.strip(4, '#8a3cff', '#ffd878', (u) => [0.55, 0.95 + 0.35 * Math.sin(Math.PI * u)], (i * TAU) / 6, 0.32);
    }
    this.add(
      at,
      rift.geometry(),
      0.58 / speed,
      (m, t, e) => {
        m.rotateZ((returning ? -1 : 1) * t * 3.8);
        const s = returning ? 0.25 + 1.15 * e : 1.35 * (1 - 0.85 * e);
        m.scale.setScalar(Math.max(0.05, s));
      },
      true,
    );
    this.shards(at.clone().setY(Math.max(0.1, at.y - 0.5)), 1.5, returning ? '#ffe280' : '#a858ff', speed);
  }

  /** Teleport portal burst for Dimension Door, Shadow Step, Trickster's Transposition, Misty Escape, Fey Step. */
  portalBlink(
    at: THREE.Vector3,
    style: 'arcane' | 'shadow' | 'fey' | 'trickster' = 'arcane',
    arrival = false,
    speed = 1,
  ) {
    const primary =
      style === 'shadow' ? '#4a1c78' : style === 'fey' ? '#7ef0ff' : style === 'trickster' ? '#ffd966' : '#a464ff';
    const secondary =
      style === 'shadow' ? '#140622' : style === 'fey' ? '#d888ff' : style === 'trickster' ? '#d470ff' : '#ffe278';
    this.wave(at, primary, 1.55, 0.46 / speed);
    if (style === 'arcane') {
      // Shimmering arched doorway portal frame
      const g = new SpellGeometry();
      const steps = 16;
      let prev = new THREE.Vector3(-0.62, 0.04, 0);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        let x: number;
        let y: number;
        if (u < 0.25) {
          x = -0.62;
          y = 0.04 + (u / 0.25) * 1.45;
        } else if (u <= 0.75) {
          const a = Math.PI - ((u - 0.25) / 0.5) * Math.PI;
          x = Math.cos(a) * 0.62;
          y = 1.49 + Math.sin(a) * 0.62;
        } else {
          x = 0.62;
          y = 1.49 * (1 - (u - 0.75) / 0.25) + 0.04;
        }
        const p = new THREE.Vector3(x, y, 0);
        if (i > 0) {
          g.stroke(prev, p, 0.055, i % 2 ? '#ffe488' : '#b46eff');
        }
        prev = p;
      }
      this.add(at, g.build(), 0.62 / speed, (m, t, e) => {
        m.rotation.set(0, arrival ? -t * 0.5 : t * 0.5, 0);
        m.position.y = at.y;
        const sc = arrival ? 0.35 + 0.75 * e : 1.05 - 0.35 * t;
        m.scale.set(sc, sc, sc);
      });
    } else {
      const swirl = new Glyph();
      for (const a of [0, Math.PI]) swirl.strip(24, primary, secondary, (u) => [0.72, 1 - 0.12 * u], a, 2.6);
      this.add(at, swirl.geometry(), 0.52 / speed, (m, t, e) => {
        m.rotation.set(-Math.PI / 2, 0, (arrival ? -1 : 1) * t * 7.5);
        m.position.y = at.y + 0.1 + t * 1.35;
        m.scale.setScalar(0.45 + 0.85 * e);
      });
    }
    this.shards(at, 1.15, primary, speed);
  }

  /** Polymorph metamorphosis double-helix emerald-gold transformation spiral. */
  polymorphSpiral(feet: THREE.Vector3, speed = 1) {
    this.wave(feet, '#5cf290', 2.0, 0.56 / speed);
    this.wave(feet.clone().setY(feet.y + 0.08), '#ffe474', 1.45, 0.44 / speed);
    const helix = new SpellGeometry();
    for (let strand = 0; strand < 2; strand++) {
      let prev = new THREE.Vector3(Math.cos(strand * Math.PI) * 0.68, 0.08, Math.sin(strand * Math.PI) * 0.68);
      for (let s = 1; s <= 18; s++) {
        const u = s / 18;
        const a = strand * Math.PI + u * TAU * 1.85;
        const r = 0.68 * (1 - 0.32 * u) + 0.14 * Math.sin(u * Math.PI);
        const p = new THREE.Vector3(Math.cos(a) * r, 0.08 + u * 2.1, Math.sin(a) * r);
        helix.stroke(prev, p, 0.048 * (1 - 0.3 * u), strand === 0 ? '#5cf28c' : '#ffe474');
        prev = p;
      }
    }
    this.add(feet, helix.build(), 0.68 / speed, (m, t, e) => {
      m.rotation.set(0, t * 4.5, 0);
      m.position.y = feet.y;
      m.scale.set(0.6 + 0.6 * e, 0.25 + 0.9 * e, 0.6 + 0.6 * e);
    });
  }

  /** Enchantment & Illusion mind bursts: confusion, compulsion, charmMonster, dominateBeast, phantasmalKiller. */
  mindEffect(
    kind: 'confusion' | 'compulsion' | 'charm' | 'dominate' | 'nightmare',
    at: THREE.Vector3,
    radius = 2.4,
    speed = 1,
  ) {
    if (kind === 'confusion') {
      this.wave(at, '#c662ff', radius, 0.64 / speed);
      for (let i = 0; i < 3; i++) {
        const g = new Glyph();
        g.strip(40, i % 2 ? '#ffba42' : '#d26eff', '#fff0b8', (u) => [0.78 + 0.1 * Math.sin(u * TAU * 5), 1]);
        this.add(at, g.geometry(), (0.68 + i * 0.08) / speed, (m, t, e) => {
          m.position.y = at.y + 0.55 + i * 0.36;
          m.rotation.set(-Math.PI / 2 + 0.25 * (i - 1), 0, (i % 2 ? 1 : -1) * t * 4.5);
          m.scale.setScalar(radius * (0.22 + 0.65 * e));
        });
      }
      return;
    }
    if (kind === 'compulsion') {
      for (let i = 0; i < 3; i++) {
        this.wave(
          at.clone().setY(at.y + 0.14 * i),
          i % 2 ? '#ffe074' : '#ff8ec8',
          radius * (0.6 + i * 0.22),
          (0.48 + i * 0.12) / speed,
        );
      }
      return;
    }
    if (kind === 'charm') {
      this.wave(at, '#ff7ec4', Math.min(2.2, radius), 0.5 / speed, true);
      const petals = new Glyph();
      for (let i = 0; i < 6; i++) {
        petals.strip(10, '#ff7ec4', '#ffe89c', (u) => [0.42, 0.72 + 0.35 * Math.sin(Math.PI * u)], (i * TAU) / 6, 0.72);
      }
      this.add(
        at,
        petals.geometry(),
        0.58 / speed,
        (m, t, e) => {
          m.rotateZ(t * 2.2);
          m.scale.setScalar(0.4 + 0.9 * e);
        },
        true,
      );
      return;
    }
    if (kind === 'dominate') {
      this.wave(at, '#d470ff', 1.5, 0.48 / speed, true);
      const crown = new SpellGeometry();
      crown.piece(new THREE.TorusGeometry(0.45, 0.036, 5, 20).rotateX(Math.PI / 2), '#ffe074');
      for (let i = 0; i < 5; i++) {
        const a = (i * TAU) / 5;
        crown.piece(
          new THREE.ConeGeometry(0.07, 0.28, 4).translate(Math.cos(a) * 0.45, 0.14, Math.sin(a) * 0.45),
          '#d878ff',
        );
      }
      this.add(at, crown.build(), 0.62 / speed, (m, t, e) => {
        m.rotation.set(0, t * 2.4, 0);
        m.position.y = at.y + 0.95 - 0.55 * e;
        m.scale.setScalar(0.55 + 0.55 * e);
      });
      return;
    }
    // nightmare (phantasmalKiller): shadowy horned phantom flash
    this.wave(at, '#c82468', 1.6, 0.48 / speed, true);
    const horns = new SpellGeometry();
    for (const s of [-1, 1] as const) {
      let prev = new THREE.Vector3(s * 0.18, 0.1, 0);
      for (let k = 1; k <= 5; k++) {
        const u = k / 5;
        const p = new THREE.Vector3(s * (0.18 + 0.52 * u), 0.1 + 0.65 * u * u, -0.1 * u);
        horns.stroke(prev, p, 0.065 * (1 - 0.55 * u), k % 2 ? '#ff3c78' : '#7424c8');
        prev = p;
      }
    }
    this.add(
      at,
      horns.build(),
      0.56 / speed,
      (m, t, e) => {
        m.scale.setScalar(0.55 + 0.8 * e);
        m.position.y = at.y + 0.15 + 0.25 * t;
      },
      true,
    );
  }

  /** Whipping thorny emerald vine or World Tree root tether (`graspingVine`, `lashGraspingVine`, `branchesOfTheTree`). */
  vineLash(from: THREE.Vector3, to: THREE.Vector3, style: 'vine' | 'roots' = 'vine', speed = 1) {
    const delta = to.clone().sub(from);
    if (delta.lengthSq() < 0.001) return;
    const g = trace(delta, 'thornWhip', style === 'roots' ? '#e8b64c' : '#3ee878', 0);
    const count = g.index?.count ?? 0;
    this.add(from, g, 0.44 / speed, (m, t) => {
      m.rotation.set(0, 0, 0);
      const progress = Math.min(1, t * 2.1);
      g.setDrawRange(0, Math.floor((count * progress) / 3) * 3);
      m.material.opacity = 1 - t ** 4;
    });
    this.wave(to, style === 'roots' ? '#e8b64c' : '#4ee878', 1.3, 0.36 / speed);
  }

  /** Jagged forked lightning bolt from Storm Sphere center directly to target. */
  stormBolt(from: THREE.Vector3, to: THREE.Vector3, speed = 1) {
    const delta = to.clone().sub(from);
    const len = delta.length();
    if (len < 0.05) return;
    const dir = delta.clone().normalize();
    this.lightning(from, dir, len, speed);
    this.wave(to, '#5eeeff', 1.45, 0.36 / speed, true);
    this.shards(to.clone().setY(Math.max(0.1, to.y - 0.3)), 1.2, '#7ef4ff', speed);
  }

  /** Heavy high-tier smites: Staggering Smite (violet-gold psychic radiant) & Eldritch Smite (crimson-black force). */
  heavySmite(feet: THREE.Vector3, style: 'staggering' | 'eldritch' | 'shining' = 'staggering', speed = 1) {
    const primary = style === 'eldritch' ? '#d42868' : style === 'shining' ? '#ffe878' : '#d26cff';
    const secondary = style === 'eldritch' ? '#5e14b8' : '#ffe478';
    this.wave(feet, primary, 2.3, 0.48 / speed);
    this.wave(feet.clone().setY(feet.y + 0.1), secondary, 1.65, 0.38 / speed);
    this.slash(feet.clone().setY(feet.y + 1.0), style === 'eldritch' ? 'force' : 'radiant', speed);
    this.shards(feet, 1.7, primary, speed);
    const col = new THREE.CylinderGeometry(0.72, 0.38, 1, 8, 1, true).translate(0, 0.5, 0);
    this.add(feet, col, 0.48 / speed, (m, t, e) => {
      const w = (1.45 - 0.55 * t) * (1 - t * t * 0.5);
      m.rotation.set(0, e * 2.2, 0);
      m.position.y = feet.y + 0.05;
      m.scale.set(w, 7.5 - 4 * t * t, w);
      m.material.color.set(primary);
      m.material.opacity = 0.72 * (1 - t);
    });
  }

  /** Elemental Burst / Environmental Burst: tri-elemental or chosen elemental nova. */
  environmentalBurst(at: THREE.Vector3, radius = 6, element = 'fire', speed = 1) {
    const mainColor = COLORS[element] ?? '#ff8c38';
    this.wave(at, mainColor, radius * 1.05, 0.55 / speed);
    this.wave(at.clone().setY(at.y + 0.08), '#7de3ff', radius * 0.78, 0.48 / speed);
    this.wave(at.clone().setY(at.y + 0.16), '#ffe474', radius * 0.54, 0.4 / speed);
    const g = new SpellGeometry();
    const cols = [mainColor, '#7de3ff', '#ffe474'];
    for (let i = 0; i < 3; i++) {
      const a0 = (i * TAU) / 3;
      let prev = new THREE.Vector3(Math.cos(a0) * 0.4, 0.2, Math.sin(a0) * 0.4);
      for (let s = 1; s <= 10; s++) {
        const u = s / 10;
        const a = a0 + u * 2.4;
        const r = 0.4 + u * radius * 0.82;
        const p = new THREE.Vector3(Math.cos(a) * r, 0.2 + Math.sin(u * Math.PI) * 1.35, Math.sin(a) * r);
        g.stroke(prev, p, 0.06 * (1 - 0.4 * u), cols[i] as string);
        prev = p;
      }
    }
    this.add(at, g.build(), 0.62 / speed, (m, t, e) => {
      m.rotation.set(0, t * 2.6, 0);
      m.scale.set(0.2 + 0.9 * e, 0.4 + 0.8 * e, 0.2 + 0.9 * e);
    });
    this.shards(at, Math.min(radius * 0.85, 4.2), mainColor, speed);
  }

  /** Projected Ward / Bastion of Law: hexagonal sapphire-gold abjuration barrier (+ optional tether from caster). */
  wardDeflect(
    at: THREE.Vector3,
    from: THREE.Vector3 | null = null,
    style: 'projected' | 'bastion' = 'projected',
    height = 1.7,
    speed = 1,
  ) {
    const color = style === 'bastion' ? '#ffe074' : '#62d4ff';
    const hex = new Glyph();
    hex.strip(6, color, '#ffffff', () => [0.82, 1]);
    hex.strip(6, '#4a8eff', color, () => [0.54, 0.62]);
    this.add(
      at,
      hex.geometry(),
      0.54 / speed,
      (m, t, e) => {
        m.rotateZ(t * 0.8);
        m.scale.setScalar(height * (0.35 + 0.34 * e));
      },
      true,
    );
    this.shield(at, height, speed);
    if (from && from.distanceToSquared(at) > 0.25) {
      const ray = new SpellGeometry();
      ray.stroke(new THREE.Vector3(), at.clone().sub(from), 0.045, color);
      this.add(from, ray.build(), 0.38 / speed, (m, t) => {
        m.rotation.set(0, 0, 0);
        m.material.opacity = 1 - t * t;
      });
    }
  }

  /** Countercharm / Resonant Toll: expanding golden sonic chime resonance rings. */
  sonicChime(at: THREE.Vector3, radius = 2.6, color = '#ffe074', speed = 1) {
    for (let i = 0; i < 3; i++) {
      this.wave(
        at.clone().setY(at.y + 0.16 * i),
        i === 1 ? '#ffffff' : color,
        radius * (0.62 + i * 0.22),
        (0.42 + i * 0.12) / speed,
      );
    }
    const bell = new Glyph();
    bell.strip(36, color, '#ffffff', (u) => [0.85 + 0.08 * Math.sin(u * TAU * 8), 1]);
    this.add(at, bell.geometry(), 0.56 / speed, (m, t, e) => {
      m.position.y = at.y + 0.4 + 0.8 * t;
      m.rotation.z = t * 1.8;
      m.scale.setScalar(0.4 + radius * 0.45 * e);
    });
  }

  /** Wholeness of Body / Aura of Vitality / Vitality Pulse: warm golden-emerald blooming lotus healing pulse. */
  lotusHeal(feet: THREE.Vector3, height = 1.7, speed = 1) {
    this.halo(feet, height, speed);
    this.wave(feet, '#66f298', 1.85, 0.54 / speed);
    const lotus = new Glyph();
    for (let i = 0; i < 8; i++) {
      lotus.strip(10, '#58e88c', '#fff4a8', (u) => [0.35, 0.65 + 0.42 * Math.sin(Math.PI * u)], (i * TAU) / 8, 0.62);
    }
    this.add(feet, lotus.geometry(), 0.64 / speed, (m, t, e) => {
      m.position.y = feet.y + 0.08 + height * 0.65 * t;
      m.rotation.z = t * 1.4;
      m.scale.setScalar(0.45 + 0.95 * e);
    });
  }

  /** Arcane / Fiendish / Celestial / Divination Omen halos (`sorceryIncarnate`, `darkOnesOwnLuck`, `cosmicOmen`, `bendLuck`, `divination`, `arcaneEye`, `locateCreature`). */
  omenHalo(
    feet: THREE.Vector3,
    style: 'sorcery' | 'fiend' | 'cosmic' | 'luck' | 'divination' | 'eye',
    height = 1.7,
    speed = 1,
  ) {
    const [c0, c1] =
      style === 'fiend'
        ? ['#ff3c24', '#ffb844']
        : style === 'cosmic'
          ? ['#76b4ff', '#ffe888']
          : style === 'luck'
            ? ['#ff78e8', '#78f4ff']
            : style === 'sorcery'
              ? ['#df68ff', '#ffe278']
              : ['#ffe478', '#8cf0ff'];
    this.wave(feet, c0, 1.9, 0.5 / speed);
    const sigil = new Glyph();
    sigil.strip(48, c0, c1, () => [0.88, 1]);
    const spokes = style === 'fiend' ? 5 : style === 'cosmic' ? 8 : style === 'eye' ? 4 : 6;
    for (let i = 0; i < spokes; i++) {
      sigil.strip(4, c1, '#ffffff', (u) => [0.38, 0.78 + 0.14 * Math.sin(Math.PI * u)], (i * TAU) / spokes, 0.24);
    }
    this.add(feet, sigil.geometry(), 0.66 / speed, (m, t, e) => {
      m.position.y = feet.y + 0.1 + height * 0.55 * e;
      m.rotation.z = (style === 'fiend' ? -1 : 1) * t * 2.4;
      m.scale.setScalar(0.5 + 0.95 * e);
    });
  }
}
