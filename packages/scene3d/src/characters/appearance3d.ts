import type { CharacterAppearance } from '@luprodo/game';
import * as THREE from 'three';
import type { MaterialHook, MaterialKind } from '../materials/palette';
import { type Point, Sculpt, TAU } from '../sculpt';
import { sanitizeGeometryNormals } from '../vfx/spellGeometry';
import { cloakFabric, eyes, face, headwear, mantle, marks, replacesEars, skin, whiskers } from './customCostume';
import { findNode } from './equipmentVisuals';

export type SpeciesId =
  'human' | 'elf' | 'dwarf' | 'halfling' | 'tiefling' | 'gnome' | 'dragonborn' | 'goliath' | 'orc' | 'aasimar';
export type OutfitStyle = 'robe' | 'light' | 'medium' | 'heavy';

// Stock models can be dressed without a creator portrait. Keep all other choices in sync with saves.
export interface CharacterAppearance3D extends Omit<CharacterAppearance, 'portraitId'> {
  portraitId?: string;
}

type Style = CharacterAppearance3D['hairStyle'];
type Dye = 'skinTone' | 'outfitPrimary' | 'outfitSecondary' | 'accentColor' | 'cloakColor' | 'hairColor';
type Options = {
  materialHook?: MaterialHook;
  portraitId?: string;
  customFace?: boolean;
  accentColor?: string;
  headgear?: CharacterAppearance3D['headgear'];
};
const white = '#ffffff';

const SPECIES_PROPORTIONS: Record<SpeciesId, { width: number; height: number; head: number }> = {
  human: { width: 1, height: 1, head: 1 },
  elf: { width: 0.91, height: 1.06, head: 0.98 },
  dwarf: { width: 1.24, height: 0.84, head: 1.04 },
  halfling: { width: 0.86, height: 0.7, head: 1.18 },
  tiefling: { width: 0.96, height: 1.02, head: 1 },
  gnome: { width: 0.88, height: 0.68, head: 1.2 },
  dragonborn: { width: 1.12, height: 1.1, head: 1.02 },
  goliath: { width: 1.26, height: 1.17, head: 0.96 },
  orc: { width: 1.2, height: 1.07, head: 1.03 },
  aasimar: { width: 0.97, height: 1.05, head: 0.99 },
};

export function resolveSpeciesId(speciesId?: string): SpeciesId {
  if (speciesId && Object.hasOwn(SPECIES_PROPORTIONS, speciesId)) {
    return speciesId as SpeciesId;
  }
  return 'human';
}

export function proportions(a: CharacterAppearance3D) {
  const baseW = a.bodyType === 'slim' ? 0.9 : a.bodyType === 'sturdy' ? 1.14 : 1;
  const baseH = Number.isFinite(a.heightScale) ? THREE.MathUtils.clamp(a.heightScale, 0.85, 1.15) : 1;
  const sp = SPECIES_PROPORTIONS[resolveSpeciesId(a.speciesId)];
  return {
    width: baseW * sp.width,
    height: baseH * sp.height,
    head: sp.head,
  };
}

function hook(m: THREE.Material, opts: Options, kind: MaterialKind = 'character') {
  if (m instanceof THREE.MeshStandardMaterial) {
    m.roughness = kind === 'metal' ? 0.26 : kind === 'cloth' ? 0.86 : 0.63;
    m.metalness = kind === 'metal' ? 0.84 : 0;
  }
  const next = opts.materialHook?.(kind, m);
  if (next && next !== m) {
    m.dispose();
    return next;
  }
  return m;
}

/** Closed ellipsoid with the bottom pulled down behind the ears. Unlike a spherical cap,
 * the underside is solid at low camera angles. The fringe, not the scalp, defines the brow. */
function hairShell(hood: boolean) {
  const g = new THREE.SphereGeometry(1, 24, 16);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const back = THREE.MathUtils.smoothstep(-z, -0.75, 0.45);
    const fall = (1 - y) * 0.5;
    const brow = THREE.MathUtils.smoothstep(z, 0.32, 0.88) * THREE.MathUtils.smoothstep(fall, 0.32, 0.65);
    p.setXYZ(
      i,
      x * (hood ? 0.59 : 0.54),
      0.59 + y * (hood ? 0.495 : 0.446) - fall * back * (hood ? 0.46 : 0.27),
      z * (hood ? 0.61 : 0.56) - 0.06 - fall * 0.095 - 0.25 * brow,
    );
  }
  g.computeVertexNormals();
  return g;
}

/** A single closed sweep. Bézier centres and radii share parameters;
 * independent rings would leave cylinder rims visible at the bends. */
