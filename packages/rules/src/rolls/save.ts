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
  const pool = draft.entities[who]?.resources;
  if (params.kind === 'deathSave' || !pool || (roll.outcome !== 'failure' && roll.outcome !== 'critFailure'))
    return roll;
  // Ordinary after-roll reactions get the first chance to rescue a failed save.
  const res = pool.legendaryResistance?.current ? 'legendaryResistance' : 'indomitable';
  const charges = pool[res];
  if (!charges || charges.current <= 0 || (res === 'indomitable' && roll.auto)) return roll;
  charges.current--;
  emit(draft, out, { t: 'resource', who, res, delta: -1 });
  if (res === 'legendaryResistance') {
    roll.auto = 'success';
    roll.outcome = 'success';
    emit(draft, out, { t: 'roll', roll: cloneState(roll) });
    return roll;
  }
  const level = draft.entities[who]?.classes.find((c) => c.classId === 'fighter')?.level ?? 0;
  const retry = d20Test(
    draft,
    { ...params, mods: [...(params.mods ?? []), { label: content.features.indomitable?.name ?? res, value: level }] },
    content,
  );
  emit(draft, out, { t: 'roll', roll: cloneState(retry) });
  return retry;
}
