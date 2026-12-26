/**
 * Локальный транспорт этапа 0: применяет команды напрямую к детерминированному ядру `@luprodo/rules`.
 */
import type { Command, CommandResult, CompiledMap, ContentBundle, GameState } from '@luprodo/rules';
import { applyCommand, emit } from '@luprodo/rules';
import { evaluateAiReaction } from '../ai/brain';

/** Unlike the campaign, a match ends when either side cannot continue (including stable, downed PCs). */
export function applySessionCommand(
  state: GameState,
  cmd: Command,
  content: ContentBundle,
  map: CompiledMap,
): CommandResult {
  const result = applyCommand(state, cmd, content, map, {
    decideAiReaction: (st, pr) => evaluateAiReaction(st, pr, content, map),
  });
  if (!result.ok || !state.scenarioId?.startsWith('battle-sim:')) return result;
  const next = result.state;
  const hasAlive = (originalFaction: 'party' | 'hostile') =>
    Object.values(next.entities).some((c) => {
      const original = c.statuses.find((s) => typeof s.params?.origFaction === 'string')?.params?.origFaction;
      return (original ?? c.faction) === originalFaction && !c.fled && !c.summon && c.life.state === 'alive';
    });
  if (next.combat && !next.pendingReaction && (!hasAlive('hostile') || !hasAlive('party'))) {
    delete next.combat;
    emit(next, result.events, { t: 'combatEnded', result: hasAlive('party') ? 'victory' : 'defeat' });
  }
  const end = result.events.find((e) => e.t === 'combatEnded');
  if (end) {
    if (end.result === 'victory' && !hasAlive('party')) end.result = 'defeat';
    next.mode = 'ended';
    // Rules events use Alpha's perspective; keep the shared match outcome independent of the viewer.
    const betaWon =
      end.result === 'defeat' &&
      Object.values(next.entities).some((c) => {
        const original = c.statuses.find((s) => typeof s.params?.origFaction === 'string')?.params;
        return (
          !c.summon &&
          (original?.origFaction ?? c.faction) === 'hostile' &&
          (original?.origController ?? c.controller) !== 'ai'
        );
      });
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
