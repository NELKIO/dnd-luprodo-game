/**
 * Декаль по рельефу. Шар и куб сохраняют 3D-сечение, цилиндр спускается по ступеням,
 * линия и конус проецируются на пол между высотами заклинателя и прицела. Список
 * задетых существ по-прежнему определяют правила, а не проекция на пол.
 */
import type { OverlayState } from '@luprodo/game';
import type { Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { OverlayStyle } from '../types';
import {
  applyCommonStyle,
  FRAG_TAIL,
  GLSL_COMMON,
  overlayMaterial,
  RENDER_ORDER,
  SURFACE_VERT,
  setColor,
  uniform,
} from './common';
import type { SpellTone } from './targetPreview';

// A dark outline in the skin (e.g. sunlit Sakura limestone) calls for dark spell rims too.
const TONES: Record<SpellTone, { fill: string; edge: string; darkEdge: string }> = {
  fire: { fill: '#ff711e', edge: '#ffdb83', darkEdge: '#88411e' },
  cold: { fill: '#52defc', edge: '#cffaff', darkEdge: '#156079' },
  lightning: { fill: '#6e92ff', edge: '#cad6ff', darkEdge: '#343b95' },
  radiant: { fill: '#ffd652', edge: '#fffae5', darkEdge: '#795818' },
  control: { fill: '#b175fa', edge: '#ffdb97', darkEdge: '#633980' },
  heal: { fill: '#5cedb3', edge: '#ffefac', darkEdge: '#1d6951' },
};

/** Код формы для шейдера. */
export const AOE_SHAPE_CODE = { sphere: 0, emanation: 0, cylinder: 1, cone: 2, line: 3, cube: 4 } as const;
const CUBE_CENTERED = 5;
/** Код узора заливки для шейдера (`OverlayStyle.aoe.pattern.kind`). */
export const AOE_PATTERN_CODE = { solid: 0, hatch: 1, halftone: 2 } as const;
const DEFAULT_LINE_WIDTH = 1.5;
const TERRAIN_MARGIN = 1.6;
const MAX_PLACED = 3; // Three committed impacts plus the live cursor, all in one pass.

const FRAG = /* glsl */ `
${GLSL_COMMON}
uniform int uShape;
uniform vec3 uOrigin;
uniform vec3 uDir;
uniform vec4 uPlaced[${MAX_PLACED}]; // xyz = centre, w = signed radius (negative if invalid)
uniform int uPlacedCount;
uniform float uSize;
uniform float uWidth;
uniform float uValid;
uniform vec3 uFill;
uniform vec3 uEdge;
uniform vec3 uInvalid;
uniform float uFillOpacity;
uniform float uEdgeWidth;
uniform float uPulse;
uniform int uPattern;
uniform float uPatternScale;
uniform float uPatternAngle;
varying vec3 vWorld;
varying float vFloor;

const float VTOL = 0.02;
const float TERRAIN_MARGIN = ${TERRAIN_MARGIN};

// > 0 внутри (≈ расстояние до края по горизонтали), < 0 снаружи.
float aoeMeasure(vec3 p) {
  vec3 d = p - uOrigin;
  if (uShape == 0) return uSize - length(d);
  if (uShape == 1) {
    if (d.y < -TERRAIN_MARGIN || (uWidth >= 0.0 && d.y > uWidth + VTOL)) return -1e3;
    return uSize - length(d.xz);
  }
  if (uShape == 2 || uShape == 3) {
    float t = dot(d.xz, uDir.xz);
    float side = abs(d.x * uDir.z - d.z * uDir.x);
    float half_ = 0.5 * (uShape == 2 ? max(t, 0.0) : uWidth);
    // Include the terrain below an uphill aim (or above a downhill aim), not a disconnected storey.
    float rise = t * uDir.y;
    if (abs(d.y - clamp(d.y, min(0.0, rise), max(0.0, rise))) > max(TERRAIN_MARGIN, half_)) return -1e3;
    return min(min(t, uSize - t), (half_ - side) * (uShape == 2 ? 0.894427 : 1.0));
  }
  float half_ = 0.5 * uSize;
  if (abs(d.y) > half_ + VTOL) return -1e3;
  if (uShape == 4) {
    float t = dot(d.xz, uDir.xz);
    float side = d.x * uDir.z - d.z * uDir.x;
    return min(min(t, uSize - t), half_ - abs(side));
  }
  return half_ - max(abs(d.x), abs(d.z));
}

// Узор заливки: 1 — сплошная; штриховка — полосы 40 % шага; растр — точки, крупнее к центру области.
float patternA(vec2 xz, float m) {
  if (uPattern == 0) return 1.0;
  float sc = max(uPatternScale, 1e-3);
  float c = cos(uPatternAngle);
  float s = sin(uPatternAngle);
  vec2 q = vec2(c * xz.x + s * xz.y, -s * xz.x + c * xz.y) / sc;
  if (uPattern == 1) return lineA(abs(fract(q.x) - 0.5) * sc, 0.2 * sc);
  float r = mix(0.18, 0.42, clamp(m / 1.5, 0.0, 1.0)) * sc;
  return fillA(r - length(fract(q) - 0.5) * sc);
}

vec4 footprint(vec3 p, vec3 origin, float m, float valid) {
  float inside = fillA(m);
  // Preserve a readable outline at grazing angles without moving the rules boundary.
  float aa = uSnap > 0.0 ? 0.0 : clamp(fwidth(m), uSoft, 0.12);
  float width = max(uEdgeWidth, 1.6 * aa);
  float edge = aa > 0.0 ? 1.0 - smoothstep(0.5 * (width - aa), 0.5 * (width + aa), abs(m))
                        : inside * fillA(width - m);
  float pulse = uPulse > 0.0 ? 0.8 + 0.2 * sin(uTime * 6.2831853 * uPulse) : 1.0;
  vec3 fillC = valid > 0.5 ? uFill : uInvalid;
  vec3 edgeC = valid > 0.5 ? uEdge : uInvalid;
  float glow = glowA(abs(m) * 0.45);
  // Boost only the boundary's local halo, not other overlay layers.
  if (uGlow > 0.0) glow = max(glow, 0.60 * exp(-abs(m) / max(uGlowWidth, 0.001)));
  // The target center is independent of movement markers and the caster range ring.
  // Restrict it to the picked floor, not another storey directly overhead.
  if ((uShape < 2 || uShape == 5) && abs(p.y - origin.y) < 0.45) {
    vec2 d = abs(p.xz - origin.xz);
    float r = length(d);
    float stroke = max(0.035, aa * 0.55);
    float ticks = lineA(min(d.x, d.y), stroke) * lineA(abs(r - 0.36), 0.15);
    edge = max(edge, max(ticks, max(fillA(0.07 - r), lineA(abs(r - 0.30), stroke))));
  }
  float a = max(max(inside * uFillOpacity * pulse * patternA(p.xz, m), edge), glow);
  vec3 col = mix(fillC, edgeC, max(edge, glow));
  return vec4(col, a);
}

void main() {
  vec3 p = snapXZ(vWorld);
  vec4 best = footprint(p, uOrigin, aoeMeasure(p), uValid);
  // Keep each rim and reticle visible inside another sphere, without stacking fill alpha.
  for (int i = 0; i < ${MAX_PLACED}; i++) {
    if (i >= uPlacedCount) break;
    vec4 s = uPlaced[i];
    vec4 pick = footprint(p, s.xyz, abs(s.w) - length(p - s.xyz), step(0.0, s.w));
    pick.a *= 0.76;
    if (pick.a > best.a) best = pick;
  }
  best.a *= uOpacity * vFloor;
  if (best.a < 0.004) discard;
  gl_FragColor = best;
${FRAG_TAIL}
}
`;

/** Uniforms формы для шейдера (чистая функция, проверяется тестом против `inArea`). */
export interface AoeUniforms {
  shape: number;
  origin: Vec3;
  /** Unit XZ heading, with the aim's rise per horizontal metre in Y. */
  dir: Vec3;
  size: number;
  width: number;
}

export function aoeUniforms(a: NonNullable<OverlayState['aoe']>): AoeUniforms {
  const zero = { x: 0, y: 0, z: 0 };
  const out: AoeUniforms = {
    shape: AOE_SHAPE_CODE[a.shape],
    origin: { ...a.origin, y: a.origin.y - (a.sampleHeight ?? 0) },
    dir: { ...(a.dir ?? zero) },
    size: a.size,
    width: a.width ?? -1,
  };
  const d = a.dir;
  if (a.shape === 'cone' || a.shape === 'line') {
    const len = d ? Math.hypot(d.x, d.z) : 0;
    if (!d || len < 1e-9) {
      out.size = -1; // нет направления — пустая область (как `inArea`)
      return out;
    }
    out.dir = { x: d.x / len, y: d.y / len, z: d.z / len };
    if (a.shape === 'line') out.width = a.width ?? DEFAULT_LINE_WIDTH;
  } else if (a.shape === 'cube') {
    const hl = d ? Math.hypot(d.x, d.z) : 0;
    if (!d || hl < 1e-9) out.shape = CUBE_CENTERED;
    else out.dir = { x: d.x / hl, y: 0, z: d.z / hl };
  }
  return out;
}

const VTOL = 0.02;

/** CPU-копия `aoeMeasure` из шейдера: > 0 внутри, < 0 снаружи (для тестов и подсказок без GPU). */
export function aoeMeasure(u: AoeUniforms, p: Vec3): number {
  const dx = p.x - u.origin.x;
  const dy = p.y - u.origin.y;
  const dz = p.z - u.origin.z;
  switch (u.shape) {
    case 0:
      return u.size - Math.hypot(dx, dy, dz);
    case 1:
      if (dy < -TERRAIN_MARGIN || (u.width >= 0 && dy > u.width + VTOL)) return -1e3;
      return u.size - Math.hypot(dx, dz);
    case 2:
    case 3: {
      const t = dx * u.dir.x + dz * u.dir.z;
      const side = Math.abs(dx * u.dir.z - dz * u.dir.x);
      const half = 0.5 * (u.shape === 2 ? Math.max(t, 0) : u.width);
      const rise = t * u.dir.y;
      const margin = Math.max(TERRAIN_MARGIN, half);
      if (dy < Math.min(0, rise) - margin || dy > Math.max(0, rise) + margin) return -1e3;
      return Math.min(t, u.size - t, (half - side) * (u.shape === 2 ? 0.894427 : 1));
    }
    default: {
      const half = 0.5 * u.size;
      if (Math.abs(dy) > half + VTOL) return -1e3;
      if (u.shape === 4) {
        const t = dx * u.dir.x + dz * u.dir.z;
        const side = dx * u.dir.z - dz * u.dir.x;
        return Math.min(Math.min(t, u.size - t), half - Math.abs(side));
      }
      return half - Math.max(Math.abs(dx), Math.abs(dz));
    }
  }
}

export interface AoeOverlay {
  readonly mesh: THREE.Mesh;
  set(a: OverlayState['aoe'], impacts?: OverlayState['aoes'], tone?: SpellTone): void;
  setStyle(s: OverlayStyle): void;
  update(dt: number): void;
  dispose(): void;
}

export function createAoeOverlay(surface: THREE.BufferGeometry, style: OverlayStyle): AoeOverlay {
  const placed = Array.from({ length: MAX_PLACED }, () => new THREE.Vector4());
  const material = overlayMaterial(SURFACE_VERT, FRAG, {
    uShape: { value: 0 },
    uOrigin: { value: new THREE.Vector3() },
    uDir: { value: new THREE.Vector3() },
    uPlaced: { value: placed },
    uPlacedCount: { value: 0 },
    uSize: { value: 0 },
    uWidth: { value: -1 },
    uValid: { value: 1 },
    uFill: { value: new THREE.Color() },
    uEdge: { value: new THREE.Color() },
    uInvalid: { value: new THREE.Color() },
    uFillOpacity: { value: 0.2 },
    uEdgeWidth: { value: 0.1 },
    uPulse: { value: 0 },
    uPattern: { value: 0 },
    uPatternScale: { value: 0.35 },
    uPatternAngle: { value: 0 },
  });
  const mesh = new THREE.Mesh(surface, material);
  mesh.name = 'overlay.aoe';
  mesh.renderOrder = RENDER_ORDER.aoe;
  mesh.frustumCulled = false;
  mesh.visible = false;
  const v3 = (name: string, p: Vec3) => uniform<THREE.Vector3>(material, name).value.set(p.x, p.y, p.z);

  let tone: SpellTone | undefined;
  const baseEdge = new THREE.Color();
  const applyTone = () => {
    const palette = tone && TONES[tone];
    const edge = baseEdge.set(style.aoe.edge);
    const dark = 0.2126 * edge.r + 0.7152 * edge.g + 0.0722 * edge.b < 0.25;
    setColor(material, 'uFill', palette?.fill ?? style.aoe.fill);
    setColor(material, 'uEdge', palette ? (dark ? palette.darkEdge : palette.edge) : edge);
  };
  const api: AoeOverlay = {
    mesh,
    set(area, impacts, nextTone) {
      if (tone !== nextTone) {
        tone = nextTone;
        applyTone();
      }
      // `aoes` includes the live cursor as its final entry, not an extra fifth sphere.
      const a = impacts?.at(-1) ?? area;
      let count = 0;
      if (a?.shape === 'sphere' && impacts) {
        for (let i = 0; i < impacts.length - 1 && count < MAX_PLACED; i++) {
          const pick = impacts[i];
          if (pick?.shape !== 'sphere' || !(pick.size > 0)) continue;
          const { x, y, z } = pick.origin;
          if (!Number.isFinite(x + y + z + pick.size)) continue;
          placed[count++]?.set(x, y - (pick.sampleHeight ?? 0), z, pick.valid ? pick.size : -pick.size);
        }
      }
      uniform<number>(material, 'uPlacedCount').value = count;
      if (!a) {
        mesh.visible = false;
        return;
      }
      const u = aoeUniforms(a);
      uniform<number>(material, 'uShape').value = u.shape;
      v3('uOrigin', u.origin);
      v3('uDir', u.dir);
      uniform<number>(material, 'uSize').value = u.size;
      uniform<number>(material, 'uWidth').value = u.width;
      uniform<number>(material, 'uValid').value = a.valid ? 1 : 0;
      mesh.visible = u.size > 0;
    },
    setStyle(s) {
      applyCommonStyle(material, s);
      style = s;
      applyTone();
      setColor(material, 'uInvalid', s.aoe.invalid);
      uniform<number>(material, 'uFillOpacity').value = s.aoe.fillOpacity;
      uniform<number>(material, 'uEdgeWidth').value = s.aoe.edgeWidth;
      uniform<number>(material, 'uPulse').value = s.aoe.pulse;
      uniform<number>(material, 'uPattern').value = AOE_PATTERN_CODE[s.aoe.pattern.kind] ?? 0;
      uniform<number>(material, 'uPatternScale').value = s.aoe.pattern.scale;
      uniform<number>(material, 'uPatternAngle').value = THREE.MathUtils.degToRad(s.aoe.pattern.angle);
    },
    update(dt) {
      uniform<number>(material, 'uTime').value += dt;
    },
    dispose() {
      material.dispose();
      mesh.removeFromParent();
    },
  };
  api.setStyle(style);
  return api;
}
