import { createMockSession, type GameSession, type HoverInfoVM, type InputSnapshot } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { GameUI } from '../src/App';
import { allowEndTurn, installCombatSafety } from '../src/combatSafety';
import { type UiApi, UiContext } from '../src/context';
import type { RollBreakdown } from '../src/gameTypes';
import { createT, TContext } from '../src/i18n/useT';
import { handleGameKey } from '../src/keyboard';
import { atLogEnd, clippedLogStart, LogCatchUp, RollDetail, unreadLines } from '../src/slots/CombatLog';
import { EndTurnBanner, Hotbar } from '../src/slots/Hotbar';
import { changeTargetingOption } from '../src/slots/TargetingOptions';
import { SessionTicker, UiStore } from '../src/store';
import { TipStore } from '../src/tooltip/store';
import { DEFAULT_SETTINGS } from '../src/types';

const render = (session: GameSession) => renderToString(createElement(GameUI, { session, layout: 'diablo' }));
const summary = {
  withoutTotal: 14,
  withTotal: 16,
  target: 16,
  mods: [{ label: { text: 'Благословение' }, value: 2, dice: '1d4' }],
};
const roll: RollBreakdown = {
  id: 'hit',
  who: 'pim',
  kind: 'attack',
  mode: 'normal',
  d20: [14],
  kept: 14,
  total: 16,
  mods: summary.mods,
  target: { kind: 'AC', value: 16 },
  outcome: 'success',
};
const target: HoverInfoVM = {
  mode: 'targeting',
  target: { entity: 'corvin' },
  title: { text: 'Test' },
  cover: 'none',
  highGround: false,
  modifiers: [],
  warnings: [],
  reasons: [],
  valid: true,
  preview: [],
  cursor: 'attack',
};

describe('end turn confirmation', () => {
  function setup(actionUsed = 0, attacksLeft = 0) {
    const session = createMockSession('combat');
    const state = structuredClone(session.getState());
    expect.assert(state.combat);
    state.combat.turn.actionUsed = actionUsed;
    state.combat.turn.attacksLeft = attacksLeft;
    session.debug.load(state);
    const ui = new UiStore({
      settings: DEFAULT_SETTINGS,
      windows: {},
      scale: 1,
      preview: null,
      pinnedHover: null,
      focusRoll: null,
      toasts: [],
    });
    onTestFinished(installCombatSafety(session, ui));
    const tips = new TipStore();
    const press = (code = 'Space') =>
      handleGameKey(
        {
          code,
          repeat: false,
          shiftKey: false,
          ctrlKey: false,
          altKey: false,
          metaKey: false,
          target: null,
          defaultPrevented: false,
          preventDefault() {},
        },
        { session, ui, tips, closeTop: () => false, send: () => false },
      );
    const html = (lang: 'ru' | 'en' = 'ru', mobile = false) => {
      const value = { session, store: ui, mobile, ticker: new SessionTicker(session) } as UiApi;
      return renderToString(
        createElement(
          TContext.Provider,
          { value: createT(lang) },
          createElement(
            UiContext.Provider,
            { value },
            createElement(EndTurnBanner),
            createElement(Hotbar, { session, layout: 'diablo', slot: 'Hotbar' }),
          ),
        ),
      );
    };
    const actor = () => session.getState().combat?.turn.actorId;
    return { session, ui, actor, press, html };
  }

  it('explains an unused action and highlights the button until a second Space ends the turn', () => {
    const { actor, press, html } = setup(0, 1);
    const before = actor();
    press();
    expect(actor()).toBe(before);
    const first = html();
    expect(first).toContain('role="status" aria-live="assertive"');
    expect(first).toContain('lp-endturn-banner');
    expect(first).toContain('lp-endturn is-ready is-confirming');
    expect(first).toContain('нажмите <kbd class="lp-kbd">Space</kbd>');
    expect(first.replace(/<[^>]*>/g, '')).toContain('Осталось действие — нажмите Space ещё раз, чтобы завершить ход');
    expect(html('en', true).replace(/<[^>]*>/g, '')).toContain('Action still unused — tap again to end turn');
    press();
    expect(actor()).not.toBe(before);
    expect(html()).not.toMatch(/lp-endturn-banner|is-confirming/);
  });

  it('honours the button’s Space prompt even when a spell was being aimed', () => {
    const { session, ui, actor, press, html } = setup();
    const before = actor();
    session.input.beginAction({ action: 'burningHands' });
    expect(session.input.mode.kind).toBe('targeting');
    expect(allowEndTurn(session, ui)).toBe(false);
    expect(html()).toContain('lp-endturn-banner');
    press();
    expect(actor()).not.toBe(before);
    expect(html()).not.toContain('lp-endturn-banner');
  });

  it('reports the extra attack count when the action is spent', () => {
    const { press, html } = setup(1, 2);
    press();
    expect(html('en').replace(/<[^>]*>/g, '')).toContain('Attack remaining (2) — press Space again to end turn');
    expect(html('ru', true).replace(/<[^>]*>/g, '')).toContain(
      'Осталась атака (2) — нажмите ещё раз, чтобы завершить ход',
    );
  });

  it('ends immediately without a banner when action and attacks are spent', () => {
    const { actor, press, html } = setup(1, 0);
    const before = actor();
    press();
    expect(actor()).not.toBe(before);
    expect(html()).not.toMatch(/lp-endturn-banner|is-confirming/);
  });

  it('dismisses the warning on Escape, action selection or expiry without ending the turn', () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { session, actor, press, html } = setup();
    const before = actor();
    press();
    press('Escape');
    expect(html()).not.toContain('lp-endturn-banner');
    press();
    vi.advanceTimersByTime(3499);
    expect(html()).toContain('lp-endturn-banner');
    vi.advanceTimersByTime(1);
    expect(html()).not.toContain('lp-endturn-banner');
    press();
    session.input.beginAction({ action: 'burningHands' });
    expect(html()).not.toContain('lp-endturn-banner');
    expect(actor()).toBe(before);
  });
});

