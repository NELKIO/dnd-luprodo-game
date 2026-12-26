/**
 * Пространственные правила конвейера: досягаемость, укрытие (карта + существа), области действия.
 *
 * - Досягаемость — 1,5 м, оружие со свойством Reach — +1,5 м (`02_combat.md` §6.4). Дистанция — от края до края
 *   (`creatureDistance`).
 * - Укрытие (2024): лучшее из укрытия карты (`coverBetween`, A3) и укрытия существами — другое живое существо на
 *   линии огня даёт half (+2 к КД и спасброскам Ловкости). Источники не складываются.
 * - Область (глоссарий SRD «Area of Effect»): существо задето, если в области **любая часть** его пространства —
 *   проверяются точки следа (центр и 8 точек окружности радиуса следа) на трёх высотах; сфера/эманация — точно
 *   по `distanceToPoint`. Точка, закрытая от происхождения полным укрытием, не задета. Заклинатель исключён из
 *   областей с происхождением `self` (конус, линия, эманация «от себя»).
 */

import { relationOf } from '../conditions/predicates';
import { toMeters } from '../math/abilities';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { equippedItem } from '../queries/creature';
import { inArea } from '../spatial/aoe';
import { type CoverDegree, coverBetween } from '../spatial/cover';
import { creatureDistance, distanceToPoint, flatDistance, footprintRadius } from '../spatial/footprint';
import { EYE_HEIGHT, hasLineOfSight, TARGET_CENTER_HEIGHT } from '../spatial/los';
import { mapView } from '../spatial/mapView';
import { bladeBarrierCover, wallBlocks } from '../spatial/walls';
import type { ContentBundle, Targeting } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { CompiledMap, MapProp } from '../types/map';
import type { Creature, GameState } from '../types/state';

export const EPS = 1e-6;
/** Досягаемость по умолчанию, м (5 фт). */
export const BASE_REACH = 1.5;
/** Высота тела существа для проверки «линии огня» через другое существо, м. */
const BODY_HEIGHT = 1.8;

/** Досягаемость рукопашной атаки существа, м: 1,5 + 1,5 за оружие с Reach в основной руке. */
export function reachOf(state: GameState, c: Creature, content: ContentBundle): number {
  const w = equippedItem(state, c, 'mainHand', content)?.def.weapon;
  const roots =
    c.features.includes('batteringRoots') &&
    state.combat?.turn.actorId === c.id &&
    w?.properties.some((p) => p === 'heavy' || p === 'versatile');
  return BASE_REACH + (w?.properties.includes('reach') ? BASE_REACH : 0) + (roots ? 2 * BASE_REACH : 0);
}

/** Линия обзора между существами для `EvalContext.lineOfSight` (без карты — не ограничена). */
export function lineOfSightFn(
  state: GameState,
  map: CompiledMap | undefined,
): ((from: EntityId, to: EntityId) => boolean) | undefined {
  if (!map) return undefined;
  return (from, to) => {
    const a = state.entities[from];
    const b = state.entities[to];
    return !!a && !!b && hasLineOfSight(mapView(map, state), a.pos, b.pos);
  };
}

/**
 * Укрытие существом: есть ли живое существо (не `exclude`), через пространство которого проходит отрезок
 * `from` → `to` строго между концами (по горизонтали — ближе радиуса его следа к линии, по высоте — линия на
 * уровне его тела).
 */
export function creatureCover(state: GameState, from: Vec3, to: Vec3, exclude: EntityId[]): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < EPS) return false;
  const y0 = from.y + EYE_HEIGHT;
  const y1 = to.y + TARGET_CENTER_HEIGHT;
  for (const c of Object.values(state.entities)) {
    if (exclude.includes(c.id) || c.life.state === 'dead' || c.statuses.some((s) => s.statusId === 'banished'))
      continue;
    const t = ((c.pos.x - from.x) * dx + (c.pos.z - from.z) * dz) / len2;
    if (t <= 0 || t >= 1) continue;
    const px = from.x + dx * t;
    const pz = from.z + dz * t;
    const ox = c.pos.x - px;
    const oz = c.pos.z - pz;
    if (Math.sqrt(ox * ox + oz * oz) >= footprintRadius(c.size) - EPS) continue;
    const y = y0 + (y1 - y0) * t;
    if (y < c.pos.y - EPS || y > c.pos.y + BODY_HEIGHT + EPS) continue;
    return true;
  }
  return false;
}

const COVER_RANK: Record<CoverDegree, number> = { none: 0, half: 1, threeQuarters: 2, full: 3 };

