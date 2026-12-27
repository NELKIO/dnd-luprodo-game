/**
 * Очередь подачи (контракты §5.4): пакеты событий проигрываются по одному через `PresentationSink`.
 * Без приёмника события считаются показанными сразу. A7 может взять реализацию как есть.
 */
import type { GameEvent } from '@luprodo/rules';
import type { PresentationProgress, PresentationQueue, PresentationSink } from '../types';

export const PRESENTATION_TIMEOUT_PER_EVENT_MS = 4000;

export interface PresentationQueueImpl extends PresentationQueue {
  readonly stagesMovement: boolean;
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
  let impactedSeqs = new Set<number>();
  /** Поколение: `flush`/`reset` делают устаревшими пакеты, которые ещё проигрываются. */
  let generation = 0;
  let accelerated = false;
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
  const emitImpact = (events: GameEvent[]) => {
    if (events.length === 0) return;
    const fresh = events.filter((e) => !impactedSeqs.has(e.seq));
    if (fresh.length === 0) return;
    for (const e of fresh) impactedSeqs.add(e.seq);
    notify('impact', fresh);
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
    // Only shorten subsequent AI packets, never flush the queue or race a human decision.
    const quick = accelerated && fast?.allowed() && queue.length === 0;
    notify('start', batch);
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
    const target = sink;
    const shown = Promise.resolve()
      .then(() => target.present(batch))
      .then(
        () => 'done' as const,
        (error: unknown) => {
          console.warn('presentation rejected', error);
          return 'done' as const;
        },
      );
    void Promise.race([shown, timeout]).then((phase) => {
      if (gen !== generation) return;
      clearActiveTimer();
      emitImpact(batch);
      if (quick && phase === 'timeout' && !queue.length) {
        try {
          fast?.snap(target, batch);
        } catch (error) {
          console.warn('presentation sync rejected', error);
        }
      }
      current = null;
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
    generation += 1;
    current = null;
    impactedSeqs = new Set<number>();
    queue = [];
    if (skipped.length > 0) {
      const toImpact = [...curRemaining, ...queuedAll];
      if (toImpact.length > 0) notify('impact', toImpact);
      presentedSeq = lastSeq(skipped);
      notify('skipped', skipped);
    }
    settle();
  };

  return {
    timeoutPerEventMs,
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
        notify('start', events);
        notify('impact', events);
        presentedSeq = lastSeq(events);
        notify('done', events);
        return;
      }
      queue.push(events);
      pump();
    },
    notifyImpact(events) {
      emitImpact(events);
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
      accelerated = false;
      clearActiveTimer();
      generation += 1;
      current = null;
      impactedSeqs = new Set<number>();
      queue = [];
      presentedSeq = seq;
      settle();
    },
  };
}
