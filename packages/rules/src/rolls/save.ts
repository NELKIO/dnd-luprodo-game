import type { EffectHooks } from '../effects/context';
import { emit } from '../events/emit';
import { cloneState } from '../pipeline/session';
import { endStatusesOnEvent } from '../statuses/tick';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameEvent, RollBreakdown } from '../types/events';
import type { GameState } from '../types/state';
import { type D20TestParams, d20Test } from './d20';

/** Snapshot the initial save before a reaction can mutate it. The caller branches on the final roll. */
export function rollSave(
  draft: GameState,
  params: D20TestParams & { kind: 'save' | 'concentration' | 'deathSave'; source?: EntityId },
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
): RollBreakdown {
  const { source, who, event } = params;
  const roll = d20Test(draft, params, content);
  emit(draft, out, { t: 'roll', roll: cloneState(roll) });
  endStatusesOnEvent(
    draft,
    who,
    'saveRolled',
    { as: 'actor', ...(source !== undefined ? { roles: { source } } : {}), ...(event ? { event } : {}) },
    content,
    out,
  );
  hooks?.afterRoll?.(
    draft,
    { actor: source, target: who, action: event?.action, slotLevel: event?.slotLevel, roll, event },
    out,
  );
  return roll;
}
