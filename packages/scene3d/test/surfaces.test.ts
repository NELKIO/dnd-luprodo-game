import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { surfaceTile } from '../src/materials/detail';
import { createMaterialFactory, createToonRamp } from '../src/materials/palette';
import { cloneSurface, createSurfaceLibrary } from '../src/materials/surfaces';

const paint = { wetness: 0, gouache: 1, rim: [0.82, 0.44, 0.13] } as const;
const wet = { wetness: 1, gouache: 0, rim: [0.24, 0.34, 0.54] } as const;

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
    expect(a).toBe(b);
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
    surfaces.select('realism', ramp, paint);
    expect(uniforms.uLook?.value.toArray()).toEqual([0, 1, 0]);
    expect(fade.version).toBe(version);
    surfaces.select('classic');
    expect(fade.version).toBeGreaterThan(version);
    expect(fade.customProgramCacheKey()).not.toBe(key);
    expect(compile(fade).fragmentShader).toContain('#define USE_GRADIENTMAP');
    expect(compile(fade).uniforms.gradientMap?.value).toBe(ramp);
    surfaces.select('realism', ramp, wet);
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
    expect(disposed).not.toHaveBeenCalled();
    expect(surfaceTile('stone')).toBe(grain);
    for (const t of [grain, brush]) t.removeEventListener('dispose', disposed);
    expect(foreign).not.toHaveBeenCalled();
    for (const t of [maps.albedo, maps.normal, maps.arm, ramp]) t.dispose();
  });

  it('changes the flagship brush, rim and wetness in place on both material budgets', () => {
    for (const high of [true, false]) {
      const ramp = createToonRamp(4);
      const surfaces = createSurfaceLibrary('realism', ramp, high, { ...paint, gouache: 0.66 });
      const stone = new THREE.MeshStandardMaterial(),
        armour = new THREE.MeshStandardMaterial({ metalness: 0.6 });
      surfaces.apply('stone', stone);
      surfaces.apply('character', armour);
      const fade = cloneSurface(stone);
      const version = stone.version;
      const { uniforms } = compile(fade);
      const hero = compile(armour).uniforms;
      const look = uniforms.uLook?.value as THREE.Vector3;
      const rim = hero.uRim?.value as THREE.Vector3;
      expect(hero.uLook).toBe(uniforms.uLook);
      expect(hero.uSubject?.value).toBe(1);
      expect(uniforms.uSubject?.value).toBe(0);
      expect(uniforms.uMasonry?.value).toBe(1);
      expect(look.x).toBe(0);
      expect(look.y).toBeGreaterThan(0.5);
      expect(look.y).toBeLessThan(1);
      expect(rim.x).toBeGreaterThan(rim.z);
      surfaces.select('realism', ramp, wet);
      expect(look.x).toBeGreaterThan(0.9);
      expect(look.y).toBe(0);
      expect(rim.z).toBeGreaterThan(rim.x);
      surfaces.select('diorama', ramp, wet);
      expect(look.x).toBeGreaterThan(0.5);
      expect(look.x).toBeLessThan(1);
      surfaces.select('realism', ramp, wet);
      expect(look.x).toBe(1);
      surfaces.select('realism', ramp, { ...paint, gouache: 0.14 });
      expect(rim.x).toBeGreaterThan(rim.z);
      expect(look.y).toBeLessThan(0.2);
      expect(armour.roughness).toBeLessThan(0.3);
      expect(stone.version).toBe(version);
      for (const m of [stone, armour, fade]) m.dispose();
      surfaces.dispose();
      ramp.dispose();
    }
  });

  it('does not bind triplanar textures on the software path', () => {
    const ramp = createToonRamp(4);
    const library = createSurfaceLibrary('realism', ramp, false, paint);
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
