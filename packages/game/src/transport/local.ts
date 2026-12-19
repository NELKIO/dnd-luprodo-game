/**
 * Локальный транспорт этапа 0: применяет команды напрямую к детерминированному ядру `@luprodo/rules`.
 */
import type { Command, CommandResult, CompiledMap, ContentBundle, GameState } from '@luprodo/rules';
import { applyCommand, emit } from '@luprodo/rules';

/** Unlike the campaign, a match ends when either side cannot continue (including stable, downed PCs). */
export function applySessionCommand(
  state: GameState,
  cmd: Command,
  content: ContentBundle,
  map: CompiledMap,
): CommandResult {
  const result = applyCommand(state, cmd, content, map);
  if (!result.ok || !state.scenarioId?.startsWith('battle-sim:')) return result;
  const next = result.state;
  if (
    next.combat &&
    !next.pendingReaction &&
    !Object.values(next.entities).some((c) => c.faction === 'hostile' && !c.fled && c.life.state === 'alive')
  ) {
    delete next.combat;
    emit(next, result.events, { t: 'combatEnded', result: 'victory' });
  }
  const end = result.events.find((e) => e.t === 'combatEnded');
  if (end) {
    next.mode = 'ended';
    // Rules events use Alpha's perspective; keep the shared match outcome independent of the viewer.
    const betaWon =
      end.result === 'defeat' &&
      Object.values(next.entities).some((c) => c.faction === 'hostile' && c.controller !== 'ai');
    next.flags['scene.outcome'] = betaWon ? 'betaVictory' : end.result;
  }
  return result;
}

export interface LocalTransport {
  apply(state: GameState, cmd: Command): CommandResult;
}

export function createLocalTransport(content: ContentBundle, map: CompiledMap): LocalTransport {
  return {
    apply(state, cmd) {
      return applySessionCommand(state, cmd, content, map);
    },
  };
}
