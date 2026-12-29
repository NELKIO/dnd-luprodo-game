/**
 * Тесты Потока 2D:
 * - Правая зона нижней панели: кнопки «Атмосфера» и «Скорость неписей» (1x → 1.5x → 2x → 1x) в бою и в исследовании
 * - Стак одинаковых зелий в хотбаре (×N) с сохранением altAction (выпить / бросить) и выбором первого доступного itemId
 * - Индикатор призванного союзника (Духовное оружие) и переключение хода в InitiativeBar
 */
import { createMockSession, type GameSession, type HotbarSlotVM } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameUI } from '../src/App';
import { createArt } from '../src/art';
import { glyphFor } from '../src/components/Art';
import { UI_STRINGS } from '../src/i18n/useT';
import { nextNpcSpeed, stackHotbarSlots } from '../src/slots/Hotbar';

const render = (props: Parameters<typeof GameUI>[0]) => renderToString(createElement(GameUI, props));

function makePotionSlot(overrides: Partial<HotbarSlotVM> & { id: string; itemId: string }): HotbarSlotVM {
  const { id, itemId, ...rest } = overrides;
  return {
    id,
    choice: { action: 'drinkPotion', itemId },
    tier: 'primary',
    name: { key: 'content.core-srd521.item.potionOfHealing.name' },
    icon: 'potion-of-healing',
    economy: 'bonus',
    costs: [],
    enabled: true,
    reasons: [],
    concentration: false,
    uses: { current: 1, max: 1 },
    usesDisplay: 'count',
    targeting: 'self',
    tags: ['item'],
    active: false,
    tooltip: { kind: 'action', id: 'drinkPotion', actor: 'kairen', itemId },
    ...rest,
  };
}

describe('2D-1: Правая зона нижней панели (Атмосфера + Скорость неписей)', () => {
  it('nextNpcSpeed циклически переключает 1 → 1.5 → 2 → 1', () => {
    expect(nextNpcSpeed(1)).toBe(1.5);
    expect(nextNpcSpeed(1.5)).toBe(2);
    expect(nextNpcSpeed(2)).toBe(1);
  });

  it('рендерит обе кнопки под «Конец хода» в бою и сохраняет их в исследовании', () => {
    const combatHtml = render({
      session: createMockSession('combat'),
      layout: 'bg3',
      preset: 'sakura',
      npcSpeed: 1,
      settings: { lang: 'ru' },
    });
    expect(combatHtml).toContain('lp-dock-right');
    expect(combatHtml).toContain('lp-endturn');
    expect(combatHtml).toContain('data-dock-atmosphere="sakura"');
    expect(combatHtml).toContain('Атмосфера: Сакура · F9');
    expect(combatHtml).toContain('data-dock-npc-speed="1"');
    expect(combatHtml).toContain('>1x<');
    expect(combatHtml).not.toContain('lp-dock-tool--speed is-boosted');

    // В исследовании «Конец хода» скрыта, но .lp-dock-tools остаётся доступной.
    const exploreHtml = render({
      session: createMockSession('start'),
      layout: 'bg3',
      preset: 'twilight',
      npcSpeed: 2,
      settings: { lang: 'en' },
    });
    expect(exploreHtml).not.toContain('lp-endturn');
    expect(exploreHtml).toContain('lp-dock-right');
    expect(exploreHtml).toContain('data-dock-atmosphere="twilight"');
    expect(exploreHtml).toContain('Atmosphere: Twilight · F9');
    expect(exploreHtml).toContain('data-dock-npc-speed="2"');
    expect(exploreHtml).toContain('lp-dock-tool--speed is-boosted');
    expect(exploreHtml).toContain('>2x<');
    expect(exploreHtml).not.toMatch(/\bui\.[a-zA-Z]+\.[a-zA-Z.]+/);
  });

  it('кнопка скорости кликабельна (не disabled) даже во время хода противника и подсвечивается на 1.5x', () => {
    const base = createMockSession('combat');
    const actor = base.input.actor ?? base.vm.party().members[0]?.id ?? 'pim';
    const hb = base.vm.hotbar(actor);
    const session: GameSession = {
      ...base,
      vm: {
        ...base.vm,
        hotbar: (id) =>
          id === actor
            ? {
                ...hb,
                endTurn: { visible: false, enabled: false, reasons: [{ code: 'notYourTurn' }] },
              }
            : base.vm.hotbar(id),
      },
    };
    const html = render({ session, layout: 'bg3', npcSpeed: 1.5, settings: { lang: 'ru' } });
    expect(html).toContain('lp-endturn is-waiting');
    expect(html).toContain('data-dock-npc-speed="1.5"');
    expect(html).toContain('is-boosted');
    expect(html).toContain('>1.5x<');
    const speedBtn = /<button[^>]*data-dock-npc-speed="1\.5"[^>]*>/.exec(html)?.[0] ?? '';
    expect(speedBtn).not.toContain('disabled');
  });
});

