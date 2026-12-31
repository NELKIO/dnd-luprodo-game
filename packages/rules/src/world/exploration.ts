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
import { groundHeightAt } from '../spatial/height';
import { mapView } from '../spatial/mapView';
import { canLand, findPath, movementBlockers } from '../spatial/nav';
import type { Vec3 } from '../types/core';
import type { Creature, GameState } from '../types/state';

/** Смещения тактической формации клин/ромб: { back: позади лидера, side: вправо (+) / влево (−) }. */
const WEDGE_SLOTS: readonly (readonly { back: number; side: number }[])[] = [
  // 1-й спутник: левый фланг клина
  [
    { back: 1.45, side: -1.15 },
    { back: 1.45, side: 1.15 },
    { back: 1.35, side: -0.75 },
    { back: 1.35, side: 0.75 },
    { back: 1.55, side: 0 },
    { back: 1.25, side: -1.6 },
    { back: 1.25, side: 1.6 },
    { back: 2.1, side: 0 },
  ],
  // 2-й спутник: правый фланг клина (лёгкая естественная асимметрия)
  [
    { back: 1.55, side: 1.2 },
    { back: 1.55, side: -1.2 },
    { back: 1.4, side: 0.8 },
    { back: 1.4, side: -0.8 },
    { back: 1.7, side: 0 },
    { back: 1.3, side: 1.65 },
    { back: 1.3, side: -1.65 },
    { back: 2.15, side: 0 },
  ],
  // 3-й спутник: замыкающий ромба (сзади по центру / фланг, симметрично крыльям)
  [
    { back: 2.85, side: -0.1 },
    { back: 2.85, side: 0.25 },
    { back: 2.35, side: -1.45 },
    { back: 2.35, side: 1.45 },
    { back: 3.15, side: 0 },
    { back: 2.6, side: -1.1 },
    { back: 2.6, side: 1.1 },
  ],
];

function formationCandidates(slotIndex: number): readonly { back: number; side: number }[] {
  const preset = WEDGE_SLOTS[slotIndex];
  if (preset) return preset;
  const rank = Math.floor((slotIndex - 1) / 2) + 1;
  const wing = slotIndex % 2 === 1 ? -1 : 1;
  const back = 1.45 + rank * 0.85;
  return [
    { back, side: wing * 1.25 },
    { back, side: -wing * 1.25 },
    { back: back + 0.4, side: 0 },
    { back: back + 0.5, side: wing * 1.7 },
    { back: back + 0.5, side: -wing * 1.7 },
  ];
}

function overlapsOther(s: GameState, c: Creature, p: Vec3, ignoreMoving = false): Creature | undefined {
  const radius = footprintRadius(c.size);
  return Object.values(s.entities).find(
    (o) =>
      o.id !== c.id &&
      !heldBy(o, c.id) &&
      !o.fled &&
      o.life.state !== 'dead' &&
      !(ignoreMoving && s.paths?.[o.id] !== undefined) &&
      Math.abs(o.pos.y - p.y) < 1.5 &&
      flatDistance(o.pos, p) + EPS < radius + footprintRadius(o.size),
  );
}

/** 12 фиксированных направлений (sin/cos как константы — детерминизм между JS-движками). */
const H3 = 0.8660254037844386;
const RING_12: readonly (readonly [number, number])[] = [
  [1, 0],
  [H3, 0.5],
  [H3, -0.5],
  [0.5, H3],
  [0.5, -H3],
  [0, 1],
  [0, -1],
  [-0.5, H3],
  [-0.5, -H3],
  [-H3, 0.5],
  [-H3, -0.5],
  [-1, 0],
];

