/**
 * Палитра сеттинга (`docs/design/stage0_characters.md`): предзакатный вечер, охристый известняк, тёмный плющ,
 * ржавчина и латунь, тёплые факелы против сине-лилового неба. И фабрика материалов трёх режимов:
 *
 * - `pbr`  — `MeshStandardMaterial`; камень получает мировую трипланарную детализацию (нормали и вариация альбедо
 *   из текстур Poly Haven) — так плоские атласы KayKit и процедурные куски выглядят одним материалом;
 * - `toon` — `MeshToonMaterial` с трёхступенчатым градиентом (база S3);
 * - `flat` — `MeshLambertMaterial` с плоским затенением (база S4).
 *
 * Каждый итоговый материал проходит через `hooks.material(kind, mat)` — скин может поправить его или вернуть свой.
 */
import * as THREE from 'three';

export type MaterialMode = 'pbr' | 'toon' | 'flat';

/**
 * Вид поверхности — по нему скин решает, что делать с материалом (`hooks.material`).
 * `stone` — кладка и колонны, `ground` — плиты и земля, `wood`, `metal`, `foliage` (плющ, трава), `cloth` (знамёна),
 * `character`, `prop` (прочие пропы, лужи поверхностей, птицы), `backdrop` (дальний план за стенами),
 * `vfx` (снаряды: стрелы, болты, ядра заклинаний).
 */
export type MaterialKind =
  'stone' | 'ground' | 'meadow' | 'wood' | 'metal' | 'foliage' | 'cloth' | 'character' | 'prop' | 'backdrop' | 'vfx';

export const PALETTE = {
  limestone: '#e3c48e',
  limestoneDark: '#b8955f',
  limestoneWarm: '#d9ae74',
  flagstone: '#d7bf95',
  cryptSlab: '#9d927f',
  dirt: '#8a6a48',
  ivy: '#3f5a2c',
  ivyLight: '#6d8a3c',
  moss: '#5d6b34',
  rust: '#8e4a2a',
  brass: '#c99a3e',
  wood: '#7a5234',
  woodDark: '#4a3122',
  iron: '#3d3a39',
  uniformGrey: '#45474d',
  uniformGreen: '#2c4a36',
  torch: '#ffb35c',
  torchCore: '#fff1c4',
  skyTop: '#2c2f5e',
  skyMid: '#6c5a8e',
  skyHorizon: '#e7a77a',
  fog: '#8f7f97',
  sun: '#ffc68a',
  hemiSky: '#9aa6d6',
  hemiGround: '#6b5139',
  shadow: '#2d2440',
} as const;

/** Что скин может сделать с материалом: изменить на месте (ничего не вернуть) или вернуть замену. */
// biome-ignore lint/suspicious/noConfusingVoidType: хук может ничего не возвращать (правка на месте).
export type MaterialHook = (kind: MaterialKind, mat: THREE.Material) => THREE.Material | undefined | void;

export interface DetailMaps {
  /** Альбедо-детализация (берётся яркость), повтор — `scale` м. */
  albedo: THREE.Texture;
  /** Нормали детализации; `null` — только альбедо (`quality: 'low'`: на 3 выборки меньше на пиксель). */
  normal: THREE.Texture | null;
  arm?: THREE.Texture;
  scale: number;
  /** Сила вариации альбедо 0..1. */
  strength: number;
  normalStrength: number;
}

export interface MaterialRequest {
  kind: MaterialKind;
  /** Исходный материал (glTF): из него берутся карта и цвет. */
  source?: THREE.Material;
  color?: THREE.ColorRepresentation;
  /** Множитель цвета (перекраска кита в палитру). */
  tint?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  roughness?: number;
  metalness?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  vertexColors?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  alphaTest?: number;
  /** Мировая детализация (только `pbr`, только камень/земля). */
  detail?: DetailMaps | null;
  /** Ключ кэша; по умолчанию собирается из полей. */
  key?: string;
}

export interface MaterialFactory {
  readonly mode: MaterialMode;
  setTerrainDetail?(maps: DetailMaps): void;
  get(req: MaterialRequest): THREE.Material;
  /** Градиент тонов для `toon`. */
  readonly toonRamp: THREE.DataTexture;
  dispose(seen?: Set<object>): void;
}

