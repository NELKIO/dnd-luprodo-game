/**
 * Материалы S2 через `hooks.material` scene3d (общий код не трогаем):
 *
 * - **Палитра.** После `color_fragment` альбедо (текстура атласа × цвет × вершинные цвета) мягко проецируется на
 *   24 цвета `S2_PALETTE` в Oklab — та же формула, что `pullTowardPalette` в `palette.ts`. Сила — по виду
 *   поверхности (`KIND_GRADE`): камень и земля сводятся сильнее, персонажи — слабее.
 * - **Мягкие тени PCSS.** Рендер переключается на `BasicShadowMap` (сырая глубина), а функция тени в шейдере
 *   заменяется на PCSS: поиск блокеров → ширина полутени по расстоянию до блокера → билинейный PCF по диску Фогеля.
 *   Тень у ног резкая, тень стены вдали — мягкая. Полностью освещённые и полностью затенённые пиксели выходят после
 *   поиска блокеров (дорогой фильтр — только в полутени).
 *
 * Ключ программы дополняется `|s2`, прежние `onBeforeCompile` (детализация камня scene3d, ветер травы) сохраняются.
 */
import * as THREE from 'three';
import { KIND_GRADE, paletteOklab, type SurfaceKind } from './palette';

export interface PcssSettings {
  /** Сэмплов поиска блокеров и фильтра. */
  blockerSamples: number;
  filterSamples: number;
  /** Тангенс углового радиуса источника: ширина полутени (м) на метр между блокером и приёмником. */
  lightSize: number;
  /** Предел ширины полутени, м (он же радиус поиска блокеров). */
  maxPenumbra: number;
  /** Минимальная ширина полутени, м (сглаживание края у самого контакта). */
  minPenumbra: number;
}

/** Общие юниформы всех материалов скина (один объект на сцену — обновляются разом). */
export interface S2MaterialUniforms {
  /** x — ширина полутени в UV карты теней на единицу глубины, y — радиус поиска (UV), z — минимум (UV). */
  uS2Pcss: { value: THREE.Vector4 };
  /** Палитра в Oklab. */
  uS2Pal: { value: THREE.Vector3[] };
}

export const PAL_SIZE = 24;

export function createMaterialUniforms(): S2MaterialUniforms {
  const pal = paletteOklab().map(([l, a, b]) => new THREE.Vector3(l, a, b));
  if (pal.length !== PAL_SIZE) throw new Error(`S2 palette must have ${PAL_SIZE} colours, got ${pal.length}`);
  return {
    uS2Pcss: { value: new THREE.Vector4(0.002, 0.006, 0.0002, 0) },
    uS2Pal: { value: pal },
  };
}

/**
 * Параметры PCSS в UV карты теней для ортокамеры направленного света: ширина кадра карты `frustum` м,
 * глубина `depthRange` м.
 */
export function pcssUniform(s: PcssSettings, frustum: number, depthRange: number): THREE.Vector4 {
  return new THREE.Vector4((s.lightSize * depthRange) / frustum, s.maxPenumbra / frustum, s.minPenumbra / frustum, 0);
}

// ─── GLSL ────────────────────────────────────────────────────────────────────

const PAL_GLSL = /* glsl */ `
uniform vec3 uS2Pal[ ${PAL_SIZE} ];
uniform vec4 uS2Grade; // chroma, light, sat, value
float s2Cbrt( float x ) {
  return x > 1e-7 ? pow( x, 1.0 / 3.0 ) : 0.0;
}
vec3 s2ToOklab( vec3 c ) {
  vec3 p = max( c, vec3( 0.0 ) );
  float l = s2Cbrt( 0.4122214708 * p.r + 0.5363325363 * p.g + 0.0514459929 * p.b );
  float m = s2Cbrt( 0.2119034982 * p.r + 0.6806995451 * p.g + 0.1073969566 * p.b );
  float s = s2Cbrt( 0.0883024619 * p.r + 0.2817188376 * p.g + 0.6299787005 * p.b );
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s );
}
vec3 s2FromOklab( vec3 c ) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return max( vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s ), 0.0 );
}
vec3 s2Pull( vec3 rgb ) {
  vec3 lab = s2ToOklab( rgb );
  vec3 acc = vec3( 0.0 );
  float wsum = 0.0;
  for ( int i = 0; i < ${PAL_SIZE}; i ++ ) {
    vec3 d = lab - uS2Pal[ i ];
    float w = exp( - dot( d, d ) * S2_INV_SIGMA2 ) + 1e-6;
    acc += uS2Pal[ i ] * w;
    wsum += w;
  }
  vec3 t = acc / wsum;
  vec3 o = vec3( mix( lab.x, t.x, uS2Grade.y ), mix( lab.yz, t.yz, uS2Grade.x ) );
  o.x *= uS2Grade.w;
  o.yz *= uS2Grade.z;
  return s2FromOklab( o );
}
`;

