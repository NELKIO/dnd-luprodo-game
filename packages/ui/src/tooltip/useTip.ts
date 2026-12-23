/**
 * Триггер тултипа: `const tip = useTip(ref)` → `<span {...tip}>`. Уровень вложенности берётся из контекста:
 * в HUD — 0, внутри живого тултипа уровня k — k + 1, внутри закреплённого — 0 (новая живая цепочка).
 */
import type { TooltipRef } from '@luprodo/game';
import { createContext, type FocusEvent, type PointerEvent, useContext, useMemo } from 'react';
import { type Anchor, TipStore } from './store';

export const TipStoreContext = createContext<TipStore>(new TipStore());
export const TipLevelContext = createContext(0);

export interface TipHandlers {
  onPointerDownCapture?: (e: PointerEvent<HTMLElement>) => void;
  onPointerEnter?: (e: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: () => void;
  onFocus?: (e: FocusEvent<HTMLElement>) => void;
  onBlur?: () => void;
  'data-tip'?: string;
}

export const DRAWER_FALLBACK_HEIGHT = 56;

/**
 * Якорь тултипа. Ключевое слово внутри карточки якорится к самой карточке по горизонтали (и к слову по
 * вертикали): вложенный тултип встаёт рядом с родителем, а не поверх него.
 * У слотов хотбара с выдвижным ящиком (`.lp-slot__drawer`) сохраняем область ящика, чтобы тултип
 * открывался строго выше него или сбоку и никогда не перекрывал кнопки кругов/вариантов.
 */
export function anchorOf(el: HTMLElement): Anchor {
  const r = el.getBoundingClientRect();
  const card = el.closest('.lp-tip')?.getBoundingClientRect();
  if (card) return { x: card.left, y: r.top, w: card.width, h: r.height };
  // Тултипы портретов в полосе инициативы открываются строго под всей полосой и подписями имён.
  const initBar = el.closest('.lp-initiative')?.getBoundingClientRect();
  if (initBar) return { x: r.left, y: r.top, w: r.width, h: Math.max(r.height, initBar.bottom - r.top + 8) };
  const slotWrap = el.closest('.lp-slot-wrap');
  const drawerEl = slotWrap?.querySelector<HTMLElement>('.lp-slot__drawer');
  if (drawerEl) {
    const dr = drawerEl.getBoundingClientRect();
    const hasLayout = dr.height > 0;
    const top = hasLayout ? Math.min(r.top, dr.top) : r.top - DRAWER_FALLBACK_HEIGHT;
    const bottom = hasLayout ? Math.max(r.bottom, dr.bottom) : r.bottom;
    const left = dr.width > 0 ? Math.min(r.left, dr.left) : r.left;
    const right = dr.width > 0 ? Math.max(r.right, dr.right) : r.right;
    return {
      x: r.left,
      y: top,
      w: r.width,
      h: bottom - top,
      drawer: { x: left, y: top, w: right - left, h: bottom - top },
    };
  }
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** Let native scrolling win. Only consume the synthetic click following a completed hold. */
function touchTip(e: PointerEvent<HTMLElement>, store: TipStore, ref: TooltipRef) {
  const el = e.currentTarget;
  if (e.pointerType !== 'touch' || !e.isPrimary || (e.target as Element).closest('[data-tip]') !== el) return;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let held = false;
  const open = () => {
    if (!el.isConnected) return;
    held = true;
    store.closeAll();
    store.openNow(0, ref, anchorOf(el));
    store.pin();
  };
  const consumeClick = () => {
    const suppress = (click: MouseEvent) => {
      click.stopPropagation();
      click.preventDefault();
    };
    // A sheet may have opened under the finger. Browsers can retarget the
    // compatibility click to its backdrop rather than the original trigger.
    const guard = new AbortController();
    const stop = () => guard.abort();
    const once = { capture: true, once: true, signal: guard.signal };
    window.addEventListener('click', suppress, once);
    window.addEventListener('pointerdown', stop, once);
    setTimeout(stop, 600);
  };
  const quick = !el.closest('button, a, [role="button"]');
  const timer = quick ? undefined : setTimeout(open, 430);
  const cancel = () => {
    clearTimeout(timer);
    controller.abort();
  };
  window.addEventListener(
    'pointermove',
    (p) => {
      if (!held && Math.hypot(p.clientX - e.clientX, p.clientY - e.clientY) >= 9) cancel();
    },
    options,
  );
  window.addEventListener(
    'pointerup',
    () => {
      cancel();
      if (quick) open();
      if (held) consumeClick();
    },
    options,
  );
  window.addEventListener('pointerdown', cancel, options);
  window.addEventListener('pointercancel', cancel, options);
  window.addEventListener('blur', cancel, options);
}

export function useTip(ref: TooltipRef | undefined | null): TipHandlers {
  const store = useContext(TipStoreContext);
  const level = useContext(TipLevelContext);
  const key = ref ? JSON.stringify(ref) : '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: ссылка сравнивается по содержимому (key)
  return useMemo(() => {
    if (!ref) return {};
    return {
      'data-tip': ref.kind,
      onPointerDownCapture: (e) => touchTip(e, store, ref),
      onPointerEnter: (e) => {
        if (e.pointerType === 'touch') return;
        store.enterTrigger(level, ref, anchorOf(e.currentTarget));
      },
      onPointerLeave: () => store.leaveTrigger(level),
      onFocus: (e) => {
        if (!e.currentTarget.closest('.lp-mobile')) store.enterTrigger(level, ref, anchorOf(e.currentTarget));
      },
      onBlur: () => store.leaveTrigger(level),
    };
  }, [store, level, key]);
}
