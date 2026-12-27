/** Painted stage sets. Local +Z faces the arena. Keep the near rim low: the camera
 * can orbit from any map edge and the skyline must never cross the sight line. */
import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import { academySeal } from './arena';
import { rngFrom, spireBiome } from './kitMapping';
import type { MaterialFactory } from './materials/palette';
import { type Point, Sculpt, TAU } from './sculpt';
import { buildSpireBackdrop } from './spireSetDressing';

export interface Backdrop {
  group: THREE.Group;
  windows: THREE.Mesh;
  setDaylight?(sun: THREE.Color): void;
  dispose(): void;
}

const gold = '#e6ae56',
  amber = '#ffd083',
  slate = '#354269',
  sandstone = '#d7b48e';
const marble = '#cbb5ae',
  garnet = '#a52340',
  ebony = '#291c31';
interface SetPiece {
  stone: Sculpt;
  light: Sculpt;
  w: number;
  d: number;
  random: () => number;
}

/** Work in metres from the middle of each edge, bake the four wings into two draws. */
function perimeter(set: SetPiece, build: (s: Sculpt, l: Sculpt, length: number, side: number) => void) {
  for (let side = 0; side < 4; side++) {
    const yaw = (side * TAU) / 4;
    const s = new Sculpt(),
      l = new Sculpt();
    build(s, l, side % 2 ? set.d : set.w, side);
    const x = (set.w / 2) * (1 - Math.sin(yaw)),
      z = (set.d / 2) * (1 - Math.cos(yaw));
    set.stone.append(s.geometry().rotateY(yaw).translate(x, 0, z));
    set.light.append(l.geometry().rotateY(yaw).translate(x, 0, z));
  }
}

/** Continuous masonry rib, with a higher pointed profile in the library. */
function arch(s: Sculpt, x: number, y: number, z: number, r: number, color: string, pointed = false) {
  const outline: [number, number][] = [];
  for (const outer of [true, false]) {
    for (let j = 0; j <= 12; j++) {
      const a = (Math.PI * (outer ? j : 12 - j)) / 12;
      const dx = Math.cos(a);
      const rise = Math.sin(a) * (pointed ? 1.53 - 0.64 * Math.abs(dx) : 1);
      const radius = r + (outer ? 0.25 : -0.25);
      outline.push([x + radius * dx, y + radius * rise]);
    }
  }
  s.relief(color, outline, z, 0.84);
}

