import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const srcDir = join(import.meta.dirname, '..', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('детерминизм rules', () => {
  it('в rules/src нет Math.random, Date.now и new Date', () => {
    const banned = /Math\s*\.\s*random|Date\s*\.\s*now|new\s+Date\b/;
    const offenders = walk(srcDir)
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => banned.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