function ribbon(
  points: Point[],
  radii: number[],
  sides: number,
  onRing?: (t: number, center: THREE.Vector3, tangent: THREE.Vector3, radius: number) => void,
) {
  const steps = points.length * 2;
  const pos: number[] = [],
    idx: number[] = [];
  const samples = points.map(([x, y, z], i) => new THREE.Vector4(x, y, z, radii[i]));
  const sample = (t: number) => {
    const work = samples.map((p) => p.clone());
    for (let n = work.length - 1; n > 0; n--)
      for (let i = 0; i < n; i++) (work[i] as THREE.Vector4).lerp(work[i + 1] as THREE.Vector4, t);
    return work[0] as THREE.Vector4;
  };
  const path = Array.from({ length: steps + 1 }, (_, i) => sample(i / steps));
  const center = (i: number) => {
    const p = path[THREE.MathUtils.clamp(i, 0, steps)] as THREE.Vector4;
    return new THREE.Vector3(p.x, p.y, p.z);
  };
  const tangent = (i: number) =>
    center(i + 1)
      .sub(center(i - 1))
      .normalize();
  const u = new THREE.Vector3(1, 0, 0);
  if (Math.abs(tangent(0).x) > 0.8) u.set(0, 0, 1);
  const ring = (i: number, along: number, scale: number) => {
    const dir = tangent(i),
      v = new THREE.Vector3().crossVectors(dir, u).normalize();
    u.crossVectors(v, dir).normalize();
    const r = (path[i] as THREE.Vector4).w,
      c = center(i).addScaledVector(dir, r * along);
    if (along === 0) onRing?.(i / steps, c, dir, r);
    const start = pos.length / 3;
    for (let j = 0; j < sides; j++) {
      const a = (TAU * j) / sides;
      const point = c
        .clone()
        .addScaledVector(u, scale * r * Math.cos(a))
        .addScaledVector(v, scale * r * 0.8 * Math.sin(a));
      pos.push(point.x, point.y, point.z);
      if (start) {
        const a = start + j,
          b = start + ((j + 1) % sides);
        idx.push(a - sides, b - sides, a, b - sides, b, a);
      }
    }
  };
  ring(0, -0.65, 0.71);
  for (let i = 0; i <= steps; i++) ring(i, 0, 1);
  ring(steps, 0.7, 0.69);
  const last = pos.length / 3,
    start = center(0).addScaledVector(tangent(0), -(path[0] as THREE.Vector4).w * 0.9);
  const end = center(steps).addScaledVector(tangent(steps), (path[steps] as THREE.Vector4).w);
  pos.push(start.x, start.y, start.z, end.x, end.y, end.z);
  for (let j = 0; j < sides; j++) {
    const next = (j + 1) % sides;
    idx.push(last, next, j, last + 1, last - sides + j, last - sides + next);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Local coordinates relative to the KayKit neck joint, +Z forward.
 * Sculpted as soft, layered anime hair volumes harmonizing with painted portraits (no harsh hedgehog spikes). */
function locks(style: Style, singleBraid = false) {
  const s = new Sculpt();
  const hi = white;
  const mid = '#f2efe9';
  const shade = '#e0d9ce';
  const deep = '#ccc3b6';

  /** Smooth multi-segment curved hair lock with soft tapered tip (never a rigid needle spike). */
  const strand = (pts: Point[], radii: number[], color = hi, sides = 7, minTip = 0.038) => {
    s.add(
      color,
      ribbon(
        pts,
        radii.map((r) => Math.max(r, minTip)),
        sides,
      ),
    );
  };

  if (style === 'hood') {
    // Draped dark-fantasy cowl with soft folded brow brim and rounded trailing fold.
    s.add(hi, hairShell(true));
    s.add(mid, new THREE.SphereGeometry(0.44, 12, 8).scale(1.06, 0.88, 1.08), 0, 0.56, -0.22);
    for (let i = 0; i < 7; i++) {
      const a = 1.48 + (i / 6) * (TAU - 2.96);
      const x = Math.sin(a);
      const z = Math.cos(a);
      strand(
        [
          [x * 0.44, 0.62, z * 0.44 - 0.04],
          [x * 0.48, 0.16, z * 0.48 - 0.08],
          [x * 0.52, -0.18, z * 0.5 - 0.1],
        ],
        [0.18, 0.17, 0.12],
        i % 2 ? shade : mid,
        7,
      );
    }
    for (const k of [-1, 1]) {
      strand(
        [
          [k * 0.46, 0.62, 0.16],
          [k * 0.44, 0.24, 0.26],
          [k * 0.36, -0.14, 0.28],
        ],
        [0.15, 0.16, 0.13],
        hi,
        7,
      );
      strand(
        [
          [k * 0.45, 0.6, 0.31],
          [k * 0.26, 0.85, 0.47],
          [0, 0.82, 0.45],
        ],
        [0.105, 0.096, 0.085],
        '#e3dae6',
      );
    }
    // Soft draped cowl tail curving gracefully behind the head.
    strand(
      [
        [0, 0.76, -0.22],
        [0, 0.64, -0.48],
        [0, 0.46, -0.66],
      ],
      [0.27, 0.2, 0.08],
      mid,
      8,
    );
    return s.geometry();
  }

  if (style === 'mohawk') {
    // Leave the temples shaved; interlock the roots along the sagittal arc.
    for (let i = 0; i < 11; i++) {
      const a = -1.16 + i * 0.275,
        y = Math.cos(a),
        z = -Math.sin(a);
      strand(
        [
          [0, 0.43 + y * 0.37, z * 0.36],
          [0, 0.43 + y * 0.63, z * 0.54],
          [0, 0.43 + y * 0.806, z * 0.64 - 0.155],
        ],
        [0.127, 0.137, 0.013],
        i % 2 ? mid : hi,
        8,
        0.013,
      );
    }
    return s.geometry();
  }

  // Smooth anime scalp base hugging the skull (top ≈ 1.01, zero protruding cones).
  s.add(mid, hairShell(false));
  if (style !== 'short' && style !== 'spiky') {
    // Soft rounded crown volume pillows for long / ponytail / braid silhouettes.
    for (const k of [-1, 1]) {
      s.add(k > 0 ? hi : mid, new THREE.SphereGeometry(0.305, 12, 8).scale(0.96, 0.64, 1.22), k * 0.145, 0.775, -0.02);
    }
    s.add(mid, new THREE.SphereGeometry(0.39, 12, 8).scale(1.12, 0.86, 0.95), 0, 0.62, -0.16);
  }

  if (style === 'wavy' || style === 'noble' || style === 'bob' || style === 'twinTails') {
    const bob = style === 'bob',
      wave = style === 'wavy';
    // Stagger the nape locks along a horseshoe; on the bob they curl back under the chin.
    for (let i = 0; i <= 14; i++) {
      const a = 0.93 + ((TAU - 1.86) * i) / 14,
        x = Math.sin(a),
        z = Math.cos(a);
      const tip = wave ? -0.32 - 0.12 * Math.cos(4 * a) : bob ? 0.044 : style === 'noble' ? 0.14 + z * 0.145 : 0.23;
      const pts: Point[] = [
        [x * 0.36, 0.794, z * 0.39 - 0.065],
        [x * 0.524, 0.61, z * 0.52 - 0.062],
      ];
      if (wave)
        pts.push(
          [x * 0.68, 0.31, z * 0.58 - 0.05],
          [x * 0.27, 0.028, z * 0.5 - 0.08],
          [x * 0.79, -0.174, z * 0.6 - 0.076],
          [x * 0.534, tip, z * 0.59 - 0.057],
        );
      else pts.push([x * 0.516, tip + 0.08, z * 0.523 - 0.043], [x * 0.412, tip, z * 0.422 - 0.038]);
      strand(
        pts,
        wave ? [0.115, 0.137, 0.161, 0.13, 0.134, 0.014] : [0.132, 0.12, 0.103, bob ? 0.065 : 0.018],
        i % 3 === 0 ? shade : i % 2 ? mid : hi,
        8,
        0.013,
      );
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.107;
      if (style === 'noble') {
        strand(
          [
            [-0.245, 0.843, 0.172],
            [x * 0.36, 0.94, 0.445],
            [x * 0.78 + 0.159, 0.616, 0.52],
            [x * 0.81 + 0.166, 0.51 + 0.103 * Math.abs(x), 0.441 - 0.6 * (x + 0.166) ** 2],
          ],
          [0.103, 0.115, 0.062, 0.011],
          i % 2 ? mid : hi,
          8,
          0.011,
        );
      } else {
        strand(
          [
            [x * 0.59, 0.846, 0.223],
            [x, 0.706, 0.505 - x * x],
            [x + (bob ? 0 : 0.045), bob ? 0.544 : 0.494 + 0.07 * Math.sin(i * 2), 0.453 - x * x],
          ],
          [0.096, 0.1, bob ? 0.05 : 0.013],
          i % 2 ? hi : mid,
          8,
          0.013,
        );
      }
    }
    if (style === 'twinTails')
      for (const k of [-1, 1])
        for (let j = -1; j <= 1; j++) {
          const x = k * (0.714 + j * 0.085);
          strand(
            [
              [k * 0.411, 0.79, -0.145],
              [x, 1.04, -0.2],
              [x * 1.117, 0.455, -0.244 + j * 0.158],
              [x * 0.76, 0.047, -0.349],
              [x * 1.05, -0.432 + j * 0.135, -0.275],
            ],
            [0.099, 0.172, 0.14, 0.113, 0.02],
            j === 0 ? hi : j < 0 ? shade : mid,
            8,
            0.02,
          );
        }
  } else if (style === 'short') {
    // Aristocratic layered anime cut (Эйрен, Леон): asymmetric side-parted crown wave,
    // long tapering bangs sweeping gracefully across the brow & temples, feathered sides, graduated nape.
    const fine = (pts: Point[], radii: number[], color = hi, sides = 7) => strand(pts, radii, color, sides, 0.015);

    // Sculpted asymmetric crown volume: fuller lifted wave on the +X side of the off-center part (x ≈ -0.11).
    s.add(hi, new THREE.SphereGeometry(0.285, 12, 8).scale(1.06, 0.62, 1.22), 0.135, 0.805, -0.03);
    s.add(mid, new THREE.SphereGeometry(0.245, 12, 8).scale(0.92, 0.56, 1.14), -0.225, 0.765, -0.05);
    s.add(mid, new THREE.SphereGeometry(0.355, 12, 8).scale(1.06, 0.82, 0.94), 0, 0.635, -0.175);

    // Sweeping noble crown wave crest arching gracefully from the off-center parting.
    fine(
      [
        [-0.08, 0.9, 0.17],
        [0.16, 1.02, 0.08],
        [0.4, 0.9, -0.06],
        [0.5, 0.67, -0.18],
      ],
      [0.098, 0.118, 0.084, 0.02],
      hi,
    );
    fine(
      [
        [-0.06, 0.93, 0.02],
        [0.15, 1.04, -0.14],
        [0.36, 0.91, -0.34],
      ],
      [0.092, 0.108, 0.024],
      hi,
    );
    // Complementary left-side parted sweep (lower than the right crest for a clear aristocratic side part).
    fine(
      [
        [-0.14, 0.87, 0.14],
        [-0.34, 0.89, 0.02],
        [-0.48, 0.72, -0.14],
      ],
      [0.088, 0.095, 0.02],
      mid,
    );
    // Subtle lifted noble crown wisp for aristocratic anime charm (max Y ≈ 1.11).
    fine(
      [
        [-0.05, 0.94, 0.06],
        [0.08, 1.09, -0.05],
        [0.22, 1.04, -0.22],
      ],
      [0.068, 0.056, 0.015],
      hi,
    );

    // Long tapering curtain bangs sweeping asymmetrically across the forehead toward the eyes.
    const shortBangs: [Point[], number[], string][] = [
      // Primary right-swept aristocratic bang draping across the right brow.
      [
        [
          [-0.09, 0.89, 0.23],
          [0.04, 0.74, 0.555],
          [0.14, 0.57, 0.51],
          [0.18, 0.45, 0.455],
        ],
        [0.098, 0.082, 0.046, 0.015],
        hi,
      ],
      // Secondary right brow lock layered just outward for rich volume.
      [
        [
          [0.05, 0.88, 0.24],
          [0.21, 0.73, 0.505],
          [0.31, 0.55, 0.445],
          [0.35, 0.43, 0.39],
        ],
        [0.095, 0.078, 0.044, 0.016],
        hi,
      ],
      // Left-swept parted curtain bang framing the left brow.
      [
        [
          [-0.12, 0.88, 0.24],
          [-0.22, 0.72, 0.535],
          [-0.29, 0.55, 0.48],
          [-0.31, 0.44, 0.425],
        ],
        [0.096, 0.078, 0.045, 0.015],
        mid,
      ],
      // Delicate central parting wisp falling softly between the eyes.
      [
        [
          [-0.08, 0.87, 0.28],
          [-0.04, 0.7, 0.57],
          [0.01, 0.5, 0.485],
        ],
        [0.068, 0.046, 0.014],
        hi,
      ],
      // Fine inner-left softening wisp.
      [
        [
          [-0.13, 0.86, 0.28],
          [-0.14, 0.68, 0.555],
          [-0.11, 0.52, 0.48],
        ],
        [0.064, 0.044, 0.014],
        hi,
      ],
    ];
    for (const [pts, rads, col] of shortBangs) fine(pts, rads, col);

    for (const k of [-1, 1]) {
      // Longer outer temple locks sweeping cleanly past the eyes.
      fine(
        [
          [k * 0.22, 0.84, 0.18],
          [k * 0.39, 0.66, 0.36],
          [k * 0.45, 0.47, 0.33],
          [k * 0.42, 0.33, 0.28],
        ],
        [0.098, 0.078, 0.046, 0.016],
        k > 0 ? hi : mid,
      );
      // Graceful tapered cheek-framing sideburn locks.
      fine(
        [
          [k * 0.36, 0.66, 0.14],
          [k * 0.47, 0.44, 0.21],
          [k * 0.43, 0.22, 0.18],
          [k * 0.36, 0.13, 0.16],
        ],
        [0.096, 0.072, 0.038, 0.015],
        mid,
      );
      // Feathered side-swept back-temple tufts (breaks the round "bowl" silhouette from above!).
      fine(
        [
          [k * 0.34, 0.75, -0.02],
          [k * 0.51, 0.67, -0.13],
          [k * 0.54, 0.51, -0.24],
        ],
        [0.095, 0.068, 0.018],
        k > 0 ? mid : shade,
      );
      fine(
        [
          [k * 0.38, 0.54, -0.1],
          [k * 0.5, 0.39, -0.22],
          [k * 0.48, 0.23, -0.28],
        ],
        [0.092, 0.062, 0.016],
        shade,
      );
    }

    // Graduated layered nape: upper feathered tier + sleek tapered collar-grazing lower locks.
    for (let i = 0; i < 9; i++) {
      const a = 1.42 + (i / 8) * (TAU - 2.84);
      const x = Math.sin(a);
      const z = Math.cos(a);
      const centerWeight = 1 - Math.abs(i - 4) / 4;
      const tipY = 0.07 + (i % 2) * 0.065 - centerWeight * 0.035;
      const flare = i % 2 ? 0.035 : -0.02;
      fine(
        [
          [x * 0.39, 0.65, z * 0.4 - 0.04],
          [x * 0.44, 0.35, z * 0.45 - 0.08],
          [x * (0.37 + flare), tipY, z * (0.38 + flare) - 0.06],
        ],
        [0.12, 0.082, 0.017],
        i % 2 ? shade : mid,
      );
    }
    // Upper back-crown layered feathers overlapping the nape cleanly.
    for (let i = 0; i < 5; i++) {
      const a = 2.05 + (i / 4) * (TAU - 4.1);
      const x = Math.sin(a);
      const z = Math.cos(a);
      fine(
        [
          [x * 0.25, 0.86, z * 0.26 - 0.08],
          [x * 0.43, 0.68, z * 0.45 - 0.14],
          [x * 0.49, 0.43, z * 0.5 - 0.18],
        ],
        [0.105, 0.078, 0.018],
        i % 2 ? hi : mid,
      );
    }
  } else if (style === 'spiky') {
    // Lush windswept noble anime hair (Широн, Юджин): dynamic layered golden feathers,
    // parted sweeping bangs, airy sculpted silhouette (zero bowl-cut and zero rigid cones).
    const fine = (pts: Point[], radii: number[], color = hi, sides = 7) => strand(pts, radii, color, sides, 0.015);

    // Sculpted airy asymmetric crown base.
    s.add(hi, new THREE.SphereGeometry(0.285, 12, 8).scale(1.04, 0.64, 1.18), 0.12, 0.81, -0.02);
    s.add(mid, new THREE.SphereGeometry(0.26, 12, 8).scale(0.98, 0.6, 1.14), -0.17, 0.78, -0.04);
    s.add(mid, new THREE.SphereGeometry(0.36, 12, 8).scale(1.08, 0.82, 0.94), 0, 0.63, -0.17);

    // Dynamic parted anime bangs sweeping boldly over the brow with crisp tapered tips.
    const bangSpecs: [Point[], number[], string][] = [
      [
        [
          [-0.08, 0.89, 0.24],
          [-0.03, 0.72, 0.56],
          [0.02, 0.54, 0.515],
          [-0.01, 0.42, 0.465],
        ],
        [0.095, 0.074, 0.042, 0.014],
        hi,
      ],
      [
        [
          [0.05, 0.89, 0.24],
          [0.13, 0.73, 0.545],
          [0.19, 0.55, 0.495],
          [0.22, 0.44, 0.44],
        ],
        [0.094, 0.072, 0.04, 0.014],
        hi,
      ],
      [
        [
          [-0.14, 0.88, 0.23],
          [-0.22, 0.71, 0.525],
          [-0.28, 0.54, 0.47],
          [-0.29, 0.43, 0.415],
        ],
        [0.094, 0.072, 0.042, 0.015],
        mid,
      ],
      [
        [
          [0.17, 0.86, 0.2],
          [0.31, 0.69, 0.445],
          [0.39, 0.51, 0.4],
          [0.4, 0.39, 0.35],
        ],
        [0.096, 0.074, 0.042, 0.015],
        hi,
      ],
      [
        [
          [-0.19, 0.85, 0.2],
          [-0.33, 0.68, 0.435],
          [-0.41, 0.5, 0.385],
          [-0.41, 0.38, 0.335],
        ],
        [0.096, 0.074, 0.042, 0.015],
        mid,
      ],
    ];
    for (const [pts, rads, col] of bangSpecs) fine(pts, rads, col);

    for (const k of [-1, 1]) {
      // Longer sculpted cheek-framing windswept side locks.
      fine(
        [
          [k * 0.37, 0.67, 0.14],
          [k * 0.48, 0.44, 0.22],
          [k * 0.45, 0.23, 0.2],
          [k * 0.39, 0.13, 0.17],
        ],
        [0.1, 0.074, 0.04, 0.015],
        hi,
      );
      // Lush swept-out upper-side anime feathers (matches Siren's dynamic portrait silhouette!).
      fine(
        [
          [k * 0.24, 0.85, 0.06],
          [k * 0.47, 0.88, -0.04],
          [k * 0.61, 0.78, -0.14],
        ],
        [0.105, 0.074, 0.016],
        hi,
      );
      // Swept upper-crown layered plume arching gracefully up and back (max Y ≈ 1.11).
      fine(
        [
          [k * 0.16, 0.91, -0.02],
          [k * 0.34, 1.05, -0.18],
          [k * 0.49, 0.99, -0.36],
        ],
        [0.104, 0.072, 0.016],
        k > 0 ? hi : mid,
      );
      // Mid-side feathered wing-locks flaring gently back.
      fine(
        [
          [k * 0.36, 0.68, -0.1],
          [k * 0.54, 0.58, -0.24],
          [k * 0.6, 0.42, -0.35],
        ],
        [0.102, 0.072, 0.016],
        mid,
      );
      // Lower temple-back dynamic flick.
      fine(
        [
          [k * 0.39, 0.48, -0.14],
          [k * 0.52, 0.33, -0.26],
          [k * 0.53, 0.18, -0.32],
        ],
        [0.094, 0.062, 0.016],
        shade,
      );
    }

    // Swept crown wave crests arching asymmetrically over the top (max Y ≈ 1.13 < 1.22).
    fine(
      [
        [-0.06, 0.93, 0.08],
        [0.12, 1.11, -0.05],
        [0.29, 1.05, -0.25],
      ],
      [0.098, 0.076, 0.016],
      hi,
    );
    fine(
      [
        [0.04, 0.91, 0.02],
        [-0.08, 1.03, -0.14],
        [-0.2, 0.96, -0.34],
      ],
      [0.09, 0.066, 0.016],
      mid,
    );

    // Feathered tousled nape flicks neatly framing the collar.
    for (let i = 0; i < 9; i++) {
      const a = 1.4 + (i / 8) * (TAU - 2.8);
      const x = Math.sin(a);
      const z = Math.cos(a);
      const flick = i % 2 ? 0.085 : 0.025;
      fine(
        [
          [x * 0.4, 0.62, z * 0.41 - 0.04],
          [x * 0.45, 0.32, z * 0.46 - 0.08],
          [x * (0.42 + flick), 0.09 + (i % 2) * 0.06, z * (0.43 + flick) - 0.1],
        ],
        [0.12, 0.082, 0.017],
        i % 2 ? shade : mid,
      );
    }
  } else if (style === 'long') {
    // Flowing silky wavy long hair (Селена, Амелия, Сиенна): parted bangs, shoulder locks, cascading wavy back.
    for (const k of [-1, 1]) {
      // Soft sweeping curtain bangs framing the forehead.
      strand(
        [
          [k * 0.04, 0.86, 0.27],
          [k * 0.22, 0.73, 0.54],
          [k * 0.37, 0.55, 0.35],
        ],
        [0.11, 0.084, 0.036],
        hi,
      );
      // Lush front-shoulder locks draping past cheeks and collarbones (matches Selena/Amelia/Sienna portraits).
      strand(
        [
          [k * 0.36, 0.64, 0.2],
          [k * 0.45, 0.3, 0.25],
          [k * 0.42, -0.06, 0.23],
          [k * 0.37, -0.36, 0.18],
        ],
        [0.115, 0.098, 0.075, 0.024],
        mid,
      );
    }
    // Cascading layered wavy locks flowing gracefully down the back past the shoulders.
    for (let i = 0; i < 9; i++) {
      const u = (i - 4) / 4; // -1..+1
      const a = Math.PI + u * 1.48;
      const x = Math.sin(a);
      const z = Math.cos(a);
      const wave = Math.sin(i * 1.9) * 0.045;
      const drop = -0.62 + Math.abs(u) * 0.14 + (i % 2) * 0.05;
      strand(
        [
          [x * 0.4, 0.62, z * 0.41 - 0.04],
          [x * 0.44 + wave * 0.5, 0.16, z * 0.47 - 0.12],
          [x * 0.46 - wave, -0.26, z * 0.48 - 0.22],
          [x * 0.48 + wave * 0.8, drop, z * 0.46 - 0.27],
        ],
        [0.15, 0.145, 0.12, 0.038],
        i % 2 ? shade : hi,
      );
    }
    // Extra outer flowing lower wisps for graceful wavy anime silhouette.
    for (const k of [-1, 1]) {
      strand(
        [
          [k * 0.35, 0.44, -0.26],
          [k * 0.45, -0.05, -0.4],
          [k * 0.51, -0.52, -0.45],
        ],
        [0.14, 0.115, 0.032],
        mid,
      );
    }
  } else if (style === 'ponytail') {
    // Sleek pulled-back crown + soft side bangs + high billowing dynamic ponytail (Рия).
    for (const k of [-1, 1]) {
      strand(
        [
          [k * 0.04, 0.85, 0.27],
          [k * 0.2, 0.72, 0.42],
          [k * 0.35, 0.54, 0.36],
        ],
        [0.105, 0.078, 0.026],
        hi,
      );
      // Playful cheek-framing front wisps.
      strand(
        [
          [k * 0.36, 0.64, 0.2],
          [k * 0.43, 0.42, 0.27],
          [k * 0.39, 0.24, 0.25],
        ],
        [0.095, 0.068, 0.02],
        mid,
      );
    }
    // Smooth pulled-up back hair gathering cleanly into the ponytail knot.
    for (let i = 0; i < 7; i++) {
      const a = 1.55 + (i / 6) * (TAU - 3.1);
      const x = Math.sin(a);
      const z = Math.cos(a);
      strand(
        [
          [x * 0.38, 0.32, z * 0.39 - 0.02],
          [x * 0.24, 0.58, z * 0.36 - 0.14],
          [0, 0.8, -0.35],
        ],
        [0.115, 0.11, 0.09],
        i % 2 ? shade : deep,
      );
    }
    // Lush, billowing high sweeping ponytail (central plume + dynamic side strands).
    strand(
      [
        [0, 0.81, -0.38],
        [0.05, 0.99, -0.6],
        [0.12, 0.68, -0.82],
        [0.19, 0.18, -0.9],
        [0.27, -0.3, -0.85],
      ],
      [0.145, 0.195, 0.19, 0.135, 0.032],
      hi,
      8,
    );
    strand(
      [
        [-0.03, 0.82, -0.4],
        [-0.13, 0.92, -0.64],
        [-0.17, 0.56, -0.85],
        [-0.14, 0.08, -0.94],
        [-0.06, -0.22, -0.92],
      ],
      [0.11, 0.14, 0.13, 0.09, 0.025],
      mid,
      7,
    );
    strand(
      [
        [0.05, 0.8, -0.4],
        [0.18, 0.89, -0.62],
        [0.25, 0.5, -0.78],
        [0.32, 0.04, -0.78],
      ],
      [0.105, 0.135, 0.12, 0.028],
      shade,
      7,
    );
  } else if (style === 'braid') {
    // Soft parted bangs + smooth nape + twin sculpted shoulder braids.
    for (const k of [-1, 1]) {
      strand(
        [
          [k * 0.04, 0.85, 0.27],
          [k * 0.21, 0.72, 0.41],
          [k * 0.36, 0.55, 0.35],
        ],
        [0.105, 0.078, 0.028],
        hi,
      );
      if (singleBraid && k < 0) continue;
      for (let i = 0; i < 6; i++) {
        const x = k * 0.445,
          y = 0.34 - 0.138 * i,
          z = 0.14 + 0.035 * i;
        const dx = (i % 2 ? 1 : -1) * k * 0.062;
        strand(
          [
            [x - dx, y + 0.09, z - 0.03],
            [x, y, z + 0.07],
            [x + dx, y - 0.09, z],
          ],
          [0.074, 0.115 - i * 0.008, 0.066],
          i % 2 ? shade : hi,
        );
      }
      strand(
        [
          [k * 0.45, -0.42, 0.33],
          [k * 0.42, -0.62, 0.35],
        ],
        [0.075, 0.02],
        mid,
      );
    }
    for (let i = 0; i < 7; i++) {
      const a = 1.55 + (i / 6) * (TAU - 3.1);
      const x = Math.sin(a);
      const z = Math.cos(a);
      strand(
        [
          [x * 0.39, 0.6, z * 0.4 - 0.03],
          [x * 0.4, 0.26, z * 0.41 - 0.04],
        ],
        [0.135, 0.095],
        i % 2 ? shade : mid,
      );
    }
  }
  return s.geometry();
}

function coversCrown(gear: CharacterAppearance3D['headgear']) {
  return gear === 'knightPlume' || gear === 'kettleHelm' || gear === 'wizardHat' || gear === 'inquisitorHat';
}

// CPU templates only; every submitted geometry is an independent disposable clone.
const templates = new Map<Style | 'sideBraid', THREE.BufferGeometry>();
export function buildHairMesh(style: Style, color = '#57352c', opts: Options = {}): THREE.Mesh | null {
  if (style === 'bald') return null;
  const singleBraid = style === 'braid' && opts.portraitId === 'rival-cleric';
  const cut = singleBraid ? 'sideBraid' : style;
  let template = templates.get(cut);
  if (!template) {
    template = locks(style, singleBraid);
    templates.set(cut, template);
  }
  const mat = hook(
    new THREE.MeshStandardMaterial({ color, vertexColors: true }),
    opts,
    style === 'hood' ? 'cloth' : 'character',
  );
  const hair = new THREE.Mesh(template.clone(), mat);
  // Silhouette variants share a template; only deform the owned geometry, not the cached scalp.
  const portrait = opts.portraitId;
  if (portrait) {
    const p = hair.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const crown = THREE.MathUtils.smoothstep(y, 0.62, 1);
      const tail = THREE.MathUtils.smoothstep(-y, 0, 0.6);
      if (portrait === 'bandit-captain') p.setXYZ(i, x + 0.22 * crown, y + 0.06 * crown, z - 0.18 * crown);
      if (portrait === 'iron-king') p.setXYZ(i, x * (1 - 0.14 * crown), y - 0.15 * crown, z * (1 - 0.2 * crown));
      if (portrait === 'dark-archmage') p.setXYZ(i, x * (1 - 0.12 * crown), y - 0.11 * tail, z - 0.12 * tail);
      if (portrait === 'kairen-irsan') p.setXYZ(i, x + 0.08 * crown, y, z - 0.1 * crown);
      if (portrait === 'ilvera-tess' || portrait === 'lissa-magpie')
        p.setX(i, x + tail * (portrait === 'ilvera-tess' ? -0.22 : 0.14));
      if (portrait === 'pim-okar') p.setXYZ(i, x * (1 - 0.13 * tail), y + 0.13 * tail, z);
      if (portrait === 'siren-infinite') p.setXYZ(i, x - 0.16 * crown, y + 0.08 * crown, z);
      if (portrait === 'rival-captain') p.setXYZ(i, x - 0.17 * crown, y + 0.036 * crown, z - 0.15 * crown);
      if (portrait === 'caravan-captain' || portrait === 'horven-dol')
        p.setXYZ(i, x + 0.12 * crown, y - 0.049 * crown, z - 0.16 * crown);
      if (portrait === 'rival-mage') p.setXYZ(i, x + 0.26 * tail, y - 0.28 * tail, z - 0.07 * tail);
      if (portrait === 'tamir-vale' && style === 'short')
        p.setXYZ(i, x - 0.115 * crown, y + crown * 0.062, z - crown * 0.09);
      if (portrait === 'eugene-reincarnated' && style === 'spiky')
        p.setXYZ(i, x + 0.1 * crown, y - crown * 0.035, z - 0.14 * crown);
      if (portrait === 'amy-crimson' && style === 'long') p.setX(i, x - 0.18 * tail + 0.08 * crown);
      if (portrait === 'sienna-archmage' && style === 'long')
        p.setXYZ(i, x * (1 + tail * 0.19), y - 0.16 * tail, z - 0.05 * tail);
    }
    hair.geometry.computeVertexNormals();
    hair.geometry.computeBoundingSphere();
    hair.geometry.computeBoundingBox();
  }
  // Tuck roots and high-volume locks under solid hats; leave the bangs and lengths visible.
  if (coversCrown(opts.headgear)) {
    const p = hair.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i),
        x = p.getX(i),
        z = p.getZ(i);
      const tuck = THREE.MathUtils.smoothstep(y, 0.38, 0.67);
      const width = 1 - tuck * 0.48;
      p.setXYZ(i, x * width, y > 0.56 ? 0.56 + (y - 0.56) * 0.43 : y, z * width);
    }
    hair.geometry.computeVertexNormals();
    hair.geometry.computeBoundingSphere();
    hair.geometry.computeBoundingBox();
  }
  // Deformed portrait locks can collapse at the tip. Never send zero normals to the toon pass.
  sanitizeGeometryNormals(hair.geometry);
  hair.name = `hair:${style}`;
  hair.castShadow = hair.receiveShadow = true;
  if (style === 'twinTails' && !coversCrown(opts.headgear)) {
    const bow = new Sculpt();
    for (const k of [-1, 1]) {
      for (const j of [-1, 1]) {
        bow.rod(white, [k * 0.524, 0.841, -0.068], [k * (0.524 + j * 0.124), 0.932, -0.051], 0.025, 0.077, 6);
        bow.rod('#ece1ff', [k * 0.524, 0.841, -0.068], [k * (0.578 + j * 0.081), 0.605, 0.022], 0.026, 0.048, 5);
      }
      bow.gem(white, k * 0.524, 0.841, -0.027, 0.069, 0.085, 0.056);
    }
    const ribbons = new THREE.Mesh(
      bow.geometry(),
      hook(new THREE.MeshStandardMaterial({ color: opts.accentColor ?? '#e8bc58', vertexColors: true }), opts, 'metal'),
    );
    ribbons.name = 'hair:ribbons';
    hair.add(ribbons);
  }
  if (style === 'braid' || (style === 'ponytail' && !coversCrown(opts.headgear))) {
    const s = new Sculpt();
    if (style === 'braid')
      for (const k of singleBraid ? [1] : [-1, 1])
        s.gem(singleBraid ? '#fff5cf' : '#d94862', k * 0.45, -0.41, 0.33, 0.14, 0.058, 0.095);
    else {
      s.rod('#4a2d22', [0, 0.8, -0.38], [0.015, 0.84, -0.43], 0.175, 0.175, 8);
      s.rod('#e8bc58', [0.01, 0.825, -0.41], [0.025, 0.865, -0.465], 0.185, 0.185, 8);
    }
    hair.add(new THREE.Mesh(s.geometry(), hook(new THREE.MeshStandardMaterial({ vertexColors: true }), opts)));
  }
  return hair;
}

