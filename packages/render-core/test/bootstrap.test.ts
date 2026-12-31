import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeObject3D, isSoftwareWebGL } from '../src/bootstrap';

function context(renderer: string, unmasked?: string) {
  return {
    RENDERER: 0x1f01,
    getExtension: () => (unmasked === undefined ? null : { UNMASKED_RENDERER_WEBGL: 0x9246 }),
    getParameter: (key: number) => (key === 0x9246 ? unmasked : renderer),
  } as unknown as WebGL2RenderingContext;
}

it('releases light shadow targets only once across overlapping subtrees', () => {
  const sun = new THREE.DirectionalLight();
  const dispose = vi.spyOn(sun.shadow, 'dispose');
  const seen = new Set<object>();
  disposeObject3D(new THREE.Group().add(sun), seen);
  disposeObject3D(sun, seen);
  expect(dispose).toHaveBeenCalledOnce();
});

describe('WebGL backend detection', () => {
  it.each([
    'ANGLE (Vulkan, SwiftShader Device)',
    'llvmpipe (LLVM)',
    'softpipe',
    'Mesa OffScreen',
    'Microsoft Basic Render Driver',
  ])('detects %s with or without debug renderer info', (name) => {
    expect(isSoftwareWebGL(context('WebGL', name))).toBe(true);
    expect(isSoftwareWebGL(context(name))).toBe(true);
    expect(isSoftwareWebGL(context(name, ''))).toBe(true);
  });
  it.each(['WebGL', 'ANGLE (Apple, Apple M1 Pro, Metal)', 'Mesa Intel(R) UHD Graphics', 'AMD Radeon RX 7900'])(
    'keeps native quality for %s',
    (name) => {
      expect(isSoftwareWebGL(context(name))).toBe(false);
      expect(isSoftwareWebGL(context('WebGL', name))).toBe(false);
    },
  );
});
