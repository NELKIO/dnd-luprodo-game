/**
 * Строки движка правил: каждый код отказа (`rules.reason.<code>`) и подпись слагаемого броска (`rules.roll.*`),
 * которые выдаёт `packages/rules/src`, есть в обоих словарях собранного бандла (ru и en).
 *
 * Источники в коде правил: литералы `code: '…'` (причины `CondResult`), литералы `'rules.reason.…'` и
 * `'rules.roll.…'` (подписи `RollMod.label`), таблицы кодов предикатов `['positive', 'negative']`
 * (`conditions/predicates.ts`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBundle, STAGE0_PACKS } from '../src';

const RULES_SRC = join(import.meta.dirname, '../../rules/src');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return name.endsWith('.ts') ? [p] : [];
  });
}

function engineKeys(): Map<string, string> {
  const keys = new Map<string, string>();
  const add = (key: string, file: string) => {
    if (!keys.has(key)) keys.set(key, file.slice(RULES_SRC.length + 1));
  };
  for (const file of sources(RULES_SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:code: |reject\()'([A-Za-z0-9]+)'/g)) add(`rules.reason.${m[1]}`, file);
    for (const m of text.matchAll(/'(rules\.(?:reason|roll)\.[A-Za-z0-9]+)'/g)) add(m[1] as string, file);
    if (file.endsWith('predicates.ts')) {
      for (const m of text.matchAll(/\['([A-Za-z]+)', '([A-Za-z]+)'\]/g)) {
        add(`rules.reason.${m[1]}`, file);
        add(`rules.reason.${m[2]}`, file);
      }
    }
  }
  return keys;
}

describe('строки движка правил в словарях', () => {
  const { loc } = loadBundle(STAGE0_PACKS);
  const keys = engineKeys();

  it('сканер находит коды конвейера и подписи бросков', () => {
    for (const k of [
      'rules.reason.noActionLeft',
      'rules.reason.noLightAttack',
      'rules.reason.missingStatus',
      'rules.roll.highGround',
      'rules.roll.reaction',
    ]) {
      expect(keys.has(k), k).toBe(true);
    }
  });

  it('каждый ключ есть в ru и en', () => {
    const missing = [...keys]
      .filter(([k]) => !(k in loc.ru) || !(k in loc.en))
      .map(([k, file]) => `${k} (${file})`)
      .sort();
    expect(missing).toEqual([]);
  });
});
