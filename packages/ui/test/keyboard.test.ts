/**
 * Клавиатура `<GameUI>`: порядок Esc (тултипы → закреплённое превью → фокус журнала → окна → контроллер), T,
 * цифры в диалоге, защита ввода текста и правило фокуса — Space/Tab/Enter считаются игровыми, только когда фокус
 * на body или на мире; на кнопках, вкладках, ссылках и ключевых словах они работают как обычно.
 */
import type { DialogueVM, GameSession, HoverInfoVM } from '@luprodo/game';
import { describe, expect, it, vi } from 'vitest';
import type { Command } from '../src/gameTypes';
import { handleGameKey, isTypingTarget, isWorldTarget, type KeyLike, nextTrapIndex } from '../src/keyboard';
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

function setup(opts: { dialogue?: Partial<DialogueVM>; hover?: Partial<HoverInfoVM>; windows?: UiWindows } = {}) {
  const keys: string[] = [];
  const sent: Command[] = [];
  const session = {
    vm: {
      hoverInfo: () => (opts.hover ?? null) as HoverInfoVM | null,
      pendingRoll: () => null,
      dialogue: () => (opts.dialogue ? ({ options: [], canContinue: false, ...opts.dialogue } as DialogueVM) : null),
    },
    input: { key: (code: string) => keys.push(code) },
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
  return { keys, sent, tips, ui, closeTop, press };
}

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
    k.press(key('Digit2'));
    expect(k.sent).toEqual([{ t: 'dialogueChoose', optionId: 'b' }]);
    k.press(key('Digit3'));
    k.press(key('Digit9'));
    expect(k.sent).toHaveLength(1);
    expect(k.keys).toEqual([]);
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
    expect(k.press(key('F9', BUTTON)).defaultPrevented).toBe(true);
    expect(k.keys).toEqual(['Digit1', 'KeyC', 'F9']);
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
