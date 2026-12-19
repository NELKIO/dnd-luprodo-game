import * as THREE from 'three';

const COLORS: Record<string, string> = {
  fire: '#ff8c38',
  cold: '#7de3ff',
  lightning: '#b28cff',
  radiant: '#ffe478',
  necrotic: '#72e09b',
  force: '#ff7ad9',
  healing: '#7ef2a6',
  slashing: '#ff365b',
  piercing: '#76deff',
  bludgeoning: '#ffb452',
};
const TAU = Math.PI * 2;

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
