import type { CompiledMap, MapProp } from '@luprodo/rules';
import * as THREE from 'three';
import type { KitContext } from './buildMap';
import { hash01 } from './kitMapping';
import { type Point, Sculpt, TAU } from './sculpt';

const gold = '#f5c561',
  brass = '#bf7738',
  ivory = '#fff0c1',
  iron = '#393343',
  oak = '#965333',
  walnut = '#512f2d';

function throne(s: Sculpt) {
  for (let i = 0; i < 3; i++) {
    s.box(i === 1 ? brass : '#ecd4aa', 0, 0.055 + i * 0.11, -i * 0.055, 2 - i * 0.23, 0.11, 1.5 - i * 0.19);
  }
  s.box(walnut, 0, 0.49, -0.13, 1.31, 0.32, 1.02);
  s.box(gold, 0, 0.65, -0.12, 1.36, 0.09, 1.08);
  s.relief(
    '#c32446',
    [
      [-0.52, 0.68],
      [0.52, 0.68],
      [0.5, 0.79],
      [0.37, 0.82],
      [-0.37, 0.82],
      [-0.5, 0.79],
    ],
    -0.03,
    0.81,
    0.032,
  );
  // Two inset ogives over the cushion; the shoulders flare into feathered arms.
  for (const [w, h, z, c] of [
    [0.72, 2.27, -0.55, gold],
    [0.6, 2.12, -0.427, '#8e1734'],
  ] as const) {
    const side: [number, number][] = [];
    for (let i = 0; i <= 6; i++) side.push([w * (1 - (i / 6) ** 1.85), h - 0.54 + i * 0.09]);
    s.relief(
      c,
      [
        [-w, 0.66],
        [w, 0.66],
        ...side,
        ...side
          .slice(0, -1)
          .reverse()
          .map(([x, y]): [number, number] => [-x, y]),
      ],
      z,
      0.15,
      0.027,
    );
  }
  for (const k of [-1, 1]) {
    const x = k * 0.74;
    s.drum(brass, x, 1.14, -0.52, 0.099, 0.085, 1.66);
    for (const y of [0.48, 1.92]) s.drum(gold, x, y, -0.52, 0.145, 0.12, 0.17);
    s.gem(gold, x, 2.11, -0.52, 0.125, 0.23, 0.125);
    s.box(brass, k * 0.61, 0.87, 0.02, 0.17, 0.41, 0.81);
    s.box(gold, k * 0.61, 1.08, 0.015, 0.21, 0.115, 0.9);
    s.gem('#ee4756', k * 0.61, 0.92, 0.445, 0.088, 0.12, 0.057);
    for (let i = 0; i < 3; i++)
      s.rod(
        i === 1 ? brass : gold,
        [k * 0.64, 1, -0.28 + i * 0.16],
        [k * (0.95 - i * 0.055), 1.6 - i * 0.185, -0.37 + i * 0.2],
        0.113,
        0.01,
      );
  }
  s.gem(gold, 0, 1.61, -0.3, 0.24, 0.33, 0.06);
  s.gem('#dc3457', 0, 1.61, -0.244, 0.113, 0.2, 0.043);
  s.relief(
    gold,
    [
      [-0.27, 2.09],
      [-0.37, 2.33],
      [-0.12, 2.22],
      [0, 2.4],
      [0.12, 2.22],
      [0.37, 2.33],
      [0.27, 2.09],
    ],
    -0.46,
    0.18,
  );
}

function brazier(s: Sculpt) {
  s.drum(iron, 0, 0.07, 0, 0.36, 0.33, 0.14);
  s.drum(brass, 0, 0.151, 0, 0.3, 0.28, 0.05);
  s.drum(iron, 0, 0.45, 0, 0.17, 0.095, 0.59);
  for (let i = 0; i < 3; i++) {
    const x = Math.cos((i * TAU) / 3),
      z = Math.sin((i * TAU) / 3);
    const knee: Point = [x * 0.115, 0.54, z * 0.115];
    s.rod(iron, [x * 0.26, 0.14, z * 0.26], knee, 0.068, 0.04);
    s.rod(brass, knee, [x * 0.31, 0.91, z * 0.31], 0.045, 0.06);
  }
  s.drum(gold, 0, 0.57, 0, 0.18, 0.18, 0.082);
  s.drum(iron, 0, 0.868, 0, 0.17, 0.39, 0.33, 12);
  s.drum(brass, 0, 1.05, 0, 0.4, 0.4, 0.08, 12);
  s.drum(iron, 0, 1.09, 0, 0.356, 0.35, 0.02, 12);
}

