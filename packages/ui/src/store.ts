/**
 * Хранилища UI-кита без React: локальное состояние UI (окна, настройки, превью, тосты, масштаб) и «версия»
 * сессии. Слоты подписываются на них точечно (`useUiState`, `useSessionValue`) — изменение одной VM
 * перерисовывает только те слоты, чья выборка изменилась, а не весь HUD.
 */
import type { CostVM, GameSession, HotbarSlotVM, HoverInfoVM, UiText } from '@luprodo/game';
import type { Confirmation } from './combatSafety';
import type { UiSettings, UiWindows } from './types';

export interface Toast {
  id: number;
  text: UiText;
  tone: 'info' | 'warn' | 'good';
  /** Кнопка действия в тосте («Режим» у авто-реакции). */
  action?: { label: UiText; run(): void };
  at: number;
}

/** Локальное состояние UI (не `GameState`). */
export interface UiLocal {
  windows: UiWindows;
  settings: UiSettings;
  /** Траты, которые сейчас подсвечены (наведение на кнопку хотбара). */
  preview: CostVM[] | null;
  /** Закреплённое превью наведения (T). */
  pinnedHover: HoverInfoVM | null;
  /** Бросок, на который смотрит игрок («кость с историей»: число урона → строка журнала). */
  focusRoll: string | null;
  /** Курсор вне холста мира (над HUD, во время зума/вращения камеры) — живой HoverPreview скрывается. */
  hoverSuppressed?: boolean;
  confirmation?: Confirmation;
  toasts: Toast[];
  /** Итоговый масштаб HUD (подгонка под окно × настройка). */
  scale: number;
}

type Listener = () => void;

export class UiStore {
  /** Mounted hotbar owns the digit bindings, without invalidating any HUD subscribers. */
  hotbar?: { actor: string; cells: readonly { slot?: HotbarSlotVM }[] };
  private state: UiLocal;
  private previewValue: CostVM[] | null;
  private readonly listeners = new Set<Listener>();
  private readonly previewListeners = new Set<Listener>();

  constructor(initial: UiLocal) {
    this.state = initial;
    this.previewValue = initial.preview;
  }

  get = (): UiLocal => this.state;

  getPreview = (): CostVM[] | null => this.previewValue;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  subscribePreview = (fn: Listener): (() => void) => {
    this.previewListeners.add(fn);
    return () => {
      this.previewListeners.delete(fn);
    };
  };

  /** Обновить превью трат без уведомления общих подписчиков UiStore (только `usePreview`). */
  setPreview(preview: CostVM[] | null): void {
    if (Object.is(this.previewValue, preview)) return;
    this.previewValue = preview;
    this.state = { ...this.state, preview };
    for (const l of [...this.previewListeners]) l();
  }

  /** Новое состояние из старого; та же ссылка — без уведомлений. */
  update(fn: (s: UiLocal) => UiLocal): void {
    const next = fn(this.state);
    if (next === this.state) return;
    const previewChanged = !Object.is(this.previewValue, next.preview);
    this.state = next;
    this.previewValue = next.preview;
    for (const l of [...this.listeners]) l();
    if (previewChanged) for (const l of [...this.previewListeners]) l();
  }
}

/** Планировщик кадров (в браузере — `requestAnimationFrame`, в тестах — ручной). */
export interface FrameScheduler {
  request(fn: () => void): number;
  cancel(id: number): void;
}

export const animationFrames: FrameScheduler = {
  request: (fn) =>
    typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : (setTimeout(fn, 16) as unknown as number),
  cancel: (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)),
};

type VM = GameSession['vm'];

/** View-модели, зависящие только от состояния, истории и подачи (не от `input`/`hover`). */
const STATE_ONLY_VMS = new Set(['combatLog']);

/**
 * Версия сессии: растёт при изменении состояния, событиях и шагах подачи — сразу (`stateVersion` + `version`);
 * при изменении ввода (наведение, режим) — не чаще раза в кадр (только `version`). На сессию подписывается, пока
 * есть хотя бы один подписчик. `vm` — те же view-модели, но каждая вычисляется один раз на версию.
 */
