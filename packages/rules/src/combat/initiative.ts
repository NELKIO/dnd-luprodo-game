import { type AiReactionDecider, reject } from '../context';
import { emit } from '../events/emit';
import { newTurnState, resetUsage } from '../pipeline/economy';
import { makeSession } from '../pipeline/resolve';
import { checkRolled } from '../pipeline/saves';
import { abilityScore } from '../queries/abilities';
import { nextU32 } from '../rng/sfc32';
import { d20Test } from '../rolls/d20';
import { applyStatus } from '../statuses/apply';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { GameState } from '../types/state';
import { insertSummon } from './summons';
import { beginTurn } from './turns';

export function startCombat(
  s: GameState,
  opts: { participants: EntityId[]; surprised?: EntityId[] },
  content: ContentBundle,
  out: GameEvent[],
  map?: CompiledMap,
  decideAiReaction?: AiReactionDecider,
): void {
  if (s.combat || s.pendingReaction) reject('busy');
  const ids = [...new Set(opts.participants)].filter((id) => {
    const c = s.entities[id];
    return c && !c.summon && c.life.state !== 'dead' && !c.fled;
  });
  const surprise = ids.filter((id) => opts.surprised?.includes(id));
  if (!ids.length) reject('noCombatants');
  delete s.dialogue;
  delete s.paths;
  s.mode = 'combat';
  resetUsage(s, ['combat', 'round', 'turn']);
  const session = makeSession(content, map, [], decideAiReaction);
  const scores = ids.map((who) => {
    const dex = abilityScore(s, who, content, 'dex');
    const roll = d20Test(s, { kind: 'initiative', who, disadvantage: surprise.includes(who) }, content);
    emit(s, out, { t: 'roll', roll });
    checkRolled(s, session, who, undefined, out);
    return { entityId: who, initiative: roll.total, dex, tiebreak: 0 };
  });
  // Ничьи разыгрываем после всех бросков, а не внутри компаратора сортировки.
  for (const a of scores)
    if (scores.some((b) => a !== b && a.initiative === b.initiative && a.dex === b.dex)) a.tiebreak = nextU32(s.rng);
  scores.sort((a, b) => b.initiative - a.initiative || b.dex - a.dex || b.tiebreak - a.tiebreak);
  const order = scores.map(({ entityId, initiative, tiebreak }) => ({ entityId, initiative, tiebreak }));
  const first = order[0];
  if (!first) reject('noCombatants');
  s.combat = { round: 1, index: 0, order, turn: newTurnState(s, first.entityId, content) };
  for (const c of Object.values(s.entities))
    if (c.summon && c.life.state !== 'dead' && !c.fled) insertSummon(s.combat, c);
  emit(s, out, { t: 'combatStarted', order: [...order], ...(surprise.length ? { surprise } : {}) });
  if (content.statuses.notYetActed)
    for (const id of ids)
      applyStatus(
        s,
        id,
        'notYetActed',
        { duration: { until: 'startOfTurn', whose: 'self', which: 'current' } },
        content,
        out,
      );
  beginTurn(s, content, out, map, true, 0, decideAiReaction);
}
