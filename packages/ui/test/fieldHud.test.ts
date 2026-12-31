import { createBattleSession, type FieldState, type GameSession, type Warning, type WeatherId } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';

function battle(arenaId: string) {
  return createBattleSession(
    {
      arenaId,
      seed: 'field-hud',
      preset: 'sakura',
      mode: 'pve',
      alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'kairen' } }],
      beta: [
        {
          slotId: 'boss',
          team: 'beta',
          controller: 'ai',
          source: { kind: 'template', templateId: 'stormTempestGiant' },
        },
      ],
    },
    { autoAi: false },
  );
}
const orrery = battle('skyOrrery');
const forge = battle('eclipseForge');
afterAll(() => {
  orrery.dispose();
  forge.dispose();
});
const warning: Warning = {
  id: '27',
  kind: 'storm',
  action: 'stormBolt',
  pattern: 'stormBolt',
  at: { x: 14.25, y: 0, z: 17.25 },
  anchor: 'rod1',
  dueRound: 2,
};
function render(
  weather?: WeatherId,
  lang: 'ru' | 'en' = 'ru',
  scores = [23, 20, 20, 17],
  owner?: string,
  destroyDevices = false,
) {
  const base = weather === 'sakura' || weather === 'eclipse' ? forge : orrery;
  const state = structuredClone(base.getState());
  if (!state.combat) throw new Error('expected combat');
  if (weather) {
    const field: FieldState = {
      weather,
      last20: 1,
      warnings: weather === 'storm' ? [warning] : [],
      usedRound: {},
      ...(owner ? { owner } : {}),
    };
    state.combat.field = field;
  } else delete state.combat.field;
  if (destroyDevices) {
    for (const device of base.content.maps[state.mapId]?.field?.devices ?? []) {
      const prop = state.props[device.prop];
      if (prop) prop.destroyed = true;
    }
  }
  const init = base.vm.initiative();
  const entries = scores.map((initiative, i) => {
    const e = init.entries[i % init.entries.length];
    if (!e) throw new Error('missing initiative');
    return { ...e, initiative, entityId: `p${i}`, slotKey: `p${i}:normal` };
  });
  const session: GameSession = {
    ...base,
    getState: () => state,
    vm: { ...base.vm, initiative: () => ({ ...init, entries }) },
  };
  return renderToString(createElement(GameUI, { session, layout: 'pixel', settings: { lang, uiScale: 1.25 } }));
}
function order(html: string) {
  return Array.from(html.matchAll(/data-init-entity="(p\d+)"|class="(lp-field20)"/g), (m) => m[1] ?? m[2]);
}

describe('Field HUD without WebGL', () => {
  it.each([
    ['rain', 'Дождь', 'Rain'],
    ['storm', 'Гроза', 'Storm'],
    ['fog', '9 м', '9 m'],
    ['sakura', 'Сакура', 'Blossoms'],
    ['eclipse', 'Затмение', 'Eclipse'],
  ] as const)('%s · keyboard disclosure, local rules and no imperial units', (weather, ru, en) => {
    for (const lang of ['ru', 'en'] as const) {
      const html = render(weather, lang);
      const hud = html.match(/<section class="lp-field-hud[\s\S]*?<\/section>/)?.[0] ?? '';
      expect(hud).toContain(`data-weather="${weather}"`);
      expect(hud).toContain(lang === 'ru' ? ru : en);
      expect(hud).toMatch(/<button type="button" aria-controls="([^"]+)" aria-expanded="false"[\s\S]+id="\1" hidden/);
      expect(hud).not.toMatch(/\bft\b|фт|ui\.field\./i);
    }
  });
  it('uses the action DC, a live warning and a non-interactive marker after ties', () => {
    const html = render('storm');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('Р2 · 20 · Ловк. СЛ 14 · Выйти за кольцо · 2d6 · ½');
    expect(html).toContain('Ловкость Сл 14 · 2d6 · Электричество · ½');
    expect(render('storm', 'en')).toContain('R2 · 20 · DEX DC 14 · Leave the ring');
    expect(order(html)).toEqual(['p0', 'p1', 'p2', 'lp-field20', 'p3']);
    expect(html).toMatch(/<li class="lp-field20" aria-label="[^"]+" title="[^"]+">20<\/li>/);
  });
  it('hides clear weather when the last device is gone and the exposed patches are inactive', () => {
    expect(render('clear')).toContain('data-weather="clear"');
    expect(render('clear', 'ru', [], undefined, true)).not.toContain('lp-field-hud');
  });
  it('also handles either empty half and a passive field', () => {
    expect(order(render('sakura', 'ru', [18, 9]))).toEqual(['lp-field20', 'p0', 'p1']);
    expect(order(render('rain', 'ru', [26, 20], 'boss'))).toEqual(['p0', 'p1', 'lp-field20']);
    expect(order(render('fog', 'ru', [18, 9]))).toEqual(['p0', 'p1']);
    expect(render()).not.toMatch(/lp-field-hud|lp-field20/);
  });
  it('mobile rail places all twelve entries inside the scrollport, actions outside', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      const html = render(
        'storm',
        'ru',
        Array.from({ length: 12 }, (_, i) => 24 - i),
      );
      expect(order(html)).toHaveLength(13);
      expect(html).toMatch(
        /lp-hand-rail[\s\S]*lp-initiative-wrap[\s\S]*data-init-entity="p11"[\s\S]*<\/ol><\/div><\/div><button[^>]*lp-hand-vision[\s\S]*aria-label="Меню"/,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
