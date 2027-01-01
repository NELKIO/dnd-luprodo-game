/**
 * Точечные подписки вместо перерисовки всего HUD: версия сессии (ввод — не чаще раза в кадр), кэш VM на версию,
 * выбор с глубоким сравнением (слот перерисовывается, только если его VM изменилась), локальное хранилище UI.
 */
import { createMockSession, type GameSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';
import { deepEqual, type FrameScheduler, SelectCache, SessionTicker, UiStore } from '../src/store';
import { DEFAULT_SETTINGS } from '../src/types';

/** Ручной «кадр»: запросы копятся, `flush()` выполняет их. */
function manualFrames(): FrameScheduler & { flush(): void; pending(): number } {
  let seq = 0;
  const q = new Map<number, () => void>();
  return {
    request(fn) {
      seq += 1;
      q.set(seq, fn);
      return seq;
    },
    cancel(id) {
      q.delete(id);
    },
    flush() {
      const fns = [...q.values()];
      q.clear();
      for (const fn of fns) fn();
    },
    pending: () => q.size,
  };
}

/** Сессия-заглушка с ручными источниками изменений. */
function fakeSession() {
  const subs = { state: new Set<() => void>(), events: new Set<() => void>(), input: new Set<() => void>() };
  const pres = new Set<() => void>();
  const add = (set: Set<() => void>) => (fn: () => void) => {
    set.add(fn);
    return () => set.delete(fn);
  };
  let calls = 0;
  const session = {
    subscribe: add(subs.state),
    onEvents: add(subs.events),
    input: { subscribe: add(subs.input) },
    presentation: { subscribe: add(pres) },
    vm: {
      party: () => {
        calls += 1;
        return { members: [{ id: 'pim' }] };
      },
    },
  } as unknown as GameSession;
  const fire = (set: Set<() => void>) => {
    for (const fn of [...set]) fn();
  };
  return {
    session,
    subs,
    calls: () => calls,
    state: () => fire(subs.state),
    input: () => fire(subs.input),
    listeners: () => subs.state.size + subs.events.size + subs.input.size + pres.size,
  };
}

describe('SessionTicker', () => {
  it('изменения ввода сливаются в одно уведомление за кадр', () => {
    const f = fakeSession();
    const frames = manualFrames();
    const ticker = new SessionTicker(f.session, frames);
    const seen = vi.fn();
    const off = ticker.subscribe(seen);
    const v0 = ticker.version;
    f.input();
    f.input();
    f.input();
    expect(seen).not.toHaveBeenCalled();
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(seen).toHaveBeenCalledOnce();
    expect(ticker.version).toBe(v0 + 1);
    off();
  });

  it('изменение состояния — сразу и забирает отложенный кадр ввода', () => {
    const f = fakeSession();
    const frames = manualFrames();
    const ticker = new SessionTicker(f.session, frames);
    const seen = vi.fn();
    const off = ticker.subscribe(seen);
    f.input();
    f.state();
    expect(seen).toHaveBeenCalledOnce();
    expect(frames.pending()).toBe(0);
    off();
  });

  it('подписка на сессию живёт, пока есть подписчики', () => {
    const f = fakeSession();
    const ticker = new SessionTicker(f.session, manualFrames());
    expect(f.listeners()).toBe(0);
    const a = ticker.subscribe(() => {});
    const b = ticker.subscribe(() => {});
    expect(f.listeners()).toBe(4);
    a();
    expect(f.listeners()).toBe(4);
    b();
    expect(f.listeners()).toBe(0);
  });

  it('VM кэшируется на версию: несколько слотов — один вызов', () => {
    const f = fakeSession();
    const frames = manualFrames();
    const ticker = new SessionTicker(f.session, frames);
    const off = ticker.subscribe(() => {});
    const a = ticker.vm.party();
    const b = ticker.vm.party();
    expect(a).toBe(b);
    expect(f.calls()).toBe(1);
    f.state();
    ticker.vm.party();
    expect(f.calls()).toBe(2);
    off();
  });
});

describe('SelectCache и deepEqual', () => {
  it('равная по содержимому VM сохраняет прежнюю ссылку — слот не перерисуется', () => {
    const cache = new SelectCache<{ hp: number[] }>();
    const sel = () => ({ hp: [1, 2] });
    const a = cache.read(1, sel, deepEqual);
    const b = cache.read(2, () => ({ hp: [1, 2] }), deepEqual);
    expect(b).toBe(a);
    const c = cache.read(3, () => ({ hp: [1, 3] }), deepEqual);
    expect(c).not.toBe(a);
    expect(c).toEqual({ hp: [1, 3] });
  });

  it('та же версия и тот же селектор — без пересчёта', () => {
    const cache = new SelectCache<number>();
    const sel = vi.fn(() => 5);
    cache.read(1, sel, Object.is);
    cache.read(1, sel, Object.is);
    expect(sel).toHaveBeenCalledOnce();
  });

  it('reuses fresh selector closures until a captured value or the stream version changes', () => {
    const cache = new SelectCache<{ id: string; type: string }>();
    const read = vi.fn((id: string, type: string) => ({ id, type }));
    const render = (version: number, id: string, type: string) =>
      cache.read(version, () => read(id, type), deepEqual, [id, type]);
    const first = render(1, 'boss', 'cold');
    for (let i = 0; i < 50; i++) expect(render(1, 'boss', 'cold')).toBe(first);
    expect(read).toHaveBeenCalledOnce();
    expect(render(1, 'ally', 'cold').id).toBe('ally');
    const next = render(1, 'ally', 'fire');
    expect(next.type).toBe('fire');
    expect(render(2, 'ally', 'fire')).toBe(next);
    expect(read).toHaveBeenCalledTimes(4);
    const fixed = new SelectCache<number>();
    const selector = vi.fn(() => 42);
    for (let i = 0; i < 50; i++) fixed.read(1, () => selector(), Object.is);
    expect(selector).toHaveBeenCalledOnce();
  });

  it('deepEqual: примитивы, массивы, объекты, undefined-поля', () => {
    expect(deepEqual({ a: [1, { b: 'x' }] }, { a: [1, { b: 'x' }] })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual(null, undefined)).toBe(false);
    expect(deepEqual(Number.NaN, Number.NaN)).toBe(true);
  });
});

describe('UiStore', () => {
  it('уведомляет только при новом состоянии', () => {
    const store = new UiStore({
      windows: {},
      settings: DEFAULT_SETTINGS,
      preview: null,
      pinnedHover: null,
      focusRoll: null,
      toasts: [],
      scale: 1,
    });
    const seen = vi.fn();
    store.subscribe(seen);
    store.update((s) => s);
    expect(seen).not.toHaveBeenCalled();
    store.update((s) => ({ ...s, focusRoll: 'r1' }));
    expect(seen).toHaveBeenCalledOnce();
    expect(store.get().focusRoll).toBe('r1');
  });
});

describe('HUD читает VM один раз на версию', () => {
  it('hotbar() вызывается один раз, даже когда его читают хотбар, «Конец хода», ресурсы и чип наведения', () => {
    const base = createMockSession('combat');
    const actor = base.input.actor ?? base.vm.party().members[0]?.id ?? '';
    const slot = base.vm
      .hotbar(actor)
      .tabs.flatMap((t) => t.slots)
      .find((s) => s.enabled && s.choice);
    if (slot) base.input.beginAction(slot.choice, actor);
    let calls = 0;
    const vm = new Proxy(base.vm, {
      get(target, name, recv) {
        const v = Reflect.get(target, name, recv);
        if (name !== 'hotbar' || typeof v !== 'function') return v;
        return (...args: unknown[]) => {
          calls += 1;
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    const session: GameSession = { ...base, vm, input: base.input };
    renderToString(createElement(GameUI, { session, layout: 'bg3', captureKeyboard: false }));
    expect(calls).toBe(1);
  });
});