/** Градиент для `MeshToonMaterial`: `steps` тонов (тени не чёрные — нижняя ступень 0,35). */
export function createToonRamp(steps = 3): THREE.DataTexture {
  const data = new Uint8Array(steps * 4);
  for (let i = 0; i < steps; i++) {
    const v = Math.round((0.35 + (0.65 * i) / Math.max(1, steps - 1)) * 255);
    data.set([v, v, v, 255], i * 4);
  }
  const t = new THREE.DataTexture(data, steps, 1, THREE.RGBAFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Трипланарная детализация в `MeshStandardMaterial` (мировые координаты, без UV). */
function applyDetail(mat: THREE.MeshStandardMaterial, d: DetailMaps): void {
  const uniforms = {
    uDetailAlbedo: { value: d.albedo },
    uDetailNormal: { value: d.normal },
    uDetailArm: { value: d.arm ?? null },
    uDetailScale: { value: 1 / d.scale },
    uDetailStrength: { value: d.strength },
    uDetailNormalStrength: { value: d.normalStrength },
  };
  // Keep textures out of userData: Three serializes it on every fade/stealth clone.
  const withNormal = !!d.normal;
  mat.customProgramCacheKey = () => `scene3d-detail:${withNormal}:${!!d.arm}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNormal;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          vec4 dp = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            dp = instanceMatrix * dp;
          #endif
          dp = modelMatrix * dp;
          vDetailPos = dp.xyz;
          vDetailNormal = inverseTransformDirection( transformedNormal, viewMatrix );
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vDetailPos;
        varying vec3 vDetailNormal;
        uniform sampler2D uDetailAlbedo;
        uniform sampler2D uDetailNormal;
        uniform sampler2D uDetailArm;
        uniform float uDetailScale;
        uniform float uDetailStrength;
        uniform float uDetailNormalStrength;
        vec3 detailWeights( vec3 n ) {
          vec3 w = pow( abs( n ), vec3( 4.0 ) );
          return w / ( w.x + w.y + w.z + 1e-5 );
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 w = detailWeights( vDetailNormal );
          vec3 p = vDetailPos * uDetailScale;
          float lx = dot( texture2D( uDetailAlbedo, p.zy ).rgb, vec3( 0.299, 0.587, 0.114 ) );
          float ly = dot( texture2D( uDetailAlbedo, p.xz ).rgb, vec3( 0.299, 0.587, 0.114 ) );
          float lz = dot( texture2D( uDetailAlbedo, p.xy ).rgb, vec3( 0.299, 0.587, 0.114 ) );
          float l = lx * w.x + ly * w.y + lz * w.z;
          diffuseColor.rgb *= mix( 1.0, clamp(l * 6.0, 0.3, 1.8), uDetailStrength );
        }`,
      );
    if (d.arm)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      {
        vec3 w = detailWeights(vDetailNormal);
        vec3 p = vDetailPos * uDetailScale;
        vec2 ar = texture2D(uDetailArm, p.zy).rg*w.x + texture2D(uDetailArm, p.xz).rg*w.y + texture2D(uDetailArm, p.xy).rg*w.z;
        diffuseColor.rgb *= mix(0.55, 1.0, ar.r);
        roughnessFactor = mix(roughnessFactor, ar.g, 0.34);
      }`,
      );
    if (!withNormal) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
        {
          vec3 wn = normalize( vDetailNormal );
          vec3 w = detailWeights( wn );
          vec3 p = vDetailPos * uDetailScale;
          vec3 tx = texture2D( uDetailNormal, p.zy ).xyz * 2.0 - 1.0;
          vec3 ty = texture2D( uDetailNormal, p.xz ).xyz * 2.0 - 1.0;
          vec3 tz = texture2D( uDetailNormal, p.xy ).xyz * 2.0 - 1.0;
          // Whiteout-смешивание: возмущение нормали в мировых осях, затем в видовые.
          vec3 nx = vec3( 0.0, tx.y, tx.x );
          vec3 ny = vec3( ty.x, 0.0, ty.y );
          vec3 nz = vec3( tz.x, tz.y, 0.0 );
          vec3 dW = ( nx * w.x + ny * w.y + nz * w.z ) * uDetailNormalStrength;
          vec3 dV = ( viewMatrix * vec4( dW, 0.0 ) ).xyz;
          normal = normalize( normal + dV );
        }`,
    );
  };
}

