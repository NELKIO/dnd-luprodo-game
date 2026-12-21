import * as THREE from 'three';
import { type Point, Sculpt } from '../sculpt';
import type { CharacterAppearance3D as Look } from './appearance3d';
import { blackCrown, brim, furMantle, inquisitorHat, sallet } from './courtCostume';
import { beard, eyePatch, helm, spectacles, star } from './portraitCostume';

const gold = '#ffcb57';
const ink = '#211829';

// A single profile in neck-bone coordinates for the turntable and the animated rigs.
// Skin, ink and stubble all sample this surface rather than sitting on flat cards.
const rx = 0.46,
  ry = 0.46,
  rz = 0.45,
  cy = 0.43;
export function skin(x: number, y: number, lift = 0.007): Point {
  return [x, y, rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2 - ((y - cy) / ry) ** 2)) + lift];
}

export function replacesEars(speciesId?: string) {
  return ['elf', 'dwarf', 'gnome', 'halfling', 'tiefling', 'orc', 'dragonborn'].includes(speciesId ?? '');
}

export function face(a: Look) {
  const s = new Sculpt();
  s.add('#ffffff', new THREE.SphereGeometry(1, 40, 28).scale(rx, ry, rz), 0, cy, 0);
  if (!replacesEars(a.speciesId)) {
    for (const k of [-1, 1])
      s.add('#fff3ef', new THREE.SphereGeometry(1, 10, 8).scale(0.083, 0.11, 0.071), k * 0.452, 0.39, 0);
  }
  return s;
}

function oval(s: Sculpt, color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
  // Wrap every layer (including the catchlights) around the same cheek curve.
  const g = new THREE.SphereGeometry(1, 16, 10).scale(w, h, d).translate(x, y, z);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    p.setZ(i, p.getZ(i) - 0.427 + skin(p.getX(i), p.getY(i), 0)[2]);
  }
  g.computeVertexNormals();
  s.add(color, g);
}

/** A dark upper lid, distinct limbal ring and two white reflections, even in shadow. */
export function eyes(a: Look) {
  const frame = new Sculpt(),
    iris = new Sculpt();
  for (const k of [-1, 1]) {
    const x = k * 0.168;
    if (k < 0 && a.headgear === 'eyepatch') continue;
    // Dwarves carry their brows on the sculpted ridge, even on rigs with baked eyes.
    if (a.speciesId !== 'dwarf') {
      const arch = (root: number, peak: number, tip: number, length: number, weight: number) => {
        const brow = skin(k * 0.17, peak);
        frame.rod(a.hairColor, skin(k * 0.083, root), brow, weight, weight * 0.9);
        frame.rod(a.hairColor, brow, skin(k * length, tip), weight * 0.9, weight * 0.45);
      };
      if (a.speciesId === 'gnome') arch(0.512, 0.574, 0.526, 0.257, 0.024);
      else if (a.speciesId === 'halfling') arch(0.51, 0.539, 0.504, 0.253, 0.019);
      else if (a.speciesId === 'elf') arch(0.494, 0.524, 0.549, 0.298, 0.014);
      else arch(0.493, 0.519, 0.525, 0.252, 0.017);
    }
    oval(frame, ink, x, 0.379, 0.413, 0.101, 0.092, 0.028);
    oval(frame, '#fff8ee', x, 0.367, 0.425, 0.096, 0.081, 0.026);
    oval(frame, ink, x, 0.374, 0.445, 0.067, 0.082, 0.012);
    oval(iris, '#ffffff', x, 0.37, 0.452, 0.058, 0.072, 0.01);
    oval(frame, '#120f20', x, 0.384, 0.462, 0.026, 0.043, 0.005);
    oval(frame, '#ffffff', x - 0.022, 0.412, 0.468, 0.018, 0.019, 0.004);
    oval(frame, '#fffced', x + 0.026, 0.342, 0.464, 0.009, 0.009, 0.003);
  }
  return { frame, iris };
}

