import * as THREE from 'three';
import type { MaterialKind } from './palette';

// One linear RGBA tile per surface: pigment, normal slopes XY, roughness. Packing
// keeps the triplanar lookup to three fetches; mipmaps integrate the fine weave.
export type Surface = Exclude<MaterialKind, 'vfx' | 'backdrop'> | 'gouache';
const N = 256;
const tau = Math.PI * 2;
const wrap = (i: number, n: number) => ((i % n) + n) % n;
function hash(x: number, y: number) {
  let h = Math.imul(x + 13, 374761393) + Math.imul(y + 17, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(u: number, v: number, w: number, h = w) {
  const x = u * w,
    y = v * h,
    i = Math.floor(x),
    j = Math.floor(y);
  const a = wrap(i, w),
    b = wrap(j, h),
    c = (a + 1) % w,
    d = (b + 1) % h;
  const t = (x - i) ** 2 * (3 - 2 * (x - i)),
    s = (y - j) ** 2 * (3 - 2 * (y - j));
  return ((1 - t) * hash(a, b) + t * hash(c, b)) * (1 - s) + ((1 - t) * hash(a, d) + t * hash(c, d)) * s;
}

/** Periodic, domain-warped Voronoi fractures. Suppress some branches to avoid a regular paving pattern. */
function fracture(u: number, v: number) {
  const x = u * 5,
    y = v * 5;
  let near = 8,
    second = 8;
  for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; ++j) {
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; ++i) {
      const a = wrap(i, 5),
        b = wrap(j, 5);
      const dist = (i + hash(a, b) - x) ** 2 + (j + hash(b + 7, a) - y) ** 2;
      if (dist < near) {
        second = near;
        near = dist;
      } else if (dist < second) second = dist;
    }
  }
  return Math.max(0, 1 - (Math.sqrt(second) - Math.sqrt(near)) * 23);
}

/** Immutable CPU templates. Each WebGLRenderer owns (and releases) its own GPU handles. */
const tiles = new Map<Surface, THREE.DataTexture>();
export function surfaceTile(kind: Surface): THREE.DataTexture {
  const cached = tiles.get(kind);
  if (cached) return cached;
  const data = new Uint8ClampedArray(N * N * 4);
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; ++y)
    for (let x = 0; x < N; ++x) {
      const u = x / N,
        v = y / N,
        i = y * N + x;
      const grit = hash(x, y) - 0.5;
      const cloud = noise(u, v, 4) - 0.5,
        grain = noise(u, v, 38) - 0.5;
      const coarse = cloud * 0.52 + grain * 0.26 + (noise(u, v, 12) - 0.5) * 0.45;
      let h = grit * 0.1,
        pigment = coarse,
        rough = 0.5 + coarse;
      switch (kind) {
        case 'stone':
        case 'ground': {
          const vein =
            fracture(u + coarse * 0.038, v + grain * 0.022) *
            THREE.MathUtils.smoothstep(cloud + grain * 0.5, -0.13, 0.2);
          const pits = Math.max(0, grain + grit * 0.42 - 0.31) * 1.6;
          h += 0.22 * coarse - vein * 0.68 - pits;
          pigment = coarse * 0.68 + grit * 0.16 - vein * 0.62 - pits * 0.5;
          rough = 0.49 + coarse * 0.62 + vein * 0.5 + pits;
          break;
        }
        case 'wood': {
          const cut = u + noise(u, v, 7, 3) * 0.055 + cloud * 0.093;
          const rings = Math.sin(tau * (cut * 21 + noise(cut, v, 19, 3) * 0.7));
          pigment = 0.17 * rings + (noise(cut, v, 113, 6) - 0.5) * 0.52 + cloud * 0.32;
          h = pigment * 0.46 + grit * 0.06;
          rough -= pigment * 0.52;
          break;
        }
        case 'metal': {
          const scratch = noise(u, v, 5, 192) - 0.5;
          pigment = scratch * 0.18 + coarse * 0.24;
          h = scratch * 0.09 + grit * 0.035;
          rough = 0.5 + scratch * 0.56 + grit * 0.17;
          break;
        }
        case 'cloth':
        case 'character': {
          const warp = Math.sin(u * tau * 48),
            weft = Math.sin(v * tau * 48);
          const thread = kind === 'cloth' ? (warp + weft + warp * weft) * 0.08 : grain * 0.1;
          h = thread + grit * 0.065;
          pigment = thread + coarse * 0.23 + grit * 0.06;
          rough = 0.55 + thread + grain * 0.3;
          break;
        }
        case 'gouache': {
          const stroke = v + u + cloud * 0.085;
          const daub = noise(u, stroke, 12, 51);
          const bristle = noise(u, stroke, 17, 125) - 0.5;
          pigment = 0.42 * (THREE.MathUtils.smoothstep(daub, 0.31, 0.67) - 0.5) + bristle * 0.25 + 0.44 * cloud;
          h = pigment * 0.34 + bristle * 0.15;
          break;
        }
        default: {
          const leaf = kind === 'foliage' ? noise(u, v, 40, 9) - 0.5 : grain;
          pigment = coarse * 0.81 + leaf * 0.32 + grit * 0.16;
          h += leaf * 0.28 + coarse * 0.48;
        }
      }
      height[i] = h;
      data[i * 4] = 128 + pigment * 230;
      data[i * 4 + 3] = 255 * rough;
    }
  const at = (x: number, y: number) => height[wrap(y, N) * N + wrap(x, N)] ?? 0;
  for (let y = 0; y < N; ++y)
    for (let x = 0; x < N; ++x) {
      const i = (y * N + x) * 4;
      data[i + 1] = 128 + (at(x - 1, y) - at(x + 1, y)) * 154;
      data[i + 2] = 128 + (at(x, y - 1) - at(x, y + 1)) * 154;
    }
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer), N, N);
  texture.name = `surface:${kind}`;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  texture.userData.shared = true;
  tiles.set(kind, texture);
  return texture;
}