function campus(set: SetPiece) {
  const { w, d, stone, light, random } = set;
  // Lower garden sunk below the ashlar piers. The entry bridge lines up with the south gate.
  stone.box('#788557', w / 2, -7, d / 2, 300, 1, 300);
  stone.box('#99816b', w / 2, -0.6, d / 2, w + 5, 1, d + 5);
  stone.box('#b89773', w / 2, -0.66, -13, 6, 1, 22);
  perimeter(set, (s, l, len, side) => {
    const bays = Math.ceil(len / 6),
      pitch = len / bays;
    for (let i = 0; i < bays; i++) {
      const x = -len / 2 + (i + 0.5) * pitch;
      if (side === 0 && Math.abs(x) < 4) continue;
      s.box('#897061', x, -3.96, -6, pitch, 5.4, 6.6);
      s.box('#87a474', x, -1.16, -6, pitch, 0.26, 6.8);
      if (i % 3 === 1) {
        s.rod('#583947', [x, -1.1, -6], [x + 0.3, 1.3, -6], 0.27, 0.17);
        for (const k of [-1, 0, 1]) {
          s.rod('#583947', [x + 0.1, 0.3, -6], [x + k * 1.35, 1.6, -6], 0.14, 0.05);
          s.add(
            k === 0 ? '#ffc9da' : k < 0 ? '#d975a1' : '#f599b9',
            new THREE.DodecahedronGeometry().scale(1.7, 1.25, 1.73),
            x + k * 1.32,
            k === 0 ? 2.1 : 1.55,
            -6 + k * 0.56,
          );
        }
      } else {
        for (const k of [-1, 1]) {
          const h = 3 + random();
          s.drum('#315454', x + k, -1 + h / 2, -6, 0.74, 0.08, h);
        }
      }
    }
    // The cloister walk rides a continuous viaduct above the ravine.
    const n = Math.ceil((len + 24) / 8),
      width = (len + 24) / n;
    for (let j = 0; j <= n; j++) {
      const x = -len / 2 - 12 + j * width;
      s.box(sandstone, x, -4.85, -14, 1.3, 4, 2.1);
      if (j < n) arch(s, x + width / 2, -2.85, -14, width / 2, sandstone);
      if (j % 2 === 0) {
        s.box(slate, x, 1.84, -14, 0.3, 1.35, 0.3);
        l.box(amber, x, 2.78, -14, 0.55, 0.68, 0.55);
        s.drum(slate, x, 3.32, -14, 0.53, 0, 0.44, 4);
      }
    }
    s.box('#c39870', 0, 1.06, -14, len + 25, 0.89, 2.6);
    s.box(sandstone, 0, 1.72, -13, len + 25, 0.48, 0.35);
    for (const wing of [-1, 0, 1]) {
      const x = wing * 22,
        z = wing === 0 ? -29 : -26,
        y = wing === 0 ? 9.8 : 7.8;
      s.box(sandstone, x, (y - 7) / 2, z, 21, y + 7, 7);
      s.box('#edce9e', x, y, z, 21.6, 0.45, 7.6);
      for (const k of [-1, 1]) {
        s.box(slate, x, y + 1.68, z + k * 1.94, 21.9, 0.39, 5.08, k * 0.655);
        s.box('#e9c79a', x + 9.7 * k, (y - 2) / 2, z + 3.46, 0.8, y + 2, 0.8);
        s.drum(slate, x + 9.7 * k, y + 1.6, z + 3.46, 1, 0, 3.6, 6);
      }
      s.box(gold, x, y + 3.25, z, 22, 0.27, 0.3);
      for (let f = 0; f < 3; f++) {
        const level = y - 2 - 3 * f;
        for (let i = -4; i <= 4; i++) {
          const u = x + i * 2.08;
          s.box(slate, u, level, z + 3.53, 1.14, 2.02, 0.12);
          if (random() < 0.83) {
            for (const k of [-1, 1])
              l.box(f === 2 ? '#e98e55' : amber, u + k * 0.229, level, z + 3.61, 0.38, 1.7, 0.06);
          }
        }
      }
    }
  });
  // An open lantern stage: the bell itself is visible through all four pairs of piers.
  const x = w * 0.78,
    z = d + 48;
  stone.box(sandstone, x, 3.5, z, 6.4, 21, 6.4);
  for (const y of [5, 13.8, 18]) stone.box(gold, x, y, z, 7, 0.52, 7);
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      stone.drum('#f8dfaf', x + a * 2.65, 16, z + b * 2.65, 0.47, 0.41, 4.2);
      stone.drum(slate, x + a * 2.65, 19.5, z + b * 2.65, 0.87, 0, 3.2);
      light.box(amber, x + a * 1.44, 10, z + b * 3.23, 0.74, 4, 0.11);
    }
  stone.drum('#efad42', x, 16.55, z, 1.72, 0.84, 2.63, 12);
  light.drum(amber, x, 15.2, z, 1.92, 1.74, 0.24, 12);
  stone.gem(gold, x, 14.85, z, 0.34, 0.58, 0.34);
  stone.drum(slate, x, 21, z, 4.43, 0.23, 5.8);
  light.gem('#fff1aa', x, 24.38, z, 0.43, 1.15, 0.43);
}

