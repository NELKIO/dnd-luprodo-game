/**
 * Cel-шейдинг S3 поверх `MeshToonMaterial` scene3d (`hooks.material`): свой расчёт освещения вместо градиентной
 * карты three.js.
 *
 * - Прямой свет копится отдельно (`N·L · цвет · тень`) и нормируется на яркость солнца → доля света 0..1.
 * - Рамп на 3 тона: свет / полутон / тень. «Свет ↔ полутон» — жёсткая граница (сглаженная по `fwidth`),
 *   «полутон ↔ тень» — полоса растровых точек в экранных координатах (мягкая халфтон-тень, как скринтон).
 * - Тени цветные: тон тени — насыщенный холодный лиловый, полутон — розово-лиловый; хрома источника (тёплое солнце,
 *   оранжевые факелы) подкрашивает освещённую часть.
 * - Контровой свет: жёсткая кромка по `1 − N·V` со стороны солнца, сила — по виду материала.
 * - Цвет поверхности: подъём насыщенности и яркости по виду (`KIND_LOOK`) — яркая палитра вебтуна.
 *
 * Программа одна на все материалы (`customProgramCacheKey`), параметры вида — юниформы материала.
 */
import type { MaterialKind } from '@luprodo/scene3d';
import * as THREE from 'three';
import { HALFTONE, kindLook, LIGHTS, linear, luminance, RAMP, RIM, TONES } from './palette';

/** Общие юниформы cel-шейдинга (одни на все материалы). */
export interface ToonUniforms {
  uS3SunView: THREE.IUniform<THREE.Vector3>;
  uS3SunLum: THREE.IUniform<number>;
  uS3AmbLum: THREE.IUniform<number>;
  uS3Lit: THREE.IUniform<THREE.Vector3>;
  uS3Mid: THREE.IUniform<THREE.Vector3>;
  uS3Shadow: THREE.IUniform<THREE.Vector3>;
  /** x: t1, y: t2, z: —, w: полуширина растровой полосы. */
  uS3Bands: THREE.IUniform<THREE.Vector4>;
  /** x: шаг растра в пикселях буфера, y: cos угла, z: sin угла. */
  uS3Dot: THREE.IUniform<THREE.Vector3>;
  /** rgb: цвет кромки, w: порог. */
  uS3Rim: THREE.IUniform<THREE.Vector4>;
}

export function createToonUniforms(): ToonUniforms {
  const a = (HALFTONE.angleDeg * Math.PI) / 180;
  const rim = linear(RIM.color).multiplyScalar(RIM.strength);
  const sun = linear(LIGHTS.sun).multiplyScalar(LIGHTS.sunIntensity);
  const sky = linear(LIGHTS.hemiSky).multiplyScalar(LIGHTS.hemiIntensity);
  return {
    uS3SunView: { value: new THREE.Vector3(0, 1, 0) },
    uS3SunLum: { value: luminance(sun.x, sun.y, sun.z) },
    uS3AmbLum: { value: luminance(sky.x, sky.y, sky.z) },
    uS3Lit: { value: linear(TONES.lit) },
    uS3Mid: { value: linear(TONES.mid) },
    uS3Shadow: { value: linear(TONES.shadow) },
    uS3Bands: { value: new THREE.Vector4(RAMP.t1, RAMP.t2, 0, RAMP.halftone) },
    uS3Dot: { value: new THREE.Vector3(HALFTONE.cellCss, Math.cos(a), Math.sin(a)) },
    uS3Rim: { value: new THREE.Vector4(rim.x, rim.y, rim.z, RIM.threshold) },
  };
}

const PARS = /* glsl */ `
varying vec3 vViewPosition;
struct ToonMaterial { vec3 diffuseColor; };
uniform vec3 uS3SunView;
uniform float uS3SunLum;
uniform float uS3AmbLum;
uniform vec3 uS3Lit;
uniform vec3 uS3Mid;
uniform vec3 uS3Shadow;
uniform vec4 uS3Bands;
uniform vec3 uS3Dot;
uniform vec4 uS3Rim;
uniform vec4 uS3Kind;
vec3 s3Direct = vec3( 0.0 );
vec3 s3Indirect = vec3( 0.0 );
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal,
    const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material,
    inout ReflectedLight reflectedLight ) {
  s3Direct += max( dot( geometryNormal, directLight.direction ), 0.0 ) * directLight.color;
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal,
    const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material,
    inout ReflectedLight reflectedLight ) {
  s3Indirect += irradiance;
}
#define RE_Direct RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon
`;

