/**
 * Путь движения (`OverlayState.path`): лента по рельефу. Достижимая часть — сплошная с засечками «оставшегося
 * движения» каждые 1,5 м, недостижимая — цветом `unreachable` и пунктиром. Граница — точка `reachableUpTo`
 * или точная длина из `OverlayHints.reachLength`.
 *
 * Без аллокаций на обновление: буферы выделены под `PATH_CAPACITY` сэмплов, обновляется только использованная часть.
 * Отрезки ресемплируются через 0,25 м и «ложатся» на поверхность (`groundHeightAt`), кроме мест, где поверхность
 * дальше 1 м от прямой (стены, прыжки, лестницы-лазы) — там лента идёт по прямой.
 */
import type { OverlayState } from '@luprodo/game';
import type { CompiledMap, Vec3 } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import type { OverlayStyle } from '../types';
import { applyCommonStyle, FRAG_TAIL, GLSL_COMMON, overlayMaterial, RENDER_ORDER, setColor, uniform } from './common';

export const PATH_CAPACITY = 1536;
export const PATH_SAMPLE = 0.25;
const MAX_DRAPE = 1;

export interface PathSamples {
  readonly capacity: number;
  /** x, y, z сэмплов. */
  readonly xyz: Float32Array;
  /** Длина пути до сэмпла (3D), м. */
  readonly dist: Float32Array;
  /** Длина пути (по сэмплам) до каждой исходной вершины. */
  readonly vertexDist: Float32Array;
  /** Длина исходной ломаной до каждой вершины (3D, как `total` в оверлее). */
  readonly vertexLen: Float32Array;
  count: number;
  vertices: number;
}

export function createPathSamples(capacity = PATH_CAPACITY): PathSamples {
  return {
    capacity,
    xyz: new Float32Array(capacity * 3),
    dist: new Float32Array(capacity),
    vertexDist: new Float32Array(capacity),
    vertexLen: new Float32Array(capacity),
    count: 0,
    vertices: 0,
  };
}

/** Ресемплинг ломаной с драпировкой по рельефу в `out` (без аллокаций). Возвращает число сэмплов. */
export function samplePath(
  points: readonly Vec3[],
  map: CompiledMap | null,
  out: PathSamples,
  step = PATH_SAMPLE,
): number {
  out.count = 0;
  const nv = Math.min(points.length, out.capacity);
  out.vertices = nv;
  if (nv === 0) return 0;
  let horiz = 0;
  for (let i = 1; i < nv; i++) {
    const a = points[i - 1] as Vec3;
    const b = points[i] as Vec3;
    horiz += Math.hypot(b.x - a.x, b.z - a.z);
  }
  const room = Math.max(1, out.capacity - nv);
  const h = Math.max(step, horiz / room);
  let n = 0;
  let acc = 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  const push = (x: number, y: number, z: number) => {
    if (n >= out.capacity) return;
    if (n > 0) acc += Math.hypot(x - px, y - py, z - pz);
    out.xyz[n * 3] = x;
    out.xyz[n * 3 + 1] = y;
    out.xyz[n * 3 + 2] = z;
    out.dist[n] = acc;
    px = x;
    py = y;
    pz = z;
    n++;
  };
  const first = points[0] as Vec3;
  push(first.x, first.y, first.z);
  out.vertexDist[0] = 0;
  out.vertexLen[0] = 0;
  let len = 0;
  for (let i = 1; i < nv; i++) {
    const a = points[i - 1] as Vec3;
    const b = points[i] as Vec3;
    const segH = Math.hypot(b.x - a.x, b.z - a.z);
    const k = Math.max(1, Math.ceil(segH / h - 1e-9));
    for (let j = 1; j <= k; j++) {
      const t = j / k;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const lin = a.y + (b.y - a.y) * t;
      let y = lin;
      if (j < k && map) {
        const g = groundHeightAt(map, x, z);
        if (Math.abs(g - lin) <= MAX_DRAPE) y = g;
      }
      if (j === k) y = b.y;
      push(x, y, z);
    }
    len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    out.vertexDist[i] = acc;
    out.vertexLen[i] = len;
  }
  out.count = n;
  return n;
}

