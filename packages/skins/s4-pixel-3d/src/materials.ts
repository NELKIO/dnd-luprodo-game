/** Ступенчатый тун-свет и обратимый грейдинг материалов S4. */
import type { MaterialHook, MaterialKind, Scene3D } from '@luprodo/scene3d';
import * as THREE from 'three';
import { createPixelToonRamp, S4_LIGHTS_SAKURA, type S4PresetId } from './palette';
import { S4_PRESETS, type VisualStyleId } from './settings';

interface KindGrade {
  /** Сдвиг насыщенности и множитель яркости в HSL. */
  sat: number;
  light: number;
  tint?: string;
  tintMix?: number;
}

const KIND_GRADE: Record<S4PresetId, Record<MaterialKind, KindGrade>> = {
  twilight: {
    stone: { sat: -0.38, light: 0.86, tint: '#63708c', tintMix: 0.56 },
    ground: { sat: -0.34, light: 0.8, tint: '#465068', tintMix: 0.46 },
    meadow: { sat: -0.22, light: 0.84, tint: '#385247', tintMix: 0.36 },
    wood: { sat: -0.22, light: 0.88, tint: '#4e4246', tintMix: 0.28 },
    metal: { sat: -0.1, light: 1.04, tint: '#8a97b0', tintMix: 0.24 },
    foliage: { sat: -0.06, light: 0.94, tint: '#3f705c', tintMix: 0.34 },
    backdrop: { sat: -0.22, light: 0.72, tint: '#22244a', tintMix: 0.45 },
    cloth: { sat: 0.12, light: 1.08 },
    character: { sat: 0.12, light: 1.2 },
    prop: { sat: -0.12, light: 0.96, tint: '#6f7d94', tintMix: 0.18 },
    vfx: { sat: 0.14, light: 1.12 },
  },
  sakura: {
    stone: { sat: -0.26, light: 1.25, tint: '#f4ead8', tintMix: 0.68 },
    ground: { sat: -0.28, light: 1.21, tint: '#e2d4bc', tintMix: 0.7 },
    meadow: { sat: -0.1, light: 0.94, tint: '#869464', tintMix: 0.22 },
    wood: { sat: 0.05, light: 1.13, tint: '#8c6142', tintMix: 0.3 },
    metal: { sat: -0.06, light: 1.12, tint: '#9aa4c9', tintMix: 0.16 },
    foliage: { sat: -0.04, light: 0.96, tint: '#7b9662', tintMix: 0.25 },
    backdrop: { sat: -0.14, light: 1.14, tint: '#a2d8ff', tintMix: 0.3 },
    cloth: { sat: 0.2, light: 1.13 },
    character: { sat: 0.16, light: 1.19 },
    prop: { sat: 0.06, light: 1.09 },
    vfx: { sat: 0.16, light: 1.08 },
  },
};

export interface S4MaterialPatcher {
  readonly toonRamp: THREE.DataTexture;
  readonly hook: MaterialHook;
  setPreset(preset: S4PresetId): void;
  setVisualStyle(style: VisualStyleId, steps: number): void;
  dispose(): void;
}

