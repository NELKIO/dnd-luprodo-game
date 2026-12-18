/**
 * Записанные контрольные точки (`test/fixtures/recorded/*.json`, генератор — `test/fixtures/build.ts`).
 * Файл `exploration.json` — точка `start` (контракты §10).
 */
import { isGameState } from '@luprodo/rules';
import aoe from '../../test/fixtures/recorded/aoe.json';
import combat from '../../test/fixtures/recorded/combat.json';
import dialogue from '../../test/fixtures/recorded/dialogue.json';
import end from '../../test/fixtures/recorded/end.json';
import exploration from '../../test/fixtures/recorded/exploration.json';
import inventory from '../../test/fixtures/recorded/inventory.json';
import roll from '../../test/fixtures/recorded/roll.json';
import type { CheckpointId, RecordedFixture } from '../types';

/** Имя файла фикстуры (без `.json`) для каждой точки. */
export const FIXTURE_FILES: Record<CheckpointId, string> = {
  start: 'exploration',
  dialogue: 'dialogue',
  roll: 'roll',
  combat: 'combat',
  aoe: 'aoe',
  inventory: 'inventory',
  end: 'end',
};

const RECORDED: Record<CheckpointId, unknown> = { start: exploration, dialogue, roll, combat, aoe, inventory, end };

/** Копия записанной точки; состояние проверено `isGameState`. */
export function loadFixture(cp: CheckpointId): RecordedFixture {
  const fx = structuredClone(RECORDED[cp]) as RecordedFixture;
  if (fx.cp !== cp || !isGameState(fx.state)) throw new Error(`game.badFixture: ${cp}`);
  return fx;
}
