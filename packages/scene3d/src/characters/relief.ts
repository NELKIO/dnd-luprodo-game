import * as THREE from 'three';
import { SpellGeometry, TAU } from '../vfx/spellGeometry';
import type { Builder } from './proceduralCreatures';

const V = THREE.Vector3;
const up = new V(0, 1, 0);
export const gem = (x: number, y: number, z = x) => new THREE.OctahedronGeometry().scale(x, y, z);

/** Indexed rings without UV splits: SpellGeometry regenerates normals after baking each pivot. */
function loft(rows: number, sides: number, ring: (row: number, angle: number) => THREE.Vector3) {
  const points: THREE.Vector3[] = [],
    indices: number[] = [];
  // Weld poles instead of wasting a ring of near-coincident vertices and degenerate caps.
  let prev = 0,
    prevPole = false;
  for (let i = 0; i <= rows; i++) {
    const start = points.length;
    const first = ring(i, 0);
    const pole = first.distanceToSquared(ring(i, Math.PI)) < 1e-14;
    points.push(first);
    if (!pole) for (let j = 1; j < sides; j++) points.push(ring(i, (TAU * j) / sides));
    if (i > 0)
      for (let j = 0; j < sides; j++) {
        const next = (j + 1) % sides;
        if (!prevPole) indices.push(prev + j, prev + next, pole ? start : start + j);
        if (!pole) indices.push(prevPole ? prev : prev + next, start + next, start + j);
      }
    if (!pole && (i === 0 || i === rows))
      for (let j = 1; j < sides - 1; j++) {
        if (i === 0) indices.push(0, j + 1, j);
        else indices.push(start, start + j, start + j + 1);
      }
    prev = start;
    prevPole = pole;
  }
  const g = new THREE.BufferGeometry().setFromPoints(points);
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Smooth ellipsoids; reserve the extra latitudes for hero masses. */
export function rock(x: number, y: number, z: number, sides = 8) {
  const rows = sides >= 10 ? 6 : 4;
  return loft(rows, sides, (i, a) => {
    const t = Math.PI * (i / rows - 0.5),
      r = Math.cos(t);
    return new V(x * r * Math.sin(a), y * Math.sin(t), z * r * Math.cos(a));
  });
}

/** Full extents, like BoxGeometry. A rounded, broad-shouldered section for armour, limbs and muzzles. */
export function contour(w: number, h: number, d: number) {
  const profile = [0, 0.77, 1, 0.94, 0.68, 0];
  const levels = [-1, -0.94, -0.49, 0.64, 0.96, 1];
  return loft(5, 8, (i, a) => {
    const r = (profile[i] ?? 1) * 0.5;
    const curve = (x: number) => Math.sign(x) * Math.abs(x) ** 0.58;
    return new V(w * r * curve(Math.sin(a)), h * 0.5 * (levels[i] ?? 0), d * r * curve(Math.cos(a)));
  });
}

/** Parallel-transported cross sections. Radii are keyed to the spline knots, not arc length,
 * so a cuff, knee or horn root stays exactly where it was authored. Ends embed in the next mass. */
export function sweep(points: THREE.Vector3[], radii: number[], steps = 8, sides = 7) {
  const path = new THREE.CatmullRomCurve3(points);
  const tangent = path.getTangent(0);
  const normal = new V(Math.abs(tangent.x) < 0.9 ? 1 : 0, 0, Math.abs(tangent.x) < 0.9 ? 0 : 1);
  const binormal = new V(),
    center = new V();
  let r = 0;
  return loft(steps, sides, (i, a) => {
    if (!a) {
      const t = i / steps,
        k = t * (radii.length - 1),
        j = Math.floor(k);
      r = THREE.MathUtils.lerp(radii[j] ?? 0, radii[j + 1] ?? 0, k - j);
      path.getPoint(t, center);
      path.getTangent(t, tangent);
      binormal.crossVectors(tangent, normal).normalize();
      normal.crossVectors(binormal, tangent);
    }
    return center
      .clone()
      .addScaledVector(normal, r * Math.cos(a))
      .addScaledVector(binormal, r * Math.sin(a));
  });
}

/** A coloured relief per moving pivot. Small primitives are consumed and disposed on insertion. */
export class Relief extends SpellGeometry {
  block(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    const g = Math.min(w, h, d) < 0.08 ? new THREE.BoxGeometry(w, h, d) : contour(w, h, d);
    this.piece(g.translate(x, y, z), color);
  }
  curve(points: THREE.Vector3[], radii: number[], color: string, steps = 8, sides = 7) {
    this.piece(sweep(points, radii, steps, sides), color);
  }
  taper(a: THREE.Vector3, b: THREE.Vector3, base: number, tip: number, color: string) {
    const mid = a.clone().lerp(b, 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize());
    this.piece(
      new THREE.CylinderGeometry(tip, base, a.distanceTo(b), Math.max(base, tip) > 0.3 ? 12 : 7)
        .applyQuaternion(q)
        .translate(mid.x, mid.y, mid.z),
      color,
    );
  }
  dial(radius: number, rim: string, glyph: string, count = 12) {
    this.piece(new THREE.TorusGeometry(radius, 0.022, 4, 36), rim);
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count;
      this.piece(
        gem(i % 3 ? 0.061 : 0.128, 0.032, 0.034)
          .translate(radius, 0, 0)
          .rotateZ(a),
        glyph,
      );
      if (i % 3 === 0) this.piece(new THREE.TorusGeometry(radius + 0.07, 0.012, 4, 6, 0.54).rotateZ(a + 0.1), rim);
    }
  }
}

