import { BUILD_HINT_CODES } from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import en from './hub.en.json';
import ru from './hub.ru.json';

function placeholders(str: string): string[] {
  return [...str.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1] ?? '').sort();
}

describe('hub i18n parity', () => {
  it('has identical key sets between RU and EN', () => {
    const ruKeys = Object.keys(ru).sort();
    const enKeys = Object.keys(en).sort();
    expect(ruKeys).toEqual(enKeys);
  });

  it('translates every evaluateDraftBuild hint in both languages', () => {
    for (const code of BUILD_HINT_CODES) {
      const key = `ui.build.${code}` as const;
      expect(ru[key]?.trim(), `missing RU ${key}`).toBeTruthy();
      expect(en[key]?.trim(), `missing EN ${key}`).toBeTruthy();
    }
  });

  it('has non-empty strings and matching interpolation placeholders', () => {
    const ruMap = ru as Record<string, string>;
    const enMap = en as Record<string, string>;
    for (const key of Object.keys(ruMap)) {
      expect(ruMap[key]?.trim(), `empty RU value for ${key}`).toBeTruthy();
      expect(enMap[key]?.trim(), `empty EN value for ${key}`).toBeTruthy();
      expect(placeholders(ruMap[key] ?? ''), `placeholder mismatch for ${key}`).toEqual(placeholders(enMap[key] ?? ''));
    }
  });
});
