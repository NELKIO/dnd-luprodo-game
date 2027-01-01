/**
 * Клавиатура `<GameUI>` (чистая логика, тестируется без DOM).
 * - Ввод текста (поля, `contenteditable`) не перехватывается.
 * - T закрепляет цепочку тултипов, без неё — превью наведения (повторно — снимает).
 * - Esc: тултипы → закреплённое превью → фокус журнала → верхнее окно → контроллер ввода.
 * - Space, Tab и Enter — игровые клавиши, только когда фокус на body / canvas / мире (`[data-lp-world]`) и
 *   не открыто окно; на кнопках, вкладках, ссылках и ключевых словах они работают как обычно.
 * - Цифры в диалоге выбирают реплику; остальные горячие клавиши уходят в `session.input.key`.
 */
import type { GameSession, HoverInfoVM } from '@luprodo/game';
import { allowEndTurn, clearConfirmation, dismissEndTurn, hasBlockingChoice } from './combatSafety';
import type { Command } from './gameTypes';
import { HOTKEYS } from './slots/hotbarLayout';
import type { UiStore } from './store';
import type { TipStore } from './tooltip/store';
import type { UiWindows } from './types';

export interface KeyLike {
  code: string;
  key?: string;
  repeat: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  target: unknown;
  defaultPrevented: boolean;
  preventDefault(): void;
}

type VisionOverlayInput = {
  setVisionOverlay?: (v: boolean) => void;
};

export const isShiftKey = (e: Pick<KeyLike, 'code' | 'key'>): boolean =>
  e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.key === 'Shift';

export function setVisionOverlay(session: GameSession, active: boolean): void {
  (session.input as VisionOverlayInput).setVisionOverlay?.(active);
}

export interface KeyDeps {
  session: GameSession;
  tips: Pick<TipStore, 'pin' | 'closeAll'> & { get?: TipStore['get'] };
  ui: UiStore;
  closeTop(): boolean;
  send(cmd: Command): boolean;
}

interface ElementLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  closest?(selector: string): unknown;
}

const asEl = (t: unknown): ElementLike | null => (t && typeof t === 'object' ? (t as ElementLike) : null);
/** Поля без набора текста: на них горячие клавиши (Esc, цифры) работают. */
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file']);

export function isTypingTarget(target: unknown): boolean {
  const el = asEl(target);
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT') return !NON_TEXT_INPUTS.has((el.type ?? 'text').toLowerCase());
  return tag === 'TEXTAREA' || tag === 'SELECT' || !!el.isContentEditable;
}

/** Фокус «ни на чём» (body), на холсте рендера или внутри мира — Space/Tab/Enter принадлежат игре. */
export function isWorldTarget(target: unknown): boolean {
  const el = asEl(target);
  if (!el) return true;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'BODY' || tag === 'HTML' || tag === 'CANVAS') return true;
  return !!el.closest?.('[data-lp-world]');
}

/** Открыто модальное окно — оно держит фокус, Tab/Space внутри него не игровые. */
export const hasModal = (w: UiWindows): boolean =>
  !!(w.sheet || w.inventory || w.levelUp || w.pause || w.settings || w.mainMenu || w.logExpanded || w.mobileParty);

/** Есть ли у `HoverInfoVM` видимое содержимое для `HoverPreview` (исключает «пустое» закрепление по T). */
export function isHoverRenderable(info: HoverInfoVM | null | undefined): info is HoverInfoVM {
  if (!info) return false;
  if (
    (info.preview?.length ?? 0) === 0 &&
    !info.action &&
    !info.title &&
    !info.path &&
    (info.reasons?.length ?? 0) === 0
  ) {
    return false;
  }
  if (info.valid === false) return true;
  const hasCombat =
    !!info.action || info.hitChance !== undefined || !!info.save || !!info.expectedDamage || !!info.heal;
  if (hasCombat) return true;
  if (info.path && info.path.cost > 0) return true;
  if (!info.title) return false;
  if ('text' in info.title) return info.title.text.trim().length > 0;
  return !!info.title.key;
}

// Capture marks only the renderer's input channel. Cancelling propagation here would
// also steal Space from dialogue/rolls and arrow keys from native form controls.
const CAMERA_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyR',
  'KeyF',
  'PageUp',
  'PageDown',
  'KeyO',
  'KeyV',
  'KeyH',
  'Home',
  'Space',
  'KeyC',
  'ShiftLeft',
  'ShiftRight',
]);

export function lockCamera(win: Window): () => void {
  const blockCamera = (event: KeyboardEvent) => {
    if (CAMERA_KEYS.has(event.code)) Object.assign(event, { lpCameraBlocked: true });
  };
  win.addEventListener('keydown', blockCamera, { capture: true });
  for (const code of CAMERA_KEYS) win.dispatchEvent(new KeyboardEvent('keyup', { code }));
  return () => win.removeEventListener('keydown', blockCamera, { capture: true });
}

const FOCUS_KEYS = new Set(['Space', 'Tab', 'Enter', 'NumpadEnter']);

