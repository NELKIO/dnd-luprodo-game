/** Ленивая загрузка S4 и запасной рендер блоками на случай ошибки. */
import type { SkinId, SkinModule, UiLayoutId } from '@luprodo/render-core';
import type { UiOverrides } from '@luprodo/ui';
import type { BoxLook } from './fallback/boxRenderer';

export type AnySkin = SkinModule<UiOverrides>;

/** Почему показана заглушка: модуль не экспортирует `SkinModule` / не загрузился / рендер упал в `init`. */
export type FallbackReason = 'missing' | 'loadError' | 'initError';

export interface SkinEntry {
  id: SkinId;
  layout: UiLayoutId;
  titleKey: string;
  /** Вид запасного рендера. */
  look: BoxLook;
  load(): Promise<unknown>;
}

const s4: SkinEntry = {
  id: 's4-pixel-3d',
  layout: 'bg3',
  titleKey: 'ui.hub.skin.s4-pixel-3d.title',
  look: {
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
  load: () => import('@luprodo/skin-s4'),
};

export const SKINS = [s4] as const;

export function skinEntry(_id: SkinId): SkinEntry {
  return s4;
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
 * `show` («Повторить») пробует заново.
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
