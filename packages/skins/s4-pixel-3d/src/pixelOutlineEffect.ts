/**
 * Пиксельно-точная 1px-обводка по глубине и восстановленным нормалям (стиль t3ssel8r / HD-2D) с анти-фликером.
 *
 * Работает в линейном HDR до тонмаппинга с буфером глубины основного `RenderPass` (`EffectAttribute.DEPTH`),
 * восстанавливая точные видовые координаты в метрах через `uProjInv` — корректно и для ортографической камеры
 * `isoFixed` (дистанция 120 м), и для перспективной камеры.
 *
 * - **Внешний силуэт (1 px)**: проверяем скачок глубины с компенсацией наклона плоскости только со стороны
 *   ближнего пикселя (`pC.z > neighbor.z`), чтобы контур всегда был ровно 1 пиксель и не «двоился».
 * - **Внутренние изломы и фаски**: 4 нормали квадрантов 2×2 из сетки 3×3. Вогнутые стыки (стена–пол) получают
 *   тёмную 1px-линию складки, а выпуклые грани (верх кладки, углы ящиков) — фирменный светлый 1px-блик.
 * - **Анти-фликер**: вместо бинарных `step(...)` — узкие `smoothstep(...)`-полосы вокруг порогов (`OUTLINE_SOFT_BAND`):
 *   пиксель у самого порога получает частичную линию и не переключается 0↔1 при субпиксельном сдвиге; внутренние
 *   линии ослаблены весом `normalWeight`, внешний силуэт остаётся графичным и чётким.
 */
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import * as THREE from 'three';
import { S4_OUTLINE_COLOR } from './palette';
import type { S4OutlineSettings } from './settings';

/**
 * Полосы плавных порогов обводки: множители к порогам глубины/нормалей и абсолютный диапазон кривизны (м).
 * Достаточно узкие, чтобы линии оставались графичными, но без жёсткого переключения на границе порога.
 */
export const OUTLINE_SOFT_BAND = {
  depth: [0.8, 1.25],
  normal: [0.8, 1.3],
  curvature: [0.002, 0.006],
} as const;

const f = (v: number): string => v.toFixed(4);

/** IEEE-754 GLSL-санитайзер HDR-цвета: заменяет NaN, Inf и отрицательные каналы на безопасный диапазон. */
export const S4_SANITIZE_COLOR_GLSL = /* glsl */ `
float s4SanitizeChannel( const in float x ) {
  if ( x >= 0.0 && x <= 64.0 ) return x;
  if ( x > 64.0 && x < 65504.0 ) return 64.0;
  return 0.0;
}

vec3 s4SanitizeColor( const in vec3 c ) {
  return vec3( s4SanitizeChannel( c.r ), s4SanitizeChannel( c.g ), s4SanitizeChannel( c.b ) );
}
`;