const PCSS_GLSL = /* glsl */ `
uniform vec4 uS2Pcss;
float s2Ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
vec2 s2Vogel( int i, int n, float phi ) {
  float r = sqrt( ( float( i ) + 0.5 ) / float( n ) );
  float t = float( i ) * 2.399963229728653 + phi;
  return vec2( cos( t ), sin( t ) ) * r;
}
float s2Cmp( sampler2D m, vec2 uv, float z, vec2 size ) {
  vec2 tc = uv * size - 0.5;
  vec2 f = fract( tc );
  vec2 b = ( floor( tc ) + 0.5 ) / size;
  vec2 t = 1.0 / size;
  float a0 = step( z, texture2D( m, b ).r );
  float a1 = step( z, texture2D( m, b + vec2( t.x, 0.0 ) ).r );
  float a2 = step( z, texture2D( m, b + vec2( 0.0, t.y ) ).r );
  float a3 = step( z, texture2D( m, b + t ).r );
  return mix( mix( a0, a1, f.x ), mix( a2, a3, f.x ), f.y );
}
float s2Pcss( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, vec4 shadowCoord ) {
  shadowCoord.xyz /= shadowCoord.w;
  shadowCoord.z += shadowBias;
  // Наклон приёмника в карте теней (до ветвлений — производные): глубина «своей» плоскости в точке выборки.
  // Без этого пол под низким солнцем (24°) затеняет сам себя на радиусе поиска — полосы «акне».
  vec3 ddx = dFdx( shadowCoord.xyz );
  vec3 ddy = dFdy( shadowCoord.xyz );
  float det = ddx.x * ddy.y - ddx.y * ddy.x;
  vec2 dz = abs( det ) > 1e-14
    ? vec2( ddy.y * ddx.z - ddx.y * ddy.z, ddx.x * ddy.z - ddy.x * ddx.z ) / det
    : vec2( 0.0 );
  if ( shadowCoord.x < 0.0 || shadowCoord.x > 1.0 || shadowCoord.y < 0.0 || shadowCoord.y > 1.0 || shadowCoord.z > 1.0 ) return 1.0;
  float z = shadowCoord.z;
  float phi = s2Ign( gl_FragCoord.xy ) * PI2;
  float sum = 0.0;
  float n = 0.0;
  for ( int i = 0; i < S2_BLOCKERS; i ++ ) {
    vec2 o = s2Vogel( i, S2_BLOCKERS, phi ) * uS2Pcss.y;
    float zr = z + clamp( dot( dz, o ), -0.02, 0.02 ) - 0.0003;
    float d = texture2D( shadowMap, shadowCoord.xy + o ).r;
    if ( d < zr ) { sum += d; n += 1.0; }
  }
  if ( n < 0.5 ) return 1.0;
  // Все сэмплы круга поиска (он шире полутени) — блокеры: пиксель в полной тени.
  if ( n > float( S2_BLOCKERS ) - 0.5 ) return 1.0 - shadowIntensity;
  float r = clamp( ( z - sum / n ) * uS2Pcss.x, uS2Pcss.z, uS2Pcss.y );
  float lit = 0.0;
  for ( int i = 0; i < S2_FILTER; i ++ ) {
    vec2 o = s2Vogel( i, S2_FILTER, phi * 1.618 + 0.7 ) * r;
    lit += s2Cmp( shadowMap, shadowCoord.xy + o, z + clamp( dot( dz, o ), -0.02, 0.02 ), shadowMapSize );
  }
  return mix( 1.0, lit / float( S2_FILTER ), shadowIntensity );
}
`;

