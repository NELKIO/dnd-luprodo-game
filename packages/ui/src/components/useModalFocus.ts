/**
 * Фокус модального окна: при открытии — в окно, пока открыто — Tab ходит по кругу внутри (ловушка фокуса),
 * при закрытии — обратно туда, откуда окно открыли. Ловушку держит только верхнее из открытых окон.
 */
import { type RefObject, useEffect } from 'react';
import { nextTrapIndex } from '../keyboard';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Открытые модальные окна, последнее — верхнее. */
const stack: HTMLElement[] = [];

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest('[inert]') && el.getClientRects().length > 0,
  );
}

export function useModalFocus(ref: RefObject<HTMLElement | null>, active = true): void {
  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el || typeof document === 'undefined') return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stack.push(el);
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || stack[stack.length - 1] !== el) return;
      // A native host dialog (quick load, exam help) takes precedence over the UI stack.
      if (
        el.closest('[inert]') ||
        (!el.contains(document.activeElement) && document.activeElement?.closest('dialog[open]'))
      )
        return;
      const items = focusables(el);
      const active = items.indexOf(document.activeElement as HTMLElement);
      const next = nextTrapIndex(items.length, el.contains(document.activeElement) ? active : -1, e.shiftKey);
      if (next === null) return;
      e.preventDefault();
      (next < 0 ? el : (items[next] ?? el)).focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const i = stack.lastIndexOf(el);
      if (i >= 0) stack.splice(i, 1);
      // Фокус возвращается, только если он остался в окне или «потерялся» вместе с ним.
      const active = document.activeElement;
      const lost = !active || active === document.body || el.contains(active);
      if (lost && opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, [ref, active]);
}
