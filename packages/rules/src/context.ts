import type { ContentBundle, Reason, ScenarioDef } from './types/content';
import type { GameEvent } from './types/events';
import type { CompiledMap } from './types/map';
import type { GameState } from './types/state';

export interface Draft {
  s: GameState;
  content: ContentBundle;
  map: CompiledMap;
  out: GameEvent[];
}
export function scenarioOf({ s, content }: Draft): ScenarioDef | undefined {
  return s.scenarioId
    ? content.scenarios[s.scenarioId]
    : Object.values(content.scenarios).find((sc) => sc.mapId === s.mapId);
}
/** Только ожидаемые отказы команд. Ошибки контента и ядра не маскируются. */
export class Rejected extends Error {
  constructor(readonly reasons: Reason[]) {
    super(reasons[0]?.code);
  }
}
export function reject(code: string): never {
  throw new Rejected([{ code }]);
}
