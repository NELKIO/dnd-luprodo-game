/**
 * Клавиатура `<GameUI>`: порядок Esc (тултипы → закреплённое превью → фокус журнала → окна → контроллер), T,
 * цифры в диалоге, защита ввода текста и правило фокуса — Space/Tab/Enter считаются игровыми, только когда фокус
 * на body или на мире; на кнопках, вкладках, ссылках и ключевых словах они работают как обычно.
 */
import { createMockSession, type DialogueVM, type GameSession, type HoverInfoVM } from '@luprodo/game';
import { describe, expect, it, vi } from 'vitest';
import { hasBlockingChoice } from '../src/combatSafety';
import type { Command } from '../src/gameTypes';
import {
  handleGameKey,
  handleGameKeyUp,
  isHoverRenderable,
  isTypingTarget,
  isWorldTarget,
  type KeyLike,
  lockCamera,
  nextTrapIndex,
  setVisionOverlay,
} from '../src/keyboard';
import { nextReactionFocus } from '../src/slots/ReactionPrompt';
import { UiStore } from '../src/store';
import { OPEN_DELAY_MS, TipStore } from '../src/tooltip/store';
import { DEFAULT_SETTINGS, type UiWindows } from '../src/types';

const el = (tagName: string, extra: Record<string, unknown> = {}) => ({
  tagName,
  closest: (sel: string) => (extra.world && sel.includes('data-lp-world') ? {} : null),
  getAttribute: (n: string) => (n === 'role' ? ((extra.role as string | undefined) ?? null) : null),
  ...extra,
});
const BODY = el('BODY');
const BUTTON = el('BUTTON');
const TAB = el('BUTTON', { role: 'tab' });
const LINK = el('A');
const KEYWORD = el('SPAN', { tabIndex: 0 });
const INPUT = el('INPUT');
const WORLD = el('svg', { world: true });
const CANVAS = el('CANVAS');

function key(code: string, target: unknown = BODY, over: Partial<KeyLike> = {}): KeyLike {
  const e: KeyLike = {
    code,
    repeat: false,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    target,
    defaultPrevented: false,
    preventDefault() {
      e.defaultPrevented = true;
    },
    ...over,
  };
  return e;
}

function setup(
  opts: {
    dialogue?: Partial<DialogueVM>;
    hover?: Partial<HoverInfoVM> | null;
    roll?: boolean | 'ready';
    reaction?: boolean;
    windows?: UiWindows;
  } = {},
) {
  const keys: string[] = [];
  const visionCalls: boolean[] = [];
  const sent: Command[] = [];
  const session = {
    getState: () => (opts.reaction ? { pendingReaction: { id: 'rx-1' } } : {}),
    vm: {
      hoverInfo: () => (opts.hover ?? null) as HoverInfoVM | null,
      pendingRoll: () => (opts.roll ? { id: 'check', canContinue: opts.roll === 'ready' } : null),
      dialogue: () => (opts.dialogue ? ({ options: [], canContinue: false, ...opts.dialogue } as DialogueVM) : null),
    },
    input: {
      key: (code: string) => keys.push(code),
      setVisionOverlay: (v: boolean) => visionCalls.push(v),
    },
  } as unknown as GameSession;
  const tips = new TipStore();
  const ui = new UiStore({
    windows: opts.windows ?? {},
    settings: DEFAULT_SETTINGS,
    preview: null,
    pinnedHover: null,
    focusRoll: null,
    toasts: [],
    scale: 1,
  });
  const closeTop = vi.fn(() => {
    const w = ui.get().windows;
    if (!w.sheet) return false;
    ui.update((s) => ({ ...s, windows: { ...s.windows, sheet: undefined } }));
    return true;
  });
  const send = vi.fn((c: Command) => {
    sent.push(c);
    return true;
  });
  const press = (e: KeyLike) => {
    handleGameKey(e, { session, tips, ui, closeTop, send });
    return e;
  };
  const release = (e: KeyLike) => {
    handleGameKeyUp(e, session);
    return e;
  };
  return { session, keys, visionCalls, sent, tips, ui, closeTop, press, release };
}

