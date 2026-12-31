/**
 * Жизненный цикл S4 и запасного рендера. Повторные запросы во время init ждут тот же запуск.
 * Атмосфера меняется на месте без повторного init, sync или переподключения сессии.
 *
 * Сбои. `createRenderer` → `init` → `sync` → `setOverlay` → `attach` — один защищённый блок: если настоящий скин
 * падает на любом шаге, его рендер освобождается и показывается запасной рендер того же стиля
 * (`fallback: 'initError'`, ошибка в консоли). Если не запустился и запасной (или упали загрузка модуля, тема,
 * `sync` после `jump`), мир пуст, а `state.error` задан — `GameHost` показывает экран ошибки. `show()` не
 * отклоняется никогда; следующий `show` («Повторить») пробует заново.
 *
 * Хост также подаёт сырой ввод мыши в `session.input` (`pick` активного рендера) — так делают dev-страницы
 * render-core и scene3d; рендер, который подаёт ввод сам, выставляет `ownsInput: true`.
 */
import type { GameSession } from '@luprodo/game';
import { DRAG_THRESHOLD_PX, type Renderer, type SkinId, TOUCH_PAN_THRESHOLD_PX } from '@luprodo/render-core';
import type { SceneMood } from '@luprodo/skin-s4';
import { currentVisualStyle, type NpcSpeedMultiplier, subscribeVisualStyle, type VisualStyleId } from '@luprodo/ui';
import type { AnySkin, FallbackReason, LoadedSkin, SkinEntry } from './skins';
import { type AtmospherePreset, DEFAULT_PRESET } from './url';

