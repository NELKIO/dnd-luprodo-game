/**
 * Триггер тултипа: `const tip = useTip(ref)` → `<span {...tip}>`. Уровень вложенности берётся из контекста:
 * в HUD — 0, внутри живого тултипа уровня k — k + 1, внутри закреплённого — 0 (новая живая цепочка).
 */
import type { TooltipRef } from '@luprodo/game';
import { createContext, type FocusEvent, type PointerEvent, useContext, useMemo } from 'react';
import { TipStore } from './store';

export const TipStoreContext = createContext<TipStore>(new TipStore());
export const TipLevelContext = createContext(0);

export interface TipHandlers {
  onPointerEnter?: (e: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: () => void;
  onFocus?: (e: FocusEvent<HTMLElement>) => void;
  onBlur?: () => void;
  'data-tip'?: string;
}

function anchorOf(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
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
      onPointerEnter: (e) => {
        if (e.pointerType === 'touch') return;
        store.enterTrigger(level, ref, anchorOf(e.currentTarget));
      },
      onPointerLeave: () => store.leaveTrigger(level),
      onFocus: (e) => store.enterTrigger(level, ref, anchorOf(e.currentTarget)),
      onBlur: () => store.leaveTrigger(level),
    };
  }, [store, level, key]);
}
