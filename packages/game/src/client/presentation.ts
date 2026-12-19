/**
 * Очередь подачи (контракты §5.4): пакеты событий проигрываются по одному через `PresentationSink`.
 * Без приёмника события считаются показанными сразу. A7 может взять реализацию как есть.
 */
import type { GameEvent } from '@luprodo/rules';
import type { PresentationProgress, PresentationQueue, PresentationSink } from '../types';

export const PRESENTATION_TIMEOUT_PER_EVENT_MS = 4000;

export interface PresentationQueueImpl extends PresentationQueue {
  /** Сбросить очередь (загрузка состояния): всё до `seq` считается показанным. */
  reset(seq: number): void;
}

export function createPresentationQueue(
  initialSeq: number,
  timeoutPerEventMs = PRESENTATION_TIMEOUT_PER_EVENT_MS,
): PresentationQueueImpl {
  let sink: PresentationSink | null = null;
  let presentedSeq = initialSeq;
  let queue: GameEvent[][] = [];
  let current: GameEvent[] | null = null;
  /** Поколение: `flush`/`reset` делают устаревшими пакеты, которые ещё проигрываются. */
  let generation = 0;
  let activeTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<(p: PresentationProgress) => void>();
  let waiters: (() => void)[] = [];

  const clearActiveTimer = () => {
    if (activeTimer !== undefined) {
      clearTimeout(activeTimer);
      activeTimer = undefined;
    }
  };

  const lastSeq = (events: GameEvent[]) => events.reduce((m, e) => Math.max(m, e.seq), presentedSeq);
  const notify = (phase: PresentationProgress['phase'], events: GameEvent[]) => {
    for (const fn of [...listeners]) fn({ phase, events, presentedSeq });
  };
  const settle = () => {
    if (current || queue.length > 0) return;
    const w = waiters;
    waiters = [];
    for (const fn of w) fn();
  };

  const pump = () => {
    if (current || queue.length === 0 || !sink) return;
    const batch = queue.shift() as GameEvent[];
    current = batch;
    const gen = generation;
    notify('start', batch);
    clearActiveTimer();
    const timeout = new Promise<'timeout'>((resolve) => {
      activeTimer = setTimeout(() => {
        activeTimer = undefined;
        resolve('timeout');
      }, timeoutPerEventMs * Math.max(1, batch.length));
    });
    // Приёмник может бросить синхронно или вернуть не-промис: очередь от этого не встаёт.
    const target = sink;
    const shown = Promise.resolve()
      .then(() => target.present(batch))
      .then(
        () => 'done' as const,
        () => 'done' as const,
      );
    void Promise.race([shown, timeout]).then((phase) => {
      if (gen !== generation) return;
      clearActiveTimer();
      current = null;
      presentedSeq = lastSeq(batch);
      notify(phase, batch);
      settle();
      pump();
    });
  };

  const skipAll = () => {
    clearActiveTimer();
    const skipped = [...(current ?? []), ...queue.flat()];
    generation += 1;
    current = null;
    queue = [];
    if (skipped.length > 0) {
      presentedSeq = lastSeq(skipped);
      notify('skipped', skipped);
    }
    settle();
  };

  return {
    timeoutPerEventMs,
    get presentedSeq() {
      return presentedSeq;
    },
    attach(next) {
      if (sink && next !== sink) skipAll();
      sink = next;
    },
    enqueue(events) {
      if (events.length === 0) return;
      if (!sink) {
        notify('start', events);
        presentedSeq = lastSeq(events);
        notify('done', events);
        return;
      }
      queue.push(events);
      pump();
    },
    queued: () => [...(current ?? []), ...queue.flat()],
    isIdle: () => !current && queue.length === 0,
    idle: () => (!current && queue.length === 0 ? Promise.resolve() : new Promise<void>((r) => waiters.push(r))),
    flush: skipAll,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    reset(seq) {
      clearActiveTimer();
      generation += 1;
      current = null;
      queue = [];
      presentedSeq = seq;
      settle();
    },
  };
}
