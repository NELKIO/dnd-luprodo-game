import * as THREE from 'three';
import { SpellGeometry, TAU } from './spellGeometry';

// All paths are baked once in local space. Only transforms, opacity and draw ranges change in flight.
const polar = (r: number, a: number, y: number) => new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));
export function corona(radius: number) {
  const g = new SpellGeometry();
  for (let i = 0; i < 60; i++) {
    const node = (n: number) =>
      polar(radius * (0.9 + 0.07 * Math.sin(n * 4.8)), (n * TAU) / 60, 0.28 + 0.18 * Math.cos(2.6 * n));
    g.stroke(node(i), node(i + 1), 0.042, i % 4 ? '#aafcff' : '#478aff');
    if (i % 5 === 1) g.stroke(node(i), polar(radius * 0.68, (i * TAU) / 60, 0.94), 0.026, '#79daff');
  }
  return g.build();
}

export function shower(radius: number, kind: 'leaves' | 'motes' | 'moon' | 'acid' | 'grease' | 'prism') {
  const g = new SpellGeometry();
  const palette = ['#ff56ab', '#ffe561', '#80fff1', '#9d66ff'];
  for (let i = 0; i < 28; i++) {
    const a = 2.4 * i,
      r = radius * (0.43 + 0.54 * ((0.756 * i) % 1)),
      y = 0.1 + ((0.39 * i) % 1.3);
    if (kind === 'acid' || kind === 'grease') {
      const size = 0.049 + 0.09 * ((i * 0.37) % 1);
      g.piece(
        new THREE.IcosahedronGeometry(size).scale(1, 1.3, 1).translate(r, y, 0).rotateY(a),
        kind === 'acid' ? (i % 2 ? '#b4ff24' : '#2bdd55') : '#241937',
      );
      g.piece(
        new THREE.OctahedronGeometry(size * 0.46).translate(r, y + size, 0).rotateY(a),
        kind === 'acid' ? '#faffbb' : '#afbbdc',
      );
    } else {
      const leaf = kind === 'leaves';
      const color = leaf
        ? i % 2
          ? '#36ec87'
          : '#bdff4f'
        : kind === 'moon'
          ? '#cef6ff'
          : kind === 'prism'
            ? (palette[i % 4] as string)
            : i % 2
              ? '#ffcd36'
              : '#fffad3';
      g.piece(
        new THREE.OctahedronGeometry()
          .scale(leaf ? 0.087 : 0.039, leaf ? 0.183 : 0.111, 0.047)
          .rotateZ(leaf ? i : 0)
          .translate(r, y, 0)
          .rotateY(a),
        color,
      );
    }
  }
  return g.build();
}

export function grasp() {
  const g = new SpellGeometry();
  for (let i = -2; i <= 2; i++) {
    const a = 0.9 * i;
    const wrist = polar(0.14, a, -0.86),
      base = polar(0.57, a, -0.39),
      joint = polar(0.62, a, 0.37 - i * i * 0.053),
      tip = polar(0.33, a, joint.y + 0.28);
    g.stroke(wrist, base, 0.092, '#7839ed');
    g.stroke(base, joint, 0.062, '#ba6bff');
    g.stroke(joint, tip, 0.042, '#94faff');
    g.stroke(tip, polar(0.19, a, tip.y - 0.18), 0.025, '#edfaff');
  }
  return g.build();
}

export function radialBurst(kind: 'web' | 'hailOfThorns' | 'entangle', radius: number) {
  const g = new SpellGeometry();
  for (let i = 0; i < 18; i++) {
    const a = (i * TAU) / 18;
    if (kind === 'web') {
      const node = (a: number, r: number) => polar(r * radius, a, 0.11 + 0.9 * (1 - r * r));
      for (let j = 1; j <= 4; j++) {
        const p = node(a, j / 4);
        g.stroke(node(a, (j - 1) / 4), p, 0.027, '#ecffff');
        g.stroke(p, node(a + TAU / 18, j / 4), 0.019, '#a4bcff');
      }
    } else {
      const r = radius * (0.58 + 0.31 * Math.sin(i * 1.94));
      const hail = kind === 'hailOfThorns';
      const h = 0.85 + 0.49 * Math.sin(i * 1.54);
      g.piece(
        new THREE.ConeGeometry(0.117, h, 5)
          .rotateX(hail ? 1.33 : 0.24)
          .translate(0, hail ? 0.74 : h * 0.49, r)
          .rotateY(a),
        i % 3 ? '#19ca71' : '#dbff55',
      );
    }
  }
  return g.build();
}

/** A serrated lash, forked elemental return or a two-tone, split-core eldritch bolt. */
export function trace(
  delta: THREE.Vector3,
  kind: 'thornWhip' | 'eldritchBlast' | 'chromaticOrb',
  color: string,
  phase: number,
) {
  const g = new SpellGeometry();
  // Use a different reference axis when the endpoints are vertically aligned.
  const direction = delta.lengthSq() > 1e-12 ? delta.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const axis = Math.abs(direction.y) > 0.999 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const side = direction.clone().cross(axis).normalize();
  const up = side.clone().cross(direction);
  const vine = kind === 'thornWhip';
  const n = Math.max(16, Math.ceil(delta.length() * 3));
  let prev = new THREE.Vector3();
  const origin = new THREE.Vector3();
  if (kind === 'eldritchBlast') g.stroke(origin, delta, 0.078, '#aa39ff');
  for (let i = 1; i <= n; i++) {
    const u = i / n,
      amp = Math.sin(Math.PI * u);
    const p = delta
      .clone()
      .multiplyScalar(u)
      .addScaledVector(side, amp * (vine ? 0.32 * Math.sin(u * 11) : 0.21 * Math.sin(i * 2.35 + phase)))
      .addScaledVector(up, amp * (vine ? 0.36 : 0.14 * Math.sin(i * 3.47)));
    g.stroke(prev, p, vine ? 0.077 : 0.045, vine ? '#2ac568' : i % 3 ? color : '#f9ffff');
    if (i % 3 === 1)
      g.stroke(
        p,
        p
          .clone()
          .addScaledVector(up, i % 2 ? 0.24 : -0.24)
          .addScaledVector(side, 0.12),
        0.024,
        vine ? '#c6ff43' : color,
      );
    prev = p;
  }
  return g.build();
}
