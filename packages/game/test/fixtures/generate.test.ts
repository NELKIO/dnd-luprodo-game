/**
 * Перезапись `recorded/*.json` из генератора: `UPDATE_FIXTURES=1 pnpm --filter @luprodo/game exec vitest run
 * test/fixtures/generate.test.ts`, затем `pnpm exec biome format --write packages/game/test/fixtures/recorded`.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHECKPOINT_IDS } from '../../src/types';
import { buildFixture } from './build';

const FILES = {
  start: 'exploration',
  dialogue: 'dialogue',
  roll: 'roll',
  combat: 'combat',
  aoe: 'aoe',
  inventory: 'inventory',
  end: 'end',
} as const;

describe('генератор фикстур', () => {
  it('строит все точки', () => {
    for (const cp of CHECKPOINT_IDS) expect(buildFixture(cp).cp).toBe(cp);
  });

  it.runIf(process.env.UPDATE_FIXTURES === '1')('записывает recorded/*.json', () => {
    for (const cp of CHECKPOINT_IDS) {
      writeFileSync(
        join(import.meta.dirname, 'recorded', `${FILES[cp]}.json`),
        `${JSON.stringify(buildFixture(cp), null, 2)}\n`,
      );
    }
  });
});
