import { dragPath, heldBy } from '../combat/grapple';
import { activeStatusIds } from '../conditions/predicates';
import { type Draft, Rejected, reject } from '../context';
import { emit } from '../events/emit';
import { validateMove } from '../pipeline/reactions';
import { resolveMove } from '../pipeline/resolve';
import type { MoveSpec } from '../pipeline/session';
import { EPS } from '../pipeline/targets';
import { speedOf } from '../queries/speed';
import { flatDistance, footprintRadius } from '../spatial/footprint';
import { mapView } from '../spatial/mapView';
import { findPath } from '../spatial/nav';
import type { Vec3 } from '../types/core';
import type { Creature } from '../types/state';

function plan({ s, map }: Draft, c: Creature, dest: Vec3) {
  const others = Object.values(s.entities).filter(
    (o) => o.id !== c.id && !heldBy(o, c.id) && !o.fled && o.life.state !== 'dead',
  );
  const radius = footprintRadius(c.size);
  const path = findPath(map, c.pos, dest, { radius, blockedBy: others.map((o) => o.pos) });
  const end = path?.points.at(-1);
  if (
    !end ||
    others.some(
      (o) => Math.abs(o.pos.y - end.y) < 1.5 && flatDistance(o.pos, end) + EPS < radius + footprintRadius(o.size),
    )
  )
    return;
  return path?.points;
}

function walk(d: Draft, c: Creature, path: Vec3[], climb = false): void {
  const { s, content, map, out } = d;
  const turn = s.combat?.turn;
  const drag = Object.values(s.entities).filter((o) => heldBy(o, c.id));
  const move: MoveSpec = {
    actor: c.id,
    path,
    kind: climb ? 'climb' : activeStatusIds(c, content).has('dashing') ? 'dash' : 'walk',
  };
  if (drag.length) {
    move.drag = drag.map((o) => o.id);
    const blockedBy = Object.values(s.entities)
      .filter((o) => o !== c && !drag.includes(o) && o.life.state !== 'dead' && !o.fled)
      .map((o) => o.pos);
    // Схваченные проходят те же отрезки со смещением, а не срезают углы сквозь стены.
    for (const target of drag) {
      let prev = target.pos;
      for (const p of dragPath(target, path).slice(1)) {
        const route = findPath(map, prev, p, { blockedBy, radius: footprintRadius(target.size) });
        if (!route || route.points.length > 2 || Math.abs((route.points.at(-1)?.y ?? p.y) - p.y) > EPS)
          reject('noPath');
        prev = p;
      }
    }
  }
  const valid = validateMove(s, move, content, map);
  if (!valid.ok) throw new Rejected(valid.reasons);
  resolveMove(s, move, content, map, out);
  if (!turn && !s.pendingReaction) {
    const end = path.at(-1);
    if (end && flatDistance(c.pos, end) < EPS) {
      s.paths ??= {};
      s.paths[c.id] = path.map((p) => ({ ...p }));
    }
  }
}

export function moveTo(d: Draft, actor: string, dest: Vec3, group = false, climb = false): void {
  const { s, content } = d;
  const c = s.entities[actor];
  if (!c) reject('noActor');
  if (![dest.x, dest.y, dest.z].every(Number.isFinite)) reject('invalidPoint');
  if (speedOf(s, actor, content) <= 0) reject('noPath');
  const path = plan(d, c, dest);
  if (!path) reject('noPath');
  const from = { ...c.pos };
  delete s.paths;
  walk(d, c, path, climb);
  if (!group || s.combat || !s.paths) return;
  const length = flatDistance(c.pos, from);
  if (length < EPS) return;
  const dx = (c.pos.x - from.x) / length,
    dz = (c.pos.z - from.z) / length;
  const members = s.party.groups.find((ids) => ids.includes(actor)) ?? [];
  let row = 1;
  for (const id of members) {
    const follower = s.entities[id];
    if (!follower || id === actor || follower.life.state !== 'alive' || speedOf(s, id, content) <= 0) continue;
    d.map = mapView(d.map, s);
    for (const side of [0, 1, -1, 2, -2]) {
      const p = { x: c.pos.x - 1.5 * (row * dx + side * dz), y: c.pos.y, z: c.pos.z - 1.5 * (row * dz - side * dx) };
      const route = plan(d, follower, p);
      if (!route) continue;
      walk(d, follower, route);
      row++;
      break;
    }
    if (s.pendingReaction || s.combat) return;
  }
}

/** Остановка допустима внутри сегмента, а не только на узлах A*. */
export function stop(d: Draft, actor: string, at: Vec3): void {
  const { s, out } = d;
  const c = s.entities[actor];
  const path = s.paths?.[actor];
  if (!c || !path) reject('notOnPath');
  if (![at.x, at.y, at.z].every(Number.isFinite)) reject('invalidPoint');
  const STOP_TOL = 1e-3;
  let best: { p: Vec3; dist2: number } | undefined;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    if (!a || !b) continue;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    const rawT = len2 > EPS ? ((at.x - a.x) * dx + (at.y - a.y) * dy + (at.z - a.z) * dz) / len2 : 0;
    const t = Math.max(0, Math.min(1, rawT));
    const p = { x: a.x + dx * t, y: a.y + dy * t, z: a.z + dz * t };
    const flat = flatDistance(p, at);
    const vy = Math.abs(p.y - at.y);
    if (flat > STOP_TOL || vy > STOP_TOL) continue;
    const d2 = flat * flat + vy * vy;
    if (!best || d2 < best.dist2) best = { p, dist2: d2 };
  }
  if (!best) reject('notOnPath');
  c.pos = { ...best.p };
  if (s.paths) delete s.paths[actor];
  emit(s, out, { t: 'moved', actor, kind: 'walk', cost: 0, path: [{ ...best.p }] });
}
