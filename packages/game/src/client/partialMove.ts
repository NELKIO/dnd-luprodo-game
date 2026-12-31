import {
  type CompiledMap,
  type Creature,
  canLand,
  flatDistance,
  footprintRadius,
  type GameState,
  groundHeightAt,
  movementCost,
  type Vec3,
} from '@luprodo/rules';
import { heldBy } from '@luprodo/rules/src/combat/grapple';
import { type Adapter, type Context, EPS, type PathPlan } from '../rulesAdapter';

/** A* already searches the full map, not just this turn's movement. Cut its
 * smoothed polyline inside a segment, not at the last grid node. Re-plan the
 * stop exactly as moveTo will: pulling a shorter route may change corners,
 * and passable occupants are not necessarily legal endpoints. */
export function partialMove(
  s: GameState,
  actor: Creature,
  map: CompiledMap,
  ctx: Context & { adapter: Adapter },
  goal: Vec3,
  route: PathPlan | null,
  budget: number,
) {
  const start = actor.pos;
  const distance = flatDistance(start, goal);
  if (budget <= EPS || distance <= EPS || !Number.isFinite(distance)) return;
  const points = route?.points ?? [start, goal];
  const radius = footprintRadius(actor.size);
  const lengths = [0];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Vec3,
      b = points[i] as Vec3;
    length += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    lengths.push(length);
  }
  const sample = (d: number) => {
    let i = 1;
    while (i < points.length - 1 && (lengths[i] as number) < d) i++;
    const a = points[i - 1] as Vec3,
      b = points[i] as Vec3;
    const prev = lengths[i - 1] as number;
    const t = (d - prev) / Math.max(EPS, (lengths[i] as number) - prev);
    const x = a.x + (b.x - a.x) * t,
      z = a.z + (b.z - a.z) * t;
    return { i, point: { x, y: groundHeightAt(map, x, z), z } };
  };
  let limit = Math.min(length, budget);
  if (limit <= EPS) return;
  // Price prefixes without repeating A* for each vertex or bisection. The
  // common flat, unobstructed case needs just one extra destination probe.
  if (route && route.cost > route.length + EPS) {
    const drag = Object.values(s.entities)
      .filter((c) => heldBy(c, actor.id))
      .map((c) => c.id);
    let lo = 0,
      hi = limit;
    for (let n = 0; n < 16; n++) {
      const d = n === 0 ? hi : (lo + hi) / 2;
      const { i, point } = sample(d);
      if (movementCost(s, ctx.content, map, actor.id, [...points.slice(0, i), point], drag) <= budget) {
        lo = d;
        if (d === hi) break;
      } else hi = d;
    }
    limit = lo;
  }
  const probe = (d: number) => {
    if (d <= EPS) return;
    const { point, i } = sample(d);
    // Progress is measured along the route, not as the crow flies. A gate
    // can require spending this entire turn moving away from the destination.
    if (!canLand(map, point, radius)) return;
    const plan = ctx.adapter.planPath(s, actor.id, point, ctx);
    const dest = plan?.points.at(-1);
    if (!plan || !dest || plan.cost > budget + EPS || plan.length <= EPS) return;
    return { plan, dest, i };
  };
  let best = probe(limit);
  if (!best) {
    // Walk back over occupied cells. On disconnected islands the ray is
    // only a search direction; never issue a command along an untested chord.
    let hi = limit,
      lo = 0;
    if (route) {
      for (let d = limit; d > EPS; ) {
        hi = d;
        d = Math.max(0, d - Math.min(0.25, map.def.cell / 2));
        best = probe(d);
        if (best) {
          lo = d;
          break;
        }
      }
    }
    for (let n = 0; n < 12 && hi - lo > 0.001; n++) {
      const mid = (lo + hi) / 2,
        result = probe(mid);
      if (result) {
        best = result;
        lo = mid;
      } else hi = mid;
    }
  }
  if (!best) return;
  const tail = points.slice(best.i);
  if (tail[0] && flatDistance(tail[0], best.dest) < EPS) tail.shift();
  if (!route && !tail.length) tail.push(goal);
  return { ...best, tail };
}