export function createS4MaterialHook(
  toonSteps = 4,
  preset: S4PresetId = 'twilight',
  visualStyle: VisualStyleId = 'classic',
): S4MaterialPatcher {
  // One shared texture per ramp, never resize an uploaded texture in place.
  const ramps = new Map<string, THREE.DataTexture>();
  function ramp(steps: number) {
    const ink = visualStyle === 'ink';
    const key = `${steps}:${ink}`;
    let tex = ramps.get(key);
    if (!tex) {
      tex = createPixelToonRamp(steps);
      if (ink) {
        const data = tex.image.data as Uint8Array;
        for (let i = 0; i < steps; i++) data.fill(Math.round(32 + (223 * i) / (steps - 1)), i * 4, i * 4 + 3);
      }
      tex.userData.shared = true;
      ramps.set(key, tex);
    }
    return tex;
  }
  let toonRamp = ramp(toonSteps);
  // Preserve references held by the character animator, material cache,
  // occluders and equipment. Three's standard shader supplies the full GGX
  // BRDF; albedo, skinning, fog, emissive and shadow bindings are shared.
  function shade(kind: MaterialKind, mat: THREE.Material) {
    if (!(mat instanceof THREE.MeshToonMaterial)) return;
    mat.gradientMap = toonRamp;
    const metal = kind === 'metal';
    const actor = kind === 'character';
    const physical = visualStyle === 'astral';
    const rim = visualStyle === 'monolith';
    mat.customProgramCacheKey = () => (physical ? 's4-ggx' : rim ? 's4-rim' : 's4-toon');
    mat.onBeforeCompile = (shader) => {
      // Supply the same uniform set even when returning to a cached program.
      shader.uniforms.dfgLUT = new THREE.Uniform(null); // Three binds its shared split-sum lookup.
      shader.uniforms.roughness = new THREE.Uniform(metal ? 0.26 : actor ? 0.39 : 0.8);
      shader.uniforms.metalness = new THREE.Uniform(metal ? 0.62 : actor ? 0.12 : 0);
      if (physical) {
        shader.vertexShader = THREE.ShaderLib.standard.vertexShader;
        shader.fragmentShader = THREE.ShaderLib.standard.fragmentShader;
      } else if (rim) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          float rim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.5);
          outgoingLight += vec3(0.26, 0.52, 1.0) * rim * 1.15;
          #include <opaque_fragment>`,
        );
      }
    };
    mat.needsUpdate = true;
  }
  const hsl = { h: 0, s: 0, l: 0 };
  const tintColor = new THREE.Color();
  // Фабрика сцены кэширует материалы. Всегда начинаем с авторского цвета, не с прошлого грейда.
  const originals = new Map<THREE.Material, { kind: MaterialKind; color: THREE.Color; base: THREE.Color }>();
  function forget(event: { target: THREE.Material }) {
    originals.delete(event.target);
    event.target.removeEventListener('dispose', forget);
  }
  function grade(kind: MaterialKind, color: THREE.Color, base: THREE.Color) {
    const g = KIND_GRADE[preset][kind];
    base.getHSL(hsl);
    const s = THREE.MathUtils.clamp(hsl.s + g.sat, 0, 1);
    const l = THREE.MathUtils.clamp(hsl.l * g.light, 0.06, 0.95);
    color.setHSL(hsl.h, s, l);
    if (g.tint && g.tintMix) color.lerp(tintColor.set(g.tint), g.tintMix);
    if (visualStyle === 'astral') color.lerp(base, kind === 'character' ? 0.24 : 0.4);
    if (visualStyle === 'monolith' && kind !== 'character' && kind !== 'vfx') color.multiplyScalar(0.65);
  }

  const hook: MaterialHook = (kind, mat) => {
    const color = (mat as THREE.MeshToonMaterial).color;
    if (!color?.isColor || originals.has(mat)) return;
    shade(kind, mat);
    const base = color.clone();
    originals.set(mat, { kind, color, base });
    mat.addEventListener('dispose', forget);
    grade(kind, color, base);
  };

  return {
    get toonRamp() {
      return toonRamp;
    },
    hook,
    setVisualStyle(next, steps) {
      if (next === visualStyle && steps === toonSteps) return;
      visualStyle = next;
      toonSteps = steps;
      toonRamp = ramp(steps);
      for (const [mat, { kind, color, base }] of originals) {
        shade(kind, mat);
        grade(kind, color, base);
      }
    },
    setPreset(next) {
      if (next === preset) return;
      preset = next;
      for (const { kind, color, base } of originals.values()) grade(kind, color, base);
    },
    dispose() {
      for (const mat of originals.keys()) mat.removeEventListener('dispose', forget);
      originals.clear();
      for (const tex of ramps.values()) tex.dispose();
      ramps.clear();
    },
  };
}

const originalFog = new WeakMap<THREE.Fog | THREE.FogExp2, { color: THREE.Color; density: number }>();

