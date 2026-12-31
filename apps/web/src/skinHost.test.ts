import type { GameSession } from '@luprodo/game';
import type { Renderer } from '@luprodo/render-core';
import { applyVisualStyle } from '@luprodo/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SkinHost } from './skinHost';
import { type AnySkin, skinEntry } from './skins';
import { type AtmospherePreset, DEFAULT_SKIN } from './url';

type Stage = 'init' | 'sync' | 'setOverlay' | 'attach';

function pendingInit() {
  let finish!: () => void;
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { promise, resolve: finish };
}

function setup(preset?: AtmospherePreset) {
  const state = { seq: 7 };
  const overlay = { selection: [] };
  let input: (s: { overlay: unknown }) => void = () => {};
  const pointerDown = vi.fn();
  const attach = vi.fn();
  const session = {
    getState: () => state,
    input: {
      subscribe: (fn: typeof input) => {
        input = fn;
        return () => {};
      },
      snapshot: () => ({ overlay }),
      pointerDown,
    },
    presentation: { attach },
  } as unknown as GameSession;
  const renderer = () => ({
    init: vi.fn(async () => {}),
    sync: vi.fn(),
    setOverlay: vi.fn(),
    dispose: vi.fn(),
    pick: vi.fn((x: number, y: number) => ({ point: { x, y: 0, z: y } })),
  });
  const real = { ...renderer(), setPreset: vi.fn(), setMood: vi.fn(), setNpcSpeed: vi.fn(), setVisualStyle: vi.fn() };
  const box = renderer();
  const entry = skinEntry(DEFAULT_SKIN);
  let signal: AbortSignal | undefined;
  const module = (r: ReturnType<typeof renderer>): AnySkin => ({
    id: entry.id,
    title: entry.titleKey,
    theme: { cssUrl: '', layout: entry.layout },
    createRenderer: (context) => {
      signal = context.signal;
      return r as unknown as Renderer;
    },
  });
  const load = vi.fn(async () => ({ entry, module: module(real), fallback: null }));
  const mount = vi.fn(() => ({}) as HTMLElement);
  const unmount = vi.fn();
  const host = new SkinHost(
    {
      session,
      load,
      fallback: async () => module(box),
      mount,
      unmount,
      assetsBase: '/assets',
      quality: 'high',
    },
    DEFAULT_SKIN,
    preset,
  );
  return {
    host,
    real,
    box,
    load,
    mount,
    unmount,
    state,
    overlay,
    attach,
    pointerDown,
    signal: () => signal,
    emit: (o: unknown) => input({ overlay: o }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const fail = () => {
  throw new Error('boom');
};

describe('SkinHost (S4)', () => {
  it('applies visual style before sync and changes it without restarting the renderer', async () => {
    vi.stubGlobal('document', { documentElement: { dataset: { visualStyle: 'ink' } } });
    const { host, real } = setup();
    await host.show(DEFAULT_SKIN);
    expect(real.setVisualStyle).toHaveBeenCalledBefore(real.sync);
    applyVisualStyle('diorama');
    host.setMood('storm');
    host.setMood('auto');
    expect(real.setMood.mock.calls).toEqual([['storm'], ['auto']]);
    expect(real.sync).toHaveBeenCalledOnce();
    host.dispose();
    applyVisualStyle('classic');
    expect(real.setVisualStyle.mock.calls).toEqual([['realism'], ['diorama']]);
  });

  it('starts in sakura and changes the atmosphere in place without touching state', async () => {
    const { host, real, mount, state, overlay, attach } = setup();
    await host.show(DEFAULT_SKIN);
    expect(host.get()).toMatchObject({ ready: true, preset: 'sakura', active: { fallback: null } });
    expect(real.setPreset).toHaveBeenCalledWith('sakura');
    expect(real.sync).toHaveBeenCalledWith(state);
    expect(real.setOverlay).toHaveBeenCalledWith(overlay);
    host.setPreset('twilight');
    host.setPreset('twilight');
    await host.show(DEFAULT_SKIN);
    host.setPreset('sakura');
    expect(real.setPreset.mock.calls).toEqual([['sakura'], ['twilight'], ['sakura']]);
    expect(real.setNpcSpeed).toHaveBeenCalledWith(1);
    host.setNpcSpeed(1.5);
    host.setNpcSpeed(1.5);
    host.setNpcSpeed(2);
    expect(real.setNpcSpeed.mock.calls).toEqual([[1], [1.5], [2]]);
    expect(host.get().npcSpeed).toBe(2);
    expect(host.get().renderer).toBe(real);
    expect(mount).toHaveBeenCalledOnce();
    expect(real.sync).toHaveBeenCalledOnce();
    expect(attach).toHaveBeenCalledOnce();
    expect(state).toEqual({ seq: 7 });
  });

  it('applies the latest preset during init before sync, with a single renderer', async () => {
    const { host, real } = setup('twilight');
    const pending = pendingInit();
    real.init.mockReturnValue(pending.promise);
    const done = host.show(DEFAULT_SKIN);
    await vi.waitFor(() => expect(real.init).toHaveBeenCalledOnce());
    expect(host.get().preset).toBe('twilight');
    host.setPreset('sakura');
    expect(host.show(DEFAULT_SKIN)).toBe(done);
    pending.resolve();
    await done;
    expect(real.setPreset).toHaveBeenCalledWith('sakura');
    expect(real.setPreset).toHaveBeenCalledBefore(real.sync);
    expect(host.get()).toMatchObject({ requested: DEFAULT_SKIN, ready: true, preset: 'sakura' });
  });

  it.each<Stage>(['init', 'sync', 'setOverlay', 'attach'])('falls back after failure in %s', async (stage) => {
    const err = quiet();
    const { host, real, box, attach } = setup();
    if (stage === 'attach') attach.mockImplementationOnce(fail);
    else real[stage].mockImplementationOnce(fail);
    await host.show(DEFAULT_SKIN);
    expect(host.get()).toMatchObject({ ready: true, active: { fallback: 'initError', error: 'boom' } });
    expect(real.dispose).toHaveBeenCalledOnce();
    expect(real.dispose).toHaveBeenCalledBefore(box.init);
    if (stage === 'attach') expect(attach).toHaveBeenCalledWith(null);
    expect(attach).toHaveBeenLastCalledWith(box);
    host.setPreset('twilight');
    expect(host.get().renderer).toBe(box);
    expect(err).toHaveBeenCalledOnce();
  });

  it('shows an error when the fallback also fails, then retries S4', async () => {
    quiet();
    const { host, real, box, attach } = setup();
    real.sync.mockImplementationOnce(fail);
    box.sync.mockImplementationOnce(fail);
    await expect(host.show(DEFAULT_SKIN)).resolves.toBeUndefined();
    expect(host.get()).toMatchObject({ ready: false, renderer: undefined, error: 'boom' });
    expect(real.dispose).toHaveBeenCalledOnce();
    expect(box.dispose).toHaveBeenCalledOnce();
    expect(attach).not.toHaveBeenCalled();
    await host.show(DEFAULT_SKIN);
    expect(host.get()).toMatchObject({ ready: true, error: undefined, active: { fallback: null } });
  });

  it('retries a failed module load', async () => {
    quiet();
    const { host, load } = setup();
    load.mockRejectedValueOnce(new Error('load boom'));
    await host.show(DEFAULT_SKIN);
    expect(host.get()).toMatchObject({ ready: false, active: undefined, error: 'load boom' });
    await host.show(DEFAULT_SKIN);
    expect(host.get()).toMatchObject({ ready: true, error: undefined });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each(['sync', 'setOverlay'] as const)('tears down a running renderer failing in %s', async (stage) => {
    quiet();
    const { host, real, emit, attach } = setup();
    await host.show(DEFAULT_SKIN);
    emit({ x: 1 });
    expect(real.setOverlay).toHaveBeenLastCalledWith({ x: 1 });
    real[stage].mockImplementationOnce(fail);
    if (stage === 'sync') host.resync();
    else emit({ x: 2 });
    expect(host.get()).toMatchObject({ ready: false, renderer: undefined, error: 'boom' });
    expect(attach).toHaveBeenLastCalledWith(null);
    expect(real.dispose).toHaveBeenCalledOnce();
    await host.show(DEFAULT_SKIN);
    expect(host.get()).toMatchObject({ ready: true, error: undefined });
  });

  it('aborts immediately, then releases the renderer without touching the disposed session', async () => {
    const { host, real, unmount, attach, signal } = setup();
    const pending = pendingInit();
    real.init.mockReturnValue(pending.promise);
    const done = host.show(DEFAULT_SKIN);
    await vi.waitFor(() => expect(real.init).toHaveBeenCalledOnce());
    expect(signal()?.aborted).toBe(false);
    host.dispose();
    expect(signal()?.aborted).toBe(true);
    expect(real.dispose).not.toHaveBeenCalled();
    pending.resolve();
    await done;
    expect(real.dispose).toHaveBeenCalledOnce();
    expect(unmount).toHaveBeenCalledOnce();
    expect(real.sync).not.toHaveBeenCalled();
    expect(attach).not.toHaveBeenCalled();
  });

  it('does not start a fallback after an aborted renderer rejects', async () => {
    const { host, real, box, unmount, signal } = setup();
    real.init.mockImplementation(
      () =>
        new Promise((_, reject) => {
          signal()?.addEventListener('abort', () => reject(new Error('cancelled')));
        }),
    );
    const done = host.show(DEFAULT_SKIN);
    await vi.waitFor(() => expect(real.init).toHaveBeenCalledOnce());
    host.dispose();
    await done;
    expect(real.dispose).toHaveBeenCalledOnce();
    expect(unmount).toHaveBeenCalledOnce();
    expect(box.init).not.toHaveBeenCalled();
    expect(host.get().error).toBeUndefined();
  });

  it('distinguishes right-click from right-drag and ignores Alt+Left pan clicks', async () => {
    const { host, pointerDown } = setup();
    await host.show(DEFAULT_SKIN);
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const el = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0 }) });
    const unbind = host.bindPointer(el as unknown as HTMLElement);
    const emit = (type: string, button: number, x: number, altKey = false) => {
      const target = type === 'pointerup' ? win : el;
      target.dispatchEvent(Object.assign(new Event(type), { button, altKey, clientX: x, clientY: 60, pointerId: 1 }));
    };
    emit('pointerdown', 0, 50, true);
    expect(pointerDown).not.toHaveBeenCalled();
    emit('pointerdown', 0, 50);
    expect(pointerDown).toHaveBeenCalledWith({ point: { x: 50, y: 0, z: 60 } }, 'left', expect.anything());
    emit('pointerdown', 2, 100);
    emit('pointermove', 2, 120);
    emit('pointerup', 2, 100);
    expect(pointerDown).toHaveBeenCalledOnce();
    emit('pointerdown', 2, 100);
    expect(pointerDown).toHaveBeenCalledOnce();
    emit('pointerup', 2, 102);
    expect(pointerDown).toHaveBeenLastCalledWith({ point: { x: 102, y: 0, z: 60 } }, 'right', expect.anything());
    unbind();
    emit('pointerdown', 0, 50);
    expect(pointerDown).toHaveBeenCalledTimes(2);
  });
});
