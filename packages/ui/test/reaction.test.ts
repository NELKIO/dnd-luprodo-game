import { createMockSession, createSession, type GameSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameUI } from '../src/App';
import { reactionPromptVM } from '../src/adapters/reaction';
import type { ReactionPrompt } from '../src/gameTypes';
import { createT } from '../src/i18n/useT';

const seed = createSession({ checkpoint: 'combat', autoAi: false });
const content = seed.content;
seed.dispose();

function pending(reaction: string, options: string[]): GameSession {
  const base = createMockSession('combat');
  const state = base.getState();
  const foe = state.entities.bandit1;
  expect.assert(foe);
  state.entities['foe:1'] = { ...foe, id: 'foe:1', name: 'content.core-srd521.creature.goblin.name' };
  state.entities['2'] = { ...foe, id: '2', name: { text: 'Nina' } };
  const prompt: ReactionPrompt = { id: 'p', who: 'pim', window: 'onHit', reaction, trigger: {}, options };
  return { ...base, content, getState: () => ({ ...state, pendingReaction: prompt }) };
}

describe('ReactionPrompt choices', () => {
  it.each([
    {
      reaction: 'openHandTechnique',
      options: ['addle', 'push', 'topple'],
      en: ['Technique', 'Addle', 'Push', 'Topple'],
      ru: ['Приём', 'Замешательство', 'Толчок', 'Подсечка'],
    },
    {
      reaction: 'cunningStrike',
      options: ['cunningStrikeTrip', 'cunningStrikeKnockOut'],
      en: ['Effect', 'Cunning Strike: Trip', 'Cunning Strike: Knock Out'],
      ru: ['Эффект', 'Хитрый удар: подсечка', 'Хитрый удар: Нокаут'],
    },
    {
      reaction: 'boonOfFate',
      options: ['add', 'subtract'],
      en: ['Roll modifier', 'Add 2d4', 'Subtract 2d4'],
      ru: ['Модификатор броска', 'Прибавить 2d4', 'Вычесть 2d4'],
    },
    {
      reaction: 'deflectRedirect',
      options: ['foe:1', '2', 'missing-id'],
      en: ['Target', 'Goblin', 'Nina', 'Option 3'],
      ru: ['Цель', 'Гоблин', 'Nina', 'Вариант 3'],
    },
    {
      reaction: 'energyRedirection',
      options: ['fire:foe:1', 'cold:2'],
      en: ['Damage and target', 'Fire → Goblin', 'Cold → Nina'],
      ru: ['Тип урона и цель', 'Огонь → Гоблин', 'Холод → Nina'],
    },
    { reaction: 'portent', options: ['2', '17'], en: ['d20', '2', '17'], ru: ['d20', '2', '17'] },
    { reaction: 'shield', options: ['1', 'slot:2'], en: ['Slot', 'I', 'II'], ru: ['Ячейка', 'I', 'II'] },
  ])('localizes $reaction without changing the command values', ({ reaction, options, en, ru }) => {
    const vm = reactionPromptVM(pending(reaction, options));
    expect.assert(vm);
    expect(vm.options.map((o) => o.id)).toEqual(options);
    for (const lang of ['en', 'ru'] as const) {
      const t = createT(lang, content.loc);
      expect([t(vm.optionHeading), ...vm.options.map((o) => t(o.label))]).toEqual(lang === 'en' ? en : ru);
    }
  });

  it('shows the localized damage type and recipient even when there is only one possible redirect', () => {
    const session = pending('energyRedirection', ['fire:foe:1']);
    const html = renderToString(createElement(GameUI, { session, layout: 'bg3', settings: { lang: 'en' } }));
    expect(html).toContain('lp-reaction__optlabel">Damage and target</span>');
    expect(html).toContain('Fire → Goblin');
    expect(html).not.toContain('fire:foe:1');
  });
});
