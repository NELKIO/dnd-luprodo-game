/**
 * Материалы S5: «акриловая покраска» миниатюр (матовая краска, светлее на верхних гранях — как сухая кисть,
 * лёгкие мазки шумом), построитель геометрии с UV в метрах мира (кладка не тянется по длинным стенам).
 */
import * as THREE from 'three';

const PAINT_VERT_PARS = /* glsl */ `
varying vec3 vPaintPos;
varying vec3 vPaintN;
`;
const PAINT_VERT = /* glsl */ `
#include <project_vertex>
{
  vec4 pw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    pw = instanceMatrix * pw;
  #endif
  pw = modelMatrix * pw;
  vPaintPos = pw.xyz;
  vPaintN = normalize(mat3(modelMatrix) * objectNormal);
}
`;
const PAINT_FRAG_PARS = /* glsl */ `
varying vec3 vPaintPos;
varying vec3 vPaintN;
uniform float uPaint;
float s5hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float s5noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(s5hash(i), s5hash(i + vec3(1,0,0)), f.x), mix(s5hash(i + vec3(0,1,0)), s5hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(s5hash(i + vec3(0,0,1)), s5hash(i + vec3(1,0,1)), f.x), mix(s5hash(i + vec3(0,1,1)), s5hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;
const PAINT_FRAG = /* glsl */ `
#include <color_fragment>
{
  float up = smoothstep(0.15, 0.95, vPaintN.y);
  float strokes = s5noise(vPaintPos * vec3(7.0, 2.5, 7.0)) * 0.6 + s5noise(vPaintPos * 23.0) * 0.4;
  float k = mix(0.86, 1.12, up) * (0.93 + 0.14 * strokes);
  float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(l), diffuseColor.rgb, 0.88) * k, uPaint);
}
`;

/** «Акрил» поверх любого MeshStandardMaterial (в т. ч. материалов glTF). Идемпотентно. */
export function paintify<M extends THREE.MeshStandardMaterial>(m: M, strength = 1, roughness = 0.82): M {
  const tag = m.userData as { s5paint?: boolean };
  if (tag.s5paint) return m;
  tag.s5paint = true;
  m.roughness = Math.max(m.roughness, roughness);
  m.metalness = Math.min(m.metalness, 0.15);
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    shader.uniforms.uPaint = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PAINT_VERT_PARS}`)
      .replace('#include <project_vertex>', PAINT_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINT_FRAG_PARS}`)
      .replace('#include <color_fragment>', PAINT_FRAG);
  };
  const prevKey = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${prevKey()}|s5paint`;
  m.needsUpdate = true;
  return m;
}

/** Все меши поддерева: тени и «акрил». Материалы клонируются один раз на исходный материал. */
export function paintModel(root: THREE.Object3D, cache: Map<THREE.Material, THREE.Material>, strength = 1): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const fix = (mat: THREE.Material) => {
      let out = cache.get(mat);
      if (!out) {
        out = mat;
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          out = paintify((mat as THREE.MeshStandardMaterial).clone(), strength);
        }
        cache.set(mat, out);
      }
      return out;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fix) : fix(mesh.material);
  });
}

// ─── Геометрия с UV в метрах ────────────────────────────────────────────────

type P3 = [number, number, number];

/** Накопитель треугольников (позиция, нормаль, UV) → одна неиндексированная геометрия. */
export class GeoBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];

  get empty(): boolean {
    return this.pos.length === 0;
  }

  /** Четырёхугольник a-b-c-d (против часовой стрелки снаружи), UV — в тайлах. */
  quad(
    a: P3,
    b: P3,
    c: P3,
    d: P3,
    n: P3,
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    ud: [number, number],
  ) {
    for (const [p, u] of [
      [a, ua],
      [b, ub],
      [c, uc],
      [a, ua],
      [c, uc],
      [d, ud],
    ] as [P3, [number, number]][]) {
      this.pos.push(...p);
      this.nrm.push(...n);
      this.uv.push(...u);
    }
  }

  /**
   * Бокс от `min` до `max`: боковые грани — в `this` с тайлом `tile` м (смещение `off` по u, чтобы рисунок
   * не повторялся), верх — в `top` (если задан) с тайлом `topTile`. Низ не строится (стоит на столе).
   */
  box(
    min: P3,
    max: P3,
    tile: number,
    off: number,
    top: GeoBuilder | null,
    topTile = tile,
    skip: Partial<Record<'px' | 'nx' | 'pz' | 'nz', boolean>> = {},
  ) {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const t = 1 / tile;
    const v0 = y0 * t;
    const v1 = y1 * t;
    if (!skip.pz)
      this.quad(
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
        [0, 0, 1],
        [off + x0 * t, v0],
        [off + x1 * t, v0],
        [off + x1 * t, v1],
        [off + x0 * t, v1],
      );
    if (!skip.nz)
      this.quad(
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
        [0, 0, -1],
        [off - x1 * t, v0],
        [off - x0 * t, v0],
        [off - x0 * t, v1],
        [off - x1 * t, v1],
      );
    if (!skip.px)
      this.quad(
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [1, 0, 0],
        [off - z1 * t, v0],
        [off - z0 * t, v0],
        [off - z0 * t, v1],
        [off - z1 * t, v1],
      );
    if (!skip.nx)
      this.quad(
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
        [-1, 0, 0],
        [off + z0 * t, v0],
        [off + z1 * t, v0],
        [off + z1 * t, v1],
        [off + z0 * t, v1],
      );
    if (top) {
      const s = 1 / topTile;
      top.quad(
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
        [0, 1, 0],
        [x0 * s, z1 * s],
        [x1 * s, z1 * s],
        [x1 * s, z0 * s],
        [x0 * s, z0 * s],
      );
    }
  }

  /** Добавить готовую геометрию (приводится к неиндексированной; UV умножаются на `uvScale`). */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, uvScale = 1) {
    const src = g.index ? g.toNonIndexed() : g;
    const p = src.getAttribute('position') as THREE.BufferAttribute;
    const n = src.getAttribute('normal') as THREE.BufferAttribute;
    const u = src.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      this.nrm.push(v.x, v.y, v.z);
      this.uv.push(u ? u.getX(i) * uvScale : 0, u ? u.getY(i) * uvScale : 0);
    }
    if (src !== g) src.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Неровный камешек (икосаэдр с дрожью вершин) для щебня. */
export function rockGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let d = seen.get(key);
    if (!d) {
      d = [0.75 + rnd() * 0.5, 0.55 + rnd() * 0.4, 0.75 + rnd() * 0.5];
      seen.set(key, d);
    }
    p.setXYZ(i, p.getX(i) * d[0], p.getY(i) * d[1], p.getZ(i) * d[2]);
  }
  g.computeVertexNormals();
  return g;
}

/** Пучок «статической травы» (как на подставках миниатюр): веер тонких травинок, цвет — по высоте. */
export function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const blades = 9;
  const base = new THREE.Color('#3b5520');
  const tip = new THREE.Color('#b5b65a');
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + (i % 3) * 0.4;
    const lean = 0.35 + (i % 4) * 0.12;
    const h = 0.75 + ((i * 7) % 5) * 0.09;
    const bx = Math.cos(a) * 0.05;
    const bz = Math.sin(a) * 0.05;
    const tx = Math.cos(a) * lean * h;
    const tz = Math.sin(a) * lean * h;
    const px = -Math.sin(a) * 0.035;
    const pz = Math.cos(a) * 0.035;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz);
    col.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Нормали вверх — трава освещается мягко, без чёрных изнанок.
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}
