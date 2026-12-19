/**
 * Локальный транспорт этапа 0: применяет команды напрямую к детерминированному ядру `@luprodo/rules`.
 */
import type { Command, CommandResult, CompiledMap, ContentBundle, GameState } from '@luprodo/rules';
import { applyCommand } from '@luprodo/rules';

export interface Transport {
  apply(state: GameState, cmd: Command): CommandResult;
}

export function createLocalTransport(content: ContentBundle, map: CompiledMap): Transport {
  return {
    apply(state, cmd) {
      return applyCommand(state, cmd, content, map);
    },
  };
}
