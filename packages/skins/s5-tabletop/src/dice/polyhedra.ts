/**
 * Геометрия игральных костей d4–d20 без three.js (общая для физики cannon-es и для мешей):
 * вершины → выпуклая оболочка с многоугольными гранями (CCW снаружи) → нумерация (противоположные грани в сумме
 * дают `sides + 1`; у d4 числа стоят у вершин и читается верхняя вершина) → группа вращательных симметрий тела.
 *
 * Группа симметрий нужна для «докатки» до результата ядра: физика катит кость как есть, а видимая модель
 * поворачивается на симметрию S тела (форма та же, меняются только надписи), чтобы сверху оказалось нужное число.
 */

export type DieKind = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20';
export const DIE_KINDS: readonly DieKind[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
export type V3 = [number, number, number];
/** Кватернион `[x, y, z, w]`. */
export type Q4 = [number, number, number, number];

export interface DieShape {
  kind: DieKind;
  sides: number;
  /** Радиус описанной сферы, м мира. */
  radius: number;
  vertices: V3[];
  /** Грани — индексы вершин против часовой стрелки при взгляде снаружи. */
  faces: number[][];
  normals: V3[];
  /** Число на грани (у d4 — 0: числа у вершин). */
  faceValue: number[];
  /** Число у вершины (только d4). */
  vertexValue: number[];
  /** Направление «верха» для значения `v` — `upDirs[v - 1]` (нормаль грани, у d4 — направление на вершину). */
  upDirs: V3[];
  /** Вращательные симметрии тела (матрицы 3×3 по строкам). */
  symmetries: number[][];
  /** `fix[v - 1][k]` — симметрия-кватернион, которая переводит признак значения `v` в признак `k` (грань/вершина). */
  fix: Q4[][];
}

const PHI = (1 + Math.sqrt(5)) / 2;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.sqrt(dot(a, a));
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a: V3): V3 => scale(a, 1 / (len(a) || 1));

/** Вершины тела до масштаба. */
function rawVertices(kind: DieKind): V3[] {
  const out: V3[] = [];
  const s = [-1, 1];
  switch (kind) {
    case 'd4':
      return [
        [1, 1, 1],
        [1, -1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
      ];
    case 'd6':
      for (const x of s) for (const y of s) for (const z of s) out.push([x, y, z]);
      return out;
    case 'd8':
      return [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ];
    case 'd10': {
      // Пятиугольный трапецоэдр: грани-«воздушные змеи» плоские при h = z0·(1 + cos36°)/(1 − cos36°).
      const z0 = 0.105;
      const c = Math.cos(Math.PI / 5);
      const h = (z0 * (1 + c)) / (1 - c);
      out.push([0, h, 0], [0, -h, 0]);
      for (let k = 0; k < 5; k++) {
        const a = (2 * Math.PI * k) / 5;
        const b = (2 * Math.PI * (k + 0.5)) / 5;
        out.push([Math.cos(a), z0, Math.sin(a)], [Math.cos(b), -z0, Math.sin(b)]);
      }
      return out;
    }
    case 'd12': {
      const p = 1 / PHI;
      for (const x of s) for (const y of s) for (const z of s) out.push([x, y, z]);
      for (const a of s)
        for (const b of s) {
          out.push([0, a * p, b * PHI]);
          out.push([a * p, b * PHI, 0]);
          out.push([a * PHI, 0, b * p]);
        }
      return out;
    }
    case 'd20':
      for (const a of s)
        for (const b of s) {
          out.push([0, a, b * PHI]);
          out.push([a, b * PHI, 0]);
          out.push([a * PHI, 0, b]);
        }
      return out;
  }
}

/** Выпуклая оболочка малого набора точек: опорные плоскости по тройкам, совпадающие плоскости — одна грань. */
export function convexFaces(vs: V3[]): { faces: number[][]; normals: V3[] } {
  const faces: number[][] = [];
  const normals: V3[] = [];
  const seen = new Set<string>();
  const n = vs.length;
  const tol = 1e-6 * Math.max(...vs.map(len));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const a = vs[i] as V3;
        let nn = cross(sub(vs[j] as V3, a), sub(vs[k] as V3, a));
        if (len(nn) < 1e-9) continue;
        nn = norm(nn);
        let d = dot(nn, a);
        let pos = 0;
        let neg = 0;
        for (const p of vs) {
          const sd = dot(nn, p) - d;
          if (sd > tol) pos++;
          else if (sd < -tol) neg++;
        }
        if (pos > 0 && neg > 0) continue;
        if (pos > 0) {
          nn = scale(nn, -1);
          d = -d;
        }
        const key = nn.map((x) => Math.round(x * 1e4)).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const on: number[] = [];
        for (let m = 0; m < n; m++) if (Math.abs(dot(nn, vs[m] as V3) - d) <= tol) on.push(m);
        // Порядок против часовой стрелки при взгляде снаружи (базис u, w = n × u, n — правый).
        const c = on.reduce<V3>(
          (acc, m) => [acc[0] + (vs[m] as V3)[0], acc[1] + (vs[m] as V3)[1], acc[2] + (vs[m] as V3)[2]],
          [0, 0, 0],
        );
        const cc = scale(c, 1 / on.length);
        const u = norm(sub(vs[on[0] as number] as V3, cc));
        const w = cross(nn, u);
        on.sort((p, q) => {
          const dp = sub(vs[p] as V3, cc);
          const dq = sub(vs[q] as V3, cc);
          return Math.atan2(dot(dp, w), dot(dp, u)) - Math.atan2(dot(dq, w), dot(dq, u));
        });
        faces.push(on);
        normals.push(nn);
      }
  return { faces, normals };
}

