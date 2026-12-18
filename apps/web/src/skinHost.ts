/**
 * Смена стиля без потери состояния (контракты §7): `presentation.attach(null)` → `dispose()` старого рендера →
 * `createRenderer` + `init()` нового → `sync(state)` + текущий оверлей → `presentation.attach(новый)`. `GameState`
 * не меняется: сессия одна на всю игру, рендеры приходят и уходят.
 *
 * Запросы сериализуются: пока идёт `init`, новые F9 только меняют цель, и после текущей смены показывается
 * последний запрошенный стиль (без `dispose` посреди `init`). Если рендер настоящего скина падает в
 * `createRenderer`/`init`, показывается запасной рендер того же стиля (`fallback: 'initError'`, ошибка в консоли).
 *
 * Хост также подаёт сырой ввод мыши в `session.input` (`pick` активного рендера) — так делают dev-страницы
 * render-core и scene3d; рендер, который подаёт ввод сам, выставляет `ownsInput: true`.
 */
import type { GameSession } from '@luprodo/game';
import type { Renderer, SkinId } from '@luprodo/render-core';
import type { AnySkin, FallbackReason, LoadedSkin, SkinEntry } from './skins';

export interface SkinHostDeps {
  session: GameSession;
  load(id: SkinId): Promise<LoadedSkin>;
  fallback(entry: SkinEntry): Promise<AnySkin>;
  /** Новый контейнер для рендера (свой на каждый рендер: после `dispose` удаляется целиком). */
  mount(): HTMLElement;
  unmount(el: HTMLElement): void;
  /** Тема скина (CSS, шрифты) — до создания рендера. */
  applyTheme?(theme: AnySkin['theme']): void;
  assetsBase: string;
  quality: 'low' | 'high';
}

export interface ActiveSkin {
  entry: SkinEntry;
  module: AnySkin;
  fallback: FallbackReason | null;
  error?: string;
}

export interface SkinHostState {
  /** Последний запрошенный стиль. */
  requested: SkinId;
  /** Стиль, чей рендер создан или создаётся. */
  active?: ActiveSkin;
  renderer?: Renderer;
  /** Рендер активного стиля прошёл `init` и `sync`. */
  ready: boolean;
  /** Даже запасной рендер не запустился. */
  error?: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Started = { ok: true; renderer: Renderer; el: HTMLElement } | { ok: false; error: unknown };

/** Рендер, который сам подаёт ввод мыши в `session.input` (не контракт §7 — договорённость хаба). */
const ownsInput = (r: Renderer) => (r as Renderer & { ownsInput?: boolean }).ownsInput === true;

export class SkinHost {
  private state: SkinHostState;
  private readonly listeners = new Set<() => void>();
  private target: SkinId;
  private running: Promise<void> | null = null;
  private current: { renderer: Renderer; el: HTMLElement } | null = null;
  private readonly disposedRenderers = new WeakSet<Renderer>();
  private disposed = false;
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly d: SkinHostDeps,
    initial: SkinId,
  ) {
    this.target = initial;
    this.state = { requested: initial, ready: false };
    this.offs.push(
      d.session.input.subscribe((s) => {
        if (this.state.ready) this.state.renderer?.setOverlay(s.overlay);
      }),
    );
  }

