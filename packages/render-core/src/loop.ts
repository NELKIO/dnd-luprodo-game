/**
 * Кадровый цикл на `requestAnimationFrame` с фиксированным шагом: `fixed(dt)` вызывается 0..N раз за кадр
 * с постоянным `dt` (аккумулятор, предел подшагов против «спирали смерти»), `frame(dt, alpha)` — раз в кадр
 * (`alpha` — доля шага для интерполяции). Пауза снимает rAF; после `resume` нет скачка `dt`.
 * Скрытая вкладка останавливает цикл (`pauseWhenHidden`) — отдельно от ручной паузы: показ вкладки не снимает
 * `pause()`, а `resume()` при скрытой вкладке не запускает rAF. Счётчик FPS — для dev-оверлея.
 */

export interface LoopHandlers {
  /** Шаг симуляции фиксированной длины, с. */
  fixed?(dt: number): void;
  /** Кадр: `dt` — реальное время с прошлого кадра (с, обрезано `maxDelta`), `alpha` — доля фиксированного шага. */
  frame(dt: number, alpha: number, now: number): void;
}

export interface FrameScheduler {
  request(cb: (now: number) => void): number;
  cancel(id: number): void;
}

export interface LoopOptions {
  /** Фиксированный шаг, с (по умолчанию 1/60). */
  fixedStep?: number;
  /** Предел `dt` за кадр, с (по умолчанию 0,1). */
  maxDelta?: number;
  /** Предел фиксированных шагов за кадр (по умолчанию 5); остаток отбрасывается. */
  maxSubSteps?: number;
  /** Пауза при скрытой вкладке (по умолчанию да, если есть `document`). */
  pauseWhenHidden?: boolean;
  /** Источник видимости (по умолчанию `document`); `null` — не следить. */
  visibility?: VisibilitySource | null;
  /**
   * Верхний предел FPS (например `60` на экранах ProMotion 120 Гц); `0` или не задано — без ограничения.
   * Работает через фазовый дедлайн с допуском джиттера (на 60 Гц кадры не пропускаются).
   */
  maxFps?: number;
  scheduler?: FrameScheduler;
}

/** То, что цикл берёт у `document`: флаг `hidden` и событие `visibilitychange`. */
export interface VisibilitySource {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', fn: () => void): void;
  removeEventListener(type: 'visibilitychange', fn: () => void): void;
}

export interface LoopStats {
  /** Сглаженный FPS. */
  fps: number;
  /** Сглаженная длительность кадра, мс. */
  frameMs: number;
  frames: number;
}

export interface RenderLoop {
  start(): void;
  stop(): void;
  pause(): void;
  resume(): void;
  readonly running: boolean;
  /** Ручная пауза (`pause()`); скрытие вкладки её не меняет. */
  readonly paused: boolean;
  /** Вкладка скрыта — кадры не идут независимо от `paused`. */
  readonly hidden: boolean;
  readonly stats: Readonly<LoopStats>;
  /** Один кадр с меткой времени `now` (мс) — то, что делает rAF; для тестов и ручного шага. */
  tick(now: number): void;
}

/** Аккумулятор фиксированного шага (чистый): сколько шагов сделать и остаток. */
export interface Accumulator {
  acc: number;
}

/** Добавить `dt` и вернуть число фиксированных шагов (не больше `maxSteps`; лишнее время отбрасывается). */
export function accumulate(a: Accumulator, dt: number, step: number, maxSteps: number): number {
  a.acc += dt;
  let n = Math.floor(a.acc / step + 1e-9);
  if (n > maxSteps) {
    n = maxSteps;
    a.acc = 0;
    return n;
  }
  a.acc -= n * step;
  if (a.acc < 0) a.acc = 0;
  return n;
}

function defaultScheduler(): FrameScheduler {
  return {
    request: (cb) => requestAnimationFrame(cb),
    cancel: (id) => cancelAnimationFrame(id),
  };
}