describe('combat decision overlays', () => {
  it('renders both fork lines, the dice caveat, and the previous-turn option only when available', () => {
    const base = createMockSession('combat');
    const before = {
      hpLost: 12,
      partyHp: 86,
      slotsSpent: [0, 1],
      concentration: 'lost' as const,
      heroPath: [],
      outcome: 'defeat' as const,
    };
    const session: GameSession = {
      ...base,
      turnFork: {
        available: false,
        comparison: { before, after: { ...before, hpLost: 0, partyHp: 98, outcome: 'nextRound' } },
        branch: vi.fn(),
        toggleGhost: vi.fn(),
        dismiss: vi.fn(),
      },
    };
    const html = render(session);
    expect(html).toContain('Было');
    expect(html).toContain('Стало');
    expect(html).toContain('ОЗ отряда: 86 · потеряно 12');
    expect(html).toMatch(/<div tabindex="-1" role="dialog" aria-modal="true"[^>]+lp-fork/i);
    expect(html).toContain('Начальные кости те же; другие действия меняют порядок бросков');
    expect(html).toContain('Продолжить эту линию');
    expect(html).toContain('Закрыть сравнение');
    const end = createMockSession('end');
    const fork = {
      ...session.turnFork,
      available: true,
      comparison: undefined,
      branch: vi.fn(),
      toggleGhost: vi.fn(),
      dismiss: vi.fn(),
    };
    const result = renderToString(
      createElement(GameUI, {
        session: { ...end, turnFork: fork },
        layout: 'diablo',
        hub: { battle: { lobby: vi.fn() }, onTurnFork: vi.fn() },
      }),
    );
    expect(result).toContain('переиграть ход иначе');
    expect(render(end)).not.toContain('переиграть ход иначе');
  });
  it('disables the host rematch action with a visible reason while a player is offline', () => {
    const result = renderToString(
      createElement(GameUI, {
        session: createMockSession('end'),
        layout: 'diablo',
        hub: { battle: { lobby: vi.fn(), rematch: vi.fn(), rematchBlocked: 'Игрок отключился' } },
      }),
    );
    expect(result).toMatch(/<button[^>]*disabled=""[^>]*>Реванш/);
    expect(result).toContain('Игрок отключился');
  });
  it('offers chalk only when the host supplies a co-op channel', () => {
    const session = createMockSession('combat');
    expect(render(session)).not.toContain('>Мел<');
    const html = renderToString(createElement(GameUI, { session, layout: 'diablo', hub: { onChalkMark: vi.fn() } }));
    expect(html).toContain('>Мел<');
  });
  it('shows both three-notch rows and a draw rather than defeat', () => {
    const bell = { alpha: 2, beta: 2, target: 3, controller: 'contested' as const };
    const base = createMockSession('combat');
    const html = render({ ...base, vm: { ...base.vm, initiative: () => ({ ...base.vm.initiative(), bell }) } });
    expect(html).toContain('Третий звонок');
    expect(html).toContain('Спор');
    expect(html.match(/lp-bell__row/g)).toHaveLength(2);
    const end = createMockSession('end');
    const result = end.vm.endScreen();
    expect.assert(result);
    const draw = render({ ...end, vm: { ...end.vm, endScreen: () => ({ ...result, outcome: 'draw', bell }) } });
    expect(draw).toContain('Ничья');
    expect(draw).toContain('Отряд Б');
  });
  it('lists every affected target and does not display a single save as a group probability', () => {
    const base = createMockSession('combat');
    const info: HoverInfoVM = {
      ...target,
      save: { ability: 'dex', dc: 15, failChance: 0.35 },
      forecast: {
        kind: 'area',
        total: 7,
        rows: [
          { id: 'one', name: { text: 'Лиса' }, count: 1, chance: 0.35, expected: 0 },
          { id: 'two', name: { text: 'Рысь' }, count: 1, chance: 0.8, expected: 7 },
        ],
      },
    };
    const html = render({ ...base, vm: { ...base.vm, hoverInfo: () => info } });
    for (const text of ['Лиса', 'Рысь', '35', '80', '≈0', '≈7', 'Провал спасброска']) expect(html).toContain(text);
    expect(html).not.toContain('lp-hover__save');
  });
  it('offers acceleration on AI turns, not player turns, and a separate continuation after interruption', () => {
    const base = createMockSession('combat');
    const state = structuredClone(base.getState());
    expect.assert(state.combat);
    const actor = state.entities[state.combat.turn.actorId];
    expect.assert(actor);
    const session = {
      ...base,
      getState: () => state,
      presentation: { ...base.presentation, fastForwardToDecision: vi.fn() },
    };
    actor.controller = 'ai';
    expect(render(session)).toContain('⏭ К моему ходу');
    actor.controller = 'p1';
    expect(render(session)).not.toContain('⏭ К моему ходу');
    expect(
      render({
        ...session,
        input: {
          ...base.input,
          snapshot: () => ({ ...base.input.snapshot(), continuation: { action: { text: 'Меч' } } }),
        },
      }),
    ).toContain('Продолжить удар');
  });
});