const GET_SHADOW = /float getShadow\(\s*sampler2D shadowMap,[^)]*\)\s*\{/g;

/**
 * Чанк `shadowmap_pars_fragment` с PCSS в ветке `BasicShadowMap` (в three.js r187+ это ветка `#else` после
 * `SHADOWMAP_TYPE_VSM`; если в чанке есть явный блок `SHADOWMAP_TYPE_BASIC` без VSM — ищем после него).
 * `null` — разметка чанка three.js не узнана (тогда остаются стандартные тени).
 */
export function pcssShadowChunk(chunk: string, settings: Pick<PcssSettings, 'blockerSamples' | 'filterSamples'>) {
  const vsm = chunk.indexOf('SHADOWMAP_TYPE_VSM');
  let marker = vsm >= 0 ? chunk.indexOf('#else', vsm) : -1;
  if (marker < 0) marker = chunk.indexOf('SHADOWMAP_TYPE_BASIC');
  if (marker < 0) return null;
  GET_SHADOW.lastIndex = 0;
  let m: RegExpExecArray | null = GET_SHADOW.exec(chunk);
  while (m && m.index < marker) m = GET_SHADOW.exec(chunk);
  if (!m) return null;
  const at = m.index + m[0].length;
  const defs = `#define S2_BLOCKERS ${settings.blockerSamples}\n#define S2_FILTER ${settings.filterSamples}\n`;
  return `${chunk.slice(0, m.index)}${defs}${PCSS_GLSL}${chunk.slice(m.index, at)}
    return s2Pcss( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowCoord );
  ${chunk.slice(at)}`;
}

type Patched = THREE.Material & { userData: { s2?: true } };

const LIT = (m: THREE.Material) =>
  (m as THREE.MeshStandardMaterial).isMeshStandardMaterial ||
  (m as THREE.MeshLambertMaterial).isMeshLambertMaterial ||
  (m as THREE.MeshToonMaterial).isMeshToonMaterial;

export interface MaterialPatcher {
  readonly uniforms: S2MaterialUniforms;
  /** Хук scene3d: правка на месте. */
  hook(kind: SurfaceKind, mat: THREE.Material): void;
  /** Догнать материалы, созданные мимо фабрики (снаряды, снаряжение, лужи): по обходу сцены. */
  sweep(root: THREE.Object3D): number;
}

export function createMaterialPatcher(opts: { pcss: PcssSettings | null; palette: boolean }): MaterialPatcher {
  const uniforms = createMaterialUniforms();
  const shadowChunk = opts.pcss ? pcssShadowChunk(THREE.ShaderChunk.shadowmap_pars_fragment, opts.pcss) : null;
  if (opts.pcss && !shadowChunk) console.warn('s2.pcss: shadow chunk layout not recognised, using stock shadows');
  const invSigma2 = (1 / 0.075 ** 2).toFixed(4);

  const patch = (kind: SurfaceKind, mat: THREE.Material) => {
    const p = mat as Patched;
    if (p.userData.s2 || !LIT(mat) || kind === 'vfx') return;
    p.userData.s2 = true;
    const g = KIND_GRADE[kind] ?? KIND_GRADE.prop;
    const std = mat as THREE.MeshStandardMaterial;
    if (std.isMeshStandardMaterial) std.roughness = Math.min(1, Math.max(0.05, std.roughness + g.rough));
    const grade = { value: new THREE.Vector4(g.chroma, g.light, g.sat, g.value) };
    const prev = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (shader, renderer) => {
      prev.call(mat, shader, renderer);
      if (opts.palette) {
        shader.uniforms.uS2Pal = uniforms.uS2Pal;
        shader.uniforms.uS2Grade = grade;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n#define S2_INV_SIGMA2 ${invSigma2}\n${PAL_GLSL}`)
          .replace(
            '#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb = s2Pull( diffuseColor.rgb );',
          );
      }
      if (shadowChunk) {
        shader.uniforms.uS2Pcss = uniforms.uS2Pcss;
        shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', shadowChunk);
      }
    };
    mat.customProgramCacheKey = () => `${prevKey.call(mat)}|s2${opts.palette ? 'p' : ''}${shadowChunk ? 's' : ''}`;
    mat.needsUpdate = true;
  };

  return {
    uniforms,
    hook: patch,
    sweep(root) {
      let n = 0;
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of list) {
          if (!m || (m as Patched).userData.s2 || !LIT(m)) continue;
          patch(((m.userData.kind as SurfaceKind | undefined) ?? 'prop') as SurfaceKind, m);
          n++;
        }
      });
      return n;
    },
  };
}
