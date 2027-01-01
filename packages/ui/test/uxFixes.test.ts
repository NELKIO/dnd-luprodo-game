import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMockSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameUI } from '../src/App';
import { ART_VERSION, createArt, withArtVersion } from '../src/art';
import { glyphFor } from '../src/components/Art';
import { UI_STRINGS } from '../src/i18n/useT';
import { syncAnchorNode } from '../src/slots/FloatingText';
import { placeTooltip, TIP_GAP, TIP_PAD } from '../src/tooltip/TooltipLayer';
import { anchorOf, DRAWER_FALLBACK_HEIGHT } from '../src/tooltip/useTip';

const render = (props: Parameters<typeof GameUI>[0]) => renderToString(createElement(GameUI, props));

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('EndScreen: локализация victory / defeat / fled без сырых ключей', () => {
  const cases: Array<{ outcome: 'victory' | 'defeat' | 'fled'; ru: string; en: string }> = [
    { outcome: 'victory', ru: 'Победа!', en: 'Victory!' },
    { outcome: 'defeat', ru: 'Поражение', en: 'Defeat' },
    { outcome: 'fled', ru: 'Отступление', en: 'Retreated' },
  ];

  for (const c of cases) {
    it(`переводит ${c.outcome} в ru и en`, () => {
      const base = createMockSession('end');
      const endVm = base.vm.endScreen();
      if (!endVm) throw new Error('expected endScreen fixture');
      const session = {
        ...base,
        vm: {
          ...base.vm,
          endScreen: () => ({ ...endVm, outcome: c.outcome, title: { key: `ui.end.${c.outcome}.title` } }),
        },
      };
      const ruHtml = render({ session, layout: 'bg3', settings: { lang: 'ru' } });
      const enHtml = render({ session, layout: 'bg3', settings: { lang: 'en' } });
      expect(ruHtml).toContain(c.ru);
      expect(enHtml).toContain(c.en);
      expect(ruHtml).not.toMatch(/\bui\.end\.[a-zA-Z.]+/);
      expect(enHtml).not.toMatch(/\bui\.end\.[a-zA-Z.]+/);
      expect(UI_STRINGS.ru[`ui.end.${c.outcome}.subtitle`]).toBeTruthy();
      expect(UI_STRINGS.en[`ui.end.${c.outcome}.subtitle`]).toBeTruthy();
    });
  }
});