it('releases all held camera keys, marks captured downs without stealing Space and removes the guard', () => {
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  const released: string[] = [];
  const win = { addEventListener, removeEventListener, dispatchEvent: (e: KeyboardEvent) => released.push(e.code) };
  vi.stubGlobal(
    'KeyboardEvent',
    class {
      constructor(
        readonly type: string,
        public init: KeyboardEventInit,
      ) {}
      get code() {
        return this.init.code;
      }
    },
  );
  try {
    const unlock = lockCamera(win as unknown as Window);
    const blockCamera = addEventListener.mock.calls[0]?.[1];
    expect(addEventListener).toHaveBeenCalledWith('keydown', blockCamera, { capture: true });
    for (const code of [
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'KeyQ',
      'KeyE',
      'KeyR',
      'KeyF',
      'PageUp',
      'PageDown',
      'KeyO',
      'KeyV',
      'KeyH',
      'Home',
      'KeyC',
      'Space',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ]) {
      expect(released).toContain(code);
      const event = key(code);
      blockCamera(event);
      expect(event).toMatchObject({ lpCameraBlocked: true, defaultPrevented: false });
    }
    const k = setup({ dialogue: { canContinue: true } });
    const space = key('Space');
    blockCamera(space);
    k.press(space);
    expect(k.sent).toEqual([{ t: 'dialogueContinue' }]);
    unlock();
    expect(removeEventListener).toHaveBeenCalledWith('keydown', blockCamera, { capture: true });
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('passive end-turn reminder', () => {
  const reminder = { kind: 'endTurn', key: 'pim', unused: { action: false, attacks: 1 } } as const;

  it('does not lock camera or Shift vision; Escape only dismisses, even with a focused HUD button', () => {
    const k = setup();
    k.ui.update((s) => ({ ...s, confirmation: reminder }));
    expect(hasBlockingChoice(k.ui.get())).toBe(false);
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'PageUp', 'PageDown']) {
      expect(k.press(key(code)).defaultPrevented).toBe(false);
    }
    k.press(key('ShiftLeft'));
    k.release(key('ShiftLeft'));
    expect(k.visionCalls).toEqual([true, false]);
    expect(k.ui.get().confirmation).toBe(reminder);
    expect(k.press(key('Escape', BUTTON)).defaultPrevented).toBe(true);
    expect(k.ui.get().confirmation).toBeUndefined();
    expect(k.closeTop).not.toHaveBeenCalled();
    expect(k.keys).toEqual([]);
    k.ui.update((s) => ({ ...s, focusRoll: 'roll' }));
    expect(hasBlockingChoice(k.ui.get())).toBe(true);
    k.press(key('ShiftLeft'));
    expect(k.visionCalls).toEqual([true, false]);
  });

  it('dismisses before a mounted hotbar action runs, including with focus on the HUD', () => {
    const k = setup();
    const session = createMockSession('combat');
    const slot = session.vm
      .hotbar('pim')
      .tabs.flatMap((tab) => tab.slots)
      .find((s) => s.choice.action === 'fireBolt');
    expect.assert(slot);
    const begin = vi.fn<GameSession['input']['beginAction']>(() => expect(k.ui.get().confirmation).toBeUndefined());
    k.session.input.beginAction = begin;
    for (let digit = 1; digit <= 9; digit++) {
      k.ui.update((s) => ({ ...s, confirmation: reminder }));
      k.ui.hotbar = { actor: 'pim', cells: Array.from({ length: digit }, (_, i) => (i === digit - 1 ? { slot } : {})) };
      k.press(key(`Digit${digit}`, BUTTON));
      expect(begin).toHaveBeenLastCalledWith(slot.choice, 'pim');
      expect(begin).toHaveBeenCalledTimes(digit);
    }
    expect(k.keys).toEqual([]);
  });

  it('also dismisses for fallback digit bindings, but not repeats, text entry or modified keys', () => {
    const k = setup();
    k.ui.update((s) => ({ ...s, confirmation: reminder }));
    k.press(key('Digit1', INPUT));
    k.press(key('Digit1', BODY, { repeat: true }));
    k.press(key('Digit1', BODY, { ctrlKey: true }));
    expect(k.ui.get().confirmation).toBe(reminder);
    k.press(key('Digit1'));
    expect(k.keys).toEqual(['Digit1']);
    expect(k.ui.get().confirmation).toBeUndefined();
  });
});

describe('roll reveal and continue', () => {
  it.each(['Space', 'Enter', 'NumpadEnter'])(
    'delegates %s to the mounted roll once per fresh press, never straight to dialogue',
    (code) => {
      const k = setup({ roll: 'ready', dialogue: { canContinue: true } });
      const advance = vi.fn();
      k.ui.advanceRoll = advance;
      k.press(key(code));
      k.press(key(code, BODY, { repeat: true }));
      expect(advance).toHaveBeenCalledExactlyOnceWith('check');
      k.press(key(code));
      expect(advance).toHaveBeenCalledTimes(2);
      expect(k.sent).toEqual([]);
      expect(k.keys).toEqual([]);
      k.tips.dispose();
    },
  );
});

describe('клавиатура: T и Esc', () => {
  it('T закрепляет цепочку тултипов; Esc сначала закрывает тултипы, потом окно, потом уходит в контроллер', () => {
    vi.useFakeTimers();
    const k = setup({ windows: { sheet: 'pim' } });
    k.tips.enterTrigger(0, { kind: 'rule', id: 'cover.half' }, { x: 0, y: 0, w: 1, h: 1 });
    vi.advanceTimersByTime(OPEN_DELAY_MS + 1);
    k.press(key('KeyT'));
    expect(k.tips.get().pinned).toHaveLength(1);
    expect(k.keys).toEqual([]);

    expect(k.press(key('Escape')).defaultPrevented).toBe(true);
    expect(k.tips.get()).toEqual({ live: [], pinned: [] });
    expect(k.closeTop).not.toHaveBeenCalled();
    expect(k.ui.get().windows.sheet).toBe('pim');

    k.press(key('Escape'));
    expect(k.ui.get().windows.sheet).toBeUndefined();
    expect(k.keys).toEqual([]);

    k.press(key('Escape'));
    expect(k.keys).toEqual(['Escape']);
    k.tips.dispose();
    vi.useRealTimers();
  });

  it('без тултипов T закрепляет превью наведения, Esc снимает его раньше окон', () => {
    const k = setup({ hover: { title: { text: 'x' } }, windows: { sheet: 'pim' } });
    k.press(key('KeyT'));
    expect(k.ui.get().pinnedHover).not.toBeNull();
    k.press(key('Escape'));
    expect(k.ui.get().pinnedHover).toBeNull();
    expect(k.ui.get().windows.sheet).toBe('pim');
    k.press(key('KeyT'));
    k.press(key('KeyT'));
    expect(k.ui.get().pinnedHover).toBeNull();
  });

  it('Esc сначала снимает фокус журнала', () => {
    const k = setup();
    k.ui.update((s) => ({ ...s, focusRoll: 'roll-1' }));
    k.press(key('Escape'));
    expect(k.ui.get().focusRoll).toBeNull();
    expect(k.keys).toEqual([]);
  });

  it('T не закрепляет пустой или нерендеримый hoverInfo и не глотает Esc', () => {
    const empties: (Partial<HoverInfoVM> | null)[] = [
      null,
      { valid: true, preview: [], reasons: [] },
      { valid: true, preview: [], reasons: [], path: { length: 0, cost: 0, remaining: 9, reachable: true } },
      { valid: true, preview: [], reasons: [], title: { text: '   ' } },
    ];
    for (const hover of empties) {
      expect(isHoverRenderable(hover as HoverInfoVM | null)).toBe(false);
      const k = setup({ hover, windows: { sheet: 'pim' } });
      k.press(key('KeyT'));
      expect(k.ui.get().pinnedHover).toBeNull();
      k.press(key('Escape'));
      expect(k.ui.get().windows.sheet).toBeUndefined();
    }
  });

  it('T игнорируется на паузе, в главном меню, при повторе и с модификаторами', () => {
    const hover: Partial<HoverInfoVM> = { valid: true, title: { text: 'Цель' } };
    for (const windows of [{ pause: true }, { mainMenu: true }] as UiWindows[]) {
      const k = setup({ hover, windows });
      k.press(key('KeyT'));
      expect(k.ui.get().pinnedHover).toBeNull();
    }
    const k = setup({ hover });
    k.press(key('KeyT', BODY, { repeat: true }));
    k.press(key('KeyT', BODY, { ctrlKey: true }));
    k.press(key('KeyT', BODY, { metaKey: true }));
    k.press(key('KeyT', BODY, { altKey: true }));
    expect(k.ui.get().pinnedHover).toBeNull();
  });
});

describe('клавиатура: диалог', () => {
  const dialogue = {
    options: [
      { id: 'a', enabled: true },
      { id: 'b', enabled: true },
      { id: 'c', enabled: false },
    ],
  } as unknown as Partial<DialogueVM>;

  it('цифры выбирают реплику и не уходят в хотбар', () => {
    const k = setup({ dialogue });
    const e = k.press(key('Digit2'));
    expect(e.defaultPrevented).toBe(true);
    expect(k.sent).toEqual([{ t: 'dialogueChoose', optionId: 'b' }]);
    k.press(key('Digit3'));
    k.press(key('Digit9'));
    expect(k.sent).toHaveLength(1);
    expect(k.keys).toEqual([]);
  });

  it('цифры диалога игнорируют автоповтор, модификаторы, открытые модальные окна и активный бросок', () => {
    const k = setup({ dialogue });
    for (const over of [
      { repeat: true },
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
      { shiftKey: true },
    ] as Partial<KeyLike>[]) {
      const e = k.press(key('Digit1', BODY, over));
      expect(e.defaultPrevented).toBe(false);
    }
    expect(k.sent).toEqual([]);
    expect(k.keys).toEqual([]);

    for (const windows of [{ sheet: 'pim' }, { inventory: { owner: 'pim' } }, { settings: true }] as UiWindows[]) {
      const km = setup({ dialogue, windows });
      km.press(key('Digit1'));
      expect(km.sent).toEqual([]);
      expect(km.keys).toEqual([]);
    }

    const kr = setup({ dialogue, roll: true });
    kr.press(key('Digit1'));
    expect(kr.sent).toEqual([]);
    expect(kr.keys).toEqual([]);
  });

  it('Space продолжает реплику только с фокусом на мире; на кнопке — обычное нажатие кнопки', () => {
    const k = setup({ dialogue: { options: [], canContinue: true } });
    const onButton = k.press(key('Space', BUTTON));
    expect(onButton.defaultPrevented).toBe(false);
    expect(k.sent).toEqual([]);
    const onBody = k.press(key('Space'));
    expect(onBody.defaultPrevented).toBe(true);
    expect(k.sent).toEqual([{ t: 'dialogueContinue' }]);
  });
});

describe('клавиатура: защита ввода и правило фокуса', () => {
  it('в поле ввода клавиши не перехватываются', () => {
    const k = setup({ windows: { sheet: 'pim' } });
    for (const code of ['KeyC', 'Digit1', 'Space', 'Tab', 'Escape', 'KeyT']) {
      const e = k.press(key(code, INPUT));
      expect(e.defaultPrevented, code).toBe(false);
    }
    expect(k.keys).toEqual([]);
    expect(k.ui.get().windows.sheet).toBe('pim');
    expect(isTypingTarget(INPUT)).toBe(true);
    expect(isTypingTarget(el('DIV', { isContentEditable: true }))).toBe(true);
    expect(isTypingTarget(BUTTON)).toBe(false);
    // Ползунки и флажки настроек — не набор текста: Esc закрывает окно и с фокусом на них.
    expect(isTypingTarget(el('INPUT', { type: 'range' }))).toBe(false);
    expect(isTypingTarget(el('INPUT', { type: 'checkbox' }))).toBe(false);
  });

  it('Space и Tab на body, canvas и мире — игровые клавиши', () => {
    for (const target of [BODY, CANVAS, WORLD, null]) {
      const k = setup();
      expect(k.press(key('Space', target)).defaultPrevented).toBe(true);
      expect(k.press(key('Tab', target)).defaultPrevented).toBe(true);
      expect(k.keys).toEqual(['Space', 'Tab']);
    }
    expect(isWorldTarget(WORLD)).toBe(true);
    expect(isWorldTarget(BUTTON)).toBe(false);
  });

  it('Space и Tab на кнопке, вкладке, ссылке и ключевом слове работают как обычно', () => {
    for (const target of [BUTTON, TAB, LINK, KEYWORD]) {
      const k = setup();
      expect(k.press(key('Space', target)).defaultPrevented).toBe(false);
      expect(k.press(key('Tab', target)).defaultPrevented).toBe(false);
      expect(k.press(key('Tab', target, { shiftKey: true })).defaultPrevented).toBe(false);
      expect(k.keys).toEqual([]);
    }
  });

  it('цифры и буквы-горячие клавиши работают и с фокусом на кнопке', () => {
    const k = setup();
    k.press(key('Digit1', BUTTON));
    k.press(key('KeyC', BUTTON));
    k.press(key('KeyV', BUTTON));
    expect(k.press(key('F9', BUTTON)).defaultPrevented).toBe(true);
    expect(k.keys).toEqual(['Digit1', 'KeyC', 'KeyV', 'F9']);
  });

  it('reserves Shift+V for the renderer even with a live tooltip', () => {
    const k = setup();
    k.press(key('KeyV', BODY, { shiftKey: true }));
    expect(k.keys).toEqual([]);
    expect(k.ui.get().windows.sheet).toBeUndefined();
  });

  it('KeyV открывает профиль сущности из живого тултипа и закрывает тултип', () => {
    const k = setup();
    k.tips.openNow(0, { kind: 'entity', id: 'corvin' }, { x: 10, y: 10, w: 40, h: 40 });
    k.press(key('KeyV'));
    expect(k.ui.get().windows.sheet).toBe('corvin');
    expect(k.tips.get().live).toHaveLength(0);
    expect(k.keys).toEqual([]);
    k.tips.dispose();
  });

  it('с открытым окном Tab не уходит в игру (фокус держит окно)', () => {
    const k = setup({ windows: { inventory: { owner: 'pim' } } });
    expect(k.press(key('Tab')).defaultPrevented).toBe(false);
    expect(k.keys).toEqual([]);
  });

  it('пауза глушит игровые клавиши; автоповтор не повторяет действие', () => {
    const k = setup({ windows: { pause: true } });
    k.press(key('Digit1'));
    k.press(key('Space'));
    expect(k.keys).toEqual([]);
    const k2 = setup();
    k2.press(key('Digit1', BODY, { repeat: true }));
    expect(k2.keys).toEqual([]);
  });
});

describe('клавиатура: Shift — конусы обзора врагов', () => {
  it('Shift keydown включает, keyup и сброс по blur выключают setVisionOverlay', () => {
    const k = setup();
    k.press(key('ShiftLeft', BODY, { shiftKey: true }));
    k.press(key('ShiftRight', BODY, { shiftKey: true, repeat: true }));
    k.release(key('ShiftLeft'));
    k.press(key('ShiftRight', BODY, { shiftKey: true }));
    setVisionOverlay(k.session, false);
    expect(k.visionCalls).toEqual([true, false, true, false]);
  });

  it('Shift игнорируется в input/textarea и на паузе, но keyup всегда сбрасывает оверлей', () => {
    const k = setup();
    k.press(key('ShiftLeft', INPUT, { shiftKey: true }));
    k.press(key('ShiftLeft', el('TEXTAREA'), { shiftKey: true }));
    expect(k.visionCalls).toEqual([]);
    k.release(key('ShiftLeft', INPUT));
    expect(k.visionCalls).toEqual([false]);

    const paused = setup({ windows: { pause: true } });
    paused.press(key('ShiftLeft', BODY, { shiftKey: true }));
    expect(paused.visionCalls).toEqual([]);
  });
});

describe('ловушка фокуса окна', () => {
  it('Tab по кругу внутри окна, снаружи — к первому (Shift — к последнему)', () => {
    expect(nextTrapIndex(3, -1, false)).toBe(0);
    expect(nextTrapIndex(3, -1, true)).toBe(2);
    expect(nextTrapIndex(3, 2, false)).toBe(0);
    expect(nextTrapIndex(3, 0, true)).toBe(2);
    expect(nextTrapIndex(3, 1, false)).toBeNull();
    expect(nextTrapIndex(3, 1, true)).toBeNull();
    expect(nextTrapIndex(0, -1, false)).toBe(-1);
  });
});

describe('клавиатура: окно реакции', () => {
  it('при активной реакции Space/Enter/цифры не уходят в конец хода и контроллер боя', () => {
    const k = setup({ reaction: true });
    k.press(key('Space'));
    k.press(key('Enter'));
    k.press(key('Digit1'));
    expect(k.keys).toEqual([]);
  });

  it('стрелки переключают Применить/Пропустить, круги ячеек и политику на будущее', () => {
    const dims = { optionCount: 3, policyCount: 3 };
    let f = nextReactionFocus({ row: 'actions', index: 0 }, 'right', dims);
    expect(f).toEqual({ row: 'actions', index: 1 });
    f = nextReactionFocus(f, 'left', dims);
    expect(f).toEqual({ row: 'actions', index: 0 });
    f = nextReactionFocus(f, 'up', dims);
    expect(f).toEqual({ row: 'options', index: 0 });
    f = nextReactionFocus(f, 'right', dims);
    expect(f).toEqual({ row: 'options', index: 1 });
    f = nextReactionFocus(f, 'down', dims);
    expect(f).toEqual({ row: 'actions', index: 1 });
    f = nextReactionFocus(f, 'down', dims);
    expect(f).toEqual({ row: 'policy', index: 1 });
    f = nextReactionFocus(f, 'right', dims);
    expect(f).toEqual({ row: 'policy', index: 2 });
    // Без кругов ячеек стрелка вверх из actions не падает
    expect(nextReactionFocus({ row: 'actions', index: 0 }, 'up', { optionCount: 1, policyCount: 2 })).toEqual({
      row: 'actions',
      index: 0,
    });
  });
});
