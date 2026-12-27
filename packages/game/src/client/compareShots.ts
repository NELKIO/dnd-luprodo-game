import {
  absentFromMap,
  activeStatusIds,
  type CompiledMap,
  type ContentBundle,
  type Creature,
  creatureDistance,
  type EntityId,
  effectiveAction,
  evaluateCondition,
  flatDistance,
  type GameState,
  groundHeightAt,
  hasLineOfSight,
  hazardEntries,
  leavingReachProvokes,
  mapView,
  queries,
  relationOf,
  targetCount,
  touchesHazard,
  type Vec3,
  validateAction,
  validateMove,
} from '@luprodo/rules';
import { heldBy } from '@luprodo/rules/src/combat/grapple';
import { actionRange, attackPreview, EPS, planPath, ring } from '../rulesAdapter';
import type { ActionChoice, ShotAngleOptionVM, ShotAnglesVM } from '../types';

// Perception and the current firing ray are separate: a known target behind a
// column can still be compared, an undetected creature cannot be a waypoint.
function perceived(s: GameState, actor: Creature, other: Creature, content: ContentBundle) {
  return (
    !other.fled &&
    !absentFromMap(s, other) &&
    evaluateCondition(
      { p: 'canSee', who: 'self', target: 'target' },
      { state: s, content, roles: { self: actor.id, target: other.id } },
      'fast',
    ).ok
  );
}

export function knownProvocations(
  s: GameState,
  actor: Creature,
  path: Vec3[],
  content: ContentBundle,
  map: CompiledMap,
) {
  return leavingReachProvokes(s, actor.id, path, content, map).filter(({ by }) => {
    const other = s.entities[by];
    return other && perceived(s, actor, other, content) && hasLineOfSight(map, actor.pos, other.pos);
  });
}

/** Eligibility only: no pathfinding or trial commands on pointer movement. */
export function canCompareShots(
  s: GameState,
  actor: Creature,
  choice: ActionChoice,
  target: Creature,
  content: ContentBundle,
) {
  const turn = s.combat?.turn;
  const raw = content.actions[choice.action];
  if (
    !raw ||
    s.mode !== 'combat' ||
    s.pendingReaction ||
    turn?.actorId !== actor.id ||
    turn.movementLeft < 1.5 - EPS ||
    turn.steadyAimUsed ||
    turn.confusedLocked ||
    actor.life.state !== 'alive' ||
    target.life.state !== 'alive' ||
    relationOf(actor, target) !== 'enemy'
  )
    return false;
  const def = effectiveAction(raw, choice, actor);
  if (
    def.targeting.type !== 'creature' ||
    def.resolution.kind !== 'attack' ||
    !['rangedWeapon', 'rangedSpell'].includes(def.resolution.attack) ||
    def.tags.includes('movement') ||
    targetCount(s, def, actor.id, content) !== 1 ||
    Object.values(def.outcomes).some(
      (effects) =>
        Array.isArray(effects) && effects.some((fx) => fx.e === 'move' || fx.e === 'attack' || fx.e === 'useAction'),
    )
  )
    return false;
  const statuses = activeStatusIds(actor, content, s);
  // The virtual pose cannot simulate standing up, losing stealth, or dragging a victim.
  return (
    !['prone', 'hidden', 'steadyAim', 'grappled', 'incapacitated', 'restrained'].some((id) => statuses.has(id)) &&
    !absentFromMap(s, actor) &&
    !Object.values(s.entities).some((c) => heldBy(c, actor.id)) &&
    queries.speed(s, actor.id, content) > 0 &&
    perceived(s, actor, target, content)
  );
}

// Don't recommend traversing an effect whose consequences aren't simulated.
// Harmless difficult terrain remains eligible and is priced by movementCost.
function crossesHazard(s: GameState, actor: Creature, path: Vec3[], content: ContentBundle) {
  if (!s.hazards.length) return false;
  const end = path.at(-1);
  const entries = hazardEntries(s, content, actor, path);
  return s.hazards.some((h) => {
    const def = content.hazards[h.hazard];
    if (def?.onEnter?.length && entries.some((entry) => entry.hazard === h.id)) return true;
    return !!(end && def?.onTurnEnd?.length && touchesHazard(actor, end, h, content, s));
  });
}

const MAX_PATH_PROBES = 6;
const byPosition = (a: Vec3, b: Vec3) => a.x - b.x || a.z - b.z || a.y - b.y;
type Option = Omit<ShotAngleOptionVM, 'id'>;
function dominates(a: Option, b: Option) {
  return (
    a.chance >= b.chance &&
    a.cost <= b.cost &&
    a.knownThreats <= b.knownThreats &&
    (a.chance > b.chance || a.cost < b.cost || a.knownThreats < b.knownThreats || byPosition(a.end, b.end) < 0)
  );
}

