/**
 * Материалы и свет S4:
 * - Заменяем градиент `MeshToonMaterial` на 4-ступенчатую ближайшую тун-рампу (чёткие полосы пиксельного света).
 * - Грейдинг по виду поверхности под лунно-сумеречную готику: камень и земля уходят в холодный приглушённый
 *   сланец, дерево — в выдержанный тёмный дуб, листва — в замшелый изумруд; персонажи и ткани, наоборот, ярче
 *   и насыщеннее фона — герои и враги контрастно читаются на тёмно-сланцевом полу.
 * - Настраиваем свет, небо и фон: холодная серебристо-голубая луна, индиго в полутенях, серо-синий горизонт.
 */
import type { MaterialHook, MaterialKind, Scene3D } from '@luprodo/scene3d';
import * as THREE from 'three';
import { createPixelToonRamp, S4_LIGHTS } from './palette';

interface KindGrade {
  /** Сдвиг насыщенности в HSL. */
  sat: number;
  /** Множитель яркости в HSL. */
  light: number;
  /** Лёгкий подтон (опционально) и доля смешивания. */
  tint?: string;
  tintMix?: number;
}

const KIND_GRADE: Record<MaterialKind, KindGrade> = {
  // Фон: глубокий лунный сланец (полностью уводит охристую кладку кита от оранжевого квантования в огонь).
  stone: { sat: -0.38, light: 0.86, tint: '#63708c', tintMix: 0.56 },
  ground: { sat: -0.34, light: 0.8, tint: '#465068', tintMix: 0.46 },
  wood: { sat: -0.22, light: 0.88, tint: '#4e4246', tintMix: 0.28 },
  metal: { sat: -0.1, light: 1.04, tint: '#8a97b0', tintMix: 0.24 },
  foliage: { sat: -0.06, light: 0.94, tint: '#3f705c', tintMix: 0.34 },
  backdrop: { sat: -0.22, light: 0.72, tint: '#22244a', tintMix: 0.45 },
  // Передний план: ярче и насыщеннее фона — силуэты героев и врагов отделяются от пола.
  cloth: { sat: 0.12, light: 1.08 },
  character: { sat: 0.12, light: 1.2 },
  prop: { sat: -0.12, light: 0.96, tint: '#6f7d94', tintMix: 0.18 },
  vfx: { sat: 0.14, light: 1.12 },
};

export interface S4MaterialPatcher {
  readonly toonRamp: THREE.DataTexture;
  readonly hook: MaterialHook;
  dispose(): void;
}

export function createS4MaterialHook(toonSteps = 4): S4MaterialPatcher {
  const toonRamp = createPixelToonRamp(toonSteps);
  const hsl = { h: 0, s: 0, l: 0 };
  const tintColor = new THREE.Color();

  const hook: MaterialHook = (kind, mat) => {
    const toon = mat as THREE.MeshToonMaterial;
    if (toon.isMeshToonMaterial) {
      toon.gradientMap = toonRamp;
      toon.needsUpdate = true;
    }
    const colored = mat as THREE.MeshToonMaterial | THREE.MeshLambertMaterial | THREE.MeshStandardMaterial;
    if (colored.color && typeof colored.color.getHSL === 'function') {
      const g = KIND_GRADE[kind];
      colored.color.getHSL(hsl);
      const s = Math.min(1, Math.max(0, hsl.s + g.sat));
      const l = Math.min(0.95, Math.max(0.06, hsl.l * g.light));
      colored.color.setHSL(hsl.h, s, l);
      if (g.tint && g.tintMix) {
        colored.color.lerp(tintColor.set(g.tint), g.tintMix);
      }
    }
  };

  return {
    toonRamp,
    hook,
    dispose() {
      toonRamp.dispose();
    },
  };
}

/** Перенастроить свет, небо и фон сцены после `scene3d.init()` под лунно-сумеречную готическую палитру. */
export function retuneS4Lighting(scene: Scene3D): void {
  const threeScene = scene.three.scene;
  threeScene.background = new THREE.Color(S4_LIGHTS.background);

  const sky = scene.root.getObjectByName('sky') as THREE.Mesh | undefined;
  const skyMat = sky?.material as THREE.ShaderMaterial | undefined;
  if (skyMat?.uniforms) {
    (skyMat.uniforms.top as THREE.IUniform<THREE.Color> | undefined)?.value.set(S4_LIGHTS.skyTop);
    (skyMat.uniforms.mid as THREE.IUniform<THREE.Color> | undefined)?.value.set(S4_LIGHTS.skyMid);
    (skyMat.uniforms.horizon as THREE.IUniform<THREE.Color> | undefined)?.value.set(S4_LIGHTS.skyHorizon);
  }

  const lightsGroup = scene.root.getObjectByName('lights');
  lightsGroup?.traverse((obj) => {
    const dl = obj as THREE.DirectionalLight;
    if (dl.isDirectionalLight) {
      if (dl.castShadow) {
        dl.color.set(S4_LIGHTS.sun);
        dl.intensity = S4_LIGHTS.sunIntensity;
        dl.shadow.radius = 1;
        dl.shadow.bias = -0.0005;
        dl.shadow.normalBias = 0.04;
      } else {
        dl.color.set(S4_LIGHTS.fill);
        dl.intensity = S4_LIGHTS.fillIntensity;
      }
      return;
    }
    const hl = obj as THREE.HemisphereLight;
    if (hl.isHemisphereLight) {
      hl.color.set(S4_LIGHTS.hemiSky);
      hl.groundColor.set(S4_LIGHTS.hemiGround);
      hl.intensity = S4_LIGHTS.hemiIntensity;
    }
  });
}
