import { type RenderStyle, readRenderStyle } from '@luprodo/game';
import { isSoftwareWebGL } from '@luprodo/render-core';
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { resolveAsset } from '../assets';
import { createToonRamp } from './palette';
import { createSurfaceLibrary } from './surfaces';

/** A turntable has its own GL context: never borrow the battle's PMREM target. */
export function createStudioMaterials(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  assetsBase = '/assets',
  initial = readRenderStyle(),
) {
  const high = !isSoftwareWebGL(renderer.getContext());
  const ramp = createToonRamp(4);
  const library = createSurfaceLibrary(initial, ramp, high);
  let disposed = false;
  let environment: THREE.WebGLRenderTarget | undefined;
  function select(style: RenderStyle) {
    library.select(style);
    renderer.toneMapping =
      style === 'grimdark'
        ? THREE.ACESFilmicToneMapping
        : style === 'painterly' || style === 'classic'
          ? THREE.NeutralToneMapping
          : THREE.AgXToneMapping;
    renderer.toneMappingExposure = style === 'grimdark' ? 0.79 : 1.06;
    scene.environmentIntensity = { realism: 0.72, grimdark: 0.29, painterly: 0.42, diorama: 0.61, classic: 0 }[style];
  }
  select(initial);
  if (high) {
    const url = resolveAsset(assetsBase, 'polyhaven/hdri/qwantani_dusk_2_puresky_2k.hdr');
    void new HDRLoader()
      .loadAsync(url)
      .then((hdr) => {
        if (disposed) {
          hdr.dispose();
          return;
        }
        const generator = new THREE.PMREMGenerator(renderer);
        try {
          environment = generator.fromEquirectangular(hdr);
          scene.environment = environment.texture;
        } finally {
          generator.dispose();
          hdr.dispose();
        }
      })
      .catch(() => {
        /* Keep the studio's three-point lighting offline. */
      });
  }
  return {
    high,
    select,
    hook: library.apply,
    dispose() {
      disposed = true;
      scene.environment = null;
      environment?.dispose();
      ramp.dispose();
      library.dispose();
    },
  };
}