  get = (): SkinHostState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<SkinHostState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of [...this.listeners]) fn();
  }

  /** Показать стиль. Promise разрешается, когда смены закончились (показан последний запрошенный стиль). */
  show(id: SkinId): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.target = id;
    if (this.state.requested !== id) this.set({ requested: id });
    if (!this.running)
      this.running = this.run().finally(() => {
        this.running = null;
      });
    return this.running;
  }

  /** Разрешается, когда нет текущей смены стиля. */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  /** Полная пересинхронизация рендера (после `debug.jump`/`load`). */
  resync() {
    const r = this.state.ready ? this.state.renderer : undefined;
    if (!r) return;
    r.sync(this.d.session.getState());
    r.setOverlay(this.d.session.input.snapshot().overlay);
  }

  private async run() {
    while (!this.disposed && (this.state.active?.entry.id !== this.target || !this.state.ready)) {
      const id = this.target;
      const loaded = await this.d.load(id);
      if (this.disposed) break;
      if (id !== this.target) continue;
      await this.swap(loaded);
      if (this.state.error) break;
    }
    if (this.disposed) this.teardown();
  }

  private async swap(loaded: LoadedSkin) {
    const { session } = this.d;
    this.teardown();
    let active: ActiveSkin = loaded;
    this.set({ active, renderer: undefined, ready: false, error: undefined });
    this.d.applyTheme?.(loaded.module.theme);
    let started = await this.start(loaded.module);
    if (!started.ok && !loaded.fallback) {
      console.error(`[hub] skin ${loaded.entry.id}: renderer failed, using the fallback renderer`, started.error);
      active = {
        entry: loaded.entry,
        module: await this.d.fallback(loaded.entry),
        fallback: 'initError',
        error: errText(started.error),
      };
      this.set({ active });
      this.d.applyTheme?.(active.module.theme);
      started = await this.start(active.module);
    }
    if (!started.ok) {
      console.error(`[hub] skin ${loaded.entry.id}: fallback renderer failed`, started.error);
      this.set({ error: errText(started.error) });
      return;
    }
    if (this.disposed) return;
    const r = started.renderer;
    r.sync(session.getState());
    r.setOverlay(session.input.snapshot().overlay);
    session.presentation.attach(r);
    this.set({ renderer: r, ready: true });
  }

  private async start(m: AnySkin): Promise<Started> {
    const el = this.d.mount();
    let renderer: Renderer | undefined;
    try {
      renderer = m.createRenderer({
        container: el,
        session: this.d.session,
        assetsBase: this.d.assetsBase,
        quality: this.d.quality,
      });
      this.current = { renderer, el };
      await renderer.init();
      return { ok: true, renderer, el };
    } catch (error) {
      if (renderer) this.disposeRenderer(renderer);
      this.current = null;
      this.d.unmount(el);
      return { ok: false, error };
    }
  }

  private disposeRenderer(r: Renderer) {
    if (this.disposedRenderers.has(r)) return;
    this.disposedRenderers.add(r);
    try {
      r.dispose();
    } catch (e) {
      console.error('[hub] renderer.dispose failed', e);
    }
  }

  /** Отключить подачу, освободить рендер и убрать его контейнер. */
  private teardown() {
    const c = this.current;
    if (!c) return;
    this.current = null;
    this.d.session.presentation.attach(null);
    this.disposeRenderer(c.renderer);
    this.d.unmount(c.el);
  }

  /** Мышь над миром → `renderer.pick` → `session.input` (ход по клетке рендера раз в кадр). */
  bindPointer(el: HTMLElement): () => void {
    const { session } = this.d;
    const live = () => {
      const r = this.state.ready ? this.state.renderer : undefined;
      return r && !ownsInput(r) ? r : undefined;
    };
    const local = (r: Renderer, e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      return r.pick(e.clientX - b.left, e.clientY - b.top);
    };
    let pending: PointerEvent | null = null;
    let raf = 0;
    const flush = () => {
      raf = 0;
      const e = pending;
      pending = null;
      const r = live();
      if (e && r) session.input.pointerMove(local(r, e));
    };
    const onMove = (e: PointerEvent) => {
      pending = e;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const onDown = (e: PointerEvent) => {
      const r = live();
      if (!r || (e.button !== 0 && e.button !== 2)) return;
      session.input.pointerDown(local(r, e), e.button === 0 ? 'left' : 'right', {
        shift: e.shiftKey,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        meta: e.metaKey,
      });
    };
    const onMenu = (e: Event) => e.preventDefault();
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('contextmenu', onMenu);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('contextmenu', onMenu);
    };
  }

  /** Освободить всё. Если идёт `init`, рендер освобождается сразу после него (без `dispose` посреди загрузки). */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.offs) off();
    if (!this.running) this.teardown();
    this.listeners.clear();
  }
}
