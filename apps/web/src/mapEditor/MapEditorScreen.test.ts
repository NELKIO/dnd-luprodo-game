import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { editorText } from '../i18n/mapEditorLoc';
import { emptyMap, OBJECTS, SIDES, TERRAIN } from './editorModel';
import { MapEditorScreen } from './MapEditorScreen';
import { createTemplate } from './templates';

function screen(lang: 'ru' | 'en', initialMap = createTemplate('duel', 'Test')) {
  return renderToStaticMarkup(
    createElement(MapEditorScreen, { lang, initialMap, onBack: () => {}, onPlaytestMap: () => {} }),
  );
}

describe('arena builder controls', () => {
  it.each(['ru', 'en'] as const)('exposes every brush once and keeps the editor commands in %s', (lang) => {
    const html = screen(lang);
    const t = editorText(lang);
    const brushes = Array.from(html.matchAll(/data-brush="(\w+)"/g), (match) => match[1]);
    expect(brushes.sort()).toEqual([...TERRAIN, ...OBJECTS, ...SIDES, 'erase'].sort());
    expect(html).toContain('class="me-name"');
    for (const key of ['back', 'play', 'save', 'library', 'share', 'grid', 'cover', 'los', 'fit'] as const) {
      expect(html).toContain(t(key));
    }
    expect(html).toContain('data-state="ready"');
    expect(html).not.toMatch(/<button[^>]*class="me-primary"[^>]*disabled/);
  });

  it('keeps an unfinished draft saveable but disables 3D testing and explains what is missing', () => {
    const html = screen('ru', emptyMap('Test'));
    expect(html).toContain('data-state="invalid"');
    expect(html).toContain(editorText('ru')('needPlayer'));
    expect(html).toContain(editorText('ru')('needEnemy'));
    expect(html).toMatch(/<button[^>]*class="me-primary"[^>]*disabled/);
    expect(html).not.toMatch(/<button[^>]*class="me-save"[^>]*disabled/);
  });
});
