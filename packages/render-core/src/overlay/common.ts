/**
 * Общее для оверлеев: GLSL-фрагменты (снап к пиксельной сетке, сглаженные края), материал-заготовка и
 * перенос общих параметров `OverlayStyle` в uniforms.
 */
import * as THREE from 'three';
import type { OverlayBlending, OverlayColor, OverlayStyle } from '../types';

/** Порядок отрисовки прозрачных слоёв оверлея (после сцены). */
export const RENDER_ORDER = {
  visionCones: 898,
  visionConesEdge: 899,
  rings: 900,
  aoe: 901,
  path: 902,
  highlights: 903,
  markers: 904,
  icons: 920,
} as const;

/** Общие uniforms: снап, мягкость, свечение, прозрачность, подъём, время, режим смешивания. */
export const GLSL_COMMON = /* glsl */ `
uniform int uBlendMode;
uniform float uSnap;
uniform float uSoft;
uniform float uGlow;
uniform float uGlowWidth;
uniform float uOpacity;
uniform float uTime;

vec3 snapXZ(vec3 p) {
  if (uSnap > 0.0) p.xz = (floor(p.xz / uSnap) + 0.5) * uSnap;
  return p;
}
// 1 внутри (m > 0), 0 снаружи; сглаживание шириной uSoft (0 — жёсткий край).
float fillA(float m) {
  if (uSoft <= 0.0) return m >= 0.0 ? 1.0 : 0.0;
  return smoothstep(-0.5 * uSoft, 0.5 * uSoft, m);
}
// Линия полушириной w на расстоянии dist от осевой.
float lineA(float dist, float w) { return fillA(w - dist); }
// Ореол снаружи края (m < 0 — расстояние наружу).
float glowA(float outside) {
  if (uGlow <= 0.0 || outside < 0.0) return 0.0;
  return uGlow * exp(-outside / max(uGlowWidth, 1e-3) * 2.5);
}
`;

/**
 * Хвост каждого фрагментного шейдера оверлея: перевод в выходное цветовое пространство и, для умножения,
 * премультипликация (`MultiplyBlending` three.js: `dst · (rgb·a + 1 − a)` = `dst · mix(1, rgb, a)`).
 */
export const FRAG_TAIL = /* glsl */ `
  #include <colorspace_fragment>
  if (uBlendMode == 2) gl_FragColor.rgb *= gl_FragColor.a;
`;

const BLENDING: Record<OverlayBlending, { mode: number; blending: THREE.Blending }> = {
  normal: { mode: 0, blending: THREE.NormalBlending },
  additive: { mode: 1, blending: THREE.AdditiveBlending },
  multiply: { mode: 2, blending: THREE.MultiplyBlending },
};

/** Вершинный шейдер поверхности: мировая позиция без подъёма в `vWorld`, подъём над рельефом при выводе. */
export const SURFACE_VERT = /* glsl */ `
attribute float aFloor;
uniform float uLift;
varying vec3 vWorld;
varying float vFloor;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vFloor = aFloor;
  wp.y += uLift;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export function commonUniforms(): Record<string, THREE.IUniform> {
  return {
    uSnap: { value: 0 },
    uSoft: { value: 0.04 },
    uGlow: { value: 0 },
    uGlowWidth: { value: 0.2 },
    uOpacity: { value: 1 },
    uTime: { value: 0 },
    uLift: { value: 0.03 },
    uBlendMode: { value: 0 },
  };
}

export function applyCommonStyle(m: THREE.ShaderMaterial, s: OverlayStyle): void {
  const u = m.uniforms;
  (u.uSnap as THREE.IUniform).value = s.pixelSnap;
  (u.uSoft as THREE.IUniform).value = s.softness;
  (u.uGlow as THREE.IUniform).value = s.glow.strength;
  (u.uGlowWidth as THREE.IUniform).value = s.glow.width;
  (u.uOpacity as THREE.IUniform).value = s.opacity;
  (u.uLift as THREE.IUniform).value = s.lift;
  m.depthTest = s.depthTest;
  applyBlending(m, s.blending);
}

/** Режим смешивания материала оверлея (`normal` / `additive` / `multiply`). */
export function applyBlending(m: THREE.ShaderMaterial, b: OverlayBlending): void {
  const e = BLENDING[b] ?? BLENDING.normal;
  (m.uniforms.uBlendMode as THREE.IUniform).value = e.mode;
  m.blending = e.blending;
  const pma = e.mode === 2;
  if (m.premultipliedAlpha !== pma) {
    m.premultipliedAlpha = pma;
    m.needsUpdate = true;
  }
}

export function overlayMaterial(
  vertexShader: string,
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { ...commonUniforms(), ...uniforms },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** Записать цвет sRGB в uniform (`THREE.Color` переводит в линейное рабочее пространство). */
export function setColor(m: THREE.ShaderMaterial, name: string, c: OverlayColor): void {
  ((m.uniforms[name] as THREE.IUniform).value as THREE.Color).set(c);
}

export function uniform<T>(m: THREE.ShaderMaterial, name: string): THREE.IUniform<T> {
  return m.uniforms[name] as THREE.IUniform<T>;
}