/** Release only owned buffers/materials, never the hook's ramp or the GLB's shared texture. */
export function disposeParts(o: THREE.Object3D) {
  o.removeFromParent();
  o.traverse((n) => {
    if (!(n instanceof THREE.Mesh)) return;
    n.geometry.dispose();
    for (const m of Array.isArray(n.material) ? n.material : [n.material]) m.dispose();
  });
}

function dye(name: string): Dye | undefined {
  if (/cloak|cape|mantle/i.test(name)) return 'cloakColor';
  if (/skin|face|head|ears|hands/i.test(name)) return 'skinTone';
  if (/accent|gold|trim|buckle|brooch/i.test(name)) return 'accentColor';
  if (/secondary|pants|trouser|boot|belt|leg|glove/i.test(name)) return 'outfitSecondary';
  if (/primary|torso|chest|body|tunic|shirt|robe|jacket/i.test(name)) return 'outfitPrimary';
  return undefined;
}

function cape() {
  const s = new Sculpt();
  // Tucked tapered cloak silhouette: stays cleanly behind the torso/arms without poking past hands or staff.
  s.relief(
    white,
    [
      [-0.245, 0.18],
      [0.245, 0.18],
      [0.31, -0.55],
      [0.2, -0.515],
      [0.085, -0.65],
      [-0.12, -0.585],
      [-0.3, -0.625],
    ],
    -0.305,
    0.048,
    0.018,
  );
  for (const k of [-1, 1]) {
    s.rod('#dbd9ef', [k * 0.2, 0.145, -0.275], [k * 0.22, 0.132, 0.035], 0.076, 0.052);
    // Two bands taper into the swallowtail and frame a faceted clasp. Baked into the cape draw.
    s.rod('#ada5ca', [k * 0.206, 0.1, -0.35], [k * 0.25, -0.51, -0.351], 0.019, 0.012, 5);
    s.rod('#d4cde8', [k * 0.206, 0.1, -0.35], [0, -0.06, -0.35], 0.018, 0.017, 5);
  }
  s.gem('#fff1bd', 0, -0.065, -0.355, 0.058, 0.098, 0.024);
  const g = s.geometry();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setZ(i, pos.getZ(i) + Math.min(0, y) * (0.34 + 0.045 * Math.cos(pos.getX(i) * 20)));
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

function sculptToon(
  s: Sculpt,
  name: string,
  color: string | THREE.Color,
  opts: Options,
  tag: 'appearanceSpecies' | 'appearanceOutfit',
  glow?: { emissive: THREE.Color; emissiveIntensity: number },
): THREE.Mesh {
  const kind = /:(plates|trim)$/.test(name) ? 'metal' : tag === 'appearanceOutfit' ? 'cloth' : 'character';
  const mat = hook(new THREE.MeshStandardMaterial({ color, vertexColors: true, ...glow }), opts, kind);
  const mesh = new THREE.Mesh(s.geometry(), mat);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = !glow;
  mesh.userData[tag] = true;
  return mesh;
}

// Outlines in the plane of the ear, from the temple around the helix to the lobe.
const earProfiles = {
  elf: [
    [0, 0.49],
    [0.2, 0.55],
    [0.46, 0.694],
    [0.315, 0.483],
    [0.188, 0.367],
    [0.103, 0.33],
    [0, 0.362],
  ],
  gnome: [
    [0, 0.47],
    [0.16, 0.522],
    [0.388, 0.552],
    [0.337, 0.432],
    [0.21, 0.331],
    [0.114, 0.319],
    [0, 0.379],
  ],
  halfling: [
    [0, 0.46],
    [0.161, 0.516],
    [0.252, 0.525],
    [0.27, 0.49],
    [0.23, 0.396],
    [0.135, 0.342],
    [0, 0.356],
  ],
  tiefling: [
    [0, 0.46],
    [0.211, 0.46],
    [0.429, 0.524],
    [0.29, 0.353],
    [0.152, 0.275],
    [0, 0.321],
  ],
  dwarf: [
    [0, 0.47],
    [0.135, 0.513],
    [0.22, 0.485],
    [0.231, 0.387],
    [0.166, 0.277],
    [0.082, 0.263],
    [0, 0.321],
  ],
} as const;

function buildEarMesh(shape: keyof typeof earProfiles, a: CharacterAppearance3D, opts: Options) {
  const s = new Sculpt();
  const tone = a.skinTone;
  const rose = mix(tone, '#b14d45', 0.28);
  const shade = mix(tone, '#451c2b', 0.5);
  for (const k of [-1, 1]) {
    const ear = new Sculpt();
    const outline = earProfiles[shape];
    const depth = shape === 'dwarf' ? 0.116 : 0.068;
    const front = depth / 2 + 0.019;
    ear.relief(
      tone,
      outline.map(([x, y]) => [k * x, y]),
      0,
      depth,
      0.016,
    );
    ear.relief(
      shade,
      outline.map(([x, y]) => [k * (0.057 + x * 0.66), 0.41 + (y - 0.41) * 0.62]),
      front,
      0.01,
      0.004,
    );
    const [x, y] = outline[2];
    ear.add(
      rose,
      ribbon(
        [
          [k * 0.095, 0.361, front],
          [k * 0.142, 0.44, front + 0.019],
          [k * x * 0.72, 0.413 + (y - 0.41) * 0.56, front],
        ],
        [0.035, 0.019, 0.005],
        6,
      ),
    );
    if (shape === 'elf') {
      // A dangling leaf in a gold bezel, set forward of the lower rim.
      ear.add('#ffd46c', new THREE.TorusGeometry(0.042, 0.011, 5, 12), k * 0.201, 0.342, front);
      ear.gem('#ffd46c', k * 0.201, 0.248, front, 0.041, 0.078, 0.022);
      ear.gem(a.accentColor, k * 0.201, 0.248, front + 0.015, 0.029, 0.058, 0.023);
    } else if (shape === 'dwarf') {
      ear.gem('#ffca62', k * 0.154, 0.315, front, 0.041, 0.044, 0.027);
    }
    s.append(
      ear
        .geometry()
        .rotateY(k * 0.47)
        .translate(k * 0.364, 0, 0.116),
    );

    if (shape === 'halfling') {
      // Warm, upswept dimples just beneath the lower lids.
      s.add(
        rose,
        ribbon(
          [skin(k * 0.164, 0.245), skin(k * 0.229, 0.254, 0.016), skin(k * 0.277, 0.281)],
          [0.011, 0.035, 0.008],
          7,
        ),
      );
    }
  }
  if (shape === 'gnome') s.add(rose, new THREE.SphereGeometry(1, 10, 7).scale(0.069, 0.054, 0.072), ...skin(0, 0.266));
  if (shape === 'dwarf') {
    // Narrow at eye level; flare into a chamfered nose above the moustache.
    s.add(tone, ribbon([skin(0, 0.495, -0.018), skin(0, 0.352, 0.015), [0, 0.278, 0.468]], [0.039, 0.045, 0.056], 8));
    s.add(rose, new THREE.DodecahedronGeometry().scale(0.092, 0.06, 0.081), 0, 0.263, 0.459);
    browRidges(s, tone, 0.052);
    for (const k of [-1, 1]) {
      s.add(
        a.hairColor,
        ribbon(
          [
            skin(k * 0.057, 0.514, 0.039),
            skin(k * 0.169, 0.573, 0.085),
            skin(k * 0.297, 0.566, 0.047),
            skin(k * 0.349, 0.528),
          ],
          [0.032, 0.052, 0.037, 0.008],
          7,
        ),
      );
      s.add(
        tone,
        new THREE.DodecahedronGeometry().scale(0.097, 0.066, 0.067).rotateY(k * 0.85),
        ...skin(k * 0.338, 0.253, -0.023),
      );
    }
  }
  return sculptToon(s, `species:${shape}:${shape === 'dwarf' ? 'features' : 'ears'}`, white, opts, 'appearanceSpecies');
}

function buildDwarfBeard(a: CharacterAppearance3D, opts: Options): THREE.Group {
  const group = new THREE.Group();
  group.name = 'species:dwarf:beardGroup';
  group.userData.appearanceSpecies = true;

  const hair = new Sculpt();
  // Slightly warmer, deeper vertex palette than scalp hair (#ffffff/#e1e1ea) for subtle tonal separation.
  const crest = '#eee5db';
  const hi = '#dfd4c9';
  const mid = '#bfb2a8';
  const low = '#9c8f88';

  // Lower lids end at y=.286. Sweep the moustache *under* the nose, not through the eyes.
  hair.add(low, new THREE.SphereGeometry(1, 12, 8).scale(0.289, 0.122, 0.146), 0, 0.098, 0.352);
  for (const k of [-1, 1]) {
    hair.add(
      mid,
      ribbon(
        [
          [k * 0.391, 0.33, 0.181],
          [k * 0.364, 0.107, 0.272],
          [k * 0.236, 0.05, 0.397],
          [k * 0.182, -0.058, 0.467],
        ],
        [0.052, 0.115, 0.118, 0.056],
        8,
      ),
    );
    hair.add(
      crest,
      ribbon(
        [
          [k * 0.031, 0.18, 0.435],
          [k * 0.12, 0.205, 0.512],
          [k * 0.218, 0.063, 0.421],
          [k * 0.325, 0.145, 0.329],
        ],
        [0.046, 0.094, 0.075, 0.012],
        8,
      ),
    );
  }

  // Alternating diagonal locks interleave in front of the keel. With the .78 head
  // scale the heavy breastplate jewel reaches z=.405 in these neck coordinates.
  const braid = (x: number, z: number, step: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const y = 0.054 - i * step;
      const r = step * (1.04 - 0.055 * i);
      const dx = (i % 2 ? 1 : -1) * (x < 0 ? -r : r);
      hair.add(
        i % 2 ? mid : hi,
        ribbon(
          [
            [x - dx, y + step * 0.6, z - r * 0.55],
            [x, y, z + r],
            [x + dx, y - step * 0.6, z - r * 0.44],
          ],
          [r * 0.68, r * 1.27, r * 0.76],
          7,
        ),
      );
    }
  };
  const centerZ = 0.544;
  const sideZ = 0.494;
  braid(0, centerZ, 0.071, 6);
  for (const k of [-1, 1]) {
    braid(k * 0.184, sideZ, 0.049, 5);
    hair.add(
      mid,
      ribbon(
        [
          [k * 0.184, -0.156, sideZ],
          [k * 0.21, -0.237, 0.483],
          [k * 0.165, -0.306, 0.449],
        ],
        [0.048, 0.062, 0.012],
        7,
      ),
    );
    hair.add(
      hi,
      ribbon(
        [
          [k * 0.033, -0.296, centerZ],
          [k * 0.038, -0.392, 0.541],
          [k * 0.083, -0.456, 0.477],
        ],
        [0.048, 0.072, 0.016],
        7,
      ),
    );
  }
  group.add(sculptToon(hair, 'species:dwarf:beard', a.hairColor, opts, 'appearanceSpecies'));

  // Gleaming forged golden beard clasps (independent of hairColor so gold always pops!).
  const clasp = new Sculpt();
  const goldHi = '#f7cf62';
  const goldMid = '#d89f38';
  // Raised rims and mirrored chevron runes frame the swatch-dyed stone.
  clasp.drum(goldMid, 0, -0.076, centerZ, 0.12, 0.12, 0.086);
  clasp.gem('#703d26', 0, -0.076, centerZ + 0.122, 0.062, 0.078, 0.028);
  clasp.gem(a.accentColor, 0, -0.076, centerZ + 0.139, 0.046, 0.058, 0.036);
  clasp.drum(goldMid, 0, -0.298, centerZ, 0.096, 0.096, 0.062);
  for (const k of [-1, 1]) {
    clasp.drum(goldHi, 0, -0.076 + k * 0.044, centerZ, 0.13, 0.13, 0.018);
    clasp.drum(goldHi, 0, -0.298 + k * 0.029, centerZ, 0.101, 0.101, 0.012);
    clasp.drum(goldHi, k * 0.184, -0.153, sideZ, 0.071, 0.075, 0.056);
    clasp.drum(goldMid, k * 0.184, -0.12, sideZ, 0.08, 0.08, 0.014);
    for (const j of [-1, 1])
      clasp.rod(
        '#fff1aa',
        [k * 0.056, -0.076, centerZ + 0.109],
        [k * 0.086, -0.076 + j * 0.033, centerZ + 0.088],
        0.01,
        0.006,
        4,
      );
  }
  group.add(sculptToon(clasp, 'species:dwarf:clasp', white, opts, 'appearanceSpecies'));
  return group;
}

