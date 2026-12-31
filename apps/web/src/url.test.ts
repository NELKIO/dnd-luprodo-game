import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ATMOSPHERE_KEY,
  DEFAULT_PRESET,
  defaultPresetForScenario,
  HUB_DEFAULT_PRESET,
  inviteUrl,
  normalizeSkinId,
  parseInvite,
  parseRoute,
  routeSearch,
  savedAtmosphere,
  selectAtmosphere,
  systemHubPreset,
} from './url';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('url', () => {
  it('routes menu, credits, creator, battle lobby and game (and ignores retired gallery query)', () => {
    expect(parseRoute('?gallery=1&layout=bg3')).toEqual({ page: 'hub', lang: 'ru', credits: false });
    expect(parseRoute('?gallery=1&lang=en')).toEqual({ page: 'hub', lang: 'en', credits: false });
    expect(parseRoute('')).toEqual({ page: 'hub', lang: 'ru', credits: false });
    expect(parseRoute('?lang=en&credits=1')).toEqual({ page: 'hub', lang: 'en', credits: true });
    expect(parseRoute('?compare=1')).toEqual(parseRoute(''));
    expect(parseRoute('?page=creator')).toEqual({ page: 'creator', lang: 'ru' });
    expect(parseRoute('?page=creator&lang=en')).toEqual({ page: 'creator', lang: 'en' });
    expect(parseRoute('?page=battle')).toEqual({ page: 'battle', lang: 'ru' });
    expect(parseRoute('?page=battle&lang=en')).toEqual({ page: 'battle', lang: 'en' });
    expect(parseRoute('?skin=s4-pixel-3d&seed=42&cp=combat&lang=ru&ui=1')).toEqual({
      page: 'game',
      skin: 's4-pixel-3d',
      preset: 'sakura',
      cp: 'combat',
      seed: '42',
      lang: 'ru',
      ui: true,
      dev: false,
    });
    expect(parseRoute('?skin=s4-pixel-3d&cp=combat&preset=twilight&lang=en&sim=1')).toEqual({
      page: 'game',
      skin: 's4-pixel-3d',
      preset: 'twilight',
      cp: 'combat',
      lang: 'en',
      ui: true,
      dev: false,
      sim: true,
    });
  });

  it.each(['exams', 'tower', 'map-editor', 'dm'])('routes %s in both languages', (page) => {
    for (const lang of ['ru', 'en']) {
      const route = parseRoute(`?page=${page}&lang=${lang}`);
      expect(route).toEqual({ page, lang });
      expect(parseRoute(routeSearch(route))).toEqual(route);
    }
  });

  it('remembers explicit atmospheres without persisting previews or overriding story lighting', () => {
    const data = new Map<string, string>([[ATMOSPHERE_KEY, 'invalid']]);
    vi.stubGlobal('window', { localStorage: { getItem: data.get.bind(data), setItem: data.set.bind(data) } });
    expect(savedAtmosphere()).toBeUndefined();
    for (const preset of ['twilight', 'sakura'] as const) {
      selectAtmosphere(preset);
      expect(data.get(ATMOSPHERE_KEY)).toBe(preset);
      expect(parseRoute('?cp=combat')).toMatchObject({ preset });
      expect(parseRoute('?cp=combat&preset=twilight')).toMatchObject({ preset: 'twilight' });
      expect(defaultPresetForScenario('stage0-caravan')).toBe('twilight');
      expect(defaultPresetForScenario('stage0-trial')).toBe('sakura');
      expect(savedAtmosphere()).toBe(preset);
    }
  });

  it('defaults to S4 sakura even on retired links or invalid presets', () => {
    expect(DEFAULT_PRESET).toBe('sakura');
    expect(HUB_DEFAULT_PRESET).toBe('twilight');
    expect(parseRoute('?cp=aoe')).toMatchObject({ skin: 's4-pixel-3d', preset: 'sakura', cp: 'aoe' });
    expect(parseRoute('?skin=s2&cp=nowhere&lang=de&ui=0&dev=1&preset=night')).toMatchObject({
      skin: 's4-pixel-3d',
      preset: 'sakura',
      cp: 'start',
      lang: 'ru',
      ui: false,
      dev: true,
    });
    expect(parseRoute('?preset=twilight')).toMatchObject({ page: 'game', preset: 'twilight', cp: 'start' });
    expect(parseRoute('?scenario=stage0-tournament')).toMatchObject({
      page: 'game',
      preset: 'twilight',
      scenario: 'stage0-tournament',
    });
    expect(parseRoute('?scenario=stage0-caravan')).toMatchObject({
      page: 'game',
      preset: 'twilight',
      scenario: 'stage0-caravan',
    });
    expect(parseRoute('?scenario=stage0-trial')).toMatchObject({
      page: 'game',
      preset: 'sakura',
      scenario: 'stage0-trial',
    });
    expect(defaultPresetForScenario('stage0-tournament')).toBe('twilight');
    expect(defaultPresetForScenario('stage0-caravan')).toBe('twilight');
    expect(defaultPresetForScenario('stage0-trial')).toBe('sakura');
    expect(parseRoute('?scenario=stage0-caravan&preset=sakura')).toMatchObject({
      page: 'game',
      preset: 'sakura',
      scenario: 'stage0-caravan',
    });
  });

  it('picks systemHubPreset from prefers-color-scheme with safe fallback', () => {
    vi.stubGlobal('window', undefined);
    expect(systemHubPreset()).toBe(HUB_DEFAULT_PRESET);

    vi.stubGlobal('window', {});
    expect(systemHubPreset()).toBe(HUB_DEFAULT_PRESET);

    vi.stubGlobal('window', {
      matchMedia: (query: string) => ({ matches: query === '(prefers-color-scheme: light)' }),
    });
    expect(systemHubPreset()).toBe('sakura');

    vi.stubGlobal('window', {
      matchMedia: (query: string) => ({ matches: query === '(prefers-color-scheme: dark)' }),
    });
    expect(systemHubPreset()).toBe('twilight');

    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false }),
    });
    expect(systemHubPreset()).toBe(HUB_DEFAULT_PRESET);
  });

  it('opens invites without a page, normalizes codes and preserves the Pages path', () => {
    const invite = { room: 'ABCD1234', host: 'abcdef1234567890' };
    expect(parseRoute('?room=abcd-1234&host=ABCDEF1234567890')).toEqual({ page: 'battle', lang: 'ru', ...invite });
    const link = inviteUrl(invite, new URL('https://user.github.io/luprodo_dnd/?credits=1#old'));
    expect(link).toBe('https://user.github.io/luprodo_dnd/?page=battle&room=ABCD1234&host=abcdef1234567890');
    expect(parseInvite(link)).toEqual(invite);
    expect(parseInvite(' abcd 1234 ')).toEqual({ room: 'ABCD1234' });
    expect(parseRoute('?room=abcde-fghjk&host=bad')).toEqual({ page: 'battle', lang: 'ru', room: 'ABCDEFGHJK' });
    expect(parseRoute('?room=bad')).toEqual(parseRoute(''));
    expect(parseInvite('https://example.com/not-a-room')).toBeUndefined();
  });

  it('normalizes S4 only', () => {
    for (const id of ['s4', '4', 'S4-PIXEL-3D']) expect(normalizeSkinId(id)).toBe('s4-pixel-3d');
    for (const id of ['s2', '3', 's3', 's5', '', null]) expect(normalizeSkinId(id)).toBeUndefined();
  });

  it.each([
    '?cp=start',
    '?skin=4&preset=sakura',
    '?skin=s4&cp=dialogue&preset=twilight&seed=7&lang=en&ui=0&dev=1',
    '?skin=s4-pixel-3d&cp=combat&preset=sakura&seed=academy-1024&lang=ru&sim=1',
    '?skin=s4-pixel-3d&cp=start&preset=twilight&scenario=stage0-tournament&lang=ru',
    '?scenario=stage0-tournament',
    '?skin=s4-pixel-3d&cp=start&preset=twilight&scenario=stage0-caravan&lang=ru',
    '?scenario=stage0-caravan',
    '?lang=ru&credits=1',
    '?page=creator&lang=ru',
    '?page=creator&lang=en',
    '?page=battle&lang=ru',
    '?page=battle&lang=en',
    '?page=battle&room=ABCDE-FGHJK&host=12345678&lang=en',
    '?room=ABCD-1234',
  ])('round-trips %s', (s) => {
    const r = parseRoute(s);
    expect(parseRoute(routeSearch(r))).toEqual(r);
  });
});
