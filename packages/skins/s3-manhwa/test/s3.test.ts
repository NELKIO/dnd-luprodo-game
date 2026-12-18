import { createMockSession, type DialogueVM } from '@luprodo/game';
import type { PostprocessContext } from '@luprodo/scene3d';
import { createArt, createT, type Lang, parseArtIndex } from '@luprodo/ui';
import { type EffectComposer, EffectPass, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import defaultSkin, {
  buildS3SceneOptions,
  buildWebtoonStoryboard,
  collectDialogueLines,
  createToonPatcher,
  createToonUniforms,
  DEFAULT_INK,
  formatCheckLabel,
  formatOptionText,
  InkEffect,
  inkWidthAt,
  installS3Post,
  kindLook,
  LIGHTS,
  linear,
  luminance,
  PANEL_ART_KEYS,
  patchToonShader,
  pickLang,
  resolvePanelUrl,
  resolveS3Settings,
  retuneS3Lighting,
  S3_OVERLAY_STYLE,
  SKY,
  s3Skin,
  saturationOf,
  skin,
  sunDirectionOf,
  TONES,
  toneAt,
  WebtoonDialogueView,
} from '../src/index';

describe('S3 palette & toon shader', () => {
  it('keeps the 3-tone ramp monotonic in luminance with chromatic purple shadows', () => {
    const sh = toneAt(0);
    const mid = toneAt(0.36);
    const lit = toneAt(1);
    expect(luminance(sh.x, sh.y, sh.z)).toBeLessThan(luminance(mid.x, mid.y, mid.z));
    expect(luminance(mid.x, mid.y, mid.z)).toBeLessThan(luminance(lit.x, lit.y, lit.z));
    expect(saturationOf(linear(TONES.shadow))).toBeGreaterThan(0.25);
    expect(kindLook('character').rim).toBeGreaterThan(kindLook('stone').rim);
    expect(kindLook('unknown-future-kind')).toEqual(kindLook('prop'));
  });

  it('patches Three.js MeshToonMaterial fragment shader cleanly and idempotently', () => {
    const patched = patchToonShader(THREE.ShaderLib.toon.fragmentShader);
    expect(patched).toContain('RE_Direct_Toon');
    expect(patched).toContain('uS3Bands');
    expect(patched).toContain('uS3Rim');
    expect(() => patchToonShader('void main() {}')).toThrow(/unexpected MeshToonMaterial/);

    const uniforms = createToonUniforms();
    const patcher = createToonPatcher(uniforms);
    const toonA = new THREE.MeshToonMaterial({ color: '#c89070' });
    const toonB = new THREE.MeshToonMaterial({ color: '#7090c8' });
    const basic = new THREE.MeshBasicMaterial({ color: '#ffffff' });

    patcher.hook('character', toonA);
    patcher.hook('character', toonA); // idempotent
    patcher.hook('vfx', basic); // ignored
    expect(patcher.count).toBe(1);
    expect(toonA.gradientMap).toBeNull();
    expect(toonA.customProgramCacheKey()).toBe('s3-toon');

    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), toonA));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), toonB));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), basic));
    expect(patcher.sweep(root)).toBe(1);
    expect(patcher.count).toBe(2);

    toonA.dispose();
    toonB.dispose();
    basic.dispose();
  });
});

