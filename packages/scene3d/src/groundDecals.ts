/**
 * Пятна на плитах двора: мох у стен, грязные потёки, палая листва, трещины. Плоские квадраты с процедурной
 * текстурой-атласом 2 × 2 сливаются в одну геометрию (один вызов отрисовки), лежат на 1 см над полом
 * и принимают тени. Их задача — разбить «голую плоскость» пола на читаемые участки.
 */
import * as THREE from 'three';
import type { MaterialFactory } from './materials/palette';

export type DecalCell = 0 | 1 | 2 | 3;
export const DECAL_MOSS: DecalCell = 0;
export const DECAL_DIRT: DecalCell = 1;
export const DECAL_LEAVES: DecalCell = 2;
export const DECAL_CRACKS: DecalCell = 3;

export interface GroundDecal {
  x: number;
  y: number;
  z: number;
  rot: number;
  size: number;
  cell: DecalCell;
  alpha: number;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Атлас 512² (ячейки по 256): мох, грязь, листва, трещины — с прозрачным фоном. */
function decalAtlas(): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S * 2;
  canvas.height = S * 2;
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const r = rng(7);
  const blob = (ox: number, oy: number, cx: number, cy: number, rad: number, color: string, a: number) => {
    const grd = g.createRadialGradient(ox + cx, oy + cy, 0, ox + cx, oy + cy, rad);
    grd.addColorStop(0, color.replace('A', String(a)));
    grd.addColorStop(1, color.replace('A', '0'));
    g.fillStyle = grd;
    g.beginPath();
    g.arc(ox + cx, oy + cy, rad, 0, Math.PI * 2);
    g.fill();
  };
  // Мох: зернистые оливковые пятна, гуще к центру.
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const d = r() ** 1.6 * 95;
    const col = r() < 0.5 ? 'rgba(92,112,48,A)' : 'rgba(120,128,60,A)';
    blob(0, 0, 128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 10 + r() * 26, col, 0.5 + r() * 0.35);
  }
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2;
    const d = r() ** 1.2 * 105;
    g.fillStyle = `rgba(${60 + r() * 50},${86 + r() * 40},${34 + r() * 20},${0.5 + r() * 0.4})`;
    g.fillRect(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 2 + r() * 3, 2 + r() * 3);
  }
  // Грязь: бурые неровные потёки.
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2;
    const d = r() ** 1.4 * 80;
    blob(
      S,
      0,
      128 + Math.cos(a) * d * 1.3,
      128 + Math.sin(a) * d * 0.7,
      18 + r() * 34,
      'rgba(124,92,58,A)',
      0.1 + r() * 0.14,
    );
  }
  // Песок, нанесённый ветром, — светлые зёрна поверх потёков.
  for (let i = 0; i < 180; i++) {
    const a = r() * Math.PI * 2;
    const d = r() ** 1.1 * 100;
    g.fillStyle = `rgba(${150 + r() * 40},${118 + r() * 30},${80 + r() * 20},${0.35 + r() * 0.3})`;
    g.fillRect(S + 128 + Math.cos(a) * d, 128 + Math.sin(a) * d * 0.7, 1.5 + r() * 2, 1.5 + r() * 2);
  }
  // Листва: эллипсы охры, ржавчины и оливы с прожилкой.
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2;
    const d = r() ** 0.8 * 100;
    const x = 128 + Math.cos(a) * d;
    const y = S + 128 + Math.sin(a) * d;
    const cols = ['#a2702c', '#8d4a24', '#7c7a34', '#b8892f', '#6e5a2a'];
    g.save();
    g.translate(x, y);
    g.rotate(r() * Math.PI);
    g.fillStyle = cols[Math.floor(r() * cols.length)] as string;
    g.globalAlpha = 0.85 + r() * 0.15;
    g.beginPath();
    g.ellipse(0, 0, 9 + r() * 6, 4 + r() * 3, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(50,30,15,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-10, 0);
    g.lineTo(10, 0);
    g.stroke();
    g.restore();
  }
  g.globalAlpha = 1;
  // Трещины: ветвящиеся тёмные линии с тенью скола.
  const crack = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    let cx = x;
    let cy = y;
    let ang = a;
    for (let s = 0; s < len; s++) {
      const nx = cx + Math.cos(ang) * 7;
      const ny = cy + Math.sin(ang) * 7;
      g.strokeStyle = `rgba(52,38,28,${0.75 - s / (len * 1.6)})`;
      g.lineWidth = Math.max(0.8, w * (1 - s / len));
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(nx, ny);
      g.stroke();
      cx = nx;
      cy = ny;
      ang += (r() - 0.5) * 0.9;
      if (depth < 2 && r() < 0.12) crack(cx, cy, ang + (r() < 0.5 ? 0.9 : -0.9), len * 0.5, w * 0.6, depth + 1);
    }
  };
  g.lineCap = 'round';
  for (let i = 0; i < 3; i++) crack(S + 128, S + 128, (i / 3) * Math.PI * 2 + r(), 14, 3.2, 0);
  blob(S, S, 128, 128, 40, 'rgba(70,52,36,A)', 0.25);
  const t = new THREE.CanvasTexture(canvas);
  // Цвета атласа — множители альбедо (умножающее смешивание), а не цвет: без sRGB-декодирования, иначе пятна
  // становятся почти чёрными.
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface GroundDecalMesh {
  mesh: THREE.Mesh;
  dispose(): void;
}

/** Слить пятна в одну геометрию. Пустой список — пустая сетка (0 треугольников). */
export function buildGroundDecals(decals: readonly GroundDecal[], mats: MaterialFactory): GroundDecalMesh {
  const pos = new Float32Array(decals.length * 4 * 3);
  const uv = new Float32Array(decals.length * 4 * 2);
  const col = new Float32Array(decals.length * 4 * 4);
  const idx: number[] = [];
  const corners = [
    [-0.5, -0.5, 0, 1],
    [0.5, -0.5, 1, 1],
    [0.5, 0.5, 1, 0],
    [-0.5, 0.5, 0, 0],
  ] as const;
  decals.forEach((d, i) => {
    const c = Math.cos(d.rot);
    const s = Math.sin(d.rot);
    const u0 = (d.cell % 2) * 0.5;
    // Канва: ряд 0 сверху; текстура с flipY — v растёт вверх.
    const v0 = d.cell < 2 ? 0.5 : 0;
    corners.forEach(([lx, lz, cu, cv], k) => {
      const x = lx * d.size;
      const z = lz * d.size;
      const o = i * 4 + k;
      pos.set([d.x + x * c - z * s, d.y + 0.012 + i * 0.00002, d.z + x * s + z * c], o * 3);
      uv.set([u0 + cu * 0.5, v0 + (1 - cv) * 0.5], o * 2);
      col.set([1, 1, 1, d.alpha], o * 4);
    });
    const b = i * 4;
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute(
    'normal',
    new THREE.BufferAttribute(
      new Float32Array(decals.length * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const tex = decalAtlas();
  // Умножающее смешивание без освещения: пятно меняет альбедо уже освещённого пола (dst × mix(1, c, a)).
  // Освещённый PBR-материал на сотнях перекрывающихся прозрачных квадратов стоил ~4 мс кадра при 1080p.
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  void mats;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ground:decals';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return {
    mesh,
    dispose() {
      geo.dispose();
      tex.dispose();
      mat.dispose();
    },
  };
}