export function compareShots(
  state: GameState,
  actorId: EntityId,
  choice: ActionChoice,
  targetId: EntityId,
  content: ContentBundle,
  baseMap: CompiledMap,
): ShotAnglesVM {
  const result: ShotAnglesVM = { targetId, currentChance: 0, options: [] };
  const actor = state.entities[actorId],
    target = state.entities[targetId],
    raw = content.actions[choice.action];
  const combat = state.combat;
  if (!actor || !target || !raw || !combat || !canCompareShots(state, actor, choice, target, content)) return result;
  // Project once, before pathfinding, cover, adjacent enemies and OA. Merely
  // suppressing names would still reveal a hidden blocker by the detour.
  let entities = state.entities;
  for (const c of Object.values(state.entities)) {
    if (relationOf(actor, c) !== 'enemy' || perceived(state, actor, c, content)) continue;
    if (entities === state.entities) entities = { ...state.entities };
    delete entities[c.id];
  }
  const s = entities === state.entities ? state : { ...state, entities };
  const map = mapView(baseMap, s);
  const ctx = { map, content };
  const def = effectiveAction(raw, choice, actor);
  const range = actionRange(s, actor, def, content).long;
  const budget = combat.turn.movementLeft;
  const legal = (pose: GameState) =>
    validateAction(pose, actorId, def.id, { entities: [targetId] }, choice, content, map).ok;
  if (legal(s)) result.currentChance = attackPreview(s, actor, target, def, ctx, choice.itemId)?.chance ?? 0;
  const currentChance = result.currentChance;
  const moved = (shooter: Creature, cost: number) => ({
    ...s,
    entities: { ...entities, [actorId]: shooter },
    combat: { ...combat, turn: { ...combat.turn, moved: true, movementLeft: Math.max(0, budget - cost) } },
  });
  const probes: { point: Vec3; chance: number; radius: number; direction: number }[] = [];
  for (const radius of [1.5, 3, 4.5]) {
    if (radius > budget + EPS) break;
    for (const [direction, point] of ring(actor.pos, radius).entries()) {
      const col = Math.floor(point.x / map.def.cell),
        row = Math.floor(point.z / map.def.cell);
      if (col < 0 || row < 0 || col >= map.cols || row >= map.rows || !map.walkable[row * map.cols + col]) continue;
      point.y = groundHeightAt(map, point.x, point.z);
      const shooter = { ...actor, pos: point };
      if (creatureDistance(shooter, target) > range + EPS || !hasLineOfSight(map, point, target.pos)) continue;
      const preview = attackPreview(moved(shooter, radius), shooter, target, def, ctx, choice.itemId);
      if (preview && preview.cover !== 'full' && preview.chance > currentChance + EPS)
        probes.push({ point, chance: preview.chance, radius, direction });
    }
  }
  probes.sort((a, b) => b.chance - a.chance || a.radius - b.radius || byPosition(a.point, b.point));
  // One representative per direction first; use remaining slots for deeper rings.
  const seen = new Set<number>();
  const candidates: Vec3[] = [];
  const extra: Vec3[] = [];
  for (const { point, direction } of probes) {
    if (seen.has(direction)) {
      if (extra.length < MAX_PATH_PROBES) extra.push(point);
      continue;
    }
    seen.add(direction);
    candidates.push(point);
    if (candidates.length === MAX_PATH_PROBES) break;
  }
  candidates.push(...extra.slice(0, MAX_PATH_PROBES - candidates.length));
  const options: Option[] = [];
  for (const point of candidates) {
    const plan = planPath(s, actorId, point, ctx);
    const end = plan?.points.at(-1);
    if (
      !plan ||
      !end ||
      plan.cost > budget + EPS ||
      plan.cost <= EPS ||
      options.some((o) => flatDistance(o.end, end) < EPS && Math.abs(o.end.y - end.y) < EPS) ||
      !validateMove(s, { actor: actorId, kind: 'walk', path: plan.points }, content, map).ok ||
      crossesHazard(s, actor, plan.points, content)
    )
      continue;
    const shooter = { ...actor, pos: end };
    const pose = moved(shooter, plan.cost);
    if (!legal(pose) || !perceived(pose, actor, target, content)) continue;
    const preview = attackPreview(pose, shooter, target, def, ctx, choice.itemId);
    if (!preview || preview.cover === 'full' || preview.chance <= currentChance + EPS) continue;
    options.push({
      end,
      path: plan.points,
      cost: plan.cost,
      chance: preview.chance,
      currentChance,
      cover: preview.cover,
      highGround: preview.elevation > 0,
      knownThreats: knownProvocations(s, actor, plan.points, content, map).length,
    });
  }
  const best = options
    .filter((o) => !options.some((p) => dominates(p, o)))
    .sort((a, b) => b.chance - a.chance || a.cost - b.cost || byPosition(a.end, b.end));
  const safe = best.find((o) => !o.knownThreats);
  const alternative = best.find((o) => o !== safe);
  if (safe) result.options.push({ id: 'A', ...safe });
  if (alternative) result.options.push({ id: 'B', ...alternative });
  return result;
}
