import { toMeters } from '../math/abilities';
import type { EntityId, Vec3 } from '../types/core';
import type { GameState } from '../types/state';

const MAX_DISTANCE = toMeters({ ft: 1000 });

export function checkTimeStopMove(state: GameState, actor: EntityId, path: readonly Vec3[]): void {
  const combat = state.combat;
  const extra = combat?.extraTurns;
  const origin = extra?.origin;
  if (!combat || !origin || actor !== extra?.actorId) return;
  if (path.some((p) => (p.x - origin.x) ** 2 + (p.y - origin.y) ** 2 + (p.z - origin.z) ** 2 > MAX_DISTANCE ** 2))
    delete combat.extraTurns;
}

/** End only the outstanding starts, never the active turn or its initiative position. */
export function interruptTimeStop(state: GameState, source: EntityId | undefined, target: EntityId): void {
  const combat = state.combat;
  if (combat?.extraTurns && combat.extraTurns.actorId === source && target !== source) delete combat.extraTurns;
}
