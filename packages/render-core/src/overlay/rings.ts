/**
 * Кольца дальности (`OverlayState.rangeRings`): до 4 колец в одном проходе по поверхности карты.
 * `move` — горизонтальная дистанция (индикатор бюджета движения, с лёгкой заливкой), `action` — 3D-дистанция
 * (как дальность в правилах: на галерее круг уже). Пунктир — по длине дуги.
 */
import type { OverlayState } from '@luprodo/game';
import * as THREE from 'three';
import type { OverlayStyle } from '../types';
import {
  applyCommonStyle,
  GLSL_COMMON,
  overlayMaterial,
  RENDER_ORDER,
  SURFACE_VERT,
  setColor,
  uniform,
} from './common';

export const MAX_RINGS = 4;

const FRAG = /* glsl */ `
${GLSL_COMMON}
#define MAX_RINGS ${MAX_RINGS}
uniform vec4 uRings[MAX_RINGS];
uniform float uRingKind[MAX_RINGS];
uniform int uRingCount;
uniform vec3 uMoveColor;
uniform vec3 uActionColor;
uniform float uWidth;
uniform vec2 uDash;
uniform float uMoveFill;
varying vec3 vWorld;
varying float vFloor;
void main() {
  vec3 p = snapXZ(vWorld);
  float best = 0.0;
  vec3 col = vec3(0.0);
  for (int i = 0; i < MAX_RINGS; i++) {
    if (i >= uRingCount) break;
    vec4 r = uRings[i];
    vec3 d = p - r.xyz;
    bool isMove = uRingKind[i] < 0.5;
    float dist = isMove ? length(d.xz) : length(d);
    float band = abs(dist - r.w);
    float a = lineA(band, 0.5 * uWidth);
    if (uDash.y > 0.0) {
      float s = (atan(d.z, d.x) + 3.14159265) * r.w;
      a *= mod(s, uDash.x + uDash.y) < uDash.x ? 1.0 : 0.0;
    }
    float g = glowA(band - 0.5 * uWidth) * 0.6;
    float fill = (isMove && dist < r.w) ? uMoveFill : 0.0;
    float t = max(max(a, g), fill);
    if (t > best) {
      best = t;
      col = isMove ? uMoveColor : uActionColor;
    }
  }
  float alpha = best * uOpacity * vFloor;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

export interface RingsOverlay {
  readonly mesh: THREE.Mesh;
  set(rings: OverlayState['rangeRings']): void;
  setStyle(s: OverlayStyle): void;
  update(dt: number): void;
  dispose(): void;
}

export function createRingsOverlay(surface: THREE.BufferGeometry, style: OverlayStyle): RingsOverlay {
  const rings = Array.from({ length: MAX_RINGS }, () => new THREE.Vector4());
  const material = overlayMaterial(SURFACE_VERT, FRAG, {
    uRings: { value: rings },
    uRingKind: { value: new Array<number>(MAX_RINGS).fill(0) },
    uRingCount: { value: 0 },
    uMoveColor: { value: new THREE.Color() },
    uActionColor: { value: new THREE.Color() },
    uWidth: { value: 0.07 },
    uDash: { value: new THREE.Vector2() },
    uMoveFill: { value: 0 },
  });
  const mesh = new THREE.Mesh(surface, material);
  mesh.name = 'overlay.rings';
  mesh.renderOrder = RENDER_ORDER.rings;
  mesh.frustumCulled = false;
  mesh.visible = false;

  const api: RingsOverlay = {
    mesh,
    set(list) {
      const kinds = uniform<number[]>(material, 'uRingKind').value;
      const n = Math.min(list.length, MAX_RINGS);
      for (let i = 0; i < n; i++) {
        const r = list[i] as OverlayState['rangeRings'][number];
        (rings[i] as THREE.Vector4).set(r.center.x, r.center.y, r.center.z, r.radius);
        kinds[i] = r.kind === 'move' ? 0 : 1;
      }
      uniform<number>(material, 'uRingCount').value = n;
      mesh.visible = n > 0;
    },
    setStyle(s) {
      applyCommonStyle(material, s);
      setColor(material, 'uMoveColor', s.rings.move);
      setColor(material, 'uActionColor', s.rings.action);
      uniform<number>(material, 'uWidth').value = s.rings.width;
      uniform<THREE.Vector2>(material, 'uDash').value.set(s.rings.dash?.[0] ?? 0, s.rings.dash?.[1] ?? 0);
      uniform<number>(material, 'uMoveFill').value = s.rings.moveFillOpacity;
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
