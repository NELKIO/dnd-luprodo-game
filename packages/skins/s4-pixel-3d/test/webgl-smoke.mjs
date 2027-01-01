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
const moods = ['auto', 'radiant', 'damp', 'storm', 'ominous', 'eclipse', 'twilight'];
const styles = ['realism', 'diorama', 'classic'];
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  // Preserve the full native/MSAA lifecycle check even on SwiftShader. Also exercise
  // the actual software backend and an explicit low setting with a masked renderer.
  for (const profile of ['native', 'detected', 'low']) {
    const page = await browser.newPage({ viewport: { width: 720, height: 720 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'warning') {
        console.warn(profile, message.text());
        if (/shader|webglprogram|framebuffer|GL_INVALID/i.test(message.text())) errors.push(message.text());
      }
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
    const { cycles: result, software } = await page.evaluate(
      async ({ profile, moods, styles }) => {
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
        for (const kind of ['Framebuffer', 'Renderbuffer', 'Texture']) {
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
        // Check the actual offscreen draw, not a timing threshold that varies by driver.
        const { three } = renderer.scene3d;
        const render = three.renderer.render;
        let warmedScene = false;
        let warmedSummons = false;
        three.renderer.render = function (scene, camera) {
          if (scene === three.scene && this.getRenderTarget() === renderer.scene3d.composer?.inputBuffer) {
            warmedScene = true;
            warmedSummons ||= !!scene.getObjectByName('summon-warmup');
          }
          return render.call(this, scene, camera);
        };
        await renderer.init();
        three.renderer.render = render;
        const { loop, composer } = renderer.scene3d;
        if (loop.running) throw Error('Manual loop started during warmup');
        let rendered = 0;
        renderer.onRenderedFrame(() => {
          rendered++;
        });
        const gl = three.renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const software = /swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render/i.test(
          gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
        );
        const limited = profile === 'detected' && software;
        if (!warmedScene || warmedSummons !== !limited) throw Error(`Wrong shader warmup budget: ${profile}`);
        const low = profile === 'low' || limited;
        if (renderer.scene3d.options.maxFps !== (low ? 30 : 0)) throw Error('Wrong frame limit');
        if (renderer.visualStyle !== 'realism' || renderer.scene3d.options.materialMode !== 'pbr')
          throw Error('Not PBR by default');
        if (!!three.scene.environment === low) throw Error('Unexpected environment budget');
        const sun = renderer.scene3d.root.getObjectByName('lights').children.find((light) => light.isDirectionalLight);
        const meshes = [];
        renderer.scene3d.root.traverse((node) => {
          if (node.isMesh && node.material.isMeshStandardMaterial) meshes.push(node);
        });
        if (!meshes.length || !meshes.some((m) => m.material.userData.kind === 'ground'))
          throw Error('Missing standard meshes or PBR terrain');
        const cycles = [];
        let now = 0;
        for (let cycle = 0; cycle < 3; cycle++) {
          const samples = [];
          for (const preset of ['sakura', 'twilight']) {
            renderer.setPreset(preset);
            for (const style of styles) {
              const bindings = meshes.map((mesh) => mesh.material);
              renderer.setVisualStyle(style);
              await renderer.whenReady();
              if (meshes.some((mesh, i) => mesh.material !== bindings[i] || !mesh.parent))
                throw Error(`Replaced mesh or material: ${style}`);
              if (!low && style !== 'classic' && (sun.shadow.mapSize.x !== 2048 || sun.shadow.radius <= 1))
                throw Error(`Missing soft shadows: ${style}`);
              if (!!renderer.post.bloom === low || renderer.settings.bloom.enabled === low)
                throw Error(`Wrong bloom budget: ${style}`);
              if (
                !!renderer.post.contact === low ||
                !!renderer.post.macro === low ||
                three.renderer.shadowMap.enabled === low
              )
                throw Error(`Wrong quality budget: ${style}`);
              if (
                renderer.settings.outline.enabled !== (style === 'classic') ||
                renderer.post.teamInk.enabled !== (style === 'classic')
              )
                throw Error(`Wrong ink: ${style}`);
              const passes = composer.passes.slice();
              const post = renderer.post;
              const camera = three.camera;
              for (const mood of moods) {
                // Test the mood operation itself: frame updates may legitimately swap
                // a wall to its cutaway clone when it obscures the hero.
                const beforeMood = meshes.map((mesh) => mesh.material);
                renderer.setMood(mood);
                if (meshes.some((mesh, i) => mesh.material !== beforeMood[i] || !mesh.parent))
                  throw Error(`Mood replaced mesh or material: ${mood}`);
                now += 40;
                loop.tick(now);
                gl.finish();
                if (renderer.mood !== mood || (mood !== 'auto' && renderer.resolvedMood !== mood))
                  throw Error(`Mood not applied: ${mood}`);
                if (
                  renderer.post !== post ||
                  three.camera !== camera ||
                  composer.passes.length !== passes.length ||
                  passes.some((p, i) => composer.passes[i] !== p)
                )
                  throw Error(`Mood replaced scene resources: ${mood}`);
                samples.push([
                  `${renderer.preset}:${renderer.visualStyle}:${mood}`,
                  three.canvas.height,
                  composer.multisampling,
                  gl.getError(),
                  three.renderer.info.memory.textures,
                  three.renderer.info.programs.length,
                  resources.size,
                ]);
              }
            }
          }
          cycles.push(samples);
        }
        if (rendered !== cycles.flat().length) throw Error(`Missing live frames: ${rendered}`);
        renderer.dispose();
        if (resources.size)
          throw Error(`Unreleased WebGL handles: ${Array.from(resources, (r) => r.constructor.name)}`);
        return { cycles, software };
      },
      { profile, moods, styles },
    );
    await page.close();
    assert.deepEqual(errors, []);
    const limited = profile === 'detected' && software;
    const samples = limited || profile === 'low' ? 0 : 2;
    assert.deepEqual(result[2], result[1], 'texture and shader counts must settle after warmup');
    for (const cycle of result)
      assert.deepEqual(
        cycle.map((row) => row.slice(0, 4)),
        ['sakura', 'twilight'].flatMap((preset) =>
          styles.flatMap((style) =>
            moods.map((mood) => [
              `${preset}:${style}:${mood}`,
              style === 'classic' ? 360 : limited ? 480 : 720,
              style === 'classic' ? 0 : samples,
              0,
            ]),
          ),
        ),
      );
    console.log(profile);
    console.table(result[2]);
  }
} finally {
  await browser.close();
}
