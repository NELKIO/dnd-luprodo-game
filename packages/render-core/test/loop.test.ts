import { describe, expect, it } from 'vitest';
import { accumulate, createLoop, type FrameScheduler } from '../src/loop';
import { stubTarget } from './fixtures';

function manualScheduler() {
  const queue = new Map<number, (now: number) => void>();
  let id = 0;
  const sched: FrameScheduler = {
    request(cb) {
      queue.set(++id, cb);
      return id;
    },
    cancel(i) {
      queue.delete(i);
    },
  };
  return {
    sched,
    pending: () => queue.size,
    frame(now: number) {
      const cbs = [...queue.values()];
      queue.clear();
      for (const cb of cbs) cb(now);
    },
  };
}

describe('accumulate — фиксированный шаг', () => {
  it('целые шаги и остаток', () => {
    const a = { acc: 0 };
    expect(accumulate(a, 0.05, 1 / 60, 5)).toBe(3);
    expect(a.acc).toBeCloseTo(0, 9);
    expect(accumulate(a, 0.01, 1 / 60, 5)).toBe(0);
    expect(accumulate(a, 0.01, 1 / 60, 5)).toBe(1);
    expect(a.acc).toBeCloseTo(0.02 - 1 / 60, 9);
  });

  it('предел подшагов: лишнее время отбрасывается («спираль смерти»)', () => {
    const a = { acc: 0 };
    expect(accumulate(a, 1, 1 / 60, 5)).toBe(5);
    expect(a.acc).toBe(0);
  });
});

describe('createLoop', () => {
  it('rAF: fixed по шагам, frame раз в кадр с alpha; dt обрезан', () => {
    const m = manualScheduler();
    const fixed: number[] = [];
    const frames: { dt: number; alpha: number }[] = [];
    const loop = createLoop(
      { fixed: (dt) => fixed.push(dt), frame: (dt, alpha) => frames.push({ dt, alpha }) },
      { scheduler: m.sched, fixedStep: 0.01, maxDelta: 0.1 },
    );
    loop.start();
    expect(m.pending()).toBe(1);
    m.frame(1000);
    m.frame(1025);
    m.frame(2000); // 975 мс простоя → dt = 0,1
    expect(frames.map((f) => f.dt)).toEqual([0, 0.025, 0.1]);
    expect(fixed.length).toBe(2 + 5); // 0,025 → 2 шага (остаток 0,005); 0,1 → предел 5 подшагов
    expect(frames[1]?.alpha).toBeCloseTo(0.5, 6);
    expect(loop.stats.frames).toBe(3);
  });

  it('пауза снимает rAF; после resume нет скачка dt; stop — останов', () => {
    const m = manualScheduler();
    const dts: number[] = [];
    const loop = createLoop({ frame: (dt) => dts.push(dt) }, { scheduler: m.sched });
    loop.start();
    m.frame(0);
    m.frame(16);
    loop.pause();
    expect(loop.paused).toBe(true);
    expect(m.pending()).toBe(0);
    loop.resume();
    m.frame(5000);
    m.frame(5016);
    expect(dts).toEqual([0, 0.016, 0, 0.016]);
    loop.stop();
    expect(loop.running).toBe(false);
    expect(m.pending()).toBe(0);
  });

  it('FPS: сглаженный счётчик', () => {
    const m = manualScheduler();
    const loop = createLoop({ frame: () => {} }, { scheduler: m.sched });
    loop.start();
    for (let i = 0; i < 120; i++) m.frame(i * (1000 / 60));
    expect(loop.stats.fps).toBeCloseTo(60, 3);
  });
});

describe('createLoop — видимость вкладки и ручная пауза', () => {
  function setup() {
    const m = manualScheduler();
    const vis = Object.assign(stubTarget(), { hidden: false });
    const loop = createLoop({ frame: () => {} }, { scheduler: m.sched, visibility: vis });
    const setHidden = (h: boolean) => {
      vis.hidden = h;
      vis.dispatch('visibilitychange', {});
    };
    return { m, vis, loop, setHidden };
  }

  it('пауза → вкладка скрыта → показана: цикл остаётся на паузе', () => {
    const { m, loop, setHidden } = setup();
    loop.start();
    loop.pause();
    setHidden(true);
    setHidden(false);
    expect(loop.paused).toBe(true);
    expect(m.pending()).toBe(0);
    loop.resume();
    expect(m.pending()).toBe(1);
  });

  it('скрыта без ручной паузы — стоит, показана — идёт; resume() при скрытой вкладке не запускает rAF', () => {
    const { m, loop, setHidden } = setup();
    loop.start();
    setHidden(true);
    expect(loop.hidden).toBe(true);
    expect(loop.paused).toBe(false);
    expect(m.pending()).toBe(0);
    loop.pause();
    loop.resume();
    expect(m.pending()).toBe(0);
    setHidden(false);
    expect(m.pending()).toBe(1);
  });

  it('stop() снимает подписку на видимость', () => {
    const { vis, loop } = setup();
    loop.start();
    expect(vis.count()).toBe(1);
    loop.stop();
    expect(vis.count()).toBe(0);
  });
});