export function forgeFire(kc: KitContext) {
  const s = new Sculpt();
  s.drum('#ff5923', 0, 0, 0, 0.316, 0.291, 0.045, 12);
  for (let i = 0; i < 6; i++) {
    const a = (TAU * i) / 6;
    s.rod(
      i % 2 ? '#ff8b20' : '#ffd451',
      [0.136 * Math.cos(a), 0.019, 0.136 * Math.sin(a)],
      [0.24 * Math.cos(a + 0.46), 0.32 + 0.14 * (i % 3), 0.24 * Math.sin(a + 0.46)],
      0.117,
      0,
    );
  }
  s.rod('#fff6a1', [0, 0.065, 0], [0.09, 0.77, -0.07], 0.176, 0, 8);
  return s.mesh(kc, 'vfx', 'forge:fire', { emissive: '#ff5915', emissiveIntensity: 1.55 });
}

function desk(s: Sculpt) {
  for (const k of [-1, 1]) {
    s.box(walnut, k * 0.58, 0.31, 0, 0.116, 0.62, 0.56);
    s.box(oak, k * 0.58, 0.065, 0, 0.19, 0.13, 0.69);
    s.box(brass, k * 0.58, 0.163, 0, 0.135, 0.066, 0.58);
    s.box(oak, k * 0.58, 0.5, 0, 0.15, 0.15, 0.65);
  }
  s.box(oak, 0, 0.29, -0.15, 1.2, 0.11, 0.08);
  s.box(walnut, 0, 0.535, -0.04, 1.39, 0.14, 0.59);
  s.box(oak, 0, 0.624, 0, 1.5, 0.085, 0.777, 0.155);
  s.box(gold, 0, 0.605, 0.378, 1.44, 0.056, 0.04);
  for (const k of [-1, 1]) {
    s.box('#83304a', k * 0.18, 0.695, -0.022, 0.359, 0.04, 0.47, 0.155);
    s.box(ivory, k * 0.175, 0.742, -0.017, 0.33, 0.057, 0.435, 0.155, k * 0.093);
    for (let i = 0; i < 3; i++)
      s.box('#bc8452', k * 0.177, 0.781 - i * 0.012, -0.1 + i * 0.075, 0.181, 0.009, 0.022, 0.155, k * 0.093);
  }
  s.drum(iron, -0.55, 0.744, -0.14, 0.083, 0.061, 0.118);
  s.drum(gold, -0.55, 0.81, -0.14, 0.047, 0.052, 0.028);
  s.rod(ivory, [0.539, 0.708, 0.218], [0.539, 0.781, -0.248], 0.055);
  s.rod('#a53641', [0.539, 0.735, 0.046], [0.539, 0.747, -0.027], 0.062);
}

function shelf(s: Sculpt) {
  s.box('#432532', 0, 1.06, -0.365, 1.85, 2.06, 0.12);
  for (const k of [-1, 1]) {
    s.box(oak, k * 0.901, 1.06, -0.014, 0.146, 2.07, 0.72);
    s.box(brass, k * 0.901, 1.06, 0.358, 0.048, 2, 0.034);
  }
  const bindings = ['#b63a52', '#447084', '#7c4972', '#c48742', '#345c59', '#454477'];
  for (let j = 0; j < 5; j++) {
    const y = 0.08 + j * 0.4865;
    s.box(walnut, 0, y, 0, 1.99, 0.148, 0.8);
    s.box(brass, 0, y, 0.409, 1.96, 0.035, 0.024);
    if (j === 4) break;
    for (let i = 0; i < 11; i++) {
      const x = -0.74 + i * 0.137 + (i > 5 ? 0.105 : 0);
      const h = 0.216 + 0.1 * hash01(`${i}/${j}`);
      const lean = i === 5 ? -0.37 : i === 6 ? 0.21 : 0;
      const z = 0.059 + 0.035 * (i % 2);
      const c = bindings[(i + j * 2) % bindings.length] as string;
      s.box(c, x, y + 0.074 + h / 2, z, 0.126, h, 0.436, 0, lean);
      if (!lean && i % 3 !== 1) s.box(gold, x, y + 0.074 + h * 0.74, z + 0.222, 0.113, 0.031, 0.019);
    }
  }
  s.box(oak, 0, 2.15, 0, 1.87, 0.1, 0.713);
  s.gem(gold, 0, 2.05, 0.396, 0.148, 0.131, 0.044);
}