/** После init и при переключении. Нулевую плотность орто-камеры, выставленную scene3d, не повышаем. */
export function retuneS4Lighting(
  scene: Scene3D,
  preset: S4PresetId = 'twilight',
  style: VisualStyleId = 'classic',
): void {
  const day = preset === 'sakura';
  const lights = { ...S4_PRESETS[preset].lights };
  switch (style) {
    case 'astral':
      Object.assign(lights, {
        sun: day ? '#fff1cc' : '#c3dcff',
        sunIntensity: 3.65,
        hemiIntensity: 1.58,
        fill: '#9bc9ff',
        fillIntensity: 0.8,
      });
      break;
    case 'ink':
      Object.assign(lights, {
        sun: '#fff0cc',
        sunIntensity: 3.45,
        fill: '#bb98ab',
        fillIntensity: 0.32,
        hemiSky: '#eddfce',
        hemiIntensity: 0.82,
        skyHorizon: '#ffdfa8',
      });
      break;
    case 'monolith':
      Object.assign(lights, {
        sun: '#ffbe91',
        sunIntensity: 3.55,
        fill: '#788fff',
        fillIntensity: 0.94,
        hemiSky: '#64609b',
        hemiGround: '#190d27',
        hemiIntensity: 0.48,
        skyTop: '#090821',
        skyMid: '#311c50',
        skyHorizon: '#ac4663',
        background: '#0a0716',
      });
      break;
    case 'hd2d':
      Object.assign(lights, {
        sun: day ? '#fff2cf' : '#ffdbc7',
        sunIntensity: 3.2,
        fill: '#8fa0ff',
        fillIntensity: 0.65,
        hemiGround: '#463463',
      });
      break;
  }
  const threeScene = scene.three.scene;
  const sky = scene.root.getObjectByName('sky') as THREE.Mesh | undefined;
  const indoor = sky?.userData.indoor === true;
  const springSky = !indoor && preset === 'sakura';
  threeScene.background = new THREE.Color(indoor ? '#1b142a' : lights.background);
  const fog = threeScene.fog;
  if (fog) {
    const original = originalFog.get(fog) ?? {
      color: fog.color.clone(),
      density: 'density' in fog ? fog.density : 0,
    };
    originalFog.set(fog, original);
    fog.color.set(springSky ? S4_LIGHTS_SAKURA.fog : original.color);
    if ('density' in fog && fog.density > 0) fog.density = original.density * (springSky ? 0.5 : 1);
  }

  const skyMat = sky?.material as THREE.ShaderMaterial | undefined;
  if (!indoor && skyMat?.uniforms) {
    (skyMat.uniforms.top as THREE.IUniform<THREE.Color> | undefined)?.value.set(lights.skyTop);
    (skyMat.uniforms.mid as THREE.IUniform<THREE.Color> | undefined)?.value.set(lights.skyMid);
    (skyMat.uniforms.horizon as THREE.IUniform<THREE.Color> | undefined)?.value.set(lights.skyHorizon);
  }

  const lightsGroup = scene.root.getObjectByName('lights');
  const directional: THREE.DirectionalLight[] = [];
  lightsGroup?.traverse((obj) => {
    if (obj instanceof THREE.DirectionalLight) directional.push(obj);
    if (obj instanceof THREE.HemisphereLight) {
      obj.color.set(indoor && preset === 'sakura' ? '#ffe4d5' : lights.hemiSky);
      obj.groundColor.set(indoor ? (preset === 'sakura' ? '#9a6473' : '#482940') : lights.hemiGround);
      obj.intensity = lights.hemiIntensity;
    }
  });
  const sun = directional.find((light) => light.castShadow) ?? directional[0];
  for (const dl of directional) {
    if (dl === sun) {
      dl.color.set(lights.sun);
      dl.intensity = lights.sunIntensity;
      dl.shadow.radius = 1;
      dl.shadow.bias = -0.0005;
      dl.shadow.normalBias = 0.04;
    } else {
      dl.color.set(lights.fill);
      dl.intensity = lights.fillIntensity;
    }
  }
}
