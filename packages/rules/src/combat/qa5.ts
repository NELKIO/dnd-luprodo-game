/**
 * Wave 2B helpers for 5th-circle spells (`qa5`):
 * - `openBanishingSmite`: opens `banishingSmiteOpening` after weapon/unarmed hits for actors possessing `banishingSmite`.
 * - `holyWeaponBearer`: locates the living bearer of `holyWeapon` from a caster for `holyBurst` targeting/preview.
 * - `rememberHazardMagic`: persists `transmutedSpellReady` elemental type on `actor.concentration` at cast time.
 * - `conjureElementalDamageType`: maps `conjureElemental` variant (`fire`/`air`/`earth`/`water`) to its SRD damage type.
 * - `elementalSpaceFree`: validates that a Large spirit fits at `point` without creature or solid-wall overlap.
 * - `syncElementalRestraint`: clears `elementalRestraint` when leaving the spirit zone or after the hazard ends.
 * - `qa5VolumeContact`: exact 3D sphere/cylinder contact for `cloudkill`, `insectPlague`, `conjureElemental`, and `dawn`.
 * - `cloudkillDestination`: computes 10 ft drift away from caster, clamped to map bounds and blocked by solid walls.
 * - `sweptCloudContact`: detects creatures crossed by a moving `cloudkill` sphere between `oldCenter` and `h.center`.
 * - `disperseCloudkill`: removes `cloudkill` clouds overlapped by `gustOfWind`/`redirectWind` and ends concentration.
 */
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { ownActions } from '../pipeline/economy';
import type { Session } from '../pipeline/session';
import { circleInArea, type ResolvedArea } from '../pipeline/targets';
import { flatDistance, footprintRadius } from '../spatial/footprint';
import { groundHeightAt } from '../spatial/height';
import { blockerSet, segmentCoverRank, TARGET_CENTER_HEIGHT } from '../spatial/los';
import { mapView } from '../spatial/mapView';
import { globeBlocksHazard, solidWallBlocks } from '../spatial/walls';
import { applyStatus, removeStatusInstance } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import type { AttackKind, ContentBundle } from '../types/content';
import type { DamageType, EntityId, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState, HazardInstance } from '../types/state';
import { absentFromMap } from './antimagic';

const EPS = 1e-6;
/** Assumed standing creature body height for 3D volume contact (matches `targets.ts` / `walls.ts`). */
const BODY_HEIGHT = 1.8;
/** Vertical clearance when checking creature overlap for a Large elemental spirit (m). */
const ELEMENTAL_CLEARANCE_Y = 2;
/** Height of the `dawn` sunlight cylinder (40 ft, SRD 5.2.1). */
const DAWN_HEIGHT = toMeters({ ft: 40 });
/** Drift distance of `cloudkill` at the start of its caster's turn (10 ft / 3 m, matches `level10.test.ts`). */
const CLOUDKILL_DRIFT = 3;
const CLOUDKILL_STEP = 0.25;
const SWEPT_STEP = 0.25;

/** Elemental damage types eligible for Sorcerer's Transmuted Spell. */
export const ELEMENTAL_DAMAGE_TYPES: ReadonlySet<DamageType> = new Set<DamageType>([
  'acid',
  'cold',
  'fire',
  'lightning',
  'poison',
  'thunder',
]);

const CONJURE_ELEMENTAL_TYPES: Readonly<Record<string, DamageType>> = {
  fire: 'fire',
  air: 'thunder',
  earth: 'bludgeoning',
  water: 'cold',
};

function snapshotHazard(h: HazardInstance): HazardInstance {
  return {
    ...h,
    center: { ...h.center },
    ...(h.end ? { end: { ...h.end } } : {}),
    ...(h.castFrom ? { castFrom: { ...h.castFrom } } : {}),
  };
}

function pointToSegDist2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > EPS ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return Math.sqrt((px - cx) ** 2 + (pz - cz) ** 2);
}

