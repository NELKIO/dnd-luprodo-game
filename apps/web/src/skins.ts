/**
 * Реестр скинов хаба: ленивый `import()` пакета на каждый стиль. Пакет `@luprodo/skin-sN` экспортирует `SkinModule`
 * (контракты §7) — как `skin`, `default` или любой именованный экспорт с тем же `id`. Пока скин не экспортирует модуль
 * или падает при загрузке, хаб берёт **запасной модуль**: рендер блоками на `render-core` с раскладкой UI этого стиля
 * (`fallback/boxRenderer.ts`). Так хаб и F9 работают сегодня, а каждый стиль становится настоящим, когда приезжает.
 *
 * Раскладки: S1 → diablo, S2 → bg3, S3 → webtoon, S4 → pixel, S5 → tabletop.
 */
import type { SkinId, SkinModule, UiLayoutId } from '@luprodo/render-core';
import type { UiOverrides } from '@luprodo/ui';
import type { BoxLook } from './fallback/boxRenderer';
import { SKIN_IDS } from './url';

export type AnySkin = SkinModule<UiOverrides>;

/** Почему показана заглушка: модуль не экспортирует `SkinModule` / не загрузился / рендер упал в `init`. */
export type FallbackReason = 'missing' | 'loadError' | 'initError';

export interface SkinEntry {
  id: SkinId;
  short: 's1' | 's2' | 's3' | 's4' | 's5';
  layout: UiLayoutId;
  /** Ключи хаба: название и одна фраза. */
  titleKey: string;
  taglineKey: string;
  /** Превью карточки: снимок боя (пишет `tools/e2e/screenshots.spec.ts`), пока его нет — арт проекта. */
  preview: { shot: string; art: string };
  /** Вид запасного рендера. */
  look: BoxLook;
  load(): Promise<unknown>;
}

const FACTION_WARM = { party: '#4f86d9', hostile: '#c4402f', neutral: '#d1a43a' };

const entry = (
  n: 1 | 2 | 3 | 4 | 5,
  layout: UiLayoutId,
  art: string,
  look: BoxLook,
  load: () => Promise<unknown>,
): SkinEntry => {
  const id = SKIN_IDS[n - 1] as SkinId;
  return {
    id,
    short: `s${n}`,
    layout,
    titleKey: `ui.hub.skin.${id}.title`,
    taglineKey: `ui.hub.skin.${id}.tagline`,
    preview: { shot: `hub/${id}.jpg`, art: `assets/art/${art}` },
    look,
    load,
  };
};

export const SKINS: readonly SkinEntry[] = [
  entry(
    1,
    'diablo',
    'portraits/painted/kairen-irsan.webp',
    {
      camera: 'iso30',
      overlay: 'painted',
      background: '#1d1813',
      floor: '#6f5f48',
      raised: '#8a7556',
      ramp: '#a08660',
      wall: '#4d4136',
      blocked: '#5d4b39',
      prop: '#6b4424',
      faction: FACTION_WARM,
      light: { sky: '#ffe1b8', ground: '#2b2219', hemi: 1.3, sun: '#ffc27a', sunIntensity: 2.6 },
    },
    () => import('@luprodo/skin-s1'),
  ),
  entry(
    2,
    'bg3',
    'portraits/painted/tamir-vale.webp',
    {
      camera: 'orbit',
      overlay: 'stylized',
      background: '#1b1a17',
      floor: '#8f846c',
      raised: '#a99b7b',
      ramp: '#c4b28c',
      wall: '#6b6054',
      blocked: '#7d6d55',
      prop: '#7a4f2a',
      faction: { party: '#4c8dff', hostile: '#d9483b', neutral: '#e0b43c' },
      light: { sky: '#fff1dc', ground: '#3b3329', hemi: 1.6, sun: '#ffd7a3', sunIntensity: 2.4 },
    },
    () => import('@luprodo/skin-s2'),
  ),
  entry(
    3,
    'webtoon',
    'panels/panel-prologue-01.webp',
    {
      camera: 'orbit',
      overlay: 'manhwa',
      background: '#e9e4da',
      floor: '#d8d0c0',
      raised: '#e6dccb',
      ramp: '#f0e6d2',
      wall: '#8c8a94',
      blocked: '#b2a998',
      prop: '#a0684a',
      faction: { party: '#3d7bff', hostile: '#ff4b5c', neutral: '#ffc83d' },
      light: { sky: '#ffffff', ground: '#9aa0b5', hemi: 2, sun: '#fff6e8', sunIntensity: 2 },
    },
    () => import('@luprodo/skin-s3'),
  ),
  entry(
    4,
    'pixel',
    'portraits/manhwa/pim-okar.webp',
    {
      camera: 'iso35',
      overlay: 'pixel',
      snapPixels: 300,
      background: '#221d36',
      floor: '#6b6a8a',
      raised: '#8584a6',
      ramp: '#9a98ba',
      wall: '#3e3a5c',
      blocked: '#544f73',
      prop: '#8a5a3c',
      faction: { party: '#5fcde4', hostile: '#e4505f', neutral: '#f2c14e' },
      light: { sky: '#d8d4ff', ground: '#2a2440', hemi: 1.5, sun: '#ffe2a8', sunIntensity: 2.2 },
    },
    () => import('@luprodo/skin-s4'),
  ),
  entry(
    5,
    'tabletop',
    'standees/ilvera-tess.webp',
    {
      camera: 'tabletop',
      overlay: 'tabletop',
      background: '#3a2a1c',
      floor: '#9c8a62',
      raised: '#b39f74',
      ramp: '#c7b083',
      wall: '#6e5a3e',
      blocked: '#7f6a4a',
      prop: '#5e3b20',
      faction: { party: '#3b6fd1', hostile: '#b8342a', neutral: '#caa13a' },
      light: { sky: '#fff0d6', ground: '#3a2a1c', hemi: 1.5, sun: '#ffd59a', sunIntensity: 2.4 },
    },
    () => import('@luprodo/skin-s5'),
  ),
];