describe('2D-2: Стак одинаковых зелий в хотбаре', () => {
  it('схлопывает 2 одинаковых зелья лечения в один слот ×2, сохраняя throwPotion и выбирая первый доступный itemId', () => {
    const p1 = makePotionSlot({ id: 'drinkPotion@p1', itemId: 'pot-1', enabled: false, hotkey: '7' });
    const p2 = makePotionSlot({ id: 'drinkPotion@p2', itemId: 'pot-2', enabled: true });
    const t1 = makePotionSlot({
      id: 'throwPotion@p1',
      itemId: 'pot-1',
      choice: { action: 'throwPotion', itemId: 'pot-1' },
      icon: 'throw-potion',
      name: { key: 'content.core-srd521.action.throwPotion.name' },
      tooltip: { kind: 'action', id: 'throwPotion', actor: 'kairen', itemId: 'pot-1' },
    });
    const t2 = makePotionSlot({
      id: 'throwPotion@p2',
      itemId: 'pot-2',
      choice: { action: 'throwPotion', itemId: 'pot-2' },
      icon: 'throw-potion',
      name: { key: 'content.core-srd521.action.throwPotion.name' },
      tooltip: { kind: 'action', id: 'throwPotion', actor: 'kairen', itemId: 'pot-2' },
    });
    const greater = makePotionSlot({
      id: 'drinkPotion@g1',
      itemId: 'pot-g1',
      name: { text: 'Greater Healing Potion' },
    });

    const stacked = stackHotbarSlots([p1, p2, t1, t2, greater]);
    expect(stacked).toHaveLength(3);

    const drink = stacked[0];
    expect(drink?.choice).toEqual({ action: 'drinkPotion', itemId: 'pot-2' });
    expect(drink?.uses).toEqual({ current: 2, max: 2 });
    expect(drink?.usesDisplay).toBe('count');
    expect(drink?.hotkey).toBe('7');
    expect(drink?.tooltip).toEqual({ kind: 'action', id: 'drinkPotion', actor: 'kairen', itemId: 'pot-2' });

    const thrown = stacked[1];
    expect(thrown?.choice).toEqual({ action: 'throwPotion', itemId: 'pot-1' });
    expect(thrown?.uses).toEqual({ current: 2, max: 2 });
    expect(thrown?.usesDisplay).toBe('count');

    const other = stacked[2];
    expect(other?.choice.itemId).toBe('pot-g1');
    expect(other?.uses).toEqual({ current: 1, max: 1 });
  });

  it('рендерит дубликаты зелий в Hotbar как одну кнопку с ×2', () => {
    const base = createMockSession('combat');
    const actor = base.input.actor ?? base.vm.party().members[0]?.id ?? 'pim';
    const hb = base.vm.hotbar(actor);
    const p1 = makePotionSlot({ id: 'drinkPotion@p1', itemId: 'pot-1', name: { text: 'Зелье лечения' } });
    const p2 = makePotionSlot({ id: 'drinkPotion@p2', itemId: 'pot-2', name: { text: 'Зелье лечения' } });
    const session: GameSession = {
      ...base,
      vm: {
        ...base.vm,
        hotbar: (id) =>
          id === actor
            ? {
                ...hb,
                tabs: [{ id: 'items', label: { key: 'ui.hotbar.tab.items' }, slots: [p1, p2] }],
              }
            : base.vm.hotbar(id),
      },
    };
    const html = render({ session, layout: 'bg3', settings: { lang: 'ru' } });
    const matches = html.match(/aria-label="Зелье лечения"/g) ?? [];
    expect(matches).toHaveLength(1);
    expect(html).toContain('×2');
    expect(html).not.toContain('×1');
  });
});