/**
 * Граница достижимой части в длине по сэмплам. `reachLength` (м исходного пути) точнее индекса; полностью
 * достижимый путь — `+∞`.
 */
export function splitDistance(s: PathSamples, reachableUpTo: number, reachLength?: number): number {
  const last = s.vertices - 1;
  if (last <= 0) return Number.POSITIVE_INFINITY;
  if (reachLength !== undefined && Number.isFinite(reachLength)) {
    if (reachLength >= (s.vertexLen[last] as number) - 1e-6) return Number.POSITIVE_INFINITY;
    if (reachLength <= 0) return 0;
    for (let i = 1; i <= last; i++) {
      const l1 = s.vertexLen[i] as number;
      if (reachLength <= l1) {
        const l0 = s.vertexLen[i - 1] as number;
        const f = l1 > l0 ? (reachLength - l0) / (l1 - l0) : 1;
        const d0 = s.vertexDist[i - 1] as number;
        return d0 + ((s.vertexDist[i] as number) - d0) * f;
      }
    }
    return Number.POSITIVE_INFINITY;
  }
  if (reachableUpTo >= last) return Number.POSITIVE_INFINITY;
  return s.vertexDist[Math.max(0, reachableUpTo)] as number;
}

/** Точка пути на длине `d` (по сэмплам) в `out`; `false`, если путь пуст. */
export function pointAtDistance(s: PathSamples, d: number, out: { x: number; y: number; z: number }): boolean {
  const n = s.count;
  if (n === 0) return false;
  let i = 1;
  while (i < n && (s.dist[i] as number) < d) i++;
  if (i >= n) i = n - 1;
  const d0 = s.dist[i - 1] ?? 0;
  const d1 = s.dist[i] as number;
  const f = d1 > d0 ? Math.min(Math.max((d - d0) / (d1 - d0), 0), 1) : 1;
  const a = (i - 1) * 3;
  const b = i * 3;
  out.x = (s.xyz[a] as number) + ((s.xyz[b] as number) - (s.xyz[a] as number)) * f;
  out.y = (s.xyz[a + 1] as number) + ((s.xyz[b + 1] as number) - (s.xyz[a + 1] as number)) * f;
  out.z = (s.xyz[a + 2] as number) + ((s.xyz[b + 2] as number) - (s.xyz[a + 2] as number)) * f;
  return true;
}

/**
 * Лента полушириной `half` вокруг сэмплов (митра на изломах, ограничена): по две вершины на сэмпл,
 * `side` = ±1, `dist` — длина пути. Пишет в переданные буферы.
 */
export function buildRibbon(
  s: PathSamples,
  half: number,
  positions: Float32Array,
  side: Float32Array,
  dist: Float32Array,
): void {
  const n = s.count;
  const P = s.xyz;
  let tx = 0;
  let tz = 1;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3] as number;
    const y = P[i * 3 + 1] as number;
    const z = P[i * 3 + 2] as number;
    let ax = 0;
    let az = 0;
    let bx = 0;
    let bz = 0;
    if (i > 0) {
      ax = x - (P[(i - 1) * 3] as number);
      az = z - (P[(i - 1) * 3 + 2] as number);
      const l = Math.hypot(ax, az);
      if (l > 1e-6) {
        ax /= l;
        az /= l;
      } else ax = az = 0;
    }
    if (i < n - 1) {
      bx = (P[(i + 1) * 3] as number) - x;
      bz = (P[(i + 1) * 3 + 2] as number) - z;
      const l = Math.hypot(bx, bz);
      if (l > 1e-6) {
        bx /= l;
        bz /= l;
      } else bx = bz = 0;
    }
    let cx = ax + bx;
    let cz = az + bz;
    const cl = Math.hypot(cx, cz);
    if (cl > 1e-6) {
      cx /= cl;
      cz /= cl;
      tx = cx;
      tz = cz;
    } else if (bx || bz) {
      tx = bx;
      tz = bz;
    } else if (ax || az) {
      tx = ax;
      tz = az;
    }
    // Нормаль в плоскости XZ и длина митры (по входящему отрезку), не больше 2,5 полуширины.
    const nx = -tz;
    const nz = tx;
    const inN = ax || az ? Math.max(nx * -az + nz * ax, 0.4) : 1;
    const w = half / inN;
    const v = i * 2;
    positions[v * 3] = x + nx * w;
    positions[v * 3 + 1] = y;
    positions[v * 3 + 2] = z + nz * w;
    positions[v * 3 + 3] = x - nx * w;
    positions[v * 3 + 4] = y;
    positions[v * 3 + 5] = z - nz * w;
    side[v] = 1;
    side[v + 1] = -1;
    dist[v] = s.dist[i] as number;
    dist[v + 1] = s.dist[i] as number;
  }
}

