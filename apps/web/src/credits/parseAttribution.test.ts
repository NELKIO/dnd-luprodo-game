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

  it('parses the real CC-BY section: exactly SRD and wolf, all with URL and CC-BY licence', () => {
    const c = parseAttribution(REAL);
    expect(c.ccBy.map((l) => l.title)).toEqual(['[Animated] Wolf', 'System Reference Document 5.2.1 (SRD 5.2.1)']);
    for (const l of c.ccBy) {
      expect(l.author).not.toBe('');
      expect(l.license).toMatch(/^CC-BY-/);
      expect(l.url).toMatch(/^https:\/\//);
    }
    expect(c.ai.length).toBeGreaterThan(0);
  });

  const cc = (...lines: string[]) => ['# T', '', '## Обязательные кредиты (CC-BY)', '', ...lines].join('\n');

  it('accepts en dash and spaced hyphen separators, multi-part authors', () => {
    const c = parseAttribution(
      cc(
        '- Song – Someone – CC-BY-3.0 – https://x.test/s',
        '- Pic - Other - CC-BY-4.0 - https://x.test/p',
        '- Model — A — B — CC-BY-4.0 — https://x.test/a',
      ),
    );
    expect(c.ccBy).toEqual([
      { title: 'Song', author: 'Someone', license: 'CC-BY-3.0', url: 'https://x.test/s' },
      { title: 'Pic', author: 'Other', license: 'CC-BY-4.0', url: 'https://x.test/p' },
      { title: 'Model', author: 'A — B', license: 'CC-BY-4.0', url: 'https://x.test/a' },
    ]);
  });

  it('keeps markdown link URLs, backticks and trailing punctuation handled', () => {
    const c = parseAttribution(
      cc(
        '- [Wolf](https://x.test/wolf) — `Coin` — CC-BY-4.0',
        '- Tree — Bob — CC-BY-4.0 — [page](https://x.test/tree).',
        '- Rock — Eve — CC-BY-4.0 — <https://x.test/rock>',
      ),
    );
    expect(c.ccBy).toEqual([
      { title: 'Wolf', author: 'Coin', license: 'CC-BY-4.0', url: 'https://x.test/wolf' },
      { title: 'Tree', author: 'Bob', license: 'CC-BY-4.0', url: 'https://x.test/tree' },
      { title: 'Rock', author: 'Eve', license: 'CC-BY-4.0', url: 'https://x.test/rock' },
    ]);
  });

  it.each([
    ['no URL', '- Song — Someone — CC-BY-3.0'],
    ['non-http URL', '- Song — Someone — CC-BY-3.0 — ftp://x.test/a'],
    ['no author', '- Song — CC-BY-3.0 — https://x.test/a'],
    ['free text', '- just a note'],
    ['non CC-BY licence', '- Song — Someone — CC0-1.0 — https://x.test/a'],
    ['empty part', '- Song —  — CC-BY-4.0 — https://x.test/a'],
  ])('throws on a malformed CC-BY line: %s', (_n, line) => {
    expect(() => parseAttribution(cc(line))).toThrow(/CC-BY/);
  });

  it('throws on an empty CC-BY section', () => {
    expect(() => parseAttribution(cc('', 'Формат строки: текст'))).toThrow(/CC-BY/);
  });

  it('matches headings exactly, not any heading mentioning the words', () => {
    const md = [
      '## Про CC-BY вообще',
      '- not a credit',
      '## Обязательные кредиты (CC-BY)',
      '- Song — Someone — CC-BY-3.0 — https://x.test/s',
      '## Шрифты и font notes',
      '| Шрифт | Автор | URL | Лицензия |',
      '|---|---|---|---|',
      '| Bad | X | https://x.test | OFL-1.1 |',
    ].join('\n');
    const c = parseAttribution(md);
    expect(c.ccBy).toHaveLength(1);
    expect(c.fonts).toEqual([]);
  });

  it('fails loudly without the CC-BY section', () => {
    expect(() => parseAttribution('# T\n\n## Other\n- x')).toThrow(/CC-BY/);
  });
});