export function faceCentroid(shape: Pick<DieShape, 'vertices'>, face: number[]): V3 {
  const c: V3 = [0, 0, 0];
  for (const i of face) {
    const v = shape.vertices[i] as V3;
    c[0] += v[0];
    c[1] += v[1];
    c[2] += v[2];
  }
  return scale(c, 1 / face.length);
}

/** Матрица 3×3 (по строкам) × вектор. */
export function mulMV(m: number[], v: V3): V3 {
  return [
    (m[0] as number) * v[0] + (m[1] as number) * v[1] + (m[2] as number) * v[2],
    (m[3] as number) * v[0] + (m[4] as number) * v[1] + (m[5] as number) * v[2],
    (m[6] as number) * v[0] + (m[7] as number) * v[1] + (m[8] as number) * v[2],
  ];
}

/** Матрица поворота (по строкам) → кватернион `[x, y, z, w]`. */
export function matToQuat(m: number[]): Q4 {
  const [m11, m12, m13, m21, m22, m23, m31, m32, m33] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const tr = m11 + m22 + m33;
  let x: number;
  let y: number;
  let z: number;
  let w: number;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    w = 0.25 / s;
    x = (m32 - m23) * s;
    y = (m13 - m31) * s;
    z = (m21 - m12) * s;
  } else if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
    w = (m32 - m23) / s;
    x = 0.25 * s;
    y = (m12 + m21) / s;
    z = (m13 + m31) / s;
  } else if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
    w = (m13 - m31) / s;
    x = (m12 + m21) / s;
    y = 0.25 * s;
    z = (m23 + m32) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    w = (m21 - m12) / s;
    x = (m13 + m31) / s;
    y = (m23 + m32) / s;
    z = 0.25 * s;
  }
  const l = Math.hypot(x, y, z, w);
  return [x / l, y / l, z / l, w / l];
}

/** Поворот вектора кватернионом `[x, y, z, w]`. */
export function rotate(q: Q4, v: V3): V3 {
  const [qx, qy, qz, qw] = q;
  const ix = qw * v[0] + qy * v[2] - qz * v[1];
  const iy = qw * v[1] + qz * v[0] - qx * v[2];
  const iz = qw * v[2] + qx * v[1] - qy * v[0];
  const iw = -qx * v[0] - qy * v[1] - qz * v[2];
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}

/** Произведение кватернионов `a · b` (сначала `b`, потом `a`). */
export function qmul(a: Q4, b: Q4): Q4 {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    ax * bw + aw * bx + ay * bz - az * by,
    ay * bw + aw * by + az * bx - ax * bz,
    az * bw + aw * bz + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Все вращения, переводящие множество вершин в себя (через пары «грань + её вершина»). */
function symmetryGroup(vertices: V3[], faces: number[][], normals: V3[]): number[][] {
  const out: number[][] = [];
  const keys = new Set<string>();
  const f0 = faces[0] as number[];
  const n0 = normals[0] as V3;
  const c0 = faceCentroid({ vertices }, f0);
  const r = len(sub(vertices[f0[0] as number] as V3, c0));
  const e0 = norm(sub(vertices[f0[0] as number] as V3, c0));
  const b0 = cross(n0, e0);
  const tol = 1e-5 * Math.max(...vertices.map(len));
  faces.forEach((f, j) => {
    if (f.length !== f0.length) return;
    const nj = normals[j] as V3;
    const cj = faceCentroid({ vertices }, f);
    for (const q of f) {
      if (Math.abs(len(sub(vertices[q] as V3, cj)) - r) > tol) continue;
      const ej = norm(sub(vertices[q] as V3, cj));
      const bj = cross(nj, ej);
      // R = Fj · F0ᵀ, где F — столбцы (e, b, n).
      const m: number[] = [];
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 3; col++)
          m.push(
            (ej[row] as number) * (e0[col] as number) +
              (bj[row] as number) * (b0[col] as number) +
              (nj[row] as number) * (n0[col] as number),
          );
      const ok = vertices.every((v) => {
        const w = mulMV(m, v);
        return vertices.some((u) => Math.abs(u[0] - w[0]) + Math.abs(u[1] - w[1]) + Math.abs(u[2] - w[2]) < tol * 3);
      });
      if (!ok) continue;
      const key = m.map((x) => Math.round(x * 1e4)).join(',');
      if (keys.has(key)) continue;
      keys.add(key);
      out.push(m);
    }
  });
  return out;
}

