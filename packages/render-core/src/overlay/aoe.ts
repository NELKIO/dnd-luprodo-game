/**
 * Шаблон области (`OverlayState.aoe`) — декаль по рельефу: фрагменты поверхности карты проверяются в 3D теми же
 * формулами, что `inArea` из `@luprodo/rules` (шар, цилиндр, конус 2024, линия, куб), поэтому круг Fireball на
 * галерее уже, а горизонтальный конус не красит верх уступа выше себя. Край — полоса внутрь, снаружи — ореол.
 * Вертикальные ограничения (низ/верх цилиндра, сечение линии, высота куба) — только «да/нет», края не рисуют.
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

/** Код формы для шейдера. */
export const AOE_SHAPE_CODE = { sphere: 0, emanation: 0, cylinder: 1, cone: 2, line: 3, cube: 4 } as const;
const CUBE_CENTERED = 5;
/** Код узора заливки для шейдера (`OverlayStyle.aoe.pattern.kind`). */
export const AOE_PATTERN_CODE = { solid: 0, hatch: 1, halftone: 2 } as const;
const DEFAULT_LINE_WIDTH = 1.5;

const FRAG = /* glsl */ `
${GLSL_COMMON}
uniform int uShape;
uniform vec3 uOrigin;
uniform vec3 uDir;
uniform vec3 uR;
uniform vec3 uU;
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

// > 0 внутри (≈ расстояние до края по горизонтали), < 0 снаружи.
float aoeMeasure(vec3 p) {
  vec3 d = p - uOrigin;
  if (uShape == 0) return uSize - length(d);
  if (uShape == 1) {
    if (d.y < -VTOL || (uWidth >= 0.0 && d.y > uWidth + VTOL)) return -1e3;
    return uSize - length(d.xz);
  }
  if (uShape == 2) {
    float t = dot(d, uDir);
    float perp = sqrt(max(dot(d, d) - t * t, 0.0));
    return min(min(t, uSize - t), (0.5 * max(t, 0.0) - perp) * 0.894427);
  }
  if (uShape == 3) {
    float half_ = 0.5 * uWidth;
    float t = dot(d, uDir);
    float side = dot(d, uR);
    float up = dot(d, uU);
    if (abs(up) > half_ + VTOL) return -1e3;
    return min(min(t, uSize - t), half_ - abs(side));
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

void main() {
  vec3 p = snapXZ(vWorld);
  float m = aoeMeasure(p);
  float inside = fillA(m);
  float edge = inside * fillA(uEdgeWidth - m);
  float pulse = uPulse > 0.0 ? 0.8 + 0.2 * sin(uTime * 6.2831853 * uPulse) : 1.0;
  vec3 fillC = uValid > 0.5 ? uFill : uInvalid;
  vec3 edgeC = uValid > 0.5 ? uEdge : uInvalid;
  float glow = m < 0.0 && m > -50.0 ? glowA(-m) * 0.7 : 0.0;
  float a = max(max(inside * uFillOpacity * pulse * patternA(p.xz, m), edge), glow);
  vec3 col = mix(fillC, edgeC, clamp(edge + (m < 0.0 ? 1.0 : 0.0), 0.0, 1.0));
  float alpha = a * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
${FRAG_TAIL}
}
`;

/** Uniforms формы для шейдера (чистая функция, проверяется тестом против `inArea`). */
export interface AoeUniforms {
  shape: number;
  origin: Vec3;
  dir: Vec3;
  r: Vec3;
  u: Vec3;
  size: number;
  width: number;
}

export function aoeUniforms(a: NonNullable<OverlayState['aoe']>): AoeUniforms {
  const zero = { x: 0, y: 0, z: 0 };
  const out: AoeUniforms = {
    shape: AOE_SHAPE_CODE[a.shape],
    origin: { ...a.origin },
    dir: { ...(a.dir ?? zero) },
    r: { x: 1, y: 0, z: 0 },
    u: { x: 0, y: 1, z: 0 },
    size: a.size,
    width: a.width ?? -1,
  };
  const d = a.dir;
  if (a.shape === 'cone' || a.shape === 'line') {
    const len = d ? Math.hypot(d.x, d.y, d.z) : 0;
    if (!d || len < 1e-9) {
      out.size = -1; // нет направления — пустая область (как `inArea`)
      return out;
    }
    const f = { x: d.x / len, y: d.y / len, z: d.z / len };
    out.dir = f;
    if (a.shape === 'line') {
      out.width = a.width ?? DEFAULT_LINE_WIDTH;
      const hl = Math.hypot(f.x, f.z);
      const rx = hl > 1e-9 ? f.z / hl : 1;
      const rz = hl > 1e-9 ? -f.x / hl : 0;
      out.r = { x: rx, y: 0, z: rz };
      out.u = { x: f.y * rz, y: f.z * rx - f.x * rz, z: -f.y * rx };
    }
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
  const dot = (v: Vec3) => dx * v.x + dy * v.y + dz * v.z;
  switch (u.shape) {
    case 0:
      return u.size - Math.hypot(dx, dy, dz);
    case 1:
      if (dy < -VTOL || (u.width >= 0 && dy > u.width + VTOL)) return -1e3;
      return u.size - Math.hypot(dx, dz);
    case 2: {
      const t = dot(u.dir);
      const perp = Math.sqrt(Math.max(dx * dx + dy * dy + dz * dz - t * t, 0));
      return Math.min(Math.min(t, u.size - t), (0.5 * Math.max(t, 0) - perp) * 0.894427);
    }
    case 3: {
      const half = 0.5 * u.width;
      const t = dot(u.dir);
      if (Math.abs(dot(u.u)) > half + VTOL) return -1e3;
      return Math.min(Math.min(t, u.size - t), half - Math.abs(dot(u.r)));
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
  set(a: OverlayState['aoe']): void;
  setStyle(s: OverlayStyle): void;
  update(dt: number): void;
  dispose(): void;
}

export function createAoeOverlay(surface: THREE.BufferGeometry, style: OverlayStyle): AoeOverlay {
  const material = overlayMaterial(SURFACE_VERT, FRAG, {
    uShape: { value: 0 },
    uOrigin: { value: new THREE.Vector3() },
    uDir: { value: new THREE.Vector3() },
    uR: { value: new THREE.Vector3() },
    uU: { value: new THREE.Vector3() },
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

  const api: AoeOverlay = {
    mesh,
    set(a) {
      if (!a) {
        mesh.visible = false;
        return;
      }
      const u = aoeUniforms(a);
      uniform<number>(material, 'uShape').value = u.shape;
      v3('uOrigin', u.origin);
      v3('uDir', u.dir);
      v3('uR', u.r);
      v3('uU', u.u);
      uniform<number>(material, 'uSize').value = u.size;
      uniform<number>(material, 'uWidth').value = u.width;
      uniform<number>(material, 'uValid').value = a.valid ? 1 : 0;
      mesh.visible = u.size > 0;
    },
    setStyle(s) {
      applyCommonStyle(material, s);
      setColor(material, 'uFill', s.aoe.fill);
      setColor(material, 'uEdge', s.aoe.edge);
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
