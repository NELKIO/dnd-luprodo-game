import { createIsoFixedRig, type ViewHost } from '@luprodo/render-core';
import type { PostprocessContext } from '@luprodo/scene3d';
import { type EffectComposer, EffectPass, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import defaultSkin, {
  createLightStabilizer,
  hideMicroDecor,
  OUTLINE_SOFT_BAND,
  PIXEL_OUTLINE_FRAG,
  renderHeightOf,
  S4_CANDLE_GLOW_INTENSITY,
  S4_HIDDEN_DECOR,
  S4_LIGHTS,
  S4_SHADOW_MAP_TYPE,
  S4_TORCH_BASE_INTENSITY,
  S4_TORCH_MEAN_FACTOR,
  s4Skin,
  skin,
  snapOrthoCameraToRenderGrid,
  stableLightIntensity,
} from '../src/index';
import { createS4MaterialHook, retuneS4Lighting } from '../src/materials';
import {
  BAYER_4X4,
  createPixelToonRamp,
  ditherQuantizePixel,
  hexToRgb,
  nearestPaletteColor,
  packPaletteUniform,
  S4_OUTLINE_COLOR,
  S4_PALETTE,
} from '../src/palette';
import { PaletteDitherEffect } from '../src/paletteDitherEffect';
import { PixelOutlineEffect } from '../src/pixelOutlineEffect';
import { installS4Post } from '../src/post';
import { buildScene3DOptions, createS4CameraRigs, resolveS4Settings, S4_OVERLAY_STYLE } from '../src/settings';

function mockViewHost(width = 1920, height = 1080): ViewHost {
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  const listeners = new Set<(s: { width: number; height: number; pixelRatio: number }) => void>();
  return {
    get camera() {
      return camera;
    },
    set camera(c) {
      camera = c;
    },
    size: { width, height, pixelRatio: 1 },
    onResize(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

describe('S4 gothic twilight palette & dithering', () => {
  it('provides a curated 32-color moonlit slate palette with cool sky/sun lighting', () => {
    expect(S4_PALETTE.length).toBeGreaterThanOrEqual(32);
    expect(S4_PALETTE.length).toBeLessThanOrEqual(48);
    const unique = new Set(S4_PALETTE.map((c) => c.toLowerCase()));
    expect(unique.size).toBe(S4_PALETTE.length);
    for (const hex of S4_PALETTE) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(unique.has(S4_OUTLINE_COLOR.toLowerCase())).toBe(true);

    // Moonlit key light and twilight horizon are cool (blue channel leads red — no pumpkin-orange cast).
    const sun = hexToRgb(S4_LIGHTS.sun);
    const horizon = hexToRgb(S4_LIGHTS.skyHorizon);
    expect(sun[2]).toBeGreaterThan(sun[0]);
    expect(horizon[2]).toBeGreaterThan(horizon[0]);
  });

  it('maps every palette entry back to itself with zero error', () => {
    for (let i = 0; i < S4_PALETTE.length; i++) {
      const hex = S4_PALETTE[i] as string;
      const rgb = hexToRgb(hex);
      const hit = nearestPaletteColor(rgb, S4_PALETTE);
      expect(hit.index).toBe(i);
      expect(hit.hex.toLowerCase()).toBe(hex.toLowerCase());
    }
  });

  it('produces periodic 4x4 Bayer dithering and respects strength bounds', () => {
    expect(BAYER_4X4).toHaveLength(16);
    const mid: [number, number, number] = [0.42, 0.46, 0.54];
    const identity = ditherQuantizePixel(mid, 1, 2, S4_PALETTE, 0.1, 0);
    expect(identity[0]).toBeCloseTo(mid[0], 6);
    expect(identity[1]).toBeCloseTo(mid[1], 6);
    expect(identity[2]).toBeCloseTo(mid[2], 6);

    // 4×4 periodicity
    const a = ditherQuantizePixel(mid, 3, 5, S4_PALETTE, 0.12, 1);
    const b = ditherQuantizePixel(mid, 3 + 4, 5 + 8, S4_PALETTE, 0.12, 1);
    expect(a).toEqual(b);

    // Different pixels in a 4×4 cell produce at least 2 distinct palette colors on a mid-gradient
    const seen = new Set<string>();
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const q = ditherQuantizePixel([0.38, 0.44, 0.56], x, y, S4_PALETTE, 0.14, 1);
        seen.add(q.map((v) => v.toFixed(3)).join(','));
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
  });

  it('packs palette uniform vectors in [0, 1] and builds a nearest-filter toon ramp', () => {
    const vecs = packPaletteUniform(S4_PALETTE);
    expect(vecs).toHaveLength(S4_PALETTE.length);
    for (const v of vecs) {
      expect(v.x).toBeGreaterThanOrEqual(0);
      expect(v.x).toBeLessThanOrEqual(1);
      expect(v.y).toBeGreaterThanOrEqual(0);
      expect(v.y).toBeLessThanOrEqual(1);
      expect(v.z).toBeGreaterThanOrEqual(0);
      expect(v.z).toBeLessThanOrEqual(1);
    }

    const ramp = createPixelToonRamp(4);
    expect(ramp.minFilter).toBe(THREE.NearestFilter);
    expect(ramp.magFilter).toBe(THREE.NearestFilter);
    expect(ramp.generateMipmaps).toBe(false);
    const data = ramp.image.data as Uint8Array;
    expect(data.length).toBe(16);
    expect(data[0]).toBeLessThan(data[4] as number);
    expect(data[4]).toBeLessThan(data[8] as number);
    expect(data[8]).toBeLessThan(data[12] as number);
    expect(data[12]).toBe(255);
    ramp.dispose();
  });
});

describe('S4 settings, anti-flicker & scene3d option mapping', () => {
  it('resolves 450p high / 360p low presets with zero MSAA and calm dither/bloom', () => {
    const high = resolveS4Settings('high');
    const low = resolveS4Settings('low');
    expect(high.internalHeight).toBe(450);
    expect(low.internalHeight).toBe(360);
    expect(low.internalHeight).toBeLessThan(high.internalHeight);
    expect(high.pixelated).toBe(true);
    expect(high.multisampling).toBe(0);
    expect(high.rotateStepDeg).toBe(90);
    expect(high.bloom.enabled).toBe(true);
    expect(high.bloom.threshold).toBeGreaterThanOrEqual(1.1);
    expect(high.bloom.intensity).toBeLessThanOrEqual(0.35);
    expect(low.bloom.enabled).toBe(false);
    expect(high.paletteDither.ditherSpread).toBeLessThanOrEqual(0.05);
    expect(high.paletteDither.strength).toBeLessThanOrEqual(0.8);
    expect(high.antiFlicker.stableLights).toBe(true);
    expect(high.antiFlicker.hiddenDecor).toEqual(S4_HIDDEN_DECOR);
    expect(high.antiFlicker.renderGridSnap).toBe(true);
    expect(S4_SHADOW_MAP_TYPE).toBe(THREE.PCFShadowMap);
  });

  it('stabilizes flickering lights, hides micro-decor, and snaps ortho camera to render pixel grid', () => {
    const root = new THREE.Group();
    const torch = new THREE.PointLight('#ff9944', 11.4);
    torch.userData.base = 13;
    const defaultTorch = new THREE.PointLight('#ff9944', 6.2);
    const candle = new THREE.PointLight('#ffaa55', 3.4);
    candle.name = 'atmo:candle-glow';
    const fxLight = new THREE.PointLight('#66aaff', 5.0);
    fxLight.name = 'fx-light-0';
    const grass = new THREE.Mesh();
    grass.name = 'atmo:grass';
    const pebbles = new THREE.Mesh();
    pebbles.name = 'atmo:pebbles';
    const wall = new THREE.Mesh();
    wall.name = 'wall';
    root.add(torch, defaultTorch, candle, fxLight, grass, pebbles, wall);

    expect(hideMicroDecor(root, S4_HIDDEN_DECOR)).toBe(2);
    expect(grass.visible).toBe(false);
    expect(pebbles.visible).toBe(false);
    expect(wall.visible).toBe(true);

    const stabilizer = createLightStabilizer();
    expect(stabilizer.collect(root)).toBe(3);
    stabilizer.apply();
    expect(torch.intensity).toBeCloseTo(13 * S4_TORCH_MEAN_FACTOR, 5);
    expect(defaultTorch.intensity).toBeCloseTo(S4_TORCH_BASE_INTENSITY * S4_TORCH_MEAN_FACTOR, 5);
    expect(candle.intensity).toBeCloseTo(S4_CANDLE_GLOW_INTENSITY, 5);
    expect(fxLight.intensity).toBe(5.0);
    expect(stableLightIntensity(fxLight)).toBeNull();
    stabilizer.clear();

    const cam = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 200);
    cam.position.set(10.123, 12.456, 7.789);
    cam.lookAt(1.13, 0, 2.37);
    cam.updateMatrixWorld(true);
    expect(renderHeightOf({ height: 900, pixelRatio: 0.5 })).toBe(450);
    expect(snapOrthoCameraToRenderGrid(cam, 450)).toBe(true);
    // Idempotent once snapped.
    expect(snapOrthoCameraToRenderGrid(cam, 450)).toBe(false);
  });

  it('builds Scene3DOptions using isoFixed cameraRigs, internalHeight, pixelated, no multisampling', () => {
    const settings = resolveS4Settings('high');
    const opts = buildScene3DOptions(settings);
    expect(opts.materialMode).toBe('toon');
    expect(opts.internalHeight).toBe(settings.internalHeight);
    expect(opts.pixelated).toBe(true);
    expect(opts.multisampling).toBe(0);
    expect(opts.adaptiveResolution).toBe(false);
    expect(opts.highlightOutline).toBe(true);
    expect(opts.decorDensity).toBeGreaterThan(0);
    expect(opts.overlayStyle).toEqual(S4_OVERLAY_STYLE);
    expect(S4_OVERLAY_STYLE.pixelSnap).toBeGreaterThan(0);
    expect(S4_OVERLAY_STYLE.softness).toBe(0);
    expect(typeof opts.cameraRigs).toBe('function');
  });

  it('creates orthographic isoFixed camera rigs with 90-degree rotation and pixel snapping', () => {
    const settings = resolveS4Settings('high');
    const factory = createS4CameraRigs(settings);
    const host = mockViewHost(1920, 1080);
    const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
    const rigs = factory(host as never, {
      bounds,
      heightAt: () => 0,
      terrainAt: () => 0,
      map: {} as never,
    });
    expect(rigs.free.kind).toBe('isoFixed');
    expect((rigs.free.camera as THREE.OrthographicCamera).isOrthographicCamera).toBe(true);
    expect(rigs.tactical?.kind).toBe('isoFixed');
    expect((rigs.tactical?.camera as THREE.OrthographicCamera | undefined)?.isOrthographicCamera).toBe(true);

    const ref = createIsoFixedRig(mockViewHost(1920, 1080), {
      angleDeg: settings.angleDeg,
      yaw: settings.yaw,
      zoomRange: settings.zoomRange,
      initialZoom: settings.initialZoom,
      rotateStepDeg: 90,
      snapPixels: settings.internalHeight,
      bounds,
      heightAt: () => 0,
    });
    rigs.free.focus({ x: 7.123, y: 0, z: 5.456 }, { instant: true });
    ref.focus({ x: 7.123, y: 0, z: 5.456 }, { instant: true });
    expect(rigs.free.camera.position.distanceTo(ref.camera.position)).toBeLessThan(1e-5);

    const yawBefore = rigs.free.getView().yaw;
    rigs.free.rotate(90);
    expect(Math.abs(rigs.free.getView().yaw - yawBefore)).toBeCloseTo(Math.PI / 2, 5);

    rigs.free.dispose();
    rigs.tactical?.dispose();
    ref.dispose();
  });
});

describe('S4 shaders, postprocess, and materials', () => {
  it('constructs anti-flicker PixelOutlineEffect using smoothstep bands and syncs uProjInv', () => {
    expect(OUTLINE_SOFT_BAND.depth[0]).toBeLessThan(OUTLINE_SOFT_BAND.depth[1]);
    expect(PIXEL_OUTLINE_FRAG).toContain('smoothstep');
    expect(PIXEL_OUTLINE_FRAG).not.toMatch(/\bstep\s*\(/);

    const cam = new THREE.OrthographicCamera(-12, 12, 7.5, -7.5, 0.1, 400);
    cam.updateProjectionMatrix();
    const fx = new PixelOutlineEffect(cam);
    fx.update();
    const uProjInv = fx.uniforms.get('uProjInv')?.value as THREE.Matrix4;
    expect(uProjInv.elements).toEqual(cam.projectionMatrixInverse.elements);

    const cam2 = new THREE.OrthographicCamera(-20, 20, 12, -12, 0.1, 400);
    cam2.updateProjectionMatrix();
    fx.mainCamera = cam2;
    fx.update();
    expect(uProjInv.elements).toEqual(cam2.projectionMatrixInverse.elements);
    fx.dispose();
  });

  it('constructs PaletteDitherEffect in sRGB space with all palette colors', () => {
    const fx = new PaletteDitherEffect({ ditherSpread: 0.032, strength: 0.72 });
    expect(fx.inputColorSpace).toBe(THREE.SRGBColorSpace);
    const paletteUniform = fx.uniforms.get('uPalette')?.value as THREE.Vector3[];
    expect(paletteUniform).toHaveLength(S4_PALETTE.length);
    const params = fx.uniforms.get('uDitherParams')?.value as THREE.Vector4;
    expect(params.x).toBeCloseTo(0.032, 5);
    expect(params.y).toBeCloseTo(0.72, 5);
    fx.setStrength(0.5);
    expect(params.y).toBeCloseTo(0.5, 5);
    fx.dispose();
  });

  it('installs outline+bloom before tone mapping and palette dither after tone mapping', () => {
    const cam = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.1, 400);
    const added: Array<{ pass: unknown; index: number | undefined }> = [];
    const composer = {
      addPass: vi.fn((pass: unknown, index?: number) => {
        added.push({ pass, index });
      }),
    } as unknown as EffectComposer;

    const highlightOutline = { blurPass: { enabled: true }, edgeStrength: 2.2, multisampling: 2 };
    const highlightHover = { blurPass: { enabled: true }, edgeStrength: 3.2, multisampling: 2 };
    const toneMapping = { mode: ToneMappingMode.AGX };
    const vignette = { offset: 0.28, darkness: 0.42 };
    const ctx = {
      camera: cam,
      highlightOutline,
      highlightHover,
      toneMapping,
      vignette,
    } as unknown as PostprocessContext;

    const highPost = installS4Post(composer, ctx, resolveS4Settings('high'));
    expect(toneMapping.mode).toBe(ToneMappingMode.NEUTRAL);
    expect(highlightOutline.blurPass.enabled).toBe(false);
    expect(highlightHover.blurPass.enabled).toBe(false);
    expect(highlightOutline.multisampling).toBe(0);
    expect(added).toHaveLength(2);
    expect(added[0]?.index).toBe(1);
    expect(added[0]?.pass).toBeInstanceOf(EffectPass);
    expect(added[1]?.index).toBeUndefined();
    expect(added[1]?.pass).toBeInstanceOf(EffectPass);
    expect(highPost.bloom).not.toBeNull();
    highPost.dispose();

    const addedLow: Array<{ pass: unknown; index: number | undefined }> = [];
    const composerLow = {
      addPass: vi.fn((pass: unknown, index?: number) => {
        addedLow.push({ pass, index });
      }),
    } as unknown as EffectComposer;
    const lowPost = installS4Post(composerLow, ctx, resolveS4Settings('low'));
    expect(lowPost.bloom).toBeNull();
    expect(addedLow).toHaveLength(2);
    lowPost.dispose();
  });

  it('patches MeshToonMaterial with pixel toon ramp and ignores non-toon materials safely', () => {
    const patcher = createS4MaterialHook();
    const toon = new THREE.MeshToonMaterial({ color: '#c0a080' });
    const oldColor = toon.color.clone();
    patcher.hook('character', toon);
    expect(toon.gradientMap).toBe(patcher.toonRamp);
    expect(toon.color.equals(oldColor)).toBe(false);

    const basic = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    expect(() => patcher.hook('vfx', basic)).not.toThrow();

    toon.dispose();
    basic.dispose();
    patcher.dispose();
  });

  it('retunes sky, background, and directional/hemisphere lights without WebGL', () => {
    const threeScene = new THREE.Scene();
    const root = new THREE.Group();
    const sky = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        uniforms: {
          top: { value: new THREE.Color('#000000') },
          mid: { value: new THREE.Color('#000000') },
          horizon: { value: new THREE.Color('#000000') },
        },
      }),
    );
    sky.name = 'sky';
    const lights = new THREE.Group();
    lights.name = 'lights';
    const sun = new THREE.DirectionalLight('#ffffff', 1);
    sun.castShadow = true;
    const fill = new THREE.DirectionalLight('#ffffff', 1);
    const hemi = new THREE.HemisphereLight('#ffffff', '#000000', 1);
    lights.add(sun, fill, hemi);
    root.add(sky, lights);

    retuneS4Lighting({ three: { scene: threeScene }, root } as never);

    expect((threeScene.background as THREE.Color).getHexString()).toBe(S4_LIGHTS.background.slice(1));
    expect(sun.shadow.radius).toBe(1);
    expect(sun.intensity).toBe(S4_LIGHTS.sunIntensity);
    expect(hemi.intensity).toBe(S4_LIGHTS.hemiIntensity);
    expect((sky.material.uniforms.top?.value as THREE.Color | undefined)?.getHexString()).toBe(
      S4_LIGHTS.skyTop.slice(1),
    );

    sky.geometry.dispose();
    sky.material.dispose();
  });
});

describe('S4 SkinModule export', () => {
  it('exports a valid SkinModule with id s4-pixel-3d and readable bg3 layout', () => {
    expect(skin).toBe(s4Skin);
    expect(defaultSkin).toBe(s4Skin);
    expect(s4Skin.id).toBe('s4-pixel-3d');
    expect(s4Skin.title).toBe('ui.hub.skin.s4-pixel-3d.title');
    expect(s4Skin.theme.layout).toBe('bg3');
    expect(s4Skin.theme.cssUrl).toContain('theme.css');
    expect(s4Skin.theme.fonts).toEqual(['Cormorant Garamond', 'Forum', 'Golos Text']);
    expect(typeof s4Skin.createRenderer).toBe('function');
  });
});
