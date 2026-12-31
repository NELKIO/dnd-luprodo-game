import { describe, expect, it } from 'vitest';
import { isSoftwareWebGL } from '../src/bootstrap';

function context(renderer: string, unmasked?: string) {
  return {
    RENDERER: 0x1f01,
    getExtension: () => (unmasked === undefined ? null : { UNMASKED_RENDERER_WEBGL: 0x9246 }),
    getParameter: (key: number) => (key === 0x9246 ? unmasked : renderer),
  } as unknown as WebGL2RenderingContext;
}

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
