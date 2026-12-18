import type { GameSession } from '@luprodo/game';
import type { Renderer, SkinId } from '@luprodo/render-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SkinHost } from './skinHost';
import { type AnySkin, type LoadedSkin, SKINS, skinEntry } from './skins';

type Stage = 'init' | 'sync' | 'setOverlay' | 'attach';

/** Журнал вызовов рендеров и сессии: порядок смены стиля по контрактам §7. */
function setup(opts: { fail?: { skin: SkinId; stage: Stage; tag?: 'real' | 'box' }[]; failLoad?: () => boolean } = {}) {
  const log: string[] = [];
  const clicks: Array<{ button: 'left' | 'right'; x: number; y: number }> = [];
  const state = { seq: 7 };
  const overlay = { selection: [], rangeRings: [], highlights: [], markers: [] };
  const inits = new Map<string, () => void>();
  let manual = false;
  const failing = (id: SkinId, tag: string, stage: Stage) =>
    opts.fail?.some((f) => f.skin === id && f.stage === stage && (f.tag ?? 'real') === tag) ?? false;
  const owner = new Map<string, { id: SkinId; tag: string }>();
  let inputListener: ((s: { overlay: unknown }) => void) | undefined;
  const session = {
    getState: () => state,
    input: {
      subscribe: (fn: (s: { overlay: unknown }) => void) => {
        inputListener = fn;
        return () => undefined;
      },
      snapshot: () => ({ overlay }),
      pointerMove: () => undefined,
      pointerDown: (hit: { point?: { x: number; z: number } }, button: 'left' | 'right') => {
        clicks.push({ button, x: hit.point?.x ?? 0, y: hit.point?.z ?? 0 });
      },
    },
    presentation: {
      attach: (r: (Renderer & { name?: string }) | null) => {
        log.push(`attach ${r ? r.name : 'null'}`);
        const o = r?.name ? owner.get(r.name) : undefined;
        if (o && failing(o.id, o.tag, 'attach')) throw new Error('attach boom');
      },
    },
  } as unknown as GameSession;
  let n = 0;
  const module = (id: SkinId, tag: 'real' | 'box'): AnySkin => ({
    id,
    title: id,
    theme: { cssUrl: '', layout: skinEntry(id).layout },
    createRenderer: () => {
      const name = `${tag}${++n}`;
      owner.set(name, { id, tag });
      log.push(`create ${name}`);
      const boom = (stage: Stage) => {
        if (failing(id, tag, stage)) throw new Error(`${stage} boom`);
      };
      const r = {
        name,
        init: () => {
          log.push(`init ${name}`);
          if (failing(id, tag, 'init')) return Promise.reject(new Error('boom'));
          return manual ? new Promise<void>((res) => inits.set(name, res)) : Promise.resolve();
        },
        sync: (s: unknown) => {
          log.push(`sync ${name} ${s === state ? 'state' : '?'}`);
          boom('sync');
        },
        setOverlay: (o: unknown) => {
          log.push(`overlay ${name} ${o === overlay ? 'ok' : '?'}`);
          boom('setOverlay');
        },
        pick: (x: number, y: number) => ({ point: { x, y: 0, z: y } }),
        dispose: () => log.push(`dispose ${name}`),
      };
      return r as unknown as Renderer;
    },
  });
  const host = new SkinHost(
    {
      session,
      load: async (id): Promise<LoadedSkin> => {
        log.push(`load ${id}`);
        if (opts.failLoad?.()) throw new Error('load boom');
        return { entry: skinEntry(id), module: module(id, 'real'), fallback: null };
      },
      fallback: async (entry) => module(entry.id, 'box'),
      mount: () => ({}) as HTMLElement,
      unmount: () => undefined,
      applyTheme: (t) => {
        log.push(`theme ${t.layout}`);
      },
      assetsBase: '/assets',
      quality: 'high',
    },
    's2-stylized-3d',
  );
  return {
    host,
    log,
    clicks,
    state,
    setManual: () => {
      manual = true;
    },
    finish: (name: string) => inits.get(name)?.(),
    input: (o: unknown) => inputListener?.({ overlay: o }),
  };
}

afterEach(() => vi.restoreAllMocks());

const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

