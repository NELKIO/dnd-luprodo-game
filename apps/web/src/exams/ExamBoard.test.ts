import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { GameAudio } from '../audio';
import { examsLoc } from '../i18n/examsLoc';
import { createMemoryStorage } from '../saves';
import { ExamBoard } from './ExamBoard';
import { extractionCirclePoints } from './ExamPlayView';
import { lessons } from './examCatalog';
import { recordPass } from './progress';

afterEach(() => vi.unstubAllGlobals());

it('clears the extraction circle behind the camera but retains vertices clipped by the screen edge', () => {
  const visible = { x: 10, y: 20, visible: true };
  const edge = { x: -1, y: 30, visible: false };
  expect(extractionCirclePoints([visible, { ...edge, z: 1 }])).toBe('10,20 -1,30');
  expect(extractionCirclePoints([edge])).toBe('');
  expect(extractionCirclePoints([visible, { ...edge, z: 1.01 }])).toBe('');
  expect(extractionCirclePoints([visible, { ...edge, x: Number.NaN, y: Number.NaN }])).toBe('');
});

it.each(['ru', 'en'] as const)('renders the three playable dossiers and earned seals in %s', (lang) => {
  const [first, second] = lessons;
  if (!first || !second) throw Error('Missing Academy tickets');
  const localStorage = createMemoryStorage();
  recordPass(first, false, localStorage);
  recordPass(second, true, localStorage);
  vi.stubGlobal('window', { localStorage });
  const t = examsLoc(lang);
  const html = renderToStaticMarkup(
    createElement(ExamBoard, { lang, audio: new GameAudio(), onLang: vi.fn(), onBack: vi.fn() }),
  );
  expect(html).toContain(t.title);
  expect(html).toContain('2 / 3');
  expect(html).toContain('data-best="gold"');
  expect(html).toContain('data-best="pass"');
  expect(html).toContain(t.enter);
  expect(html).toContain(t.retry);
  expect(html).not.toContain(t.stale);
  expect(html).not.toMatch(/undefined|content\.[\w-]+\.creature/);
  for (const { id } of lessons) {
    expect(html).toContain(`data-ticket="${id}"`);
    expect(html).toContain(t.tickets[id].title);
    expect(html).toContain(t.tickets[id].objective);
  }
  expect(html.match(/<img [^>]*portraits\/manhwa\//g)).toHaveLength(3);
});
