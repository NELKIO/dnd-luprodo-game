import type { ContentBundle, Reason, ScenarioDef } from './types/content';
import type { GameEvent } from './types/events';
import type { CompiledMap } from './types/map';
import type { GameState, ReactionPrompt } from './types/state';

/** Синхронный выбор реакции для ИИ (`controller === 'ai'`); `undefined` — принять по умолчанию. */
export type AiReactionDecider = (
  state: GameState,
  prompt: ReactionPrompt,
) => { accept: boolean; option?: string } | undefined;

export interface ApplyOptions {
  decideAiReaction?: AiReactionDecider;
  /** After the final initiative boundary, before any next-round expiry. May end combat. */
  onRoundEnd?: (draft: Pick<Draft, 's' | 'content' | 'out'>) => void;
}

export interface Draft extends ApplyOptions {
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
