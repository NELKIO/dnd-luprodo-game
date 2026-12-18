import { describe, expect, it } from 'vitest';
import { normalizeSkinId, parseRoute, routeSearch } from './url';

describe('url', () => {
  it('routes gallery, menu, credits and game', () => {
    expect(parseRoute('?gallery=1&layout=bg3')).toEqual({ page: 'gallery' });
    expect(parseRoute('')).toEqual({ page: 'hub', lang: 'ru', credits: false });
    expect(parseRoute('?lang=en&credits=1')).toEqual({ page: 'hub', lang: 'en', credits: true });
    expect(parseRoute('?compare=1')).toEqual(parseRoute(''));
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
  });

  it('defaults to S4 sakura even on retired links or invalid presets', () => {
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
  });

  it('normalizes S4 only', () => {
    for (const id of ['s4', '4', 'S4-PIXEL-3D']) expect(normalizeSkinId(id)).toBe('s4-pixel-3d');
    for (const id of ['s2', '3', 's3', 's5', '', null]) expect(normalizeSkinId(id)).toBeUndefined();
  });

  it.each([
    '?cp=start',
    '?skin=4&preset=sakura',
    '?skin=s4&cp=dialogue&preset=twilight&seed=7&lang=en&ui=0&dev=1',
    '?lang=ru&credits=1',
    '?gallery=1',
  ])('round-trips %s', (s) => {
    const r = parseRoute(s);
    expect(parseRoute(routeSearch(r))).toEqual(r);
  });
});