describe('2D-3: Индикатор призывов в полосе инициативы (InitiativeBar)', () => {
  it('выделяет призванного союзника (Духовное оружие) с иконкой и переключением хода', () => {
    const base = createMockSession('combat');
    const st = base.getState();
    const baseInit = base.vm.initiative();
    const templateEnt = st.entities[st.party.members[0] ?? 'kairen'];
    if (!templateEnt) throw new Error('expected party entity');
    const summonId = 'summon-spiritual-weapon-1';
    const summonEnt = {
      ...templateEnt,
      id: summonId,
      templateId: 'spiritual_weapon',
      modelKey: 'spiritual_weapon',
      name: { text: 'Духовное оружие' },
      faction: 'party' as const,
      portrait: undefined,
    };
    const session: GameSession = {
      ...base,
      getState: () => ({
        ...st,
        entities: { ...st.entities, [summonId]: summonEnt },
      }),
      vm: {
        ...base.vm,
        initiative: () => ({
          ...baseInit,
          entries: [
            ...baseInit.entries,
            {
              entityId: summonId,
              slotKey: `${summonId}:normal`,
              name: { text: 'Духовное оружие' },
              faction: 'party',
              initiative: 15,
              current: false,
              acted: false,
              life: 'alive',
              linkedWithPrev: true,
              inTurnGroup: true,
              canSwitchTurn: true,
              hp: { current: 20, max: 20, temp: 0, shown: 20 },
              ac: 14,
            },
          ],
        }),
      },
    };
    const html = render({ session, layout: 'bg3', settings: { lang: 'ru' } });
    expect(html).toContain(`data-init-entity="${summonId}"`);
    expect(html).toContain('data-summon="1"');
    expect(html).toContain('is-summon');
    expect(html).toContain('is-turn-switchable');
    expect(html).toContain('lp-init__summon');
    expect(html).toContain('lp-init__summon-art');
    expect(html).toContain('Клик — переключить ход на этого героя');
  });

  it('распознаёт spiritualWeaponToken по ent.summon / isSummon и маппит иконки на spectral-blade / spectralBlade', () => {
    const art = createArt({ icons: { 'spectral-blade': 'icons/icon-spectral-blade.webp' } }, '/assets', 'painted');
    for (const key of [
      'spiritual-weapon',
      'spiritualWeaponToken',
      'spiritualWeaponStrike',
      'spiritual-weapon-strike',
    ]) {
      expect(art.icon(key), `art.icon(${key})`).toBe('/assets/art/icons/icon-spectral-blade.webp');
      expect(glyphFor(key), `glyphFor(${key})`).toBe('spectralBlade');
    }

    const base = createMockSession('combat');
    const st = base.getState();
    const baseInit = base.vm.initiative();
    const templateEnt = st.entities[st.party.members[0] ?? 'kairen'];
    if (!templateEnt) throw new Error('expected party entity');
    const summonId = 'summon:tamir:spiritualWeaponToken:99';
    const summonEnt = {
      ...templateEnt,
      id: summonId,
      templateId: 'spiritualWeaponToken',
      modelKey: 'spiritual-weapon',
      name: { text: 'Духовное оружие' },
      faction: 'party' as const,
      portrait: 'spiritual-weapon',
      summon: { ownerId: 'tamir', sourceAction: 'spiritualWeapon', ephemeral: true, spellMod: 4, proficiency: 3 },
    };
    const session: GameSession = {
      ...base,
      getState: () => ({ ...st, entities: { ...st.entities, [summonId]: summonEnt } }),
      vm: {
        ...base.vm,
        initiative: () => ({
          ...baseInit,
          entries: [
            ...baseInit.entries,
            {
              entityId: summonId,
              slotKey: `${summonId}:normal`,
              name: { text: 'Духовное оружие' },
              portrait: 'spiritual-weapon',
              faction: 'party',
              initiative: 15,
              current: false,
              acted: false,
              life: 'alive',
              linkedWithPrev: true,
              isSummon: true,
              inTurnGroup: true,
              canSwitchTurn: true,
              hp: { current: 20, max: 20, temp: 0, shown: 20 },
              ac: 14,
            },
          ],
        }),
      },
    };
    const html = render({ session, layout: 'bg3', settings: { lang: 'ru' } });
    expect(html).toContain(`data-init-entity="${summonId}"`);
    expect(html).toContain('data-summon="1"');
    expect(html).toContain('lp-init__summon-art');
  });

  it('локализует все 14 стандартных типов существ D&D 5e/2024 включая construct (RU/EN)', () => {
    const types = [
      'aberration',
      'beast',
      'celestial',
      'construct',
      'dragon',
      'elemental',
      'fey',
      'fiend',
      'giant',
      'humanoid',
      'monstrosity',
      'ooze',
      'plant',
      'undead',
    ] as const;
    for (const ct of types) {
      const key = `ui.creatureType.${ct}`;
      expect(UI_STRINGS.ru[key], `missing RU ${key}`).toBeTruthy();
      expect(UI_STRINGS.en[key], `missing EN ${key}`).toBeTruthy();
    }
    expect(UI_STRINGS.ru['ui.creatureType.construct']).toBe('Конструкт');
    expect(UI_STRINGS.en['ui.creatureType.construct']).toBe('Construct');
  });

  it('рендерит иконку Духовного оружия в ActorCard хотбара вместо монограммы «Д»', () => {
    const base = createMockSession('combat');
    const st = base.getState();
    const actor = base.input.actor ?? st.party.members[0] ?? 'kairen';
    const basePortrait = base.vm.portrait(actor);
    const templateEnt = st.entities[actor];
    if (!basePortrait || !templateEnt) throw new Error('expected active actor portrait');
    const summonId = 'summon:tamir:spiritualWeaponToken:7';
    const summonEnt = {
      ...templateEnt,
      id: summonId,
      templateId: 'spiritualWeaponToken',
      modelKey: 'spiritual-weapon',
      name: { text: 'Духовное оружие' },
      faction: 'party' as const,
      portrait: 'spiritual-weapon',
      summon: { ownerId: 'tamir', sourceAction: 'spiritualWeapon', ephemeral: true, spellMod: 4, proficiency: 3 },
    };
    const session: GameSession = {
      ...base,
      input: { ...base.input, actor: summonId },
      getState: () => ({ ...st, entities: { ...st.entities, [summonId]: summonEnt } }),
      vm: {
        ...base.vm,
        portrait: (id) =>
          id === summonId
            ? {
                ...basePortrait,
                id: summonId,
                name: { text: 'Духовное оружие' },
                portrait: 'spiritual-weapon',
              }
            : base.vm.portrait(id),
        hotbar: (id) => (id === summonId ? base.vm.hotbar(actor) : base.vm.hotbar(id)),
      },
    };
    const html = render({ session, layout: 'bg3', settings: { lang: 'ru' } });
    const actorCardFrame = /<div class="lp-actorcard__frame lp-portrait-frame">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
    expect(actorCardFrame).toContain('lp-portrait-img--icon');
    expect(actorCardFrame).toContain('lp-portrait-icon');
    expect(actorCardFrame).not.toContain('lp-monogram');
  });

  it('stackHotbarSlots выбирает enabled-дубликат и сохраняет hotkey первого слота при разных клавишах', () => {
    const disabledFirst = makePotionSlot({
      id: 'drinkPotion@d1',
      itemId: 'pot-disabled',
      enabled: false,
      hotkey: '7',
    });
    const enabledSecond = makePotionSlot({
      id: 'drinkPotion@e2',
      itemId: 'pot-enabled',
      enabled: true,
      hotkey: '8',
    });
    const [stacked] = stackHotbarSlots([disabledFirst, enabledSecond]);
    expect(stacked?.enabled).toBe(true);
    expect(stacked?.choice).toEqual({ action: 'drinkPotion', itemId: 'pot-enabled' });
    expect(stacked?.tooltip).toEqual({ kind: 'action', id: 'drinkPotion', actor: 'kairen', itemId: 'pot-enabled' });
    expect(stacked?.hotkey).toBe('7');
    expect(stacked?.uses).toEqual({ current: 2, max: 2 });
  });
});
