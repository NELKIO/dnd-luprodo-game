import { describe, expect, it } from 'vitest';
import { normalizeSkinId, parseRoute, routeSearch } from './url';

describe('url', () => {
  it('routes gallery, hub and game', () => {
    expect(parseRoute('?gallery=1&layout=bg3')).toEqual({ page: 'gallery' });
    expect(parseRoute('')).toEqual({ page: 'hub', lang: 'ru', credits: false });
    expect(parseRoute('?lang=en&credits=1')).toEqual({ page: 'hub', lang: 'en', credits: true });
    expect(parseRoute('?skin=s2-stylized-3d&seed=42&cp=combat&lang=ru&ui=1')).toEqual({
      page: 'game',
      skin: 's2-stylized-3d',
      cp: 'combat',
      seed: '42',
      lang: 'ru',
      ui: true,
      dev: false,
    });
  });

  it('fills defaults and rejects unknown or retired skin values', () => {
    expect(parseRoute('?cp=aoe')).toMatchObject({ page: 'game', skin: 's2-stylized-3d', cp: 'aoe', ui: true });
    expect(parseRoute('?skin=s9&cp=nowhere&lang=de&ui=0&dev=1')).toMatchObject({
      skin: 's2-stylized-3d',
      cp: 'start',
      lang: 'ru',
      ui: false,
      dev: true,
    });
    expect(parseRoute('?skin=s1&cp=combat')).toMatchObject({ skin: 's2-stylized-3d', cp: 'combat' });
    expect(parseRoute('?skin=s5-tabletop&cp=roll')).toMatchObject({ skin: 's2-stylized-3d', cp: 'roll' });
  });

  it('accepts short skin ids for the three active finalists', () => {
    expect(normalizeSkinId('s2')).toBe('s2-stylized-3d');
    expect(normalizeSkinId('3')).toBe('s3-manhwa');
    expect(normalizeSkinId('S4-PIXEL-3D')).toBe('s4-pixel-3d');
    expect(normalizeSkinId('s1')).toBeUndefined();
    expect(normalizeSkinId('5')).toBeUndefined();
    expect(normalizeSkinId('s6')).toBeUndefined();
    expect(normalizeSkinId(null)).toBeUndefined();
  });

  it('opens comparison only for compare=1 and falls back on invalid parameters', () => {
    const defaults = { page: 'compare', lang: 'ru', cp: 'combat', mode: 'spotlight' };
    expect(parseRoute('?compare=1')).toStrictEqual(defaults);
    expect(parseRoute('?compare=1&cp=other&mode=grid&lang=de&a=s1&b=unknown')).toStrictEqual(defaults);
    expect(parseRoute('?compare=0&cp=roll')).toMatchObject({ page: 'game', cp: 'roll' });
    expect(parseRoute('?compare=1&mode=matrix&cp=roll')).toEqual({ ...defaults, mode: 'matrix', cp: 'roll' });
  });

  it('normalizes both comparison slots before serializing them', () => {
    const route = parseRoute('?compare=1&lang=en&mode=ab&cp=aoe&a=S4&b=3');
    expect(route).toStrictEqual({
      page: 'compare',
      lang: 'en',
      mode: 'ab',
      cp: 'aoe',
      a: 's4-pixel-3d',
      b: 's3-manhwa',
    });
    expect(parseRoute(routeSearch(route))).toStrictEqual(route);
  });

  it('round-trips routes', () => {
    for (const s of [
      '?compare=1',
      '?compare=1&mode=matrix&lang=en&b=s4',
      '?compare=1&mode=ab&a=s3-manhwa&cp=end',
      '?skin=s3-manhwa&cp=dialogue&seed=7&lang=en&ui=0&dev=1',
      '?lang=ru&credits=1',
      '?gallery=1',
    ]) {
      const r = parseRoute(s);
      expect(parseRoute(routeSearch(r))).toEqual(r);
    }
    expect(routeSearch({ page: 'game', skin: 's3-manhwa', cp: 'start', lang: 'ru', ui: true, dev: false })).toBe(
      '?skin=s3-manhwa&cp=start&lang=ru',
    );
  });
});
