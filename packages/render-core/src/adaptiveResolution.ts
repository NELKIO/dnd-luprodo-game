/**
 * Адаптивное разрешение (по желанию скина): DPR рендера шагами между `min` и `max` по длительности кадра
 * (`loop.stats.frameMs`). Кадры копятся окном `windowMs`; среднее выше `targetMs + hysteresisMs` — шаг вниз.
 * Вверх — проба после паузы `probeMs`, если среднее не выше `targetMs + hysteresisMs / 2`: при vsync длительность
 * кадра не показывает запас, поэтому повышение — это проверка. Проба не удалась (следующее окно плохое) — шаг назад
 * и пауза до следующей пробы удваивается (до `maxProbeMs`): без «пилы». После смены DPR `settleMs` кадры не
 * считаются (пересоздание буферов даёт рывок). `max` не выше DPR устройства.
 */
import type { PixelRatioSource } from './types';

/** Что нужно адаптеру от контекста (`createThreeContext` подходит). */
export interface PixelRatioHost {
  setPixelRatio(ratio: PixelRatioSource | null): void;
}

export interface AdaptiveResolutionOptions {
  /** Нижний предел DPR. */
  min: number;
  /** Верхний предел DPR (дополнительно ограничен DPR устройства). */
  max: number;
  /** Начальный DPR. */
  start: number;
  /** Целевая длительность кадра, мс (60 FPS — 16,7). */
  targetMs: number;
  /** Зазор над целью до шага вниз, мс. */
  hysteresisMs: number;
  /** Шаг DPR (по умолчанию 0,125). */
  step?: number;
  /** Окно усреднения, мс (по умолчанию 1000). */
  windowMs?: number;
  /** Пауза после смены DPR, кадры которой не считаются, мс (по умолчанию 400). */
  settleMs?: number;
  /** Пауза до первой пробы вверх после смены DPR, мс (по умолчанию 3000). */
  probeMs?: number;
  /** Предел паузы между пробами после неудач, мс (по умолчанию 60000). */
  maxProbeMs?: number;
  /** Часы, мс (тесты — поддельные). По умолчанию `performance.now`. */
  now?: () => number;
  /** DPR устройства (по умолчанию `devicePixelRatio`). */
  devicePixelRatio?: () => number;
}

export interface AdaptiveResolution {
  /** Текущий DPR. */
  readonly ratio: number;
  /** Закреплённый DPR (`pin`) или `null`. */
  readonly pinned: number | null;
  /** Передать длительность кадра, мс (раз в кадр, обычно `loop.stats.frameMs`). */
  update(frameMs: number): void;
  /** Закрепить DPR (адаптация стоит) или `null` — продолжить адаптацию с него. */
  pin(ratio: number | null): void;
  /** Снять переопределение DPR с контекста. */
  dispose(): void;
}

export function createAdaptiveResolution(host: PixelRatioHost, opts: AdaptiveResolutionOptions): AdaptiveResolution {
  const now = opts.now ?? (() => performance.now());
  const device = opts.devicePixelRatio ?? (() => globalThis.devicePixelRatio || 1);
  const step = opts.step ?? 0.125;
  const windowMs = opts.windowMs ?? 1000;
  const settleMs = opts.settleMs ?? 400;
  const baseProbe = opts.probeMs ?? 3000;
  const maxProbe = opts.maxProbeMs ?? 60000;
  const high = opts.targetMs + opts.hysteresisMs;
  const good = opts.targetMs + opts.hysteresisMs / 2;

  const bounds = () => {
    const max = Math.max(opts.min, Math.min(opts.max, device()));
    return { min: Math.min(opts.min, max), max };
  };
  const clampRatio = (r: number) => {
    const b = bounds();
    return Math.round(Math.min(Math.max(r, b.min), b.max) * 1000) / 1000;
  };

  let ratio = clampRatio(opts.start);
  let pinned: number | null = null;
  let changedAt = now();
  let windowStart = -1;
  let sum = 0;
  let n = 0;
  let probeDelay = baseProbe;
  let probing = false;
  let disposed = false;

  const apply = (r: number) => {
    ratio = r;
    changedAt = now();
    windowStart = -1;
    sum = 0;
    n = 0;
    host.setPixelRatio(r);
  };
  host.setPixelRatio(ratio);

  return {
    get ratio() {
      return ratio;
    },
    get pinned() {
      return pinned;
    },
    update(frameMs) {
      if (disposed || pinned !== null || !(frameMs > 0) || !Number.isFinite(frameMs)) return;
      const t = now();
      // Do not mix samples from before and after a suspended rendering loop.
      if (windowStart >= 0 && t - windowStart > windowMs * 2) {
        windowStart = -1;
        n = sum = 0;
      }
      if (t - changedAt < settleMs) return;
      if (windowStart < 0) windowStart = t;
      sum += frameMs;
      n++;
      if (t - windowStart < windowMs) return;
      const avg = sum / n;
      windowStart = t;
      sum = 0;
      n = 0;
      const b = bounds();
      if (avg > high) {
        if (probing) probeDelay = Math.min(probeDelay * 2, maxProbe);
        probing = false;
        if (ratio > b.min) apply(clampRatio(ratio - step));
        return;
      }
      if (probing) {
        // Проба выдержала окно — следующая снова через базовую паузу.
        probing = false;
        probeDelay = baseProbe;
      }
      if (avg <= good && ratio < b.max && t - changedAt >= probeDelay) {
        probing = true;
        apply(clampRatio(ratio + step));
      } else if (ratio > b.max) apply(b.max);
    },
    pin(r) {
      if (disposed) return;
      if (r === null) {
        pinned = null;
        probing = false;
        probeDelay = baseProbe;
        apply(clampRatio(ratio));
        return;
      }
      pinned = r;
      ratio = r;
      host.setPixelRatio(r);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      host.setPixelRatio(null);
    },
  };
}