export class SessionTicker {
  version = 0;
  stateVersion = 0;
  private readonly listeners = new Set<Listener>();
  private readonly stateListeners = new Set<Listener>();
  private offs: (() => void)[] = [];
  private frame: number | null = null;
  private cacheVersion = -1;
  private stateCacheVersion = -1;
  private readonly cache = new Map<string, unknown>();
  private readonly stateCache = new Map<string, unknown>();
  readonly vm: VM;

  constructor(
    readonly session: GameSession,
    private readonly frames: FrameScheduler = animationFrames,
  ) {
    const source = session.vm as unknown as Record<string, unknown>;
    this.vm = new Proxy({} as VM, {
      get: (_, name) => {
        const fn = source[name as string];
        if (typeof fn !== 'function' || typeof name !== 'string') return fn;
        const stateOnly = STATE_ONLY_VMS.has(name);
        return (...args: unknown[]) => {
          const key = args.length === 0 ? name : `${name}${JSON.stringify(args)}`;
          if (stateOnly) {
            if (this.stateCacheVersion !== this.stateVersion) {
              this.stateCache.clear();
              this.stateCacheVersion = this.stateVersion;
            }
            if (this.stateCache.has(key)) return this.stateCache.get(key);
            const v = (fn as (...a: unknown[]) => unknown).apply(source, args);
            this.stateCache.set(key, v);
            return v;
          }
          if (this.cacheVersion !== this.version) {
            this.cache.clear();
            this.cacheVersion = this.version;
          }
          if (this.cache.has(key)) return this.cache.get(key);
          const v = (fn as (...a: unknown[]) => unknown).apply(source, args);
          this.cache.set(key, v);
          return v;
        };
      },
    });
  }

  private hasListeners() {
    return this.listeners.size > 0 || this.stateListeners.size > 0;
  }

  subscribe = (fn: Listener): (() => void) => {
    if (!this.hasListeners()) this.attach();
    this.listeners.add(fn);
    return () => {
      if (!this.listeners.delete(fn)) return;
      if (!this.hasListeners()) this.detach();
    };
  };

  /** Подписка только на изменения состояния, событий и подачи (без `input`/`pointermove`). */
  subscribeState = (fn: Listener): (() => void) => {
    if (!this.hasListeners()) this.attach();
    this.stateListeners.add(fn);
    return () => {
      if (!this.stateListeners.delete(fn)) return;
      if (!this.hasListeners()) this.detach();
    };
  };

  getVersion = (): number => this.version;
  getStateVersion = (): number => this.stateVersion;

  private attach() {
    const now = () => this.flush();
    const later = () => this.request();
    const s = this.session;
    this.offs = [s.subscribe(now), s.onEvents(now), s.presentation.subscribe(now), s.input.subscribe(later)];
    // Пока подписки не было, изменения не считались: новая версия сбрасывает кэш VM первого рендера.
    this.stateVersion += 1;
    this.version += 1;
  }

  private detach() {
    for (const off of this.offs) off();
    this.offs = [];
    if (this.frame !== null) this.frames.cancel(this.frame);
    this.frame = null;
  }

  private request() {
    if (this.frame !== null) return;
    this.frame = this.frames.request(() => {
      this.frame = null;
      this.bump();
    });
  }

  private flush() {
    if (this.frame !== null) {
      this.frames.cancel(this.frame);
      this.frame = null;
    }
    this.stateVersion += 1;
    this.version += 1;
    for (const l of [...this.listeners]) l();
    for (const l of [...this.stateListeners]) l();
  }

  private bump() {
    this.version += 1;
    for (const l of [...this.listeners]) l();
  }
}

/** Структурное равенство VM (простые объекты, массивы, примитивы; функции — по ссылке). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.hasOwn(b, k)) return false;
    if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/**
 * Кэш выборки для `useSyncExternalStore`: пересчёт при новой версии или новом селекторе; если результат равен
 * прежнему (`eq`), возвращается прежняя ссылка — React не перерисует компонент.
 */
export class SelectCache<T> {
  private has = false;
  private version = -1;
  private select: unknown = null;
  private value: T | undefined;

  read(version: number, select: () => T, eq: (a: T, b: T) => boolean): T {
    if (this.has && this.version === version && this.select === select) return this.value as T;
    const next = select();
    const value = this.has && eq(this.value as T, next) ? (this.value as T) : next;
    this.has = true;
    this.version = version;
    this.select = select;
    this.value = value;
    return value;
  }
}
