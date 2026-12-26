import { createMockSession, type GameSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';
import { createT, TContext } from '../src/i18n/useT';
import { TooltipCard } from '../src/tooltip/TooltipLayer';

const render = (props: Parameters<typeof GameUI>[0]) => renderToString(createElement(GameUI, props));

describe('Enemy read-only profile & portrait inspect UI', () => {
  it('renders read-only CharacterSheet for hostile enemy without XP, PartySwitch, or PolicySwitch, showing actions/equipment/description', () => {
    const base = createMockSession('combat');
    const enemy = Object.values(base.getState().entities).find((e) => e.faction === 'hostile');
    if (!enemy) throw new Error('expected hostile enemy');
    const baseSheet = base.vm.characterSheet(enemy.id);
    if (!baseSheet) throw new Error('expected enemy sheet');

    const session: GameSession = {
      ...base,
      vm: {
        ...base.vm,
        characterSheet: (id) =>
          id === enemy.id
            ? {
                ...baseSheet,
                faction: 'hostile',
                isPartyMember: false,
                classes: [],
                cr: 0.5,
                creatureType: 'humanoid',
                description: { text: 'Опытный дозорный с длинным луком.' },
                equipment: [{ slot: 'ranged', name: { text: 'Длинный лук' }, tooltip: { kind: 'item', id: 'bow1' } }],
                actions: [
                  { id: 'rangedAttack', name: { text: 'Выстрел' }, tooltip: { kind: 'action', id: 'rangedAttack' } },
                  {
                    id: 'huntersMark',
                    name: { text: 'Метка охотника' },
                    tooltip: { kind: 'action', id: 'huntersMark' },
                    isSpell: true,
                    spellLevel: 1,
                  },
                ],
                reactions: [
                  {
                    id: 'opportunityAttack',
                    name: { text: 'Атака по возможности' },
                    policy: 'ask',
                    tooltip: { kind: 'reaction', id: 'opportunityAttack' },
                  },
                ],
              }
            : base.vm.characterSheet(id),
      },
    };

    const html = render({ session, layout: 'bg3', initialWindows: { sheet: enemy.id }, settings: { lang: 'ru' } });
    expect(html).toContain('data-sheet-readonly="1"');
    expect(html).toContain('Осмотр');
    expect(html).toContain('ПО 1/2');
    expect(html).toContain('Гуманоид');
    expect(html).toContain('Враг');
    expect(html).toContain('Опытный дозорный с длинным луком.');
    expect(html).toContain('Длинный лук');
    expect(html).toContain('Выстрел');
    expect(html).toContain('Метка охотника');
    expect(html).toContain('Атака по возможности');
    expect(html).not.toContain('lp-partyswitch');
    expect(html).not.toContain('lp-xp');
    expect(html).not.toContain('lp-seg');
    expect(html).not.toMatch(/\bui\.[a-zA-Z]+\.[a-zA-Z.]+/);

    // Enemy with class levels displays class & level instead of CR.
    const classedSession: GameSession = {
      ...base,
      vm: {
        ...base.vm,
        characterSheet: (id) =>
          id === enemy.id
            ? {
                ...baseSheet,
                faction: 'hostile',
                isPartyMember: false,
                classes: [{ classId: 'paladin', level: 3, name: { text: 'Паладин' } }],
              }
            : base.vm.characterSheet(id),
      },
    };
    const classedHtml = render({
      session: classedSession,
      layout: 'bg3',
      initialWindows: { sheet: enemy.id },
      settings: { lang: 'ru' },
    });
    expect(classedHtml).toContain('Паладин 3 · Враг');
    expect(classedHtml).toContain('data-sheet-readonly="1"');
    expect(classedHtml).not.toContain('lp-xp');
  });

  it('PartyPanel exposes profile portrait trigger and separate select trigger; InitiativeBar shows examine button for enemies only', () => {
    const combat = createMockSession('combat');
    const html = render({ session: combat, layout: 'bg3', settings: { lang: 'ru' } });
    expect(html).toContain('data-party-profile="');
    expect(html).toContain('data-party-select="');
    expect(html).toContain('Открыть профиль ·');

    const init = combat.vm.initiative();
    const enemy = init.entries.find((e) => e.faction === 'hostile');
    const ally = init.entries.find((e) => e.faction === 'party');
    if (enemy) expect(html).toContain(`data-init-examine="${enemy.entityId}"`);
    if (ally) expect(html).not.toContain(`data-init-examine="${ally.entityId}"`);
  });

  it('TooltipCard renders clickable Examine (V) button for entity tooltips', () => {
    const onExamine = vi.fn();
    const html = renderToString(
      createElement(
        TContext.Provider,
        { value: createT('ru') },
        createElement(TooltipCard, {
          vm: {
            ref: { kind: 'entity', id: 'corvin' },
            title: { text: 'Корвин' },
            facts: [],
            body: [],
            costs: [],
            reasons: [],
            keywords: [],
          },
          onExamine,
        }),
      ),
    );
    expect(html).toContain('data-tip-examine="corvin"');
    expect(html).toContain('Профиль');
    expect(html).toContain('>V<');
  });

  it('HoverPreview displays long-range disadvantage cleanly without duplicating chip and shows max range for tooFar', () => {
    const base = createMockSession('combat');
    const withHover = (info: ReturnType<typeof base.vm.hoverInfo>) => ({
      ...base,
      vm: { ...base.vm, hoverInfo: () => info },
    });

    const longHtml = render({
      session: withHover({
        mode: 'targeting',
        target: { entity: 'corvin' },
        title: { text: 'Корвин' },
        targetHp: { current: 9876, max: 9999 },
        action: { choice: { action: 'rangedAttack' }, name: { text: 'Выстрел' } },
        hitChance: 0.4,
        cover: 'none',
        highGround: false,
        modifiers: [{ label: { key: 'ui.mod.longRange' }, mode: 'disadvantage' }],
        warnings: [{ kind: 'longRange', text: { key: 'ui.warning.longRange' } }],
        reasons: [],
        valid: true,
        preview: [],
        cursor: 'attack',
      }),
      layout: 'bg3',
      settings: { lang: 'ru' },
    });
    expect(longHtml).not.toContain('9876/9999');
    const shown = base.vm.portrait('corvin')?.hp;
    expect(longHtml).toContain(`${shown?.shown}/${shown?.max}`);
    expect(longHtml).toContain('Дальняя дистанция: помеха');
    expect(longHtml.match(/Дальняя дистанция/g)?.length).toBe(1);
    expect(longHtml).toContain('V · ПКМ — профиль');

    const tooFarHtml = render({
      session: withHover({
        mode: 'targeting',
        target: { entity: 'corvin' },
        cover: 'none',
        highGround: false,
        modifiers: [],
        warnings: [{ kind: 'outOfRange', text: { key: 'ui.warning.outOfRange', params: { m: 24 } } }],
        reasons: [{ code: 'tooFar', params: { m: 24 } }],
        valid: false,
        preview: [],
        cursor: 'invalid',
      }),
      layout: 'bg3',
      settings: { lang: 'ru' },
    });
    expect(tooFarHtml).toContain('Слишком далеко (макс. 24 м)');

    const tooFarEn = render({
      session: withHover({
        mode: 'targeting',
        target: { entity: 'corvin' },
        cover: 'none',
        highGround: false,
        modifiers: [],
        warnings: [{ kind: 'outOfRange', text: { key: 'ui.warning.outOfRange', params: { m: 24 } } }],
        reasons: [{ code: 'tooFar', params: { m: 24 } }],
        valid: false,
        preview: [],
        cursor: 'invalid',
      }),
      layout: 'bg3',
      settings: { lang: 'en' },
    });
    expect(tooFarEn).toContain('Too far (max 24 m)');
  });
});