/** Лучшее укрытие цели от точки `from`: карта (если есть), существа на линии (half) и стена клинков (threeQuarters). */
export function coverAgainst(
  state: GameState,
  map: CompiledMap | undefined,
  from: Vec3,
  target: Creature,
  exclude: EntityId[],
): CoverDegree {
  const mapCover: CoverDegree = map ? coverBetween(mapView(map, state), from, target.pos) : 'none';
  const byCreature: CoverDegree = creatureCover(state, from, target.pos, [...exclude, target.id]) ? 'half' : 'none';
  const byBlades: CoverDegree = bladeBarrierCover(state, from, target.pos) ? 'threeQuarters' : 'none';
  let best: CoverDegree = mapCover;
  if (COVER_RANK[byCreature] > COVER_RANK[best]) best = byCreature;
  if (COVER_RANK[byBlades] > COVER_RANK[best]) best = byBlades;
  return best;
}

/** Прибавка укрытия к КД и спасброскам Ловкости. */
export function coverBonus(c: CoverDegree): number {
  return c === 'half' ? 2 : c === 'threeQuarters' ? 5 : 0;
}

/** Объект карты по id. */
export function mapProp(map: CompiledMap | undefined, id: string): MapProp | undefined {
  return map?.def.props.find((p) => p.id === id);
}

// ─── Области ────────────────────────────────────────────────────────────────

export type AreaTargeting = Extract<Targeting, { type: 'area' }>;

export interface ResolvedArea {
  shape: AreaTargeting['shape'];
  origin: Vec3;
  dir?: Vec3;
  /** Метры; у эманации уже с радиусом следа источника. */
  size: number;
  width?: number;
  /** Высота начала лучей укрытия над `origin`. */
  fromHeight: number;
  /** Исключённое из области существо (источник «от себя»). */
  exclude?: EntityId;
}

/** Область действия по данным и выбору игрока (`point`, `direction`). */
export function resolveArea(
  actor: Creature,
  t: AreaTargeting,
  point: Vec3 | undefined,
  direction: Vec3 | undefined,
): ResolvedArea | undefined {
  const size = toMeters(t.size);
  const width = t.width ? toMeters(t.width) : undefined;
  if (t.origin === 'point') {
    if (!point) return undefined;
    let dir = direction;
    if (!dir && (t.shape === 'line' || t.shape === 'cone')) {
      const dx = point.x - actor.pos.x;
      const dz = point.z - actor.pos.z;
      const len = Math.sqrt(dx * dx + dz * dz);
      if (t.shape === 'line') {
        dir = len > EPS ? { x: -dz / len, y: 0, z: dx / len } : { x: 1, y: 0, z: 0 };
      } else {
        dir = len > EPS ? { x: dx / len, y: 0, z: dz / len } : { x: 0, y: 0, z: 1 };
      }
    }
    return {
      shape: t.shape,
      origin: { ...point },
      ...(dir ? { dir } : {}),
      size,
      ...(width !== undefined ? { width } : {}),
      fromHeight: TARGET_CENTER_HEIGHT,
    };
  }
  // «от себя»: конус/линия — из центра тела, направление — к точке или явное; эманация — от края следа.
  const center = { x: actor.pos.x, y: actor.pos.y + TARGET_CENTER_HEIGHT, z: actor.pos.z };
  let dir = direction;
  if (!dir && point) {
    dir = {
      x: point.x - actor.pos.x,
      y: point.y + TARGET_CENTER_HEIGHT - center.y,
      z: point.z - actor.pos.z,
    };
  }
  // Направление обязательно для конуса/линии/куба (`validateAction`); запасное — +Z (без sin/cos: детерминизм движков).
  if (!dir) dir = { x: 0, y: 0, z: 1 };
  if (t.shape === 'emanation' || t.shape === 'sphere') {
    return {
      shape: t.shape,
      origin: center,
      size: size + footprintRadius(actor.size),
      fromHeight: 0,
      exclude: actor.id,
    };
  }
  return {
    shape: t.shape,
    origin: center,
    dir,
    size,
    ...(width !== undefined ? { width } : {}),
    fromHeight: 0,
    exclude: actor.id,
  };
}

/** 8 направлений окружности следа (точные константы вместо sin/cos — одинаково во всех движках JS). */
const S = Math.SQRT1_2;
const RING_DIRS: readonly (readonly [number, number])[] = [
  [0, 1],
  [S, S],
  [1, 0],
  [S, -S],
  [0, -1],
  [-S, -S],
  [-1, 0],
  [-S, S],
];
const HEIGHTS = [0.1, TARGET_CENTER_HEIGHT, 1.6];

