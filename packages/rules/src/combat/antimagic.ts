import { toMeters } from '../math/abilities';
import { creatureDistance, distanceToPoint } from '../spatial/footprint';
import type { ActionDef, ContentBundle } from '../types/content';
import type { Size, Vec3 } from '../types/core';
import type { Creature, GameState, StatusInstance } from '../types/state';

// These actions continue a spell without casting it again or spending a slot.
const continuationLevels: Readonly<Record<string, number>> = {
  sunbeamRepeat: 6,
  eyebiteRepeat: 6,
  launchStar: 7,
  strikeMordenkainenSword: 7,
  callLightningBolt: 3,
  holyBurst: 5,
  telekineticPull: 5,
  moveWhirlwind: 7,
  moveCelestial: 7,
  feyGuardianStrike: 6,
  moveMoonbeam: 2,
  moveDawn: 5,
  moveConjureAnimals: 3,
  moveWaterySphere: 4,
  detonateFireball: 7,
};
export const spellCircle = (def: ActionDef) => def.spell?.level ?? continuationLevels[def.id];
export const magicalAction = (def: ActionDef) =>
  spellCircle(def) !== undefined ||
  def.tags.includes('spell') ||
  def.id.startsWith('eyeRay') ||
  ['epicTeleport', 'shadowDash', 'disruptLife', 'searingBurst', 'eclipseWave'].includes(def.id) ||
  (def.resolution.kind === 'attack' && ['meleeSpell', 'rangedSpell'].includes(def.resolution.attack));
const offPlane = (c: Creature) => c.statuses.some((s) => s.statusId === 'banished' || s.statusId === 'maze');
export const bearsField = (c: Creature) =>
  !c.fled && c.life.state === 'alive' && c.statuses.some((s) => s.statusId === 'antimagicField') && !offPlane(c);

export function fieldContains(src: Creature, pos: Vec3, size?: Size): boolean {
  return (size ? creatureDistance(src, { pos, size }) : distanceToPoint(src, pos)) <= toMeters({ ft: 10 }) + 1e-6;
}

// A field follows its bearer. Query geometry directly, never collect auras here:
// aura projection itself needs this predicate, including for hypothetical AI moves.
export function inNullField(state: Pick<GameState, 'entities'>, pos: Vec3, size?: Size): boolean {
  for (const id in state.entities) {
    const src = state.entities[id];
    if (src && bearsField(src) && fieldContains(src, pos, size)) return true;
  }
  return false;
}
// Footprint queries and 3D presentation have no content bundle. Keep them
// independent of collectModifiers (which also queries terrain and auras).
export function absentFromMap(state: GameState, c: Creature): boolean {
  return offPlane(c) || (!!c.summon && c.summon.sourceAction !== 'fingerOfDeath' && inNullField(state, c.pos, c.size));
}

export function suppressed(state: GameState, c: Creature, s: StatusInstance, content: ContentBundle) {
  // Banished/Maze represent a different plane: a material-plane antimagic field does not
  // suppress their duration or pull the creature back onto the map.
  if (s.statusId === 'antimagicField' || offPlane(c) || s.params?.instantaneous === true) return false;
  return (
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
