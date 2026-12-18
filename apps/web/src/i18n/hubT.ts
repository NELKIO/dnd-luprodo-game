/**
 * Строки хаба (`ui.hub.*`, `ui.credits.*`, `ui.game.*`, `ui.dev.*`) поверх `t()` UI-кита: тот же поиск ключей и
 * форматирование чисел, что в игре.
 */
import { createT, type Lang, type Translate } from '@luprodo/ui';
import en from './hub.en.json';
import ru from './hub.ru.json';

export const HUB_STRINGS: Record<Lang, Record<string, string>> = { ru, en };

const cache = new Map<Lang, Translate>();

export function hubT(lang: Lang): Translate {
  let t = cache.get(lang);
  if (!t) {
    t = createT(lang, HUB_STRINGS);
    cache.set(lang, t);
  }
  return t;
}

/**
 * Официальный текст атрибуции SRD 5.2.1 (обязателен по CC-BY-4.0; не переводится). Источник —
 * `docs/research/rules/sources/SOURCES_AND_LICENSES.md`, страница Legal Information в SRD 5.2.1.
 */
export const SRD_ATTRIBUTION =
  'This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, ' +
  'available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 ' +
  'International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.';