function library(set: SetPiece) {
  const { stone, w, d } = set;
  stone.box('#211d37', w / 2, -13, d / 2, 280, 1, 280);
  const spines = ['#7b3448', '#c67749', '#53416b', '#446280', '#876345'];
  perimeter(set, (s, l, len) => {
    const n = Math.ceil((len + 32) / 9),
      step = (len + 32) / n;
    const edge = -len / 2 - 16;
    s.box('#392639', 0, 1, -29, len + 52, 28, 2);
    for (const y of [-7, -1, 5, 11]) {
      s.box('#654047', 0, y, -25, len + 43, 0.8, 6);
      s.box(gold, 0, y + 0.21, -21.92, len + 43, 0.14, 0.2);
      for (let i = 0; i < n; i++) {
        const x = edge + (i + 0.5) * step;
        s.box('#251931', x, y + 2.9, -27.5, step - 0.3, 5, 1.1);
        for (let j = 0; j < 3; j++) {
          const level = y + 1.15 + j * 1.47;
          for (let k = -3; k <= 3; k++) {
            const color = spines[Math.floor(set.random() * spines.length)] as string;
            s.box(color, x + k * 1.02, level, -26.85, 0.97, 0.76 + set.random() * 0.49, 0.6);
          }
          s.box('#9b6343', x, level - 0.65, -26.61, step - 0.2, 0.16, 0.84);
        }
        l.gem('#ffb15e', x, y + 1.07, -22.4, 0.22, 0.65, 0.22);
      }
    }
    for (let i = 0; i <= n; i++) {
      const x = edge + i * step;
      s.drum('#736582', x, -4.84, -18, 0.98, 0.67, 15.5);
      s.drum(gold, x, 2.84, -18, 1.01, 0.96, 0.37);
      if (i === n) continue;
      const mid = x + step / 2;
      arch(s, mid, 3, -18, step / 2, '#aa8a92', true);
      arch(s, mid, 2.8, -18, step / 2 - 0.52, '#675773', true);
      if (i % 2 === 0) {
        // Hanging orrery: two inclined ecliptics, equator and a luminous captive prism.
        for (const tilt of [0.39, 1.48, 2.51]) {
          s.add(gold, new THREE.TorusGeometry(1.82, 0.083, 5, 24).rotateX(tilt).rotateY(tilt * 0.52), mid, 2.5, -11);
        }
        l.gem('#9ce9ff', mid, 2.5, -11, 0.65, 1.68, 0.65);
        for (const k of [-1, 1]) l.gem(amber, mid + k * 1.7, 1.8, -11, 0.23, 0.7, 0.23);
      }
      // A second nave plunges below the combat floor.
      if (i % 2 !== 0 && Math.abs(mid) < len / 2) {
        s.drum('#433858', mid, -10, -9, 5, 4.9, 0.62, 24);
        l.append(academySeal().scale(2.42, 1, 2.42).translate(mid, -9.62, -9));
      }
    }
  });
}

function palace(set: SetPiece) {
  const { stone, w, d } = set;
  stone.box('#1c1524', w / 2, -8, d / 2, 250, 1, 250);
  perimeter(set, (s, l, len) => {
    const n = Math.ceil((len + 24) / 8),
      step = (len + 24) / n;
    s.box('#431b32', 0, 2.5, -29, len + 54, 22, 2);
    s.box(ebony, 0, -4, -12, len + 16, 6.7, 7);
    s.box(marble, 0, -0.64, -12, len + 16, 0.43, 7.25);
    s.box(gold, 0, 0.54, -8.8, len + 16, 0.21, 0.32);
    for (let j = 0; j <= n; j++) {
      const x = (j - n / 2) * step;
      // Raking buttress under the high cornice, with a second colonnade below it.
      s.box('#765061', x, 1.15, -23, 1.96, 19.4, 2.62, 0.41);
      s.box(marble, x, 10.36, -26, 2.34, 1.83, 4.4);
      s.drum(marble, x, 2.46, -15, 0.86, 0.63, 5.85, 12);
      for (const y of [-0.12, 5.25]) {
        s.drum('#876454', x, y, -15, 1.03, 1.04, 0.6);
        s.drum(gold, x, y + 0.05, -15, 1.11, 1.11, 0.22);
      }
      if (j === n) continue;
      const mid = x + step / 2;
      s.box(garnet, mid, 5, -27.76, 5, 14, 0.37);
      s.box(gold, mid, 12, -27.49, 5.86, 0.3, 0.34);
      for (const k of [-1, 1]) {
        s.box(gold, mid + 2.16 * k, 5, -27.53, 0.18, 13.77, 0.15);
        s.box(gold, mid + 0.57 * k, 5.85, -27.41, 0.28, 2.49, 0.21, 0, -k * 0.5);
      }
      s.gem(gold, mid, 5.96, -27.23, 0.48, 2.25, 0.23);
      s.gem('#fce9b3', mid, 4.81, -27.02, 0.46, 0.67, 0.18);
      for (const k of [-0.38, 0, 0.38]) s.drum('#aa8885', mid + k * step, 0.02, -8.8, 0.16, 0.12, 0.93, 6);
      s.drum(ebony, mid, 0.26, -10, 0.56, 0.3, 1.48);
      s.drum(gold, mid, 1.27, -10, 0.42, 1.05, 0.65);
      for (const k of [-1, 0, 1])
        l.gem(k === 0 ? '#ffeb9b' : '#ff7935', mid + k * 0.4, 1.99, -10, 0.42, k === 0 ? 1.31 : 0.74, 0.43);
    }
    s.box(marble, 0, 5.98, -15, len + 26, 1.04, 2.57);
    s.box(gold, 0, 6.54, -15, len + 26.2, 0.24, 2.75);
  });
}