/** Ключ цвета без обрезки до 0..1 (множители перекраски бывают больше единицы). */
const colorKey = (c: THREE.ColorRepresentation) =>
  new THREE.Color(c)
    .toArray()
    .map((v) => v.toFixed(3))
    .join(',');

export function createMaterialFactory(mode: MaterialMode, hook?: () => MaterialHook | undefined): MaterialFactory {
  const cache = new Map<string, THREE.Material>();
  let terrain: DetailMaps | null = null;
  const toonRamp = createToonRamp(3);
  const tmp = new THREE.Color();
  const srcIds = new WeakMap<object, number>();
  let nextSrc = 1;
  const idOf = (o: object | null | undefined): number => {
    if (!o) return 0;
    let id = srcIds.get(o);
    if (!id) {
      id = nextSrc++;
      srcIds.set(o, id);
    }
    return id;
  };

  const build = (req: MaterialRequest): THREE.Material => {
    const src = req.source as (THREE.MeshStandardMaterial & THREE.MeshBasicMaterial) | undefined;
    const map = req.map !== undefined ? req.map : (src?.map ?? null);
    const color = new THREE.Color(req.color ?? src?.color ?? '#ffffff');
    if (req.tint !== undefined) color.multiply(tmp.set(req.tint));
    const common = {
      color,
      map,
      vertexColors: req.vertexColors ?? false,
      transparent: req.transparent ?? false,
      opacity: req.opacity ?? 1,
      side: req.side ?? THREE.FrontSide,
      alphaTest: req.alphaTest ?? 0,
    };
    let mat: THREE.Material;
    if (mode === 'pbr') {
      const m = new THREE.MeshStandardMaterial({
        ...common,
        roughness: req.roughness ?? 0.85,
        metalness: req.metalness ?? 0,
      });
      if (req.emissive !== undefined) {
        m.emissive.set(req.emissive);
        m.emissiveIntensity = req.emissiveIntensity ?? 1;
      }
      const detail = req.detail ?? terrain;
      if (detail && ['ground', 'stone', 'meadow'].includes(req.kind)) applyDetail(m, detail);
      mat = m;
    } else if (mode === 'toon') {
      const m = new THREE.MeshToonMaterial({ ...common, gradientMap: toonRamp });
      if (req.emissive !== undefined) {
        m.emissive.set(req.emissive);
        m.emissiveIntensity = req.emissiveIntensity ?? 1;
      }
      mat = m;
    } else {
      const m = new THREE.MeshLambertMaterial({ ...common, flatShading: true });
      if (req.emissive !== undefined) {
        m.emissive.set(req.emissive);
        m.emissiveIntensity = req.emissiveIntensity ?? 1;
      }
      mat = m;
    }
    mat.name = `scene3d.${req.kind}`;
    mat.userData.kind = req.kind;
    const h = hook?.();
    const out = h?.(req.kind, mat);
    if (out && out !== mat) {
      mat.dispose();
      out.userData.kind = req.kind;
      return out;
    }
    return mat;
  };

  return {
    mode,
    setTerrainDetail(maps) {
      terrain = maps;
    },
    toonRamp,
    get(req) {
      const key =
        req.key ??
        [
          req.kind,
          idOf(req.source),
          idOf(req.map ?? null),
          req.color !== undefined ? colorKey(req.color) : '',
          req.tint !== undefined ? colorKey(req.tint) : '',
          req.roughness ?? '',
          req.metalness ?? '',
          req.emissive !== undefined ? new THREE.Color(req.emissive).getHexString() : '',
          req.emissiveIntensity ?? '',
          req.vertexColors ? 'vc' : '',
          req.transparent ? `t${req.opacity ?? 1}` : '',
          req.side ?? '',
          req.alphaTest ?? '',
          req.detail ? 'd' : '',
        ].join('|');
      let m = cache.get(key);
      if (!m) {
        m = build(req);
        cache.set(key, m);
      }
      return m;
    },
    dispose(seen) {
      for (const m of cache.values()) if (!seen?.has(m)) m.dispose();
      cache.clear();
      terrain = null;
      if (!seen?.has(toonRamp)) toonRamp.dispose();
    },
  };
}