/** GLSL фрагмент эффекта (экспортируется для юнит-тестов анти-фликера). */
export const PIXEL_OUTLINE_FRAG = /* glsl */ `
uniform vec3 uOutlineColor;
uniform vec4 uOutlineParams; // x: depthThreshold (м), y: normalThreshold, z: silhouetteStrength, w: creaseStrength
uniform vec3 uOutlineStyle;  // x: highlightStrength (выпуклая фаска), y: enabled (0..1), z: normalWeight
uniform mat4 uProjInv;

${S4_SANITIZE_COLOR_GLSL}

vec3 s4ViewPos( const in vec2 uv ) {
  float d = readDepth( uv );
  vec4 p = uProjInv * vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
  return abs( p.w ) > 1e-6 ? p.xyz / p.w : vec3( 0.0 );
}

vec3 s4SafeNorm( const in vec3 v ) {
  float l = length( v );
  return l > 1e-6 ? v / l : vec3( 0.0, 0.0, 1.0 );
}

void mainImage( const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor ) {
  vec3 safeIn = s4SanitizeColor( inputColor.rgb );
  float safeA = ( inputColor.a >= 0.0 && inputColor.a <= 1.0 ) ? inputColor.a : 1.0;
  if ( uOutlineStyle.y < 0.5 || depth >= 0.9999 ) {
    outputColor = vec4( safeIn, safeA );
    return;
  }

  vec2 t = texelSize;
  vec3 p00 = s4ViewPos( uv + vec2( -t.x, -t.y ) );
  vec3 p10 = s4ViewPos( uv + vec2(  0.0, -t.y ) );
  vec3 p20 = s4ViewPos( uv + vec2(  t.x, -t.y ) );
  vec3 p01 = s4ViewPos( uv + vec2( -t.x,  0.0 ) );
  vec3 p11 = s4ViewPos( uv );
  vec3 p21 = s4ViewPos( uv + vec2(  t.x,  0.0 ) );
  vec3 p02 = s4ViewPos( uv + vec2( -t.x,  t.y ) );
  vec3 p12 = s4ViewPos( uv + vec2(  0.0,  t.y ) );
  vec3 p22 = s4ViewPos( uv + vec2(  t.x,  t.y ) );

  // Внешний силуэт (1 px со стороны ближнего объекта): убираем наклон плоскости по противоположному соседу.
  float dropL = ( p11.z - p01.z ) - max( 0.0, p21.z - p11.z );
  float dropR = ( p11.z - p21.z ) - max( 0.0, p01.z - p11.z );
  float dropD = ( p11.z - p10.z ) - max( 0.0, p12.z - p11.z );
  float dropU = ( p11.z - p12.z ) - max( 0.0, p10.z - p11.z );
  float maxDrop = max( max( dropL, dropR ), max( dropD, dropU ) );
  // Узкая плавная полоса вокруг порога вместо бинарного: без мигания 0↔1 на субпиксельном сдвиге.
  float sil = smoothstep( uOutlineParams.x * ${f(OUTLINE_SOFT_BAND.depth[0])}, uOutlineParams.x * ${f(OUTLINE_SOFT_BAND.depth[1])}, maxDrop );

  // Четыре нормали 2×2 вокруг центра (все направлены в +z к камере).
  vec3 nBL = s4SafeNorm( cross( p11 - p01, p11 - p10 ) );
  vec3 nBR = s4SafeNorm( cross( p21 - p11, p11 - p10 ) );
  vec3 nTL = s4SafeNorm( cross( p11 - p01, p12 - p11 ) );
  vec3 nTR = s4SafeNorm( cross( p21 - p11, p12 - p11 ) );

  float nd = max(
    max( 1.0 - dot( nBL, nTR ), 1.0 - dot( nBR, nTL ) ),
    max( 1.0 - dot( nBL, nBR ), 1.0 - dot( nBL, nTL ) )
  );
  float edge = smoothstep( uOutlineParams.y * ${f(OUTLINE_SOFT_BAND.normal[0])}, uOutlineParams.y * ${f(OUTLINE_SOFT_BAND.normal[1])}, nd )
    * ( 1.0 - sil ) * uOutlineStyle.z;

  // Знак кривизны в видовом Z: > 0 — выпуклая грань к камере (светлая фаска), < 0 — вогнутый стык (тёмная складка).
  float curvH = p11.z - 0.5 * ( p01.z + p21.z );
  float curvV = p11.z - 0.5 * ( p10.z + p12.z );
  float curv = abs( curvH ) > abs( curvV ) ? curvH : curvV;

  float convex = edge * smoothstep( ${f(OUTLINE_SOFT_BAND.curvature[0])}, ${f(OUTLINE_SOFT_BAND.curvature[1])}, curv );
  float concave = edge * smoothstep( ${f(OUTLINE_SOFT_BAND.curvature[0])}, ${f(OUTLINE_SOFT_BAND.curvature[1])}, -curv );

  vec3 col = safeIn;
  // Светлая фаска на выпуклых рёбрах (t3ssel8r highlight).
  vec3 bevel = col * 1.24 + vec3( 0.03 );
  col = mix( col, bevel, convex * uOutlineStyle.x );
  // Тёмная линия на вогнутых складках и внешнем 1px силуэте.
  float darkMix = max( sil * uOutlineParams.z, concave * uOutlineParams.w );
  col = mix( col, uOutlineColor, darkMix );

  outputColor = vec4( s4SanitizeColor( col ), safeA );
}
`;

export const DEFAULT_PIXEL_OUTLINE: S4OutlineSettings = {
  enabled: true,
  color: S4_OUTLINE_COLOR,
  depthThreshold: 0.42,
  normalThreshold: 0.38,
  silhouetteStrength: 0.9,
  creaseStrength: 0.46,
  highlightStrength: 0.22,
  normalWeight: 0.72,
};

export class PixelOutlineEffect extends Effect {
  private cam: THREE.Camera | null;
  readonly options: S4OutlineSettings;

  constructor(camera: THREE.Camera | null = null, options: Partial<S4OutlineSettings> = {}) {
    const o: S4OutlineSettings = { ...DEFAULT_PIXEL_OUTLINE, ...options };
    super('S4PixelOutlineEffect', PIXEL_OUTLINE_FRAG, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, THREE.Uniform>([
        ['uOutlineColor', new THREE.Uniform(new THREE.Color(o.color))],
        [
          'uOutlineParams',
          new THREE.Uniform(
            new THREE.Vector4(o.depthThreshold, o.normalThreshold, o.silhouetteStrength, o.creaseStrength),
          ),
        ],
        [
          'uOutlineStyle',
          new THREE.Uniform(
            new THREE.Vector3(o.highlightStrength, o.enabled ? 1 : 0, Math.min(1, Math.max(0, o.normalWeight))),
          ),
        ],
        ['uProjInv', new THREE.Uniform(new THREE.Matrix4())],
      ]),
    });
    this.cam = camera;
    this.options = o;
  }

  setOutlineColor(hex: string): void {
    (this.uniforms.get('uOutlineColor') as THREE.Uniform<THREE.Color>).value.set(hex);
    this.options.color = hex;
  }

  override set mainCamera(camera: THREE.Camera) {
    this.cam = camera;
  }

  override get mainCamera(): THREE.Camera {
    return this.cam as THREE.Camera;
  }

  override update(): void {
    const cam = this.cam as (THREE.Camera & { projectionMatrixInverse: THREE.Matrix4 }) | null;
    if (cam) {
      (this.uniforms.get('uProjInv') as THREE.Uniform<THREE.Matrix4>).value.copy(cam.projectionMatrixInverse);
    }
  }
}