export function pivot(parent: THREE.Object3D, x: number, y: number, z: number) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

type Finish = 'metal' | 'cloth' | 'stone' | 'character';
export type Mount = (
  parent: THREE.Object3D,
  name: string,
  g: Relief,
  luminous?: boolean,
  finish?: Finish,
) => THREE.Mesh;
export function reliefMount(b: Builder): Mount {
  const materials = new Map<Finish | 'enamel', THREE.Material>();
  return (parent, name, relief, luminous = false, finish = 'character') => {
    const key = luminous ? 'enamel' : finish;
    let mat = materials.get(key);
    if (!mat) {
      // Enamel remains readable even when bloom is disabled in classic mode.
      mat = luminous
        ? b.trackMat(new THREE.MeshBasicMaterial({ vertexColors: true }))
        : b.mat({
            kind: finish,
            color: '#ffffff',
            metalness: finish === 'metal' ? 0.64 : finish === 'character' ? 0.13 : 0,
            roughness: finish === 'metal' ? 0.34 : finish === 'character' ? 0.53 : 0.84,
          });
      mat.vertexColors = true;
      materials.set(key, mat);
    }
    return b.mesh(parent, name, relief.build(), mat, undefined, undefined, !luminous);
  };
}

/** Four cambered sails share the same wrist and finger curves. The trailing edge is
 * scalloped in parameter space so both the piping and the fine veins follow it. */
export function sail(
  side: number,
  span: number,
  height: number,
  bone: string,
  claw: string,
  colors: [string, string],
  vein?: string,
) {
  const frame = new Relief(),
    skin = new Relief(),
    glow = new Relief();
  const point = (x: number, y: number, z: number) => new V(side * x * span, y * height, z * span);
  const wrist = point(0.47, 0.87, -0.04);
  const tips = [
    point(0, 0, 0),
    point(0.17, -0.26, -0.44),
    point(0.52, -0.21, -0.53),
    point(0.84, 0.03, -0.46),
    point(1, 0.56, -0.29),
  ];
  const finger = (j: number, t: number) => {
    const v = wrist.clone().lerp(tips[j] ?? wrist, t);
    const arch = Math.sin(t * Math.PI);
    return v.add(point(j ? 0.04 * arch : -0.035 * arch, j ? 0.09 * arch : -0.036 * arch, j ? 0 : -0.067 * arch));
  };
  const sections = vein ? 5 : 4;
  for (let j = 0; j <= 4; j++) {
    const r = span * (j === 0 ? 0.046 : j === 4 ? 0.029 : 0.021);
    frame.curve(
      Array.from({ length: sections + 1 }, (_, i) => finger(j, i / sections)),
      [r, j ? r * 0.26 : r * 1.72],
      bone,
      sections,
      j ? 5 : 8,
    );
    if (!j) continue;
    const surface = (t: number, u: number) => {
      const fold = Math.sin(Math.PI * u);
      const v = finger(j - 1, t).lerp(finger(j, t), u);
      return v.lerp(wrist, 0.16 * fold * t ** 3).add(point(0, 0, 0.053 * fold * Math.sin(t * Math.PI)));
    };
    const vertices = [wrist],
      indices: number[] = [];
    for (let i = 1; i <= sections; i++) {
      const start = vertices.length;
      for (let k = 0; k <= 4; k++) {
        vertices.push(surface(i / sections, k / 4));
        if (!k) continue;
        const n = start + k;
        if (i === 1) indices.push(0, n - 1, n);
        else indices.push(n - 6, n - 1, n, n - 6, n, n - 5);
      }
      if (vein) {
        const a = surface((i - 1) / sections, 0.5),
          b = surface(i / sections, 0.5);
        glow.stroke(a, b, span * (0.005 - (0.002 * i) / sections), vein);
        if (i === 3) for (const u of [0.25, 0.75]) glow.stroke(a, surface(i / sections, u), span * 0.003, vein);
      }
    }
    if (vein) for (let k = 0; k < 4; k++) glow.stroke(surface(1, k / 4), surface(1, (k + 1) / 4), span * 0.005, vein);
    const patch = new THREE.BufferGeometry().setFromPoints(vertices);
    patch.setIndex(indices);
    skin.piece(patch, j % 2 ? colors[0] : colors[1]);
  }
  frame.curve([wrist, point(0.48, 1, -0.02), point(0.44, 1.08, 0.04)], [0.043 * span, 0.022 * span, 0], claw, 5, 6);
  frame.piece(rock(0.084 * span, 0.075 * span, 0.08 * span), bone);
  return { frame, skin, glow };
}

/** One batch for each side of the rig, plus a shared double-sided sail material. */
export function batWing(
  b: Builder,
  hinge: THREE.Object3D,
  side: number,
  span: number,
  height: number,
  frameMat: THREE.Material,
  membraneMat: THREE.Material,
  name = `wing-mem-${side}`,
) {
  const { frame, skin } = sail(side, span, height, '#ffffff', '#ffcf85', ['#ffffff', '#c195ad']);
  membraneMat.vertexColors = true;
  membraneMat.side = THREE.DoubleSide;
  b.mesh(hinge, `wing-spar-${side}`, frame.build(), frameMat);
  b.mesh(hinge, name, skin.build(), membraneMat, undefined, undefined, false);
}
