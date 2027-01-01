import type { ViewHost } from '@luprodo/render-core';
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
  resolveMoodProfile,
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
import { TeamInk } from '../src/teamInk';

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
    const settings = resolveS4Settings('high', { preset: 'sakura', visualStyle: 'classic' });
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
      expect(tree.userData.occluder).toBe(true);
      expect(tree.position.distanceTo(new THREE.Vector3(13, 0, 11))).toBeGreaterThan(8);
      const branches = tree.getObjectByName('s4:sakura-branches') as THREE.InstancedMesh;
      const flowers = tree.getObjectByName('s4:sakura-blossoms') as THREE.InstancedMesh;
      expect(branches.boundingBox?.isEmpty()).toBe(false);
      expect(flowers.boundingBox?.isEmpty()).toBe(false);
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
    const high = resolveS4Settings('high', { visualStyle: 'classic' });
    const low = resolveS4Settings('low', { visualStyle: 'classic' });
    expect(high.internalHeight).toBe(450);
    expect(low.internalHeight).toBe(360);
    expect(low.internalHeight).toBeLessThan(high.internalHeight);
    expect(high.pixelated).toBe(true);
    expect(high.multisampling).toBe(0);
    expect(high.rotateSpeedDeg).toBe(115);
    expect(high.yaw).toBeCloseTo(-Math.PI / 4, 6);
    expect('rotateStepDeg' in high).toBe(false);
    expect(high.zoomRange).toEqual([2.2, 56]);
    expect(high.initialZoom).toBe(21);
    expect(high.tacticalZoom).toBe(34);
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
    expect(high.antiFlicker.renderGridSnap).toBe(false);
    expect(S4_SHADOW_MAP_TYPE).toBe(THREE.PCFShadowMap);
  });

  it('stabilizes flickering lights, hides micro-decor, and snaps ortho camera to render pixel grid', () => {
    const root = new THREE.Group();
    const torch = new THREE.PointLight('#ff9944', 11.4);
    torch.name = 'torch:flame';
    torch.userData.base = 13;
    const defaultTorch = new THREE.PointLight('#ff9944', 6.2);
    defaultTorch.name = 'torch:flame';
    const candle = new THREE.PointLight('#ffaa55', 3.4);
    candle.name = 'atmo:candle-glow';
    const fxLight = new THREE.PointLight('#66aaff', 5.0);
    fxLight.name = 'fx-light-0';
    const miscLight = new THREE.PointLight('#ffffff', 2.5);
    miscLight.name = 'misc:lamp';
    const grass = new THREE.Mesh();
    grass.name = 'atmo:grass';
    const pebbles = new THREE.Mesh();
    pebbles.name = 'atmo:pebbles';
    const wall = new THREE.Mesh();
    wall.name = 'wall';
    root.add(torch, defaultTorch, candle, fxLight, miscLight, grass, pebbles, wall);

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
    expect(miscLight.intensity).toBe(2.5);
    expect(stableLightIntensity(fxLight)).toBeNull();
    expect(stableLightIntensity(miscLight)).toBeNull();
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

  it('builds Scene3DOptions using dynamic-perspective cameraRigs, internalHeight, pixelated, no multisampling', () => {
    const settings = resolveS4Settings('high', { visualStyle: 'classic' });
    const opts = buildScene3DOptions(settings);
    expect(opts.materialMode).toBe('pbr');
    expect(opts.internalHeight).toBe(settings.internalHeight);
    expect(opts.pixelated).toBe(true);
    expect(opts.multisampling).toBe(0);
    expect(opts.adaptiveResolution).toBe(false);
    expect(opts.highlightOutline).toBe(false);
    expect(opts.decorDensity).toBeGreaterThan(0);
    expect(opts.overlayStyle).toEqual(S4_OVERLAY_STYLE);
    expect(S4_OVERLAY_STYLE.pixelSnap).toBeGreaterThan(0);
    expect(S4_OVERLAY_STYLE.softness).toBe(0);
    expect(typeof opts.cameraRigs).toBe('function');
  });

  it.each([
    [390, 844],
    [375, 667],
  ])('keeps neighbouring creatures and feet above the dock on %ix%i', (width, height) => {
    const host = mockViewHost(width, height);
    const { free, tactical } = createS4CameraRigs(resolveS4Settings('high'))(host as never, {
      bounds: { minX: 0, maxX: 20, minZ: 0, maxZ: 20 },
      heightAt: () => 0,
      terrainAt: () => 0,
      map: {} as never,
    });
    expect.assert(tactical);
    for (const rig of [free, tactical]) {
      rig.activate();
      rig.focus({ x: 10, y: 0, z: 10 }, { instant: true });
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.camera.quaternion);
      for (const x of [-2.8, 0, 2.8])
        for (const y of [0, 1.9]) {
          const p = new THREE.Vector3(10, y, 10).addScaledVector(right, x).project(rig.camera);
          expect(Math.abs(p.x)).toBeLessThan(0.6);
          expect(p.y).toBeGreaterThan(-0.34);
          expect(p.y).toBeLessThan(0.6);
        }
      rig.dispose();
    }
  });

  it('sweeps the fixed lens from a shoulder shot to a high overview while tactical stays steep', () => {
    const settings = resolveS4Settings('high');
    const factory = createS4CameraRigs(settings);
    const host = mockViewHost(1920, 1080);
    const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
    const obstacles = vi.fn(() => 8);
    const rigs = factory(host as never, {
      bounds,
      heightAt: () => 0,
      terrainAt: obstacles,
      map: {} as never,
    });
    expect(obstacles).not.toHaveBeenCalled();
    expect(rigs.free.kind).toBe('orbit');
    const freeCam = rigs.free.camera as THREE.PerspectiveCamera;
    expect(freeCam.isPerspectiveCamera).toBe(true);
    expect(rigs.tactical?.kind).toBe('tactical');
    const tacCam = rigs.tactical?.camera as THREE.PerspectiveCamera | undefined;
    expect(tacCam?.isPerspectiveCamera).toBe(true);

    const settle = (rig: { update(dt: number): void }) => {
      for (let i = 0; i < 60; i++) rig.update(0.1);
    };
    const projection = vi.spyOn(freeCam, 'updateProjectionMatrix');

    rigs.free.focus({ x: 7.123, y: 0, z: 5.456 }, { instant: true });
    expect(rigs.free.getView().yaw).toBeCloseTo(settings.yaw, 5);
    expect(Number.isFinite(rigs.free.pitch)).toBe(true);
    const initLift = 1.42 * (1 - THREE.MathUtils.smoothstep(settings.initialZoom, 3, 29));
    const initialPitch = rigs.free.pitch;
    expect(freeCam.position.distanceTo(new THREE.Vector3(7.123, initLift, 5.456))).toBeCloseTo(settings.initialZoom, 3);
    expect(snapOrthoCameraToRenderGrid(freeCam, 450)).toBe(false);

    // Плавное свободное вращение на произвольный угол (без привязки к шагу 90°).
    const yawBefore = rigs.free.getView().yaw;
    rigs.free.rotate(37);
    settle(rigs.free);
    expect(Math.abs(rigs.free.getView().yaw - yawBefore)).toBeCloseTo(THREE.MathUtils.degToRad(37), 5);

    // A close shot frames the shoulders without changing the lens.
    rigs.free.zoom(40);
    settle(rigs.free);
    expect(freeCam.fov).toBe(40);
    expect(freeCam.position.distanceTo(new THREE.Vector3(7.123, 1.42, 5.456))).toBeCloseTo(2.2, 2);
    expect(rigs.free.pitch).toBeLessThan(0.12);
    const torsoNdc = new THREE.Vector3(7.123, 1.42, 5.456).project(freeCam);
    expect(Math.abs(torsoNdc.y)).toBeLessThan(0.05);

    rigs.free.zoom(-80);
    settle(rigs.free);
    expect(freeCam.fov).toBe(40);
    expect(freeCam.position.distanceTo(rigs.free.target)).toBeCloseTo(56, 2);
    expect(rigs.free.pitch).toBeGreaterThan(initialPitch + 0.4);
    expect(projection).not.toHaveBeenCalled();
    expect(freeCam.near).toBe(0.35);
    expect(freeCam.far).toBe(380);
    expect(buildScene3DOptions(resolveS4Settings('high'))).toMatchObject({
      maxPixelRatio: 1.5,
      maxRenderPixels: 2160 * 1215,
    });

    if (rigs.tactical && tacCam) {
      rigs.tactical.focus({ x: 7.123, y: 0, z: 5.456 }, { instant: true });
      rigs.tactical.zoom(40);
      settle(rigs.tactical);
      expect(tacCam.fov).toBe(40);
      expect(tacCam.position.distanceTo(new THREE.Vector3(7.123, 0.65, 5.456))).toBeCloseTo(2.2, 2);
      rigs.tactical.zoom(-80);
      settle(rigs.tactical);
      expect(tacCam.fov).toBe(40);
      expect(tacCam.position.distanceTo(rigs.tactical.target)).toBeCloseTo(56, 2);
    }

    rigs.free.dispose();
    rigs.tactical?.dispose();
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

    const highPost = installS4Post(composer, ctx, resolveS4Settings('high', { visualStyle: 'classic' }));
    expect(toneMapping.mode).toBe(ToneMappingMode.NEUTRAL);
    expect(highlightOutline.blurPass.enabled).toBe(false);
    expect(highlightHover.blurPass.enabled).toBe(false);
    expect(highlightOutline.multisampling).toBe(0);
    expect(added).toHaveLength(3);
    expect(added[0]?.index).toBe(1);
    expect(added[0]?.pass).toBeInstanceOf(EffectPass);
    expect(added[1]?.index).toBe(2);
    expect(added[1]?.pass).toBeInstanceOf(EffectPass);
    expect(added[2]?.index).toBeUndefined();
    expect(added[2]?.pass).toBeInstanceOf(EffectPass);
    expect(highPost.sanitize).not.toBeNull();
    expect(highPost.sanitizePass).toBe(added[0]?.pass);
    expect(highPost.hdrPass).toBe(added[1]?.pass);
    expect(highPost.bloom).not.toBeNull();
    expect(highPost.sanitize?.fragmentShader).toContain('s4SanitizeColor');
    expect(highPost.outline?.fragmentShader).toContain('s4SanitizeColor');
    expect(highPost.paletteDither?.fragmentShader).toContain('s4SanitizeColor');
    highPost.applyPreset(resolveS4Settings('high', { preset: 'sakura', visualStyle: 'classic' }));
    expect(highPost.bloom?.intensity).toBeCloseTo(0.22);
    expect(highPost.bloom?.luminanceMaterial.threshold).toBeCloseTo(1.35);
    expect(vignette.darkness).toBe(0.04);
    expect(highPost.paletteDither?.uniforms.get('uPalette')?.value).toEqual(packPaletteUniform(S4_PALETTE_SAKURA));
    highPost.applyPreset(resolveS4Settings('high', { visualStyle: 'classic' }));
    expect(highPost.bloom?.intensity).toBeCloseTo(0.28);
    expect(highPost.bloom?.luminanceMaterial.threshold).toBeCloseTo(1.2);
    expect(vignette.darkness).toBe(0.16);
    expect(added).toHaveLength(3);
    highPost.dispose();

    const addedLow: Array<{ pass: unknown; index: number | undefined }> = [];
    const composerLow = {
      addPass: vi.fn((pass: unknown, index?: number) => {
        addedLow.push({ pass, index });
      }),
    } as unknown as EffectComposer;
    const lowPost = installS4Post(composerLow, ctx, resolveS4Settings('low'));
    expect(lowPost.bloom).toBeNull();
    expect(lowPost.sanitize).not.toBeNull();
    expect(addedLow).toHaveLength(3);
    lowPost.dispose();
  });

  it('installs TeamInk post-dither with crisp red enemy / blue ally outlines and restores materials', () => {
    const cam = new THREE.PerspectiveCamera(32, 16 / 9, 0.8, 400);
    const added: Array<{ pass: unknown; index: number | undefined }> = [];
    const composer = {
      addPass: vi.fn((pass: unknown, index?: number) => {
        added.push({ pass, index });
      }),
    } as unknown as EffectComposer;

    let intentListener: ((intent: { t: string; entity?: string }) => void) | undefined;
    const unsubscribe = vi.fn();
    let inspected: string | undefined = 'ally1';
    const hovered: { entity?: string } | undefined = undefined;

    const allyBody = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshToonMaterial({ color: '#3366cc' }));
    const allyWeapon = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 1, 0.2),
      new THREE.MeshToonMaterial({ color: '#dddddd' }),
    );
    const enemyBody = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshToonMaterial({ color: '#cc3344' }));
    const deadBody = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshToonMaterial({ color: '#555555' }));
    const origAllyMat = allyBody.material;
    const origWeaponMat = allyWeapon.material;
    const origEnemyMat = enemyBody.material;
    const origDeadMat = deadBody.material;

    const allyRoot = new THREE.Group();
    const enemyRoot = new THREE.Group();
    const deadRoot = new THREE.Group();
    const entities = {
      ally1: { faction: 'party' as const },
      enemy1: { faction: 'hostile' as const, statuses: [] as { statusId: string }[] },
      dead1: { faction: 'hostile' as const },
    };
    const views: Record<string, { root: THREE.Group; animator: { baseState: string }; meshes: THREE.Mesh[] }> = {
      ally1: { root: allyRoot, animator: { baseState: 'idle' }, meshes: [allyBody, allyWeapon] },
      enemy1: { root: enemyRoot, animator: { baseState: 'idle' }, meshes: [enemyBody] },
      dead1: { root: deadRoot, animator: { baseState: 'dead' }, meshes: [deadBody] },
    };
    const source = {
      session: {
        input: {
          onIntent: (fn: (intent: { t: string; entity?: string }) => void) => {
            intentListener = fn;
            return unsubscribe;
          },
          snapshot: () => ({ inspected, hover: hovered }),
        },
        getState: () => ({ entities }),
      },
      entity: (id: string) => views[id],
    } as never;

    const ctx = {
      camera: cam,
      highlightOutline: null,
      highlightHover: null,
      toneMapping: { mode: ToneMappingMode.AGX },
      vignette: { offset: 0.28, darkness: 0.42 },
    } as unknown as PostprocessContext;

    const post = installS4Post(composer, ctx, resolveS4Settings('high', { visualStyle: 'classic' }), source);
    expect(post.teamInk).toBeInstanceOf(TeamInk);
    expect(post.teamInk?.inputColorSpace).toBe(THREE.SRGBColorSpace);
    const shader = post.teamInk?.fragmentShader ?? '';
    expect(shader).toContain('vec3(1.,.105,.18)'); // enemy red
    expect(shader).toContain('vec3(.075,.43,1.)'); // ally blue
    expect(shader).toContain('vec3(.97,.68,.23)'); // neutral amber
    const ditherPass = added.find((a) => a.index === undefined)?.pass as EffectPass;
    expect(ditherPass).toBeInstanceOf(EffectPass);

    const seenMaterials = new Map<THREE.Mesh, THREE.Color>();
    let activeTarget: unknown = null;
    const prevTarget = { id: 'prev' } as unknown as THREE.WebGLRenderTarget;
    const fakeRenderer = {
      getRenderTarget: () => activeTarget,
      setRenderTarget: vi.fn((t: unknown) => {
        activeTarget = t;
      }),
      getClearColor: vi.fn((out: THREE.Color) => out.set('#112233')),
      getClearAlpha: vi.fn(() => 0.75),
      setClearColor: vi.fn(),
      autoClear: true,
      clear: vi.fn(),
      render: vi.fn((scene: THREE.Scene) => {
        for (const child of scene.children) {
          const m = child as THREE.Mesh;
          seenMaterials.set(m, (m.material as THREE.MeshBasicMaterial).color.clone());
        }
      }),
    } as unknown as THREE.WebGLRenderer;
    activeTarget = prevTarget;

    intentListener?.({ t: 'focus', entity: 'enemy1' });
    inspected = 'ally1';
    post.teamInk?.update(fakeRenderer, prevTarget, 0.016);

    // В проход попали живые меши (включая оружие союзника), но не мёртвый персонаж.
    expect(seenMaterials.has(allyBody)).toBe(true);
    expect(seenMaterials.has(allyWeapon)).toBe(true);
    expect(seenMaterials.has(enemyBody)).toBe(true);
    expect(seenMaterials.has(deadBody)).toBe(false);

    // Проверка кодирования фракции (R) и фокуса/подсветки (G).
    expect(seenMaterials.get(allyBody)?.r).toBeCloseTo(2 / 3, 5);
    expect(seenMaterials.get(allyBody)?.g).toBeCloseTo(1, 5);
    expect(seenMaterials.get(allyWeapon)?.r).toBeCloseTo(2 / 3, 5);
    expect(seenMaterials.get(enemyBody)?.r).toBeCloseTo(1, 5);
    expect(seenMaterials.get(enemyBody)?.g).toBeCloseTo(1, 5);

    allyWeapon.visible = false;
    for (const statusId of [
      'invisible',
      'greaterInvisibility',
      'hidden',
      'vanished',
      'banished',
      'maze',
      'misled',
      'psychicVeil',
      'mistyEscapeVeil',
    ]) {
      entities.enemy1.statuses = [{ statusId }];
      seenMaterials.clear();
      post.teamInk?.update(fakeRenderer, prevTarget, 0.016);
      expect([...seenMaterials.keys()], statusId).toEqual([allyBody]);
    }
    const hiddenParent = new THREE.Group();
    hiddenParent.visible = false;
    hiddenParent.add(allyWeapon);
    allyWeapon.visible = true;
    seenMaterials.clear();
    post.teamInk?.update(fakeRenderer, prevTarget, 0.016);
    expect([...seenMaterials.keys()]).toEqual([allyBody]);
    expect(post.teamInk?.mask.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    expect(shader).toContain('readDepth(p)');
    expect(post.teamInk?.getAttributes()).toBe(post.paletteDither?.getAttributes());
    // Исходные материалы и рендер-таргет восстановлены без утечки.
    expect(allyBody.material).toBe(origAllyMat);
    expect(allyWeapon.material).toBe(origWeaponMat);
    expect(enemyBody.material).toBe(origEnemyMat);
    expect(deadBody.material).toBe(origDeadMat);
    expect(activeTarget).toBe(prevTarget);
    expect(fakeRenderer.autoClear).toBe(true);

    post.teamInk?.dispose();
    expect(unsubscribe).toHaveBeenCalledOnce();
    post.dispose();
    for (const m of [allyBody, allyWeapon, enemyBody, deadBody]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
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
    expect(sun.intensity).toBe(S4_LIGHTS_SAKURA.sunIntensity);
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
  it('switches Living 3D and ominous daylight live, without leaking the moonlit grade into day', () => {
    const root = new THREE.Group(),
      lights = new THREE.Group();
    lights.name = 'lights';
    const sun = new THREE.DirectionalLight(),
      hemi = new THREE.HemisphereLight();
    lights.add(sun, hemi);
    root.add(lights);
    const world = new THREE.Scene();
    world.fog = new THREE.FogExp2('grey', 0.0016);
    const renderer = { toneMappingExposure: 1 };
    const scene = { root, three: { scene: world, renderer } } as unknown as Scene3D;
    const toneMapping = { mode: ToneMappingMode.NEUTRAL };
    const passes: EffectPass[] = [];
    const settings = resolveS4Settings('high');
    expect(settings.visualStyle).toBe('realism');
    const post = installS4Post(
      { addPass: (p: EffectPass) => passes.push(p) } as unknown as EffectComposer,
      { camera: new THREE.PerspectiveCamera(), toneMapping, vignette: {} } as unknown as PostprocessContext,
      settings,
    );
    const material = new THREE.MeshStandardMaterial();
    const hook = createS4MaterialHook(4, 'twilight', 'realism', () => false);
    hook.hook('ground', material);
    const optics = post.contact?.uniforms.get('uOptics')?.value as THREE.Vector4;
    for (const mood of ['auto', 'ominous', 'auto'] as const) {
      const apply = (preset: 'sakura' | 'twilight') => {
        const profile = resolveMoodProfile(preset, undefined, mood);
        hook.setPreset(preset, profile);
        post.applyPreset(resolveS4Settings('high', { preset, profile }));
        retuneS4Lighting(scene, preset, 'realism', false, profile);
      };
      apply('twilight');
      expect(toneMapping.mode).toBe(ToneMappingMode.ACES_FILMIC);
      expect(optics.z).toBe(1);
      expect(optics.x).toBeGreaterThan(2.6);
      expect(sun.color.b).toBeGreaterThan(sun.color.r);
      const moon = sun.intensity,
        fog = world.fog.density,
        exposure = renderer.toneMappingExposure;
      const nightColor = material.color.clone(),
        nightGrade = optics.clone();
      if (mood === 'ominous') {
        expect([moon, fog, exposure]).toEqual([2.45, 0.019, 0.95]);
        expect(optics.toArray()).toEqual([2.9, 0.98, 1, 0]);
      }
      apply('sakura');
      expect(optics.z).toBe(0);
      expect(optics.x).toBeLessThan(nightGrade.x);
      expect(sun.color.r).toBeGreaterThan(sun.color.b);
      expect(sun.intensity).toBeGreaterThan(moon + 1);
      expect(hemi.intensity).toBeGreaterThan(1);
      expect(world.fog.density).toBeLessThan(fog);
      expect(renderer.toneMappingExposure).toBeGreaterThan(exposure);
      expect(material.color.r).toBeGreaterThan(nightColor.r);
      expect(toneMapping.mode).toBe(ToneMappingMode.NEUTRAL);
      apply('twilight');
      expect(optics).toEqual(nightGrade);
      expect(material.color).toEqual(nightColor);
    }
    hook.dispose();
    material.dispose();
    post.dispose();
    for (const p of passes) p.dispose();
  });
  it('resolves all three graphics modes, switches live without new passes and releases owned resources', async () => {
    const root = new THREE.Group();
    const lights = new THREE.Group();
    lights.name = 'lights';
    const sun = new THREE.DirectionalLight();
    lights.add(sun);
    root.add(lights);
    const setRenderProfile = vi.fn();
    const unsubscribe = vi.fn();
    const passes: EffectPass[] = [];
    const camera = new THREE.PerspectiveCamera();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const warmupMaterials = vi.fn(() => gate);
    const start = vi.fn();
    const scene = {
      root,
      start,
      warmupMaterials,
      three: { scene: new THREE.Scene(), renderer: { shadowMap: {} }, camera },
      setRenderProfile,
      presentApi: {},
      init: vi.fn(),
      dispose: () => {
        for (const p of passes) p.dispose();
      },
    } as unknown as Scene3D;
    const factory = vi.spyOn(scene3d, 'createScene3D').mockReturnValue(scene);
    vi.stubGlobal('localStorage', { getItem: () => 'monolith' });
    vi.stubGlobal('location', { search: '?style=ink' });
    try {
      const ctx = {
        quality: 'high',
        session: { map: { def: { size: { w: 24, d: 24 } } }, input: { onIntent: () => unsubscribe } },
      } as never;
      const explicit = createS4Renderer(ctx, { visualStyle: 'classic' });
      expect(explicit.visualStyle).toBe('classic');
      explicit.dispose();
      const fromQuery = createS4Renderer(ctx);
      expect(fromQuery.visualStyle).toBe('realism');
      fromQuery.dispose();
      vi.stubGlobal('location', { search: '?style=not-valid' });
      const renderer = createS4Renderer(ctx);
      expect(renderer.visualStyle).toBe('realism');
      const hooks = factory.mock.calls.at(-1)?.[1].hooks;
      const metal = new THREE.MeshStandardMaterial();
      const toon = new THREE.MeshToonMaterial();
      hooks?.material?.('metal', metal);
      hooks?.material?.('metal', toon);
      hooks?.postprocess?.(
        { addPass: (pass: EffectPass) => passes.push(pass) } as unknown as EffectComposer,
        { camera, toneMapping: {}, vignette: {} } as unknown as PostprocessContext,
      );
      const init = renderer.init();
      await Promise.resolve();
      expect(factory.mock.calls.at(-1)?.[1].autoStart).toBe(false);
      expect(warmupMaterials).toHaveBeenCalledOnce();
      expect(start).not.toHaveBeenCalled();
      release();
      await init;
      expect(start).toHaveBeenCalledOnce();
      const post = renderer.post;
      const mask = post?.teamInk?.mask;
      const released = vi.fn();
      mask?.addEventListener('dispose', released);
      const ramps = new Set<THREE.Texture>();
      const colors = new Set<string>();
      for (const style of ['classic', 'realism', 'diorama', 'classic'] as const) {
        renderer.setVisualStyle(style);
        const s = renderer.settings;
        expect(renderer.visualStyle).toBe(style);
        expect(setRenderProfile).toHaveBeenLastCalledWith(s);
        const pixel = style === 'classic';
        expect(s.pixelated).toBe(pixel);
        expect(s.internalHeight).toBe(pixel ? 450 : undefined);
        expect(s.multisampling).toBe(pixel ? 0 : 2);
        expect(s.paletteDither.enabled).toBe(pixel);
        expect(post?.paletteDither?.uniforms.get('uDitherParams')?.value.w).toBe(Number(pixel));
        expect(post?.outline?.uniforms.get('uOutlineParams')?.value.z).toBe(s.outline.silhouetteStrength);
        expect(post?.bloom?.intensity).toBeCloseTo(s.bloom.intensity);
        expect(post?.teamInk?.mask).toBe(mask);
        expect(toon.gradientMap?.image.width).toBe(4);
        if (toon.gradientMap) ramps.add(toon.gradientMap);
        expect(metal.metalness).toBeCloseTo(0.86);
        expect(metal.roughness).toBeCloseTo(0.255);
        expect(post?.outline?.uniforms.get('uOutlineStyle')?.value.y).toBe(Number(pixel));
        expect(post?.teamInk?.enabled).toBe(pixel);
        expect(post?.ditherPass?.enabled).toBe(pixel);
        expect(post?.ditherPass?.renderToScreen).toBe(pixel);
        if (!pixel) {
          post?.teamInk?.setSize(2160, 1215);
          expect(mask?.width).toBe(1);
          expect(mask?.height).toBe(1);
        }
        expect(post?.macro?.active.value).toBe(Number(style === 'diorama'));
        expect(post?.contact?.uniforms.get('uOptics')?.value.x > 0).toBe(!pixel);
        expect(buildScene3DOptions(s).overlayStyle?.pixelSnap).toBe(pixel ? 0.125 : 0);
        expect((buildScene3DOptions(s).overlayStyle?.softness ?? 0) > 0).toBe(!pixel);
        if (style === 'realism') expect(scene.three.scene.environmentIntensity).toBe(0.43);
        if (style === 'realism') expect(s.bloom).toMatchObject({ intensity: 0.49, threshold: 0.98 });
        colors.add(sun.color.getHexString());
      }
      expect(colors.size).toBe(3);
      expect(passes).toHaveLength(3);
      expect(ramps.size).toBe(1); // Only classic allocates a ramp, shared across every switch.
      const releaseRamp = vi.fn();
      for (const ramp of ramps) ramp.addEventListener('dispose', releaseRamp);
      renderer.dispose();
      renderer.dispose();
      expect(releaseRamp).toHaveBeenCalledOnce();
      toon.dispose();
      expect(released).toHaveBeenCalledOnce();
      expect(unsubscribe).toHaveBeenCalledOnce();
      metal.dispose();
    } finally {
      factory.mockRestore();
      vi.unstubAllGlobals();
    }
  });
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
      setNpcSpeed: vi.fn(),
      dispose: vi.fn(),
    } as unknown as Scene3D;
    const factory = vi.spyOn(scene3d, 'createScene3D').mockReturnValue(scene);
    vi.stubGlobal('location', { search: '?preset=sakura' });
    try {
      const ctx = { quality: 'high', session: { map: { def: { size: { w: 24, d: 24 } } } } } as never;
      const explicit = createS4Renderer(ctx, { settings: { preset: 'twilight' } });
      expect(explicit.preset).toBe('twilight');
      explicit.dispose();
      const renderer = createS4Renderer(ctx, { visualStyle: 'classic' });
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
      renderer.setNpcSpeed(2);
      expect(scene.setNpcSpeed).toHaveBeenCalledWith(2);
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
      setNpcSpeed: vi.fn(),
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
              size: { w: 38, d: 36 },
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

  it('quantizes Kairen and Siren golden hair shades to rich gold palette entries in both sakura and twilight', () => {
    const sakuraGolds = new Set(['#fae078', '#f2d28b', '#eb9b38', '#c49654']);
    const twilightGolds = new Set(['#f5c678', '#dfcaa0', '#d97f34', '#b69d72']);
    for (const hex of ['#f2c850', '#ecba40']) {
      expect(sakuraGolds.has(nearestPaletteColor(hexToRgb(hex), S4_PALETTE_SAKURA).hex), `${hex}@sakura`).toBe(true);
      expect(twilightGolds.has(nearestPaletteColor(hexToRgb(hex), S4_PALETTE_TWILIGHT).hex), `${hex}@twilight`).toBe(
        true,
      );
    }
  });

  it('uses muted natural greens, calmer sakura lights, lower fog density, and respects map timeOfDay', () => {
    expect(S4_PALETTE_SAKURA).toEqual(expect.arrayContaining(['#223f32', '#3e6348', '#638458', '#9eb078']));
    for (const acid of ['#1f4f38', '#377a4d', '#62ad64', '#a2d47e']) {
      expect(S4_PALETTE_SAKURA).not.toContain(acid);
    }
    expect(S4_LIGHTS_SAKURA.sunIntensity).toBeCloseTo(2.8, 5);
    expect(S4_LIGHTS_SAKURA.hemiIntensity).toBeCloseTo(1.25, 5);
    expect(S4_LIGHTS_SAKURA.fillIntensity).toBeCloseTo(0.45, 5);
    const opts = buildScene3DOptions(resolveS4Settings('high'));
    expect(opts.fogDensity).toBeLessThanOrEqual(0.002);
    expect(opts.fogDensity).toBeGreaterThanOrEqual(0.0012);

    // Meadow and foliage grades stay natural (no neon lime blow-out).
    const patcher = createS4MaterialHook(4, 'sakura');
    const meadow = new THREE.MeshToonMaterial({ color: '#7c8d5e' });
    const foliage = new THREE.MeshToonMaterial({ color: '#5c8444' });
    patcher.hook('meadow', meadow);
    patcher.hook('foliage', foliage);
    expect(nearestPaletteColor([meadow.color.r, meadow.color.g, meadow.color.b], S4_PALETTE_SAKURA).hex).not.toBe(
      '#a2d47e',
    );
    expect(nearestPaletteColor([foliage.color.r, foliage.color.g, foliage.color.b], S4_PALETTE_SAKURA).hex).not.toBe(
      '#a2d47e',
    );
    patcher.dispose();
    meadow.dispose();
    foliage.dispose();

    // Trial courtyard trees stay clear of the south gate (14.5..17.5, 3.25) so crowns never pierce the starting view.
    const grove = buildSakuraTrees({ w: 32, d: 32 });
    const gate = new THREE.Vector3(16, 0, 3.25);
    for (const tree of grove.children) {
      expect(tree.position.distanceTo(gate)).toBeGreaterThan(6.5);
    }
    grove.dispose();

    // Default preset respects lighting.timeOfDay: dusk caravanAmbush -> twilight, daytime provincialRoad -> sakura.
    const scene = {
      root: new THREE.Group(),
      three: {
        scene: new THREE.Scene(),
        renderer: { shadowMap: {} },
        size: { height: 900, pixelRatio: 0.5 },
        camera: new THREE.OrthographicCamera(),
      },
      overlay: { setStyle: vi.fn() },
      presentApi: {},
      init: vi.fn(),
      setNpcSpeed: vi.fn(),
      dispose: vi.fn(),
    } as unknown as Scene3D;
    const factory = vi.spyOn(scene3d, 'createScene3D').mockReturnValue(scene);
    try {
      const duskCaravan = createS4Renderer({
        quality: 'high',
        session: { map: { def: { id: 'caravanAmbush', size: { w: 44, d: 36 }, lighting: { timeOfDay: 'dusk' } } } },
      } as never);
      expect(duskCaravan.preset).toBe('twilight');
      duskCaravan.dispose();

      const explicitSakuraCaravan = createS4Renderer(
        {
          quality: 'high',
          session: { map: { def: { id: 'caravanAmbush', size: { w: 44, d: 36 }, lighting: { timeOfDay: 'dusk' } } } },
        } as never,
        { settings: { preset: 'sakura' } },
      );
      expect(explicitSakuraCaravan.preset).toBe('sakura');
      explicitSakuraCaravan.dispose();

      const dayRoad = createS4Renderer({
        quality: 'high',
        session: { map: { def: { id: 'provincialRoad', size: { w: 44, d: 36 }, lighting: { timeOfDay: 'day' } } } },
      } as never);
      expect(dayRoad.preset).toBe('sakura');
      dayRoad.dispose();

      const courtyard = createS4Renderer({
        quality: 'high',
        session: { map: { def: { id: 'trialCourtyard', size: { w: 32, d: 32 }, lighting: { timeOfDay: 'dusk' } } } },
      } as never);
      expect(courtyard.preset).toBe('sakura');
      courtyard.dispose();
    } finally {
      factory.mockRestore();
    }
  });
});
