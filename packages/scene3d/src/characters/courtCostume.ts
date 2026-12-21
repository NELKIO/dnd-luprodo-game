import * as THREE from 'three';
import { type Point, type Sculpt, TAU } from '../sculpt';

const gilt = '#ffcb57';
const ice = '#e1efff';
const ruby = '#c8173e';
const iron = '#202439';

/** A turned lip, cut away at the front for the face. KayKit's eyes end at y=.43. */
export function brim(s: Sculpt, color: string, radius: number, inner: number, height: number, y: number) {
  const g = new THREE.CylinderGeometry(inner, radius, height, 24);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = Math.max(0, p.getZ(i));
    p.setY(i, p.getY(i) + 0.26 * z * z + 0.09 * p.getX(i) ** 2);
  }
  g.computeVertexNormals();
  s.add(color, g, 0, y, -0.035);
}

/** The curve of each feather is continuous from the socket to the trailing tip. */
function plume(s: Sculpt, color: string, x: number, height: number, length: number) {
  const arc = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.98, 0.09),
    new THREE.Vector3(x, height + 0.14, 0.2),
    new THREE.Vector3(x, height + 0.08, -0.48),
    new THREE.Vector3(x * 0.55, height - 0.35, -length),
  );
  const g = new THREE.TubeGeometry(arc, 12, 0.1, 7, false);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = g.getAttribute('uv').getX(i);
    const v = new THREE.Vector3().fromBufferAttribute(p, i).sub(arc.getPointAt(t));
    v.multiplyScalar(0.06 + Math.sin(Math.PI * t) + 0.43 * (1 - t)).add(arc.getPointAt(t));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  s.add(color, g);
}

export function sallet(h: Sculpt, accent = ruby, band = '#384259') {
  // Tail flares behind the neck. The cheek pieces leave a 90° opening at the front.
  h.add(
    '#8599b9',
    new THREE.CylinderGeometry(0.55, 0.63, 0.59, 20, 1, true, 0.8, TAU - 1.6).scale(1, 1, 1.08),
    0,
    0.32,
    -0.025,
  );
  h.add('#cbdcf5', new THREE.SphereGeometry(0.575, 24, 10, 0, TAU, 0, Math.PI / 2).scale(1, 0.83, 1), 0, 0.56, -0.025);
  brim(h, band, 0.66, 0.56, 0.095, 0.51);
  brim(h, gilt, 0.668, 0.56, 0.06, 0.55);
  for (const k of [-1, 1]) {
    h.rod(ice, [k * 0.42, 0.57, 0.39], [k * 0.445, 0.045, 0.435], 0.091, 0.053);
    h.gem(gilt, k * 0.52, 0.43, 0.264, 0.067, 0.084, 0.067);
    for (let i = 1; i <= 3; i++) {
      const a = k * i * 0.56;
      h.add(
        ice,
        new THREE.TorusGeometry(0.574, 0.021, 5, 12, Math.PI / 2).scale(1, 0.83, 1).rotateY(a - Math.PI / 2),
        0,
        0.56,
        -0.025,
      );
    }
    plume(h, ice, 0.132 * k, 1.44, 0.69);
  }
  plume(h, accent, 0, 1.57, 0.86);
  h.drum(gilt, 0, 1.046, 0.085, 0.18, 0.115, 0.18, 12);
  h.gem(gilt, 0, 0.698, 0.557, 0.113, 0.152, 0.05);
  h.gem(accent, 0, 0.694, 0.594, 0.055, 0.095, 0.032);
}

/** Breast flutes and split fauld. The two houses share the same armour smith. */
export function courtPlate(c: Sculpt, king: boolean) {
  const metal = king ? iron : '#b0c5e1';
  const trim = king ? '#7886a3' : ice;
  c.add(metal, new THREE.CylinderGeometry(0.42, 0.355, 0.49, 14).scale(1, 1, 1.03), 0, -0.035, 0);
  for (const k of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      c.rod(
        trim,
        [k * (0.175 + i * 0.085), 0.19, 0.406 - i * 0.077],
        [k * (0.082 + i * 0.078), -0.21, 0.378 - i * 0.041],
        0.032,
        0.016,
        5,
      );
      c.box(metal, k * 0.285, -0.32 - i * 0.105, 0.22, 0.2, 0.14, 0.14, -0.12, k * -0.08);
      c.box(i === 2 ? gilt : trim, k * 0.285, -0.36 - i * 0.105, 0.297, 0.2, 0.024, 0.021, 0, k * -0.08);
    }
    c.add(metal, new THREE.SphereGeometry(0.245, 14, 7, 0, TAU, 0, 1.8).scale(1.12, 1, 1.1), k * 0.45, 0.17, 0);
    c.add(gilt, new THREE.TorusGeometry(0.26, 0.026, 5, 16).rotateX(Math.PI / 2), k * 0.45, 0.144, 0);
    for (let i = -1; i <= 1; i++) c.rod(trim, [k * 0.5, 0.39, i * 0.062], [k * 0.697, 0.18, i * 0.104], 0.026, 0.015);
  }
  if (!king) {
    c.relief(
      ruby,
      [
        [-0.195, 0.21],
        [0.195, 0.21],
        [0.148, -0.28],
        [0.18, -0.615],
        [0, -0.79],
        [-0.18, -0.615],
        [-0.148, -0.28],
      ],
      0.426,
      0.042,
      0.009,
    );
    for (const k of [-1, 1]) {
      c.rod(gilt, [k * 0.17, -0.6, 0.45], [0, -0.764, 0.45], 0.024);
      c.rod(gilt, [k * 0.177, 0.21, 0.45], [k * 0.14, -0.29, 0.45], 0.017);
    }
  } else {
    furMantle(c);
  }
  c.box('#39202e', 0, -0.29, 0.435, 0.42, 0.088, 0.06);
  c.box(gilt, 0, -0.29, 0.47, 0.15, 0.111, 0.03);
}

