import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(import.meta.dirname, '..', '..', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('rules: одинаковый результат на разных JS-движках (реплеи, lockstep)', () => {
  it('во всём src нет Math.hypot и трансцендентных функций, кроме sin/cos в повороте пропа на произвольный угол', () => {
    const uses = walk(src).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/Math\.(hypot|sin|cos|tan|atan2?|asin|acos|exp|log|pow|cbrt)\b/g)].map(
        (m) => `${relative(src, file).split('\\').join('/')}:${m[1]}`,
      ),
    );
    expect(uses.sort()).toEqual(['spatial/compileMap.ts:cos', 'spatial/compileMap.ts:sin']);
  });
});