/** True when a creature cylinder `[pos.y, pos.y + BODY_HEIGHT]` touches a 3D sphere centered at `h.center`. */
function sphereTouches(c: Pick<Creature, 'size'>, pos: Vec3, h: HazardInstance): boolean {
  const r = footprintRadius(c.size);
  const gap = Math.max(0, flatDistance(pos, h.center) - r);
  const clampedY = Math.min(Math.max(h.center.y, pos.y), pos.y + BODY_HEIGHT);
  const dy = clampedY - h.center.y;
  return Math.sqrt(gap * gap + dy * dy) <= h.radius + EPS;
}

/** True when a creature cylinder touches a vertical cylinder rooted at `h.center` with given `height`. */
function cylinderTouches(c: Pick<Creature, 'size'>, pos: Vec3, h: HazardInstance, height: number): boolean {
  const r = footprintRadius(c.size);
  return (
    flatDistance(pos, h.center) <= h.radius + r + EPS &&
    pos.y + BODY_HEIGHT >= h.center.y - EPS &&
    pos.y <= h.center.y + height + EPS
  );
}

/**
 * Opens `banishingSmiteOpening` after a weapon or unarmed hit (including ranged weapon hits)
 * for any creature that possesses `banishingSmite` (paladins, bards via Magical Secrets, elites, etc.).
 */
export function openBanishingSmite(
  draft: GameState,
  actor: Creature,
  target: Creature,
  kind: AttackKind,
  crit: boolean,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (kind !== 'meleeWeapon' && kind !== 'rangedWeapon' && kind !== 'unarmed') return;
  if (target.life.state === 'dead' || !content.statuses.banishingSmiteOpening) return;
  const knows =
    ownActions(draft, actor, content).includes('banishingSmite') ||
    actor.grantedActions?.some((g) => g.action === 'banishingSmite') === true;
  if (!knows) return;
  applyStatus(
    draft,
    target.id,
    'banishingSmiteOpening',
    {
      sourceId: actor.id,
      duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
      params: { crit },
    },
    content,
    out,
  );
}