describe('decisive support', () => {
  it('only annotates a supplied success, retaining the original die and threshold', () => {
    const html = renderToString(createElement(RollDetail, { roll, decisiveBonus: summary }));
    expect(html).toContain('Благословение +2');
    expect(html).toContain('1d4');
    expect(html).toContain('14 против КД 16 → с ним: 16');
    expect(html).toContain('Попал!');
    expect(renderToString(createElement(RollDetail, { roll }))).not.toContain('lp-decisive');
    expect(
      renderToString(
        createElement(RollDetail, {
          roll: { ...roll, decisiveBonus: { ...summary, allNeeded: true, mods: [...summary.mods, ...summary.mods] } },
        }),
      ),
    ).toContain('исход вместе');
  });

  it('limits end highlights to three and marks partial history', () => {
    const base = createMockSession('end');
    const end = base.vm.endScreen();
    expect.assert(end);
    const decisiveHighlights = [1, 2, 3, 4].map((n) => ({
      rollId: String(n),
      actorName: { text: `Hero-${n}` },
      summary,
    }));
    const html = render({
      ...base,
      vm: { ...base.vm, endScreen: () => ({ ...end, decisiveHighlights, partialStatsAfterLoad: true }) },
    });
    expect(html).toContain('Решили два очка');
    expect(html).toContain('с последней загрузки');
    expect(html).toContain('Hero-3');
    expect(html).not.toContain('Hero-4');
  });
});

