import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { surfaceTile } from '../src/materials/detail';
import { createMaterialFactory, createToonRamp } from '../src/materials/palette';
import { cloneSurface, createSurfaceLibrary } from '../src/materials/surfaces';

function compile(mat: THREE.Material) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe('live surface materials', () => {
  it('reproduces periodic mipmapped pigment, relief and roughness across independent builds', () => {
    const a = surfaceTile('cloth');
    const b = surfaceTile('cloth');
    const grain = surfaceTile('wood');
    const data = (texture: THREE.DataTexture) => Buffer.from(texture.image.data as Uint8Array);
    expect(data(a).equals(data(b))).toBe(true);
    expect(data(a).equals(data(grain))).toBe(false);
    expect(a.image.width).toBe(256);
    expect(a.image.height).toBe(256);
    expect(a.wrapS).toBe(THREE.RepeatWrapping);
    expect(a.wrapT).toBe(THREE.RepeatWrapping);
    expect(a.generateMipmaps).toBe(true);
    expect(a.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    for (let channel = 0; channel < 4; channel++) {
      const values = new Set<number>();
      data(a).forEach((value, i) => {
        if (i % 4 === channel) values.add(value);
      });
      expect(values.size).toBeGreaterThan(16);
    }
    a.dispose();
    b.dispose();
    grain.dispose();
  });

  it('keeps terrain maps and fade clones live, and releases only library-owned textures', () => {
    const ramp = createToonRamp(4);
    const surfaces = createSurfaceLibrary('realism', ramp, true);
    const factory = createMaterialFactory('pbr', () => surfaces.apply);
    const maps = {
      albedo: new THREE.Texture(),
      normal: new THREE.Texture(),
      arm: new THREE.Texture(),
      scale: 2.45,
      strength: 0.32,
      normalStrength: 0.38,
    };
    factory.setTerrainDetail?.(maps);
    const mat = factory.get({ kind: 'stone' });
    const fade = cloneSurface(mat);
    fade.opacity = 0.36;
    fade.transparent = true;
    const key = mat.customProgramCacheKey();
    const { uniforms } = compile(mat);
    expect(uniforms.uDetailAlbedo?.value).toBe(maps.albedo);
    expect(uniforms.uDetailNormal?.value).toBe(maps.normal);
    expect(uniforms.uDetailArm?.value).toBe(maps.arm);
    const grain = uniforms.uSurface?.value as THREE.DataTexture;
    const brush = uniforms.uBrush?.value as THREE.DataTexture;
    const disposed = vi.fn(),
      foreign = vi.fn();
    for (const t of [grain, brush]) t.addEventListener('dispose', disposed);
    for (const t of [maps.albedo, maps.normal, maps.arm, ramp]) t.addEventListener('dispose', foreign);
    expect(compile(fade).uniforms.uSurface?.value).toBe(grain);
    const version = fade.version;
    surfaces.select('painterly');
    expect(uniforms.uLook?.value.toArray()).toEqual([0, 1, 0]);
    expect(fade.version).toBe(version);
    surfaces.select('classic');
    expect(fade.version).toBeGreaterThan(version);
    expect(fade.customProgramCacheKey()).not.toBe(key);
    expect(compile(fade).fragmentShader).toContain('#define USE_GRADIENTMAP');
    expect(compile(fade).uniforms.gradientMap?.value).toBe(ramp);
    surfaces.select('grimdark');
    expect(fade.opacity).toBe(0.36);
    expect(fade.customProgramCacheKey()).toBe(key);
    expect(compile(fade).uniforms.uLook?.value.toArray()).toEqual([1, 0, 0]);
    fade.dispose();
    const inactive = fade.version;
    surfaces.select('classic');
    expect(fade.version).toBe(inactive);
    factory.dispose();
    expect(disposed).not.toHaveBeenCalled();
    surfaces.dispose();
    expect(disposed).toHaveBeenCalledTimes(2);
    expect(foreign).not.toHaveBeenCalled();
    for (const t of [maps.albedo, maps.normal, maps.arm, ramp]) t.dispose();
  });

  it('does not bind triplanar textures on the software path', () => {
    const ramp = createToonRamp(4);
    const library = createSurfaceLibrary('painterly', ramp, false);
    const mat = new THREE.MeshStandardMaterial();
    library.apply('cloth', mat);
    const { uniforms, fragmentShader } = compile(mat);
    expect(uniforms.uSurface).toBeUndefined();
    expect(uniforms.uBrush).toBeUndefined();
    expect(fragmentShader).not.toContain('projectTile');
    expect(uniforms.uLook?.value.y).toBe(1);
    mat.dispose();
    library.dispose();
    ramp.dispose();
  });
});