describe('SkinHost (F9)', () => {
  it('disposes the old renderer, then init + sync(state) the new one, without touching state', async () => {
    const { host, log, state } = setup();
    await host.show('s2-stylized-3d');
    expect(host.get()).toMatchObject({ ready: true, active: { entry: { id: 's2-stylized-3d' }, fallback: null } });
    log.length = 0;
    await host.show('s3-manhwa');
    expect(log).toEqual([
      'load s3-manhwa',
      'attach null',
      'dispose real1',
      'theme bg3',
      'create real2',
      'init real2',
      'sync real2 state',
      'overlay real2 ok',
      'attach real2',
    ]);
    expect(state).toEqual({ seq: 7 });
    expect(host.get().active?.entry.layout).toBe('bg3');
  });

  it('cycles through all three finalists', async () => {
    const { host } = setup();
    for (const s of SKINS) {
      await host.show(s.id);
      expect(host.get()).toMatchObject({ requested: s.id, ready: true, active: { entry: { id: s.id } } });
    }
  });

  it('serialises rapid switches: a renderer no longer wanted after init is disposed without sync or attach', async () => {
    const { host, log, setManual, finish } = setup();
    await host.show('s2-stylized-3d');
    setManual();
    log.length = 0;
    const done = host.show('s3-manhwa');
    await vi.waitFor(() => expect(log).toContain('init real2'));
    void host.show('s4-pixel-3d');
    void host.show('s2-stylized-3d');
    finish('real2');
    await vi.waitFor(() => expect(log).toContain('init real3'));
    finish('real3');
    await done;
    expect(log.filter((l) => l.startsWith('create'))).toEqual(['create real2', 'create real3']);
    expect(log.slice(log.indexOf('init real2'), log.indexOf('init real2') + 3)).toEqual([
      'init real2',
      'attach null',
      'dispose real2',
    ]);
    expect(log).not.toContain('sync real2 state');
    expect(log).not.toContain('attach real2');
    expect(host.get()).toMatchObject({
      requested: 's2-stylized-3d',
      ready: true,
      active: { entry: { id: 's2-stylized-3d' } },
    });
  });

  it('falls back to the box renderer when a real skin fails in init', async () => {
    const err = quiet();
    const { host, log } = setup({ fail: [{ skin: 's3-manhwa', stage: 'init' }] });
    await host.show('s3-manhwa');
    expect(host.get()).toMatchObject({ ready: true, active: { fallback: 'initError', error: 'boom' } });
    expect(log).toEqual([
      'load s3-manhwa',
      'theme bg3',
      'create real1',
      'init real1',
      'dispose real1',
      'theme bg3',
      'create box2',
      'init box2',
      'sync box2 state',
      'overlay box2 ok',
      'attach box2',
    ]);
    expect(err).toHaveBeenCalledOnce();
  });

  it.each(['sync', 'setOverlay', 'attach'] as const)(
    'a real skin failing in %s after init is disposed and replaced by the box renderer',
    async (stage) => {
      quiet();
      const { host, log } = setup({ fail: [{ skin: 's2-stylized-3d', stage }] });
      await host.show('s2-stylized-3d');
      expect(host.get()).toMatchObject({
        ready: true,
        error: undefined,
        active: { fallback: 'initError', error: `${stage} boom` },
      });
      expect(log).toContain('dispose real1');
      expect(log.indexOf('dispose real1')).toBeLessThan(log.indexOf('create box2'));
      if (stage === 'attach') expect(log.slice(log.indexOf('attach real1'))).toContain('attach null');
      expect(log.at(-1)).toBe('attach box2');
    },
  );

  it('when the fallback fails too: error state, no renderer, show() resolves; the next show retries', async () => {
    quiet();
    const { host, log } = setup({
      fail: [
        { skin: 's4-pixel-3d', stage: 'sync' },
        { skin: 's4-pixel-3d', stage: 'sync', tag: 'box' },
      ],
    });
    await expect(host.show('s4-pixel-3d')).resolves.toBeUndefined();
    expect(host.get()).toMatchObject({ ready: false, renderer: undefined, error: 'sync boom' });
    expect(log).toContain('dispose real1');
    expect(log).toContain('dispose box2');
    expect(log).not.toContain('attach box2');
    await host.show('s3-manhwa');
    expect(host.get()).toMatchObject({ ready: true, error: undefined, active: { entry: { id: 's3-manhwa' } } });
  });

  it('a failed module load sets the error state; retrying the same style loads again', async () => {
    quiet();
    let broken = true;
    const { host, log } = setup({ failLoad: () => broken });
    await host.show('s2-stylized-3d');
    expect(host.get()).toMatchObject({ ready: false, active: undefined, error: 'load boom' });
    broken = false;
    await host.show('s2-stylized-3d');
    expect(host.get()).toMatchObject({ ready: true, error: undefined, active: { entry: { id: 's2-stylized-3d' } } });
    expect(log.filter((l) => l.startsWith('load'))).toHaveLength(2);
  });

  it.each(['sync', 'setOverlay'] as const)(
    'a running renderer failing in %s (resync, input) goes to the error state',
    async (stage) => {
      quiet();
      const fail: { skin: SkinId; stage: Stage }[] = [];
      const { host, log, input } = setup({ fail });
      await host.show('s2-stylized-3d');
      input({ x: 1 });
      expect(log.at(-1)).toBe('overlay real1 ?');
      fail.push({ skin: 's2-stylized-3d', stage });
      if (stage === 'sync') host.resync();
      else input({ x: 2 });
      expect(host.get()).toMatchObject({ ready: false, renderer: undefined, error: `${stage} boom` });
      expect(log.slice(-2)).toEqual(['attach null', 'dispose real1']);
      fail.length = 0;
      await host.show('s2-stylized-3d');
      expect(host.get()).toMatchObject({ ready: true, error: undefined });
    },
  );

  it('dispose during init releases the renderer right after init', async () => {
    const { host, log, setManual, finish } = setup();
    setManual();
    const done = host.show('s4-pixel-3d');
    await vi.waitFor(() => expect(log).toContain('init real1'));
    host.dispose();
    expect(log).not.toContain('dispose real1');
    finish('real1');
    await done;
    expect(log.slice(-2)).toEqual(['attach null', 'dispose real1']);
    expect(log).not.toContain('attach real1');
  });

  it('bindPointer distinguishes short right-click from right-drag and ignores Alt+Left pan clicks', async () => {
    const { host, clicks } = setup();
    await host.show('s2-stylized-3d');
    const elListeners = new Map<string, Set<(e: unknown) => void>>();
    const winListeners = new Map<string, Set<(e: unknown) => void>>();
    const emit = (map: Map<string, Set<(e: unknown) => void>>, type: string, e: unknown) => {
      for (const fn of map.get(type) ?? []) fn(e);
    };
    const origWin = globalThis.window;
    const origRaf = globalThis.requestAnimationFrame;
    const origCaf = globalThis.cancelAnimationFrame;
    const fakeWin = {
      addEventListener: (t: string, fn: (e: unknown) => void) => {
        (winListeners.get(t) ?? winListeners.set(t, new Set()).get(t))?.add(fn);
      },
      removeEventListener: (t: string, fn: (e: unknown) => void) => winListeners.get(t)?.delete(fn),
    };
    vi.stubGlobal('window', fakeWin);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const el = {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      addEventListener: (t: string, fn: (e: unknown) => void) => {
        (elListeners.get(t) ?? elListeners.set(t, new Set()).get(t))?.add(fn);
      },
      removeEventListener: (t: string, fn: (e: unknown) => void) => elListeners.get(t)?.delete(fn),
    } as unknown as HTMLElement;

    const unbind = host.bindPointer(el);

    // Alt + Left-click is camera pan, never forwarded as world click.
    emit(elListeners, 'pointerdown', { button: 0, altKey: true, clientX: 50, clientY: 60, pointerId: 1 });
    expect(clicks).toHaveLength(0);

    // Normal Left-click fires immediately.
    emit(elListeners, 'pointerdown', { button: 0, altKey: false, clientX: 50, clientY: 60, pointerId: 2 });
    expect(clicks).toEqual([{ button: 'left', x: 50, y: 60 }]);

    // Right-drag (>= 6px) must NOT trigger a right-click cancel.
    emit(elListeners, 'pointerdown', { button: 2, clientX: 100, clientY: 100, pointerId: 3 });
    emit(elListeners, 'pointermove', { clientX: 120, clientY: 100, pointerId: 3 });
    emit(winListeners, 'pointerup', { button: 2, clientX: 120, clientY: 100, pointerId: 3 });
    expect(clicks).toHaveLength(1);

    // Short right-click (< 6px) fires on pointerup.
    emit(elListeners, 'pointerdown', { button: 2, clientX: 100, clientY: 100, pointerId: 4 });
    emit(winListeners, 'pointerup', { button: 2, clientX: 102, clientY: 101, pointerId: 4 });
    expect(clicks).toEqual([
      { button: 'left', x: 50, y: 60 },
      { button: 'right', x: 102, y: 101 },
    ]);

    unbind();
    vi.stubGlobal('window', origWin);
    vi.stubGlobal('requestAnimationFrame', origRaf);
    vi.stubGlobal('cancelAnimationFrame', origCaf);
  });
});
