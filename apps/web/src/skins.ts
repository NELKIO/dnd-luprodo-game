/**
 * Реестр скинов хаба: ленивый `import()` пакета на каждый из трёх стилей-финалистов (S2, S3, S4).
 * Пакет `@luprodo/skin-sN` экспортирует `SkinModule` (контракты §7) — как `skin`, `default` или любой
 * именованный экспорт с тем же `id`. Если пакет падает при загрузке, хаб берёт запасной рендер блоками
 * (`fallback/boxRenderer.ts`).
 *
 * Все три финалиста используют читаемую тёмную раскладку `bg3` с уникальной темой каждого стиля.
 */
import type { SkinId, SkinModule, UiLayoutId } from '@luprodo/render-core';
import type { UiOverrides } from '@luprodo/ui';
import type { BoxLook } from './fallback/boxRenderer';

export type AnySkin = SkinModule<UiOverrides>;

/** Почему показана заглушка: модуль не экспортирует `SkinModule` / не загрузился / рендер упал в `init`. */
export type FallbackReason = 'missing' | 'loadError' | 'initError';

export interface SkinEntry {
  id: SkinId;
  short: 's2' | 's3' | 's4';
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

const entry = (
  id: SkinId,
  short: SkinEntry['short'],
  layout: UiLayoutId,
  art: string,
  look: BoxLook,
  load: () => Promise<unknown>,
): SkinEntry => ({
  id,
  short,
  layout,
  titleKey: `ui.hub.skin.${id}.title`,
  taglineKey: `ui.hub.skin.${id}.tagline`,
  preview: { shot: `hub/${id}.jpg`, art: `assets/art/${art}` },
  look,
  load,
});

export const SKINS: readonly SkinEntry[] = [
  entry(
    's2-stylized-3d',
    's2',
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
    's3-manhwa',
    's3',
    'bg3',
    'panels/panel-prologue-01.webp',
    {
      camera: 'orbit',
      overlay: 'manhwa',
      background: '#1c1724',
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
    's4-pixel-3d',
    's4',
    'bg3',
    'portraits/manhwa/pim-okar.webp',
    {
      camera: 'iso35',
      overlay: 'pixel',
      snapPixels: 450,
      background: '#121624',
      floor: '#4a546b',
      raised: '#778299',
      ramp: '#8a97b0',
      wall: '#252c3f',
      blocked: '#3b4454',
      prop: '#5e4538',
      faction: { party: '#9cc2f5', hostile: '#d46266', neutral: '#dfcaa0' },
      light: { sky: '#c6d5f2', ground: '#2a2c4a', hemi: 1.3, sun: '#c6d5f2', sunIntensity: 2.6 },
    },
    () => import('@luprodo/skin-s4'),
  ),
];

export function skinEntry(id: SkinId): SkinEntry {
  return SKINS.find((s) => s.id === id) ?? (SKINS[0] as SkinEntry);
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

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Запасной модуль стиля (рендер блоками с раскладкой стиля). */
export async function fallbackSkin(entry: SkinEntry): Promise<AnySkin> {
  const { createFallbackSkin } = await import('./fallback/boxRenderer');
  return createFallbackSkin<UiOverrides>(entry.id, entry.titleKey, entry.layout, entry.look);
}

/**
 * Загрузчик модулей скинов с кэшем: без `SkinModule` или при ошибке импорта — запасной модуль. Кэшируются только
 * успешные загрузки: если не загрузился даже запасной модуль, промис отклоняется и из кэша удаляется — следующий
 * `show` (F9, «Повторить») пробует заново.
 */
export function createSkinLoader(
  entryOf: (id: SkinId) => SkinEntry = skinEntry,
  fallback: (entry: SkinEntry) => Promise<AnySkin> = fallbackSkin,
): (id: SkinId) => Promise<LoadedSkin> {
  const cache = new Map<SkinId, Promise<LoadedSkin>>();
  return (id) => {
    const hit = cache.get(id);
    if (hit) return hit;
    const e = entryOf(id);
    const p = Promise.resolve()
      .then(() => e.load())
      .then(
        async (mod): Promise<LoadedSkin> => {
          const module = pickSkinModule(mod, id);
          return module
            ? { entry: e, module, fallback: null }
            : { entry: e, module: await fallback(e), fallback: 'missing' };
        },
        async (err: unknown): Promise<LoadedSkin> => {
          console.error(`[hub] skin ${id}: module failed to load, using the fallback renderer`, err);
          return { entry: e, module: await fallback(e), fallback: 'loadError', error: errText(err) };
        },
      );
    cache.set(id, p);
    p.catch(() => {
      if (cache.get(id) === p) cache.delete(id);
    });
    return p;
  };
}

/** Загрузить модуль скина (успешная загрузка — один раз на страницу). */
export const loadSkin = createSkinLoader();

/** Для карточек хаба: настоящий ли модуль (без создания рендера); `error` — не загрузился даже запасной. */
export async function probeSkin(id: SkinId): Promise<'ready' | FallbackReason | 'error'> {
  try {
    return (await loadSkin(id)).fallback ?? 'ready';
  } catch (e) {
    console.error(`[hub] skin ${id}: no module and no fallback`, e);
    return 'error';
  }
}
