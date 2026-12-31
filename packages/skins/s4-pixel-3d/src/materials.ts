/** Ступенчатый тун-свет и обратимый грейдинг материалов S4. */
import { createSurfaceLibrary, type MaterialHook, type MaterialKind, type Scene3D } from '@luprodo/scene3d';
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
  high: () => boolean = () => true,
): S4MaterialPatcher {
  // One shared texture per ramp, never resize an uploaded texture in place.
  const ramps = new Map<string, THREE.DataTexture>();
  function ramp(steps: number) {
    const key = String(steps);
    let tex = ramps.get(key);
    if (!tex) {
      tex = createPixelToonRamp(steps);
      tex.userData.shared = true;
      ramps.set(key, tex);
    }
    return tex;
  }
  let toonRamp = ramp(toonSteps);
  // The actual quality is known after context creation, before the first mesh.
  let surfaces: ReturnType<typeof createSurfaceLibrary> | undefined;
  function shade(kind: MaterialKind, mat: THREE.Material) {
    surfaces ??= createSurfaceLibrary(visualStyle, toonRamp, high());
    surfaces.apply(kind, mat);
    if (mat instanceof THREE.MeshToonMaterial) mat.gradientMap = toonRamp;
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
    if (visualStyle !== 'classic') {
      color.copy(base);
      if (kind === 'vfx') return;
      if (kind === 'stone' || kind === 'ground') {
        if (visualStyle === 'realism') color.multiply(tintColor.set('#b5c5d0'));
        if (visualStyle === 'painterly') color.multiply(tintColor.set('#b6d6f1'));
        if (visualStyle === 'diorama') color.multiply(tintColor.set('#a0b2ca'));
      }
      if (visualStyle === 'grimdark') {
        const iron = kind === 'stone' || kind === 'ground' || kind === 'metal';
        color.multiplyScalar(iron ? 0.62 : 1.04);
        if (iron) color.multiply(tintColor.set('#bacde1'));
      }
    }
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
      surfaces?.select(next, toonRamp);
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
      surfaces?.dispose();
      for (const tex of ramps.values()) tex.dispose();
      ramps.clear();
    },
  };
}

const originalKeys = new WeakMap<THREE.DirectionalLight, THREE.Vector3>();
const originalFog = new WeakMap<THREE.Fog | THREE.FogExp2, { color: THREE.Color; density: number }>();

/** После init и при переключении. Нулевую плотность орто-камеры, выставленную scene3d, не повышаем. */
export function retuneS4Lighting(
  scene: Scene3D,
  preset: S4PresetId = 'twilight',
  style: VisualStyleId = 'classic',
  preserveRig = false,
): void {
  const day = preset === 'sakura';
  const lights = { ...S4_PRESETS[preset].lights };
  switch (style) {
    case 'realism':
      Object.assign(lights, {
        sun: day ? '#fff1cc' : '#c3dcff',
        sunIntensity: day ? 4.65 : 2.85,
        hemiIntensity: 0.78,
        hemiSky: '#d3e2ef',
        hemiGround: '#a3846a',
        fill: '#abc8e8',
        fillIntensity: 0.46,
        skyTop: day ? '#3d77ad' : '#1a2643',
        skyHorizon: day ? '#fae8cc' : '#a99096',
      });
      break;
    case 'painterly':
      Object.assign(lights, {
        sun: '#ffdb90',
        sunIntensity: 3.48,
        fill: '#84dfec',
        fillIntensity: 0.92,
        hemiSky: '#9ddce8',
        hemiGround: '#8670ca',
        hemiIntensity: 1.42,
        skyTop: '#376396',
        skyMid: '#68bcca',
        skyHorizon: '#ffdfa8',
      });
      break;
    case 'grimdark':
      Object.assign(lights, {
        sun: '#a7c8f2',
        sunIntensity: 2.45,
        fill: '#ff8945',
        fillIntensity: 0.56,
        hemiSky: '#7995ad',
        hemiGround: '#2c1f23',
        hemiIntensity: 0.45,
        skyTop: '#091223',
        skyMid: '#223143',
        skyHorizon: '#81605a',
        background: '#10151d',
      });
      break;
    case 'diorama':
      Object.assign(lights, {
        sun: '#ffe2bc',
        sunIntensity: 4.12,
        fill: '#a3c4ff',
        fillIntensity: 1.15,
        hemiSky: '#ebe2d4',
        hemiGround: '#867161',
        hemiIntensity: 1.18,
        skyTop: '#403936',
        skyMid: '#6c5848',
        skyHorizon: '#b49471',
        background: '#382e26',
      });
      break;
  }
  const threeScene = scene.three.scene;
  const [ibl, exposure, density, mist] = {
    realism: [0.85, 1.08, 0.008, day ? '#c3d6e3' : '#69778a'],
    grimdark: [0.36, 0.95, 0.019, '#39485c'],
    painterly: [0.46, 1.03, 0.011, '#98a9c5'],
    diorama: [0.68, 1.12, 0.004, '#917d65'],
    classic: [0, 1, 0, ''],
  }[style] as [number, number, number, string];
  threeScene.environmentIntensity = ibl;
  if (scene.three.renderer) scene.three.renderer.toneMappingExposure = exposure;
  if (preserveRig) return;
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
    fog.color.set(mist || (springSky ? S4_LIGHTS_SAKURA.fog : original.color));
    if ('density' in fog && fog.density > 0) fog.density = density || original.density * (springSky ? 0.5 : 1);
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
      const origin = originalKeys.get(dl) ?? dl.position.clone();
      originalKeys.set(dl, origin);
      dl.position.copy(origin);
      if (style === 'diorama')
        dl.position
          .sub(dl.target.position)
          .multiply(new THREE.Vector3(0.32, 1.7, 0.32))
          .setLength(60)
          .add(dl.target.position);
      dl.shadow.radius = style === 'classic' ? 1 : style === 'diorama' ? 3.8 : 2.4;
      dl.shadow.bias = -0.00024;
      dl.shadow.normalBias = 0.024;
      dl.shadow.needsUpdate = true;
    } else {
      dl.color.set(lights.fill);
      dl.intensity = lights.fillIntensity;
    }
  }
}