const VERT = /* glsl */ `
attribute float aDist;
attribute float aSide;
uniform float uLift;
uniform float uOffset;
varying float vDist;
varying float vSide;
void main() {
  vDist = aDist;
  vSide = aSide;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += uLift + uOffset;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
${GLSL_COMMON}
uniform float uSplit;
uniform float uAngle;
uniform vec3 uReach;
uniform vec3 uUnreach;
uniform vec3 uTick;
uniform float uCore;
uniform vec2 uDash;
uniform float uTickSpacing;
uniform float uFlow;
uniform float uHalf;
uniform float uTickHalf;
varying float vDist;
varying float vSide;
void main() {
  float dist = vDist;
  if (uSnap > 0.0) dist = (floor(dist / uSnap) + 0.5) * uSnap;
  float across = abs(vSide) * uHalf;           // м от осевой
  float coreHalf = uCore * uHalf;
  bool reach = dist <= uSplit;
  vec3 col = reach ? uReach : uUnreach;
  float core = lineA(across, coreHalf);
  if (!reach && uDash.y > 0.0) {
    float ph = mod(dist - uSplit, uDash.x + uDash.y);
    core *= ph < uDash.x ? 1.0 : 0.0;
  }
  if (reach && uFlow > 0.0) {
    core *= 0.82 + 0.18 * (0.5 + 0.5 * sin((dist - uTime * uFlow) * 6.2831853 / 0.9));
  }
  if (reach && uTickSpacing > 0.0 && dist > 0.3) {
    float q = mod(dist, uTickSpacing);
    float band = min(q, uTickSpacing - q);
    float tick = lineA(band, uTickHalf) * lineA(across, coreHalf * 1.9);
    col = mix(col, uTick, tick);
    core = max(core, tick);
  }
  float glow = glowA(across - coreHalf) * 0.6;
  float alpha = max(core, glow) * uOpacity;
  // Mask the halo as well as the core: neither alternative should read as a solid move.
  if (uAngle > 0.0) {
    float phase = mod(vDist, uAngle == 1.0 ? 0.48 : 0.78);
    if (uAngle == 1.0) {
      if (phase > 0.31) discard;
      if (phase > 0.23) col = uTick;
    } else if (phase > 0.36 && (phase < 0.51 || phase > 0.62)) discard;
  }
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
${FRAG_TAIL}
}
`;

export interface PathOverlay {
  readonly mesh: THREE.Mesh;
  readonly samples: PathSamples;
  /** Точка конца доступной части, если путь доступен не целиком. */
  readonly reachEnd: Readonly<{ x: number; y: number; z: number }> | null;
  set(path: OverlayState['path'], reachLength?: number): void;
  setStyle(s: OverlayStyle): void;
  update(dt: number): void;
  dispose(): void;
}

