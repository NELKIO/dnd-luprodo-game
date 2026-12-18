/**
 * Значки: на земле (`OverlayState.markers` — цель движения, «нельзя», прыжок; точки атак по возможности на пути,
 * конец доступной части пути) и над целью (укрытие ½ / ¾ / полное, высота) — процедурные SDF-иконки в двух
 * инстансных мешах. Значки на земле повёрнуты к камере по рысканию, верхние — билборды. Тёмная обводка —
 * читаемость на любом фоне. В пиксельном стиле иконка рисуется по сетке 12×12.
 */
import type { OverlayState } from '@luprodo/game';
import type { Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { HintMarkerKind, MarkerKind, OverlayStyle } from '../types';
import { applyCommonStyle, GLSL_COMMON, overlayMaterial, RENDER_ORDER, uniform } from './common';

export const MAX_GROUND_MARKERS = 48;
export const MAX_ICONS = 8;

export type AnyMarkerKind = MarkerKind | HintMarkerKind;

/** Коды иконок в шейдере. */
export const MARKER_CODE: Record<AnyMarkerKind, number> = {
  moveDest: 0,
  invalid: 1,
  jumpArc: 2,
  oaWarn: 3,
  reachEnd: 4,
  coverHalf: 5,
  coverThreeQuarters: 6,
  coverFull: 7,
  highGround: 8,
};

const ICON_SDF = /* glsl */ `
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
float shieldW(float y) { return y > -0.1 ? 0.62 : 0.62 * clamp((y + 0.88) / 0.78, 0.0, 1.0); }
// Щит: верх y=0.72, острый низ y=-0.88.
float sdShield(vec2 p) {
  return max(max(p.y - 0.72, -0.88 - p.y), abs(p.x) - shieldW(p.y));
}
// d < 0 — заливка; k — код иконки; фон-«дырки» возвращают > 0.
float iconSdf(vec2 p, float k) {
  if (k < 0.5) return min(abs(length(p) - 0.66) - 0.1, length(p) - 0.2);
  if (k < 1.5) return min(sdSeg(p, vec2(-0.55), vec2(0.55)), sdSeg(p, vec2(-0.55, 0.55), vec2(0.55, -0.55))) - 0.13;
  if (k < 2.5) return min(min(sdSeg(p, vec2(-0.5, -0.15), vec2(0.0, 0.4)), sdSeg(p, vec2(0.0, 0.4), vec2(0.5, -0.15))) - 0.12,
                          abs(length(p) - 0.82) - 0.05);
  if (k < 3.5) {
    float dia = (abs(p.x) + abs(p.y) - 0.8) * 0.7071;
    float mark = min(sdSeg(p, vec2(0.0, 0.38), vec2(0.0, -0.02)) - 0.08, length(p - vec2(0.0, -0.28)) - 0.09);
    return max(dia, -mark);
  }
  if (k < 4.5) return min(abs(length(p) - 0.34) - 0.08, length(p) - 0.12);
  if (k < 7.5) {
    float sh = sdShield(p);
    float outline = abs(sh) - 0.07;
    // Заливка: ½ — левая половина, ¾ — всё, кроме правого верхнего квадранта, полное — целиком.
    float fill = sh;
    if (k < 5.5) fill = max(sh, p.x);
    else if (k < 6.5) fill = max(sh, min(p.x, p.y));
    return min(outline, fill + 0.1);
  }
  float c1 = min(sdSeg(p, vec2(-0.5, -0.05), vec2(0.0, 0.42)), sdSeg(p, vec2(0.0, 0.42), vec2(0.5, -0.05)));
  float c2 = min(sdSeg(p, vec2(-0.5, -0.5), vec2(0.0, -0.03)), sdSeg(p, vec2(0.0, -0.03), vec2(0.5, -0.5)));
  return min(c1, c2) - 0.11;
}
`;

const FRAG = /* glsl */ `
${GLSL_COMMON}
${ICON_SDF}
varying vec2 vUv;
varying vec3 vColor;
varying float vKind;
void main() {
  vec2 p = vUv;
  if (uSnap > 0.0) p = (floor(p * 6.0) + 0.5) / 6.0;
  float d = iconSdf(p, vKind);
  float aa = uSnap > 0.0 ? 0.0 : max(fwidth(d), 1e-3);
  float fill = aa > 0.0 ? 1.0 - smoothstep(-aa, aa, d) : (d <= 0.0 ? 1.0 : 0.0);
  float rim = aa > 0.0 ? 1.0 - smoothstep(0.1 - aa, 0.1 + aa, d) : (d <= 0.1 ? 1.0 : 0.0);
  float alpha = max(fill, rim * 0.65) * uOpacity;
  if (alpha < 0.004) discard;
  vec3 col = mix(vec3(0.02), vColor, fill);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

const VERT_GROUND = /* glsl */ `
attribute vec3 aColor;
attribute float aKind;
uniform float uLift;
uniform float uYaw;
varying vec2 vUv;
varying vec3 vColor;
varying float vKind;
void main() {
  vUv = position.xy;
  vColor = aColor;
  vKind = aKind;
  // Квад в плоскости XZ, повёрнут по рысканию камеры: «верх» значка — вглубь экрана.
  float c = cos(uYaw), s = sin(uYaw);
  vec2 q = position.xy;
  vec3 local = vec3(-q.x * c + q.y * s, 0.0, q.x * s + q.y * c);
  vec4 wp = modelMatrix * instanceMatrix * vec4(local, 1.0);
  wp.y += uLift + 0.02;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const VERT_BILLBOARD = /* glsl */ `
attribute vec3 aColor;
attribute float aKind;
varying vec2 vUv;
varying vec3 vColor;
varying float vKind;
void main() {
  vUv = position.xy;
  vColor = aColor;
  vKind = aKind;
  mat4 m = modelMatrix * instanceMatrix;
  float size = length(m[0].xyz);
  vec4 mv = viewMatrix * vec4(m[3].xyz, 1.0);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
}
`;

export interface MarkerInput {
  at: Vec3;
  kind: AnyMarkerKind;
}

export interface MarkersOverlay {
  readonly ground: THREE.InstancedMesh;
  readonly icons: THREE.InstancedMesh;
  /** Значки на земле: маркеры оверлея и дополнительные (без аллокаций при повторном вызове с тем же числом). */
  set(markers: OverlayState['markers'], extra: readonly MarkerInput[]): void;
  /** Значки над целью (укрытие, высота). */
  setIcons(icons: readonly MarkerInput[]): void;
  setStyle(s: OverlayStyle): void;
  /** `yaw` — рыскание камеры (значки на земле поворачиваются к ней). */
  update(dt: number, yaw: number): void;
  dispose(): void;
}

function makeMesh(vert: string, cap: number, order: number, name: string): THREE.InstancedMesh {
  const geometry = new THREE.PlaneGeometry(2, 2);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const kind = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
  color.setUsage(THREE.DynamicDrawUsage);
  kind.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aColor', color);
  geometry.setAttribute('aKind', kind);
  const material = overlayMaterial(vert, FRAG, { uYaw: { value: 0 } });
  const mesh = new THREE.InstancedMesh(geometry, material, cap);
  mesh.name = name;
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  return mesh;
}

export function createMarkersOverlay(style: OverlayStyle): MarkersOverlay {
  const ground = makeMesh(VERT_GROUND, MAX_GROUND_MARKERS, RENDER_ORDER.markers, 'overlay.markers');
  const icons = makeMesh(VERT_BILLBOARD, MAX_ICONS, RENDER_ORDER.icons, 'overlay.icons');
  const gm = ground.material as THREE.ShaderMaterial;
  const im = icons.material as THREE.ShaderMaterial;
  let cur = style;
  const tmp = new THREE.Color();
  const m4 = new THREE.Matrix4();

  const write = (mesh: THREE.InstancedMesh, i: number, at: Vec3, kind: AnyMarkerKind, size: number, dy: number) => {
    tmp.set(cur.markers.colors[kind]);
    (mesh.geometry.getAttribute('aColor') as THREE.InstancedBufferAttribute).setXYZ(i, tmp.r, tmp.g, tmp.b);
    (mesh.geometry.getAttribute('aKind') as THREE.InstancedBufferAttribute).setX(i, MARKER_CODE[kind]);
    m4.makeScale(size, size, size).setPosition(at.x, at.y + dy, at.z);
    mesh.setMatrixAt(i, m4);
  };
  const flush = (mesh: THREE.InstancedMesh, n: number) => {
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.geometry.getAttribute('aColor').needsUpdate = true;
    mesh.geometry.getAttribute('aKind').needsUpdate = true;
  };

  let lastMarkers: OverlayState['markers'] = [];
  let lastExtra: readonly MarkerInput[] = [];
  let lastIcons: readonly MarkerInput[] = [];

  const api: MarkersOverlay = {
    ground,
    icons,
    set(markers, extra) {
      lastMarkers = markers;
      lastExtra = extra;
      const half = cur.markers.size / 2;
      let n = 0;
      for (const m of markers) {
        if (n >= MAX_GROUND_MARKERS) break;
        write(ground, n++, m.at, m.kind, half, 0);
      }
      for (const m of extra) {
        if (n >= MAX_GROUND_MARKERS) break;
        const s = m.kind === 'reachEnd' || m.kind === 'oaWarn' ? half * 0.75 : half;
        write(ground, n++, m.at, m.kind, s, 0);
      }
      flush(ground, n);
    },
    setIcons(list) {
      lastIcons = list;
      const half = cur.markers.iconSize / 2;
      let n = 0;
      for (const m of list) {
        if (n >= MAX_ICONS) break;
        // Несколько значков над одной точкой — столбиком.
        write(icons, n, m.at, m.kind, half, cur.markers.iconHeight + n * half * 2.3);
        n++;
      }
      flush(icons, n);
    },
    setStyle(s) {
      cur = s;
      applyCommonStyle(gm, s);
      applyCommonStyle(im, s);
      im.depthTest = false;
      api.set(lastMarkers, lastExtra);
      api.setIcons(lastIcons);
    },
    update(dt, yaw) {
      uniform<number>(gm, 'uTime').value += dt;
      uniform<number>(im, 'uTime').value += dt;
      uniform<number>(gm, 'uYaw').value = yaw;
    },
    dispose() {
      for (const m of [ground, icons]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        m.removeFromParent();
      }
    },
  };
  api.setStyle(style);
  return api;
}