export function furMantle(c: Sculpt, trim = gilt) {
  // Long, silver-tipped guard hairs over a dark, continuous pelt.
  for (let i = 0; i <= 22; i++) {
    const t = 0.46 + ((TAU - 0.92) * i) / 22,
      x = Math.sin(t),
      z = Math.cos(t);
    const y = 0.295 - 0.125 * z;
    c.gem(i % 2 ? '#6d6671' : '#9e94a0', x * 0.51, y, z * 0.4, 0.21, 0.203, 0.205);
    c.rod(
      i % 3 ? '#d9cabc' : '#b7b6c8',
      [x * 0.53, y + 0.12, z * 0.424],
      [x * 0.77, y - 0.13 - (i % 3) * 0.064, z * 0.587],
      0.122,
      0.006,
      5,
    );
  }
  for (const k of [-1, 1]) c.rod(trim, [k * 0.34, 0.125, 0.415], [0, -0.115, 0.455], 0.029);
}

export function blackCrown(h: Sculpt, metal = iron, jewel = ruby) {
  h.drum(metal, 0, 0.804, -0.04, 0.584, 0.584, 0.187, 18);
  for (const y of [0.728, 0.889]) h.drum(gilt, 0, y, -0.04, 0.595, 0.595, 0.038, 18);
  for (let i = 0; i < 12; i++) {
    const a = (TAU * i) / 12,
      x = Math.sin(a),
      z = Math.cos(a);
    const y = i === 0 ? 1.42 : i % 2 ? 1.065 : 1.27;
    h.rod(metal, [x * 0.54, 0.84, z * 0.54 - 0.04], [x * 0.68, y, z * 0.68 - 0.04], 0.149, 0.005, 4);
    h.rod(gilt, [x * 0.68, 0.88, z * 0.68 - 0.04], [x * 0.68, y, z * 0.68 - 0.04], 0.037, 0.009, 4);
    h.gem(i % 2 ? gilt : jewel, x * 0.592, 0.812, z * 0.592 - 0.04, 0.063, 0.088, 0.035, a);
  }
}

export function eclipseHalo(h: Sculpt) {
  // Tilt both bands together. Even the inner edge clears the hair at brow height.
  for (const r of [0.694, 0.79])
    h.add(
      gilt,
      new THREE.TorusGeometry(r, r < 0.7 ? 0.032 : 0.014, 6, 40).rotateX(Math.PI / 2).rotateX(0.22),
      0,
      0.948,
      -0.04,
    );
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    h.gem(
      i % 3 ? '#c68b38' : '#ffe897',
      0.742 * Math.sin(a),
      0.948 - 0.162 * Math.cos(a),
      0.724 * Math.cos(a) - 0.04,
      0.062,
      i % 3 ? 0.087 : 0.164,
      0.065,
      a,
    );
  }
}

/** Curved, open fan, not a row of spikes. Lower centre clears the nape. */
export function highCollar(c: Sculpt, color: string, edge: string, tall: boolean) {
  const g = new THREE.CylinderGeometry(0.65, 0.39, 1, 20, 1, true, 1.15, TAU - 2.3);
  const p = g.getAttribute('position');
  let last: Point | undefined;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i);
    const y = p.getY(i) > 0 ? (tall ? 0.54 : 0.34) + (tall ? 0.55 : 0.23) * x * x : 0.07;
    const pt: Point = [x, y, z - 0.035];
    p.setXYZ(i, ...pt);
    if (y > 0.1) {
      if (last) c.rod(edge, last, pt, 0.025);
      last = pt;
    }
  }
  g.computeVertexNormals();
  c.add(color, g);
}

export function inquisitorHat(h: Sculpt, band = ruby, visor = true) {
  h.add('#231e30', new THREE.CylinderGeometry(0.55, 0.5, 0.55, 18, 1, true, 0.91, TAU - 1.82), 0, 0.31, -0.025);
  brim(h, '#70788f', 0.912, 0.895, 0.033, 0.55);
  brim(h, iron, 0.922, 0.53, 0.092, 0.594);
  h.drum('#282638', 0, 0.878, -0.04, 0.546, 0.398, 0.52, 18);
  h.drum(band, 0, 0.735, -0.04, 0.548, 0.519, 0.119, 18);
  h.gem(visor ? gilt : ice, 0, 0.79, 0.499, 0.093, 0.14, 0.043);
  if (!visor) return;
  // The silver bevor covers the lower half only, with a bright keel and dark vents.
  h.add('#a8bad4', new THREE.CylinderGeometry(0.558, 0.456, 0.24, 14, 1, true, -1.05, 2.1), 0, 0.14, 0.042);
  for (const k of [-1, 1]) {
    h.rod(ice, [0, 0.246, 0.593], [k * 0.42, 0.271, 0.409], 0.025);
    for (let i = 1; i < 4; i++)
      h.box(iron, k * i * 0.078, 0.147, 0.565 - i * i * 0.005, 0.036, 0.125, 0.047, -0.38, 0.18 * k);
  }
  h.gem(ice, 0, 0.178, 0.592, 0.073, 0.172, 0.052);
}