/** Returns the living (non-dead, non-fled, non-banished) creature bearing `holyWeapon` cast by `casterId`. */
export function holyWeaponBearer(state: GameState, casterId: EntityId): Creature | undefined {
  const matches = Object.values(state.entities)
    .filter(
      (c) =>
        c.life.state !== 'dead' &&
        !c.fled &&
        !absentFromMap(state, c) &&
        c.statuses.some(
          (s) => s.statusId === 'holyWeapon' && (s.concentrationOf === casterId || s.sourceId === casterId),
        ),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return matches[0];
}

/** Saves an active `transmutedSpellReady` elemental damage type onto `actor.concentration` at cast time. */
export function rememberHazardMagic(actor: Creature): void {
  const conc = actor.concentration;
  if (!conc) return;
  const transmuteInst = actor.statuses.find((s) => s.statusId === 'transmutedSpellReady');
  const raw = typeof transmuteInst?.params?.type === 'string' ? transmuteInst.params.type : undefined;
  if (raw && ELEMENTAL_DAMAGE_TYPES.has(raw as DamageType)) {
    conc.transmutedType = raw as DamageType;
  }
}

/** Returns the chosen damage type for `sourceId`'s active `conjureElemental` cast (defaults to `'fire'`). */
export function conjureElementalDamageType(state: GameState, sourceId: EntityId | undefined): DamageType {
  if (sourceId === undefined) return 'fire';
  const conc = state.entities[sourceId]?.concentration;
  if (conc?.actionId !== 'conjureElemental' || !conc.variant) return 'fire';
  return CONJURE_ELEMENTAL_TYPES[conc.variant] ?? 'fire';
}

/** Checks that a Large spirit fits at `point` without overlapping creatures or solid walls. */
export function elementalSpaceFree(state: GameState, point: Vec3): boolean {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return false;
  const r = footprintRadius('large');
  if (solidWallBlocks(state, point, point, r)) return false;
  for (const c of Object.values(state.entities)) {
    if (c.life.state === 'dead' || c.fled || absentFromMap(state, c)) continue;
    if (Math.abs(c.pos.y - point.y) >= ELEMENTAL_CLEARANCE_Y) continue;
    if (flatDistance(c.pos, point) < r + footprintRadius(c.size) - EPS) return false;
  }
  return true;
}

/**
 * Exact 3D volume contact for Wave 2A/2B 5th-circle hazards:
 * - `cloudkill`, `insectPlague`, `conjureElemental`: true 3D spheres of radius `h.radius`
 *   (for `conjureElemental`, `h.radius` is 10 ft = Large spirit + 5 ft aura).
 * - `dawn`: 40-ft-tall vertical cylinder of radius `h.radius`.
 * Returns `undefined` for all other hazards so `touchesHazard` continues with its standard logic.
 */
export function qa5VolumeContact(c: Pick<Creature, 'size'>, pos: Vec3, h: HazardInstance): boolean | undefined {
  if (
    h.hazard === 'cloudkill' ||
    h.hazard === 'incendiaryCloud' ||
    h.hazard === 'maddeningDarkness' ||
    h.hazard === 'insectPlague' ||
    h.hazard === 'conjureElemental'
  ) {
    return sphereTouches(c, pos, h);
  }
  if (h.hazard === 'dawn') {
    return cylinderTouches(c, pos, h, DAWN_HEIGHT);
  }
  return undefined;
}

/** Removes `elementalRestraint` from `c` if `c` is no longer inside the matching `conjureElemental` hazard. */
export function syncElementalRestraint(state: GameState, c: Creature, content: ContentBundle, out: GameEvent[]): void {
  const banished = absentFromMap(state, c);
  for (const inst of [...c.statuses]) {
    if (inst.statusId !== 'elementalRestraint' || !c.statuses.includes(inst)) continue;
    const holder = inst.concentrationOf;
    const stillIn =
      !banished &&
      state.hazards.some(
        (h) =>
          h.hazard === 'conjureElemental' &&
          (holder ? h.concentrationOf === holder || h.ownerId === holder : h.ownerId === inst.sourceId) &&
          !globeBlocksHazard(state, h, c.pos) &&
          qa5VolumeContact(c, c.pos, h) === true,
      );
    if (!stillIn) removeStatusInstance(state, c.id, inst.id, content, out);
  }
}

/**
 * Computes the destination of `cloudkill` drifting 10 ft directly away from its caster at turn start,
 * clamped to map boundaries and stopped before solid walls or full-cover map blockers.
 */
export function cloudkillDestination(
  state: GameState,
  session: Session,
  caster: Creature,
  h: HazardInstance,
): Vec3 | undefined {
  const d = flatDistance(caster.pos, h.center);
  if (d <= EPS) return undefined;
  const ux = (h.center.x - caster.pos.x) / d;
  const uz = (h.center.z - caster.pos.z) / d;
  let maxDist = CLOUDKILL_DRIFT;
  const map = session.map;
  if (map) {
    const { w, d: depth } = map.def.size;
    if (h.center.x < -EPS || h.center.z < -EPS || h.center.x > w + EPS || h.center.z > depth + EPS) {
      return undefined;
    }
    if (ux > EPS) maxDist = Math.min(maxDist, Math.max(0, (w - h.center.x) / ux));
    else if (ux < -EPS) maxDist = Math.min(maxDist, Math.max(0, -h.center.x / ux));
    if (uz > EPS) maxDist = Math.min(maxDist, Math.max(0, (depth - h.center.z) / uz));
    else if (uz < -EPS) maxDist = Math.min(maxDist, Math.max(0, -h.center.z / uz));
  }
  if (maxDist <= EPS) return undefined;

  const view = map ? mapView(map, state) : undefined;
  const blockers = view ? blockerSet(view) : undefined;
  let last: Vec3 = h.center;
  const steps = Math.max(1, Math.ceil(maxDist / CLOUDKILL_STEP));
  for (let i = 1; i <= steps; i++) {
    const dist = i === steps ? maxDist : (maxDist * i) / steps;
    const x = h.center.x + ux * dist;
    const z = h.center.z + uz * dist;
    const y = map ? Math.max(h.center.y, groundHeightAt(map, x, z)) : h.center.y;
    const p: Vec3 = { x, y, z };
    if (solidWallBlocks(state, h.center, p, 0)) break;
    if (
      blockers &&
      segmentCoverRank(
        blockers,
        h.center.x,
        h.center.y + TARGET_CENTER_HEIGHT,
        h.center.z,
        p.x,
        p.y + TARGET_CENTER_HEIGHT,
        p.z,
        3,
      ) === 3
    ) {
      break;
    }
    last = p;
  }
  return flatDistance(last, h.center) > EPS ? last : undefined;
}

/** True when a creature overlaps the swept volume of a `cloudkill` sphere moving from `oldCenter` to `h.center`. */
export function sweptCloudContact(
  c: Pick<Creature, 'size' | 'pos'> & Partial<Pick<Creature, 'statuses'>>,
  oldCenter: Vec3,
  h: HazardInstance,
): boolean {
  if (c.statuses?.some((s) => s.statusId === 'banished' || s.statusId === 'maze')) return false;
  const dx = h.center.x - oldCenter.x;
  const dy = h.center.y - oldCenter.y;
  const dz = h.center.z - oldCenter.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  if (len2 <= EPS) return sphereTouches(c, c.pos, h);
  const segLen = Math.sqrt(len2);
  const steps = Math.max(1, Math.ceil(segLen / SWEPT_STEP));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const center = { x: oldCenter.x + dx * t, y: oldCenter.y + dy * t, z: oldCenter.z + dz * t };
    if (sphereTouches(c, c.pos, { ...h, center })) return true;
  }
  const lenXZ2 = dx * dx + dz * dz;
  if (lenXZ2 > EPS) {
    const t = Math.max(0, Math.min(1, ((c.pos.x - oldCenter.x) * dx + (c.pos.z - oldCenter.z) * dz) / lenXZ2));
    const center = { x: oldCenter.x + dx * t, y: oldCenter.y + dy * t, z: oldCenter.z + dz * t };
    if (sphereTouches(c, c.pos, { ...h, center })) return true;
  }
  return false;
}