export function createPathOverlay(map: CompiledMap, style: OverlayStyle, angle?: 'A' | 'B'): PathOverlay {
  const samples = createPathSamples();
  const cap = samples.capacity;
  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(cap * 2 * 3), 3);
  const side = new THREE.BufferAttribute(new Float32Array(cap * 2), 1);
  const dist = new THREE.BufferAttribute(new Float32Array(cap * 2), 1);
  for (const a of [pos, side, dist]) a.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', pos);
  geometry.setAttribute('aSide', side);
  geometry.setAttribute('aDist', dist);
  const index = new Uint32Array((cap - 1) * 6);
  for (let i = 0; i < cap - 1; i++) {
    const v = i * 2;
    index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setDrawRange(0, 0);

  const material = overlayMaterial(VERT, FRAG, {
    uOffset: { value: 0.006 },
    uTickHalf: { value: 0.045 },
    uAngle: { value: angle === 'A' ? 1 : angle === 'B' ? 2 : 0 },
    uSplit: { value: 1e9 },
    uReach: { value: new THREE.Color() },
    uUnreach: { value: new THREE.Color() },
    uTick: { value: new THREE.Color() },
    uCore: { value: 1 },
    uDash: { value: new THREE.Vector2() },
    uTickSpacing: { value: 1.5 },
    uFlow: { value: 0 },
    uHalf: { value: 0.1 },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = angle ? `overlay.shot.${angle}` : 'overlay.path';
  mesh.renderOrder = RENDER_ORDER.path;
  mesh.frustumCulled = false;
  mesh.visible = false;

  let half = 0.1;
  let lastPath: OverlayState['path'] | undefined;
  let lastReach: number | undefined;
  const reachPoint = { x: 0, y: 0, z: 0 };
  let hasReach = false;

  const rebuild = () => {
    const n = samples.count;
    buildRibbon(samples, half, pos.array as Float32Array, side.array as Float32Array, dist.array as Float32Array);
    for (const [a, size] of [
      [pos, 3],
      [side, 1],
      [dist, 1],
    ] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 2 * size);
      a.needsUpdate = true;
    }
    geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
  };

  const api: PathOverlay = {
    mesh,
    samples,
    get reachEnd() {
      return hasReach ? reachPoint : null;
    },
    set(path, reachLength) {
      if (path === lastPath && reachLength === lastReach) return;
      lastPath = path;
      lastReach = reachLength;
      if (!path || path.points.length < 2) {
        mesh.visible = false;
        hasReach = false;
        return;
      }
      samplePath(path.points, map, samples);
      const split = splitDistance(samples, path.reachableUpTo, reachLength);
      uniform<number>(material, 'uSplit').value = Number.isFinite(split) ? split : 1e9;
      hasReach = Number.isFinite(split) && pointAtDistance(samples, split, reachPoint);
      rebuild();
      mesh.visible = samples.count > 1;
    },
    setStyle(s) {
      applyCommonStyle(material, s);
      setColor(material, 'uReach', angle === 'A' ? '#54e6d3' : angle === 'B' ? '#ffa935' : s.path.reachable);
      setColor(material, 'uUnreach', s.path.unreachable);
      setColor(material, 'uTick', angle ? '#ffe19a' : s.path.tickColor);
      const core = angle ? Math.max(0.06, s.path.width / 2) : s.path.width / 2;
      const glow = s.glow.strength > 0 ? s.glow.width : 0;
      half = core + glow + s.softness;
      uniform<number>(material, 'uHalf').value = half;
      uniform<number>(material, 'uCore').value = core / half;
      uniform<THREE.Vector2>(material, 'uDash').value.set(s.path.dash?.[0] ?? 0, s.path.dash?.[1] ?? 0);
      uniform<number>(material, 'uTickSpacing').value = angle ? 0 : s.path.tickSpacing;
      uniform<number>(material, 'uFlow').value = angle ? 0 : s.path.flow;
      uniform<number>(material, 'uOffset').value = s.path.offset + (angle ? 0.012 : 0);
      uniform<number>(material, 'uTickHalf').value = s.path.tickHalfWidth;
      if (samples.count > 1) rebuild();
    },
    update(dt) {
      uniform<number>(material, 'uTime').value += dt;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.removeFromParent();
    },
  };
  api.setStyle(style);
  return api;
}
