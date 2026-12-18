/**
 * Кадровый цикл на `requestAnimationFrame` с фиксированным шагом: `fixed(dt)` вызывается 0..N раз за кадр
 * с постоянным `dt` (аккумулятор, предел подшагов против «спирали смерти»), `frame(dt, alpha)` — раз в кадр
 * (`alpha` — доля шага для интерполяции). Пауза снимает rAF; после `resume` нет скачка `dt`.
 * Скрытая вкладка ставит цикл на паузу (`pauseWhenHidden`). Счётчик FPS — для dev-оверлея.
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
  scheduler?: FrameScheduler;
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
  readonly paused: boolean;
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
  const sched = opts.scheduler ?? defaultScheduler();
  const acc: Accumulator = { acc: 0 };
  const stats: LoopStats = { fps: 0, frameMs: 0, frames: 0 };
  let running = false;
  let paused = false;
  let rafId = -1;
  let last = -1;

  const onFrame = (now: number) => {
    rafId = -1;
    if (!running || paused) return;
    loop.tick(now);
    if (running && !paused && rafId < 0) rafId = sched.request(onFrame);
  };

  const schedule = () => {
    if (rafId < 0) rafId = sched.request(onFrame);
  };
  const unschedule = () => {
    if (rafId >= 0) sched.cancel(rafId);
    rafId = -1;
  };

  const doc = typeof document !== 'undefined' ? document : undefined;
  const onVisibility = () => {
    if (!doc) return;
    if (doc.hidden) loop.pause();
    else loop.resume();
  };
  const watchVisibility = (opts.pauseWhenHidden ?? true) && doc !== undefined;

  const loop: RenderLoop = {
    get running() {
      return running;
    },
    get paused() {
      return paused;
    },
    get stats() {
      return stats;
    },
    start() {
      if (running) return;
      running = true;
      paused = false;
      last = -1;
      acc.acc = 0;
      if (watchVisibility) doc?.addEventListener('visibilitychange', onVisibility);
      schedule();
    },
    stop() {
      running = false;
      unschedule();
      if (watchVisibility) doc?.removeEventListener('visibilitychange', onVisibility);
    },
    pause() {
      if (!running || paused) return;
      paused = true;
      unschedule();
    },
    resume() {
      if (!running || !paused) return;
      paused = false;
      last = -1;
      schedule();
    },
    tick(now) {
      const raw = last < 0 ? 0 : (now - last) / 1000;
      last = now;
      const dt = Math.min(Math.max(raw, 0), maxDelta);
      if (raw > 0) {
        const ms = raw * 1000;
        stats.frameMs = stats.frames === 0 ? ms : stats.frameMs + (ms - stats.frameMs) * 0.1;
        stats.fps = stats.frameMs > 0 ? 1000 / stats.frameMs : 0;
      }
      stats.frames++;
      if (handlers.fixed) {
        const n = accumulate(acc, dt, step, maxSub);
        for (let i = 0; i < n; i++) handlers.fixed(step);
      }
      handlers.frame(dt, handlers.fixed ? acc.acc / step : 1, now);
    },
  };
  return loop;
}
