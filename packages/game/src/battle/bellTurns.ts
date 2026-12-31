import {
  activeStatusIds,
  applyCommand,
  type Command,
  type CommandResult,
  type CompiledMap,
  type ContentBundle,
  type Draft,
  despawnSummon,
  emit,
  endStatusesOnEvent,
  type GameState,
  removeStatuses,
} from '@luprodo/rules';
import { evaluateAiReaction } from '../ai/brain';
import { trackWallProgress } from '../ai/walls';
import { evaluateBellAtRoundEnd } from './bellObjective';

// Score after the outgoing field tick and all reactions, before the next round's expiry.
function closeRound({ s, content, out }: Pick<Draft, 's' | 'content' | 'out'>) {
  s.flags = evaluateBellAtRoundEnd(s, content).flags;
  const outcome = s.flags['scene.outcome'];
  if (!outcome) return;
  // Same combat-end effects as elimination, without declaring anyone dead or awarding XP.
  for (const c of Object.values(s.entities)) {
    if (c.summon && c.summon.sourceAction !== 'fingerOfDeath') despawnSummon(s, c.id, content, out, { silent: true });
  }
  for (const { entityId, thiefReflexesSlot } of s.combat?.order ?? []) {
    if (thiefReflexesSlot) continue;
    const c = s.entities[entityId];
    if (!c) continue;
    removeStatuses(s, c.id, 'notYetActed', content, out);
    endStatusesOnEvent(s, c.id, 'combatEnd', {}, content, out);
    if (c.life.state === 'alive' && !activeStatusIds(c, content).has('unconscious'))
      removeStatuses(s, c.id, 'prone', content, out);
  }
  delete s.combat;
  delete s.paths;
  s.mode = 'ended';
  // PHB combatEnded has no draw. Don't manufacture a defeat or a retreat.
  if (outcome === 'draw') emit(s, out, { t: 'sceneEnded', outcome });
  else emit(s, out, { t: 'combatEnded', result: outcome === 'victory' ? 'victory' : 'defeat' });
}

export function applyBellCommand(
  state: GameState,
  cmd: Command,
  content: ContentBundle,
  map: CompiledMap,
): CommandResult {
  const result = applyCommand(state, cmd, content, map, {
    decideAiReaction: (st, pr) => evaluateAiReaction(st, pr, content, map),
    onRoundEnd: closeRound,
  });
  if (result.ok) trackWallProgress(result.state, result.events);
  return result;
}
