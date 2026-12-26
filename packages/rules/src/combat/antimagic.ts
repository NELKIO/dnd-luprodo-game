import { toMeters } from '../math/abilities';
import { creatureDistance, distanceToPoint } from '../spatial/footprint';
import type { ContentBundle } from '../types/content';
import type { Size, Vec3 } from '../types/core';
import type { Creature, GameState, StatusInstance } from '../types/state';

// A field follows its bearer. Query geometry directly, never collect auras here:
// aura projection itself needs this predicate, including for hypothetical AI moves.
export function inNullField(state: GameState, pos: Vec3, size?: Size): boolean {
  for (const id in state.entities) {
    const src = state.entities[id];
    if (!src || src.fled || src.life.state !== 'alive' || !src.statuses.some((s) => s.statusId === 'antimagicField'))
      continue;
    if ((size ? creatureDistance(src, { pos, size }) : distanceToPoint(src, pos)) <= toMeters({ ft: 10 }) + 1e-6)
      return true;
  }
  return false;
}
// Footprint queries and 3D presentation have no content bundle. Keep them
// independent of collectModifiers (which also queries terrain and auras).
export function absentFromMap(state: GameState, c: Creature): boolean {
  if (c.summon && inNullField(state, c.pos, c.size)) return true;
  return (
    c.statuses.some((s) => s.statusId === 'banished' || s.statusId === 'maze') && !inNullField(state, c.pos, c.size)
  );
}

export function suppressed(state: GameState, c: Creature, s: StatusInstance, content: ContentBundle) {
  return (
    s.statusId !== 'antimagicField' &&
    (s.params?.spellLevel !== undefined || content.statuses[s.statusId]?.groups?.includes('magical') === true) &&
    inNullField(state, c.pos, c.size)
  );
}
// Domination stores its control transfer on the creature rather than a modifier.
// Keep the original faction on the instance through any number of field crossings.
export function syncControl(state: GameState) {
  for (const c of Object.values(state.entities)) {
    const s = c.statuses.findLast((x) => x.statusId === 'dominated');
    if (!s?.params || typeof s.params.origFaction !== 'string') continue;
    const source = state.entities[s.sourceId];
    if (!source) continue;
    const inside = inNullField(state, c.pos, c.size);
    c.faction = inside ? (s.params.origFaction as Creature['faction']) : source.faction;
    if (typeof s.params.origController === 'string')
      c.controller = inside ? s.params.origController : source.controller;
  }
}
