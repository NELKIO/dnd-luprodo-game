import type { GameSession } from '@luprodo/game';
import type { Renderer, SkinId } from '@luprodo/render-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SkinHost } from './skinHost';
import { type AnySkin, type LoadedSkin, SKINS, skinEntry } from './skins';

/** Журнал вызовов рендеров и сессии: порядок смены стиля по контрактам §7. */
function setup(opts: { failInit?: SkinId[] } = {}) {
  const log: string[] = [];
  const state = { seq: 7 };
  const overlay = { selection: [], rangeRings: [], highlights: [], markers: [] };
  const inits = new Map<string, () => void>();
  let manual = false;
  const session = {
    getState: () => state,
    input: { subscribe: () => () => undefined, snapshot: () => ({ overlay }) },
    presentation: {
      attach: (r: (Renderer & { name?: string }) | null) => log.push(`attach ${r ? r.name : 'null'}`),
    },
  } as unknown as GameSession;
  let n = 0;
  const module = (id: SkinId, tag: string): AnySkin => ({
    id,
    title: id,
    theme: { cssUrl: '', layout: skinEntry(id).layout },
    createRenderer: () => {
      const name = `${tag}${++n}`;
      log.push(`create ${name}`);
      const r = {
        name,
        init: () => {
          log.push(`init ${name}`);
          if (opts.failInit?.includes(id) && tag === 'real') return Promise.reject(new Error('boom'));
          return manual ? new Promise<void>((res) => inits.set(name, res)) : Promise.resolve();
        },
        sync: (s: unknown) => log.push(`sync ${name} ${s === state ? 'state' : '?'}`),
        setOverlay: (o: unknown) => log.push(`overlay ${name} ${o === overlay ? 'ok' : '?'}`),
        dispose: () => log.push(`dispose ${name}`),
      };
      return r as unknown as Renderer;
    },
  });
  const host = new SkinHost(
    {
      session,
      load: async (id): Promise<LoadedSkin> => ({ entry: skinEntry(id), module: module(id, 'real'), fallback: null }),
      fallback: async (entry) => module(entry.id, 'box'),
      mount: () => ({}) as HTMLElement,
      unmount: () => undefined,
      applyTheme: (t) => log.push(`theme ${t.layout}`),
      assetsBase: '/assets',
      quality: 'high',
    },
    's1-painted-iso',
  );
  return {
    host,
    log,
    state,
    setManual: () => {
      manual = true;
    },
    finish: (name: string) => inits.get(name)?.(),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('SkinHost (F9)', () => {
  it('disposes the old renderer, then init + sync(state) the new one, without touching state', async () => {
    const { host, log, state } = setup();
    await host.show('s1-painted-iso');
    expect(host.get()).toMatchObject({ ready: true, active: { entry: { id: 's1-painted-iso' }, fallback: null } });
    log.length = 0;
    await host.show('s2-stylized-3d');
    expect(log).toEqual([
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

  it('cycles through all five styles', async () => {
    const { host } = setup();
    for (const s of SKINS) {
      await host.show(s.id);
      expect(host.get()).toMatchObject({ requested: s.id, ready: true, active: { entry: { id: s.id } } });
    }
  });

  it('serialises rapid switches: only the last request is shown after the running init', async () => {
    const { host, log, setManual, finish } = setup();
    await host.show('s1-painted-iso');
    setManual();
    log.length = 0;
    const done = host.show('s2-stylized-3d');
    await vi.waitFor(() => expect(log).toContain('init real2'));
    void host.show('s3-manhwa');
    void host.show('s4-pixel-3d');
    finish('real2');
    await vi.waitFor(() => expect(log).toContain('init real3'));
    finish('real3');
    await done;
    expect(log.filter((l) => l.startsWith('create'))).toEqual(['create real2', 'create real3']);
    expect(log.indexOf('dispose real2')).toBeGreaterThan(log.indexOf('sync real2 state'));
    expect(host.get()).toMatchObject({
      requested: 's4-pixel-3d',
      ready: true,
      active: { entry: { id: 's4-pixel-3d' } },
    });
  });

  it('falls back to the box renderer when a real skin fails in init', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { host, log } = setup({ failInit: ['s3-manhwa'] });
    await host.show('s3-manhwa');
    expect(host.get()).toMatchObject({ ready: true, active: { fallback: 'initError', error: 'boom' } });
    expect(log).toEqual([
      'theme webtoon',
      'create real1',
      'init real1',
      'dispose real1',
      'theme webtoon',
      'create box2',
      'init box2',
      'sync box2 state',
      'overlay box2 ok',
      'attach box2',
    ]);
    expect(err).toHaveBeenCalledOnce();
  });

  it('dispose during init releases the renderer right after init', async () => {
    const { host, log, setManual, finish } = setup();
    setManual();
    const done = host.show('s5-tabletop');
    await vi.waitFor(() => expect(log).toContain('init real1'));
    host.dispose();
    expect(log).not.toContain('dispose real1');
    finish('real1');
    await done;
    expect(log.slice(-2)).toEqual(['attach null', 'dispose real1']);
    expect(log).not.toContain('attach real1');
  });
});
