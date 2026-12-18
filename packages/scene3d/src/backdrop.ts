/**
 * Дальний план за стенами двора (декор, на правила не влияет): земля вокруг карты, дорога к воротам, силуэты
 * корпусов Лицея с горящими окнами, башня Безмолвного Колокола, кипарисы и кроны. Всё процедурное и слито в три меша
 * (массы, окна, деревья) — три вызова отрисовки; туман растворяет их в сумерках — отдельный слой глубины.
 */
import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import { hash01, rngFrom } from './kitMapping';
import type { MaterialFactory } from './materials/palette';
import { PALETTE } from './materials/palette';

interface Builder {
  pos: number[];
  nor: number[];
  col: number[];
}
const newBuilder = (): Builder => ({ pos: [], nor: [], col: [] });

function pushTri(b: Builder, a: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color): void {
  const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
  for (const p of [a, c, d]) {
    b.pos.push(p.x, p.y, p.z);
    b.nor.push(n.x, n.y, n.z);
    b.col.push(color.r, color.g, color.b);
  }
}
function pushQuad(
  b: Builder,
  a: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  e: THREE.Vector3,
  color: THREE.Color,
): void {
  pushTri(b, a, c, d, color);
  pushTri(b, a, d, e, color);
}

/** Коробка с повёрнутым основанием (`rot` вокруг Y) от `y0` до `y1`; без дна. */
function pushBox(
  b: Builder,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  rot: number,
  color: THREE.Color,
  shadeSides = true,
): void {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const P = (x: number, y: number, z: number) => new THREE.Vector3(cx + x * c + z * s, y, cz - x * s + z * c);
  const hw = w / 2;
  const hd = d / 2;
  const p = [P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, 0, hd), P(-hw, 0, hd)];
  const side = color.clone().multiplyScalar(shadeSides ? 0.92 : 1);
  for (let i = 0; i < 4; i++) {
    const a = p[i] as THREE.Vector3;
    const e = p[(i + 1) % 4] as THREE.Vector3;
    pushQuad(
      b,
      new THREE.Vector3(a.x, y0, a.z),
      new THREE.Vector3(a.x, y1, a.z),
      new THREE.Vector3(e.x, y1, e.z),
      new THREE.Vector3(e.x, y0, e.z),
      side,
    );
  }
  const t = p.map((q) => new THREE.Vector3(q.x, y1, q.z));
  pushQuad(b, t[3] as THREE.Vector3, t[2] as THREE.Vector3, t[1] as THREE.Vector3, t[0] as THREE.Vector3, color);
}

/** Двускатная крыша над коробкой `w × d`, конёк вдоль длинной стороны. */
function pushGable(
  b: Builder,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y: number,
  h: number,
  rot: number,
  color: THREE.Color,
): void {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const P = (x: number, yy: number, z: number) => new THREE.Vector3(cx + x * c + z * s, yy, cz - x * s + z * c);
  const hw = w / 2 + 0.3;
  const hd = d / 2 + 0.3;
  // Конёк по оси X.
  const a = P(-hw, y, -hd);
  const bb = P(hw, y, -hd);
  const cc = P(hw, y, hd);
  const dd = P(-hw, y, hd);
  const r0 = P(-hw, y + h, 0);
  const r1 = P(hw, y + h, 0);
  pushQuad(b, a, r0, r1, bb, color);
  pushQuad(b, cc, r1, r0, dd, color.clone().multiplyScalar(0.8));
  pushTri(b, dd, r0, a, color.clone().multiplyScalar(0.7));
  pushTri(b, bb, r1, cc, color.clone().multiplyScalar(0.7));
}

function pushPyramid(b: Builder, cx: number, cz: number, w: number, y: number, h: number, color: THREE.Color): void {
  const hw = w / 2 + 0.35;
  const p = [
    new THREE.Vector3(cx - hw, y, cz - hw),
    new THREE.Vector3(cx + hw, y, cz - hw),
    new THREE.Vector3(cx + hw, y, cz + hw),
    new THREE.Vector3(cx - hw, y, cz + hw),
  ];
  const apex = new THREE.Vector3(cx, y + h, cz);
  for (let i = 0; i < 4; i++)
    pushTri(
      b,
      p[(i + 1) % 4] as THREE.Vector3,
      p[i] as THREE.Vector3,
      apex,
      color.clone().multiplyScalar(0.75 + 0.1 * i),
    );
}