export function skinEntry(id: SkinId): SkinEntry {
  return SKINS.find((s) => s.id === id) ?? (SKINS[1] as SkinEntry);
}

export function nextSkinId(id: SkinId): SkinId {
  const i = SKINS.findIndex((s) => s.id === id);
  return (SKINS[(i + 1) % SKINS.length] as SkinEntry).id;
}

function isSkinModule(v: unknown): v is AnySkin {
  if (!v || typeof v !== 'object') return false;
  const m = v as Partial<AnySkin>;
  return (
    typeof m.id === 'string' &&
    typeof m.createRenderer === 'function' &&
    !!m.theme &&
    typeof m.theme === 'object' &&
    typeof m.theme.layout === 'string'
  );
}

/** `SkinModule` с нужным `id` из модуля пакета: `skin`, `default` или любой именованный экспорт. */
export function pickSkinModule(mod: unknown, id: SkinId): AnySkin | null {
  if (!mod || typeof mod !== 'object') return null;
  const m = mod as Record<string, unknown>;
  for (const c of [m.skin, m.default, ...Object.values(m)]) if (isSkinModule(c) && c.id === id) return c;
  return null;
}

export interface LoadedSkin {
  entry: SkinEntry;
  module: AnySkin;
  fallback: FallbackReason | null;
  error?: string;
}

const cache = new Map<SkinId, Promise<LoadedSkin>>();

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Запасной модуль стиля (рендер блоками с раскладкой стиля). */
export async function fallbackSkin(entry: SkinEntry): Promise<AnySkin> {
  const { createFallbackSkin } = await import('./fallback/boxRenderer');
  return createFallbackSkin<UiOverrides>(entry.id, entry.titleKey, entry.layout, entry.look);
}

/** Загрузить модуль скина (один раз); без `SkinModule` или при ошибке импорта — запасной. */
export function loadSkin(id: SkinId): Promise<LoadedSkin> {
  let p = cache.get(id);
  if (!p) {
    const e = skinEntry(id);
    p = e.load().then(
      async (mod) => {
        const module = pickSkinModule(mod, id);
        return module
          ? { entry: e, module, fallback: null }
          : { entry: e, module: await fallbackSkin(e), fallback: 'missing' as const };
      },
      async (err: unknown) => {
        console.error(`[hub] skin ${id}: module failed to load, using the fallback renderer`, err);
        return { entry: e, module: await fallbackSkin(e), fallback: 'loadError' as const, error: errText(err) };
      },
    );
    cache.set(id, p);
  }
  return p;
}

/** Для карточек хаба: настоящий ли модуль (без создания рендера). */
export async function probeSkin(id: SkinId): Promise<'ready' | FallbackReason> {
  const s = await loadSkin(id);
  return s.fallback ?? 'ready';
}