/** Если точка `p` перекрывает другое существо, мягко подбирает ближайшую проходимую свободную точку. */
function resolveOverlapPos(d: Draft, c: Creature, p: Vec3, ignoreMoving = false): Vec3 {
  const { s, map } = d;
  const blocker = overlapsOther(s, c, p, ignoreMoving);
  if (!blocker) return p;
  const radius = footprintRadius(c.size);
  const dx0 = p.x - blocker.pos.x;
  const dz0 = p.z - blocker.pos.z;
  const len = Math.sqrt(dx0 * dx0 + dz0 * dz0);
  const ux = len > 1e-6 ? dx0 / len : 1;
  const uz = len > 1e-6 ? dz0 / len : 0;
  const minDist = radius + footprintRadius(blocker.size) + 0.08;
  for (const dist of [minDist, minDist + 0.35, minDist + 0.75, minDist + 1.2]) {
    for (const [ca, sa] of RING_12) {
      const rx = ux * ca - uz * sa;
      const rz = ux * sa + uz * ca;
      const cx = p.x + rx * dist;
      const cz = p.z + rz * dist;
      const cy = groundHeightAt(map, cx, cz);
      if (cy === undefined || Math.abs(cy - p.y) > 0.6) continue;
      const cand: Vec3 = { x: cx, y: cy, z: cz };
      if (!canLand(map, cand, radius)) continue;
      if (overlapsOther(s, c, cand, ignoreMoving)) continue;
      return cand;
    }
  }
  return p;
}

function separateIfOverlapping(d: Draft, c: Creature): void {
  const { s, out } = d;
  const resolved = resolveOverlapPos(d, c, c.pos);
  if (flatDistance(resolved, c.pos) < EPS) return;
  const from = { ...c.pos };
  c.pos = resolved;
  emit(s, out, { t: 'moved', actor: c.id, kind: 'walk', cost: 0, path: [from, { ...resolved }] });
}

function plan({ s, map }: Draft, c: Creature, dest: Vec3) {
  const radius = footprintRadius(c.size);
  const { blockedBy, passableOccupants } = movementBlockers(s, c);
  const path = findPath(map, c.pos, dest, { radius, blockedBy, passableOccupants });
  const end = path?.points.at(-1);
  if (!end || overlapsOther(s, c, end)) return;
  return path?.points;
}

/** A dragged creature follows the mover's exact offsets. A detour or a
 * different elevation is not a valid translation of the original path. */
export function canDragAlong(s: GameState, map: Draft['map'], actor: string, path: Vec3[], drag: Creature[]): boolean {
  const exclude = new Set([actor, ...drag.map((o) => o.id)]);
  for (const target of drag) {
    const { blockedBy, passableOccupants } = movementBlockers(s, target, exclude);
    let prev = target.pos;
    for (const p of dragPath(target, path).slice(1)) {
      const route = findPath(map, prev, p, { blockedBy, passableOccupants, radius: footprintRadius(target.size) });
      if (!route || route.points.length > 2 || Math.abs((route.points.at(-1)?.y ?? p.y) - p.y) > EPS) return false;
      prev = p;
    }
  }
  return true;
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
    if (!canDragAlong(s, map, c.id, path, drag)) reject('noPath');
  }
  const valid = validateMove(s, move, content, map);
  if (!valid.ok) throw new Rejected(valid.reasons);
  resolveMove(s, move, content, map, out, d.decideAiReaction);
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
  // Вправо от направления движения в плоскости XZ: (-dz, dx).
  const rx = -dz,
    rz = dx;
  const members = s.party.groups.find((ids) => ids.includes(actor)) ?? [];
  let slotIdx = 0;
  for (const id of members) {
    const follower = s.entities[id];
    if (!follower || id === actor || follower.life.state !== 'alive' || speedOf(s, id, content) <= 0) continue;
    d.map = mapView(d.map, s);
    for (const off of formationCandidates(slotIdx)) {
      const px = c.pos.x - off.back * dx + off.side * rx;
      const pz = c.pos.z - off.back * dz + off.side * rz;
      const py = groundHeightAt(d.map, px, pz) ?? c.pos.y;
      const route = plan(d, follower, { x: px, y: py, z: pz });
      if (!route) continue;
      walk(d, follower, route);
      break;
    }
    slotIdx++;
    if (s.pendingReaction || s.combat) return;
  }
  d.map = mapView(d.map, s);
  for (const id of members) {
    const member = s.entities[id];
    if (member && member.life.state === 'alive') separateIfOverlapping(d, member);
  }
}

/** Остановка допустима внутри сегмента, а не только на узлах A*. При перекрытии мягко разводит союзников. */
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
  const finalPos = resolveOverlapPos(d, c, best.p, true);
  c.pos = { ...finalPos };
  if (s.paths) delete s.paths[actor];
  emit(s, out, { t: 'moved', actor, kind: 'walk', cost: 0, path: [{ ...finalPos }] });
}
