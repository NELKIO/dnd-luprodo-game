/**
 * Вложенные тултипы (контракты §5.1, `09_ui_ux.md` §3): цепочка «живых» тултипов по наведению и закреплённые.
 *
 * - Наведение на триггер уровня L открывает тултип L (глубже — закрывает) после задержки; если цепочка уже видна
 *   («тёплый» режим), задержка короче.
 * - Уход с триггера или тултипа уровня L закрывает уровни ≥ L через `GRACE_MS`, если указатель не зашёл в тултип L
 *   или глубже — так можно «дойти» до вложенного тултипа.
 * - `T` закрепляет текущую цепочку (она перестаёт закрываться), `Esc` закрывает всё.
 */
import type { TooltipRef } from '@luprodo/game';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Anchor extends Rect {
  /** Зона выдвижного ящика (круги/варианты слота хотбара), которую тултип не должен перекрывать. */
  drawer?: Rect;
}

export interface TipEntry {
  id: number;
  ref: TooltipRef;
  anchor: Anchor;
}

export interface TipSnapshot {
  live: TipEntry[];
  pinned: TipEntry[];
}

export const OPEN_DELAY_MS = 380;
export const WARM_DELAY_MS = 90;
export const GRACE_MS = 260;

export const sameRef = (a: TooltipRef, b: TooltipRef): boolean => JSON.stringify(a) === JSON.stringify(b);

export class TipStore {
  private snap: TipSnapshot = { live: [], pinned: [] };
  private fns = new Set<() => void>();
  private openTimer: ReturnType<typeof setTimeout> | undefined;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;
  private closeFrom = Number.POSITIVE_INFINITY;
  private seq = 0;
  private lastVisible = 0;

  constructor(private readonly now: () => number = () => Date.now()) {}

  subscribe = (fn: () => void) => {
    this.fns.add(fn);
    return () => {
      this.fns.delete(fn);
    };
  };

  get = (): TipSnapshot => this.snap;

  private set(next: Partial<TipSnapshot>) {
    this.snap = { ...this.snap, ...next };
    if (this.snap.live.length > 0) this.lastVisible = this.now();
    for (const fn of [...this.fns]) fn();
  }

  private warm(): boolean {
    return this.snap.live.length > 0 || this.now() - this.lastVisible < 400;
  }

  /** Указатель на триггере уровня `level`. */
  enterTrigger(level: number, ref: TooltipRef, anchor: Anchor) {
    clearTimeout(this.openTimer);
    const current = this.snap.live[level];
    if (current && sameRef(current.ref, ref)) {
      // Вернулись на свой триггер: оставить тултип, закрыть только более глубокие.
      if (this.closeFrom <= level) this.scheduleClose(level + 1);
      return;
    }
    this.openTimer = setTimeout(
      () => {
        this.cancelClose();
        const live = this.snap.live.slice(0, level);
        live.push({ id: ++this.seq, ref, anchor });
        this.set({ live });
      },
      this.warm() ? WARM_DELAY_MS : OPEN_DELAY_MS,
    );
  }

  leaveTrigger(level: number) {
    clearTimeout(this.openTimer);
    this.scheduleClose(level);
  }

  /** Указатель внутри живого тултипа уровня `level`. */
  enterTip(level: number) {
    if (this.closeFrom <= level) this.cancelClose();
  }

  leaveTip(level: number) {
    this.scheduleClose(level);
  }

  private cancelClose() {
    clearTimeout(this.closeTimer);
    this.closeTimer = undefined;
    this.closeFrom = Number.POSITIVE_INFINITY;
  }

  private scheduleClose(from: number) {
    if (from >= this.snap.live.length && this.closeTimer === undefined) return;
    this.closeFrom = Math.min(this.closeFrom, from);
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      const cut = this.closeFrom;
      this.closeTimer = undefined;
      this.closeFrom = Number.POSITIVE_INFINITY;
      if (cut < this.snap.live.length) this.set({ live: this.snap.live.slice(0, cut) });
    }, GRACE_MS);
  }

  /** T: закрепить цепочку. `false` — закреплять нечего. */
  pin(): boolean {
    if (this.snap.live.length === 0) return false;
    this.cancelClose();
    clearTimeout(this.openTimer);
    this.set({ pinned: [...this.snap.pinned, ...this.snap.live], live: [] });
    return true;
  }

  unpin(id: number) {
    this.set({ pinned: this.snap.pinned.filter((e) => e.id !== id) });
  }

  /** Esc: закрыть всё. `false` — ничего не было открыто. */
  closeAll(): boolean {
    clearTimeout(this.openTimer);
    this.cancelClose();
    if (this.snap.live.length === 0 && this.snap.pinned.length === 0) return false;
    this.set({ live: [], pinned: [] });
    return true;
  }

  /** Открыть сразу (тесты, галерея). */
  openNow(level: number, ref: TooltipRef, anchor: Anchor) {
    this.cancelClose();
    const live = this.snap.live.slice(0, level);
    live.push({ id: ++this.seq, ref, anchor });
    this.set({ live });
  }

  dispose() {
    clearTimeout(this.openTimer);
    clearTimeout(this.closeTimer);
  }
}