describe('S3 comic ink outline & postprocess', () => {
  it('scales ink width inversely with distance and clamps to [minWidth, maxWidth]', () => {
    const near = inkWidthAt(DEFAULT_INK, 2);
    const mid = inkWidthAt(DEFAULT_INK, DEFAULT_INK.refDistance);
    const far = inkWidthAt(DEFAULT_INK, 80);
    expect(near).toBe(DEFAULT_INK.maxWidth);
    expect(mid).toBeCloseTo(DEFAULT_INK.width, 5);
    expect(far).toBe(DEFAULT_INK.minWidth);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
  });

  it('syncs camera projectionMatrixInverse and pixel ratio in InkEffect without degenerate normal bug', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 400);
    cam.updateProjectionMatrix();
    const ink = new InkEffect();
    ink.mainCamera = cam;
    ink.setPixelRatio(1.5);
    ink.update();

    const uProjInv = ink.uniforms.get('uProjInv')?.value as THREE.Matrix4;
    expect(uProjInv.elements).toEqual(cam.projectionMatrixInverse.elements);
    const uInkWidth = ink.uniforms.get('uInkWidth')?.value as THREE.Vector4;
    expect(uInkWidth.w).toBeCloseTo(1.5, 5);
    expect(ink.fragmentShader).toContain('inkSafeNorm');
    expect(ink.fragmentShader).not.toContain('p20 - p10');
    ink.dispose();
  });

  it('installs InkEffect pass at index 1 before selection highlights and sets NEUTRAL tone mapping', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 400);
    const added: Array<{ pass: unknown; index: number | undefined }> = [];
    const composer = {
      addPass: vi.fn((pass: unknown, index?: number) => {
        added.push({ pass, index });
      }),
    } as unknown as EffectComposer;
    const highlightOutline = { edgeStrength: 2.2 };
    const highlightHover = { edgeStrength: 3.2 };
    const toneMapping = { mode: ToneMappingMode.AGX };
    const vignette = { offset: 0.28, darkness: 0.42 };
    const ctx = {
      camera: cam,
      highlightOutline,
      highlightHover,
      toneMapping,
      vignette,
    } as unknown as PostprocessContext;

    const settings = resolveS3Settings('high');
    const post = installS3Post(composer, ctx, settings);
    expect(added).toHaveLength(1);
    expect(added[0]?.index).toBe(1);
    expect(added[0]?.pass).toBeInstanceOf(EffectPass);
    expect(toneMapping.mode).toBe(ToneMappingMode.NEUTRAL);
    expect(vignette.darkness).toBeLessThan(0.25);
    expect(highlightOutline.edgeStrength).toBeGreaterThan(2.2);
    expect(highlightHover.edgeStrength).toBeGreaterThan(3.2);
    expect(post.ink.mainCamera).toBe(cam);

    post.setPixelRatio(1.25);
    const inkWidth = post.ink.uniforms.get('uInkWidth')?.value as THREE.Vector4 | undefined;
    expect(inkWidth?.w).toBeCloseTo(1.25, 5);
    post.dispose();
  });
});

describe('S3 settings & lighting retune', () => {
  it('maps scene3d options to toon mode with selection-only highlightOutline and halftone AoE', () => {
    const high = resolveS3Settings('high');
    const low = resolveS3Settings('low');
    expect(high.multisampling).toBe(2);
    expect(low.multisampling).toBe(0);
    expect(high.decorDensity).toBeGreaterThan(low.decorDensity);

    const opts = buildS3SceneOptions(high);
    expect(opts.materialMode).toBe('toon');
    expect(opts.highlightOutline).toBe(true);
    expect(opts.postprocess).toBe(true);
    expect(opts.overlayStyle).toBe(S3_OVERLAY_STYLE);
    expect(S3_OVERLAY_STYLE.aoe.pattern.kind).toBe('halftone');
  });

  it('retunes sun, hemisphere, fill, sky, fog and toon luminance uniforms without WebGL', () => {
    const threeScene = new THREE.Scene();
    threeScene.fog = new THREE.FogExp2('#000000', 0.01);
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

    const uniforms = createToonUniforms();
    const report = retuneS3Lighting({ three: { scene: threeScene }, root } as never, uniforms);
    expect(report.sun).toBe(true);
    expect(report.hemi).toBe(true);
    expect(report.fill).toBe(true);
    expect(report.sky).toBe(true);
    expect(sun.intensity).toBe(LIGHTS.sunIntensity);
    expect(hemi.intensity).toBe(LIGHTS.hemiIntensity);
    expect(fill.intensity).toBe(LIGHTS.fillIntensity);
    expect((threeScene.fog as THREE.FogExp2).density).toBeCloseTo(0.01 * SKY.fogDensityScale, 6);
    const skyTop = sky.material.uniforms.top?.value as THREE.Color | undefined;
    expect(skyTop?.getHexString()).toBe(SKY.top.slice(1));
    expect(sunDirectionOf({ x: 1, y: 0, z: 0 }).y).toBeGreaterThanOrEqual(Math.sin(0.42) - 1e-6);

    sky.geometry.dispose();
    sky.material.dispose();
  });
});