function areaTouchesSphere(center: Vec3, radius: number, area: ResolvedArea): boolean {
  if (circleInArea(center, radius, area)) return true;
  if (area.shape === 'line' && area.dir) {
    const hl = Math.sqrt(area.dir.x * area.dir.x + area.dir.z * area.dir.z);
    if (hl <= EPS) return false;
    const endX = area.origin.x + (area.dir.x / hl) * area.size;
    const endZ = area.origin.z + (area.dir.z / hl) * area.size;
    const halfWidth = (area.width ?? 1.5) / 2;
    return (
      pointToSegDist2D(center.x, center.z, area.origin.x, area.origin.z, endX, endZ) <= halfWidth + radius + EPS &&
      Math.abs(area.origin.y - center.y) <= radius + halfWidth + EPS
    );
  }
  return false;
}

/** Disperses any `cloudkill` overlapped by a strong-wind area (`gustOfWind` / `redirectWind`) and ends its concentration. */
export function disperseCloudkill(draft: GameState, session: Session, area: ResolvedArea, out: GameEvent[]): void {
  for (const h of [...draft.hazards]) {
    if ((h.hazard !== 'cloudkill' && h.hazard !== 'incendiaryCloud') || !draft.hazards.includes(h)) continue;
    if (!areaTouchesSphere(h.center, h.radius, area)) continue;
    const idx = draft.hazards.indexOf(h);
    if (idx >= 0) draft.hazards.splice(idx, 1);
    const holder = h.concentrationOf;
    delete h.concentrationOf;
    emit(draft, out, { t: 'hazard', op: 'removed', hazard: snapshotHazard(h) });
    if (holder && draft.entities[holder]?.concentration?.actionId === h.hazard) {
      endConcentration(draft, holder, session.content, out);
    }
  }
}
