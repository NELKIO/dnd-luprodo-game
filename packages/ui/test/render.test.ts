import { CHECKPOINT_IDS, createMockSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameUI } from '../src/App';
import type { ReactionPrompt } from '../src/gameTypes';
import { SLOT_NAMES, UI_LAYOUT_IDS, type UiOverrides, type UiWindows } from '../src/types';

const render = (props: Parameters<typeof GameUI>[0]) => renderToString(createElement(GameUI, props));

describe('GameUI: все контрольные точки во всех раскладках', () => {
  for (const layout of UI_LAYOUT_IDS)
    for (const cp of CHECKPOINT_IDS)
      it(`${layout} · ${cp}`, () => {
        const html = render({ session: createMockSession(cp), layout });
        expect(html).toContain(`lp-ui--${layout}`);
        expect(html).not.toMatch(/\bui\.[a-zA-Z]+\.[a-zA-Z.]+/); // нет непереведённых ключей кита
        if (cp === 'combat') expect(html).toContain('lp-hotbar');
        if (cp === 'dialogue') expect(html).toContain('lp-dlg');
        if (cp === 'roll') expect(html).toContain('lp-d20');
        if (cp === 'end') expect(html).toContain('lp-end');
      });
});

describe('GameUI: окна и сцены', () => {
  const cases: [string, UiWindows, string][] = [
    ['лист персонажа', { sheet: 'pim' }, 'lp-sheet'],
    ['инвентарь с куклой', { inventory: { owner: 'kairen' } }, 'lp-doll'],
    ['повышение уровня', { levelUp: 'kairen' }, 'lp-levelup'],
    ['пауза', { pause: true }, 'lp-pause'],
    ['настройки с домашними правилами', { pause: true, settings: true }, 'lp-settings'],
    ['главное меню', { mainMenu: true }, 'lp-mainmenu'],
  ];
  for (const [name, windows, cls] of cases)
    it(name, () => {
      const html = render({
        session: createMockSession('combat'),
        layout: 'bg3',
        initialWindows: windows,
        settings: { lang: 'en' },
      });
      expect(html).toContain(cls);
      expect(html).not.toMatch(/\bui\.[a-zA-Z]+\.[a-zA-Z.]+/);
    });

  it('окно реакции с объяснением (UX-5)', () => {
    const base = createMockSession('combat');
    const prompt = {
      id: 'p',
      who: 'pim',
      reaction: 'shield',
      window: 'afterRoll',
      trigger: { actor: 'corvin', target: 'pim' },
      options: ['1'],
    } as ReactionPrompt;
    const session = { ...base, getState: () => ({ ...base.getState(), pendingReaction: prompt }) };
    const html = render({ session, layout: 'diablo' });
    expect(html).toContain('lp-reaction');
    expect(html).toMatch(/КД \d+ → \d+/);
  });

  it('слот можно заменить через overrides', () => {
    const overrides: Partial<UiOverrides> = { Hotbar: () => createElement('div', { className: 'my-hotbar' }) };
    const html = render({ session: createMockSession('combat'), layout: 'pixel', overrides: overrides as UiOverrides });
    expect(html).toContain('my-hotbar');
    expect(html).not.toContain('lp-hotbar__grid');
    expect(SLOT_NAMES).toContain('Hotbar');
  });
});