describe('S3 webtoon dialogue storyboard & session VM (RU/EN)', () => {
  it('builds a 3-panel illustrated storyboard for the dialogue checkpoint and advances choices in RU/EN', () => {
    const session = createMockSession('dialogue');
    const vm = session.vm.dialogue();
    expect(vm).not.toBeNull();
    if (!vm) return;

    const storyboard = buildWebtoonStoryboard(vm);
    expect(storyboard.chapter).not.toBeNull();
    expect(storyboard.panels).toHaveLength(3);
    expect(storyboard.panels.map((p) => p.panelKey)).toEqual([
      'panel-prologue-04',
      'panel-prologue-05',
      'panel-prologue-06',
    ]);
    // Both spoken lines from history appear without duplication and the final line is marked current.
    const bubbles = storyboard.panels.flatMap((p) => (p.bubble ? [p.bubble] : []));
    expect(bubbles).toHaveLength(2);
    expect(bubbles[0]?.current).toBe(false);
    expect(bubbles[1]?.current).toBe(true);
    expect(vm.options.length).toBeGreaterThanOrEqual(4);

    // Verify RU and EN localization of chapter, bubbles, option labels and skill checks.
    for (const lang of ['ru', 'en'] as const satisfies readonly Lang[]) {
      const t = createT(lang, session.content.loc as Partial<Record<Lang, Record<string, string>>>);
      const chapter = storyboard.chapter ? pickLang(storyboard.chapter, lang) : '';
      expect(chapter.length).toBeGreaterThan(0);
      for (const b of bubbles) {
        const text = t(b.text);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/^(ui|story|rules)\./);
      }
      for (const opt of vm.options) {
        const txt = formatOptionText(t, opt);
        expect(txt.length).toBeGreaterThan(0);
        expect(txt).not.toMatch(/^(ui|story|rules)\./);
        if (opt.check) {
          const check = formatCheckLabel(t, opt);
          expect(check).not.toBeNull();
          expect(check).toContain(String(opt.check.dc));
          expect(check).not.toMatch(/\b(ui|rules)\./);
        }
      }
    }

    // Choosing a real option via session.send transitions cleanly into a check / next node.
    const firstOpt = vm.options[0];
    expect(firstOpt).toBeDefined();
    if (firstOpt) {
      const res = session.send({ t: 'dialogueChoose', optionId: firstOpt.id });
      expect(res.ok).toBe(true);
    }
  });

  it('builds a 5-panel vertical prologue strip for proctor_intro and deduplicates history vs line', () => {
    const base: DialogueVM = {
      dialogueId: 'proctor_intro',
      nodeId: 'greet',
      speaker: {
        entity: 'horven',
        name: { key: 'content.campaign-stage0.creature.horvenDol.name' },
        portrait: 'horven-dol',
      },
      actor: 'kairen',
      line: { key: 'story.proctor_intro.greet' },
      options: [],
      canContinue: true,
      history: [
        {
          speaker: { key: 'content.campaign-stage0.creature.horvenDol.name' },
          text: { key: 'story.proctor_intro.greet' },
        },
      ],
    };

    expect(collectDialogueLines(base)).toHaveLength(1);
    expect(buildWebtoonStoryboard(base).panels).toHaveLength(3);

    const atAsk: DialogueVM = {
      ...base,
      nodeId: 'ask',
      line: undefined,
      canContinue: false,
      history: [
        ...base.history,
        {
          speaker: { key: 'content.campaign-stage0.creature.horvenDol.name' },
          text: { key: 'story.proctor_intro.task' },
        },
      ],
      options: [
        {
          id: 'read',
          text: { key: 'story.proctor_intro.opt.read' },
          check: { ability: 'wis', skill: 'insight', dc: 12, bonus: 3, chance: 0.6 },
          enabled: true,
          reasons: [],
        },
        { id: 'go', text: { key: 'story.proctor_intro.opt.go' }, enabled: true, reasons: [] },
      ],
    };
    const askBoard = buildWebtoonStoryboard(atAsk);
    expect(askBoard.panels).toHaveLength(5);
    expect(askBoard.panels.map((p) => p.panelKey)).toEqual([
      'panel-prologue-01',
      'panel-prologue-02',
      'panel-prologue-03',
      'panel-prologue-04',
      'panel-prologue-05',
    ]);
  });

  it('resolves existing panel art URLs both before and after index.json loads', () => {
    const unloaded = createArt({}, '/assets', 'manhwa');
    const loaded = createArt(
      parseArtIndex({
        panels: PANEL_ART_KEYS.map((key) => ({ key, file: `panels/${key}.webp` })),
      }),
      '/assets',
      'manhwa',
    );
    for (const key of PANEL_ART_KEYS) {
      expect(resolvePanelUrl(unloaded, key)).toBe(`/assets/art/panels/${key}.webp`);
      expect(resolvePanelUrl(loaded, key)).toBe(`/assets/art/panels/${key}.webp`);
    }
  });
});

describe('S3 hub SkinModule export', () => {
  it('exports a valid SkinModule with id s3-manhwa, bg3 layout and DialogueView override', () => {
    expect(skin).toBe(s3Skin);
    expect(defaultSkin).toBe(s3Skin);
    expect(s3Skin.id).toBe('s3-manhwa');
    expect(s3Skin.title).toBe('ui.hub.skin.s3-manhwa.title');
    expect(s3Skin.theme.layout).toBe('bg3');
    expect(s3Skin.theme.cssUrl).toContain('theme.css');
    expect(s3Skin.theme.fonts).toEqual(['Cormorant Garamond', 'Forum', 'Golos Text']);
    expect(s3Skin.ui?.DialogueView).toBe(WebtoonDialogueView);
    expect(typeof s3Skin.createRenderer).toBe('function');
  });
});
