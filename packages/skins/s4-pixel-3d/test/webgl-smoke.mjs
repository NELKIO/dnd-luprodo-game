/** Run with `node packages/skins/s4-pixel-3d/test/webgl-smoke.mjs` from workspace root.
 * Bundle in memory, use shipped assets and exercise a real WebGL2 context without a dev server. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const { rolldown } = await import(
  require.resolve('rolldown', { paths: [require.resolve('vite', { paths: ['./apps/web'] })] })
);
const build = await rolldown({
  input: ['packages/skins/s4-pixel-3d/src/renderer.ts', 'packages/game/src/index.ts'],
  platform: 'browser',
  preserveEntrySignatures: 'strict',
});
const { output } = await build.generate({ format: 'esm' });
await build.close();
const scripts = new Map(output.map((chunk) => [`/${chunk.fileName}`, chunk.code]));
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  // Preserve the full native/MSAA lifecycle check even on SwiftShader. Also exercise
  // the actual software backend and an explicit low setting with a masked renderer.
  for (const profile of ['native', 'detected', 'low']) {
    const page = await browser.newPage({ viewport: { width: 720, height: 720 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'warning') console.warn(profile, message.text());
      if (message.type() === 'error' || message.text().includes('INVALID_')) errors.push(message.text());
    });
    await page.route('http://scene.test/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<body style="margin:0"><main style="height:100vh"></main></body>',
        });
      if (scripts.has(path)) return route.fulfill({ contentType: 'text/javascript', body: scripts.get(path) });
      if (path.startsWith('/assets/')) return route.fulfill({ path: `apps/web/public${path}` });
      return route.abort();
    });
    await page.goto('http://scene.test/');
    const { cycles: result, software } = await page.evaluate(async (profile) => {
      const { createS4Renderer } = await import('/renderer.js');
      const { createMockSession } = await import('/index.js');
      const session = createMockSession('combat');
      // Begin after Three creates its context-owned scratch framebuffers,
      // before init allocates the shadow and composer render targets.
      const proto = WebGL2RenderingContext.prototype;
      const getParameter = proto.getParameter;
      if (profile !== 'detected') {
        proto.getParameter = function (p) {
          if (p === 0x9246 || p === this.RENDERER) return 'WebGL Renderer';
          return getParameter.call(this, p);
        };
      }
      const renderer = createS4Renderer(
        {
          session,
          container: document.querySelector('main'),
          quality: profile === 'low' ? 'low' : 'high',
          assetsBase: '/assets',
        },
        { autoStart: false },
      );
      proto.getParameter = getParameter;
      const resources = new Set();
      for (const kind of ['Framebuffer', 'Renderbuffer']) {
        const create = proto[`create${kind}`];
        const release = proto[`delete${kind}`];
        proto[`create${kind}`] = function () {
          const obj = create.call(this);
          resources.add(obj);
          return obj;
        };
        proto[`delete${kind}`] = function (obj) {
          resources.delete(obj);
          release.call(this, obj);
        };
      }
      await renderer.init();
      const { loop, three, composer } = renderer.scene3d;
      const gl = three.renderer.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const software = /swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render/i.test(
        gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      );
      const low = profile === 'low' || (profile === 'detected' && software);
      if (renderer.scene3d.options.maxFps !== (low ? 30 : 0)) throw Error('Wrong frame limit');
      const cycles = [];
      let now = 0;
      for (let cycle = 0; cycle < 3; cycle++) {
        const samples = [];
        for (const style of ['astral', 'ink', 'monolith', 'hd2d', 'classic']) {
          renderer.setVisualStyle(style);
          if (!!renderer.post.bloom === low || renderer.settings.bloom.enabled === low)
            throw Error(`Wrong bloom budget: ${style}`);
          now += 16;
          loop.tick(now);
          gl.finish();
          samples.push([
            renderer.visualStyle,
            three.canvas.height,
            composer.multisampling,
            gl.getError(),
            three.renderer.info.memory.textures,
            three.renderer.info.programs.length,
            resources.size,
          ]);
        }
        cycles.push(samples);
      }
      renderer.dispose();
      if (resources.size) throw Error(`Unreleased framebuffer/renderbuffer handles: ${resources.size}`);
      return { cycles, software };
    }, profile);
    await page.close();
    assert.deepEqual(errors, []);
    const limited = profile === 'detected' && software;
    const samples = limited || profile === 'low' ? 0 : 2;
    assert.deepEqual(result[2], result[1], 'texture and shader counts must settle after warmup');
    for (const cycle of result)
      assert.deepEqual(
        cycle.map((row) => row.slice(0, 4)),
        [
          ['astral', limited ? 480 : 720, samples, 0],
          ['ink', limited ? 480 : 720, samples, 0],
          ['monolith', limited ? 480 : 720, samples, 0],
          ['hd2d', limited ? 360 : 720, 0, 0],
          ['classic', 360, 0, 0],
        ],
      );
    console.log(profile);
    console.table(result[2]);
  }
} finally {
  await browser.close();
}