const COMPOSE = /* glsl */ `
  const vec3 S3_LUM = vec3( 0.2126, 0.7152, 0.0722 );
  vec3 s3Albedo = diffuseColor.rgb;
  {
    float l = dot( s3Albedo, S3_LUM );
    s3Albedo = max( mix( vec3( l ), s3Albedo, uS3Kind.y ), 0.0 ) * uS3Kind.z;
  }
  float s3DirLum = dot( s3Direct, S3_LUM );
  float s3Amt = s3DirLum / uS3SunLum;
  vec3 s3Hue = s3DirLum > 1e-4 ? s3Direct / s3DirLum : vec3( 1.0 );
  // Свет ↔ полутон: жёсткая граница.
  float s3Aa = clamp( fwidth( s3Amt ), 1e-3, 0.08 );
  float s3LitM = smoothstep( uS3Bands.y - s3Aa, uS3Bands.y + s3Aa, s3Amt );
  // Полутон ↔ тень: растровые точки в экранных координатах.
  float s3Cov = smoothstep( uS3Bands.x - uS3Bands.w, uS3Bands.x + uS3Bands.w, s3Amt );
  vec2 s3P = gl_FragCoord.xy / uS3Dot.x;
  s3P = vec2( s3P.x * uS3Dot.y - s3P.y * uS3Dot.z, s3P.x * uS3Dot.z + s3P.y * uS3Dot.y );
  float s3D = length( fract( s3P ) - 0.5 );
  float s3R = sqrt( 1.0 - s3Cov ) * 0.74;
  float s3Px = 0.75 / uS3Dot.x;
  float s3Dots = 1.0 - smoothstep( s3R - s3Px, s3R + s3Px, s3D );
  float s3Sh = mix( 1.0 - s3Cov, s3Dots, uS3Kind.w );
  vec3 s3Tone = mix( uS3Mid, uS3Lit, s3LitM );
  s3Tone = mix( s3Tone, uS3Shadow, s3Sh );
  // Хрома источников (тёплое солнце, факелы) — на освещённой части.
  s3Tone *= mix( vec3( 1.0 ), s3Hue, 0.4 * ( 1.0 - s3Sh ) );
  // Небо сверху светлее земли снизу: лёгкая модуляция от полусферы.
  float s3Amb = clamp( dot( s3Indirect, S3_LUM ) / uS3AmbLum, 0.0, 1.2 );
  s3Tone *= mix( 0.86, 1.04, s3Amb );
  vec3 outgoingLight = s3Albedo * s3Tone;
  // Контровой свет со стороны солнца.
  vec3 s3V = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition );
  float s3Rim = 1.0 - clamp( dot( normal, s3V ), 0.0, 1.0 );
  float s3RimM = smoothstep( uS3Rim.w, uS3Rim.w + 0.05, s3Rim )
    * clamp( dot( normal, uS3SunView ) * 0.6 + 0.55, 0.0, 1.0 ) * ( 1.0 - 0.7 * s3Sh );
  outgoingLight += uS3Rim.rgb * s3RimM * uS3Kind.x;
  outgoingLight += totalEmissiveRadiance;
`;

const OUTGOING =
  'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;';

/** Код шейдера после правки (для тестов: все замены нашли свои места). */
export function patchToonShader(fragment: string): string {
  if (!fragment.includes('#include <lights_toon_pars_fragment>') || !fragment.includes(OUTGOING))
    throw new Error('s3.toon: unexpected MeshToonMaterial shader');
  return fragment.replace('#include <lights_toon_pars_fragment>', PARS).replace(OUTGOING, COMPOSE);
}

export interface ToonPatcher {
  readonly uniforms: ToonUniforms;
  /** `hooks.material`: тун-материалы получают cel-шейдинг S3. */
  hook(kind: MaterialKind | string, mat: THREE.Material): void;
  /** Догнать материалы мимо фабрики (снаряжение, снаряды): обход дерева, только непропатченные. */
  sweep(root: THREE.Object3D): number;
  /** Сколько материалов пропатчено (отчёт, тесты). */
  readonly count: number;
}

const PATCHED = Symbol('s3.toon');

export function createToonPatcher(uniforms: ToonUniforms = createToonUniforms()): ToonPatcher {
  let count = 0;
  const patch = (kind: string, mat: THREE.Material) => {
    const m = mat as THREE.MeshToonMaterial & { [PATCHED]?: boolean };
    if (!m.isMeshToonMaterial || m[PATCHED]) return;
    m[PATCHED] = true;
    count++;
    const look = kindLook(kind);
    const kindU = { value: new THREE.Vector4(look.rim, look.saturation, look.brightness, look.halftone) };
    m.userData.s3Kind = kindU;
    m.gradientMap = null;
    m.customProgramCacheKey = () => 's3-toon';
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, { uS3Kind: kindU });
      shader.fragmentShader = patchToonShader(shader.fragmentShader);
    };
    m.needsUpdate = true;
  };
  return {
    uniforms,
    get count() {
      return count;
    },
    hook(kind, mat) {
      patch(kind, mat);
    },
    sweep(root) {
      const before = count;
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of list) {
          if (!mat) continue;
          patch((mat.userData.kind as string | undefined) ?? 'prop', mat);
        }
      });
      return count - before;
    },
  };
}