/** Конус-кипарис или «шар» кроны из октаэдра. */
function pushTree(b: Builder, x: number, z: number, h: number, r: number, kind: number, color: THREE.Color): void {
  const trunk = new THREE.Color('#3b2a20');
  pushBox(b, x, z, 0.3, 0.3, 0, h * 0.25, 0, trunk);
  const seg = 7;
  if (kind === 0) {
    const apex = new THREE.Vector3(x, h, z);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0 = new THREE.Vector3(x + Math.cos(a0) * r, h * 0.18, z + Math.sin(a0) * r);
      const p1 = new THREE.Vector3(x + Math.cos(a1) * r, h * 0.18, z + Math.sin(a1) * r);
      pushTri(b, p1, p0, apex, color.clone().multiplyScalar(0.8 + 0.25 * Math.max(0, Math.cos(a0 + 2.2))));
    }
  } else {
    const cy = h * 0.62;
    const top = new THREE.Vector3(x, cy + r, z);
    const bot = new THREE.Vector3(x, cy - r * 0.8, z);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0 = new THREE.Vector3(x + Math.cos(a0) * r, cy, z + Math.sin(a0) * r);
      const p1 = new THREE.Vector3(x + Math.cos(a1) * r, cy, z + Math.sin(a1) * r);
      const k = 0.8 + 0.25 * Math.max(0, Math.cos(a0 + 2.2));
      pushTri(b, p1, p0, top, color.clone().multiplyScalar(k));
      pushTri(b, p0, p1, bot, color.clone().multiplyScalar(k * 0.7));
    }
  }
}

function toGeometry(b: Builder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.computeBoundingSphere();
  return g;
}

export interface Backdrop {
  group: THREE.Group;
  /** Окна (для мерцания скин может менять `material.color`). */
  windows: THREE.Mesh;
  dispose(): void;
}

/** Есть ли пересечение прямоугольника (повёрнутого — грубо по описанной окружности) с запретной зоной. */
function blocked(x: number, z: number, r: number, W: number, D: number, gateX: number): boolean {
  const margin = 4;
  if (x > -margin - r && x < W + margin + r && z > -margin - r && z < D + margin + r) return true;
  // Дорога к воротам на юг.
  if (z < 0 && Math.abs(x - gateX) < 5 + r) return true;
  return false;
}

