/**
 * Drag & drop без зависимостей (Pointer Events): перетаскивание начинается после сдвига на `DRAG_THRESHOLD_PX`,
 * цель ищется `document.elementFromPoint` по атрибуту `data-drop`, отпускание вызывает `drop` цели, если она
 * принимает груз. Короткий клик без сдвига остаётся обычным кликом.
 */
import type { ContainerRef } from '@luprodo/game';
import { createContext, type PointerEvent, useContext, useEffect, useSyncExternalStore } from 'react';
import type { EntityId, EquipSlot, Rarity } from '../gameTypes';

export const DRAG_THRESHOLD_PX = 5;

/** Груз: предмет и откуда он взят. */
export interface DragItem {
  itemId: string;
  icon?: string | undefined;
  kind: string;
  rarity: Rarity;
  label: string;
  /** Предмет можно надеть в эти слоты. */
  slots: EquipSlot[];
  canEquip: boolean;
  from: { owner: EntityId; equipped?: EquipSlot } | { container: ContainerRef };
}

export interface DropTarget {
  accept(item: DragItem): boolean;
  drop(item: DragItem): void;
}

export interface DragState {
  item: DragItem;
  /** Координаты указателя в окне. */
  x: number;
  y: number;
  over?: string;
  canDrop: boolean;
}

export class DndStore {
  private state: DragState | null = null;
  private fns = new Set<() => void>();
  private targets = new Map<string, DropTarget>();
  /** Подавить клик, который браузер пошлёт после отпускания. */
  suppressClick = false;

  subscribe = (fn: () => void) => {
    this.fns.add(fn);
    return () => {
      this.fns.delete(fn);
    };
  };
  get = (): DragState | null => this.state;

  private emit() {
    for (const fn of [...this.fns]) fn();
  }

  register(id: string, t: DropTarget) {
    this.targets.set(id, t);
    return () => {
      if (this.targets.get(id) === t) this.targets.delete(id);
    };
  }

  /** Цель под точкой (без DOM — для тестов: `hit` возвращает id цели). */
  move(x: number, y: number, hit: (x: number, y: number) => string | undefined) {
    if (!this.state) return;
    const over = hit(x, y);
    const target = over ? this.targets.get(over) : undefined;
    this.state = { ...this.state, x, y, ...(over ? { over } : {}), canDrop: !!target?.accept(this.state.item) };
    if (!over) delete this.state.over;
    this.emit();
  }

  start(item: DragItem, x: number, y: number) {
    this.state = { item, x, y, canDrop: false };
    this.emit();
  }

  end(): boolean {
    const s = this.state;
    this.state = null;
    let dropped = false;
    if (s?.over) {
      const target = this.targets.get(s.over);
      if (target?.accept(s.item)) {
        target.drop(s.item);
        dropped = true;
      }
    }
    this.emit();
    return dropped;
  }

  cancel() {
    this.state = null;
    this.emit();
  }
}

export const DndContext = createContext<DndStore>(new DndStore());

function hitTest(x: number, y: number): string | undefined {
  const el = document.elementFromPoint(x, y);
  const t = el?.closest<HTMLElement>('[data-drop]');
  return t?.dataset.drop;
}

/** Обработчик `onPointerDown` для перетаскиваемого элемента. */
export function useDraggable(item: DragItem | null): { onPointerDown?: (e: PointerEvent<HTMLElement>) => void } {
  const store = useContext(DndContext);
  if (!item) return {};
  return {
    onPointerDown(e) {
      if (e.button !== 0) return;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let dragging = false;
      const move = (ev: globalThis.PointerEvent) => {
        if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_THRESHOLD_PX) return;
        if (!dragging) {
          dragging = true;
          store.start(item, ev.clientX, ev.clientY);
        }
        store.move(ev.clientX, ev.clientY, hitTest);
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('keydown', key);
        if (dragging) {
          store.suppressClick = true;
          setTimeout(() => {
            store.suppressClick = false;
          }, 0);
          store.end();
        }
      };
      const key = (ev: KeyboardEvent) => {
        if (ev.code === 'Escape' && dragging) {
          dragging = false;
          store.cancel();
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('keydown', key);
    },
  };
}

/** Регистрирует цель; возвращает атрибуты и состояние подсветки. */
export function useDropTarget(
  id: string,
  target: DropTarget,
): { attrs: { 'data-drop': string }; state: 'idle' | 'can' | 'cannot' | 'over' | 'over-bad' } {
  const store = useContext(DndContext);
  useEffect(() => store.register(id, target), [store, id, target]);
  const drag = useSyncExternalStore(store.subscribe, store.get, store.get);
  let state: 'idle' | 'can' | 'cannot' | 'over' | 'over-bad' = 'idle';
  if (drag) {
    const ok = target.accept(drag.item);
    if (drag.over === id) state = ok ? 'over' : 'over-bad';
    else state = ok ? 'can' : 'cannot';
  }
  return { attrs: { 'data-drop': id }, state };
}

export function useDragState(): DragState | null {
  const store = useContext(DndContext);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
