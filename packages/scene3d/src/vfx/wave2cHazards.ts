import type { HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import type { BuiltHighHazard } from './highHazards';
import { SpellGeometry, TAU } from './spellGeometry';

const V = THREE.Vector3;
const finite = (n: number | undefined, fallback = 0): number => (n !== undefined && Number.isFinite(n) ? n : fallback);
const extent = (n: number | undefined, fallback: number): number =>
  THREE.MathUtils.clamp(finite(n, fallback), 0.05, 120);

/** Persistent zones for high-level spells and features. */
export const WAVE2C_HAZARDS = new Set([
  'naturesSanctuary',
  'forcecage',
  'forcecageBox',
  'delayedBlastFireball',
  'reverseGravity',
  'mordenkainenSword',
  'conjureCelestial',
  'whirlwind',
]);

export function wave2cSurfaceShape(h: HazardInstance): string {
  if (h.shape) return h.shape;
  if (h.hazard === 'forcecage' || h.hazard === 'forcecageBox') return 'box';
  return 'circle';
}

/** Build unique, NaN-safe, animated 3D persistent zones for Wave 2C VII-circle hazards. */
export function wave2cHazard(h: HazardInstance, disposeGroup: (root: THREE.Group) => void): BuiltHighHazard {
  const kind = h.hazard;
  const shape = wave2cSurfaceShape(h);
  const root = new THREE.Group();
  const center = new V();
  root.name = `vfx:${kind}`;

  const addMesh = (name: string, geometry: THREE.BufferGeometry, color: string, opacity = 1, glow = false) => {
    const m = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color,
        vertexColors: geometry.hasAttribute('color'),
        transparent: opacity < 1 || glow,
        opacity,
        depthWrite: opacity === 1 && !glow,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        toneMapped: false,
        blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    );
    m.name = `${kind}:${name}`;
    root.add(m);
    return m;
  };

  const rim = (color: string, width = 0.035) =>
    addMesh(
      'boundary',
      new THREE.RingGeometry(Math.max(0.1, 1 - width), 1, 48).rotateX(-Math.PI / 2).translate(0, 0.055, 0),
      color,
      0.8,
      true,
    );

  let radius = 1;
  let animate: (time: number) => void = () => {};

  const move = (next: HazardInstance) => {
    const a = next.center;
    center.set(finite(a?.x), finite(a?.y), finite(a?.z));
    root.position.copy(center);
    radius = extent(next.radius, kind === 'forcecageBox' ? 1.5 : 3);
    root.scale.set(radius, 1, radius);
  };
  move(h);

  if (kind === 'forcecage' || kind === 'forcecageBox') {
    const isBox = kind === 'forcecageBox';
    const cageH = isBox ? 3.2 : 4.1;
    const frame = new SpellGeometry();

    // Unit square corners [-1, +1] so root.scale.set(radius, 1, radius) gives exact 2*radius span.
    for (const y of [0.08, cageH]) {
      for (const s of [-1, 1]) {
        frame.stroke(new V(-1, y, s), new V(1, y, s), 0.025, '#8cf4ff');
        frame.stroke(new V(s, y, -1), new V(s, y, 1), 0.025, '#8cf4ff');
      }
    }
    // Corner anchor pillars & top cross-seal
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        frame.stroke(new V(sx, 0.08, sz), new V(sx, cageH, sz), 0.03, '#e8ffff');
        frame.piece(new THREE.OctahedronGeometry(0.055).translate(sx, cageH + 0.06, sz), '#d8b4ff');
      }
    }
    frame.stroke(new V(-1, cageH, -1), new V(1, cageH, 1), 0.015, '#c298ff');
    frame.stroke(new V(1, cageH, -1), new V(-1, cageH, 1), 0.015, '#c298ff');

    if (!isBox) {
      // Ornate translucent arcane bars on all 4 sides
      const bars = 6;
      for (let i = 1; i < bars; i++) {
        const u = -1 + (i / bars) * 2;
        frame.stroke(new V(u, 0.08, -1), new V(u, cageH, -1), 0.016, '#5cd8ff');
        frame.stroke(new V(u, 0.08, 1), new V(u, cageH, 1), 0.016, '#5cd8ff');
        frame.stroke(new V(-1, 0.08, u), new V(-1, cageH, u), 0.016, '#5cd8ff');
        frame.stroke(new V(1, 0.08, u), new V(1, cageH, u), 0.016, '#5cd8ff');
      }
      // Mid-height locking crossbar ring
      for (const s of [-1, 1]) {
        frame.stroke(new V(-1, cageH * 0.5, s), new V(1, cageH * 0.5, s), 0.012, '#a4e8ff');
        frame.stroke(new V(s, cageH * 0.5, -1), new V(s, cageH * 0.5, 1), 0.012, '#a4e8ff');
      }
    }

    const lattice = addMesh('lattice', frame.build(), '#ffffff', isBox ? 0.9 : 0.86, true);

    const wallG = new SpellGeometry();
    for (const s of [-1, 1]) {
      wallG.piece(new THREE.PlaneGeometry(2, cageH).translate(0, cageH * 0.5, s), isBox ? '#3cbaff' : '#64d8ff');
      wallG.piece(
        new THREE.PlaneGeometry(2, cageH).rotateY(Math.PI / 2).translate(s, cageH * 0.5, 0),
        isBox ? '#3cbaff' : '#64d8ff',
      );
    }
    wallG.piece(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2).translate(0, cageH, 0), '#9ef4ff');
    const walls = addMesh('walls', wallG.build(), '#ffffff', isBox ? 0.24 : 0.06, true);

    const floorSeal = addMesh(
      'floor',
      new THREE.RingGeometry(0.86, 1, 4)
        .rotateX(-Math.PI / 2)
        .rotateY(Math.PI / 4)
        .translate(0, 0.06, 0),
      '#78e8ff',
      0.56,
      true,
    );
    animate = (t) => {
      lattice.material.opacity = (isBox ? 0.78 : 0.74) + 0.16 * Math.sin(t * 2.6);
      walls.material.opacity = (isBox ? 0.2 : 0.045) + 0.04 * Math.cos(t * 2.1);
      floorSeal.material.opacity = 0.44 + 0.2 * Math.sin(t * 3.1);
    };
  } else if (kind === 'naturesSanctuary') {
    const vines = new SpellGeometry();
    for (let side = 0; side < 4; side++) {
      const at = (u: number, y: number) => new V(u, y, 1).applyAxisAngle(new V(0, 1, 0), (side * TAU) / 4);
      vines.stroke(at(-1, 0.07), at(1, 0.07), 0.025, '#baff81');
      for (let j = 0; j < 12; j++) {
        const u = (j + 0.5) / 6 - 1;
        const tip = at(u + 0.055, 0.36 + 0.22 * Math.sin(2.4 * j));
        vines.stroke(at(u, 0.07), tip, 0.016, '#59cf58');
        vines.piece(new THREE.OctahedronGeometry(0.055).scale(1, 2.4, 1).translate(tip.x, tip.y, tip.z), '#c3fc85');
      }
    }
    const hedge = addMesh('vines', vines.build(), '#ffffff', 0.9);
    animate = (t) => {
      hedge.scale.y = 1 + 0.12 * Math.sin(2 * t);
    };
  } else if (kind === 'delayedBlastFireball') {
    rim('#ff7218', 0.032);
    const beadG = new SpellGeometry();
    beadG.piece(new THREE.IcosahedronGeometry(0.32, 1), '#fff6b8');
    beadG.piece(new THREE.IcosahedronGeometry(0.42, 0), '#ff6212');
    const bead = addMesh('bead', beadG.build(), '#ffffff', 0.95, true);

    const ringG = new SpellGeometry();
    ringG.piece(new THREE.TorusGeometry(0.68, 0.032, 5, 24).rotateX(Math.PI / 2), '#ffaa28');
    ringG.piece(new THREE.TorusGeometry(0.86, 0.025, 5, 24).rotateY(0.9), '#ff3e10');
    const rings = addMesh('orbit', ringG.build(), '#ffffff', 0.85, true);

    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      const grow = 1 + 0.26 * (0.5 + 0.5 * Math.sin(t * 5.2));
      bead.scale.set(inv * grow, grow, inv * grow);
      bead.position.y = 1.15 + 0.1 * Math.sin(t * 2.8);
      bead.rotation.y = t * 2.4;
      rings.scale.set(inv, 1, inv);
      rings.position.y = 1.15 + 0.1 * Math.sin(t * 2.8);
      rings.rotation.set(t * 1.4, -t * 2.1, t * 0.9);
    };
  } else if (kind === 'reverseGravity') {
    rim('#64d8ff', 0.038);
    addMesh('disc', new THREE.CircleGeometry(0.98, 40).rotateX(-Math.PI / 2).translate(0, 0.04, 0), '#241862', 0.22);

    const helixG = new SpellGeometry();
    for (let i = 0; i < 4; i++) {
      const a0 = (i * TAU) / 4;
      let prev = new V(Math.cos(a0) * 0.86, 0.1, Math.sin(a0) * 0.86);
      for (let s = 1; s <= 18; s++) {
        const u = s / 18;
        const a = a0 + u * TAU * 1.4;
        const rad = 0.86 - 0.18 * u;
        const p = new V(Math.cos(a) * rad, 0.1 + u * 6.8, Math.sin(a) * rad);
        helixG.stroke(prev, p, 0.022, i % 2 ? '#78e6ff' : '#aa72ff');
        prev = p;
      }
    }
    const helix = addMesh('helix', helixG.build(), '#ffffff', 0.62, true);
    const pulseRing = addMesh(
      'pulse',
      new THREE.TorusGeometry(0.92, 0.018, 4, 36).rotateX(Math.PI / 2),
      '#8ae8ff',
      0.56,
      true,
    );

    const count = 36;
    const debGeo = new THREE.DodecahedronGeometry(0.12, 0);
    const debMat = new THREE.MeshBasicMaterial({ color: '#9ed8ff', toneMapped: false });
    const debris = new THREE.InstancedMesh(debGeo, debMat, count);
    debris.frustumCulled = false;
    debris.name = 'reverseGravity:debris';
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      debris.setColorAt(i, col.set(i % 3 === 0 ? '#78e8ff' : i % 2 ? '#a27cff' : '#645c7a'));
    }
    if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
    root.add(debris);

    const pose = new THREE.Object3D();
    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      helix.rotation.y = t * 0.78;
      const liftU = (t * 0.55) % 1;
      pulseRing.position.y = 0.18 + liftU * 6.2;
      pulseRing.material.opacity = 0.58 * (1 - liftU);
      for (let i = 0; i < count; i++) {
        const u = (t * 0.34 + ((i * 0.618) % 1)) % 1;
        const a = i * 2.39996 + t * 0.65;
        const d = 0.84 * Math.sqrt((i + 0.5) / count);
        pose.position.set(Math.cos(a) * d, 0.25 + u * 6.8, Math.sin(a) * d);
        pose.rotation.set(t + i, t * 1.3 + i, 0);
        const s = 0.7 + 0.6 * Math.sin(u * Math.PI);
        pose.scale.set(inv * s, s, inv * s);
        pose.updateMatrix();
        debris.setMatrixAt(i, pose.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;
    };
  } else if (kind === 'mordenkainenSword') {
    rim('#a872ff', 0.055);
    const sg = new SpellGeometry();
    // Pointed blade facing downward slightly like an astral executioner blade
    sg.piece(new THREE.OctahedronGeometry(0.22).scale(0.56, 4.4, 0.14).translate(0, 0.96, 0), '#78d8ff');
    sg.piece(new THREE.OctahedronGeometry(0.15).scale(0.32, 4.0, 0.2).translate(0, 0.96, 0), '#ffffff');
    sg.piece(new THREE.BoxGeometry(0.76, 0.11, 0.16).translate(0, -0.1, 0), '#ffd868');
    sg.piece(new THREE.CylinderGeometry(0.05, 0.06, 0.5, 6).translate(0, -0.4, 0), '#2b1e48');
    sg.piece(new THREE.OctahedronGeometry(0.11).translate(0, -0.7, 0), '#d47cff');
    const sword = addMesh('blade', sg.build(), '#ffffff', 0.94, true);

    const halo = addMesh(
      'sigil',
      new THREE.TorusGeometry(0.68, 0.025, 5, 24).rotateX(Math.PI / 2).translate(0, 0.12, 0),
      '#d896ff',
      0.72,
      true,
    );
    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      sword.scale.set(inv, 1, inv);
      sword.position.y = 1.65 + 0.22 * Math.sin(t * 2.5);
      sword.rotation.set(0.16 * Math.sin(t * 1.4), t * 1.35, Math.PI + 0.08 * Math.cos(t * 2.2));
      halo.scale.set(inv, 1, inv);
      halo.rotation.y = -t * 1.6;
    };
  } else if (kind === 'conjureCelestial') {
    rim('#ffe272', 0.045);
    addMesh(
      'outer',
      new THREE.CylinderGeometry(0.84, 0.98, 8.2, 24, 1, true).translate(0, 4.1, 0),
      '#ffd44e',
      0.18,
      true,
    );
    addMesh(
      'core',
      new THREE.CylinderGeometry(0.36, 0.44, 8.2, 16, 1, true).translate(0, 4.1, 0),
      '#fffde4',
      0.28,
      true,
    );

    const shaftsG = new SpellGeometry();
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16;
      const dist = 0.42 + 0.46 * ((i % 4) / 3);
      shaftsG.piece(
        new THREE.CylinderGeometry(0.026, 0.014, 7.6, 4).translate(Math.cos(a) * dist, 3.8, Math.sin(a) * dist),
        i % 2 ? '#ffe478' : '#ffffff',
      );
    }
    const shafts = addMesh('shafts', shaftsG.build(), '#ffffff', 0.46, true);
    const halo = addMesh(
      'halo',
      new THREE.TorusGeometry(0.92, 0.028, 5, 32).rotateX(Math.PI / 2),
      '#fff4b0',
      0.72,
      true,
    );
    animate = (t) => {
      shafts.rotation.y = t * 0.42;
      shafts.material.opacity = 0.36 + 0.14 * Math.sin(t * 2.8);
      halo.position.y = 0.8 + 3.2 * (0.5 + 0.5 * Math.sin(t * 0.9));
      halo.rotation.z = t * 0.8;
    };
  } else {
    // whirlwind: tapered rotating cyclone funnel + swirling stone debris
    rim('#a8eeff', 0.048);
    const funnelG = new SpellGeometry();
    for (let ring = 0; ring < 8; ring++) {
      const u = ring / 7;
      const rad = THREE.MathUtils.lerp(0.28, 0.96, u);
      const y = 0.24 + u * 5.8;
      funnelG.piece(
        new THREE.TorusGeometry(rad, 0.032 + u * 0.016, 5, 24, Math.PI * 1.45)
          .rotateX(Math.PI / 2)
          .rotateY(ring * 1.15)
          .translate(0, y, 0),
        ring % 2 ? '#e8fbff' : '#6cc8f0',
      );
    }
    const funnel = addMesh('funnel', funnelG.build(), '#ffffff', 0.72, true);
    addMesh(
      'shell',
      new THREE.CylinderGeometry(0.92, 0.28, 6.0, 18, 1, true).translate(0, 3.0, 0),
      '#a8ecff',
      0.16,
      true,
    );

    const count = 36;
    const debGeo = new THREE.DodecahedronGeometry(0.11, 0);
    const debMat = new THREE.MeshBasicMaterial({ color: '#c4e4f2', toneMapped: false });
    const debris = new THREE.InstancedMesh(debGeo, debMat, count);
    debris.frustumCulled = false;
    debris.name = 'whirlwind:debris';
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      debris.setColorAt(i, col.set(i % 3 === 0 ? '#e4faff' : i % 2 ? '#988878' : '#70b8d8'));
    }
    if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
    root.add(debris);

    const pose = new THREE.Object3D();
    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      funnel.rotation.y = t * 5.4;
      for (let i = 0; i < count; i++) {
        const u = (t * 0.45 + ((i * 0.37) % 1)) % 1;
        const rad = THREE.MathUtils.lerp(0.28, 0.96, u);
        const a = t * (4.6 - u * 1.6) + i * 2.39996;
        pose.position.set(Math.cos(a) * rad, 0.22 + u * 5.8, Math.sin(a) * rad);
        pose.rotation.set(t * 2 + i, a, t * 1.7);
        pose.scale.set(inv, 1, inv);
        pose.updateMatrix();
        debris.setMatrixAt(i, pose.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;
    };
  }

  return {
    kind,
    shape,
    mesh: root,
    center,
    move,
    update: (t: number) => animate(finite(t)),
    dispose: () => disposeGroup(root),
  };
}
