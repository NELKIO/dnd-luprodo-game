/**
 * Локальный транспорт этапа 0: применяет команды напрямую к детерминированному ядру `@luprodo/rules`.
 */
import type { Command, CommandResult, CompiledMap, ContentBundle, GameState } from '@luprodo/rules';
import { emit } from '@luprodo/rules';
import { applyWithAiReactions } from '../ai/brain';
import { bellController } from '../battle/bellObjective';
import { applyBellCommand } from '../battle/bellTurns';
import { matchSide } from '../control';

/** Unlike the campaign, a match ends when either side cannot continue (including stable, downed PCs). */
export function applySessionCommand(
  state: GameState,
  cmd: Command,
  content: ContentBundle,
  map: CompiledMap,
): CommandResult {
  const bell = state.scenarioId === 'battle-sim:astralBridge' && state.flags['bell.active'] === true;
  const result = bell ? applyBellCommand(state, cmd, content, map) : applyWithAiReactions(state, cmd, content, map);
  if (!result.ok || !state.scenarioId?.startsWith('battle-sim:')) return result;
  const next = result.state;
  const hasAlive = (originalFaction: 'party' | 'hostile') =>
    Object.values(next.entities).some((c) => {
      return matchSide(c).faction === originalFaction && !c.fled && !c.summon && c.life.state === 'alive';
    });
  if (next.combat && !next.pendingReaction && (!hasAlive('hostile') || !hasAlive('party'))) {
    if (next.combat.field) next.combat.field.warnings = [];
    delete next.combat;
    emit(next, result.events, { t: 'combatEnded', result: hasAlive('party') ? 'victory' : 'defeat' });
  }
  if (bell && next.combat) next.flags['bell.controller'] = bellController(next, content);
  const end = result.events.find((e) => e.t === 'combatEnded');
  if (end) {
    if (end.result === 'victory' && !hasAlive('party')) end.result = 'defeat';
    next.mode = 'ended';
    // Rules events use Alpha's perspective; keep the shared match outcome independent of the viewer.
    const betaWon =
      end.result === 'defeat' &&
      Object.values(next.entities).some((c) => {
        const side = matchSide(c);
        return !c.summon && side.faction === 'hostile' && side.controller !== 'ai';
      });
    next.flags['scene.outcome'] =
      betaWon || (bell && next.flags['scene.outcome'] === 'betaVictory') ? 'betaVictory' : end.result;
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