export function createLoop(handlers: LoopHandlers, opts: LoopOptions = {}): RenderLoop {
  const step = opts.fixedStep ?? 1 / 60;
  const maxDelta = opts.maxDelta ?? 0.1;
  const maxSub = opts.maxSubSteps ?? 5;
  const minInterval = opts.maxFps && opts.maxFps > 0 ? 1000 / opts.maxFps : 0;
  const slack = minInterval > 0 ? Math.min(1.5, minInterval * 0.1) : 0;
  const sched = opts.scheduler ?? defaultScheduler();
  const acc: Accumulator = { acc: 0 };
  const stats: LoopStats = { fps: 0, frameMs: 0, frames: 0 };
  let running = false;
  let userPaused = false;
  let hiddenPaused = false;
  let rafId = -1;
  let last = -1;
  let nextFrameAt = -1;
  let previousDt = 0;
  let phaseError = 0;

  const active = () => running && !userPaused && !hiddenPaused;

  const onFrame = (now: number) => {
    rafId = -1;
    if (!active()) return;
    if (minInterval > 0) {
      if (nextFrameAt >= 0 && now < nextFrameAt - slack) {
        if (active() && rafId < 0) rafId = sched.request(onFrame);
        return;
      }
      if (nextFrameAt < 0 || now - nextFrameAt > minInterval) {
        nextFrameAt = now + minInterval;
      } else {
        nextFrameAt += minInterval;
      }
    }
    loop.tick(now);
    if (active() && rafId < 0) rafId = sched.request(onFrame);
  };

  /** Запустить rAF, если цикл должен идти; после простоя — без скачка `dt`. */
  const sync = () => {
    if (active()) {
      if (rafId < 0) {
        last = -1;
        nextFrameAt = -1;
        rafId = sched.request(onFrame);
      }
    } else if (rafId >= 0) {
      sched.cancel(rafId);
      rafId = -1;
    }
  };

  const vis: VisibilitySource | undefined =
    opts.pauseWhenHidden === false
      ? undefined
      : opts.visibility === undefined
        ? typeof document !== 'undefined'
          ? document
          : undefined
        : (opts.visibility ?? undefined);
  const onVisibility = () => {
    if (!vis) return;
    hiddenPaused = vis.hidden;
    sync();
  };

  const loop: RenderLoop = {
    get running() {
      return running;
    },
    get paused() {
      return userPaused;
    },
    get hidden() {
      return hiddenPaused;
    },
    get stats() {
      return stats;
    },
    start() {
      if (running) return;
      running = true;
      userPaused = false;
      hiddenPaused = vis?.hidden ?? false;
      last = -1;
      nextFrameAt = -1;
      acc.acc = 0;
      vis?.addEventListener('visibilitychange', onVisibility);
      sync();
    },
    stop() {
      if (!running) return;
      running = false;
      sync();
      vis?.removeEventListener('visibilitychange', onVisibility);
    },
    pause() {
      if (!running || userPaused) return;
      userPaused = true;
      sync();
    },
    resume() {
      if (!running || !userPaused) return;
      userPaused = false;
      sync();
    },
    tick(now) {
      if (!Number.isFinite(now)) return;
      const raw = last < 0 ? 0 : (now - last) / 1000;
      last = now;
      const dt = Math.min(Math.max(raw, 0), maxDelta);
      if (raw > 0) {
        const ms = raw * 1000;
        stats.frameMs = stats.frameMs === 0 ? ms : stats.frameMs + (ms - stats.frameMs) * 0.1;
        stats.fps = stats.frameMs > 0 ? 1000 / stats.frameMs : 0;
      }
      stats.frames++;
      if (handlers.fixed) {
        const n = accumulate(acc, dt, step, maxSub);
        for (let i = 0; i < n; i++) handlers.fixed(step);
      }
      // Smooth timestamp quantisation only within an uninterrupted refresh cadence.
      // Pay back the sub-ms phase error; never smear a missed vsync into later frames.
      // Simulation, interpolation alpha and FPS above always use the real clock.
      let displayDt = dt;
      if (!minInterval && dt > 0 && dt < maxDelta && Math.abs(dt - previousDt) < Math.min(0.0015, dt * 0.2)) {
        displayDt = Math.min(maxDelta, 0.55 * previousDt + 0.45 * dt + 0.2 * phaseError);
        phaseError += dt - displayDt;
      } else phaseError = 0;
      previousDt = displayDt;
      handlers.frame(displayDt, handlers.fixed ? acc.acc / step : 1, now);
    },
  };
  return loop;
}