/** The road occupies actual strips in the rolling heightfield (no coplanar decal). */
function valley({ stone: s, light: l, w, d, random }: SetPiece) {
  // Сплошная тёмно-земляная подложка строго внутри границ арены (верх на y = -0.17 — ниже низа всех плиток пола -0.15):
  // исключает Z-fighting с плитками дороги/луга и просветы неба под картой, но не выступает за периметр над terrain (-0.22).
  s.box('#4e3f32', w / 2, -0.37, d / 2, w - 0.04, 0.4, d - 0.04);
  const outside = (x: number) => Math.max(0, -x, x - w);
  const line = (x: number) => d / 2 + Math.min(outside(x) * 0.22, 9) * Math.sin(outside(x) * 0.103);
  const half = (x: number) => Math.max(1.35, 4 - 0.052 * outside(x));
  const ground = (x: number, z: number) => {
    const distance = Math.max(outside(x), -z, z - d, 0);
    const shoulder = Math.max(0, Math.abs(z - line(x)) - half(x));
    return (
      -0.22 +
      Math.min(distance / 30, 1) *
        (0.96 + Math.min(shoulder * 0.45, 10) * (0.63 + 0.26 * Math.cos(x * 0.12) + 0.23 * Math.sin(z * 0.16)))
    );
  };
  const rows = 14,
    cols = 80;
  const terrain = new THREE.PlaneGeometry(1, 1, cols, 2 * rows + 1);
  const p = terrain.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  const grass = new THREE.Color('#5c7848'),
    wheat = new THREE.Color('#bfa968');
  for (let i = 0; i < p.count; i++) {
    const x = w / 2 + (w / 14) * ((i % (cols + 1)) - cols / 2);
    const row = Math.floor(i / (cols + 1));
    const k = row <= rows ? -1 : 1;
    const t = k < 0 ? rows - row : row - rows - 1;
    const z = line(x) + k * (half(x) + (t <= 7 ? 2 * t : 14 + (t - 7) ** 2 * 2));
    p.setXYZ(i, x, ground(x, z), z);
    const mix = Math.min(1, Math.max(0, random() * 0.45 + 0.2 * Math.sin(z * 0.3)));
    const c = t === 0 ? new THREE.Color('#c38d5c') : grass.clone().lerp(wheat, mix);
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  terrain.setAttribute('color', colors);
  // PlaneGeometry's first edge follows the next row (+Z), then the next column (+X).
  terrain.computeVertexNormals();
  s.append(terrain);
  for (const k of [-1, 1])
    for (const side of [-1, 1]) {
      let last: Point | undefined;
      for (let i = 0; i < 13; i++) {
        const x = (k < 0 ? 0 : w) + k * (1 + 2.65 * i),
          z = line(x) + side * (half(x) + 0.9),
          y = ground(x, z);
        s.box('#754c37', x, y + 0.46, z, 0.25, 1.57, 0.25);
        const post: Point = [x, y + 0.8, z];
        if (last && i % 5 !== 0) s.rod('#a87446', last, post, 0.16, 0.16, 4);
        last = post;
      }
    }
  for (const layer of [0, 1])
    for (let i = 0; i < 24; i++) {
      const a = (TAU * (i + layer * 0.48)) / 24,
        r = 72 + layer * 35 + random() * 9;
      const x = w / 2 + r * Math.cos(a),
        z = d / 2 + r * Math.sin(a),
        h = 16 + layer * 9 + random() * 12;
      s.drum(layer ? '#969cc4' : '#687f9b', x, h / 2 - 7, z, 15 + random() * 9, 1, h, 6);
      if (layer) s.drum('#e7def0', x, h - 8, z, 4.34, 0, 6, 6);
    }
  const tx = w + 22,
    tz = d + 7;
  for (let i = 0; i < 40; i++) {
    const a = random() * TAU,
      r = 33 + random() * 28;
    for (let j = 0; j < 5; j++) {
      const x = w / 2 + r * Math.cos(a) + random() * 7 - 3.5,
        z = d / 2 + r * Math.sin(a) + random() * 7 - 3.5;
      // Leave the orbit corridor clear even at the four map corners.
      if (
        Math.hypot(outside(x), Math.max(-z, z - d, 0)) < 15 ||
        Math.abs(z - line(x)) < half(x) + 4 ||
        Math.hypot(x - tx, z - tz) < 8
      )
        continue;
      const h = 3 + random() * 4,
        y = ground(x, z);
      s.drum('#5e3a32', x, y + 0.62, z, 0.21, 0.14, 2.52, 5);
      for (let t = 0; t < 2; t++)
        s.drum(t ? '#417662' : '#27504b', x, y + h * (0.43 + 0.25 * t), z, h * (0.28 - 0.06 * t), 0, h * 0.64, 6);
    }
  }
  const y = ground(tx, tz) + 3;
  for (let i = 0; i < 8; i++)
    s.add(
      i % 2 ? '#756d72' : '#988a83',
      new THREE.DodecahedronGeometry(4.5).scale(1, 1.45, 1),
      tx + 4 * Math.sin(i),
      y - 5 + random(),
      tz + 4 * Math.cos(i),
    );
  s.drum('#a99689', tx, y + 3, tz, 3.71, 2.93, 10, 10);
  s.drum('#665765', tx, y + 8.23, tz, 3.22, 3.61, 0.79, 10);
  for (let i = 0; i < 10; i++) {
    const a = (TAU * i) / 10;
    s.box('#c6b59d', tx + 3.03 * Math.cos(a), y + 9, tz + 3.03 * Math.sin(a), 1.12, 0.95, 1.12);
    if (i % 2 === 0) l.box(amber, tx + 3.08 * Math.cos(a), y + 5.88, tz + 3.08 * Math.sin(a), 0.38, 1.12, 0.38);
  }
}

/** Broken aqueducts flank a much lower cloud sea. Keep the centre hollow even in plan view. */
function canyon({ w, d, stone: s, light: l, random }: SetPiece, map: CompiledMap) {
  const cx = w / 2,
    cz = d / 2;
  for (const { kind, min, max } of map.def.brushes) {
    if (kind !== 'floor') continue;
    const x = (min.x + max.x) / 2,
      z = (min.z + max.z) / 2;
    const width = max.x - min.x,
      depth = max.z - min.z;
    // The tiles are 15 cm deep. Cornice, gilt stringcourse and foundations follow their exact footprint.
    s.box('#aca5c4', x, -0.245, z, width, 0.19, depth);
    s.box(gold, x, -0.385, z, width, 0.09, depth);
    s.box('#595072', x, -0.615, z, width, 0.37, depth);
  }
  // Outer stone abutment piers flanking the non-walkable bridgehead corners (also anchor optional sakura trees).
  for (const [px, pz] of [
    [0.6, 4.2],
    [0.6, 10.4],
    [0.6, 29.8],
    [43.4, 4.2],
    [43.4, 23.6],
    [43.4, 29.8],
  ] as const) {
    s.drum('#49436b', px, -15.8, pz, 1.35, 0.92, 30.8, 8);
    s.box('#595072', px, -0.58, pz, 1.9, 0.54, 1.9);
    s.box(gold, px, -0.27, pz, 2.02, 0.08, 2.02);
    s.box('#aca5c4', px, -0.115, pz, 1.96, 0.23, 1.96);
  }
  for (const k of [-1, 1]) {
    for (const x of [6, cx, w - 6]) {
      const z = cz + 13 * k;
      s.drum('#49436b', x, -16.4, z, 3.8, 1.83, 31.2, 8);
      s.drum('#807395', x, -1.6, z, 1.98, 2.45, 1.58);
      s.drum(gold, x, -2.52, z, 2.04, 2.04, 0.22);
    }
    for (const x of [14, 30]) {
      arch(s, x, -8.61, cz + 13 * k, 7.64, '#817493');
      arch(s, x, -9.56, cz + 13 * k, 7.64, gold);
    }
    for (const x of [6, 18, 26, 38]) {
      const z = cz + k * (x === 6 || x === 38 ? 3 : 6);
      s.drum('#4c4864', x, -16.4, z, 4, 2.3, 31.2);
    }
    const z = cz + k * 35;
    for (let i = -4; i <= 4; i++) {
      const x = cx + i * 10;
      s.box('#746585', x, -18.5, z, 2.1, 27, 2.5);
      s.box('#b39bb0', x, -5.3, z, 2.6, 0.67, 2.85);
      if (i < 4 && i !== k) {
        arch(s, x + 5, -5, z, 4.74, '#b8a5be');
        s.box('#ac98aa', x + 5, 0.38, z, 10, 0.78, 2.24);
      }
      if (i % 3 !== 0) continue;
      // Observatory lanterns; wind has left only one of the two spires intact.
      s.drum('#b1a3b2', x, 2.41, z, 2.16, 1.74, 5.7);
      s.drum(gold, x, 5.29, z, 2.07, 2.23, 0.32);
      for (let j = 0; j < 6; j++) {
        const a = (TAU * j) / 6;
        s.drum('#dfc7a6', x + Math.sin(a) * 1.6, 6.7, z + Math.cos(a) * 1.6, 0.23, 0.17, 2.5);
      }
      l.gem(amber, x, 6.69, z, 0.52, 1.16, 0.52);
      if (i !== 3 * k) s.drum(slate, x, 10.96, z, 2.7, 0.1, 6.04);
    }
    // Vertical basalt organ pipes and terraces with silhouetted cypresses.
    for (let i = 0; i < 32; i++) {
      const x = cx + k * (28 + random() * 9),
        z = cz + (random() - 0.5) * 65;
      const top = -11 + random() * 11,
        r = 2 + random() * 4;
      s.drum(i % 2 ? '#796f91' : '#655e80', x, (top - 33) / 2, z, r * 1.45, r, top + 33, 6);
      s.drum('#63958a', x, top + 0.15, z, r, r * 0.93, 0.3, 6);
      if (i % 3 === 0) s.drum('#284f62', x, top + 1.7, z, 0.84, 0.04, 3.1, 6);
    }
  }
  for (let i = 0; i < 32; i++) {
    const a = (TAU * i) / 32,
      r = 62 + random() * 14;
    const x = cx + Math.cos(a) * r,
      z = cz + Math.sin(a) * r,
      h = 2 + random() * 21;
    s.drum(i % 2 ? '#928bb4' : '#7188ac', x, (h - 34) / 2, z, 19, 1.2, h + 34, 6);
    if (h > 14) s.drum('#ebddeb', x, h + 0.5, z, 2.61, 0, 6.5, 6);
  }
  // Tilted sapphire monoliths with two gold orbital arcs and a luminous diamond on each face.
  for (const k of [-1, 1]) {
    for (const x of [1, 13, 31, 43]) {
      const near = x === 13 || x === 31;
      const z = cz + k * (near ? 8 : 19),
        y = near ? -2.8 : -0.4;
      const scale = near ? 0.72 : 1.55;
      const crystal = new Sculpt(),
        glyph = new Sculpt();
      crystal.drum('#5249a6', 0, 0, 0, 0.69, 0.6, 2.4, 4);
      crystal.drum('#342c68', 0, -2, 0, 0, 0.69, 1.6, 4);
      glyph.drum('#73eeff', 0, 1.86, 0, 0.6, 0, 1.32, 4);
      for (let j = 0; j < 4; j++) {
        const face = new Sculpt();
        for (const side of [-1, 1]) {
          face.rod(amber, [0, -0.58, 0.5], [side * 0.22, 0, 0.5], 0.047);
          face.rod(amber, [side * 0.22, 0, 0.5], [0, 0.58, 0.5], 0.047);
        }
        glyph.append(face.geometry().rotateY(((j + 0.5) * TAU) / 4));
      }
      for (const tilt of [1.12, 1.94]) crystal.add(gold, new THREE.TorusGeometry(1.12, 0.047, 4, 24).rotateX(tilt));
      const place = (part: Sculpt) =>
        part
          .geometry()
          .scale(scale, scale, scale)
          .rotateZ(k * 0.19)
          .translate(x, y, z);
      s.append(place(crystal));
      l.append(place(glyph));
      for (let i = 0; i < 6; i++) {
        const a = (TAU * i) / 6;
        l.gem(
          i % 2 ? '#8b90ff' : '#66dcff',
          x + 1.45 * Math.sin(a),
          y - random() * 5,
          z + 1.45 * Math.cos(a),
          0.12,
          0.42,
          0.12,
        );
      }
    }
  }
}

/** A baked height gradient provides depth even in orthographic mode (no distance fog).
 * Colour buffers change only when the key light switches from moonlight to sunlight. */
function astralAir(
  map: CompiledMap,
  group: THREE.Group,
  stage: THREE.Mesh,
  windows: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>,
) {
  const { w, d } = map.def.size,
    rnd = rngFrom('astral:air');
  const sea = new Sculpt(),
    rays = new Sculpt();
  sea.add('#ffffff', new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2), w / 2, -31, d / 2);
  for (let i = 0; i < 460; i++) {
    const x = (rnd() - 0.5) * 85 + w / 2,
      y = -29 + rnd() * 25,
      z = (rnd() - 0.5) * 85 + d / 2;
    const r = 0.036 + rnd() ** 3 * 0.126;
    sea.gem(i % 3 ? '#f2dfff' : '#82dcff', x, y, z, r, r, r);
  }
  for (const z of [-8, 9, 25, 42]) {
    for (const dx of [0, 1.7, 5.2]) {
      const g = new THREE.PlaneGeometry(dx === 0 ? 2.1 : 0.65, 1);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const t = p.getY(i) + 0.5;
        p.setXYZ(i, 13 + dx + p.getX(i) + t * 26, -0.9 - t * 29, z + t * 12);
      }
      rays.add('#ffdb82', g);
    }
  }
  const mist = new THREE.Mesh(sea.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  const shafts = new THREE.Mesh(
    rays.geometry(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  shafts.material.forceSinglePass = true;
  mist.name = 'backdrop:stars';
  shafts.name = 'backdrop:shafts';
  group.add(mist, shafts);
  const colors = stage.geometry.getAttribute('color'),
    p = stage.geometry.getAttribute('position');
  const original = colors.array.slice();
  let day: boolean | undefined;
  function setDaylight(sun: THREE.Color) {
    if (day === sun.r > sun.b) return;
    day = sun.r > sun.b;
    shafts.visible = day;
    const sky = new THREE.Color(day ? '#80c6e7' : '#312057'),
      c = new THREE.Color();
    const stars = mist.geometry.getAttribute('color');
    // Only the two sea triangles in daylight. Never draw sky-coloured stars over the cliffs.
    mist.geometry.setDrawRange(0, day ? 6 : Infinity);
    for (let i = 0; i < 4; i++) stars.setXYZ(i, sky.r, sky.g, sky.b);
    stars.needsUpdate = true;
    windows.material.color.setScalar(day ? 1.4 : 2.2);
    for (let i = 0; i < p.count; i++) {
      const depth = THREE.MathUtils.smoothstep(-p.getY(i), 0, 26);
      const distance = Math.hypot(p.getX(i) - w / 2, p.getZ(i) - d / 2);
      c.fromArray(original, 3 * i).lerp(sky, Math.max(depth, THREE.MathUtils.smoothstep(distance, 26, 80) * 0.75));
      colors.setXYZ(i, c.r, c.g, c.b);
    }
    colors.needsUpdate = true;
  }
  setDaylight(new THREE.Color('#a9beff'));
  return {
    setDaylight,
    dispose() {
      mist.geometry.dispose();
      mist.material.dispose();
      shafts.geometry.dispose();
      shafts.material.dispose();
    },
  };
}

function archive(set: SetPiece) {
  const { w, d, stone } = set;
  stone.box('#17364b', w / 2, -3.3, d / 2, 220, 0.5, 220);
  perimeter(set, (s, l, len) => {
    const n = Math.ceil(len / 6) + 4;
    for (let i = 0; i < n; i++) {
      const x = (i - n / 2 + 0.5) * 6;
      s.box('#1d2b4a', x, 1, -14, 6, 16, 2);
      arch(s, x, 2, -10, 3, '#939ab2', true);
      s.drum('#667e97', x - 3, 0, -10, 0.54, 0.35, 6);
      s.drum(gold, x - 3, 2, -10, 0.58, 0.56, 0.14);
      if (i % 2) {
        for (const k of [-1, 0, 1]) {
          l.box('#8adeff', x + k * 1.14, 1.1, -12, 1, 6.35 - Math.abs(k) * 1.3, 0.3);
          l.gem('#bdedff', x + k * 1.14, 4.2 - Math.abs(k) * 0.65, -12, 0.51, 0.73, 0.12);
        }
        s.box('#334769', x, 1.85, -11.7, 4, 0.19, 0.3);
      } else {
        for (let j = 0; j < 5; j++) {
          const y = -2.6 + j * 1.15;
          s.box('#804946', x, y, -11.8, 5.5, 0.18, 2);
          for (let k = -5; k <= 5; k++) {
            const spine = ['#774a62', '#387584', '#95653f', '#5b5886'][Math.floor(set.random() * 4)] as string;
            s.box(j === 0 ? '#36435b' : spine, x + k * 0.45, y + 0.55, -11.3, 0.41, 0.76 + set.random() * 0.25, 0.64);
          }
        }
      }
      l.box('#65a8cd', x, -3.02, -4 - set.random() * 4, 3 + set.random(), 0.03, 0.12);
    }
  });
}

function starwell({ stone: s, light: l, random, w, d }: SetPiece) {
  // Stars at multiple depths remain visible through the bridge in both camera modes.
  s.box('#0e1030', w / 2, -32, d / 2, 320, 1, 320);
  for (let i = 0; i < 620; i++) {
    const x = w / 2 + random() * 140 - 70,
      z = d / 2 + random() * 140 - 70,
      y = -30 + random() * 21;
    const r = 0.045 + 0.13 * random();
    l.gem(i % 4 ? '#a1cfff' : '#ffe6b3', x, y, z, r, r, r);
    if (i % 13 === 0) l.gem('#9daaff', x, y, z, 4 * r, 0.035, 0.035);
  }
  const x = w / 2,
    z = d + 10;
  s.drum('#393756', x, -13, z, 3, 0.78, 15);
  s.drum(gold, x, -6, z, 2.4, 2.4, 0.51);
  l.gem('#ffedb9', x, -1, z, 1.28, 1.42, 1.28);
}

function forge(set: SetPiece) {
  const { w, d, stone: s, light: l } = set;
  s.box('#220e21', w / 2, -11, d / 2, 280, 1, 280);
  perimeter(set, (mass, hot, len) => {
    for (let x = -len / 2 - 9; x < len / 2 + 9; x += 5) {
      mass.box('#42283a', x, -4, -15, 4.95, 14, 4);
      mass.box('#2b2132', x, 0, -12, 3.8, 13, 2);
      for (const k of [-1, 1]) hot.box('#ff6d30', x + k * 1.56, -2, -10.92, 0.17, 8, 0.13);
      mass.box('#9b5743', x, 2, -12, 4.1, 0.55, 2.4);
    }
  });
  // Incline the disc toward the playfield, so the slit reads even looking down.
  const x = w / 2,
    z = d + 8;
  s.add('#080713', new THREE.CylinderGeometry(5, 5, 0.43, 64).rotateX(-0.82), x, 2, z);
  l.add('#ffbe51', new THREE.TorusGeometry(5.03, 0.165, 6, 64).rotateX(0.75), x, 2, z);
  l.box('#fff6c1', x, 2.22, z - 0.24, 0.27, 9.95, 0.11, 0.75);
}

function themeFor({ id, lighting, brushes }: CompiledMap['def']) {
  const spire = spireBiome(id);
  if (spire) return spire;
  switch (id) {
    case 'floodedArchive':
      return archive;
    case 'skyOrrery':
      return starwell;
    case 'eclipseForge':
      return forge;
    case 'trialCourtyard':
      return campus;
    case 'academyHall':
      return library;
    case 'provincialRoad':
    case 'caravanAmbush':
      return valley;
    case 'throneHall':
      return palace;
    default:
      return lighting.mood?.includes('indoor') || brushes.some((b) => b.tags?.includes('indoor')) ? library : valley;
  }
}

export function buildBackdrop(map: CompiledMap, mats: MaterialFactory): Backdrop {
  const { id, size } = map.def;
  const theme = themeFor(map.def);
  if (typeof theme === 'string') return buildSpireBackdrop(map, mats, theme);
  const set: SetPiece = { ...size, stone: new Sculpt(), light: new Sculpt(), random: rngFrom(`${id}:backdrop`) };
  if (id === 'astralBridge') canyon(set, map);
  else theme(set);
  const group = new THREE.Group();
  group.name = 'backdrop';
  const stage = new THREE.Mesh(
    set.stone.geometry(),
    mats.get({ kind: 'backdrop', vertexColors: true, roughness: 1, key: 'backdrop.mass' }),
  );
  stage.name = `backdrop:${id}`;
  // Small HDR accents survive both the spring and twilight bloom thresholds;
  // no animated lights or extra shadow passes in the distance.
  const windows = new THREE.Mesh(
    set.light.geometry(),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color().setScalar(1.95),
      vertexColors: true,
      fog: true,
      toneMapped: false,
    }),
  );
  windows.name = 'backdrop:windows';
  group.add(stage, windows);
  const air = id === 'astralBridge' ? astralAir(map, group, stage, windows) : null;
  return {
    group,
    windows,
    ...(air ? { setDaylight: air.setDaylight } : {}),
    dispose() {
      air?.dispose();
      stage.geometry.dispose();
      windows.geometry.dispose();
      windows.material.dispose();
    },
  };
}
