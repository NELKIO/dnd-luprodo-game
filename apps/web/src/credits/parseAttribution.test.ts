import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAttribution } from './parseAttribution';

const REAL = readFileSync(join(import.meta.dirname, '../../../../assets/ATTRIBUTION.md'), 'utf8');

describe('parseAttribution', () => {
  it('reads the real ATTRIBUTION.md: CC-BY wolf, AI art, fonts, packs', () => {
    const c = parseAttribution(REAL);
    expect(c.ccBy).toContainEqual({
      title: '[Animated] Wolf',
      author: 'CoinCoin',
      license: 'CC-BY-4.0',
      url: 'https://opengameart.org/content/animated-wolf',
    });
    expect(c.ai.some((l) => l.includes('CC0 1.0'))).toBe(true);
    expect(c.ai.join(' ')).not.toContain('`');
    expect(c.fonts.length).toBeGreaterThanOrEqual(10);
    expect(c.fonts).toContainEqual(
      expect.objectContaining({ title: 'Pixelify Sans', author: 'Stefie Justprince', license: 'OFL-1.1' }),
    );
    expect(c.fontsNote).toMatch(/Open Font License/);
    const wolf = c.packs.find((p) => p.author === 'CoinCoin');
    expect(wolf?.license).toMatch(/CC-BY-4.0/);
    expect(c.packs.find((p) => p.title.startsWith('KayKit Dungeon'))?.url).toBe(
      'https://kaylousberg.itch.io/kaykit-dungeon-remastered',
    );
  });

  it('parses credit lines without URL and extra sections', () => {
    const md = [
      '# T',
      '',
      '## Обязательные кредиты (CC-BY)',
      '- Song — Someone — CC-BY-3.0',
      '- Model — A — B — CC-BY-4.0 — https://x.test/a',
      '- just a note',
    ].join('\n');
    const c = parseAttribution(md);
    expect(c.ccBy).toEqual([
      { title: 'Song', author: 'Someone', license: 'CC-BY-3.0' },
      { title: 'Model', author: 'A — B', license: 'CC-BY-4.0', url: 'https://x.test/a' },
      { title: 'just a note', author: '', license: '' },
    ]);
    expect(c.fonts).toEqual([]);
    expect(c.packs).toEqual([]);
  });

  it('fails loudly without the CC-BY section', () => {
    expect(() => parseAttribution('# T\n\n## Other\n- x')).toThrow(/CC-BY/);
  });
});