export function marks(a: Look) {
  const s = new Sculpt();
  const stroke = (c: string, x: number, y: number, u: number, v: number, r: number, end = r) => {
    const mid = skin((x + u) / 2, (y + v) / 2);
    s.rod(c, skin(x, y), mid, r, (r + end) / 2);
    s.rod(c, mid, skin(u, v), (r + end) / 2, end);
  };
  switch (a.faceMark) {
    case 'scar':
      stroke('#a34c49', 0.309, 0.321, 0.201, 0.173, 0.016, 0.003);
      stroke('#f9bca1', 0.29, 0.309, 0.217, 0.208, 0.007, 0.002);
      stroke('#a34c49', 0.226, 0.246, 0.283, 0.233, 0.007);
      break;
    case 'freckles':
      for (const k of [-1, 1])
        for (const [x, y, r] of [
          [0.119, 0.246, 0.012],
          [0.174, 0.218, 0.009],
          [0.209, 0.252, 0.014],
          [0.261, 0.225, 0.011],
          [0.294, 0.271, 0.009],
        ] as const) {
          s.add('#8d4533', new THREE.SphereGeometry(r, 8, 6), ...skin(x * k, y, 0.003));
        }
      break;
    case 'arcaneMark':
      for (const k of [-1, 1]) {
        stroke('#92ebff', 0.226, 0.28, 0.226 + 0.046 * k, 0.221, 0.01);
        stroke('#92ebff', 0.226 + 0.046 * k, 0.221, 0.226, 0.153, 0.01);
      }
      s.gem('#ffffff', ...skin(0.226, 0.221), 0.015, 0.024, 0.014);
      break;
    case 'warPaint':
      for (const k of [-1, 1])
        for (let i = 0; i < 2; i++) {
          stroke(
            i ? a.accentColor : '#ae233d',
            k * (0.317 - i * 0.068),
            0.269,
            k * (0.211 - i * 0.07),
            0.153 + i * 0.01,
            0.026,
            0.006,
          );
        }
  }
  return s;
}

export function whiskers(style: Look['facialHair']) {
  const s = new Sculpt();
  if (style === 'stubble') {
    for (let i = -9; i <= 9; i++)
      for (let j = 0; j < 3; j++) {
        const x = i * 0.038 + j * 0.006,
          y = 0.052 + j * 0.031 + 1.39 * x * x;
        s.rod('#e6dbd6', skin(x, y), skin(x - 0.005, y + 0.016), 0.006, 0.009, 5);
      }
  } else if (style === 'fullBeard' || style === 'shortBeard') {
    const locks = new Sculpt();
    beard(locks, '#ffffff', style === 'fullBeard' ? 0.255 : 0.055);
    // The creator jaw is rounder and shallower than the original portrait's square chin.
    s.append(locks.geometry().scale(0.94, 1, 0.79).translate(0, 0.008, -0.005));
    oval(s, '#ebe1d6', 0, 0.06, 0.219, 0.26, 0.133, 0.127);
  } else {
    for (const k of [-1, 1]) {
      if (style === 'goatee') {
        s.rod('#e9d8c6', [k * 0.057, 0.097, 0.295], [0, -0.123, 0.345], 0.083, 0.017, 8);
      } else {
        s.rod('#ffffff', [0, 0.183, 0.391], [k * 0.144, 0.14, 0.35], 0.042, 0.058, 9);
        s.rod('#ede3db', [k * 0.134, 0.14, 0.35], [k * 0.254, 0.17, 0.302], 0.06, 0.008, 9);
      }
    }
  }
  return s;
}