export function handleGameKey(e: KeyLike, d: KeyDeps): void {
  if (e.defaultPrevented || isTypingTarget(e.target)) return;
  const { session, ui } = d;
  const st = ui.get();
  const code = e.code;
  const mods = { shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey };
  const set = (patch: Partial<typeof st>) => ui.update((s) => ({ ...s, ...patch }));

  if (isShiftKey(e)) {
    if (
      !e.repeat &&
      !hasModal(st.windows) &&
      !hasBlockingChoice(st) &&
      !session.vm.pendingRoll() &&
      !session.vm.dialogue() &&
      !session.getState?.()?.pendingReaction &&
      session.getState?.()?.mode !== 'ended'
    )
      setVisionOverlay(session, true);
    return;
  }
  if (code === 'KeyT') {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (st.windows.pause || st.windows.mainMenu) return;
    if (d.tips.pin()) return;
    if (st.pinnedHover) set({ pinnedHover: null });
    else {
      const h = session.vm.hoverInfo();
      if (isHoverRenderable(h)) set({ pinnedHover: h });
    }
    return;
  }
  if (code === 'Escape') {
    e.preventDefault();
    if (st.confirmation) {
      clearConfirmation(ui);
      if (st.confirmation.kind === 'cast') session.input.cancel();
      return;
    }
    if (d.tips.closeAll()) return;
    if (st.windows.mainMenu) {
      if (st.windows.settings) d.closeTop();
      return;
    }
    if (st.windows.settings || st.windows.pause) {
      d.closeTop();
      return;
    }
    if (st.pinnedHover) {
      set({ pinnedHover: null });
      return;
    }
    if (st.focusRoll) {
      set({ focusRoll: null });
      return;
    }
    if (d.closeTop()) return;
    session.input.key('Escape', mods);
    return;
  }
  if (st.windows.pause || st.windows.mainMenu || st.windows.settings) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Space/Tab/Enter на кнопке, вкладке, ссылке, ключевом слове или в окне — обычное поведение браузера.
  if (
    e.repeat &&
    (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') &&
    (session.vm.pendingRoll() || session.vm.dialogue())
  ) {
    e.preventDefault();
    return;
  }
  const gameFocus = isWorldTarget(e.target) && !hasModal(st.windows);
  if (FOCUS_KEYS.has(code) && !gameFocus) return;

  const roll = session.vm.pendingRoll();
  if (roll) {
    if ((code === 'Space' || code === 'Enter' || code === 'NumpadEnter') && roll.canContinue) {
      e.preventDefault();
      ui.advanceRoll?.(roll.id);
    }
    return;
  }
  if (session.getState?.()?.pendingReaction) return;
  const dlg = session.vm.dialogue();
  if (dlg) {
    if (hasModal(st.windows)) return;
    const n = /^Digit([1-9])$/.exec(code);
    if (n) {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const opt = dlg.options[Number(n[1]) - 1];
      if (opt?.enabled) {
        e.preventDefault();
        d.send({ t: 'dialogueChoose', optionId: opt.id });
      }
      return;
    }
    if (
      (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') &&
      dlg.canContinue &&
      dlg.options.length === 0
    ) {
      e.preventDefault();
      d.send({ t: 'dialogueContinue' });
    }
    return;
  }
  if (session.getState?.()?.mode === 'ended') return;
  if (hasModal(st.windows)) return;
  const digit = /^Digit\d$/.test(code);
  if (digit && !e.repeat) dismissEndTurn(ui);
  if (ui.hotbar && digit) {
    // Empty cells consume their key too: never fall through to the VM's original quick order.
    const { actor, cells } = ui.hotbar;
    const slot = cells[HOTKEYS.indexOf(code.slice(-1))]?.slot;
    if (!e.repeat && slot) session.input.beginAction(slot.choice, actor);
    return;
  }
  const isTargeting = session.input.mode?.kind === 'targeting';
  if (
    code === 'Space' ||
    code === 'Tab' ||
    code === 'F9' ||
    (isTargeting && (code === 'Enter' || code === 'NumpadEnter'))
  ) {
    e.preventDefault();
  }
  // A HUD click can request confirmation while aiming. Space must not cast instead.
  if (!e.repeat && code === 'Space' && (!isTargeting || st.confirmation?.kind === 'endTurn')) {
    if (!allowEndTurn(session, ui)) return;
    if (isTargeting) {
      session.input.endTurn();
      return;
    }
  }
  if (
    !e.repeat &&
    isTargeting &&
    (code === 'Enter' || code === 'NumpadEnter') &&
    st.confirmation?.kind === 'cast' &&
    st.confirmation.pick
  ) {
    session.input.pointerDown(st.confirmation.pick, 'left');
    return;
  }
  if (code === 'KeyV' && !e.shiftKey && !e.repeat) {
    const liveTip = d.tips.get?.().live;
    if (liveTip?.length) {
      for (let i = liveTip.length - 1; i >= 0; i--) {
        const ref = liveTip[i]?.ref;
        if (ref?.kind === 'entity') {
          session.input.inspect?.(ref.id);
          ui.update((s) => ({ ...s, windows: { ...s.windows, sheet: ref.id } }));
          d.tips.closeAll();
          return;
        }
      }
    }
    session.input.key(code, mods);
    return;
  }
  if (/^(Digit\d|Space|Tab|KeyC|KeyI|KeyG|F9|BracketLeft|BracketRight)$/.test(code) && !e.repeat) {
    session.input.key(code, mods);
  } else if (isTargeting && (code === 'Enter' || code === 'NumpadEnter') && !e.repeat) {
    session.input.key(code, mods);
  }
}

export function handleGameKeyUp(e: Pick<KeyLike, 'code' | 'key'>, session: GameSession): void {
  if (isShiftKey(e)) setVisionOverlay(session, false);
}

/**
 * Ловушка фокуса окна: куда перевести фокус по Tab. `active` — индекс элемента с фокусом среди `count`
 * фокусируемых (−1 — фокус вне их). `null` — пусть браузер сам переходит дальше; −1 — оставить фокус на окне.
 */
export function nextTrapIndex(count: number, active: number, back: boolean): number | null {
  if (count === 0) return -1;
  if (active < 0) return back ? count - 1 : 0;
  if (!back && active === count - 1) return 0;
  if (back && active === 0) return count - 1;
  return null;
}
