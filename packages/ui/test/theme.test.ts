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
const files = [
  'base.css',
  'hotbar.css',
  'styles.css',
  ...readdirSync(join(THEME, 'layouts')).map((f) => `layouts/${f}`),
];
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

  it('base.css keeps raw hex colors out of the palette as well as component rules', () => {
    expect(read('base.css')).not.toMatch(/#[0-9a-f]{3,8}\b/i);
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

  it('tabletop задаёт контрастные токены для HoverPreview и DialogueView (≥ 4.5:1)', () => {
    const css = read('layouts/tabletop.css');
    const hoverBlock = /\.lp-ui--tabletop\s+\.lp-hover\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const dlgBlock = /\.lp-ui--tabletop\s+\.lp-dlg\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(hoverBlock).toContain('--ui-hover-bg: var(--t-paper)');
    expect(hoverBlock).toContain('--ui-move-color:');
    expect(dlgBlock).toContain('--ui-vn-bubble-c1:');
    expect(dlgBlock).toContain('--ui-vn-opt-bg:');
    expect(dlgBlock).toContain('--ui-vn-text:');

    const lum = (hex: string) => {
      const [r = 0, g = 0, b = 0] = (hex.replace('#', '').match(/.{2}/g) ?? []).map((x) => {
        const v = parseInt(x, 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
      const [l1 = 0, l2 = 0] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (l1 + 0.05) / (l2 + 0.05);
    };
    const token = (block: string, name: string) => {
      const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(block);
      expect(m, `${name} token`).not.toBeNull();
      return m?.[1] ?? '#000000';
    };

    const paperDark = token(css, '--t-paper-c3');
    for (const fg of ['--ui-text-dim', '--ui-move-color', '--ui-ok', '--ui-warn', '--ui-danger']) {
      expect(contrast(token(hoverBlock, fg), paperDark), `hover ${fg}`).toBeGreaterThanOrEqual(4.5);
    }
    const vnBubbleDark = token(dlgBlock, '--ui-vn-bubble-c2');
    const vnOpt = token(dlgBlock, '--ui-vn-opt-bg');
    expect(contrast(token(dlgBlock, '--ui-vn-text'), vnBubbleDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(dlgBlock, '--ui-vn-text'), vnOpt)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(dlgBlock, '--ui-text-dim'), vnBubbleDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(dlgBlock, '--ui-danger'), vnOpt)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(token(dlgBlock, '--ui-vn-ribbon-ink'), token(dlgBlock, '--ui-vn-ribbon-bg')),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('base.css: temp HP зажат внутри сферы и reduced-motion останавливает бесконечные пульсации', () => {
    const css = read('base.css');
    expect(css).toContain('bottom: min(var(--orb-fill), calc(100% - max(5px, var(--orb-temp))))');
    const reducedBlock = /\.lp-ui\.is-reduced-motion\s*\*\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(reducedBlock).toContain('animation-iteration-count: 1 !important');
    const stopRules = [...css.matchAll(/([^{}]*)\{\s*animation:\s*none\s*!important;\s*\}/g)]
      .map((m) => m[1] ?? '')
      .join('\n');
    for (const sel of [
      '.lp-member__levelup',
      '.lp-pip.is-planned',
      '.lp-d20.is-rolling',
      '.lp-tactical-orb__plan',
      '.lp-tactical-orb__body.is-bloodied .lp-tactical-orb__liquid',
    ]) {
      expect(stopRules, sel).toContain(`.lp-ui.is-reduced-motion ${sel}`);
    }
  });

  it('базовая палитра, bg3 и s4-pixel-3d используют тёплую обсидианово-янтарную гамму без холодных синих панелей', () => {
    const s4Path = join(import.meta.dirname, '../../skins/s4-pixel-3d/src/theme.css');
    const s4Css = readFileSync(s4Path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const parseRgb = (raw: string): [number, number, number] | null => {
      const mRgb = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(raw);
      if (mRgb) return [Number(mRgb[1]), Number(mRgb[2]), Number(mRgb[3])];
      const mHex = /^#([0-9a-f]{6})$/i.exec(raw.trim());
      if (mHex?.[1]) {
        const h = mHex[1];
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
      }
      return null;
    };
    const checkWarm = (label: string, css: string, vars: string[]) => {
      for (const decl of declarations(css)) {
        if (!vars.includes(decl.prop)) continue;
        const rgb = parseRgb(decl.value);
        if (!rgb) continue;
        // В тёплой палитре обсидиана/бронзы/янтаря красный канал всегда ≥ синего (нет синей подложки).
        expect(rgb[0], `${label} ${decl.prop}=${decl.value}`).toBeGreaterThanOrEqual(rgb[2]);
      }
    };
    const surfaceVars = [
      '--ui-bg',
      '--ui-bg-2',
      '--ui-panel-bg-c1',
      '--ui-panel-bg-c2',
      '--bg3-dock-c1',
      '--bg3-dock-c2',
      '--ui-orb-shell',
      '--ui-hover-bg',
      '--ui-vn-bubble-c1',
      '--ui-vn-bubble-c2',
      '--ui-vn-opt-bg',
      '--s4-obs-1',
      '--s4-obs-2',
    ];
    checkWarm('base.css', read('base.css'), surfaceVars);
    checkWarm('bg3.css', read('layouts/bg3.css'), surfaceVars);
    checkWarm('s4-pixel-3d/theme.css', s4Css, surfaceVars);
  });
});