export function headwear(a: Look, hair?: THREE.Mesh) {
  const h = new Sculpt();
  switch (a.headgear) {
    case 'circlet': {
      const radius = !hair || a.hairStyle === 'mohawk' ? 0.446 : 0.586;
      for (const dy of [0, 0.05])
        h.add(gold, new THREE.TorusGeometry(radius, 0.022, 6, 40).rotateX(Math.PI / 2 + 0.17), 0, 0.642 + dy, -0.025);
      h.gem(gold, 0, 0.581, radius - 0.02, 0.106, 0.121, 0.049);
      h.gem(a.accentColor, 0, 0.581, radius + 0.009, 0.068, 0.081, 0.049);
      break;
    }
    case 'crown':
      blackCrown(h, '#cc842a', a.accentColor);
      break;
    case 'wizardHat':
      brim(h, gold, 0.871, 0.855, 0.033, 0.533);
      brim(h, a.outfitPrimary, 0.883, 0.49, 0.082, 0.572);
      h.rod(a.outfitPrimary, [0, 0.584, -0.04], [0.052, 1.173, -0.135], 0.568, 0.26, 22);
      h.rod(a.outfitPrimary, [0.046, 1.096, -0.123], [0.276, 1.536, -0.2], 0.275, 0.101, 18);
      h.rod(a.outfitPrimary, [0.24, 1.46, -0.19], [0.558, 1.492, -0.31], 0.124, 0.012, 13);
      h.drum(a.accentColor, 0.012, 0.756, -0.06, 0.545, 0.48, 0.136, 24);
      star(h, 0, 0.759, 0.477, 0.113, gold);
      break;
    case 'kettleHelm':
      helm(h, false, a.outfitSecondary);
      break;
    case 'knightPlume':
      sallet(h, a.accentColor, a.outfitSecondary);
      break;
    case 'inquisitorHat':
      inquisitorHat(h, a.outfitSecondary, false);
      break;
    case 'glasses':
      spectacles(h, '#e3a850');
      break;
    case 'eyepatch':
      eyePatch(h);
      break;
    case 'starPin': {
      // Probe the actual fringe in local coordinates; portrait variants sweep it sideways.
      const x = 0.29,
        y = 0.666;
      const probe = new THREE.Raycaster(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
      const z = Math.max(
        skin(x, y)[2],
        hair ? (probe.intersectObject(new THREE.Mesh(hair.geometry, hair.material), false)[0]?.point.z ?? 0) : 0,
      );
      star(h, x, y, z + 0.027, 0.118, gold);
      h.gem(a.accentColor, x, y, z + 0.059, 0.039, 0.042, 0.03);
      break;
    }
  }
  return h;
}

// Use one continuous folded surface for both the cloth and its hem embroidery.
function cloakPoint(style: Look['cloakStyle'], u: number, t: number): Point {
  const short = style === 'short',
    royal = style === 'royal';
  const fold = Math.cos(4 * Math.PI * u);
  const width = (royal ? 0.35 : 0.29) + t * (short ? 0.1 : royal ? 0.31 : 0.17);
  const drop = (short ? 0.426 : royal ? 1.115 : 1.04) - 0.077 * u * u + fold * 0.021;
  return [u * width, 0.17 - t * drop, -0.305 - 0.31 * t * drop + 0.12 * u * u - (0.013 + 0.033 * t) * fold];
}

export function cloakFabric(a: Look) {
  const s = new Sculpt();
  const panel = new THREE.PlaneGeometry(2, 1, 32, 12);
  const p = panel.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...cloakPoint(a.cloakStyle, p.getX(i), 0.5 - p.getY(i)));
  panel.computeVertexNormals();
  s.add('#ffffff', panel);
  for (const k of [-1, 1]) {
    s.rod('#fff8ff', cloakPoint(a.cloakStyle, k * 0.86, 0.05), [k * 0.295, 0.16, 0.144], 0.085, 0.069);
    s.rod('#ddd3ee', [k * 0.295, 0.16, 0.144], [k * 0.222, 0.085, 0.31], 0.071, 0.044);
  }
  return s.geometry();
}

export function mantle(a: Look) {
  const s = new Sculpt();
  if (a.cloakStyle === 'furMantle') furMantle(s, a.accentColor);
  else {
    const hem = (u: number, t: number): Point => {
      const p = cloakPoint(a.cloakStyle, u, t);
      p[2] -= 0.009;
      return p;
    };
    for (let i = 0; i < 32; i++) s.rod(gold, hem(i / 16 - 1, 0.961), hem((i + 1) / 16 - 1, 0.961), 0.016);
    for (const k of [-1, 1]) {
      s.rod(gold, hem(k * 0.955, 0.01), hem(k * 0.955, 0.961), 0.019);
      s.rod(gold, [k * 0.305, 0.219, 0.16], [k * 0.252, 0.136, 0.379], 0.04, 0.028);
      s.rod(gold, [k * 0.252, 0.136, 0.379], [0, 0.012, 0.453], 0.025);
      s.gem(gold, k * 0.252, 0.136, 0.383, 0.081, 0.092, 0.055);
      s.gem(a.accentColor, k * 0.252, 0.136, 0.415, 0.055, 0.066, 0.045);
    }
    star(s, 0, 0.009, 0.459, 0.103, gold);
  }
  return s;
}
