import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBundle, PACKS } from '../src';

// Check translated values, not keys (e.g. the equipment slot `feet`). This also catches
// spelled-out distances like “two feet” and compounds like “five-foot”.
const imperialDistance = /(?<!\p{L})(?:ft|feet|foot|фт|фут(?:ов|а|ах|ами|ы)?)(?!\p{L})/iu;

function allStrings(value: unknown, path = '$'): { path: string; value: string }[] {
  if (typeof value === 'string') return [{ path, value }];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => allStrings(child, `${path}.${key}`));
}

function json(path: string): unknown {
  return JSON.parse(readFileSync(resolve(import.meta.dirname, path), 'utf8')) as unknown;
}

describe('metric localisation guard', () => {
  it('catches compact, hyphenated, interpolated and spelled-out distances', () => {
    for (const text of ['5ft', 'five-foot', 'two feet', '{n} фт', 'один фут', 'два фута', '10 футов'])
      expect(text).toMatch(imperialDistance);
    for (const text of ['Footwear', 'swift', 'полметра']) expect(text).not.toMatch(imperialDistance);
  });
  it('ships the same keys in both languages for content, UI and hub', () => {
    const { loc } = loadBundle(Object.keys(PACKS));
    expect(Object.keys(loc.en).sort()).toEqual(Object.keys(loc.ru).sort());
    for (const file of ['../../ui/src/i18n/ui', '../../../apps/web/src/i18n/hub']) {
      const keys = (locale: string) =>
        allStrings(json(`${file}.${locale}.json`))
          .map(({ path }) => path)
          .sort();
      expect(keys('en'), file).toEqual(keys('ru'));
    }
  });

  it('compiled RU and EN content contains no imperial distance units', () => {
    for (const locale of ['ru', 'en'] as const) {
      const bundle = loadBundle(Object.keys(PACKS), { locale });
      const violations = allStrings(bundle.loc[locale]).filter(({ value }) => imperialDistance.test(value));
      expect(violations, `${locale} content has imperial distance units`).toEqual([]);
    }
  });

  it('Academy tools and creator labels use metric distances in both languages', () => {
    for (const file of ['i18n/towerLoc', 'i18n/dmLoc', 'i18n/examsLoc', 'i18n/mapEditorLoc', 'creator/creatorLabels']) {
      const source = readFileSync(resolve(import.meta.dirname, `../../../apps/web/src/${file}.ts`), 'utf8');
      expect(
        source.split('\n').filter((line) => imperialDistance.test(line)),
        file,
      ).toEqual([]);
    }
  });

  it('UI and hub localisation contains no imperial distance units', () => {
    for (const locale of ['ru', 'en'] as const) {
      const files = [`../../ui/src/i18n/ui.${locale}.json`, `../../../apps/web/src/i18n/hub.${locale}.json`];
      const violations = files.flatMap((file) =>
        allStrings(json(file))
          .filter(({ value }) => imperialDistance.test(value))
          .map((item) => ({ file, ...item })),
      );
      expect(violations, `${locale} UI/hub contains imperial distance units`).toEqual([]);
    }
  });
});
