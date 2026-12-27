/**
 * Регрессионные тесты Домена 1D:
 * - Портреты говорящих в диалогах (SplitDialogueStage)
 * - Хотбар: фикс размера SVG в .lp-slot__eco/.lp-slot__conc, подложка уровня, разведение uses/level, drawer z-index, .lp-hover bottom, .lp-toasts top
 * - FloatingText: подписка на phase='impact', critFailure, reactionUsed, concentrationLost, immune без "−0", тайминг 1900ms
 * - CutIn: длительность 700ms и контекстные реплики по школам/типам заклинаний и реакций
 * - Инвентарь: актуальный PortraitImg на кукле вместо устаревшего standee
 * - Реакции: знак "−1d8" для Cutting Words (adjustRoll с mul: -1) и отсутствие пустых скобок () для weapon-урона
 * - CharacterSheet: дедупликация "Боевой стиль" и canAuto по usefulness === 'changesOutcome'
 * - Клавиатура: Esc в настройках MainMenu, CLOSE_ORDER с pause выше скрытых окон, модификаторы Ctrl/Meta/Alt и блокировка на модалках/EndScreen
 * - LevelUpPreview поверх EndScreen (z-index: 35) и кнопки Загрузить сохранение / Начать главу заново на EndScreen
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMockSession, type DialogueVM, type GameSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';
import { reactionPromptVM } from '../src/adapters/reaction';
import type { GameEvent, ReactionPrompt } from '../src/gameTypes';
import { createT } from '../src/i18n/useT';
import { handleGameKey, type KeyLike } from '../src/keyboard';
import { CUTIN_DURATION_MS, extractCutIns } from '../src/slots/cutIn';
import { FLOAT_MISS_LIFETIME_MS, floatsFromEvents } from '../src/slots/FloatingText';
import { UiStore } from '../src/store';
import { TipStore } from '../src/tooltip/store';
import { DEFAULT_SETTINGS, type UiWindows } from '../src/types';

const render = (props: Parameters<typeof GameUI>[0]) => renderToString(createElement(GameUI, props));

describe('1D-1: Портреты в диалогах (DialogueView)', () => {
  it('показывает слева портрет и имя говорящего члена отряда, а не фиксированного actor', () => {
    const base = createMockSession('dialogue');
    const baseDlg = base.vm.dialogue();
    if (!baseDlg) throw new Error('expected dialogue fixture');
    const dlg: DialogueVM = {
      ...baseDlg,
      dialogueId: 'caravan_intro',
      actor: 'kairen',
      speaker: { entity: 'pim', name: { text: 'Селена Вейс' }, portrait: 'pim-okar' },
      line: { text: 'Бочки с маслом стоят прямо у задней повозки.' },
      options: [],
      canContinue: true,
    };
    const session: GameSession = {
      ...base,
      vm: { ...base.vm, dialogue: () => dlg, pendingRoll: () => null },
    };
    const html = render({ session, layout: 'bg3' });
    expect(html).toContain('data-speaker-side="left"');
    expect(html).toContain('lp-vn__flank--left is-active');
    expect(html).toContain('lp-vn__flankname lp-title">Селена Вейс');
    expect(html).not.toContain('lp-vn__flankname lp-title">Эйрен Лупродо');
  });
});

describe('1D-2: Хотбар CSS, drawer z-index, .lp-hover и .lp-toasts', () => {
  const css = readFileSync(join(import.meta.dirname, '../src/theme/base.css'), 'utf8');

  it('ограничивает размер SVG внутри .lp-slot__eco и .lp-slot__conc и поднимает .lp-slot__level', () => {
    expect(css).toMatch(/\.lp-slot__eco\s*\{[\s\S]*?font-size:\s*11px;[\s\S]*?line-height:\s*1;[\s\S]*?z-index:\s*2;/);
    expect(css).toMatch(
      /\.lp-slot__eco\s+\.lp-glyph,\s*\.lp-slot__conc\s+\.lp-glyph\s*\{[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;/,
    );
    expect(css).toMatch(
      /\.lp-slot\.is-compact\s+\.lp-slot__eco,\s*\.lp-slot\.is-compact\s+\.lp-slot__conc\s*\{[\s\S]*?font-size:\s*9px;/,
    );
    expect(css).toMatch(/\.lp-slot__level\s*\{[\s\S]*?background:\s*var\(--ui-slot-badge-bg\);[\s\S]*?z-index:\s*2;/);
    expect(css).toMatch(/\.lp-slot__uses\.has-level\s*\{[\s\S]*?bottom:\s*17px;/);
  });

  it('поднимает .lp-area--dock при открытом drawer, использует --ui-targeting-bottom у .lp-hover и сдвигает .lp-toasts ниже инициативы', () => {
    expect(css).toMatch(
      /\.lp-area--dock:has\(\.lp-slot-wrap:hover\s+\.lp-slot__drawer,\s*\.lp-slot-wrap:focus-within\s+\.lp-slot__drawer\)\s*\{[\s\S]*?z-index:\s*9;/,
    );
    expect(css).toMatch(/\.lp-hover\s*\{[\s\S]*?bottom:\s*var\(--ui-targeting-bottom,\s*184px\);/);
    expect(css).toMatch(/\.lp-notices\s*\{[^}]*inset:\s*calc\(var\(--hud-pad\) \+ 134px\)[^}]*flex-direction: column;/);
    expect(css).toMatch(/\.lp-notices > \.lp-layer\s*\{\s*position: static;/);
    expect(css).toMatch(/\.lp-layer--levelup\s*\{[\s\S]*?z-index:\s*35;/);
  });

  it('ставит класс has-level на .lp-slot__uses, когда у слота есть и spellLevel, и uses', () => {
    const base = createMockSession('combat');
    const actor = base.input.actor ?? base.vm.party().members[0]?.id ?? 'pim';
    const hb = base.vm.hotbar(actor);
    const firstTab = hb.tabs[0];
    const firstSlot = firstTab?.slots[0];
    if (!firstTab || !firstSlot) throw new Error('expected hotbar slot');
    const session: GameSession = {
      ...base,
      vm: {
        ...base.vm,
        hotbar: (id) =>
          id === actor
            ? {
                ...hb,
                tabs: [
                  {
                    ...firstTab,
                    slots: [{ ...firstSlot, spellLevel: 2, uses: { current: 1, max: 2 } }, ...firstTab.slots.slice(1)],
                  },
                  ...hb.tabs.slice(1),
                ],
              }
            : base.vm.hotbar(id),
      },
    };
    const html = render({ session, layout: 'bg3' });
    expect(html).toContain('lp-slot__uses has-level');
  });
});

describe('1D-3: FloatingText (phase=impact, critFailure, реакции, концентрация, иммунитет) и CutIn', () => {
  it('обрабатывает critFailure, failure (1900ms), reactionUsed, concentration end и immune без "−0"', () => {
    const session = createMockSession('combat');
    const tRu = createT('ru', session.content.loc as never);
    const tEn = createT('en', session.content.loc as never);
    const events: GameEvent[] = [
      {
        seq: 1,
        t: 'roll',
        roll: {
          id: 'r1',
          kind: 'attack',
          who: 'pim',
          against: 'corvin',
          mode: 'normal',
          d20: [1],
          kept: 1,
          mods: [],
          total: 5,
          target: { kind: 'AC', value: 15 },
          outcome: 'critFailure',
        },
      },
      {
        seq: 2,
        t: 'roll',
        roll: {
          id: 'r2',
          kind: 'attack',
          who: 'pim',
          against: 'corvin',
          mode: 'normal',
          d20: [6],
          kept: 6,
          mods: [],
          total: 10,
          target: { kind: 'AC', value: 15 },
          outcome: 'failure',
        },
      },
      { seq: 3, t: 'reactionUsed', who: 'pim', reaction: 'shield' },
      { seq: 4, t: 'concentration', who: 'pim', op: 'end', actionId: 'bless' },
      {
        seq: 5,
        t: 'damage',
        source: 'pim',
        target: 'corvin',
        amount: 0,
        type: 'fire',
        resisted: 'immune',
        crit: false,
        parts: [],
      },
    ];
    const ru = floatsFromEvents(events, tRu, session.content);
    expect(ru).toContainEqual(
      expect.objectContaining({
        entity: 'corvin',
        text: 'Крит. промах!',
        kind: 'miss',
        crit: true,
        durationMs: FLOAT_MISS_LIFETIME_MS,
      }),
    );
    expect(ru).toContainEqual(
      expect.objectContaining({
        entity: 'corvin',
        text: 'Промах',
        kind: 'miss',
        durationMs: FLOAT_MISS_LIFETIME_MS,
      }),
    );
    expect(ru).toContainEqual(expect.objectContaining({ entity: 'pim', text: 'Щит!', kind: 'info' }));
    expect(ru).toContainEqual(expect.objectContaining({ entity: 'pim', text: 'Концентрация сорвана', kind: 'info' }));
    expect(ru).toContainEqual(expect.objectContaining({ entity: 'corvin', text: 'Иммунитет', kind: 'info' }));
    expect(ru.some((f) => f.text === '−0')).toBe(false);

    const en = floatsFromEvents(events, tEn, session.content);
    expect(en).toContainEqual(expect.objectContaining({ text: 'Fumble!', kind: 'miss', crit: true }));
    expect(en).toContainEqual(expect.objectContaining({ text: 'Concentration lost', kind: 'info' }));
    expect(en).toContainEqual(expect.objectContaining({ text: 'Immune', kind: 'info' }));

    // При смене заклинания концентрации (end + start в одном пакете) не пишем «Концентрация сорвана».
    const swap = floatsFromEvents(
      [
        { seq: 10, t: 'concentration', who: 'pim', op: 'end', actionId: 'bless' },
        { seq: 11, t: 'concentration', who: 'pim', op: 'start', actionId: 'holdPerson' },
      ],
      tRu,
      session.content,
    );
    expect(swap).toEqual([]);
  });

  it('FloatingText подписан на phase === "impact"', () => {
    const src = readFileSync(join(import.meta.dirname, '../src/slots/FloatingText.tsx'), 'utf8');
    expect(src).toContain("if (p.phase !== 'impact') return;");
  });

  it('CutIn длится ~700мс и подбирает тематические реплики для разных заклинаний и реакций', () => {
    expect(CUTIN_DURATION_MS).toBeGreaterThanOrEqual(650);
    expect(CUTIN_DURATION_MS).toBeLessThanOrEqual(720);
    const session = createMockSession('combat');
    const state = session.getState();
    const content = session.content;
    const actor = Object.keys(state.entities).find((id) => state.entities[id]?.faction === 'party') ?? 'pim';
    const fire = extractCutIns(
      [{ seq: 1, t: 'actionDeclared', actor, action: 'burningHands', targets: { entities: [] }, slotLevel: 1 }],
      state,
      content,
    )[0];
    const heal = extractCutIns(
      [{ seq: 2, t: 'actionDeclared', actor, action: 'cureWounds', targets: { entities: [actor] }, slotLevel: 1 }],
      state,
      content,
    )[0];
    const shieldRx = extractCutIns([{ seq: 3, t: 'reactionUsed', who: actor, reaction: 'shield' }], state, content)[0];
    expect(fire?.shout).toMatchObject({ key: 'ui.cutin.shout.fire' });
    expect(heal?.shout).toMatchObject({ key: 'ui.cutin.shout.radiant' });
    expect(shieldRx?.shout).toMatchObject({ key: 'ui.cutin.shout.reactionDefense' });
  });
});

describe('1D-4: Инвентарь, Cutting Words, CharacterSheet, клавиатура и EndScreen', () => {
  it('Inventory Paperdoll использует PortraitImg (не устаревший standee)', () => {
    const html = render({
      session: createMockSession('combat'),
      layout: 'bg3',
      initialWindows: { inventory: { owner: 'kairen' } },
    });
    expect(html).toContain('lp-doll__figure lp-portrait-frame');
    expect(html).toContain('lp-portrait-img');
    expect(html).not.toContain('/standees/');
  });

  it('reactionPromptVM показывает "−1d8" для Cutting Words (mul: -1) и не рендерит пустые скобки () при weapon-уроне', () => {
    const base = createMockSession('combat');
    const t = createT('ru', base.content.loc as never);
    const cuttingWords: GameSession['content']['reactions'][string] = {
      id: 'cuttingWords',
      name: 'ui.reaction.title',
      description: 'ui.reaction.title',
      window: 'afterRoll',
      scope: 'self',
      if: { p: 'attack' },
      cost: [{ res: 'reaction', amount: 1 }],
      prompt: 'ask',
      usefulness: 'changesOutcome',
      source: 'SRD 5.2.1',
      license: 'CC-BY-4.0',
      do: [{ e: 'adjustRoll', add: { mul: [{ resourceDie: 'bardicInspiration' }, -1] } }],
    };
    const prompt: ReactionPrompt = {
      id: 'cw-1',
      who: 'pim',
      reaction: 'cuttingWords',
      window: 'afterRoll',
      trigger: { actor: 'corvin', target: 'kairen' },
    } as ReactionPrompt;
    const baseRes = base.vm.resources('pim');
    const session: GameSession = {
      ...base,
      content: { ...base.content, reactions: { ...base.content.reactions, cuttingWords } },
      getState: () => ({ ...base.getState(), pendingReaction: prompt }),
      vm: {
        ...base.vm,
        resources: (id) =>
          id === 'pim'
            ? {
                ...baseRes,
                pools: [
                  ...baseRes.pools,
                  {
                    id: 'bardicInspiration',
                    name: { text: 'Вдохновение' },
                    current: 3,
                    max: 4,
                    die: '1d8',
                    recharge: 'shortRest',
                    tooltip: { kind: 'feature', id: 'bardicInspiration' },
                  },
                ],
              }
            : base.vm.resources(id),
      },
    };
    const vm = reactionPromptVM(session);
    expect(vm?.effect ? t(vm.effect.text) : '').toContain('−1d8');
    expect(vm?.effect ? t(vm.effect.text) : '').not.toContain('+1d8');

    const weaponSaveRx: GameSession['content']['reactions'][string] = {
      ...cuttingWords,
      id: 'weaponSave',
      do: [
        {
          e: 'save',
          who: 'attacker',
          ability: 'dex',
          dc: 14,
          onFail: [{ e: 'damage', to: 'attacker', amount: { dice: '2d6' }, type: 'weapon' }],
        },
      ],
    };
    const session2: GameSession = {
      ...session,
      content: { ...base.content, reactions: { ...base.content.reactions, weaponSave: weaponSaveRx } },
      getState: () => ({ ...base.getState(), pendingReaction: { ...prompt, reaction: 'weaponSave' } }),
    };
    const vm2 = reactionPromptVM(session2);
    const text2 = vm2?.effect ? t(vm2.effect.text) : '';
    expect(text2).toContain('2d6');
    expect(text2).not.toContain('()');
  });

  it('CharacterSheet скрывает дубль "Боевой стиль" и отключает "Авто" для opportunityAttack', () => {
    const base = createMockSession('combat');
    const baseSheet = base.vm.characterSheet('kairen');
    if (!baseSheet) throw new Error('expected kairen sheet');
    const session: GameSession = {
      ...base,
      vm: {
        ...base.vm,
        characterSheet: (id) =>
          id === 'kairen'
            ? {
                ...baseSheet,
                features: [
                  {
                    id: 'fightingStyle',
                    name: { text: 'Боевой стиль' },
                    tooltip: { kind: 'feature', id: 'fightingStyle' },
                  },
                  {
                    id: 'defense',
                    name: { text: 'Боевой стиль: оборона' },
                    tooltip: { kind: 'feature', id: 'defense' },
                  },
                ],
                reactions: [
                  {
                    id: 'opportunityAttack',
                    name: { text: 'Атака по возможности' },
                    policy: 'ask',
                    tooltip: { kind: 'reaction', id: 'opportunityAttack' },
                  },
                  {
                    id: 'shield',
                    name: { text: 'Щит' },
                    policy: 'ask',
                    tooltip: { kind: 'reaction', id: 'shield' },
                  },
                ],
              }
            : base.vm.characterSheet(id),
      },
    };
    const html = render({ session, layout: 'bg3', initialWindows: { sheet: 'kairen' } });
    expect(html).toContain('Боевой стиль: оборона');
    expect(html).not.toContain('>Боевой стиль<');
    // У opportunityAttack кнопка «Авто, если спасёт» отключена (disabled="").
    expect(html).toMatch(/disabled=""[^>]*>Авто, если спасёт/);
  });

  it('keyboard: Esc закрывает настройки из MainMenu; Ctrl/Meta/Alt и модалки/EndScreen блокируют хоткеи', () => {
    const makeKey = (code: string, over: Partial<KeyLike> = {}): KeyLike => ({
      code,
      repeat: false,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      target: { tagName: 'BODY' },
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...over,
    });

    const run = (windows: UiWindows, mode: 'combat' | 'ended' = 'combat') => {
      const keys: string[] = [];
      const ui = new UiStore({
        windows,
        settings: DEFAULT_SETTINGS,
        preview: null,
        pinnedHover: null,
        focusRoll: null,
        toasts: [],
        scale: 1,
      });
      const tips = new TipStore();
      const closeTop = vi.fn(() => {
        for (const k of ['settings', 'pause', 'levelUp', 'inventory', 'sheet', 'logExpanded'] as (keyof UiWindows)[]) {
          if (ui.get().windows[k]) {
            ui.update((s) => ({ ...s, windows: { ...s.windows, [k]: undefined } }));
            return true;
          }
        }
        return false;
      });
      const session = {
        getState: () => ({ mode }),
        vm: { hoverInfo: () => null, pendingRoll: () => null, dialogue: () => null },
        input: { key: (code: string) => keys.push(code) },
      } as unknown as GameSession;
      return {
        ui,
        keys,
        press: (code: string, over?: Partial<KeyLike>) =>
          handleGameKey(makeKey(code, over), { session, tips, ui, closeTop, send: () => true }),
      };
    };

    // Esc закрывает настройки, открытые из MainMenu, не трогая само MainMenu.
    const mm = run({ mainMenu: true, settings: true });
    mm.press('Escape');
    expect(mm.ui.get().windows.settings).toBeUndefined();
    expect(mm.ui.get().windows.mainMenu).toBe(true);

    // Pause выше скрытого sheet: Esc закрывает pause, а не sheet за ним.
    const ps = run({ pause: true, sheet: 'pim' });
    ps.press('Escape');
    expect(ps.ui.get().windows.pause).toBeUndefined();
    expect(ps.ui.get().windows.sheet).toBe('pim');

    // Ctrl/Meta/Alt не открывают лист/инвентарь/хотбар.
    const mod = run({});
    mod.press('KeyC', { metaKey: true });
    mod.press('KeyI', { ctrlKey: true, shiftKey: true });
    mod.press('Digit1', { altKey: true });
    expect(mod.keys).toEqual([]);

    // Модалка и EndScreen блокируют боевые хоткеи.
    const inModal = run({ sheet: 'pim' });
    inModal.press('Digit1');
    inModal.press('Space');
    expect(inModal.keys).toEqual([]);

    const ended = run({}, 'ended');
    ended.press('Digit1');
    ended.press('KeyC');
    ended.press('Space');
    expect(ended.keys).toEqual([]);
  });

  it('EndScreen кампании показывает кнопки «Загрузить сохранение» и «Начать главу заново»', () => {
    const html = render({
      session: createMockSession('end'),
      layout: 'bg3',
      hub: {
        onQuickLoad: () => {},
        canQuickLoad: true,
        onNewGame: () => {},
        onMainMenu: () => {},
      },
    });
    expect(html).toContain('Загрузить сохранение');
    expect(html).toContain('Начать главу заново');
    expect(html).toContain('В главное меню');
    expect(html).toContain('lp-layer--levelup');
  });
});
