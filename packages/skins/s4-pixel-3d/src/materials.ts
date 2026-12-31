/** Reversible pixel grading and shared, mood-driven PBR surfaces. */
import { createSurfaceLibrary, type MaterialHook, type MaterialKind, type Scene3D } from '@luprodo/scene3d';
import * as THREE from 'three';
import { type MoodProfile, resolveMoodProfile } from './mood';
import { createPixelToonRamp, S4_LIGHTS_SAKURA, type S4PresetId } from './palette';
import { S4_PRESETS, type VisualStyleId } from './settings';

interface KindGrade {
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
  setPreset(preset: S4PresetId, profile?: MoodProfile): void;
  setVisualStyle(style: VisualStyleId, steps: number): void;
  dispose(): void;
}

export function createS4MaterialHook(
  toonSteps = 4,
  preset: S4PresetId = 'twilight',
  visualStyle: VisualStyleId = 'classic',
  high: () => boolean = () => true,
  profile = resolveMoodProfile(preset),
): S4MaterialPatcher {
  // One shared texture per ramp, never resize an uploaded texture in place.
  const ramps = new Map<number, THREE.DataTexture>();
  function ramp(steps: number) {
    let tex = ramps.get(steps);
    if (!tex) {
      tex = createPixelToonRamp(steps);
      tex.userData.shared = true;
      ramps.set(steps, tex);
    }
    return tex;
  }
  let toonRamp = ramp(toonSteps);
  let surfaces: ReturnType<typeof createSurfaceLibrary> | undefined;
  const hsl = { h: 0, s: 0, l: 0 };
  const tintColor = new THREE.Color();
  const originals = new Map<THREE.Material, { kind: MaterialKind; color: THREE.Color; base: THREE.Color }>();
  function forget(event: { target: THREE.Material }) {
    originals.delete(event.target);
    event.target.removeEventListener('dispose', forget);
  }
  function grade(kind: MaterialKind, color: THREE.Color, base: THREE.Color) {
    if (visualStyle !== 'classic') {
      color.copy(base);
      if (kind === 'stone' || kind === 'ground') color.multiply(tintColor.set(profile.masonry));
      return;
    }
    const g = KIND_GRADE[preset][kind];
    base.getHSL(hsl);
    const s = THREE.MathUtils.clamp(hsl.s + g.sat, 0, 1);
    const l = THREE.MathUtils.clamp(hsl.l * g.light, 0.06, 0.95);
    color.setHSL(hsl.h, s, l);
    if (g.tint && g.tintMix) color.lerp(tintColor.set(g.tint), g.tintMix);
  }

  const hook: MaterialHook = (kind, mat) => {
    const color = (mat as THREE.MeshToonMaterial).color;
    if (!color?.isColor || originals.has(mat)) return;
    surfaces ??= createSurfaceLibrary(visualStyle, toonRamp, high(), profile.surface);
    surfaces.apply(kind, mat);
    if (mat instanceof THREE.MeshToonMaterial) mat.gradientMap = toonRamp;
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
      surfaces?.select(next, toonRamp, profile.surface);
      for (const [mat, { kind, color, base }] of originals) {
        if (mat instanceof THREE.MeshToonMaterial) mat.gradientMap = toonRamp;
        grade(kind, color, base);
      }
    },
    setPreset(next, nextProfile = resolveMoodProfile(next)) {
      const regrade = next !== preset || nextProfile.masonry !== profile.masonry;
      preset = next;
      profile = nextProfile;
      surfaces?.select(visualStyle, toonRamp, profile.surface);
      if (regrade) for (const { kind, color, base } of originals.values()) grade(kind, color, base);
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
const studioGold = new THREE.Color('#ffe2bc');
const overhead = new THREE.Vector3(0.32, 1.7, 0.32);

export function retuneS4Lighting(
  scene: Scene3D,
  preset: S4PresetId = 'twilight',
  style: VisualStyleId = 'classic',
  preserveRig = false,
  profile = resolveMoodProfile(preset),
): void {
  const classic = style === 'classic';
  const miniature = style === 'diorama';
  const day = classic ? preset === 'sakura' : profile.day;
  const lights = classic ? S4_PRESETS[preset].lights : profile.lights;
  const threeScene = scene.three.scene;
  threeScene.environmentIntensity = classic ? 0 : profile.ibl + (miniature ? 0.09 : 0);
  if (scene.three.renderer)
    scene.three.renderer.toneMappingExposure = classic ? 1 : profile.exposure + (miniature ? 0.08 : 0);
  if (preserveRig) return;
  const sky = scene.root.getObjectByName('sky') as THREE.Mesh | undefined;
  const indoor = sky?.userData.indoor === true;
  const springSky = !indoor && day;
  const background = indoor ? '#1b142a' : lights.background;
  if (threeScene.background instanceof THREE.Color) threeScene.background.set(background);
  else threeScene.background = new THREE.Color(background);
  const fog = threeScene.fog;
  if (fog) {
    const original = originalFog.get(fog) ?? {
      color: fog.color.clone(),
      density: 'density' in fog ? fog.density : 0,
    };
    originalFog.set(fog, original);
    fog.color.set(classic ? (springSky ? S4_LIGHTS_SAKURA.fog : original.color) : profile.mist);
    if ('density' in fog && fog.density > 0)
      fog.density = classic ? original.density * (springSky ? 0.5 : 1) : profile.density * (miniature ? 0.44 : 1);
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
      obj.color.set(indoor && day ? '#ffe4d5' : lights.hemiSky);
      obj.groundColor.set(indoor ? (day ? '#9a6473' : '#482940') : lights.hemiGround);
      obj.intensity = lights.hemiIntensity;
    }
  });
  const sun = directional.find((light) => light.castShadow) ?? directional[0];
  for (const dl of directional) {
    if (dl === sun) {
      dl.color.set(lights.sun);
      if (miniature) dl.color.lerp(studioGold, 0.32);
      dl.intensity = lights.sunIntensity * (miniature ? 1.12 : 1);
      const origin = originalKeys.get(dl) ?? dl.position.clone();
      originalKeys.set(dl, origin);
      dl.position.copy(origin);
      if (miniature) dl.position.sub(dl.target.position).multiply(overhead).setLength(60).add(dl.target.position);
      dl.shadow.radius = classic ? 1 : miniature ? 3.8 : 2.4;
      dl.shadow.bias = -0.00024;
      dl.shadow.normalBias = 0.024;
      dl.shadow.needsUpdate = true;
    } else {
      dl.color.set(lights.fill);
      dl.intensity = lights.fillIntensity;
    }
  }
}