// Запасной рендер не поддерживает пресеты S4 и ускорение анимаций.
type WorldRenderer = Renderer & {
  setVisualStyle?(id: VisualStyleId): void;
  setMood?(mood: SceneMood): void;
  setPreset?(preset: AtmospherePreset): void;
  setNpcSpeed?(mult: NpcSpeedMultiplier): void;
};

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
  renderer?: WorldRenderer;
  preset: AtmospherePreset;
  npcSpeed: NpcSpeedMultiplier;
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
  private running: Promise<void> | null = null;
  private current: { renderer: Renderer; el: HTMLElement; attached: boolean } | null = null;
  private readonly lifetime = new AbortController();
  private readonly disposedRenderers = new WeakSet<Renderer>();
  private disposed = false;
  private mood?: SceneMood;
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly d: SkinHostDeps,
    initial: SkinId,
    preset: AtmospherePreset = DEFAULT_PRESET,
    npcSpeed: NpcSpeedMultiplier = 1,
  ) {
    this.state = { requested: initial, preset, npcSpeed, ready: false };
    this.offs.push(
      subscribeVisualStyle(() => {
        if (this.state.ready) this.state.renderer?.setVisualStyle?.(currentVisualStyle());
      }),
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

  setMood(mood: SceneMood) {
    if (this.disposed) return;
    this.mood = mood;
    this.state.renderer?.setMood?.(mood);
  }

  setPreset(preset: AtmospherePreset) {
    if (this.disposed || preset === this.state.preset) return;
    this.state.renderer?.setPreset?.(preset);
    this.set({ preset });
  }

  setNpcSpeed(mult: NpcSpeedMultiplier) {
    if (this.disposed || mult === this.state.npcSpeed) return;
    this.state.renderer?.setNpcSpeed?.(mult);
    this.set({ npcSpeed: mult });
  }

  show(id: SkinId): Promise<void> {
    if (this.disposed || this.state.ready) return Promise.resolve();
    if (!this.running)
      this.running = this.run(id)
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

  private async run(id: SkinId) {
    try {
      const loaded = await this.d.load(id);
      if (!this.disposed) await this.swap(loaded);
    } catch (e) {
      if (!this.disposed) this.fail(e, id);
    }
    if (this.disposed) this.teardown();
  }

  private async swap(loaded: LoadedSkin) {
    const id = loaded.entry.id;
    this.teardown();
    this.set({ active: loaded, renderer: undefined, ready: false, error: undefined });
    let started = await this.start(loaded.module);
    if (this.disposed) return;
    if (started.kind === 'failed' && !loaded.fallback) {
      console.error(`[hub] skin ${id}: renderer failed, using the fallback renderer`, started.error);
      const module = await this.d.fallback(loaded.entry);
      if (this.disposed) return;
      this.set({ active: { entry: loaded.entry, module, fallback: 'initError', error: errText(started.error) } });
      started = await this.start(module);
    }
    if (this.disposed || started.kind === 'stale') return;
    if (started.kind === 'failed') {
      console.error(`[hub] skin ${id}: fallback renderer failed`, started.error);
      this.set({ error: errText(started.error) });
      return;
    }
    this.set({ renderer: started.renderer, ready: true });
  }

  /** Тема, затем `createRenderer` → `init` → `sync` → оверлей → `attach` одним защищённым блоком. */
  private async start(m: AnySkin): Promise<Started> {
    const { session } = this.d;
    await this.d.applyTheme?.(m.theme);
    if (this.disposed) return { kind: 'stale' };
    const el = this.d.mount();
    let renderer: WorldRenderer | undefined;
    try {
      renderer = m.createRenderer({
        signal: this.lifetime.signal,
        container: el,
        session,
        assetsBase: this.d.assetsBase,
        quality: this.d.quality,
      });
      this.current = { renderer, el, attached: false };
      await renderer.init();
      if (this.disposed) {
        this.teardown();
        return { kind: 'stale' };
      }
      renderer.setPreset?.(this.state.preset);
      if (this.mood) renderer.setMood?.(this.mood);
      renderer.setVisualStyle?.(currentVisualStyle());
      renderer.setNpcSpeed?.(this.state.npcSpeed);
      renderer.sync(session.getState());
      renderer.setOverlay(session.input.snapshot().overlay);
      this.current.attached = true;
      session.presentation.attach(renderer);
      return { kind: 'ready', renderer };
    } catch (error) {
      if (renderer) this.teardown();
      else this.d.unmount(el);
      return { kind: 'failed', error };
    }
  }

  /** Сбой вне защищённого запуска: рендер освобождён, мир пуст, ошибка — в состоянии (экран ошибки). */
  private fail(e: unknown, id: SkinId = this.state.requested) {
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
      if (c.attached) this.d.session.presentation.attach(null);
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
    let bounds = el.getBoundingClientRect();
    const measure = () => {
      bounds = el.getBoundingClientRect();
    };
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(el);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    const local = (r: Renderer, e: PointerEvent) => r.pick(e.clientX - bounds.left, e.clientY - bounds.top);
    const modsOf = (e: PointerEvent) => ({
      shift: e.shiftKey,
      ctrl: e.ctrlKey,
      alt: e.altKey,
      meta: e.metaKey,
    });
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
    // Camera capture happens on the canvas. A drag, pinch or cancelled contact consumes
    // the whole gesture, including the last finger to lift after a pinch.
    const fingers = new Set<number>();
    let tap: PointerEvent | undefined;
    let hold: ReturnType<typeof setTimeout> | undefined;
    const abandon = () => {
      clearTimeout(hold);
      tap = undefined;
      if (session.input.snapshot().touchPreview) session.input.clearHover?.();
    };
    const cancelHover = () => {
      pending = null;
      live()?.cancelHover?.();
    };
    const leave = () => {
      cancelHover();
      if (!fingers.size && !session.input.snapshot().touchPreview) session.input.clearHover?.();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (tap && Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) >= TOUCH_PAN_THRESHOLD_PX) abandon();
        return;
      }
      if (rightDown && e.pointerId === rightDown.id && !rightDown.moved) {
        if (Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) >= DRAG_THRESHOLD_PX) {
          rightDown.moved = true;
          leave();
        }
      }
      if (rightDown?.moved || e.buttons & 6 || (e.altKey && e.buttons)) return;
      const r = live();
      if (r?.queueHover) return r.queueHover(e.clientX - bounds.left, e.clientY - bounds.top);
      pending = e;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const onDown = (e: PointerEvent) => {
      const r = live();
      if (!r) return;
      cancelHover();
      if (e.pointerType === 'touch') {
        fingers.add(e.pointerId);
        if (fingers.size !== 1 || !e.isPrimary) return abandon();
        tap = e;
        hold = setTimeout(() => {
          if (live() !== r || !tap) return;
          const pick = local(r, tap);
          if (!pick.entity) return;
          abandon();
          session.input.inspect?.(pick.entity);
          session.input.key('KeyV');
        }, 480);
        return;
      }
      if (e.button === 1 || (e.button === 0 && e.altKey)) return leave();
      if (e.button === 0) {
        session.input.pointerDown(local(r, e), 'left', modsOf(e));
        return;
      }
      if (e.button === 2) {
        // Правый drag крутит камеру — короткий правый клик (отмена) отправляется только на pointerup без сдвига.
        rightDown = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, mods: modsOf(e) };
      }
    };
    const onUp = (e: PointerEvent) => {
      if (fingers.delete(e.pointerId)) {
        clearTimeout(hold);
        const start = tap;
        tap = undefined;
        const r = live();
        if (!r || !start || Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >= TOUCH_PAN_THRESHOLD_PX)
          return;
        const pick = local(r, e);
        if (session.input.tap) session.input.tap(pick);
        else session.input.pointerDown(pick, 'left');
        return;
      }
      if (!rightDown || e.pointerId !== rightDown.id || e.button !== 2) return;
      const d = rightDown;
      rightDown = null;
      if (d.moved) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= DRAG_THRESHOLD_PX) return;
      const r = live();
      if (r) session.input.pointerDown(local(r, e), 'right', d.mods);
    };
    const onBlur = () => {
      rightDown = null;
      if (fingers.size) abandon();
      fingers.clear();
    };
    const onCancel = (e: PointerEvent) => {
      if (fingers.delete(e.pointerId)) abandon();
      if (rightDown && e.pointerId === rightDown.id) rightDown = null;
    };
    const onMenu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur);
    el.addEventListener('lostpointercapture', onCancel);
    el.addEventListener('contextmenu', onMenu);
    return () => {
      cancelHover();
      observer?.disconnect();
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
      el.removeEventListener('pointerleave', leave);
      if (raf) cancelAnimationFrame(raf);
      rightDown = null;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onBlur);
      clearTimeout(hold);
      el.removeEventListener('lostpointercapture', onCancel);
      el.removeEventListener('contextmenu', onMenu);
    };
  }

  /** Прервать загрузку сразу. Рендеры без поддержки сигнала освобождаются по завершении `init`. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.offs) off();
    if (this.current?.attached) this.teardown();
    this.lifetime.abort();
    this.listeners.clear();
  }
}
