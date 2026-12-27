/**
 * Очередь подачи (контракты §5.4): пакеты событий проигрываются по одному через `PresentationSink`.
 * Без приёмника события считаются показанными сразу. A7 может взять реализацию как есть.
 */
import type { GameEvent } from '@luprodo/rules';
import type { PresentationProgress, PresentationQueue, PresentationSink } from '../types';

export const PRESENTATION_TIMEOUT_PER_EVENT_MS = 4000;

export interface PresentationQueueImpl extends PresentationQueue {
  readonly stagesMovement: boolean;
  readonly generation: number;
  stopFastForward(): void;
  /** Сбросить очередь (загрузка состояния): всё до `seq` считается показанным. */
  reset(seq: number): void;
}

export function createPresentationQueue(
  initialSeq: number,
  timeoutPerEventMs = PRESENTATION_TIMEOUT_PER_EVENT_MS,
  fast?: { allowed(): boolean; snap(sink: PresentationSink, events: GameEvent[]): void; changed(): void },
): PresentationQueueImpl {
  let sink: PresentationSink | null = null;
  let presentedSeq = initialSeq;
  let queue: GameEvent[][] = [];
  let current: GameEvent[] | null = null;
  // The pending list also serves as a presentation revision for HP selectors.
  // Moving the first batch from queue to current doesn't change its contents.
  let pending: readonly GameEvent[] | undefined;
  let impactedSeqs = new Set<number>();
  /** Поколение: `flush`/`reset` делают устаревшими пакеты, которые ещё проигрываются. */
  let generation = 0;
  let accelerated = false;
  let quick = false;
  // Replaying the same log after reset must not revive an old presenter's callbacks.
  const issued = new WeakSet<GameEvent>();
  let live: Set<GameEvent> | undefined;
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
  type Origin = NonNullable<PresentationProgress['impactOrigin']>;
  const notify = (phase: PresentationProgress['phase'], events: GameEvent[], impactOrigin?: Origin) => {
    const progress = { phase, events, presentedSeq, quick, generation, ...(impactOrigin && { impactOrigin }) };
    for (const fn of [...listeners]) {
      if (progress.generation !== generation) break;
      fn(progress);
    }
  };
  const emitImpact = (events: GameEvent[], origin: Origin) => {
    if (events.length === 0) return;
    const fresh = events.filter((event) => {
      if (impactedSeqs.has(event.seq)) return false;
      impactedSeqs.add(event.seq);
      return true;
    });
    if (!fresh.length) return;
    notify('impact', fresh, origin);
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
    impactedSeqs = new Set<number>();
    const gen = generation;
    const target = sink;
    // Only shorten subsequent AI packets, never flush the queue or race a human decision.
    quick = accelerated && !!fast?.allowed() && queue.length === 0;
    notify('start', batch);
    if (gen !== generation) return;
    // The sink can deliver synchronously as soon as start has been broadcast.
    const packet = batch.map((event) => {
      const token = issued.has(event) ? { ...event } : event;
      issued.add(token);
      return token;
    });
    live = new Set(packet);
    clearActiveTimer();
    const timeout = new Promise<'timeout'>((resolve) => {
      activeTimer = setTimeout(
        () => {
          activeTimer = undefined;
          resolve('timeout');
        },
        Math.min(quick ? 240 : 24000, timeoutPerEventMs * Math.max(1, batch.length)),
      );
    });
    // Приёмник может бросить синхронно или вернуть не-промис: очередь от этого не встаёт.
    const shown = Promise.resolve()
      .then(() => {
        if (gen !== generation) return;
        return target.present(packet);
      })
      .then(
        () => 'done' as const,
        (error: unknown) => {
          if (gen === generation) console.warn('presentation rejected', error);
          return 'done' as const;
        },
      );
    void Promise.race([shown, timeout]).then((phase) => {
      if (gen !== generation) return;
      clearActiveTimer();
      live = undefined;
      emitImpact(batch, phase === 'timeout' ? 'timeout' : 'drain');
      if (gen !== generation) return;
      if (quick && phase === 'timeout' && !queue.length) {
        try {
          fast?.snap(target, batch);
        } catch (error) {
          console.warn('presentation sync rejected', error);
        }
      }
      if (gen !== generation) return;
      current = null;
      pending = undefined;
      impactedSeqs = new Set<number>();
      presentedSeq = lastSeq(batch);
      notify(phase, batch);
      settle();
      pump();
    });
  };

  const skipAll = () => {
    clearActiveTimer();
    const skipped = [...(current ?? []), ...queue.flat()];
    const curRemaining = current ? current.filter((e) => !impactedSeqs.has(e.seq)) : [];
    const queuedAll = queue.flat();
    const gen = ++generation;
    live = undefined;
    current = null;
    impactedSeqs = new Set<number>();
    queue = [];
    pending = undefined;
    if (skipped.length > 0) {
      const toImpact = [...curRemaining, ...queuedAll];
      if (toImpact.length > 0) notify('impact', toImpact, 'skip');
      if (gen !== generation) return;
      presentedSeq = lastSeq(skipped);
      notify('skipped', skipped);
    }
    settle();
  };

  return {
    timeoutPerEventMs,
    get generation() {
      return generation;
    },
    get fastForwarding() {
      return accelerated;
    },
    ...(fast
      ? {
          fastForwardToDecision() {
            if (!accelerated && fast.allowed()) {
              accelerated = true;
              fast.changed();
            }
          },
        }
      : {}),
    stopFastForward() {
      accelerated = false;
    },
    get stagesMovement() {
      return sink?.stagesMovement === true;
    },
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
        quick = false;
        const gen = generation;
        notify('start', events);
        if (gen !== generation) return;
        notify('impact', events, 'headless');
        if (gen !== generation) return;
        presentedSeq = lastSeq(events);
        notify('done', events);
        return;
      }
      pending = undefined;
      queue.push(events);
      pump();
    },
    notifyImpact(events) {
      if (live)
        emitImpact(
          events.filter((e) => live?.has(e)),
          'contact',
        );
    },
    queued: () => (pending ??= [...(current ?? []), ...queue.flat()]),
    isIdle: () => !current && queue.length === 0,
    idle: () => (!current && queue.length === 0 ? Promise.resolve() : new Promise<void>((r) => waiters.push(r))),
    flush: skipAll,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    reset(seq) {
      accelerated = false;
      live = undefined;
      quick = false;
      clearActiveTimer();
      generation += 1;
      current = null;
      impactedSeqs = new Set<number>();
      queue = [];
      pending = undefined;
      presentedSeq = seq;
      settle();
    },
  };
}