function wagon(s: Sculpt, broken: boolean) {
  s.box(walnut, -0.252, 0.49, 0, 1.92, 0.166, 1.12);
  for (const k of [-1, 1]) {
    s.rod(oak, [0.45, 0.48, k * 0.37], [1.25, 0.354, k * 0.321], 0.057, 0.039);
    for (let i = 0; i < 3; i++)
      s.box(i === 1 ? '#bc7743' : oak, -0.25, 0.624 + 0.12 * i, k * 0.507, 1.887, 0.109, 0.089);
    for (const x of [-0.85, 0.342]) {
      const z = 0.638 * k;
      if (broken && k < 0 && x > 0) {
        // Split rim with two spokes left on the axle, below a torn canvas bay.
        s.add(iron, new THREE.TorusGeometry(0.354, 0.051, 5, 9, 3.8).rotateZ(2.4), x, 0.405, z);
        for (const dx of [-0.28, 0.17]) s.rod(oak, [x, 0.405, z], [x + dx, 0.12, z], 0.035);
        continue;
      }
      s.add(iron, new THREE.TorusGeometry(0.354, 0.051, 5, 14), x, 0.405, z);
      s.add(brass, new THREE.TorusGeometry(0.342, 0.026, 5, 14), x, 0.405, z + k * 0.042);
      for (let i = 0; i < 4; i++) {
        const dx = 0.34 * Math.cos((i * TAU) / 8),
          dy = 0.34 * Math.sin((i * TAU) / 8);
        s.rod(oak, [x - dx, 0.405 - dy, z], [x + dx, 0.405 + dy, z], 0.029);
      }
      s.rod(brass, [x, 0.405, k * 0.48], [x, 0.405, k * 0.75], 0.096, 0.075, 8);
    }
  }
  s.box(oak, -1.15, 0.751, 0, 0.084, 0.368, 1.004);
  // Open end faces the shafts; ribs follow the same half vault as the canvas.
  const arch = (x: number, a: number, r: number): Point => [x, 1.161 + r * Math.sin(a), r * Math.cos(a)];
  for (let j = 0; j < 4; j++) {
    const x = -1.145 + j * 0.425;
    for (let i = 0; i < 8; i++)
      s.rod(oak, arch(x, (i * Math.PI) / 8, 0.601), arch(x, ((i + 1) * Math.PI) / 8, 0.601), 0.038);
    for (const k of [-1, 1]) s.rod(walnut, [x, 0.497, k * 0.562], [x, 1.18, k * 0.601], 0.049);
    if (j === 3 || (broken && j === 2)) continue;
    const cloth = j === 1 ? '#e7c491' : '#fff0ce';
    const sail = new THREE.CylinderGeometry(0.586, 0.586, 0.425, 8, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
    s.add(cloth, sail, x + 0.2125, 1.161, 0);
    for (const k of [-1, 1]) s.box(cloth, x + 0.2125, 1.05, k * 0.566, 0.425, 0.228, 0.044);
  }
  s.drum(oak, 0.406, 0.799, 0.212, 0.198, 0.204, 0.459, 10);
  for (const y of [0.665, 0.94]) s.drum(iron, 0.406, y, 0.212, 0.212, 0.212, 0.048, 10);
  s.add('#d7aa69', new THREE.DodecahedronGeometry(0.255).scale(1, 1.21, 0.88), 0.384, 0.816, -0.212);
  s.drum('#dfb573', 0.384, 1.101, -0.212, 0.049, 0.119, 0.13);
}

/** Rings with offset centres, a twisted waist and a broken outline, flat normals between facets. */
function crag(s: Sculpt, c: string, x: number, y: number, z: number, r: number, h: number, turn: number) {
  const g = new THREE.CylinderGeometry(r * 0.56, r, h, 7, 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h + 0.5;
    const a = Math.atan2(p.getX(i), p.getZ(i));
    const m = 1 + 0.101 * Math.sin(a * 3 + turn) + 0.197 * Math.sin(t * Math.PI);
    p.setXYZ(i, p.getX(i) * m + r * t * 0.154, p.getY(i) + p.getZ(i) * t * 0.19, p.getZ(i) * m * 0.91);
  }
  const facets = g.toNonIndexed().rotateY(turn);
  facets.computeVertexNormals();
  g.dispose();
  s.add(c, facets, x, y + h * 0.5, z);
}
function boulder(s: Sculpt) {
  crag(s, '#807887', -0.127, 0, -0.071, 0.682, 1.24, 0.23);
  crag(s, '#b3a99b', 0.335, 0, 0.172, 0.435, 0.817, 2.18);
  crag(s, '#958b89', -0.212, 0, 0.383, 0.413, 0.48, 1.49);
  crag(s, '#556e43', -0.084, 1.146, -0.067, 0.435, 0.169, 0.5);
  crag(s, '#7d9254', -0.132, 1.274, 0.015, 0.271, 0.11, 0.52);
  crag(s, '#677d4a', 0.324, 0.743, 0.167, 0.279, 0.118, 2.2);
}
function tree(s: Sculpt, id: string) {
  const turn = TAU * hash01(id);
  const knee: Point = [-0.12, 0.87, 0.045],
    fork: Point = [0.093, 1.66, -0.02];
  s.rod(walnut, [0, 0, 0], knee, 0.283, 0.182);
  s.rod('#743f2c', knee, fork, 0.194, 0.154);
  s.rod(walnut, fork, [-0.06, 3, 0], 0.15, 0.087);
  for (let i = 0; i < 5; i++) {
    const a = turn + (i * TAU) / 5,
      x = Math.sin(a),
      z = Math.cos(a);
    s.rod(i % 2 ? walnut : oak, [-0.065, 0.51, 0.015], [x * 0.49, 0.04, z * 0.49], 0.129, 0.046);
    const y = 1.97 + ((i * 3) % 5) * 0.19;
    const r = 0.4 + hash01(`${id}:${i}`) * 0.12;
    s.rod(walnut, i === 0 ? knee : fork, [x * 0.39, y, z * 0.39], 0.094, 0.055);
    s.add('#254735', new THREE.DodecahedronGeometry().scale(r, 0.36, r).rotateY(a), x * 0.32, y, z * 0.32);
    s.add(
      i % 2 ? '#456c40' : '#567c43',
      new THREE.DodecahedronGeometry().scale(r, 0.48, r).rotateY(a + 0.48),
      x * 0.35,
      y + 0.19,
      z * 0.35,
    );
  }
  s.add('#53793f', new THREE.DodecahedronGeometry().scale(0.65, 0.61, 0.62).rotateY(turn), 0, 2.89, 0);
  s.add('#799650', new THREE.DodecahedronGeometry().scale(0.51, 0.53, 0.55).rotateY(turn + 0.6), 0.09, 3.28, 0);
}
function banner(s: Sculpt, royal: boolean) {
  const c = royal ? '#b42343' : '#27588a';
  s.rod(gold, [-0.931, 0, 0.067], [0.931, 0, 0.067], 0.055);
  for (const k of [-1, 1]) {
    s.gem(gold, k * 0.954, 0, 0.067, 0.095, 0.144, 0.095);
    s.box(brass, k * 0.497, 0.034, 0.064, 0.125, 0.181, 0.14);
    s.relief(
      c,
      [
        [0, -0.018],
        [0.681 * k, -0.018],
        [0.681 * k, -2.62],
        [0.112 * k, -2.082],
        [0, -2.046],
      ],
      0.068,
      0.064,
    );
    s.relief(
      gold,
      [
        [0.661 * k, -0.068],
        [0.58 * k, -0.068],
        [0.58 * k, -2.409],
        [0.109 * k, -1.977],
        [0.103 * k, -2.082],
        [0.661 * k, -2.598],
      ],
      0.109,
      0.021,
    );
    s.relief(
      royal ? '#831932' : '#1c396b',
      [
        [0.47 * k, -0.026],
        [0.296 * k, -0.026],
        [0.386 * k, -0.71],
      ],
      0.112,
      0.032,
    );
  }
  if (royal) {
    s.relief(
      gold,
      [
        [-0.322, -1.47],
        [-0.452, -0.892],
        [-0.167, -1.14],
        [0, -0.754],
        [0.167, -1.14],
        [0.452, -0.892],
        [0.322, -1.47],
      ],
      0.135,
      0.038,
    );
    s.gem(ivory, 0, -1.225, 0.17, 0.082, 0.107, 0.041);
  } else {
    s.add(gold, new THREE.TorusGeometry(0.299, 0.042, 4, 12), 0, -1.221, 0.133);
    s.gem(ivory, 0, -1.221, 0.158, 0.138, 0.55, 0.055);
    s.gem(gold, 0, -1.219, 0.17, 0.45, 0.085, 0.05);
  }
}

/** All dimensions authored in local metres. Fit the solid, not the flame, to the actual collision box. */
export function arenaProp(kc: KitContext, map: CompiledMap, p: MapProp) {
  const s = new Sculpt();
  switch (p.kind) {
    case 'desk':
      desk(s);
      break;
    case 'bookshelf':
      shelf(s);
      break;
    case 'throne':
      throne(s);
      break;
    case 'wagon':
      wagon(s, p.id === 'wagon_w');
      break;
    case 'tree':
      tree(s, p.id);
      break;
    case 'boulder':
      boulder(s);
      break;
    case 'brazier':
      brazier(s);
      break;
    case 'banner':
    case 'banner_royal':
      banner(s, p.kind === 'banner_royal');
      break;
    default:
      throw new Error(`Unknown sculpture ${p.kind}`);
  }
  const mesh = s.mesh(
    kc,
    p.kind.startsWith('banner') ? 'cloth' : p.kind === 'tree' ? 'foliage' : 'prop',
    `carved:${p.kind}`,
    p.kind === 'wagon' ? { side: THREE.DoubleSide } : {},
  );
  // Standalone banners also need a cutaway if no supporting wall is in the kit.
  if (p.kind === 'banner' || p.kind === 'banner_royal') mesh.userData.occluder = true;
  const bounds = mesh.geometry.boundingBox;
  if (bounds && p.blocks) {
    const { min, max } = p.blocks;
    // Only the crown overhangs the root footprint; keep the trunk centred on its blocker.
    const size = bounds.getSize(new THREE.Vector3());
    if (p.kind === 'tree') size.x = size.z = 1.06;
    mesh.scale.set(max.x - min.x, max.y - min.y, max.z - min.z).divide(size);
    mesh.position
      .copy(bounds.min)
      .multiply(mesh.scale)
      .negate()
      .add(new THREE.Vector3(min.x, min.y - 0.012, min.z));
    if (p.kind === 'tree') {
      mesh.position.x = (min.x + max.x) / 2;
      mesh.position.z = (min.z + max.z) / 2;
    }
  } else if (p.kind.startsWith('banner')) {
    const floor = map.def.brushes.find(
      (b) =>
        b.kind === 'platform' &&
        p.pos.x >= b.min.x &&
        p.pos.x <= b.max.x &&
        p.pos.z >= b.min.z &&
        p.pos.z <= b.max.z &&
        b.max.y > 0,
    );
    if (floor) mesh.scale.y = Math.min(1, (p.pos.y - floor.max.y - 0.15) / 2.62);
  }
  return mesh;
}
