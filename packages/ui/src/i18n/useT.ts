/**
 * Локализация UI-кита (контракты §8): все тексты — через `t(key, params)`.
 * Порядок поиска ключа: строки кита текущего языка → `content.loc` текущего языка → то же для запасного языка → сам ключ.
 * Числа в параметрах форматируются по локали («4,5 м»), вложенные `UiText` переводятся первыми.
 */
import type { UiParam, UiText } from '@luprodo/game';
import { createContext, useContext } from 'react';
import en from './ui.en.json';
import ru from './ui.ru.json';

export type Lang = 'ru' | 'en';
export const LANGS: readonly Lang[] = ['ru', 'en'];

/** Строки самого кита (`ui.hud.*`, `ui.menu.*`, …); контентные строки приходят из `session.content.loc`. */
export const UI_STRINGS: Record<Lang, Record<string, string>> = { ru, en };

export type Translate = {
  (text: UiText | string | undefined, params?: Record<string, UiParam>): string;
  lang: Lang;
  /** Число по локали: до одного знака после запятой. */
  num(n: number, digits?: number): string;
  /** Доля 0..1 → «35 %». */
  pct(p: number): string;
  /** Со знаком: «+3», «−1». */
  signed(n: number): string;
  has(key: string): boolean;
};

const MINUS = '−';

export function createT(lang: Lang, contentLoc: Partial<Record<Lang, Record<string, string>>> = {}): Translate {
  const fallback: Lang = lang === 'ru' ? 'en' : 'ru';
  const tables = [UI_STRINGS[lang], contentLoc[lang] ?? {}, UI_STRINGS[fallback], contentLoc[fallback] ?? {}];
  const numFmt = new Map<number, Intl.NumberFormat>();
  const pctFmt = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 });

  const lookup = (key: string): string | undefined => {
    for (const table of tables) {
      const v = table[key];
      if (v !== undefined) return v;
    }
    return undefined;
  };

  const num = (n: number, digits = 1): string => {
    let f = numFmt.get(digits);
    if (!f) {
      f = new Intl.NumberFormat(lang, { maximumFractionDigits: digits });
      numFmt.set(digits, f);
    }
    return f.format(n).replace('-', MINUS);
  };

  const param = (p: UiParam): string => {
    if (typeof p === 'number') return num(p);
    if (typeof p === 'string') return p;
    return t(p);
  };

  const t = ((text: UiText | string | undefined, params?: Record<string, UiParam>): string => {
    if (text === undefined) return '';
    let key: string;
    let all: Record<string, UiParam> | undefined = params;
    if (typeof text === 'string') key = text;
    else if ('text' in text) return text.text;
    else {
      key = text.key;
      all = text.params ? { ...text.params, ...params } : params;
    }
    const raw = lookup(key) ?? key;
    if (!all) return raw;
    const values = all;
    return raw.replace(/\{(\w+)\}/g, (m, name: string) => {
      const v = values[name];
      // The VM and carry-limit rules use pounds. Convert only at the two presentation boundaries.
      if (typeof v === 'number' && (key === 'ui.fact.lb' || key === 'ui.inv.weight')) return num(v * 0.45359237, 2);
      return v === undefined ? m : param(v);
    });
  }) as Translate;

  t.lang = lang;
  t.num = num;
  t.pct = (p) => pctFmt.format(p);
  t.signed = (n) => (n >= 0 ? `+${num(n)}` : num(n));
  t.has = (key) => lookup(key) !== undefined;
  return t;
}

export const TContext = createContext<Translate>(createT('ru'));

/** Переводчик текущего языка (из `<GameUI>`). */
export function useT(): Translate {
  return useContext(TContext);
}

/** Римские цифры для кругов ячеек (I–IX). */
export function roman(n: number): string {
  return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'][n] ?? String(n);
}