function buildTieflingHorns(a: CharacterAppearance3D, opts: Options): THREE.Mesh {
  const s = new Sculpt();
  const hornTint = mix('#291c30', a.skinTone, 0.17);
  for (const k of [-1, 1]) {
    // Grow through the temples, then curl inwards above the fringe. Seat both
    // bands on actual sweep rings so they follow the changing taper and angle.
    const horn = ribbon(
      [
        [k * 0.218, 0.697, 0.211],
        [k * 0.447, 0.895, 0.334],
        [k * 0.652, 1.012, 0.085],
        [k * 0.591, 1.139, -0.333],
        [k * 0.354, 1.329, -0.415],
      ],
      [0.113, 0.121, 0.093, 0.044, 0.006],
      9,
      (t, center, tangent, r) => {
        if (t !== 0.3 && t !== 0.5) return;
        const edge = (d: number): Point => center.clone().addScaledVector(tangent, d).toArray();
        s.rod(t === 0.3 ? a.accentColor : '#ffd587', edge(-0.02), edge(0.02), r * 1.18, r * 1.09, 9);
      },
    );
    s.add(hornTint, horn);
  }
  return sculptToon(s, 'species:tiefling:horns', white, opts, 'appearanceSpecies');
}

function buildTieflingTail(skinTone: string, opts: Options): THREE.Mesh {
  const s = new Sculpt();
  // Graceful S-curved devil tail emerging behind waist/cape and curling upward along the hero's side.
  const curvePts: Point[] = [
    [0, -0.26, -0.18],
    [0.06, -0.4, -0.34],
    [0.19, -0.56, -0.52],
    [0.39, -0.62, -0.6],
    [0.59, -0.5, -0.56],
    [0.7, -0.28, -0.46],
    [0.72, -0.06, -0.38],
    [0.65, 0.12, -0.32],
  ];
  const radii = [0.062, 0.056, 0.05, 0.044, 0.04, 0.036, 0.032, 0.028];
  s.add(white, ribbon(curvePts, radii, 8));

  // Sculpted bevelled spade tip aligned with the final tail tangent.
  const prev = new THREE.Vector3(...(curvePts[curvePts.length - 2] as Point));
  const tipBase = new THREE.Vector3(...(curvePts[curvePts.length - 1] as Point));
  const tangent = tipBase.clone().sub(prev).normalize();
  const spadeShape = new THREE.Shape(
    [
      [0, -0.04],
      [0.085, -0.09],
      [0.115, 0.0],
      [0.055, 0.12],
      [0, 0.24],
      [-0.055, 0.12],
      [-0.115, 0.0],
      [-0.085, -0.09],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  const spadeGeo = new THREE.ExtrudeGeometry(spadeShape, {
    depth: 0.03,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 1,
  });
  spadeGeo.translate(0, 0, -0.015);
  spadeGeo.rotateY(0.35);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
  spadeGeo.applyQuaternion(q);
  s.add('#dcd0dc', spadeGeo, tipBase.x, tipBase.y, tipBase.z);

  const spineGeo = new THREE.ConeGeometry(0.034, 0.2, 4);
  spineGeo.translate(0, 0.1, 0);
  spineGeo.applyQuaternion(q);
  s.add(white, spineGeo, tipBase.x, tipBase.y, tipBase.z);

  return sculptToon(s, 'species:tiefling:tail', skinTone, opts, 'appearanceSpecies');
}

function mix(a: string, b: string, t: number) {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

// Follow the same curved forehead as the eye ink. The low edge stops above the lids.
function browRidges(s: Sculpt, color: string, thickness: number) {
  for (const k of [-1, 1]) {
    const arch = skin(k * 0.182, 0.545, 0.012);
    s.rod(color, skin(k * 0.048, 0.503), arch, thickness * 0.66, thickness, 5);
    s.rod(color, arch, skin(k * 0.314, 0.548), thickness, thickness * 0.38, 5);
  }
}

function buildDragonbornHead(a: CharacterAppearance3D, opts: Options) {
  const s = new Sculpt();
  const scale = mix(a.skinTone, a.accentColor, 0.24);
  const horn = mix(scale, '#231a29', 0.71);
  const ridge = mix(scale, '#ffebbd', 0.28);
  const ink = mix(a.skinTone, '#180f20', 0.92);
  browRidges(s, scale, 0.059);

  // Chamfered muzzle in plan view. Recess the bite line between the two bevels.
  const muzzle = new Sculpt();
  const jaw = (w: number, z: number): [number, number][] => [
    [-0.25, 0.21],
    [0.25, 0.21],
    [w, z - 0.08],
    [w * 0.62, z],
    [-w * 0.62, z],
    [-w, z - 0.08],
  ];
  muzzle.relief(mix(a.skinTone, ridge, 0.22), jaw(0.142, 0.623), -0.084, 0.046, 0.024);
  muzzle.relief(ink, jaw(0.16, 0.645), -0.139, 0.015, 0.006);
  muzzle.relief(a.skinTone, jaw(0.15, 0.64), -0.204, 0.065, 0.024);
  s.append(muzzle.geometry().rotateX(Math.PI / 2));
  s.gem(scale, 0, 0.249, 0.429, 0.113, 0.107, 0.195);
  s.gem(ridge, 0, 0.547, 0.438, 0.07, 0.118, 0.039);
  for (const k of [-1, 1]) {
    s.gem(ink, k * 0.083, 0.229, 0.661, 0.026, 0.019, 0.015, k * 0.3);
    s.rod(scale, [k * 0.184, 0.152, 0.423], [k * 0.424, 0.245, 0.186], 0.079, 0.036, 5);
    s.gem(scale, ...skin(k * 0.322, 0.366), 0.052, 0.086, 0.039, k * 0.75);

    // Straight, telescoping horn scutes with light catching on each growth ring.
    const axis = (t: number): Point => [k * (0.32 + t * 0.36), 0.681 + t * 0.517, 0.094 - t * 0.987];
    for (let i = 0; i < 4; i++) {
      const t = i * 0.18;
      const r = 0.146 - t * 0.124;
      s.rod(horn, axis(t), axis(i === 3 ? 1 : t + 0.2), r, i === 3 ? 0.005 : r - 0.037, 7);
      s.rod(i === 0 ? scale : ridge, axis(t), axis(t + 0.032), r * 1.06, r, 7);
    }
    // Scalloped fan behind the cheek. The ribs project past the web into three points.
    const fin = new Sculpt();
    fin.relief(
      scale,
      [
        [0, 0.2],
        [k * 0.11, 0.51],
        [k * 0.5, 0.647],
        [k * 0.38, 0.46],
        [k * 0.525, 0.402],
        [k * 0.337, 0.301],
        [k * 0.418, 0.177],
        [k * 0.183, 0.207],
      ],
      0,
      0.04,
      0.009,
    );
    for (const [x, y, root] of [
      [0.56, 0.68, 0.453],
      [0.575, 0.4, 0.34],
      [0.46, 0.16, 0.239],
    ] as const) {
      fin.rod(ridge, [k * 0.043, root, 0.016], [k * x, y, 0], 0.054, 0.004, 5);
    }
    s.append(
      fin
        .geometry()
        .rotateY(k * 0.65)
        .translate(k * 0.355, 0, 0.131),
    );
  }
  return sculptToon(s, 'species:dragonborn:head', white, opts, 'appearanceSpecies');
}

function buildDragonbornTail(a: CharacterAppearance3D, opts: Options) {
  const s = new Sculpt();
  // Low lateral sweep rather than the tiefling's upright hook. Dorsal plates follow
  // the top of the actual sweep rings, shrinking with the tail all the way to the tip.
  const ridge = mix(a.skinTone, a.accentColor, 0.47);
  const tail = ribbon(
    [
      [0, -0.245, -0.155],
      [0, -0.374, -0.61],
      [0.22, -0.74, -0.94],
      [0.685, -0.765, -0.873],
      [0.904, -0.553, -0.604],
      [0.913, -0.382, -0.415],
    ],
    [0.188, 0.186, 0.15, 0.109, 0.056, 0.009],
    10,
    (t, center, tangent, r) => {
      if (t < 0.25 || t === 1) return;
      const base = new THREE.Vector3(0, 1, 0)
        .projectOnPlane(tangent)
        .setLength(r * 0.68)
        .add(center);
      const plate = new THREE.OctahedronGeometry()
        .scale(r * 0.42, r, r * 0.68)
        .rotateX(0.52)
        .rotateY(Math.atan2(tangent.x, tangent.z));
      s.add(ridge, plate, base.x, base.y, base.z);
    },
  );
  s.add(a.skinTone, tail);
  return sculptToon(s, 'species:dragonborn:tail', white, opts, 'appearanceSpecies');
}

function buildGoliath(a: CharacterAppearance3D, opts: Options) {
  const face = new Sculpt();
  const shoulders = new Sculpt();
  const slate = mix(a.skinTone, '#293651', 0.78);
  const vein = mix(slate, a.accentColor, 0.36);
  const rock = mix(a.skinTone, '#8190a3', 0.39);
  browRidges(face, mix(rock, slate, 0.52), 0.066);
  // Broken basalt diamonds wrap from the temples down to a forked mountain rune.
  for (const k of [-1, 1]) {
    for (const [x, y, r] of [
      [0.322, 0.5, 0.06],
      [0.391, 0.421, 0.052],
      [0.343, 0.348, 0.044],
    ] as const) {
      face.gem(slate, ...skin(k * x, y), r, r * 1.56, r * 0.65, k * 0.9);
    }
    const peak = skin(k * 0.281, 0.279, 0.012);
    face.rod(slate, skin(k * 0.158, 0.139), peak, 0.01, 0.031, 4);
    face.rod(slate, peak, skin(k * 0.329, 0.207), 0.027, 0.009, 4);
    face.gem(vein, ...skin(k * 0.243, 0.157), 0.043, 0.066, 0.024, k * 0.78);

    // Nest a stepped outcrop against the rear seam of each pauldron, away from the gorget.
    const heavy = a.outfitStyle === 'heavy';
    const height = heavy ? 0.323 : a.outfitStyle === 'medium' ? 0.255 : 0.221;
    for (let i = 0; i < 3; i++) {
      const x = k * ((heavy ? 0.363 : 0.295) + i * 0.097);
      const y = height - 0.037 * i;
      const r = 0.126 - i * 0.019;
      shoulders.add(
        i === 1 ? slate : rock,
        new THREE.DodecahedronGeometry(r).scale(0.79, 1.28, 0.86).rotateZ(-k * 0.48),
        x,
        y,
        -0.081,
      );
      shoulders.gem(vein, x + k * 0.032, y + r * 0.74, -0.022, r * 0.33, r * 0.64, r * 0.32);
    }
  }
  return {
    marks: sculptToon(face, 'species:goliath:marks', white, opts, 'appearanceSpecies'),
    lithoderms: sculptToon(shoulders, 'species:goliath:lithoderms', white, opts, 'appearanceSpecies'),
  };
}

function buildOrcFeatures(skinTone: string, opts: Options) {
  const s = new Sculpt();
  const shade = mix(skinTone, '#341d30', 0.45);
  browRidges(s, mix(skinTone, shade, 0.33), 0.049);
  for (const k of [-1, 1]) {
    // Cut a V out of the lower helix. The darker concha stops short of the notch.
    const ear = new Sculpt();
    ear.relief(
      skinTone,
      [
        [0, 0.465],
        [k * 0.192, 0.503],
        [k * 0.491, 0.545],
        [k * 0.359, 0.411],
        [k * 0.287, 0.424],
        [k * 0.308, 0.365],
        [k * 0.156, 0.26],
        [0, 0.285],
      ],
      0,
      0.074,
      0.013,
    );
    ear.relief(
      shade,
      [
        [k * 0.063, 0.429],
        [k * 0.394, 0.502],
        [k * 0.222, 0.407],
        [k * 0.16, 0.31],
      ],
      0.05,
      0.012,
      0.005,
    );
    ear.rod(skinTone, [k * 0.08, 0.308, 0.036], [k * 0.21, 0.438, 0.052], 0.044, 0.01);
    s.append(
      ear
        .geometry()
        .rotateY(k * 0.39)
        .translate(k * 0.364, 0, 0.052),
    );

    // Broad roots sunk into the jaw, recurved tips just below the lower lids.
    s.add(
      '#fff0cb',
      ribbon(
        [
          skin(k * 0.142, 0.097, -0.018),
          [k * 0.153, 0.124, 0.408],
          [k * 0.172, 0.201, 0.458],
          [k * 0.202, 0.271, 0.407],
        ],
        [0.05, 0.055, 0.036, 0.004],
        8,
      ),
    );
  }
  return sculptToon(s, 'species:orc:features', white, opts, 'appearanceSpecies');
}

function buildAasimar(accent: string, crown: number, opts: Options) {
  const halo = new Sculpt();
  const wings = new Sculpt();
  const gold = mix('#ffb537', accent, 0.26);
  const light = mix(gold, '#fffbea', 0.52);
  const emissive = new THREE.Color(gold);
  // Tilt the nimbus so it reads as an ellipse even on the front-facing turntable.
  const y = crown + 0.19;
  halo.add(gold, new THREE.TorusGeometry(0.46, 0.024, 7, 48).rotateX(Math.PI / 2 + 0.224), 0, y, -0.094);
  halo.gem(light, 0, y - 0.102, 0.355, 0.046, 0.083, 0.037);
  halo.gem(light, 0, y - 0.102, 0.355, 0.094, 0.024, 0.038);
  for (const k of [-1, 1]) {
    halo.gem(light, k * 0.46, y, -0.094, 0.067, 0.044, 0.044);
    // Layer short coverts over long, swept flight feathers. Keep the rear edge
    // between the cloak and the plane of a stowed bow.
    const fan = new Sculpt();
    const tips = [
      [0.56, 0.66],
      [0.62, 0.483],
      [0.615, 0.301],
      [0.57, 0.122],
      [0.467, -0.045],
    ] as const;
    for (const [i, [x, tip]] of tips.entries()) {
      const y = 0.18 - i * 0.034;
      const z = i * 0.027;
      fan.relief(
        i % 2 ? gold : light,
        [
          [0, y],
          [k * x * 0.53, y + (tip - y) * 0.55 + 0.058],
          [k * x, tip],
          [k * (x - 0.095), tip - 0.136],
          [k * x * 0.52, y + (tip - y) * 0.32 - 0.055],
          [0, y - 0.071],
        ],
        z,
        0.04,
        0.011,
      );
      fan.rod(gold, [k * 0.069, y - 0.044, z + 0.031], [k * (x - 0.053), tip - 0.059, z + 0.031], 0.016, 0.002, 5);
    }
    wings.append(
      fan
        .geometry()
        .rotateY(k * 0.39)
        .translate(k * 0.114, 0, -0.351),
    );
    wings.gem(gold, k * 0.246, 0.118, -0.433, 0.115, 0.167, 0.05, -k * 0.34);
    wings.gem(light, k * 0.246, 0.118, -0.471, 0.067, 0.102, 0.035);
  }
  return {
    halo: sculptToon(halo, 'species:aasimar:halo', white, opts, 'appearanceSpecies', {
      emissive,
      emissiveIntensity: 1.1,
    }),
    wings: sculptToon(wings, 'species:aasimar:wings', white, opts, 'appearanceSpecies', {
      emissive,
      emissiveIntensity: 0.38,
    }),
  };
}

function buildOutfitGroup(style: OutfitStyle, a: CharacterAppearance3D, opts: Options): THREE.Group {
  const group = new THREE.Group();
  group.name = `outfit:${style}`;
  group.userData.appearanceOutfit = true;

  if (style === 'robe') {
    // Flowing flared wizard/caster lower robe skirt, vertical pleats, draped mantle & high arcane collar.
    const cloth = new Sculpt();
    cloth.add(white, new THREE.CylinderGeometry(0.285, 0.5, 0.7, 14, 1, false).scale(1.07, 1, 0.84), 0, -0.56, 0);
    // Vertical sculpted cloth pleat folds around skirt perimeter.
    for (let i = 0; i < 8; i++) {
      const ang = (i * TAU) / 8 + 0.2;
      const sx = Math.sin(ang);
      const cz = Math.cos(ang);
      cloth.rod(
        i % 2 ? '#e0e0f0' : white,
        [sx * 0.305, -0.22, cz * 0.24],
        [sx * 0.515, -0.9, cz * 0.41],
        0.045,
        0.068,
        5,
      );
    }
    // Draped soft shoulder mantle shawl (zero bulky plate pauldrons!).
    cloth.add(
      '#f4f2fc',
      new THREE.CylinderGeometry(0.28, 0.42, 0.16, 12, 1, false).scale(1.08, 1, 0.8),
      0,
      0.165,
      -0.01,
    );
    // Dramatic upturned high arcane collar curving behind neck & shoulders.
    for (let i = 0; i < 7; i++) {
      const ang = Math.PI * 0.58 + (i / 6) * Math.PI * 0.84;
      const sx = Math.sin(ang);
      const cz = Math.cos(ang);
      const taper = 1 - Math.abs(i - 3) / 4.2;
      cloth.rod(
        i % 2 ? '#e6e4f2' : white,
        [sx * 0.26, 0.16, cz * 0.22 - 0.02],
        [sx * (0.33 + taper * 0.06), 0.33 + taper * 0.13, cz * (0.29 + taper * 0.05) - 0.04],
        0.062,
        0.048,
        6,
      );
    }
    group.add(sculptToon(cloth, 'outfit:robe:cloth', a.outfitPrimary, opts, 'appearanceOutfit'));

    // Academy sash/stole, waist silk belt, hem border, and arcane collar rim.
    const trim = new Sculpt();
    trim.add(
      white,
      new THREE.TorusGeometry(0.495, 0.026, 6, 18).rotateX(Math.PI / 2).scale(1.07, 1, 0.84),
      0,
      -0.895,
      0,
    );
    trim.add(
      '#f5e8c2',
      new THREE.TorusGeometry(0.295, 0.036, 6, 14).rotateX(Math.PI / 2).scale(1.08, 1, 0.82),
      0,
      -0.21,
      0,
    );
    // Flowing front academy stole stripes descending from shoulders down the robe skirt.
    for (const k of [-1, 1]) {
      trim.box(white, k * 0.16, 0.03, 0.235, 0.072, 0.42, 0.028);
      trim.rod('#d8ecff', [k * 0.16, 0.18, 0.255], [k * 0.16, -0.17, 0.255], 0.018, 0.018, 4);
      trim.rod(white, [k * 0.155, -0.22, 0.25], [k * 0.17, -0.84, 0.405], 0.038, 0.046, 5);
    }
    // High collar gilded inner rim tracing the archmage silhouette.
    for (let i = 0; i < 6; i++) {
      const a0 = Math.PI * 0.58 + (i / 6) * Math.PI * 0.84;
      const a1 = Math.PI * 0.58 + ((i + 1) / 6) * Math.PI * 0.84;
      const t0 = 1 - Math.abs(i - 3) / 4.2;
      const t1 = 1 - Math.abs(i + 1 - 3) / 4.2;
      trim.rod(
        white,
        [Math.sin(a0) * (0.33 + t0 * 0.06), 0.34 + t0 * 0.13, Math.cos(a0) * (0.29 + t0 * 0.05) - 0.04],
        [Math.sin(a1) * (0.33 + t1 * 0.06), 0.34 + t1 * 0.13, Math.cos(a1) * (0.29 + t1 * 0.05) - 0.04],
        0.022,
        0.022,
        5,
      );
    }
    // A band of compass stars following the skirt's taper, not a floating ring.
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      const x = 0.475 * Math.sin(a),
        z = 0.372 * Math.cos(a);
      trim.gem(white, x, -0.71, z, 0.028, 0.084, 0.028, a);
      trim.gem(white, x, -0.71, z, 0.059, 0.026, 0.029, a);
    }
    trim.gem('#7cd6ff', 0, 0.15, 0.27, 0.055, 0.075, 0.028);
    group.add(sculptToon(trim, 'outfit:robe:trim', a.accentColor, opts, 'appearanceOutfit'));
  } else if (style === 'light') {
    // Nimble adventurer split tunic coattails, lapel collar, bandolier & chunky belt pouches.
    const tunic = new Sculpt();
    for (const k of [-1, 1]) {
      // Split agile side-front coat tails (leaving legs completely free & dynamic!).
      tunic.box(white, k * 0.22, -0.36, 0.12, 0.17, 0.28, 0.12, 0.08, k * -0.18);
      tunic.box('#e2e0ec', k * 0.16, -0.38, -0.17, 0.19, 0.32, 0.1, -0.1, k * -0.14);
      // Agile turned scout lapels.
      tunic.box('#f2eef8', k * 0.14, 0.18, 0.21, 0.12, 0.09, 0.06, -0.3, k * -0.22);
    }
    group.add(sculptToon(tunic, 'outfit:light:tunic', a.outfitPrimary, opts, 'appearanceOutfit'));

    const gear = new Sculpt();
    // Diagonal leather baldric across torso.
    gear.rod(white, [-0.26, 0.22, 0.21], [0.26, -0.2, 0.22], 0.044, 0.044, 6);
    gear.rod('#d8d4e0', [0.26, -0.2, 0.22], [0.25, -0.22, -0.2], 0.038, 0.038, 6);
    gear.rod('#d8d4e0', [0.25, -0.22, -0.2], [-0.26, 0.22, -0.2], 0.042, 0.042, 6);
    // Two chunky waist belt pouches + rear hip potion/scroll satchel.
    for (const k of [-1, 1]) {
      gear.box(white, k * 0.31, -0.26, 0.08, 0.11, 0.14, 0.14, 0, k * -0.1);
      gear.box('#d8d4e0', k * 0.32, -0.205, 0.085, 0.12, 0.05, 0.15, 0, k * -0.1);
    }
    gear.drum('#e8e4ec', 0.24, -0.26, -0.19, 0.065, 0.065, 0.22, 8);
    group.add(sculptToon(gear, 'outfit:light:gear', a.outfitSecondary, opts, 'appearanceOutfit'));

    const trim = new Sculpt();
    // Braided cadet frogging and split gold-edged lapels.
    for (const k of [-1, 1]) {
      trim.rod(white, [k * 0.2, 0.23, 0.251], [0, 0.071, 0.272], 0.019);
      trim.rod(white, [k * 0.25, -0.21, 0.19], [k * 0.27, -0.49, 0.185], 0.018);
    }
    for (const y of [-0.13, -0.045, 0.04]) trim.box(white, 0, y, 0.269, 0.215, 0.023, 0.022);
    trim.gem(white, 0, 0.11, 0.275, 0.048, 0.072, 0.032);
    for (const k of [-1, 1]) {
      trim.gem(white, k * 0.37, -0.225, 0.085, 0.024, 0.03, 0.02);
    }
    group.add(sculptToon(trim, 'outfit:light:trim', a.accentColor, opts, 'appearanceOutfit'));
  } else if (style === 'medium') {
    // Layered brigandine / scale shoulder guards, reinforced chest yoke, and armored hip tassets.
    const plateTint = new THREE.Color(a.outfitSecondary).lerp(new THREE.Color('#b9c2d2'), 0.22);
    const plates = new Sculpt();
    for (const k of [-1, 1]) {
      // Two sleek overlapping shoulder lames (lighter than knight pauldrons).
      plates.add(
        white,
        new THREE.SphereGeometry(0.165, 10, 6, 0, TAU, 0, Math.PI * 0.54).scale(1.06, 0.9, 1.02),
        k * 0.38,
        0.165,
        0,
      );
      plates.add('#d6dae6', new THREE.CylinderGeometry(0.135, 0.152, 0.09, 10).scale(1.04, 1, 1.02), k * 0.4, 0.075, 0);
      // Layered waist armored tassets flanking sides & front corners.
      plates.box(white, k * 0.31, -0.32, 0.02, 0.085, 0.24, 0.26, 0, k * -0.14);
      plates.box('#d6dae6', k * 0.17, -0.33, 0.21, 0.18, 0.23, 0.06, -0.12, k * -0.06);
    }
    // Reinforced chest yoke & gorget lip.
    plates.box(white, 0, 0.09, 0.215, 0.44, 0.24, 0.065);
    plates.add('#dadde8', new THREE.TorusGeometry(0.195, 0.036, 6, 14).rotateX(Math.PI / 2), 0, 0.215, 0.01);
    group.add(sculptToon(plates, 'outfit:medium:plates', plateTint, opts, 'appearanceOutfit'));

    const trim = new Sculpt();
    for (const k of [-1, 1]) {
      trim.add(
        white,
        new THREE.TorusGeometry(0.165, 0.018, 5, 12).rotateX(Math.PI / 2).scale(1.06, 1, 1.02),
        k * 0.38,
        0.155,
        0,
      );
      trim.box(white, k * 0.17, -0.445, 0.228, 0.19, 0.03, 0.065, -0.12, k * -0.06);
      trim.box(white, k * 0.328, -0.435, 0.02, 0.09, 0.03, 0.27, 0, k * -0.14);
    }
    trim.box(white, 0, 0.09, 0.252, 0.045, 0.24, 0.024);
    trim.gem('#f7e4a8', 0, 0.12, 0.268, 0.048, 0.06, 0.025);
    group.add(sculptToon(trim, 'outfit:medium:trim', a.accentColor, opts, 'appearanceOutfit'));
  } else {
    // Bold sculpted knight pauldrons, paladin haute-pieces, beveled cuirass, heavy gorget & plate tassets.
    const steelTint = new THREE.Color(a.outfitSecondary).lerp(
      new THREE.Color('#c8d2e2'),
      a.portraitId === 'iron-king' ? 0.035 : 0.42,
    );
    const plates = new Sculpt();
    for (const k of [-1, 1]) {
      // Oversized heroic domed knight pauldrons + lower lame tier.
      plates.add(
        white,
        new THREE.SphereGeometry(0.215, 12, 7, 0, TAU, 0, Math.PI * 0.6).scale(1.12, 0.96, 1.08),
        k * 0.41,
        0.185,
        0,
      );
      plates.add('#d2d8e8', new THREE.CylinderGeometry(0.165, 0.19, 0.11, 10).scale(1.06, 1, 1.04), k * 0.44, 0.075, 0);
      // High upturned knight neck-guard flange (haute-piece).
      plates.box(white, k * 0.26, 0.275, 0.0, 0.055, 0.18, 0.24, 0, k * 0.24);
      // Broad beveled plate hip tassets.
      plates.box(white, k * 0.34, -0.37, 0.01, 0.095, 0.31, 0.31, 0, k * -0.18);
      plates.box('#d2d8e8', k * 0.19, -0.38, 0.225, 0.21, 0.3, 0.075, -0.14, k * -0.06);
    }
    // Sculpted beveled cuirass breastplate with central V-keel ridge + waist fauld hoop + gorget.
    plates.box(white, 0, 0.05, 0.22, 0.5, 0.36, 0.09);
    plates.box('#e4eaf4', 0, 0.06, 0.262, 0.24, 0.32, 0.048);
    plates.add('#d2d8e8', new THREE.CylinderGeometry(0.29, 0.325, 0.12, 12).scale(1.08, 1, 0.84), 0, -0.2, 0);
    plates.add(white, new THREE.CylinderGeometry(0.2, 0.26, 0.1, 12).scale(1.04, 1, 0.92), 0, 0.23, 0.01);
    group.add(sculptToon(plates, 'outfit:heavy:plates', steelTint, opts, 'appearanceOutfit'));

    const trim = new Sculpt();
    for (const k of [-1, 1]) {
      trim.add(
        white,
        new THREE.TorusGeometry(0.218, 0.025, 6, 14).rotateX(Math.PI / 2).scale(1.12, 1, 1.08),
        k * 0.41,
        0.16,
        0,
      );
      trim.gem(white, k * 0.49, 0.215, 0, 0.048, 0.056, 0.048);
      trim.box(white, k * 0.26, 0.365, 0, 0.07, 0.032, 0.255, 0, k * 0.24);
      trim.box(white, k * 0.365, -0.525, 0.01, 0.105, 0.036, 0.325, 0, k * -0.18);
      trim.box(white, k * 0.19, -0.53, 0.248, 0.225, 0.036, 0.085, -0.14, k * -0.06);
      trim.rod(white, [k * 0.24, 0.22, 0.27], [0, -0.12, 0.285], 0.024, 0.024, 5);
    }
    trim.add(
      white,
      new THREE.TorusGeometry(0.21, 0.024, 6, 14).rotateX(Math.PI / 2).scale(1.04, 1, 0.92),
      0,
      0.272,
      0.01,
    );
    trim.gem('#fff2bd', 0, 0.09, 0.292, 0.078, 0.105, 0.036);
    group.add(sculptToon(trim, 'outfit:heavy:trim', a.accentColor, opts, 'appearanceOutfit'));
  }
  return group;
}

interface Binding {
  mesh: THREE.Mesh;
  index: number;
  source: THREE.Material;
  slot: Dye;
  owned?: THREE.Material;
  value?: string;
}
interface Look {
  scale: THREE.Vector3;
  headScale: THREE.Vector3;
  head: THREE.Object3D;
  chest: THREE.Object3D;
  bindings: Binding[];
  baseEars: THREE.Object3D[];
  hair?: THREE.Mesh;
  cape?: THREE.Mesh;
  faceParts: THREE.Object3D[];
  faceKey?: string;
  speciesParts: THREE.Object3D[];
  outfitParts: THREE.Object3D[];
  cut?: string;
  cloak?: string;
  speciesKey?: string;
  outfitKey?: string;
}
const looks = new WeakMap<THREE.Object3D, Look>();

function bind(root: THREE.Object3D) {
  const head = findNode(root, 'head') ?? findNode(root, 'HeadAnchor') ?? root;
  const chest = findNode(root, 'chest') ?? findNode(root, 'spine') ?? root;
  const baseEars: THREE.Object3D[] = [];
  if (head !== root) {
    for (const earName of ['ear.r', 'ear.l']) {
      const ear = findNode(head, earName);
      if (ear) baseEars.push(ear);
    }
  }
  const bindings: Binding[] = [];
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || mesh.userData.appearanceIgnore) return;
    const materials: THREE.Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (Array.isArray(mesh.material)) mesh.material = materials.slice();
    materials.forEach((source, index) => {
      const slot =
        dye(mesh.userData.appearanceSlot ?? source.userData.appearanceSlot ?? '') ?? dye(source.name) ?? dye(mesh.name);
      if (slot && 'color' in source) bindings.push({ mesh, index, source, slot });
    });
  });
  const look: Look = {
    head,
    chest,
    scale: root.scale.clone(),
    headScale: head.scale.clone(),
    bindings,
    baseEars,
    faceParts: [],
    speciesParts: [],
    outfitParts: [],
  };
  looks.set(root, look);
  return look;
}

