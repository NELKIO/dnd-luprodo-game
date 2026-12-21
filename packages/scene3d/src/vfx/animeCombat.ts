import * as THREE from 'three';
import { SpellGeometry, TAU } from './spellGeometry';
import { corona, grasp, radialBurst, shower, trace } from './spellShapes';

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
  readonly vfxGroup = new THREE.Group();
  private active = new Set<Layer>();
  private sharedSphereGeo: THREE.BufferGeometry | null = null;
  private sharedWaveGeo: THREE.BufferGeometry | null = null;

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
    const tmpScene = new THREE.Scene();
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      forceSinglePass: true,
      toneMapped: false,
      fog: false,
    });
    const probe = new THREE.Mesh(sphere, mat);
    tmpScene.add(probe);
    try {
      renderer.compile(tmpScene, camera);
    } finally {
      tmpScene.remove(probe);
      mat.dispose();
    }
  }

  private add(
    at: THREE.Vector3,
    geometry: THREE.BufferGeometry,
    duration: number,
    animate: Animate,
    billboard = false,
    sharedGeometry = false,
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
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(at);
    if (billboard) material.depthTest = false;
    if (!billboard) mesh.rotation.x = -Math.PI / 2;
    animate(mesh, 0, 0);
    this.vfxGroup.add(mesh);
    this.active.add({ mesh, duration, age: 0, animate, billboard, sharedGeometry });
    return material;
  }

  tick(dt: number, camera?: THREE.Camera) {
    for (const layer of this.active) {
      layer.age += dt;
      if (layer.age >= layer.duration) {
        this.remove(layer);
        continue;
      }
      const t = layer.age / layer.duration;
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

  dispose() {
    for (const layer of this.active) this.remove(layer);
    this.sharedSphereGeo?.dispose();
    this.sharedSphereGeo = null;
    this.sharedWaveGeo?.dispose();
    this.sharedWaveGeo = null;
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

  crit(at: THREE.Vector3, speed = 1) {
    const glyph = new Glyph();
    glyph.strip(8, '#ffffff', '#ffbc30', (u) => [0, Math.round(u * 8) % 2 ? 0.17 : 1.25]);
    for (let i = 0; i < 12; i++)
      glyph.strip(2, '#ffb428', '#fff8d8', (u) => [0.52, u === 0.5 ? 1.18 : 0.52], (i * TAU) / 12, 0.1);
    this.add(
      at,
      glyph.geometry(),
      0.38 / speed,
      (m, t, e) => {
        m.rotateZ(0.18 + t * 0.25);
        m.scale.setScalar((0.55 + 0.8 * e) * (1 - t * t));
      },
      true,
    );
    this.wave(at, '#ffe478', 1.55, 0.38 / speed, true);
  }

  wave(at: THREE.Vector3, color = '#ff6824', radius = 2.6, duration = 0.35, billboard = false) {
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

  shield(at: THREE.Vector3, height = 1.7) {
    const sphere = this.sphereGeometry();
    const expand: Animate = (m, _, e) => {
      m.rotation.set(0, e * 0.45, 0);
      m.scale.setScalar(height * (0.39 + 0.28 * e));
    };
    this.add(
      at,
      sphere,
      0.45,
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
      0.45,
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
    const color = COLORS[element] ?? '#ffe478';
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

  fireball(at: THREE.Vector3, radius: number) {
    this.wave(at, '#ff4714', radius, 0.58);
    const sphere = this.sphereGeometry();
    // An opaque-hot seed collapses before the red outer shell dissipates.
    for (const core of [false, true]) {
      const end = core ? FIREBALL_CORE_END : FIREBALL_OUTER_END;
      const mat = this.add(
        at,
        sphere,
        core ? 0.34 : 0.64,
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

  lightning(from: THREE.Vector3, dir: THREE.Vector3, length: number) {
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    if (side.lengthSq() === 0) side.set(1, 0, 0);
    const up = side.clone().cross(dir);
    const segments = Math.ceil(length / 0.85);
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
        this.add(from, g.build(), 0.46, (m, t) => {
          m.rotation.set(0, 0, 0);
          const active = Math.floor(t * 9) % 2 === phase;
          m.material.opacity = (active ? 1 : 0.09) * (1 - t * t) * alpha;
        });
      }
    }
  }

  shatter(at: THREE.Vector3, radius: number) {
    for (let i = 0; i < 3; i++)
      this.wave(at.clone().setY(at.y + 0.12 * i), '#70ceff', radius - i * 0.24, 0.4 + i * 0.18);
    const facets = this.sphereGeometry();
    for (const wire of [false, true]) {
      const mat = this.add(
        at,
        facets,
        0.55,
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
    this.shards(at, radius, '#98eaff');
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

  counterspell(at: THREE.Vector3) {
    const glyph = new Glyph();
    glyph.strip(6, '#5936ff', '#f4bdff', () => [0.87, 1]);
    for (let i = 0; i < 12; i++)
      glyph.strip(8, '#6441ff', '#eb99ff', (u) => [1.05, 1.14 + 0.2 * Math.sin(Math.PI * u)], (i * TAU) / 12, 0.42);
    this.add(
      at,
      glyph.geometry(),
      0.56,
      (m, t, e) => {
        m.rotateZ(0.7 * e);
        m.scale.setScalar(0.45 + e * 0.84 + 0.6 * t * t);
        m.material.opacity = 1 - t * t;
      },
      true,
    );
    this.shards(at, 1.9, '#a04bff');
  }

  haste(feet: THREE.Vector3) {
    for (let i = 0; i < 3; i++) {
      const slash = new Glyph();
      for (const a of [0, Math.PI]) slash.strip(28, '#ff850b', '#fff8bf', (u) => [1 - 0.18 * u, 1], a, 2.52);
      this.add(feet, slash.geometry(), 0.55 + i * 0.12, (m, t, e) => {
        m.rotation.set(-Math.PI / 2, 0, i * 1.7 + t * 8);
        m.position.y = feet.y + 0.09 + i * 0.35 + t * 1.3;
        m.scale.setScalar(0.55 + 0.58 * e - 0.35 * t * t);
      });
    }
  }

  smite(feet: THREE.Vector3, fire: boolean) {
    const color = fire ? '#ff4612' : '#ffb617';
    this.wave(feet, color, 1.8, 0.46);
    this.shards(feet, 1.45, color);
    for (const core of [false, true]) {
      const column = new THREE.CylinderGeometry(0.62, 0.35, 1, 8, 1, true).translate(0, 0.5, 0);
      this.add(feet, column, core ? 0.31 : 0.54, (m, t, e) => {
        const width = (core ? 0.64 : 1.65) * (1 - t * t);
        m.rotation.set(0, e, 0);
        m.position.y = feet.y + 0.05;
        m.scale.set(width, 8 - 5 * t * t, width);
        m.material.color.set(core ? '#ffffdc' : color);
        m.material.opacity = (core ? 1 : 0.43) * (1 - t);
      });
    }
  }

  halo(feet: THREE.Vector3, height: number) {
    const glyph = new Glyph();
    glyph.strip(48, '#45ec99', '#ffea80', () => [0.88, 1]);
    this.add(feet, glyph.geometry(), 0.45, (m, t, e) => {
      m.position.y = feet.y + 0.08 + height * t;
      m.scale.setScalar(0.42 + 0.24 * e);
      m.material.opacity = 0.82 * (1 - t * t);
    });
  }

  /** Всплеск разбившегося зелья лечения: рубиново-золотое кольцо брызг и изумрудный ореол исцеления. */
  potionSplash(at: THREE.Vector3, radius = 1.6) {
    this.wave(at, '#ff4868', radius * 1.05, 0.5);
    this.wave(at.clone().setY(at.y + 0.04), '#5ef29d', radius * 0.82, 0.62);
    const glyph = new Glyph();
    glyph.strip(48, '#ff5c7a', '#ffe888', () => [0.68, 1]);
    this.add(at, glyph.geometry(), 0.56, (m, t, e) => {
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
  callLightning(at: THREE.Vector3, radius = 1.8) {
    this.wave(at, '#4eeaff', radius * 1.15, 0.48);
    this.shards(at, radius * 0.95, '#6cf4ff');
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
        this.add(at, g.build(), 0.5, (m, t) => {
          m.rotation.set(0, 0, 0);
          const on = Math.floor(t * 10) % 2 === phase;
          m.material.opacity = (on ? 1 : 0.12) * (1 - t * t) * alpha;
        });
      }
    }
  }

  /** Гипнотический узор (Hypnotic Pattern): вращающиеся радужно-призматические кольца в воздухе. */
  hypnoticPattern(at: THREE.Vector3, radius = 3.2) {
    const palette: [string, string][] = [
      ['#ff6be8', '#ffe478'],
      ['#66f0ff', '#c270ff'],
      ['#ffe066', '#ff64a8'],
    ];
    this.wave(at, '#e87aff', radius * 0.9, 0.72);
    for (let i = 0; i < 3; i++) {
      const [c0, c1] = palette[i] as [string, string];
      const glyph = new Glyph();
      glyph.strip(48, c0, c1, (u) => [0.76 + 0.12 * Math.sin(u * TAU * 4), 1]);
      this.add(at, glyph.geometry(), 0.78 + i * 0.1, (m, t, e) => {
        m.position.y = at.y + 1.05 + 0.25 * Math.sin(t * 6 + i);
        m.rotation.set(0.45 + i * 0.8 + t * 2.2, i * 1.1 + t * 2.8, t * 3.1);
        m.scale.setScalar(radius * (0.28 + 0.56 * e) * (1 - 0.18 * t * t));
        m.material.opacity = 0.85 * (1 - t * t);
      });
    }
  }

  /** Голод Хадара (Hunger of Hadar): мрачная сфера пустоты с фиолетово-ледяной решёткой бездны. */
  hungerOfHadar(at: THREE.Vector3, radius = 3.2) {
    this.wave(at, '#7c38e8', radius * 0.95, 0.75);
    const sphere = this.sphereGeometry();
    const voidMat = this.add(
      at,
      sphere,
      0.82,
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
      0.85,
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
  viciousMockery(at: THREE.Vector3) {
    for (let i = 0; i < 2; i++) {
      this.wave(at, i === 0 ? '#ff6ee8' : '#9642ff', 0.95 + i * 0.4, 0.36 + i * 0.12, true);
    }
    this.shards(at.clone().setY(at.y - 0.35), 1.05, '#e878ff');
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
  wildShapeBurst(feet: THREE.Vector3) {
    this.wave(feet, '#5ce67e', 1.9, 0.56);
    for (let i = 0; i < 3; i++) {
      const swirl = new Glyph();
      for (const a of [0, Math.PI]) swirl.strip(24, '#4ee072', '#fff09c', (u) => [1 - 0.2 * u, 1], a, 2.4);
      this.add(feet, swirl.geometry(), 0.52 + i * 0.12, (m, t, e) => {
        m.rotation.set(-Math.PI / 2, 0, i * 2 + t * 7);
        m.position.y = feet.y + 0.1 + i * 0.36 + t * 1.25;
        m.scale.setScalar(0.5 + 0.65 * e - 0.3 * t * t);
      });
    }
  }

  /** Шквал ударов монаха (Flurry of Blows): быстрый золотистый импульс ци. */
  flurryWave(at: THREE.Vector3) {
    this.slash(at, 'bludgeoning');
    this.wave(at, '#ffd978', 1.25, 0.26, true);
  }

  /** Погребальный звон (Toll the Dead): тёмно-зелёные призрачные кольца колокола и некротические осколки. */
  tollBell(at: THREE.Vector3) {
    this.wave(at, '#6cf08a', 1.55, 0.44, true);
    this.wave(at.clone().setY(at.y + 0.12), '#2b7a48', 1.15, 0.56, false);
    const glyph = new Glyph();
    glyph.strip(48, '#286e42', '#9affad', (u) => [0.76 + 0.08 * Math.sin(u * TAU * 6), 1]);
    this.add(at, glyph.geometry(), 0.52, (m, t, e) => {
      m.position.y = at.y + 0.1 + t * 0.55;
      m.rotation.z = -t * 1.6;
      m.scale.setScalar(0.35 + 1.05 * e);
      m.material.opacity = 0.88 * (1 - t * t);
    });
    this.shards(at.clone().setY(at.y - 0.35), 1.1, '#5ae07c');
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
    kind: 'thornWhip' | 'eldritchBlast' | 'chromaticOrb',
    from: THREE.Vector3,
    to: THREE.Vector3,
    duration: number,
    phase = 0,
    element = 'force',
  ) {
    const delta = to.clone().sub(from);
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
  missRing(at: THREE.Vector3, color = '#ffe2a8') {
    this.wave(at, color, 0.88, 0.26, true);
  }
}
