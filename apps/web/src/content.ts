/**
 * Общий контент редактора персонажей и лобби симулятора: один бандл `STAGE0_PACKS` на приложение и переводчик,
 * который ищет строки хаба (`ui.creator.*`, `ui.lobby.*`) и затем строки контента (`content.*`, `rules.*`).
 */
import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import type { ContentBundle } from '@luprodo/rules';
import { createT, type Lang, type Translate } from '@luprodo/ui';
import { assetUrl } from './baseUrl';
import { HUB_STRINGS } from './i18n/hubT';

let bundle: ContentBundle | undefined;

export function appContent(): ContentBundle {
  bundle ??= loadBundle(STAGE0_PACKS);
  return bundle;
}

const cache = new Map<Lang, Translate>();

/** Строки хаба поверх локализации контента: имена классов, предметов, навыков, существ и арен. */
export function appT(lang: Lang): Translate {
  let t = cache.get(lang);
  if (!t) {
    const loc = appContent().loc;
    t = createT(lang, { ru: { ...loc.ru, ...HUB_STRINGS.ru }, en: { ...loc.en, ...HUB_STRINGS.en } });
    cache.set(lang, t);
  }
  return t;
}

/** Короткая подпись характеристики (СИЛ / STR). */
export const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

/** Ключ имени шаблона существа: `content.*.creature.<id>.name`. */
export function creatureName(t: Translate, templateId: string): string {
  const tpl = appContent().creatures[templateId];
  return tpl ? t(tpl.name) : templateId;
}

/** Модификатор со знаком: +3 / −1. */
export const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

export const ART_VERSION = '3';

/** Портрет по ключу арта (`assets/art/portraits/painted/<id>.webp?v=3` относительно `BASE_URL`). */
export const portraitUrl = (id: string | undefined, style: 'painted' | 'manhwa' = 'painted') =>
  id ? assetUrl(`assets/art/portraits/${style}/${id}.webp?v=${ART_VERSION}`) : undefined;
