import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(import.meta.dirname, '..', '..', 'src', 'spatial');

describe('spatial: одинаковый результат на разных JS-движках (реплеи, lockstep)', () => {
  it('нет Math.hypot и трансцендентных функций, кроме sin/cos в повороте пропа на произвольный угол', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    const uses = files.flatMap((f) =>
      [
        ...readFileSync(join(dir, f), 'utf8').matchAll(
          /Math\.(hypot|sin|cos|tan|atan2?|asin|acos|exp|log|pow|cbrt)\b/g,
        ),
      ].map((m) => `${f}:${m[1]}`),
    );
    expect(uses.sort()).toEqual(['compileMap.ts:cos', 'compileMap.ts:sin']);
  });
});
