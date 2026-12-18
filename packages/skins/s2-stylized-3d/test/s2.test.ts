import { createMockSession } from '@luprodo/game';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { rayHitsBox, sunlitAt } from '../src/atmosphere';
import { heightFogFactor } from '../src/fogEffect';
import s2Default, {
  buildLutData,
  gradeColor,
  KIND_GRADE,
  NEUTRAL_GRADE,
  PAL_SIZE,
  paletteOklab,
  pcssShadowChunk,
  pcssUniform,
  planShafts,
  pullTowardPalette,
  resolveSettings,
  S2_GRADE,
  S2_LIGHTS,
  S2_PALETTE,
  S2_PALETTE_NAMES,
  s2Skin,
  sCurve,
  scene3dOptions,
} from '../src/index';
import { hexToSrgb, linearToOklab, linearToSrgb, oklabToLinear, srgbToLinear } from '../src/palette';

const luma = (c: readonly [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('s2Skin module export', () => {
  it('exports a valid SkinModule with bg3 layout for s2-stylized-3d', () => {
    expect(s2Default).toBe(s2Skin);
    expect(s2Skin.id).toBe('s2-stylized-3d');
    expect(s2Skin.title).toBe('ui.hub.skin.s2-stylized-3d.title');
    expect(s2Skin.theme.layout).toBe('bg3');
    expect(s2Skin.theme.cssUrl).toMatch(/theme\.css$/);
    expect(typeof s2Skin.createRenderer).toBe('function');
  });
});

describe('PCSS shadow chunk patching', () => {
  it('injects s2Pcss into the BasicShadowMap (#else) branch, not VSM', () => {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const patched = pcssShadowChunk(chunk, { blockerSamples: 12, filterSamples: 12 });
    expect(patched).not.toBeNull();
    const out = patched as string;
    expect(out).toContain('#define S2_BLOCKERS 12');
    expect(out).toContain('#define S2_FILTER 12');

    const vsmIdx = out.indexOf('SHADOWMAP_TYPE_VSM');
    const elseIdx = out.indexOf('#else', vsmIdx);
    const pcssCallIdx = out.indexOf('return s2Pcss(');
    expect(vsmIdx).toBeGreaterThan(-1);
    expect(elseIdx).toBeGreaterThan(vsmIdx);
    expect(pcssCallIdx).toBeGreaterThan(elseIdx);
  });

  it('returns null on unrecognised chunk layout and computes pcssUniform in shadow UV space', () => {
    expect(pcssShadowChunk('void main() {}', { blockerSamples: 8, filterSamples: 8 })).toBeNull();
    const u = pcssUniform(
      { blockerSamples: 12, filterSamples: 12, lightSize: 0.05, maxPenumbra: 0.4, minPenumbra: 0.02 },
      50,
      90,
    );
    expect(u.x).toBeCloseTo((0.05 * 90) / 50, 6);
    expect(u.y).toBeCloseTo(0.4 / 50, 6);
    expect(u.z).toBeCloseTo(0.02 / 50, 6);
  });
});

describe('S2 palette and warm-vs-cool lighting', () => {
  it('defines 24 palette colours and round-trips linear RGB <-> Oklab including black', () => {
    expect(S2_PALETTE_NAMES).toHaveLength(PAL_SIZE);
    expect(paletteOklab()).toHaveLength(PAL_SIZE);
    expect(oklabToLinear(linearToOklab([0, 0, 0]))).toEqual([0, 0, 0]);
    for (const hex of Object.values(S2_PALETTE)) {
      const lin = srgbToLinear(hexToSrgb(hex));
      const back = oklabToLinear(linearToOklab(lin));
      for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(lin[i] as number, 4);
    }
  });

  it('keeps vine foliage distinctly green and lifted rather than crushed black', () => {
    const pal = paletteOklab();
    // Prop_Vine1 baseColorFactor * instance tint * mid texture brightness
    const vineLin: [number, number, number] = [0.028, 0.121, 0];
    const pulled = pullTowardPalette(vineLin, KIND_GRADE.foliage, pal);
    const srgb = linearToSrgb(pulled);
    expect(srgb[1]).toBeGreaterThan(srgb[0]);
    expect(srgb[1]).toBeGreaterThan(srgb[2]);
    expect(luma(pulled)).toBeGreaterThan(luma(vineLin));
    expect(KIND_GRADE.stone.value).toBeGreaterThanOrEqual(0.95);
    expect(KIND_GRADE.ground.value).toBeGreaterThanOrEqual(0.95);
    expect(KIND_GRADE.character.value).toBeGreaterThanOrEqual(1);
  });

  it('preserves warm sun/torches against cool sky/fill with readable shadow floor', () => {
    const sun = hexToSrgb(S2_LIGHTS.sun.color);
    const torch = hexToSrgb(S2_LIGHTS.torch.color);
    const hemiSky = hexToSrgb(S2_LIGHTS.hemi.sky);
    const fill = hexToSrgb(S2_LIGHTS.fill.color);
    const fog = srgbToLinear(hexToSrgb(S2_LIGHTS.fog));
    expect(sun[0]).toBeGreaterThan(sun[2]);
    expect(torch[0]).toBeGreaterThan(torch[2]);
    expect(hemiSky[2]).toBeGreaterThan(hemiSky[0]);
    expect(fill[2]).toBeGreaterThan(fill[0]);
    // Readable twilight ambient and non-black mist through the gate.
    expect(luma(srgbToLinear(hemiSky)) * S2_LIGHTS.hemi.intensity).toBeGreaterThan(0.24);
    expect(luma(fog)).toBeGreaterThan(0.14);
  });
});

describe('S2 grade LUT', () => {
  it('treats NEUTRAL_GRADE as identity and keeps sCurve monotonic', () => {
    expect(sCurve(0, 0.34, 1.1)).toBe(0);
    expect(sCurve(1, 0.34, 1.1)).toBe(1);
    expect(sCurve(0.34, 0.34, 1.1)).toBeCloseTo(0.34, 6);
    for (const c of [
      [0, 0, 0],
      [0.2, 0.5, 0.8],
      [1, 0.6, 0.1],
      [1, 1, 1],
    ] as [number, number, number][]) {
      const out = gradeColor(c, NEUTRAL_GRADE);
      for (let i = 0; i < 3; i++) expect(out[i]).toBeCloseTo(c[i] as number, 5);
    }
  });

  it('tints shadows cool and highlights warm without crushing dark ivy greens', () => {
    const darkNeutral = gradeColor([0.15, 0.15, 0.15], S2_GRADE);
    expect(darkNeutral[2]).toBeGreaterThan(darkNeutral[0]);
    const brightNeutral = gradeColor([0.82, 0.82, 0.82], S2_GRADE);
    expect(brightNeutral[0]).toBeGreaterThan(brightNeutral[2]);
    // Dark shaded foliage retains green dominance and readable luminance.
    const shadedIvy = gradeColor([0.08, 0.2, 0.08], S2_GRADE);
    expect(shadedIvy[1]).toBeGreaterThan(shadedIvy[0]);
    expect(shadedIvy[1]).toBeGreaterThan(shadedIvy[2]);
    expect(luma(shadedIvy)).toBeGreaterThan(0.14);

    const data = buildLutData(8, S2_GRADE);
    expect(data).toHaveLength(8 * 8 * 8 * 4);
    expect(data[3]).toBe(255);
    expect(data[data.length - 1]).toBe(255);
  });
});

describe('HeightFog math', () => {
  it('stays finite on steep tactical rays, skips sky pixels, and avoids opaque mid-range walls', () => {
    const opts = { density: 0.022, falloff: 1.45, base: -0.15, start: 12, maxOpacity: 0.42 };
    // Within start radius -> 0 fog.
    expect(heightFogFactor(6, 0, 10, 0.5, opts)).toBe(0);
    // Sky pixel (depth >= 0.9999) -> 0 fog so sunset horizon shows through the gate.
    expect(heightFogFactor(4, 10, 160, 1.0, opts)).toBe(0);
    // Steep downward ray (e.g. from high camera) -> finite, no NaN/Inf.
    const steep = heightFogFactor(120, 0, 120, 0.5, opts);
    expect(Number.isFinite(steep)).toBe(true);
    expect(steep).toBeGreaterThanOrEqual(0);
    expect(steep).toBeLessThanOrEqual(opts.maxOpacity);
    // Looking through the gate at ground 30m away stays translucent, never an opaque void.
    const gateView = heightFogFactor(3.5, -0.04, 30, 0.85, opts);
    expect(gateView).toBeGreaterThan(0.02);
    expect(gateView).toBeLessThan(0.35);
  });
});

describe('Settings and sun shaft planning', () => {
  it('resolves readable high/low presets and pbr scene3d options', () => {
    const hi = resolveSettings('high');
    const lo = resolveSettings('low');
    expect(hi.softShadows).toBe('pcss');
    expect(lo.softShadows).toBe('vsm');
    expect(hi.toneMapping).toBe('agx');
    expect(hi.fogDensity).toBeLessThanOrEqual(0.03);
    expect(hi.shaftOpacity).toBeLessThanOrEqual(0.08);
    expect(lo.particles).toBeLessThan(hi.particles);
    expect(scene3dOptions(hi)).toMatchObject({
      materialMode: 'pbr',
      decorDensity: 1,
      postprocess: true,
      shadows: true,
    });
  });

  it('plans spaced deterministic shafts along shadow edges on trialCourtyard', () => {
    const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 4, z: 2 } };
    expect(rayHitsBox({ x: -2, y: 1, z: 1 }, { x: 1, y: 0, z: 0 }, box)).toBe(true);
    expect(rayHitsBox({ x: -2, y: 5, z: 1 }, { x: 1, y: 0, z: 0 }, box)).toBe(false);
    expect(sunlitAt([box], { x: -2, y: 1, z: 1 }, { x: 1, y: 0, z: 0 })).toBe(false);

    const map = createMockSession('combat').map;
    const s = map.def.lighting.sunDir ?? { x: -0.5, y: 0.6, z: -0.4 };
    const h = Math.hypot(s.x, s.z) || 1;
    const el = Math.max(Math.atan2(s.y, h), 0.42);
    const sunDir = new THREE.Vector3((s.x / h) * Math.cos(el), Math.sin(el), (s.z / h) * Math.cos(el)).normalize();
    const shafts = planShafts(map, sunDir, 6, 13, 3.2);
    expect(shafts.length).toBeGreaterThan(0);
    expect(shafts.length).toBeLessThanOrEqual(6);
    const axis = sunDir.clone().negate().normalize();
    const lands = shafts.map((sh) => sh.start.clone().addScaledVector(axis, sh.length / 1.02));
    for (let i = 0; i < lands.length; i++)
      for (let j = i + 1; j < lands.length; j++)
        expect((lands[i] as THREE.Vector3).distanceTo(lands[j] as THREE.Vector3)).toBeGreaterThanOrEqual(3.19);
  });
});