describe('metric inventory', () => {
  it.each([
    ['en', '4.54 / 45.36 kg', '0.45 kg'],
    ['ru', '4,54 / 45,36 кг', '0,45 кг'],
  ] as const)('converts VM pounds once in %s, including nested item facts', (lang, weight, fact) => {
    const t = createT(lang, { [lang]: { 'ui.fact.lb': '{n} lb' } });
    expect(t('ui.inv.weight', { carried: 10, capacity: 100 })).toBe(weight);
    expect(t({ key: 'ui.fact.lb', params: { n: 1 } })).toBe(fact);
  });
});

describe('combat log reading position', () => {
  it('hides a row crossing the top edge, not a fully visible, bottom-clipped or oversized row', () => {
    const rootBounds = { top: 17.5, height: 100 } as DOMRectReadOnly;
    const clipped = (top: number, height: number, intersectionRatio: number) =>
      clippedLogStart({ rootBounds, boundingClientRect: { top, height } as DOMRectReadOnly, intersectionRatio });
    expect(clipped(4.5, 26, 0.5)).toBe(true);
    expect(clipped(17.5, 26, 1)).toBe(false);
    expect(clipped(104.5, 26, 0.5)).toBe(false);
    expect(clipped(-10, 170, 0.58)).toBe(false);
  });
  it('follows only inside the last 28px and counts actual additions by id, not seq gaps', () => {
    const list = { scrollHeight: 500, clientHeight: 200, scrollTop: 273 };
    expect(atLogEnd(list)).toBe(true);
    list.scrollTop = 272;
    expect(atLogEnd(list)).toBe(false);
    const count = unreadLines([{ id: '1' }, { id: '10' }, { id: '12' }, { id: '14' }], '10');
    expect(count).toBe(2);
    const pill = (count: number) => renderToString(createElement(LogCatchUp, { count, onClick: vi.fn() }));
    expect(pill(count)).toContain('↓ Ещё 2');
    expect(pill(0)).toBe('');
    expect(unreadLines([{ id: 'new-session' }], '10')).toBe(0);
  });
});