/** Размер кости в мире (радиус описанной сферы): d4 крупнее — у него низкий профиль. */
export const DIE_RADIUS: Record<DieKind, number> = {
  d4: 1.05,
  d6: 0.92,
  d8: 0.95,
  d10: 0.95,
  d12: 0.98,
  d20: 1.02,
};

function buildShape(kind: DieKind): DieShape {
  const raw = rawVertices(kind);
  const rmax = Math.max(...raw.map(len));
  const radius = DIE_RADIUS[kind];
  const vertices = raw.map((v) => scale(v, radius / rmax));
  const { faces, normals } = convexFaces(vertices);
  const sides = kind === 'd4' ? 4 : faces.length;
  const faceValue = faces.map(() => 0);
  const vertexValue = vertices.map(() => 0);
  let upDirs: V3[];
  if (kind === 'd4') {
    vertices.forEach((_, i) => {
      vertexValue[i] = i + 1;
    });
    upDirs = vertices.map(norm);
  } else {
    // Пары противоположных граней получают v и sides + 1 − v; порядок обхода — сверху вниз, по кругу.
    const order = faces
      .map((_, i) => i)
      .sort((a, b) => {
        const na = normals[a] as V3;
        const nb = normals[b] as V3;
        const dy = nb[1] - na[1];
        return Math.abs(dy) > 1e-6 ? dy : Math.atan2(na[2], na[0]) - Math.atan2(nb[2], nb[0]);
      });
    let next = 1;
    for (const i of order) {
      if (faceValue[i]) continue;
      const ni = normals[i] as V3;
      const opp = normals.findIndex((nj) => dot(ni, nj) < -1 + 1e-6);
      faceValue[i] = next;
      if (opp >= 0) faceValue[opp] = sides + 1 - next;
      next++;
      while (faceValue.includes(next)) next++;
    }
    upDirs = [];
    for (let v = 1; v <= sides; v++) upDirs.push(normals[faceValue.indexOf(v)] as V3);
  }
  const symmetries = symmetryGroup(vertices, faces, normals);
  // Признаки, на которые может «лечь» кость: грани (или вершины у d4) в порядке индексов.
  const features: V3[] = kind === 'd4' ? vertices.map(norm) : normals;
  const fix: Q4[][] = [];
  for (let v = 1; v <= sides; v++) {
    const from = upDirs[v - 1] as V3;
    const row: Q4[] = [];
    for (const to of features) {
      const m = symmetries.find((s) => dot(mulMV(s, from), to) > 1 - 1e-5);
      if (!m) throw new Error(`dice.noSymmetry: ${kind} ${v}`);
      row.push(matToQuat(m));
    }
    fix.push(row);
  }
  return { kind, sides, radius, vertices, faces, normals, faceValue, vertexValue, upDirs, symmetries, fix };
}

const cache = new Map<DieKind, DieShape>();
export function dieShape(kind: DieKind): DieShape {
  let s = cache.get(kind);
  if (!s) {
    s = buildShape(kind);
    cache.set(kind, s);
  }
  return s;
}

/** Какой признак (грань или вершина у d4) смотрит вверх при повороте `q`, и насколько ровно (cos угла). */
export function landedFeature(shape: DieShape, q: Q4): { index: number; dot: number } {
  const features: V3[] = shape.kind === 'd4' ? shape.vertices.map(norm) : shape.normals;
  let best = -1;
  let bestDot = Number.NEGATIVE_INFINITY;
  features.forEach((f, i) => {
    const y = rotate(q, f)[1];
    if (y > bestDot) {
      bestDot = y;
      best = i;
    }
  });
  return { index: best, dot: bestDot };
}

/** Значение, которое показывает кость в повороте `q` (видимая модель с поправкой уже учтена в `q`). */
export function valueUp(shape: DieShape, q: Q4): number {
  let best = 1;
  let bestY = Number.NEGATIVE_INFINITY;
  shape.upDirs.forEach((d, i) => {
    const y = rotate(q, d)[1];
    if (y > bestY) {
      bestY = y;
      best = i + 1;
    }
  });
  return best;
}

/** `'3d6'` → `{ count: 3, kind: 'd6' }`; неизвестная кость — `null`. */
export function parseDice(dice: string): { count: number; kind: DieKind } | null {
  const m = /^(\d*)d(\d+)$/.exec(dice.trim());
  if (!m) return null;
  const kind = `d${m[2]}` as DieKind;
  if (!DIE_KINDS.includes(kind)) return null;
  return { count: m[1] ? Number(m[1]) : 1, kind };
}
