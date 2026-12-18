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

const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\b(white|black|red|green|blue|gold|silver|gray|grey)\b/;

describe('тема UI-кита', () => {
  for (const f of files)
    it(`${f}: цвета и шрифты только через переменные`, () => {
      const bad = declarations(read(f)).filter(
        ({ prop, value }) =>
          !prop.startsWith('--') &&
          ((COLOR.test(value) && !/^(white-space)$/.test(prop)) ||
            (prop === 'font-family' && !value.startsWith('var('))),
      );
      expect(bad).toEqual([]);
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