describe('touch and desktop tactical preview', () => {
  it('requires all four Meteor Swarm centers even when a partial preview is legal', () => {
    const base = createMockSession('combat');
    for (const n of [0, 1, 2, 3, 4, 3]) {
      const snap: InputSnapshot = {
        ...base.input.snapshot(),
        mode: {
          kind: 'targeting',
          targeting: 'area',
          actor: 'pim',
          choice: { action: 'meteorSwarm' },
          picked: [],
          points: Array.from({ length: n }, (_, x) => ({ x, y: 0, z: 1 })),
          needed: 4,
          minPoints: 4,
        },
        canConfirm: n > 0,
      };
      const input = { ...base.input, mode: snap.mode, snapshot: () => snap };
      const html = render({ ...base, input, vm: { ...base.vm, hoverInfo: () => target } });
      expect(html).toContain(`Выберите 4 точки: ${n}/4`);
      const confirm = html.match(/<button[^>]*lp-targeting__confirm[^>]*>/)?.[0];
      expect(confirm).toBeDefined();
      expect(confirm?.includes('disabled')).toBe(n < 4);
      expect(html.match(/class="lp-targeting__pick"/g) ?? []).toHaveLength(n);
      expect(html).toContain('lp-btn--ghost');
    }
  });
  it('TapPreview disables the implicit active circle and never replays beginAction for a stale double tap', () => {
    const base = createMockSession('combat');
    const snap: InputSnapshot = {
      ...base.input.snapshot(),
      mode: {
        kind: 'targeting',
        targeting: 'creature',
        actor: 'pim',
        choice: { action: 'magicMissile' },
        picked: ['corvin'],
        needed: 3,
        fillLast: true,
      },
      touchPreview: true,
      upcast: [1, 2],
      slotLevel: undefined,
      canConfirm: true,
    };
    const beginAction = vi.fn();
    const input = { ...base.input, mode: snap.mode, snapshot: () => snap, beginAction };
    const html = render({ ...base, input, vm: { ...base.vm, hoverInfo: () => target } });
    expect(html).toContain('lp-hand-preview');
    expect(html).toMatch(/lp-targeting__circle is-active" aria-pressed="true" disabled=""><span>I<\/span>/);
    changeTargetingOption(input, snap, { level: 1 });
    changeTargetingOption(input, snap, { level: 9 });
    expect(beginAction).not.toHaveBeenCalled();
    changeTargetingOption(input, snap, { level: 2 });
    expect(beginAction).toHaveBeenCalledWith({ action: 'magicMissile', slotLevel: 2 }, 'pim');
    const changed = { ...input, snapshot: () => ({ ...snap, slotLevel: 2 }) };
    changeTargetingOption(changed, snap, { level: 2 });
    expect(beginAction).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('renders comparison, known OA risks and the honest empty case (held: %s)', (held) => {
    const base = createMockSession('combat');
    const end = { x: 1, y: 0, z: 2 };
    const option = {
      id: 'A' as const,
      end,
      path: [end],
      cost: 1.5,
      chance: 0.6,
      currentChance: 0.4,
      knownThreats: 1,
      cover: 'none' as const,
    };
    const info = {
      ...target,
      canCompareShots: true,
      shotAngles: { targetId: 'corvin', currentChance: 0.4, options: [option] },
    };
    const session = {
      ...base,
      input: {
        ...base.input,
        snapshot: () => ({ ...base.input.snapshot(), touchPreview: held }),
        toggleShotAngles: vi.fn(),
        selectShotAngle: vi.fn(),
      },
      vm: { ...base.vm, hoverInfo: () => info },
    };
    const html = render(session);
    expect(html).toContain('Угол');
    expect(html).toContain('Перейти · без выстрела');
    expect(html).toContain('1 угроза');
    expect(html).toContain('1,5 м');
    info.shotAngles.options.length = 0;
    expect(render(session)).toContain('С места не хуже');
  });

  it.each(['ru', 'en'] as const)('shows a distant prop and only the route length while exploring (%s)', (lang) => {
    const base = createMockSession('start');
    const title = lang === 'ru' ? 'Алтарь Шпиля' : 'Spire Shrine';
    const info: HoverInfoVM = {
      ...target,
      mode: 'move',
      cursor: 'move',
      target: { prop: 'sealAltar' },
      title: { text: title },
      path: { length: 10, cost: 15, remaining: Infinity, reachable: true },
      pathLength: 10,
    };
    const session = { ...base, vm: { ...base.vm, hoverInfo: () => info } };
    const html = renderToString(createElement(GameUI, { session, layout: 'pixel', settings: { lang } }));
    const hover = html.match(/data-hover-mode="move"[\s\S]*?<\/aside>/)?.[0] ?? '';
    expect(hover).toContain(title);
    expect(hover).toContain(lang === 'ru' ? '10 м пути' : '10 m route');
    expect(hover).not.toMatch(/−|хода|movement/);
  });

  it('distinguishes difficult terrain cost, zero movement remaining and known attackers', () => {
    const base = createMockSession('combat');
    const info = {
      ...target,
      path: { length: 4.5, cost: 9, remaining: 0, reachable: true },
      pathLength: 4.5,
      movementAfter: 0,
      oaCount: 2,
      oaThreatNames: [{ text: 'Лис' }, { text: 'Волк' }],
    };
    const html = render({ ...base, vm: { ...base.vm, hoverInfo: () => info } });
    expect(html).toContain('4,5 м пути · −9 м хода · останется 0 м');
    expect(html).toContain('2 угрозы');
    expect(html).toContain('Лис, Волк');
  });

  it('shows a real AI halt, without leaking the internal reason or offering retry on a read-only session', () => {
    const base = createMockSession('combat');
    const session = { ...base, aiHalted: { actorId: 'corvin', reason: 'internal_error' }, retryAiStep: undefined };
    const html = render(session);
    expect(html).toContain('Ход ИИ приостановлен');
    expect(html).not.toContain('internal_error');
    expect(html).not.toContain('Повторить шаг');
    const authorized = { ...session, retryAiStep: vi.fn() };
    expect(render(authorized)).toContain('Повторить шаг');
  });
});
