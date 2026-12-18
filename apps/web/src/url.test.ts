import { describe, expect, it } from 'vitest';
import { normalizeSkinId, parseRoute, routeSearch } from './url';

describe('url', () => {
  it('routes gallery, hub and game', () => {
    expect(parseRoute('?gallery=1&layout=pixel')).toEqual({ page: 'gallery' });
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

  it('fills defaults and rejects unknown values', () => {
    expect(parseRoute('?cp=aoe')).toMatchObject({ page: 'game', skin: 's2-stylized-3d', cp: 'aoe', ui: true });
    expect(parseRoute('?skin=s9&cp=nowhere&lang=de&ui=0&dev=1')).toMatchObject({
      skin: 's2-stylized-3d',
      cp: 'start',
      lang: 'ru',
      ui: false,
      dev: true,
    });
  });

  it('accepts short skin ids', () => {
    expect(normalizeSkinId('s1')).toBe('s1-painted-iso');
    expect(normalizeSkinId('5')).toBe('s5-tabletop');
    expect(normalizeSkinId('S4-PIXEL-3D')).toBe('s4-pixel-3d');
    expect(normalizeSkinId('s6')).toBeUndefined();
    expect(normalizeSkinId(null)).toBeUndefined();
  });

  it('round-trips routes', () => {
    for (const s of ['?skin=s3-manhwa&cp=dialogue&seed=7&lang=en&ui=0&dev=1', '?lang=ru&credits=1', '?gallery=1']) {
      const r = parseRoute(s);
      expect(parseRoute(routeSearch(r))).toEqual(r);
    }
    expect(routeSearch({ page: 'game', skin: 's1-painted-iso', cp: 'start', lang: 'ru', ui: true, dev: false })).toBe(
      '?skin=s1-painted-iso&cp=start&lang=ru',
    );
  });
});