function assign(b: Binding, mat: THREE.Material) {
  if (Array.isArray(b.mesh.material)) b.mesh.material[b.index] = mat;
  else b.mesh.material = mat;
}

function clearParts(parts: THREE.Object3D[]) {
  for (const part of parts) disposeParts(part);
  parts.length = 0;
}

function mountHead(root: THREE.Object3D, state: Look, part: THREE.Object3D) {
  state.head.add(part);
  if (state.head === root) {
    part.position.y = 1.18;
    part.scale.setScalar(0.68);
  }
}

function dressHead(root: THREE.Object3D, state: Look, a: CharacterAppearance3D, opts: Options) {
  const key = [
    opts.customFace,
    a.skinTone,
    a.speciesId,
    a.eyeColor,
    a.facialHair,
    a.faceMark,
    a.headgear,
    a.hairColor,
    a.outfitPrimary,
    a.outfitSecondary,
    a.accentColor,
    a.headgear === 'starPin' || a.headgear === 'circlet' ? state.cut : '',
  ].join(':');
  if (state.faceKey === key) return;
  clearParts(state.faceParts);
  const add = (sculpt: Sculpt, name: string, color = white, glow = 0) => {
    const material = new THREE.MeshStandardMaterial({
      color,
      vertexColors: true,
      emissive: color,
      emissiveIntensity: glow,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(sculpt.geometry(), hook(material, opts));
    mesh.name = name;
    mesh.castShadow = name === 'appearance:face' || name.startsWith('headgear:') || name.startsWith('facialHair:');
    mesh.receiveShadow = !glow;
    mountHead(root, state, mesh);
    state.faceParts.push(mesh);
  };
  if (opts.customFace) add(face(a), 'appearance:face', a.skinTone);
  if (opts.customFace || a.eyeColor) {
    const { frame, iris } = eyes(a);
    add(frame, 'eyes:frame');
    add(iris, 'eyes:iris', a.eyeColor ?? '#453153', 0.33);
  }
  if (a.faceMark && a.faceMark !== 'none') {
    const rune = a.faceMark === 'arcaneMark';
    add(marks(a), `faceMark:${a.faceMark}`, rune ? '#57e5ff' : white, rune ? 0.86 : 0);
  }
  if (a.facialHair && a.facialHair !== 'none') add(whiskers(a.facialHair), `facialHair:${a.facialHair}`, a.hairColor);
  if (a.headgear && a.headgear !== 'none') add(headwear(a, state.hair), `headgear:${a.headgear}`);
  state.faceKey = key;
}

export function applyCharacterAppearance(root: THREE.Object3D, a: CharacterAppearance3D, opts: Options = {}): void {
  const state = looks.get(root) ?? bind(root);
  const { width, height, head } = proportions(a);
  root.scale.set(width, height, width).multiply(state.scale);
  if (state.head !== root) {
    state.head.scale.copy(state.headScale).multiplyScalar(head);
  }
  for (const b of state.bindings) {
    if (b.slot === 'cloakColor') b.mesh.visible = a.cloakStyle === undefined;
    const value = a[b.slot];
    if (b.value === value) continue;
    const m = b.source.clone() as THREE.MeshStandardMaterial;
    m.color.set(value);
    b.owned?.dispose();
    b.owned = hook(
      m,
      opts,
      b.slot === 'accentColor' ? 'metal' : b.slot === 'skinTone' || b.slot === 'hairColor' ? 'character' : 'cloth',
    );
    b.value = value;
    assign(b, b.owned);
  }
  const color = a.hairStyle === 'hood' ? a.cloakColor : a.hairColor;
  const portraitId = a.portraitId ?? opts.portraitId ?? '';
  const cut = `${a.hairStyle}:${color}:${portraitId}:${coversCrown(a.headgear)}:${a.hairStyle === 'twinTails' ? a.accentColor : ''}`;
  if (cut !== state.cut) {
    if (state.hair) disposeParts(state.hair);
    delete state.hair;
    const hair = buildHairMesh(a.hairStyle, color, {
      ...opts,
      portraitId,
      headgear: a.headgear,
      accentColor: a.accentColor,
    });
    if (hair) {
      mountHead(root, state, hair);
      state.hair = hair;
    }
    root.userData.appearanceHair = hair;
    state.cut = cut;
  }
  dressHead(root, state, a, opts);
  const cloak = `${a.cloakStyle}:${a.cloakColor}:${a.accentColor}`;
  if (state.cloak !== cloak) {
    if (state.cape) disposeParts(state.cape);
    delete state.cape;
    if (a.cloakStyle !== 'none' && (a.cloakStyle || !state.bindings.some((b) => b.slot === 'cloakColor'))) {
      const mat = hook(
        new THREE.MeshStandardMaterial({ color: a.cloakColor, vertexColors: true, side: THREE.DoubleSide }),
        opts,
        'cloth',
      );
      state.cape = new THREE.Mesh(a.cloakStyle ? cloakFabric(a) : cape(), mat);
      state.cape.name = 'appearance:cape';
      state.cape.castShadow = true;
      state.chest.add(state.cape);
      if (a.cloakStyle === 'royal' || a.cloakStyle === 'furMantle') {
        const detail = mantle(a);
        const trim = new THREE.Mesh(
          detail.geometry(),
          hook(
            new THREE.MeshStandardMaterial({ vertexColors: true }),
            opts,
            a.cloakStyle === 'royal' ? 'metal' : 'cloth',
          ),
        );
        trim.name = `cloak:${a.cloakStyle}`;
        state.cape.add(trim);
      }
    }
    state.cloak = cloak;
  }
  if (state.cape) {
    // Layer cloak cleanly behind flared wizard robes so corners never poke past right hand/staff.
    const isRobe = a.outfitStyle === 'robe' && !a.cloakStyle;
    state.cape.position.set(0, state.chest === root ? 1 : 0, isRobe ? -0.055 : 0);
    if (a.cloakStyle) state.cape.scale.setScalar(1);
    else if (a.portraitId === 'iron-king') state.cape.scale.set(1.75, 1.48, 1.32);
    else if (a.portraitId === 'royal-guard' || a.portraitId === 'scout') state.cape.scale.set(1.32, 1.2, 1.08);
    else state.cape.scale.set(isRobe ? 0.86 : 1, 1, 1);
  }

  const species = resolveSpeciesId(a.speciesId);
  // Omission selects the species default; explicit 'none' is clean-shaven.
  const dwarfPreset = species === 'dwarf' && a.facialHair === undefined;
  const usesAccent =
    dwarfPreset ||
    species === 'elf' ||
    species === 'tiefling' ||
    species === 'dragonborn' ||
    species === 'goliath' ||
    species === 'aasimar';
  // Owned head meshes share neck-local coordinates, even on rigs without a head bone.
  let crown = 0.89;
  if (species === 'aasimar') {
    for (const part of [state.hair, ...state.faceParts]) {
      if (part instanceof THREE.Mesh) crown = Math.max(crown, part.geometry.boundingBox?.max.y ?? 0);
    }
  }
  const speciesKey = [
    species,
    species === 'aasimar' ? '' : a.skinTone,
    species === 'dwarf' ? a.hairColor : '',
    dwarfPreset,
    usesAccent ? a.accentColor : '',
    species === 'goliath' ? a.outfitStyle : '',
    crown,
  ].join(':');
  if (speciesKey !== state.speciesKey) {
    clearParts(state.speciesParts);
    const hideBaseEars = replacesEars(species);
    for (const ear of state.baseEars) ear.visible = !hideBaseEars;

    const placeHead = (obj: THREE.Object3D) => {
      mountHead(root, state, obj);
      state.speciesParts.push(obj);
    };
    const placeChest = (obj: THREE.Object3D) => {
      if (state.chest === root) obj.position.y = 1;
      state.chest.add(obj);
      state.speciesParts.push(obj);
    };

    if (
      species === 'elf' ||
      species === 'gnome' ||
      species === 'halfling' ||
      species === 'dwarf' ||
      species === 'tiefling'
    ) {
      placeHead(buildEarMesh(species, a, opts));
    }
    if (dwarfPreset) {
      placeHead(buildDwarfBeard(a, opts));
    } else if (species === 'tiefling') {
      placeHead(buildTieflingHorns(a, opts));
      placeChest(buildTieflingTail(a.skinTone, opts));
    } else if (species === 'dragonborn') {
      placeHead(buildDragonbornHead(a, opts));
      placeChest(buildDragonbornTail(a, opts));
    } else if (species === 'goliath') {
      const { marks, lithoderms } = buildGoliath(a, opts);
      placeHead(marks);
      placeChest(lithoderms);
    } else if (species === 'orc') {
      placeHead(buildOrcFeatures(a.skinTone, opts));
    } else if (species === 'aasimar') {
      const { halo, wings } = buildAasimar(a.accentColor, crown, opts);
      placeHead(halo);
      placeChest(wings);
    }

    root.userData.appearanceSpecies = state.speciesParts.length ? state.speciesParts : null;
    state.speciesKey = speciesKey;
  }

  const outfitKey = `${a.outfitStyle ?? ''}:${a.outfitPrimary}:${a.outfitSecondary}:${a.accentColor}`;
  if (outfitKey !== state.outfitKey) {
    clearParts(state.outfitParts);
    if (a.outfitStyle) {
      const outfit = buildOutfitGroup(a.outfitStyle, a, opts);
      if (state.chest === root) outfit.position.y = 1;
      state.chest.add(outfit);
      state.outfitParts.push(outfit);
    }
    root.userData.appearanceOutfit = state.outfitParts.length ? state.outfitParts : null;
    root.userData.appearanceOutfitStyle = a.outfitStyle ?? null;
    state.outfitKey = outfitKey;
  }
}

export function disposeAppearance(root: THREE.Object3D) {
  const state = looks.get(root);
  if (!state) return;
  if (state.hair) disposeParts(state.hair);
  if (state.cape) disposeParts(state.cape);
  clearParts(state.faceParts);
  clearParts(state.speciesParts);
  clearParts(state.outfitParts);
  for (const ear of state.baseEars) ear.visible = true;
  for (const b of state.bindings) {
    if (b.slot === 'cloakColor') b.mesh.visible = true;
    assign(b, b.source);
    b.owned?.dispose();
  }
  delete root.userData.appearanceHair;
  delete root.userData.appearanceSpecies;
  delete root.userData.appearanceOutfit;
  delete root.userData.appearanceOutfitStyle;
  root.scale.copy(state.scale);
  if (state.head !== root) state.head.scale.copy(state.headScale);
  looks.delete(root);
}

export const clearCharacterAppearance = disposeAppearance;
