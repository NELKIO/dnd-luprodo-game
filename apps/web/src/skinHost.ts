/**
 * Смена стиля без потери состояния (контракты §7): `presentation.attach(null)` → `dispose()` старого рендера →
 * тема → `createRenderer` + `init()` нового → `sync(state)` + текущий оверлей → `presentation.attach(новый)`.
 * `GameState` не меняется: сессия одна на всю игру, рендеры приходят и уходят.
 *
 * Запросы сериализуются: пока идёт `init`, новые F9 только меняют цель. Рендер, чей стиль за время `init` уже не
 * нужен, освобождается сразу после `init` — без `sync`, `attach` и показа. После текущей смены показывается последний
 * запрошенный стиль.
 *
 * Сбои. `createRenderer` → `init` → `sync` → `setOverlay` → `attach` — один защищённый блок: если настоящий скин
 * падает на любом шаге, его рендер освобождается и показывается запасной рендер того же стиля
 * (`fallback: 'initError'`, ошибка в консоли). Если не запустился и запасной (или упали загрузка модуля, тема,
 * `sync` после `jump`), мир пуст, а `state.error` задан — `GameHost` показывает экран ошибки. `show()` не
 * отклоняется никогда; следующий `show` (F9, «Повторить») пробует заново.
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
  /** Тема скина (CSS, шрифты) — до создания рендера; хост ждёт её (ограничение времени — на стороне темы). */
  applyTheme?(theme: AnySkin['theme']): void | Promise<void>;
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
  /** Рендер активного стиля прошёл `init`, `sync` и подключён к подаче. */
  ready: boolean;
  /** Стиль не показать: не запустился даже запасной рендер (или упали загрузка модуля, тема, `sync`). */
  error?: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Started = { kind: 'ready'; renderer: Renderer } | { kind: 'failed'; error: unknown } | { kind: 'stale' };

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
        const r = this.state.ready ? this.state.renderer : undefined;
        if (!r) return;
        try {
          r.setOverlay(s.overlay);
        } catch (e) {
          this.fail(e);
        }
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

  /** Показать стиль. Promise разрешается (никогда не отклоняется), когда показан последний запрошенный стиль. */
  show(id: SkinId): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.target = id;
    if (this.state.requested !== id) this.set({ requested: id });
    if (!this.running)
      this.running = this.run()
        .catch((e: unknown) => console.error('[hub] skin switch crashed', e))
        .finally(() => {
          this.running = null;
        });
    return this.running;
  }

  /** Разрешается, когда нет текущей смены стиля. */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  /** Полная пересинхронизация рендера (после `debug.jump`/`load`). Сбой рендера — экран ошибки. */
  resync() {
    const r = this.state.ready ? this.state.renderer : undefined;
    if (!r) return;
    try {
      r.sync(this.d.session.getState());
      r.setOverlay(this.d.session.input.snapshot().overlay);
    } catch (e) {
      this.fail(e);
    }
  }

  /** Стиль уже не нужен: хост закрыт или запрошен другой. */
  private stale(id: SkinId) {
    return this.disposed || id !== this.target;
  }

  private async run() {
    while (!this.disposed && (this.state.active?.entry.id !== this.target || !this.state.ready)) {
      const id = this.target;
      try {
        const loaded = await this.d.load(id);
        if (this.stale(id)) continue;
        await this.swap(loaded);
      } catch (e) {
        this.fail(e, id);
      }
      if (this.state.error && id === this.target) break;
    }
    if (this.disposed) this.teardown();
  }

  private async swap(loaded: LoadedSkin) {
    const id = loaded.entry.id;
    this.teardown();
    this.set({ active: loaded, renderer: undefined, ready: false, error: undefined });
    let started = await this.start(loaded.module, id);
    if (started.kind === 'failed' && !loaded.fallback) {
      console.error(`[hub] skin ${id}: renderer failed, using the fallback renderer`, started.error);
      const module = await this.d.fallback(loaded.entry);
      if (this.stale(id)) return;
      this.set({ active: { entry: loaded.entry, module, fallback: 'initError', error: errText(started.error) } });
      started = await this.start(module, id);
    }
    if (started.kind === 'stale') return;
    if (started.kind === 'failed') {
      console.error(`[hub] skin ${id}: fallback renderer failed`, started.error);
      this.set({ error: errText(started.error) });
      return;
    }
    this.set({ renderer: started.renderer, ready: true });
  }

  /** Тема, затем `createRenderer` → `init` → `sync` → оверлей → `attach` одним защищённым блоком. */
  private async start(m: AnySkin, id: SkinId): Promise<Started> {
    const { session } = this.d;
    await this.d.applyTheme?.(m.theme);
    if (this.stale(id)) return { kind: 'stale' };
    const el = this.d.mount();
    let renderer: Renderer | undefined;
    let attached = false;
    try {
      renderer = m.createRenderer({
        container: el,
        session,
        assetsBase: this.d.assetsBase,
        quality: this.d.quality,
      });
      this.current = { renderer, el };
      await renderer.init();
      if (this.stale(id)) {
        // За время `init` запросили другой стиль (или закрыли хост): рендер не показывается вовсе.
        this.teardown();
        return { kind: 'stale' };
      }
      renderer.sync(session.getState());
      renderer.setOverlay(session.input.snapshot().overlay);
      attached = true;
      session.presentation.attach(renderer);
      return { kind: 'ready', renderer };
    } catch (error) {
      if (attached) session.presentation.attach(null);
      if (renderer) this.disposeRenderer(renderer);
      this.current = null;
      this.d.unmount(el);
      return { kind: 'failed', error };
    }
  }

  /** Сбой вне защищённого запуска: рендер освобождён, мир пуст, ошибка — в состоянии (экран ошибки). */
  private fail(e: unknown, id: SkinId = this.state.active?.entry.id ?? this.target) {
    console.error(`[hub] skin ${id}: failed`, e);
    this.teardown();
    this.set({ active: undefined, renderer: undefined, ready: false, error: errText(e) });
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
    try {
      this.d.session.presentation.attach(null);
    } finally {
      this.disposeRenderer(c.renderer);
      this.d.unmount(c.el);
    }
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
    const modsOf = (e: PointerEvent) => ({
      shift: e.shiftKey,
      ctrl: e.ctrlKey,
      alt: e.altKey,
      meta: e.metaKey,
    });
    const RIGHT_DRAG_PX = 6;
    let rightDown: { x: number; y: number; id: number; moved: boolean; mods: ReturnType<typeof modsOf> } | null = null;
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
      if (rightDown && e.pointerId === rightDown.id && !rightDown.moved) {
        if (Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) >= RIGHT_DRAG_PX) {
          rightDown.moved = true;
        }
      }
      pending = e;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const onDown = (e: PointerEvent) => {
      const r = live();
      if (!r) return;
      if (e.button === 0) {
        // Alt+Left-drag зарезервирован под панорамирование камеры.
        if (e.altKey) return;
        session.input.pointerDown(local(r, e), 'left', modsOf(e));
        return;
      }
      if (e.button === 2) {
        // Правый drag крутит камеру — короткий правый клик (отмена) отправляется только на pointerup без сдвига.
        rightDown = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, mods: modsOf(e) };
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!rightDown || e.pointerId !== rightDown.id || e.button !== 2) return;
      const d = rightDown;
      rightDown = null;
      if (d.moved) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= RIGHT_DRAG_PX) return;
      const r = live();
      if (r) session.input.pointerDown(local(r, e), 'right', d.mods);
    };
    const onCancel = (e: PointerEvent) => {
      if (rightDown && e.pointerId === rightDown.id) rightDown = null;
    };
    const onMenu = (e: Event) => e.preventDefault();
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    el.addEventListener('contextmenu', onMenu);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      rightDown = null;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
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
