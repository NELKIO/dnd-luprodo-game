import { createMockSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitScale, GameUI } from '../src/App';
import { LAYOUTS } from '../src/layout/layouts';
import { readUiSettings, saveUiSettings } from '../src/preferences';
import { DEFAULT_SETTINGS } from '../src/types';
import { readVisualStyle, selectVisualStyle } from '../src/visualStyle';

const storage = () => {
  const data = new Map<string, string>();
  vi.stubGlobal('window', {
    innerWidth: 2560,
    innerHeight: 1440,
    location: new URL('https://example.org/?cp=combat&style=ink'),
    history: { state: { luprodoIndex: 2 }, replaceState: vi.fn() },
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  });
  return data;
};

afterEach(() => vi.unstubAllGlobals());

describe('HUD viewport fit', () => {
  it.each([
    [1920, 1080, 1],
    [2560, 1440, 1],
    [3440, 1440, 1],
    [3840, 2160, 1],
    [1280, 800, 0.8],
  ])('%i × %i → %f', (w, h, expected) => {
    expect(fitScale({ w, h }, LAYOUTS.bg3, 1)).toBe(expected);
    expect(fitScale({ w, h }, LAYOUTS.bg3, 1.3)).toBeCloseTo(expected * 1.3);
  });
});

describe('UI preferences', () => {
  it('hydrates fresh games, retains independent host speed, and leaves language to the route', () => {
    const data = storage();
    const mount = () =>
      renderToString(
        createElement(GameUI, {
          session: createMockSession('combat'),
          layout: 'bg3',
          settings: { lang: 'en' },
          initialWindows: { pause: true, settings: true },
        }),
      );
    expect(mount()).toContain('--ui-scale:1');
    saveUiSettings({ speed: 1.5 });
    saveUiSettings({ lang: 'ru', uiScale: 0.85, reducedMotion: true, confirmRisk: false, confirmEndTurn: false });
    expect(data.get('luprodo.uiSettings.v1')).not.toContain('lang');
    expect(readUiSettings()).toMatchObject({ uiScale: 0.85, speed: 1.5, confirmRisk: false, confirmEndTurn: false });
    for (const html of [mount(), mount()]) {
      expect(html).toContain('--ui-scale:0.85');
      expect(html).toContain('is-reduced-motion');
      expect(html).toContain('3D Render Style');
      expect(html.match(/data-style-choice=/g)).toHaveLength(3);
      for (const label of ['Living 3D', 'Diorama', 'Pixel 3D']) expect(html).toContain(label);
      for (const pct of [75, 85, 100, 115, 130]) expect(html).toContain(`${pct}%`);
    }
  });

  it('rejects invalid fields without discarding valid settings', () => {
    const data = storage();
    for (const uiScale of [0.69, 1.41, '0.85', null]) {
      data.set(
        'luprodo.uiSettings.v1',
        JSON.stringify({
          uiScale,
          speed: 3,
          confirmEndTurn: 'no',
          reducedMotion: true,
          volume: { music: 0, master: 2 },
        }),
      );
      expect(readUiSettings()).toEqual({
        ...DEFAULT_SETTINGS,
        reducedMotion: true,
        volume: { ...DEFAULT_SETTINGS.volume, music: 0 },
      });
    }
    data.set('luprodo.uiSettings.v1', '{');
    expect(readUiSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('previews valid URL styles without overwriting the saved choice', () => {
    const data = storage();
    vi.stubGlobal('document', { documentElement: { dataset: {} } });
    for (const old of ['classic', 'hd2d', 'diorama']) {
      data.set('luprodo.visualStyle.v1', old);
      expect(readVisualStyle('')).toBe('realism');
    }
    selectVisualStyle('diorama');
    expect(document.documentElement.dataset.visualStyle).toBe('diorama');
    expect(window.history.replaceState).toHaveBeenCalledWith(
      { luprodoIndex: 2 },
      '',
      new URL('https://example.org/?cp=combat&style=diorama'),
    );
    for (const id of ['classic', 'realism', 'diorama']) expect(readVisualStyle(`?lang=en&style=${id}`)).toBe(id);
    expect(readVisualStyle('?style=invalid')).toBe('diorama');
    expect(readVisualStyle('')).toBe('diorama');
    expect(data.get('luprodo.renderStyle.v2')).toBe('diorama');
    for (const [legacy, id] of Object.entries({
      astral: 'realism',
      ink: 'realism',
      painterly: 'realism',
      grimdark: 'realism',
      hd2d: 'diorama',
      monolith: 'realism',
      classic: 'classic',
    })) {
      expect(readVisualStyle(`?style=${legacy}`)).toBe(id);
      expect(readVisualStyle('')).toBe('diorama');
      expect(data.get('luprodo.renderStyle.v2')).toBe('diorama');
    }
    data.set('luprodo.renderStyle.v2', 'invalid');
    expect(readVisualStyle('')).toBe('realism');
  });
});
