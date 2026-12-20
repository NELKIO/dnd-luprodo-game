import * as THREE from 'three';
import { SpellGeometry, TAU } from './spellGeometry';

const COLORS: Record<string, string> = {
  fire: '#ff8c38',
  cold: '#7de3ff',
  lightning: '#42eaff',
  thunder: '#8faaff',
  radiant: '#ffe478',
  necrotic: '#72e09b',
  force: '#ff7ad9',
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

type Flash = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
type Animate = (mesh: Flash, t: number, ease: number) => void;
interface Layer {
  mesh: Flash;
  age: number;
  duration: number;
  billboard: boolean;
  animate: Animate;
}

export class AnimeCombat {
  readonly vfxGroup = new THREE.Group();
  private active = new Set<Layer>();

  private add(
    at: THREE.Vector3,
    geometry: THREE.BufferGeometry,
    duration: number,
    animate: Animate,
    billboard = false,
  ) {
    const material = new THREE.MeshBasicMaterial({
      vertexColors: geometry.hasAttribute('color'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(at);
    if (billboard) material.depthTest = false;
    if (!billboard) mesh.rotation.x = -Math.PI / 2;
    animate(mesh, 0, 0);
    this.vfxGroup.add(mesh);
    this.active.add({ mesh, duration, age: 0, animate, billboard });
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
    layer.mesh.geometry.dispose();
    layer.mesh.material.dispose();
  }

  dispose() {
    for (const layer of this.active) this.remove(layer);
  }

  slash(at: THREE.Vector3, type: string) {
    const glyph = new Glyph();
    glyph.strip(32, COLORS[type] ?? '#ff365b', '#ffffff', (u) => [1 - 0.21 * Math.sin(Math.PI * u), 1], -1.35, 2.7);
    const geometry = glyph.geometry().translate(-0.74, 0, 0);
    this.add(
      at,
      geometry,
      0.22,
      (m, t, e) => {
        m.rotateZ(-1.25 + 0.95 * e);
        m.position.copy(at);
        m.translateY(e - 0.55);
        m.scale.setScalar(0.7 + 0.55 * e - 0.5 * t * t);
      },
      true,
    );
  }

  crit(at: THREE.Vector3) {
    const glyph = new Glyph();
    glyph.strip(8, '#ffffff', '#ffbc30', (u) => [0, Math.round(u * 8) % 2 ? 0.17 : 1.25]);
    this.add(
      at,
      glyph.geometry(),
      0.38,
      (m, t, e) => {
        m.rotateZ(0.18 + t * 0.25);
        m.scale.setScalar((0.55 + 0.8 * e) * (1 - t * t));
      },
      true,
    );
    this.wave(at, '#ffe478', 1.55, 0.38, true);
  }

  wave(at: THREE.Vector3, color = '#ff6824', radius = 2.6, duration = 0.35, billboard = false) {
    const glyph = new Glyph();
    glyph.strip(48, color, '#fff3a0', () => [0.93, 1]);
    this.add(
      at,
      glyph.geometry(),
      duration,
      (m, t, e) => {
        m.scale.setScalar(0.18 + radius * e);
        m.material.opacity = 1 - t;
        if (!billboard) m.position.y = at.y + 0.06;
      },
      billboard,
    );
  }

  shield(at: THREE.Vector3, height = 1.7) {
    const shell = new THREE.IcosahedronGeometry(1, 1);
    const rim = shell.clone();
    const expand: Animate = (m, _, e) => {
      m.rotation.set(0, e * 0.45, 0);
      m.scale.setScalar(height * (0.39 + 0.28 * e));
    };
    this.add(at, shell, 0.45, (m, t, e) => {
      expand(m, t, e);
      m.material.color.set('#288aff');
      m.material.opacity = 0.15 * (1 - t * t);
    });
    const cyan = new THREE.Color('#62efff');
    this.add(at, rim, 0.45, (m, t, e) => {
      expand(m, t, e);
      m.material.color.set('#ffe478').lerp(cyan, e);
      m.material.opacity = 0.85 * (1 - t * t);
    }).wireframe = true;
  }

  cast(feet: THREE.Vector3, element = 'radiant') {
    const color = COLORS[element] ?? '#ffe478';
    const glyph = new Glyph();
    glyph.strip(64, color, '#ffffff', () => [0.96, 1]);
    glyph.strip(48, color, color, () => [0.75, 0.78]);
    for (let i = 0; i < 24; i++) {
      glyph.strip(2, color, color, (u) => [0.81, u === 0.5 ? 0.94 : 0.85], (i * TAU) / 24, 0.14);
    }
    for (const angle of [0, Math.PI]) glyph.strip(3, color, color, () => [0.65, 0.73], angle);
    this.add(feet, glyph.geometry(), 0.42, (m, t, e) => {
      m.position.y = feet.y + 0.045;
      m.rotation.z = t * 0.9;
      m.scale.setScalar(0.45 + e * 0.65);
    });
  }

  fireball(at: THREE.Vector3, radius: number) {
    this.wave(at, '#ff4714', radius, 0.62);
    // An opaque-hot seed collapses before the red outer shell dissipates.
    for (const core of [false, true]) {
      const sphere = new THREE.IcosahedronGeometry(1, core ? 2 : 1);
      const end = new THREE.Color(core ? '#ffb321' : '#c31a06');
      const mat = this.add(at, sphere, core ? 0.34 : 0.68, (m, t, e) => {
        m.rotation.set(0, e, 0);
        m.position.y = at.y + 0.25 + 0.65 * t;
        m.scale.setScalar(radius * (0.07 + 0.93 * e) * (core ? 0.58 : 1));
        m.material.color.set(core ? '#ffffed' : '#ff790b').lerp(end, t);
        m.material.opacity = (core ? 1 : 0.68) * (1 - t * t);
      });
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
    const facets = new THREE.IcosahedronGeometry(1, 1);
    for (const wire of [false, true]) {
      const mat = this.add(at, wire ? facets.clone() : facets, 0.55, (m, t, e) => {
        m.rotation.set(0, t * 0.6, 0);
        m.scale.setScalar(radius * (0.1 + 0.9 * e));
        m.material.color.set(wire ? '#bcffff' : '#886cff');
        m.material.opacity = (wire ? 0.9 : 0.24) * (1 - t * t);
      });
      mat.wireframe = wire;
    }
    this.shards(at, radius, '#98eaff');
  }

  private shards(at: THREE.Vector3, radius: number, color: string) {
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
    this.add(at, shards.build(), 0.64, (m, t, e) => {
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
}
