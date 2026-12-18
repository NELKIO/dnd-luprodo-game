/**
 * Правило кита: в правилах компонентов нет «зашитых» цветов и шрифтов — только CSS-переменные; литералы цветов
 * допустимы лишь в значениях пользовательских свойств (`--x: …`), которые задают тему раскладки.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DAMAGE_TYPES, RARITIES } from '../src/gameTypes';
import { UI_LAYOUT_IDS } from '../src/types';

const THEME = join(import.meta.dirname, '../src/theme');
const files = ['base.css', ...readdirSync(join(THEME, 'layouts')).map((f) => `layouts/${f}`)];
const read = (f: string) => readFileSync(join(THEME, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Объявления `prop: value` (без вложенных @keyframes-селекторов и `url(data:…)` внутри значений). */
function declarations(css: string): { prop: string; value: string }[] {
  const out: { prop: string; value: string }[] = [];
  for (const block of css.matchAll(/\{([^{}]*)\}/g)) {
    const body = (block[1] ?? '').replace(/url\("[^"]*"\)|url\('[^']*'\)/g, 'url()');
    for (const decl of body.split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      out.push({ prop: decl.slice(0, i).trim(), value: decl.slice(i + 1).trim() });
    }
  }
  return out;
}

const COLOR_FN = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/;
const COLOR_NAMES =
  /\b(white|black|red|green|blue|gold|silver|gray|grey|orange|purple|yellow|pink|brown|cyan|magenta|navy|maroon|olive|teal|lime|aqua|fuchsia|crimson|beige|ivory|khaki|indigo|violet|salmon|tan|wheat|tomato|coral|orchid|plum|sienna|peru|chocolate|firebrick|darkred|darkgreen|darkblue)\b/i;
/** Литерал цвета в значении (имена переменных `--x`, строки и содержимое `url()` не считаются). */
const hasColor = (value: string) => {
  const v = value.replace(/--[\w-]+/g, '').replace(/"[^"]*"|'[^']*'/g, '');
  return /#[0-9a-fA-F]{3,8}\b/.test(v) || COLOR_FN.test(v) || COLOR_NAMES.test(v);
};
/** Значение — ровно один цвет: так выглядит токен палитры раскладки. */
const SINGLE_COLOR = /^(#[0-9a-fA-F]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)|transparent|[a-z]+)$/i;

describe('тема UI-кита', () => {
  for (const f of files)
    it(`${f}: цвета и шрифты только через переменные`, () => {
      const bad = declarations(read(f)).filter(
        ({ prop, value }) =>
          (hasColor(value) && !(prop.startsWith('--') && SINGLE_COLOR.test(value.replace(/\s+/g, ' ')))) ||
          (prop === 'font-family' && !value.startsWith('var(')),
      );
      expect(bad).toEqual([]);
    });

  it('проверка ловит литералы и в свойствах, и в составных переменных (тени, градиенты)', () => {
    const probe = (css: string) =>
      declarations(css).filter(
        ({ prop, value }) => hasColor(value) && !(prop.startsWith('--') && SINGLE_COLOR.test(value)),
      );
    expect(probe('.a { color: #fff; }')).toHaveLength(1);
    expect(probe('.a { box-shadow: 0 0 2px rgba(0, 0, 0, 0.5); }')).toHaveLength(1);
    expect(probe('.a { --x-shadow: 0 0 2px rgba(0, 0, 0, 0.5); }')).toHaveLength(1);
    expect(probe('.a { --x-grad: linear-gradient(red, var(--y)); }')).toHaveLength(1);
    expect(probe('.a { --x-ink: #141121; --y: rgba(1, 2, 3, 0.5); }')).toHaveLength(0);
    expect(probe('.a { color: var(--px-lime); background: url("data:image/svg+xml,fill=%23fff"); }')).toHaveLength(0);
  });

  it('base.css задаёт обязательные переменные, все типы урона и все редкости', () => {
    const css = read('base.css');
    const required = [
      '--ui-bg',
      '--ui-bg-2',
      '--ui-text',
      '--ui-text-dim',
      '--ui-accent',
      '--ui-danger',
      '--ui-ok',
      '--ui-frame-image',
      '--ui-frame-slice',
      '--ui-font-body',
      '--ui-font-title',
      '--ui-radius',
      '--ui-shadow',
      ...DAMAGE_TYPES.map((d) => `--dmg-${d}`),
      ...RARITIES.map((r) => `--rarity-${r}`),
    ];
    for (const v of required) expect(css, v).toMatch(new RegExp(`${v}:`));
    expect(DAMAGE_TYPES).toHaveLength(13);
    expect(RARITIES).toHaveLength(6);
  });

  it('у каждой раскладки есть свой файл с корневым классом', () => {
    for (const id of UI_LAYOUT_IDS) expect(read(`layouts/${id}.css`)).toContain(`.lp-ui--${id}`);
  });
});
