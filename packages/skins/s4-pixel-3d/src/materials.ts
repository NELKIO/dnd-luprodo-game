/** Ступенчатый тун-свет и обратимый грейдинг материалов S4. */
import type { MaterialHook, MaterialKind, Scene3D } from '@luprodo/scene3d';
import * as THREE from 'three';
import { createPixelToonRamp, S4_LIGHTS_SAKURA, type S4PresetId } from './palette';
import { S4_PRESETS } from './settings';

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
  dispose(): void;
}

export function createS4MaterialHook(toonSteps = 4, preset: S4PresetId = 'twilight'): S4MaterialPatcher {
  const toonRamp = createPixelToonRamp(toonSteps);
  toonRamp.userData.shared = true; // Owned by this hook, not the scene's individual materials.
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
  }

  const hook: MaterialHook = (kind, mat) => {
    const toon = mat as THREE.MeshToonMaterial;
    if (toon.isMeshToonMaterial) {
      toon.gradientMap = toonRamp;
      toon.needsUpdate = true;
    }
    const color = toon.color;
    if (!color?.isColor || originals.has(mat)) return;
    const base = color.clone();
    originals.set(mat, { kind, color, base });
    mat.addEventListener('dispose', forget);
    grade(kind, color, base);
  };

  return {
    toonRamp,
    hook,
    setPreset(next) {
      if (next === preset) return;
      preset = next;
      for (const { kind, color, base } of originals.values()) grade(kind, color, base);
    },
    dispose() {
      for (const mat of originals.keys()) mat.removeEventListener('dispose', forget);
      originals.clear();
      toonRamp.dispose();
    },
  };
}

const originalFog = new WeakMap<THREE.Fog | THREE.FogExp2, { color: THREE.Color; density: number }>();

/** После init и при переключении. Нулевую плотность орто-камеры, выставленную scene3d, не повышаем. */
export function retuneS4Lighting(scene: Scene3D, preset: S4PresetId = 'twilight'): void {
  const lights = S4_PRESETS[preset].lights;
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
