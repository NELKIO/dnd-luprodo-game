/**
 * Перезапись `src/mock/recorded/*.json` из генератора: `UPDATE_FIXTURES=1 pnpm --filter @luprodo/game exec vitest run
 * test/fixtures/generate.test.ts`, затем `pnpm exec biome format --write packages/game/src/mock/recorded`.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHECKPOINT_IDS, type CheckpointId } from '../../src/types';
import { buildFixture } from './build';

const RECORDED_DIR = join(import.meta.dirname, '../../src/mock/recorded');
/** Как `FIXTURE_FILES` в `src/mock/fixtures.ts`; свой список — чтобы генератор не импортировал перезаписываемые JSON. */
const FILES: Record<CheckpointId, string> = {
  start: 'exploration',
  dialogue: 'dialogue',
  roll: 'roll',
  combat: 'combat',
  aoe: 'aoe',
  inventory: 'inventory',
  end: 'end',
};

describe('генератор фикстур', () => {
  it('строит все точки', () => {
    for (const cp of CHECKPOINT_IDS) expect(buildFixture(cp).cp).toBe(cp);
  });

  it.runIf(process.env.UPDATE_FIXTURES === '1')('записывает recorded/*.json', () => {
    for (const cp of CHECKPOINT_IDS) {
      writeFileSync(join(RECORDED_DIR, `${FILES[cp]}.json`), `${JSON.stringify(buildFixture(cp), null, 2)}\n`);
    }
  });
});