export function buildBackdrop(map: CompiledMap, mats: MaterialFactory): Backdrop {
  const W = map.def.size.w;
  const D = map.def.size.d;
  const gate = map.def.props.find((p) => p.kind === 'gate');
  const gateX = gate?.pos.x ?? W / 2;
  const rnd = rngFrom(`${map.def.id}:backdrop`);
  const masses = newBuilder();
  const windows = newBuilder();
  const trees = newBuilder();
  const plaster = ['#d8b98a', '#cfae7f', '#e2c79c', '#bf9d74', '#c9a47a'].map((c) => new THREE.Color(c));
  const roofs = ['#5b3f36', '#4d3a3e', '#6a4535', '#47393f'].map((c) => new THREE.Color(c));
  const windowColor = new THREE.Color(PALETTE.torch);
  const placed: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, r: number) =>
    !blocked(x, z, r, W, D, gateX) && placed.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + r + 1.2);

  // Корпуса Лицея: кольцо вокруг двора, ближние ниже, дальние выше.
  for (let tries = 0; tries < 900 && placed.length < 46; tries++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 10 + rnd() * 44;
    const cx = W / 2 + Math.cos(ang) * (W / 2 + dist);
    const cz = D / 2 + Math.sin(ang) * (D / 2 + dist);
    const w = 5 + rnd() * 7;
    const d = 4 + rnd() * 5;
    const r = Math.hypot(w, d) / 2;
    if (!free(cx, cz, r)) continue;
    placed.push({ x: cx, z: cz, r });
    // Фасадом к двору.
    const rot = Math.atan2(W / 2 - cx, D / 2 - cz) + (rnd() < 0.5 ? 0 : Math.PI / 2);
    const h = 5 + rnd() * 6 + dist * 0.08;
    const col = plaster[Math.floor(rnd() * plaster.length)] as THREE.Color;
    pushBox(masses, cx, cz, w, d, -0.2, h, rot, col);
    pushGable(masses, cx, cz, w, d, h, 2 + rnd() * 1.6, rot, roofs[Math.floor(rnd() * roofs.length)] as THREE.Color);
    // Окна: тёплые прямоугольники на двух фасадах, часть не горит.
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const floors = Math.max(1, Math.floor((h - 1.5) / 3));
    for (const side of [-1, 1]) {
      const n = Math.max(1, Math.floor(w / 2.4));
      for (let f = 0; f < floors; f++) {
        for (let i = 0; i < n; i++) {
          if (rnd() < 0.45) continue;
          const lx = -w / 2 + ((i + 0.5) * w) / n;
          const lz = side * (d / 2 + 0.03);
          const y0 = 1.6 + f * 3;
          const P = (x: number, y: number) => new THREE.Vector3(cx + x * c + lz * s, y, cz - x * s + lz * c);
          const k = 0.55 + rnd() * 0.45;
          const wc = windowColor.clone().multiplyScalar(k);
          if (side > 0)
            pushQuad(windows, P(lx - 0.4, y0), P(lx - 0.4, y0 + 1.2), P(lx + 0.4, y0 + 1.2), P(lx + 0.4, y0), wc);
          else pushQuad(windows, P(lx + 0.4, y0), P(lx + 0.4, y0 + 1.2), P(lx - 0.4, y0 + 1.2), P(lx - 0.4, y0), wc);
        }
      }
    }
  }

  // Башня Безмолвного Колокола — за северо-восточным углом.
  const tx = W * 0.82;
  const tz = D + 26;
  const towerCol = new THREE.Color('#d4b183');
  pushBox(masses, tx, tz, 7, 7, -0.2, 20, 0, towerCol);
  pushBox(masses, tx, tz, 6, 6, 20, 26, 0, towerCol.clone().multiplyScalar(0.9));
  // Проёмы звонницы — тёмные.
  const dark = new THREE.Color('#2a2230');
  for (const [dx, dz, rot] of [
    [0, -3.02, 0],
    [0, 3.02, Math.PI],
    [-3.02, 0, Math.PI / 2],
    [3.02, 0, -Math.PI / 2],
  ] as const) {
    pushBox(masses, tx + dx, tz + dz, 2.2, 0.05, 21.2, 24.8, rot, dark, false);
  }
  pushPyramid(masses, tx, tz, 6, 26, 7, new THREE.Color('#4a3a40'));
  placed.push({ x: tx, z: tz, r: 6 });

  // Деревья: кипарисы и кроны в промежутках.
  const greens = ['#2f4426', '#3a5130', '#283c25', '#41592f'].map((c) => new THREE.Color(c));
  for (let tries = 0; tries < 700; tries++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 5 + rnd() * 50;
    const x = W / 2 + Math.cos(ang) * (W / 2 + dist);
    const z = D / 2 + Math.sin(ang) * (D / 2 + dist);
    if (!free(x, z, 1.2)) continue;
    placed.push({ x, z, r: 0.6 });
    const kind = rnd() < 0.55 ? 0 : 1;
    const h = kind === 0 ? 7 + rnd() * 6 : 5 + rnd() * 4;
    pushTree(
      trees,
      x,
      z,
      h,
      kind === 0 ? 1.1 + rnd() * 0.5 : 2 + rnd() * 1.4,
      kind,
      greens[Math.floor(rnd() * 4)] as THREE.Color,
    );
  }

  // Земля вокруг: большой квадрат с вариацией цвета и дорогой на юг (под полом двора).
  const ground = new THREE.PlaneGeometry(320, 320, 64, 64);
  ground.rotateX(-Math.PI / 2);
  ground.translate(W / 2, -0.04, D / 2);
  const gp = ground.getAttribute('position') as THREE.BufferAttribute;
  const gc = new Float32Array(gp.count * 3);
  const soil = new THREE.Color('#7c6547');
  const grass = new THREE.Color('#5a6236');
  const road = new THREE.Color('#9a8566');
  const tmp = new THREE.Color();
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i);
    const z = gp.getZ(i);
    const n = hash01(`${Math.round(x / 5)}:${Math.round(z / 5)}`);
    tmp.copy(soil).lerp(grass, 0.35 + n * 0.5);
    if (z < 1 && Math.abs(x - gateX) < 3.5) tmp.copy(road);
    tmp.toArray(gc, i * 3);
  }
  ground.setAttribute('color', new THREE.BufferAttribute(gc, 3));

  const massMat = mats.get({ kind: 'backdrop', vertexColors: true, roughness: 0.95, key: 'backdrop.mass' });
  const winMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true, toneMapped: false });
  winMat.name = 'scene3d.backdrop.windows';
  const treeMat = mats.get({ kind: 'foliage', vertexColors: true, roughness: 1, key: 'backdrop.trees' });
  const groundMat = mats.get({ kind: 'backdrop', vertexColors: true, roughness: 1, key: 'backdrop.ground' });

  const group = new THREE.Group();
  group.name = 'backdrop';
  const massMesh = new THREE.Mesh(toGeometry(masses), massMat);
  massMesh.name = 'backdrop:masses';
  massMesh.castShadow = false;
  massMesh.receiveShadow = false;
  const winMesh = new THREE.Mesh(toGeometry(windows), winMat);
  winMesh.name = 'backdrop:windows';
  const treeMesh = new THREE.Mesh(toGeometry(trees), treeMat);
  treeMesh.name = 'backdrop:trees';
  const groundMesh = new THREE.Mesh(ground, groundMat);
  groundMesh.name = 'backdrop:ground';
  groundMesh.receiveShadow = true;
  group.add(groundMesh, massMesh, winMesh, treeMesh);
  return {
    group,
    windows: winMesh,
    dispose() {
      for (const m of [massMesh, winMesh, treeMesh, groundMesh]) m.geometry.dispose();
      winMat.dispose();
    },
  };
}
