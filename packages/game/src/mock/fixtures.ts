/**
 * Записанные контрольные точки (`src/mock/recorded/*.json` — в `src`, чтобы сборка приложения не тянула
 * каталог тестов; генератор — `test/fixtures/build.ts`, перезапись — `test/fixtures/generate.test.ts`).
 * Файл `exploration.json` — точка `start` (контракты §10).
 */
import { isGameState } from '@luprodo/rules';
import type { CheckpointId, RecordedFixture } from '../types';
import aoe from './recorded/aoe.json';
import combat from './recorded/combat.json';
import dialogue from './recorded/dialogue.json';
import end from './recorded/end.json';
import exploration from './recorded/exploration.json';
import inventory from './recorded/inventory.json';
import roll from './recorded/roll.json';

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