/** Задета ли область любая часть пространства существа. */
export function creatureInArea(c: Creature, a: ResolvedArea): boolean {
  if (a.shape === 'sphere' || a.shape === 'emanation') {
    // Сфера: расстояние от края следа до центра (с учётом высоты до ближайшей точки тела).
    const top = c.pos.y + BODY_HEIGHT;
    const y = Math.min(Math.max(a.origin.y, c.pos.y), top);
    return distanceToPoint({ pos: { ...c.pos, y }, size: c.size }, a.origin) <= a.size + EPS;
  }
  const r = footprintRadius(c.size);
  for (const h of HEIGHTS) {
    const y = c.pos.y + h;
    if (inArea(a.shape, a.origin, a.dir, a.size, a.width, { x: c.pos.x, y, z: c.pos.z })) return true;
    for (const [dx, dz] of RING_DIRS) {
      const p = { x: c.pos.x + r * dx, y, z: c.pos.z + r * dz };
      if (inArea(a.shape, a.origin, a.dir, a.size, a.width, p)) return true;
    }
  }
  return false;
}

/** Точка в области (объекты карты, поверхности). */
export function pointInArea(p: Vec3, a: ResolvedArea): boolean {
  if (a.shape === 'sphere' || a.shape === 'emanation') {
    const dx = p.x - a.origin.x;
    const dz = p.z - a.origin.z;
    const dy = p.y - a.origin.y;
    // объекты и поверхности стоят на земле: высота центра — не дальше размера области
    return Math.sqrt(dx * dx + dz * dz) <= a.size + EPS && Math.abs(dy) <= a.size + EPS;
  }
  return HEIGHTS.some((h) => inArea(a.shape, a.origin, a.dir, a.size, a.width, { ...p, y: p.y + h }));
}

/** Круг поверхности задевает область (центр или 8 точек окружности). */
export function circleInArea(center: Vec3, radius: number, a: ResolvedArea): boolean {
  if (a.shape === 'sphere' || a.shape === 'emanation') {
    return flatDistance(center, a.origin) <= a.size + radius + EPS && Math.abs(center.y - a.origin.y) <= a.size + 1;
  }
  if (pointInArea(center, a)) return true;
  for (const [dx, dz] of RING_DIRS) {
    if (pointInArea({ x: center.x + radius * dx, y: center.y, z: center.z + radius * dz }, a)) {
      return true;
    }
  }
  return false;
}

/** Существа в области в порядке id (детерминированно), без полного укрытия от происхождения. */
export function creaturesInArea(
  state: GameState,
  map: CompiledMap | undefined,
  a: ResolvedArea,
  opts?: { excludeNeutral?: boolean; content?: ContentBundle; sourceId?: EntityId },
): EntityId[] {
  const view = map ? mapView(map, state) : undefined;
  const content = opts?.content;
  const caster = opts?.sourceId ?? a.exclude;
  const casterEntity = caster !== undefined ? state.entities[caster] : undefined;
  const casterEnclosed =
    casterEntity !== undefined &&
    (content
      ? isEnclosedSphere(state, casterEntity, content)
      : casterEntity.statuses.some((s) => s.statusId === 'resilientSphere'));
  return Object.values(state.entities)
    .filter((c) => {
      if (c.fled || c.life.state === 'dead' || c.id === a.exclude) return false;
      if (opts?.excludeNeutral && c.faction === 'neutral') return false;
      if (content && wallBlocks(state, content, a.origin, c.pos, 'blocksProjectiles')) return false;
      const banished = content ? isBanished(state, c, content) : c.statuses.some((s) => s.statusId === 'banished');
      if (banished) return false;
      const enclosed = content
        ? isEnclosedSphere(state, c, content)
        : c.statuses.some((s) => s.statusId === 'resilientSphere');
      if (casterEnclosed && c.id !== caster) return false;
      if (enclosed && c.id !== caster) {
        const originOutside = caster !== undefined || flatDistance(a.origin, c.pos) > footprintRadius(c.size) + EPS;
        if (originOutside) return false;
      }
      return creatureInArea(c, a);
    })
    .filter((c) => !view || hasLineOfSight(view, a.origin, c.pos, { fromHeight: a.fromHeight }))
    .map((c) => c.id)
    .sort();
}

/** Есть ли рядом (в 1,5 м) враг атакующего, который его видит и не недееспособен (дальняя атака в ближнем бою). */
export function hostileAdjacent(
  state: GameState,
  c: Creature,
  canSee: (watcher: Creature) => boolean,
  incapacitated: (x: Creature) => boolean,
): boolean {
  return Object.values(state.entities).some(
    (x) =>
      x.id !== c.id &&
      x.life.state === 'alive' &&
      !x.statuses.some((s) => s.statusId === 'banished') &&
      relationOf(c, x) === 'enemy' &&
      creatureDistance(c, x) <= BASE_REACH + EPS &&
      !incapacitated(x) &&
      canSee(x),
  );
}
