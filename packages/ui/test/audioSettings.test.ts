import { createMockSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';

function settings(style: string, muted: boolean) {
  vi.stubGlobal('location', new URL(`https://example.org/?style=${style}`));
  return renderToString(
    createElement(GameUI, {
      session: createMockSession('combat'),
      layout: 'bg3',
      settings: { lang: 'en', muted, volume: { master: 0.8, music: 0.42, sfx: 0.65 } },
      initialWindows: { pause: true, settings: true },
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('in-game settings', () => {
  it.each([true, false])('reflects host mute (%s), percent readouts and a single effects preview', (muted) => {
    const html = settings('realism', muted);
    expect(html).toContain(`role="switch" aria-checked="${muted}" aria-label="Mute"`);
    expect(html.match(/data-sfx-preview=/g)).toHaveLength(1);
    for (const value of [80, 42, 65]) expect(html).toContain(`>${value}%</output>`);
  });

  it.each(['classic', 'realism', 'diorama'])('shows Shift+V only for perspective styles (%s)', (style) => {
    const html = settings(style, false);
    expect(html.includes('<kbd>Shift+V</kbd>')).toBe(style !== 'classic');
    expect(html.includes('Free-fly')).toBe(style !== 'classic');
    expect(html).not.toContain('<kbd>V</kbd>');
    expect(html).toContain('<kbd>H</kbd>');
  });
});