describe('Tooltip: не перекрывает .lp-slot__drawer', () => {
  const views = [
    { name: '1280×720 (bg3 canvas 1600×900)', w: 1600, h: 900 },
    { name: '1440×900 (bg3 scaled 1600×1000)', w: 1600, h: 1000 },
    { name: '1600×900', w: 1600, h: 900 },
    { name: '1280×720 unscaled', w: 1280, h: 720 },
  ];

  for (const v of views) {
    it(`ставит тултип строго выше drawer с зазором ${TIP_GAP}px на ${v.name}`, () => {
      const slot = { x: v.w / 2 - 25, y: v.h - 86, w: 50, h: 50 };
      const drawer = { x: v.w / 2 - 70, y: slot.y - 52, w: 140, h: 102 };
      const size = { w: 340, h: 280 };
      const pos = placeTooltip({ ...slot, drawer }, size, { w: v.w, h: v.h }, false);
      const tipRect = { x: pos.x, y: pos.y, w: size.w, h: size.h };
      expect(overlaps(tipRect, drawer)).toBe(false);
      expect(tipRect.y + tipRect.h).toBeLessThanOrEqual(drawer.y - TIP_GAP);
      expect(tipRect.x).toBeGreaterThanOrEqual(TIP_PAD);
      expect(tipRect.x + tipRect.w).toBeLessThanOrEqual(v.w - TIP_PAD);
    });
  }

  it('при нехватке места сверху уводит высокий тултип вбок от drawer без перекрытия', () => {
    const view = { w: 1280, h: 720 };
    const slot = { x: 615, y: 634, w: 50, h: 50 };
    const drawer = { x: 560, y: 580, w: 160, h: 104 };
    const size = { w: 340, h: 620 };
    const pos = placeTooltip({ ...slot, drawer }, size, view, false);
    const tipRect = { x: pos.x, y: pos.y, w: size.w, h: size.h };
    expect(overlaps(tipRect, drawer)).toBe(false);
    expect(tipRect.y).toBeGreaterThanOrEqual(TIP_PAD);
    expect(tipRect.y + tipRect.h).toBeLessThanOrEqual(view.h - TIP_PAD);
  });

  it('anchorOf включает область .lp-slot__drawer (и использует fallback если layout ещё 0)', () => {
    const makeEl = (drawerRect: DOMRect) =>
      ({
        getBoundingClientRect: () => ({ left: 500, top: 800, right: 550, bottom: 850, width: 50, height: 50 }),
        closest: (sel: string) =>
          sel === '.lp-slot-wrap'
            ? {
                querySelector: (q: string) =>
                  q === '.lp-slot__drawer' ? { getBoundingClientRect: () => drawerRect } : null,
              }
            : null,
      }) as unknown as HTMLElement;

    const laid = anchorOf(makeEl({ left: 460, top: 750, right: 590, bottom: 800, width: 130, height: 50 } as DOMRect));
    expect(laid.drawer).toEqual({ x: 460, y: 750, w: 130, h: 50 + 50 });

    const zero = anchorOf(makeEl({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect));
    expect(zero.drawer?.y).toBe(800 - DRAWER_FALLBACK_HEIGHT);
  });

  it('CSS: drawer выше элементов хотбара, тултип интерактивен для вложенных ключевых слов', () => {
    const css = readFileSync(join(import.meta.dirname, '../src/theme/base.css'), 'utf8');
    const tipRule = /\.lp-tip\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const drawerRule = /\.lp-slot__drawer\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(tipRule).toContain('pointer-events: auto');
    const zMatch = /z-index:\s*(\d+)/.exec(drawerRule);
    expect(Number(zMatch?.[1] ?? 0)).toBeGreaterThanOrEqual(20);
  });
});

describe('Арт: сброс HTTP-кеша портретов и панелей (?v=3)', () => {
  it('withArtVersion добавляет ?v=3, сохраняет существующие параметры и хеш, не дублирует v=', () => {
    expect(withArtVersion(undefined)).toBeUndefined();
    expect(ART_VERSION).toBe('3');
    expect(withArtVersion('/assets/art/portraits/painted/tamir-vale.webp')).toBe(
      `/assets/art/portraits/painted/tamir-vale.webp?v=${ART_VERSION}`,
    );
    expect(withArtVersion('/assets/art/portraits/painted/pim-okar.webp?size=sm#top')).toBe(
      `/assets/art/portraits/painted/pim-okar.webp?size=sm&v=${ART_VERSION}#top`,
    );
    expect(withArtVersion('/assets/art/portraits/painted/pim-okar.webp?v=9')).toBe(
      '/assets/art/portraits/painted/pim-okar.webp?v=9',
    );
  });

  it('createArt().portrait и panel добавляют ?v=3, не ломая icon URL', () => {
    const art = createArt(
      {
        'portraits/painted': { 'tamir-vale': 'portraits/painted/tamir-vale.webp' },
        panels: { p1: 'panels/p1.webp' },
        icons: { sword: 'icons/sword.webp' },
      },
      '/assets',
      'painted',
    );
    expect(art.portrait('tamir-vale')).toBe(`/assets/art/portraits/painted/tamir-vale.webp?v=${ART_VERSION}`);
    expect(art.panel('p1')).toBe(`/assets/art/panels/p1.webp?v=${ART_VERSION}`);
    expect(art.icon('sword')).toBe('/assets/art/icons/sword.webp');
  });
});

describe('FloatingText: dirty-check rAF не пишет DOM вхолостую', () => {
  it('пропускает повторную запись в style при сдвиге < 0.5px и той же видимости', () => {
    let transformWrites = 0;
    let visWrites = 0;
    const style = {
      _t: '',
      _v: '',
      set transform(v: string) {
        transformWrites++;
        this._t = v;
      },
      get transform() {
        return this._t;
      },
      set visibility(v: string) {
        visWrites++;
        this._v = v;
      },
      get visibility() {
        return this._v;
      },
    };
    const entry = { el: { style } as unknown as HTMLElement, entity: 'hero', yOff: 2 };
    expect(syncAnchorNode(entry, { x: 100.1, y: 200.2, visible: true }, 1)).toBe(true);
    expect(transformWrites).toBe(1);
    expect(visWrites).toBe(1);
    expect(style.transform).toBe('translate(100px, 200px)');

    // Микросдвиг меньше 0.25px — после округления до 0.5px ничего не меняется.
    expect(syncAnchorNode(entry, { x: 100.2, y: 200.1, visible: true }, 1)).toBe(false);
    expect(transformWrites).toBe(1);
    expect(visWrites).toBe(1);

    // Сдвиг >= 0.5px — обновляется только transform, visibility не трогается.
    expect(syncAnchorNode(entry, { x: 100.6, y: 200.1, visible: true }, 1)).toBe(true);
    expect(transformWrites).toBe(2);
    expect(visWrites).toBe(1);
    expect(style.transform).toBe('translate(100.5px, 200px)');

    // Потеря проекции — скрывается один раз.
    expect(syncAnchorNode(entry, null, 1)).toBe(true);
    expect(visWrites).toBe(2);
    expect(syncAnchorNode(entry, null, 1)).toBe(false);
    expect(visWrites).toBe(2);
  });
});

describe('Глифы для новых классов и заклинаний', () => {
  const expected: Record<string, string> = {
    throwPotion: 'throwPotion',
    'throw-potion': 'throwPotion',
    rage: 'rage',
    recklessAttack: 'recklessAttack',
    bardicInspiration: 'lute',
    wildShape: 'paw',
    flurryOfBlows: 'flurry',
    patientDefense: 'zenShield',
    stepOfTheWind: 'windStep',
    deflectAttacks: 'deflect',
    stunningStrike: 'stunningStrike',
    innateSorcery: 'innateSorcery',
    quickenedSpell: 'quickenedSpell',
    coreHeightenedSpell: 'crosshair',
    heightenedSpell: 'crosshair',
    coreCarefulSpell: 'faithShield',
    carefulSpell: 'faithShield',
    empoweredSpell: 'empoweredSpell',
    eldritchBlast: 'eldritchBlast',
    hex: 'hex',
    armorOfAgathys: 'iceArmor',
    hungerOfHadar: 'voidSphere',
    viciousMockery: 'mockery',
    hypnoticPattern: 'spiral',
    faerieFire: 'faerieFire',
    moonbeam: 'moonbeam',
    callLightning: 'stormBolt',
    produceFlame: 'handFlame',
    shillelagh: 'oakClub',
    chromaticOrb: 'prismOrb',
    rayOfFrost: 'frost',
  };

  it('все новые ключи получают узнаваемый глиф', () => {
    for (const [key, glyph] of Object.entries(expected)) {
      expect(glyphFor(key), key).toBe(glyph);
    }
  });
});
