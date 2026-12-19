import { createIsoFixedRig, type ViewHost } from '@luprodo/render-core';
import type { PostprocessContext, Scene3D } from '@luprodo/scene3d';
import * as scene3d from '@luprodo/scene3d';
import { type EffectComposer, EffectPass, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import defaultSkin, {
  buildSakuraTrees,
  createLightStabilizer,
  createS4Renderer,
  createSakuraPetals,
  hideMicroDecor,
  isOutdoorMap,
  OUTLINE_SOFT_BAND,
  PIXEL_OUTLINE_FRAG,
  renderHeightOf,
  S4_CANDLE_GLOW_INTENSITY,
  S4_HIDDEN_DECOR,
  S4_LIGHTS,
  S4_LIGHTS_SAKURA,
  S4_OUTLINE_COLOR_SAKURA,
  S4_OVERLAY_STYLE_SAKURA,
  S4_PALETTE_SAKURA,
  S4_PALETTE_TWILIGHT,
  S4_PRESETS,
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

describe('S4 seasonal presets', () => {
  it('keeps twilight as the default and has exactly 32 distinct sRGB colors per preset', () => {
    expect(resolveS4Settings('high').preset).toBe('twilight');
    expect(S4_PALETTE).toBe(S4_PALETTE_TWILIGHT);
    for (const { palette, outlineColor } of Object.values(S4_PRESETS)) {
      expect(palette).toHaveLength(32);
      expect(new Set(palette).size).toBe(32);
      expect(palette).toContain(outlineColor);
      for (const hex of palette) expect(nearestPaletteColor(hexToRgb(hex), palette).hex).toBe(hex);
    }
    expect(S4_PALETTE_SAKURA).toEqual(expect.arrayContaining(['#b85a7c', '#e088ab', '#f7bfd4', '#fff2f6']));
  });

  it('keeps blue paths and red AoE edges distinct against sunlit limestone', () => {
    const settings = resolveS4Settings('high', { preset: 'sakura' });
    expect(settings.bloom).toMatchObject({ threshold: 1.35, intensity: 0.22 });
    expect(resolveS4Settings('low', { preset: 'sakura' }).bloom.enabled).toBe(false);
    expect(settings.outline.color).toBe('#1e1c2e');
    expect(settings.paletteDither.tiltShade).toBe(0.04);
    expect(buildScene3DOptions(settings).overlayStyle).toBe(S4_OVERLAY_STYLE_SAKURA);
    const { path, rings, aoe } = S4_OVERLAY_STYLE_SAKURA;
    function luminance(hex: THREE.ColorRepresentation) {
      const c = new THREE.Color(hex);
      return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    }
    for (const hex of [path.reachable, rings.move, aoe.edge]) {
      expect(S4_PALETTE_SAKURA).toContain(hex);
      expect((luminance('#e5dac7') + 0.05) / (luminance(hex) + 0.05)).toBeGreaterThan(3);
    }
    expect(path.reachable).not.toBe(aoe.edge);
  });

  it('switches sRGB palette and tilt independently of the linear HDR outline', () => {
    const fx = new PaletteDitherEffect();
    const outline = new PixelOutlineEffect();
    const palette = fx.uniforms.get('uPalette');
    const ink = outline.uniforms.get('uOutlineColor')?.value as THREE.Color;
    fx.setPalette(S4_PALETTE_SAKURA, S4_PRESETS.sakura.tiltColor, 0.04);
    outline.setOutlineColor(S4_OUTLINE_COLOR_SAKURA);
    expect(palette?.value).toEqual(packPaletteUniform(S4_PALETTE_SAKURA));
    expect(fx.uniforms.get('uTiltColor')?.value.toArray()).toEqual(hexToRgb(S4_PRESETS.sakura.tiltColor));
    expect(fx.uniforms.get('uDitherParams')?.value.z).toBe(0.04);
    expect(ink.getHexString()).toBe('1e1c2e');
    expect(() => fx.setPalette([], '#ffffff')).toThrow(RangeError);
    fx.setPalette(S4_PALETTE_TWILIGHT, S4_OUTLINE_COLOR, 0.14);
    outline.setOutlineColor(S4_OUTLINE_COLOR);
    expect(palette?.value).toEqual(packPaletteUniform(S4_PALETTE));
    expect(ink.getHexString()).toBe('0e111c');
    fx.dispose();
    outline.dispose();
  });

  it('grades from the original albedo on every switch, including late arrivals', () => {
    const patcher = createS4MaterialHook();
    const stone = new THREE.MeshToonMaterial({ color: '#79482d' });
    patcher.hook('stone', stone);
    const moon = stone.color.clone();
    patcher.setPreset('sakura');
    expect(stone.color.r).toBeGreaterThan(moon.r);
    expect(stone.color.r).toBeGreaterThan(stone.color.b);
    const late = new THREE.MeshToonMaterial({ color: '#79482d' });
    patcher.hook('stone', late);
    expect(late.color).toEqual(stone.color);
    patcher.setPreset('twilight');
    expect(stone.color).toEqual(moon);
    expect(late.color).toEqual(moon);
    patcher.dispose();
    stone.dispose();
    late.dispose();
  });

  it('frames the courtyard with branching toon trees and leaves the center clear', () => {
    const grove = buildSakuraTrees({ w: 26, d: 22 });
    expect(grove.children).toHaveLength(6);
    for (const tree of grove.children) {
      expect(tree.position.distanceTo(new THREE.Vector3(13, 0, 11))).toBeGreaterThan(8);
      const branches = tree.getObjectByName('s4:sakura-branches') as THREE.InstancedMesh;
      const flowers = tree.getObjectByName('s4:sakura-blossoms') as THREE.InstancedMesh;
      expect(branches.count).toBeGreaterThan(6);
      expect(flowers.material).toBeInstanceOf(THREE.MeshToonMaterial);
      const ramp = (flowers.material as THREE.MeshToonMaterial).gradientMap as THREE.DataTexture;
      expect(ramp.image.width).toBe(4);
      const colors = new Set<string>();
      const color = new THREE.Color();
      for (let i = 0; i < flowers.count; i++) {
        flowers.getColorAt(i, color);
        colors.add(color.getHexString());
      }
      expect(colors).toEqual(new Set(['b85a7c', 'e088ab', 'f7bfd4', 'fff2f6']));
    }
    grove.dispose();
  });

  it('keeps blossoms in the 450p iso frame without blocking the center or the southern approach', () => {
    const grove = buildSakuraTrees();
    grove.updateMatrixWorld(true);
    const { free, tactical } = createS4CameraRigs(resolveS4Settings('high'))(mockViewHost(1600, 900) as never, {
      bounds: { minX: 0, maxX: 24, minZ: 0, maxZ: 24 },
      heightAt: () => 0,
      terrainAt: () => 0,
      map: {} as never,
    });
    const ray = new THREE.Raycaster();
    const direction = new THREE.Vector3();
    for (const z of [12, 20]) {
      free.focus({ x: 12, y: 0, z }, { instant: true });
      free.camera.updateMatrixWorld(true);
      free.camera.getWorldDirection(direction).negate();
      for (const x of [10, 12, 14]) {
        ray.set(new THREE.Vector3(x, 1, z), direction);
        expect(ray.intersectObject(grove)).toHaveLength(0);
      }
      const visible = grove.children.filter((tree) => {
        const p = tree.localToWorld(new THREE.Vector3(0, 3.6, 0)).project(free.camera);
        return Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
      });
      expect(visible.length).toBeGreaterThanOrEqual(2);
    }
    free.dispose();
    tactical?.dispose();
    grove.dispose();
  });

  it('advances petals via a single time uniform without jitter or depth outlines', () => {
    const petals = createSakuraPetals();
    const { geometry, material } = petals.mesh;
    const size = geometry.getAttribute('size');
    expect(size.count).toBeGreaterThanOrEqual(70);
    expect(size.count).toBeLessThanOrEqual(90);
    expect(Math.min(...size.array)).toBeGreaterThanOrEqual(0.14);
    expect(Math.max(...size.array)).toBeLessThanOrEqual(0.22);
    expect(material.depthWrite).toBe(false);
    const positions = geometry.getAttribute('position').array.slice();
    petals.update(0.02);
    petals.update(0.03, 540);
    expect(material.uniforms.uTime?.value).toBeCloseTo(0.05);
    expect(material.uniforms.uHeight?.value).toBe(540);
    expect(geometry.getAttribute('position').array).toEqual(positions);
    petals.dispose();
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
    expect(high.zoomRange).toEqual([2.2, 22.0]);
    expect(high.initialZoom).toBe(7.5);
    expect(high.tacticalZoom).toBe(12);
    expect(high.paletteDither.strength).toBe(0.72);
    expect(resolveS4Settings('high', { preset: 'sakura' }).paletteDither.strength).toBe(0.66);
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

    // Проверка расширенного диапазона зума [2.2, 22.0] и тактического [3.5, 26.0] без клиппинга.
    const settle = (rig: { update(dt: number): void }) => {
      for (let i = 0; i < 40; i++) rig.update(0.1);
    };
    rigs.free.zoom(40);
    settle(rigs.free);
    expect((rigs.free.camera as THREE.OrthographicCamera).top).toBeCloseTo(2.2, 3);
    rigs.free.zoom(-80);
    settle(rigs.free);
    expect((rigs.free.camera as THREE.OrthographicCamera).top).toBeCloseTo(22.0, 3);
    expect(rigs.free.camera.near).toBeLessThan(1);
    expect(rigs.free.camera.far).toBeGreaterThanOrEqual(400);

    if (rigs.tactical) {
      rigs.tactical.zoom(40);
      settle(rigs.tactical);
      expect((rigs.tactical.camera as THREE.OrthographicCamera).top).toBeCloseTo(3.5, 3);
      rigs.tactical.zoom(-80);
      settle(rigs.tactical);
      expect((rigs.tactical.camera as THREE.OrthographicCamera).top).toBeCloseTo(26.0, 3);
    }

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
    highPost.applyPreset(resolveS4Settings('high', { preset: 'sakura' }));
    expect(highPost.bloom?.intensity).toBeCloseTo(0.22);
    expect(highPost.bloom?.luminanceMaterial.threshold).toBeCloseTo(1.35);
    expect(vignette.darkness).toBe(0.04);
    expect(highPost.paletteDither?.uniforms.get('uPalette')?.value).toEqual(packPaletteUniform(S4_PALETTE_SAKURA));
    highPost.applyPreset(resolveS4Settings('high'));
    expect(highPost.bloom?.intensity).toBeCloseTo(0.28);
    expect(highPost.bloom?.luminanceMaterial.threshold).toBeCloseTo(1.2);
    expect(vignette.darkness).toBe(0.28);
    expect(added).toHaveLength(2);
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

    const scene = { three: { scene: threeScene }, root } as Scene3D;
    const fog = new THREE.FogExp2('#9b8794', 0.012);
    threeScene.fog = fog;
    retuneS4Lighting(scene, 'sakura');
    retuneS4Lighting(scene, 'sakura');
    expect(fog.density).toBeCloseTo(0.006);
    expect(fog.color.getHexString()).toBe(S4_LIGHTS_SAKURA.fog.slice(1));
    expect(sun.color.getHexString()).toBe(S4_LIGHTS_SAKURA.sun.slice(1));
    expect(sun.intensity).toBe(3.7);
    expect(fill.intensity).toBe(S4_LIGHTS_SAKURA.fillIntensity);
    expect(hemi.color.getHexString()).toBe(S4_LIGHTS_SAKURA.hemiSky.slice(1));
    expect(hemi.intensity).toBe(S4_LIGHTS_SAKURA.hemiIntensity);
    expect(sky.material.uniforms.top?.value.getHexString()).toBe(S4_LIGHTS_SAKURA.skyTop.slice(1));
    expect((threeScene.background as THREE.Color).getHexString()).toBe(S4_LIGHTS_SAKURA.background.slice(1));
    retuneS4Lighting(scene);
    expect(fog.density).toBeCloseTo(0.012);
    expect(fog.color.getHexString()).toBe('9b8794');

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

describe('S4 renderer preset lifecycle', () => {
  it('uses the URL unless overridden, switches in place and pauses hidden petals', async () => {
    const root = new THREE.Group();
    const setStyle = vi.fn();
    const scene = {
      root,
      three: {
        scene: new THREE.Scene(),
        renderer: { shadowMap: {} },
        size: { height: 900, pixelRatio: 0.5 },
        camera: new THREE.OrthographicCamera(),
      },
      overlay: { setStyle },
      presentApi: {},
      init: vi.fn(),
      dispose: vi.fn(),
    } as unknown as Scene3D;
    const factory = vi.spyOn(scene3d, 'createScene3D').mockReturnValue(scene);
    vi.stubGlobal('location', { search: '?preset=sakura' });
    try {
      const ctx = { quality: 'high', session: { map: { def: { size: { w: 24, d: 24 } } } } } as never;
      const explicit = createS4Renderer(ctx, { settings: { preset: 'twilight' } });
      expect(explicit.preset).toBe('twilight');
      explicit.dispose();
      const renderer = createS4Renderer(ctx);
      expect(renderer.preset).toBe('sakura');
      await renderer.init();
      const trees = root.getObjectByName('s4:sakura-trees');
      const petals = root.getObjectByName('s4:sakura-petals') as THREE.Points<
        THREE.BufferGeometry,
        THREE.ShaderMaterial
      >;
      expect(trees?.visible).toBe(true);
      const frame = factory.mock.calls.at(-1)?.[1].hooks?.frame;
      frame?.(0.1, scene);
      renderer.setPreset('twilight');
      expect(renderer.settings.preset).toBe('twilight');
      expect(setStyle).toHaveBeenLastCalledWith(S4_OVERLAY_STYLE);
      expect(trees?.visible).toBe(false);
      expect(petals.visible).toBe(false);
      frame?.(0.1, scene);
      expect(petals.material.uniforms.uTime?.value).toBeCloseTo(0.1);
      renderer.setPreset('sakura');
      expect(renderer.preset).toBe('sakura');
      expect(setStyle).toHaveBeenLastCalledWith(S4_OVERLAY_STYLE_SAKURA);
      expect(root.children).toHaveLength(2);
      expect(trees?.visible).toBe(true);
      expect(petals.visible).toBe(true);
      renderer.dispose();
      expect(root.children).toHaveLength(0);
    } finally {
      factory.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('skips sakura trees and petals on indoor arenas while keeping them on outdoor arenas', async () => {
    expect(isOutdoorMap({ lighting: { timeOfDay: 'day', mood: 'indoor-academy' }, brushes: [] })).toBe(false);
    expect(isOutdoorMap({ lighting: { timeOfDay: 'day', mood: 'indoor-throne' }, brushes: [] })).toBe(false);
    expect(isOutdoorMap({ lighting: { timeOfDay: 'day', mood: 'outdoor-countryside' }, brushes: [] })).toBe(true);
    expect(
      isOutdoorMap({
        lighting: { timeOfDay: 'day' },
        brushes: [
          {
            id: 'floor',
            kind: 'floor',
            min: { x: 0, y: 0, z: 0 },
            max: { x: 10, y: 0, z: 10 },
            material: 'm',
            tags: ['indoor'],
          },
        ],
      }),
    ).toBe(false);

    const root = new THREE.Group();
    const scene = {
      root,
      three: {
        scene: new THREE.Scene(),
        renderer: { shadowMap: {} },
        size: { height: 900, pixelRatio: 0.5 },
        camera: new THREE.OrthographicCamera(),
      },
      overlay: { setStyle: vi.fn() },
      presentApi: {},
      init: vi.fn(),
      dispose: vi.fn(),
    } as unknown as Scene3D;
    const factory = vi.spyOn(scene3d, 'createScene3D').mockReturnValue(scene);
    try {
      const indoorCtx = {
        quality: 'high',
        session: {
          map: {
            def: {
              id: 'academyHall',
              size: { w: 28, d: 28 },
              lighting: { timeOfDay: 'day', mood: 'indoor-academy' },
              brushes: [],
            },
          },
        },
      } as never;
      const renderer = createS4Renderer(indoorCtx, { settings: { preset: 'sakura' } });
      await renderer.init();
      expect(root.getObjectByName('s4:sakura-trees')).toBeUndefined();
      expect(root.getObjectByName('s4:sakura-petals')).toBeUndefined();
      renderer.dispose();
    } finally {
      factory.mockRestore();
    }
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
