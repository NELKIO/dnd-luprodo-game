import type { HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { SpellGeometry, TAU } from './spellGeometry';
import { WAVE2C_HAZARDS, wave2cHazard, wave2cSurfaceShape } from './wave2cHazards';
import { WAVE2D_HAZARDS, wave2dHazard, wave2dSurfaceShape } from './wave2dHazards';

const V = THREE.Vector3;
const finite = (n: number | undefined, fallback = 0): number => (n !== undefined && Number.isFinite(n) ? n : fallback);
const extent = (n: number | undefined, fallback: number): number =>
  THREE.MathUtils.clamp(finite(n, fallback), 0.05, 120);

export const HIGH_HAZARDS = new Set([
  ...WAVE2D_HAZARDS,
  ...WAVE2C_HAZARDS,
  'globeOfInvulnerability',
  'bladeBarrier',
  'wallOfIce',
  'frigidAir',
  'iceCloud',
  'arcaneGate',
  'bonesOfTheEarth',
  'earthRubble',
  'conjureFey',
  'cloudkill',
  'insectPlague',
  'dawn',
  'conjureElemental',
]);

export function surfaceShape(h: HazardInstance): string {
  if (WAVE2D_HAZARDS.has(h.hazard)) return wave2dSurfaceShape(h);
  if (WAVE2C_HAZARDS.has(h.hazard)) return wave2cSurfaceShape(h);
  return (
    h.shape ??
    (['wallOfFire', 'bladeBarrier', 'wallOfStone', 'wallOfIce', 'wallOfForce'].includes(h.hazard) ? 'line' : 'circle')
  );
}

/** Local X follows the wall. A missing end is a single upright panel, never a zero-scale normal matrix. */
export function placePanel(root: THREE.Group, center: THREE.Vector3, h: HazardInstance): void {
  const a = h.center;
  const b = h.end;
  const x = finite(a?.x);
  const y = finite(a?.y);
  const z = finite(a?.z);
  const dx = finite(b?.x, x) - x;
  const dz = finite(b?.z, z) - z;
  center.set(x + dx * 0.5, y, z + dz * 0.5);
  root.position.copy(center);
  root.rotation.set(0, Math.hypot(dx, dz) > 1e-4 ? -Math.atan2(dz, dx) : 0, 0);
  const length = Math.hypot(dx, dz);
  root.scale.set(extent(length > 0.001 ? length : h.radius, 1.5), 1, extent(h.width, 0.3));
}

export interface BuiltHighHazard {
  kind: string;
  shape: string;
  mesh: THREE.Group;
  center: THREE.Vector3;
  move(next: HazardInstance): void;
  update(time: number): void;
  dispose(): void;
}

/** Each zone owns its resources. Batches are static except for the animated instanced layer. */
export function highHazard(h: HazardInstance, disposeGroup: (root: THREE.Group) => void): BuiltHighHazard {
  if (WAVE2D_HAZARDS.has(h.hazard)) return wave2dHazard(h, disposeGroup);
  if (WAVE2C_HAZARDS.has(h.hazard)) return wave2cHazard(h, disposeGroup);
  const kind = h.hazard;
  const shape = surfaceShape(h);
  const isLine = shape === 'line';
  const root = new THREE.Group();
  const center = new V();
  root.name = `vfx:${kind}`;

  const mesh = (name: string, geometry: THREE.BufferGeometry, color: string, opacity = 1, glow = false) => {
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
  const rim = (color: string, width = 0.03) =>
    mesh(
      'boundary',
      new THREE.RingGeometry(Math.max(0.1, 1 - width), 1, 48).rotateX(-Math.PI / 2).translate(0, 0.055, 0),
      color,
      0.78,
      true,
    );

  let radius = 1;
  let pillarHeight = 6;
  let pillarScaleTarget: THREE.Object3D | null = null;
  let animate: (time: number) => void = () => {};

  const move = (next: HazardInstance) => {
    const a = next.center;
    const x = finite(a?.x);
    const y = finite(a?.y);
    const z = finite(a?.z);
    center.set(x, y, z);
    root.position.copy(center);
    radius = extent(next.radius, 1);

    if (isLine && (kind === 'wallOfIce' || kind === 'bladeBarrier' || kind === 'frigidAir' || kind === 'iceCloud')) {
      const resolvedWidth =
        kind === 'frigidAir' || kind === 'iceCloud' ? Math.max(1.2, finite(next.width, 1.5)) : next.width;
      placePanel(root, center, resolvedWidth !== undefined ? { ...next, width: resolvedWidth } : next);
    } else if (kind === 'arcaneGate') {
      root.scale.setScalar(radius);
      const ex = finite(next.end?.x, x);
      const ez = finite(next.end?.z, z);
      const dx = ex - x;
      const dz = ez - z;
      root.rotation.set(0, Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : 0, 0);
    } else if (kind === 'bonesOfTheEarth') {
      pillarHeight = next.end ? THREE.MathUtils.clamp(finite(next.end.y, y + 6) - y, 1.2, 12) : 6;
      root.scale.set(radius, 1, radius);
      if (pillarScaleTarget) pillarScaleTarget.scale.set(1, pillarHeight / 6, 1);
    } else {
      root.scale.set(radius, kind === 'globeOfInvulnerability' ? radius : 1, radius);
    }
  };
  move(h);

  if (kind === 'globeOfInvulnerability') {
    const dome = mesh('dome', new THREE.SphereGeometry(1, 36, 14, 0, TAU, 0, Math.PI / 2), '#379eff', 0.16);
    const lines = new SpellGeometry();
    for (let i = 0; i < 10; i++) {
      const a = (i * TAU) / 10;
      lines.piece(new THREE.TorusGeometry(1, 0.005, 4, 26, Math.PI / 2).rotateY(a), '#8edfff');
      lines.piece(
        new THREE.OctahedronGeometry(0.044).scale(0.7, 1.7, 0.7).translate(0.968, 0.25, 0).rotateY(a),
        '#ffe799',
      );
    }
    for (const y of [0.24, 0.54, 0.8]) {
      lines.piece(
        new THREE.TorusGeometry(Math.sqrt(1 - y * y), 0.0055, 4, 40).rotateX(Math.PI / 2).translate(0, y, 0),
        '#acf7ff',
      );
    }
    rim('#83dfff', 0.035);
    const lattice = mesh('meridians', lines.build(), '#ffffff', 0.68, true);
    animate = (t) => {
      lattice.rotation.y = 0.25 * t;
      lattice.material.opacity = 0.56 + 0.2 * Math.cos(t * 2);
      dome.material.opacity = 0.14 + 0.04 * Math.sin(t * 2.4);
    };
  } else if (kind === 'bladeBarrier') {
    const ring = !isLine;
    const capacity = 72;
    if (ring) {
      rim('#ffcf7e', 0.05);
      mesh('curtain', new THREE.CylinderGeometry(1, 1, 2.7, 40, 1, true).translate(0, 1.35, 0), '#ffe4a4', 0.12, true);
    } else {
      mesh('cut', new THREE.BoxGeometry(1, 0.08, 1).translate(0, 0.07, 0), '#ffdf95', 0.68, true);
      mesh('curtain', new THREE.PlaneGeometry(1, 2.7).translate(0, 1.35, 0), '#ffe4a4', 0.14, true);
    }
    const g = new SpellGeometry();
    g.piece(new THREE.OctahedronGeometry(1).scale(0.14, 1.15, 0.06).translate(0, 0.32, 0), '#a8e0ff');
    g.piece(new THREE.BoxGeometry(0.54, 0.08, 0.08).translate(0, -0.52, 0), '#ffe188');
    g.piece(new THREE.CylinderGeometry(0.055, 0.08, 0.46, 6).translate(0, -0.75, 0), '#f69d43');
    g.piece(new THREE.TorusGeometry(1.06, 0.03, 4, 14, 1.85), '#fff4bf');
    const blades = new THREE.InstancedMesh(
      g.build(),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }),
      capacity,
    );
    blades.frustumCulled = false;
    blades.name = 'bladeBarrier:blades';
    root.add(blades);
    const pose = new THREE.Object3D();
    const inverse = new THREE.Matrix4();
    animate = (t) => {
      const sx = Math.max(0.05, root.scale.x);
      const sz = Math.max(0.05, root.scale.z);
      inverse.makeScale(1 / sx, 1, 1 / sz);
      const count = THREE.MathUtils.clamp(Math.ceil((ring ? radius * TAU : sx) * 1.6), 4, capacity);
      blades.count = count;
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count;
        const a = u * TAU + t * 0.48;
        pose.position.set(
          ring ? radius * Math.cos(a) : (u - 0.5) * sx,
          1.53 + 0.28 * Math.sin(t * 5 + i),
          ring ? radius * Math.sin(a) : 0.18 * Math.cos(t * 6 + i),
        );
        pose.rotation.set(0, ring ? -a - Math.PI / 2 : 0, (i % 2 ? 1 : -1) * t * 5.2 + i, 'YXZ');
        pose.updateMatrix();
        blades.setMatrixAt(i, pose.matrix.premultiply(inverse));
      }
      blades.instanceMatrix.needsUpdate = true;
    };
  } else if (kind === 'wallOfIce') {
    if (isLine) {
      mesh('permafrost', new THREE.BoxGeometry(1, 2.52, 1).translate(0, 1.26, 0), '#498bbd', 1);
      const shards = new SpellGeometry();
      for (let i = 0; i < 8; i++) {
        const x = (i + 0.5) / 8 - 0.5;
        const y = 2.7 + 0.36 * Math.sin(i * 12.98);
        shards.piece(
          new THREE.CylinderGeometry(0.06, 0.1, y, 5).scale(1, 1, 8).translate(x, y / 2, 0),
          i % 2 ? '#92dbff' : '#6dbae4',
        );
        shards.piece(new THREE.ConeGeometry(0.062, 0.66, 5).scale(1, 1, 8).translate(x, y + 0.33, 0), '#d0f9ff');
      }
      mesh('crystals', shards.build(), '#ffffff', 1);
      const glint = mesh('glint', new THREE.BoxGeometry(0.99, 0.08, 1.64), '#beffff', 0.44, true);
      animate = (t) => {
        glint.position.y = 0.12 + 2.32 * (0.5 + 0.5 * Math.sin(t));
      };
    } else {
      // Ring Wall of Ice
      mesh('permafrost', new THREE.CylinderGeometry(1, 1, 2.52, 32, 1, true).translate(0, 1.26, 0), '#498bbd', 1);
      rim('#b4f4ff', 0.06);
      const shards = new SpellGeometry();
      for (let i = 0; i < 18; i++) {
        const a = (i * TAU) / 18;
        const h = 2.6 + 0.45 * Math.sin(i * 3.1);
        shards.piece(
          new THREE.ConeGeometry(0.11, h, 5).translate(Math.cos(a), h * 0.5, Math.sin(a)),
          i % 2 ? '#a8ebff' : '#68b8e6',
        );
      }
      mesh('crystals', shards.build(), '#ffffff', 1);
      const glint = mesh(
        'glint',
        new THREE.TorusGeometry(1.01, 0.025, 4, 36).rotateX(Math.PI / 2),
        '#d8ffff',
        0.52,
        true,
      );
      animate = (t) => {
        glint.position.y = 0.2 + 2.2 * (0.5 + 0.5 * Math.sin(t * 1.1));
      };
    }
  } else if (kind === 'arcaneGate') {
    const portal = mesh('horizon', new THREE.CircleGeometry(0.96, 40), '#24145f', 0.78);
    portal.position.y = 1.05;
    const g = new SpellGeometry();
    for (let i = 0; i < 18; i++) {
      const a = (TAU * i) / 18;
      g.piece(new THREE.TorusGeometry(0.98, 0.044, 5, 6, 0.28).rotateZ(a), i % 2 ? '#6dfeff' : '#b38dff');
      g.piece(new THREE.OctahedronGeometry(0.072).scale(1.7, 0.6, 0.6).translate(0.82, 0, 0).rotateZ(a), '#c4faff');
      g.piece(new THREE.TorusGeometry(0.5 + (i % 3) * 0.1, 0.015, 4, 8, 0.35).rotateZ(a), '#854dff');
    }
    const whirl = mesh('vortex', g.build(), '#ffffff', 0.94, true);
    whirl.position.y = 1.05;
    rim('#855cfa', 0.05);
    animate = (t) => {
      whirl.rotation.z = t * 1.45;
      portal.material.opacity = 0.66 + 0.16 * Math.sin(t * 3);
    };
  } else if (kind === 'bonesOfTheEarth') {
    const g = new SpellGeometry();
    for (let i = 0; i < 6; i++) {
      g.piece(
        new THREE.CylinderGeometry(0.95, 1, 0.97, 7).rotateY(0.12 * i).translate(0, i + 0.48, 0),
        i % 2 ? '#987353' : '#bc9064',
      );
      g.piece(new THREE.CylinderGeometry(0.92, 0.9, 0.09, 7).translate(0, i + 0.98, 0), '#fba332');
    }
    const column = mesh('basalt', g.build(), '#ffffff');
    pillarScaleTarget = column;
    column.scale.set(1, pillarHeight / 6, 1);
    const fissure = rim('#ffcc67', 0.14);
    animate = (t) => {
      fissure.material.opacity = 0.56 + 0.28 * Math.sin(t * 3);
    };
  } else if (kind === 'earthRubble') {
    const g = new SpellGeometry();
    for (let i = 0; i < 16; i++) {
      const a = i * 2.39996;
      const dist = 0.18 + 0.72 * Math.sqrt((i + 0.5) / 16);
      const sx = 0.12 + (i % 3) * 0.07;
      const sy = 0.08 + ((i * 3) % 4) * 0.04;
      g.piece(
        new THREE.DodecahedronGeometry(1, 0)
          .scale(sx, sy, sx * 0.9)
          .rotateY(a)
          .rotateX((i % 5) * 0.2)
          .translate(Math.cos(a) * dist, sy * 0.55, Math.sin(a) * dist),
        i % 3 === 0 ? '#9c8064' : i % 2 ? '#78624d' : '#58483a',
      );
    }
    mesh('debris', g.build(), '#ffffff');
    rim('#c9a476', 0.06);
  } else if (kind === 'dawn') {
    rim('#ffcd56', 0.04);
    const shafts = new SpellGeometry();
    for (let i = 0; i < 21; i++) {
      const a = i * 2.4;
      const r = 0.35 + (0.6 * (i % 5)) / 4;
      shafts.piece(
        new THREE.CylinderGeometry(0.04, 0.013, 8, 5).translate(r, 4, 0).rotateY(a),
        i % 2 ? '#ffd03c' : '#fff9aa',
      );
    }
    mesh('sunlight', new THREE.CylinderGeometry(0.93, 1, 7, 32, 1, true).translate(0, 3.5, 0), '#ffaf1e', 0.14, true);
    const rays = mesh('rays', shafts.build(), '#ffffff', 0.34, true);
    animate = (t) => {
      rays.rotation.y = 0.24 * t;
      rays.material.opacity = 0.28 + 0.08 * Math.sin(t * 3);
    };
  } else if (kind === 'conjureElemental' || kind === 'conjureFey') {
    const fey = kind === 'conjureFey';
    rim(fey ? '#d8a1ff' : '#ffaf42', 0.05);
    const g = new SpellGeometry();
    g.piece(new THREE.OctahedronGeometry(0.46).scale(0.8, 1.65, 0.72), fey ? '#5ea66d' : '#372a3c');
    g.piece(new THREE.IcosahedronGeometry(0.26).translate(0, 0.74, 0), fey ? '#fff5cd' : '#ff5e19');
    for (const s of [-1, 1]) {
      g.piece(
        new THREE.OctahedronGeometry(0.35)
          .scale(0.58, 2, 0.48)
          .rotateZ(-s * 0.88)
          .translate(s * 0.58, 0.44, 0),
        fey ? '#e782ff' : '#ffad31',
      );
      g.piece(new THREE.IcosahedronGeometry(0.18).translate(s * 0.53, -0.2, 0.3), fey ? '#a1ffd3' : '#ff5c13');
      g.piece(new THREE.ConeGeometry(0.083, 0.4, 4).rotateZ(-s * 0.58).translate(s * 0.17, 1, 0), '#fff797');
    }
    const figure = mesh('guardian', g.build(), '#ffffff', 0.92);
    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      figure.scale.set(inv, 1, inv);
      figure.position.y = 1.07 + 0.15 * Math.sin(t * 2);
      figure.rotation.y = 0.45 * Math.sin(t);
    };
  } else {
    // cloudkill, insectPlague, frigidAir, iceCloud (circle OR line!)
    const bugs = kind === 'insectPlague';
    const poison = kind === 'cloudkill';
    if (isLine && !bugs) {
      mesh('strip', new THREE.BoxGeometry(1, 0.06, 1).translate(0, 0.04, 0), '#8ce4ff', 0.45, true);
    } else {
      rim(bugs ? '#ffbf3a' : poison ? '#abcf28' : '#93e7ff', 0.04);
    }
    const g = new SpellGeometry();
    if (bugs) {
      g.piece(new THREE.OctahedronGeometry(0.085).scale(0.57, 0.7, 1.8), '#25160e');
      for (const s of [-1, 1]) {
        g.piece(
          new THREE.OctahedronGeometry(0.073)
            .scale(1.4, 0.28, 0.85)
            .rotateZ(s * 0.6)
            .translate(0.085 * s, 0.05, 0),
          '#ffca50',
        );
      }
    } else {
      g.piece(new THREE.IcosahedronGeometry(1, 1), '#ffffff');
    }
    const count = bugs ? 120 : 28;
    const swarm = new THREE.InstancedMesh(
      g.build(),
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        color: bugs ? '#ffffff' : poison ? '#acc129' : '#a7edff',
        transparent: !bugs,
        opacity: bugs ? 1 : 0.2,
        depthWrite: bugs,
        toneMapped: false,
      }),
      count,
    );
    swarm.frustumCulled = false;
    swarm.name = `${kind}:${bugs ? 'locusts' : 'mist'}`;
    root.add(swarm);
    const pose = new THREE.Object3D();
    animate = (t) => {
      const invR = 1 / Math.max(0.05, radius);
      const sx = Math.max(0.05, root.scale.x);
      const sz = Math.max(0.05, root.scale.z);
      for (let i = 0; i < count; i++) {
        if (isLine && !bugs) {
          const u = (i + 0.5) / count - 0.5;
          const jitterZ = 0.28 * Math.sin(i * 3.7 + t * 0.7);
          const puffY = 0.78 + 0.36 * Math.sin(i * 1.9 + t * 1.8);
          pose.position.set(u + 0.03 * Math.cos(t + i), puffY, jitterZ);
          pose.rotation.set(0, t * 0.3 + i, 0);
          pose.scale.set(0.68 / sx, 0.72 + 0.22 * Math.cos(i + t), 0.72 / sz);
        } else {
          const a = i * 2.4 + t * (bugs ? 1.3 : 0.24) * (1 + (i % 3) * 0.2);
          const d = (bugs ? 0.94 : 0.72) * Math.sqrt((i + 0.5) / count);
          pose.position.set(
            Math.sin(a) * d,
            (bugs ? 1.27 : 0.66) + (bugs ? 0.97 : 0.32) * Math.sin(i + t * (bugs ? 4 : 1.6)),
            Math.cos(a) * d,
          );
          pose.rotation.set(0, a + Math.PI / 2, Math.sin(t * 7 + i));
          if (bugs) pose.scale.set(invR, 1, invR);
          else {
            pose.rotation.z = 0;
            pose.scale.set(0.32, 0.68 + 0.28 * Math.cos(i + t), 0.32);
          }
        }
        pose.updateMatrix();
        swarm.setMatrixAt(i, pose.matrix);
      }
      swarm.instanceMatrix.needsUpdate = true;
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
