/**
 * Конусы обзора и тактическая скрытность (BG3-стиль, D&D 2024).
 *
 * Чистая детерминированная геометрия на полиномиальных приближениях без трансцендентных функций
 * (полная побитовая идентичность между JS-движками — см. `engineIndependence.test.ts`).
 *
 * Ориентация `facing` (радианы вокруг Y): `0 → +Z`, `π/2 → +X`, `π → −Z`, `−π/2 → −X`.
 */
import { absentFromMap, suppressed } from '../combat/antimagic';
import { activeStatusIds, obscured, relationOf } from '../conditions/predicates';
import { abilityMod, toMeters } from '../math/abilities';
import { collectModifiers } from '../modifiers/collect';
import { creaturePb, templateOf } from '../queries/creature';
import type { ContentBundle } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { creatureDistance, flatDistance } from './footprint';
import { groundHeightAt } from './height';
import { blockerSet, EYE_HEIGHT, hasLineOfSight, segmentCoverRank, TARGET_CENTER_HEIGHT } from './los';

/** Полный угол конуса обзора (110° = ±55° от `facing`). */
export const VISION_CONE_ANGLE = (110 * Math.PI) / 180;
/** Полуугол конуса обзора (55°). */
export const VISION_CONE_HALF_ANGLE = VISION_CONE_ANGLE / 2;
/** Базовая дальность обзора (м). */
export const DEFAULT_VISION_RANGE = 12;
/** Увеличенная дальность обзора для лучников, разведчиков и существ с высокой внимательностью (м). */
export const EXTENDED_VISION_RANGE = 15;

const EPS = 1e-6;
const RAY_EPS = 1e-12;
const TWO_PI = 2 * Math.PI;
const HALF_PI = Math.PI / 2;

// ─── Детерминированная тригонометрия (IEEE-754 без трансцендентных Math.*) ────

/**
 * Детерминированные `[sin(a), cos(a)]` через приведение диапазона к `[-π/2, π/2]` и ряд Тейлора
 * до 15-й степени (точность < 1e-14, одинаково до бита на всех JS-движках).
 */
export function detSinCos(rad: number): readonly [number, number] {
  let a = rad % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  else if (a < -Math.PI) a += TWO_PI;

  let cosSign = 1;
  if (a > HALF_PI) {
    a = Math.PI - a;
    cosSign = -1;
  } else if (a < -HALF_PI) {
    a = -Math.PI - a;
    cosSign = -1;
  }

  const x2 = a * a;
  // sin(a) = a * (1 - x^2/6 + x^4/120 - x^6/5040 + x^8/362880 - x^10/39916800 + x^12/6227020800 - x^14/1307674368000)
  const sinA =
    a *
    (1 +
      x2 *
        (-1 / 6 +
          x2 *
            (1 / 120 +
              x2 *
                (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800 + x2 * (1 / 6227020800 - x2 / 1307674368000)))))));
  // cos(a) = 1 - x^2/2 + x^4/24 - x^6/720 + x^8/40320 - x^10/3628800 + x^12/479001600 - x^14/87178291200
  const cosA =
    cosSign *
    (1 +
      x2 *
        (-1 / 2 +
          x2 *
            (1 / 24 +
              x2 * (-1 / 720 + x2 * (1 / 40320 + x2 * (-1 / 3628800 + x2 * (1 / 479001600 - x2 / 87178291200)))))));
  return [sinA, cosA];
}

/** `atan(u)` для `u ∈ [0, 1]` через двойную формулу половинного угла + ряд Тейлора (точность < 1e-14). */
function detAtanUnit(u: number): number {
  const u1 = u / (1 + Math.sqrt(1 + u * u));
  const u2 = u1 / (1 + Math.sqrt(1 + u1 * u1));
  const t2 = u2 * u2;
  const poly =
    u2 * (1 + t2 * (-1 / 3 + t2 * (1 / 5 + t2 * (-1 / 7 + t2 * (1 / 9 + t2 * (-1 / 11 + t2 * (1 / 13 - t2 / 15)))))));
  return 4 * poly;
}

/** Детерминированный `atan2(x, z)` в конвенции `facing` (`0 → +Z`, `π/2 → +X`, `π → −Z`, `−π/2 → −X`). */
export function detAtan2(x: number, z: number): number {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax <= RAY_EPS && az <= RAY_EPS) return 0;
  const base = ax <= az ? detAtanUnit(ax / az) : HALF_PI - detAtanUnit(az / ax);
  const angle = z < 0 ? Math.PI - base : base;
  return x < 0 ? -angle : angle;
}

/** Направление взгляда `facing` (радианы) из `from` в `to` в плоскости XZ; `undefined`, если точки совпадают. */
export function facingBetween(from: Vec3, to: Vec3): number | undefined {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (dx * dx + dz * dz <= EPS * EPS) return undefined;
  return detAtan2(dx, dz);
}

// ─── Дальность и чувства ──────────────────────────────────────────────────────

function senseRange(state: GameState, c: Creature, content: ContentBundle, sense: 'blindsight' | 'truesight'): number {
  let best = 0;
  for (const s of templateOf(c, content)?.senses ?? []) if (s.sense === sense) best = Math.max(best, toMeters(s.range));
  for (const { mod } of collectModifiers(state, c.id, content, { unconditionalOnly: true })) {
    if (mod.m === 'sense' && mod.sense === sense) best = Math.max(best, toMeters(mod.range));
  }
  return best;
}

/** Подсвечена ли цель (`faerieFire` или тег `illuminated`). */
export function isRevealedByLight(state: GameState, target: Creature, content: ContentBundle): boolean {
  if (activeStatusIds(target, content, state).has('faerieFire')) return true;
  return collectModifiers(state, target.id, content, { unconditionalOnly: true }).some(
    (a) => a.mod.m === 'tag' && a.mod.tags.includes('illuminated'),
  );
}

/**
 * Может ли `observer` обнаружить `target` сквозь невидимость/скрытность особыми чувствами (`blindsight`/`truesight`)
 * или подсветкой цели (`faerieFire`/`illuminated`).
 */
export function canSeeThroughHidden(
  state: GameState,
  content: ContentBundle,
  observer: Creature,
  target: Creature,
  atPos?: Vec3,
): boolean {
  if (isRevealedByLight(state, target, content)) return true;
  const d = atPos ? creatureDistance(observer, { pos: atPos, size: target.size }) : creatureDistance(observer, target);
  const blind = senseRange(state, observer, content, 'blindsight');
  if (blind > 0 && d <= blind + EPS) return true;
  const trueSight = senseRange(state, observer, content, 'truesight');
  return trueSight > 0 && d <= trueSight + EPS;
}

/** Есть ли на `target` отдельная магическая невидимость (`invisible`, не только подразумеваемая из `hidden`). */
export function isMagicallyUnseenBy(
  state: GameState,
  observer: Creature,
  target: Creature,
  atPos: Vec3,
  content: ContentBundle,
): boolean {
  const hasExplicitInvisible = target.statuses.some(
    (s) =>
      s.statusId !== 'hidden' &&
      !suppressed(state, target, s, content) &&
      (s.statusId === 'invisible' || content.statuses[s.statusId]?.implies?.includes('invisible')),
  );
  if (!hasExplicitInvisible) return false;
  return !canSeeThroughHidden(state, content, observer, target, atPos);
}

const KEEN_EYE_RE = /archer|scout|ranger|sniper|marksman/i;

/**
 * Дальность конуса обзора существа (м):
 * - `0`, если мертво / без сознания / недееспособно / ослеплено / сбежало;
 * - `15 м` для лучников, разведчиков и существ с высокой Внимательностью (бонус ≥ +4);
 * - `12 м` по умолчанию.
 */
export function visionRangeOf(c: Creature, content: ContentBundle, state?: GameState): number {
  if (c.life.state !== 'alive' || c.fled || (state && absentFromMap(state, c))) return 0;
  const statuses = activeStatusIds(c, content, state);
  if (statuses.has('blinded') || statuses.has('unconscious') || statuses.has('incapacitated')) return 0;

  const tpl = templateOf(c, content);
  const percRank = c.proficiencies.skills.perception ?? 0;
  const percBonus = abilityMod(c.abilities.wis) + percRank * creaturePb(c, content);
  if (percBonus >= 4) return EXTENDED_VISION_RANGE;

  if (
    KEEN_EYE_RE.test(c.templateId) ||
    c.actions.includes('multiattackRanged') ||
    tpl?.actions?.includes('multiattackRanged') ||
    (c.equipment.ranged !== undefined && c.equipment.mainHand === undefined)
  ) {
    return EXTENDED_VISION_RANGE;
  }

  return DEFAULT_VISION_RANGE;
}

// ─── 2D Raycast и полигон конуса обзора ──────────────────────────────────────

/** Ближайшее пересечение 2D-луча `(ox, oz) + t * (dx, dz)` с непрозрачными блокерами (`full` и `threeQuarters`). */
function castVisionRay(
  map: CompiledMap,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dz: number,
  range: number,
): { dist: number; hit: boolean } {
  const eyeY = oy + EYE_HEIGHT;
  const torsoY = oy + TARGET_CENTER_HEIGHT;
  const ix = Math.abs(dx) > RAY_EPS ? 1 / dx : 0;
  const iz = Math.abs(dz) > RAY_EPS ? 1 / dz : 0;
  let best = range;
  let hit = false;

  for (const b of map.blockers) {
    if (b.cover === 'half') continue;
    // Отбрасываем полы/платформы ниже взгляда и потолки выше уровня глаз.
    if (b.max.y <= torsoY || b.min.y >= eyeY) continue;

    let t0 = 0;
    let t1 = best;

    if (ix === 0) {
      if (ox <= b.min.x || ox >= b.max.x) continue;
    } else {
      let a = (b.min.x - ox) * ix;
      let c = (b.max.x - ox) * ix;
      if (a > c) {
        const tmp = a;
        a = c;
        c = tmp;
      }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t1 - t0 <= 1e-7) continue;
    }

    if (iz === 0) {
      if (oz <= b.min.z || oz >= b.max.z) continue;
    } else {
      let a = (b.min.z - oz) * iz;
      let c = (b.max.z - oz) * iz;
      if (a > c) {
        const tmp = a;
        a = c;
        c = tmp;
      }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t1 - t0 <= 1e-7) continue;
    }

    if (t1 <= 1e-4) continue;
    const d = t0 > 1e-4 ? t0 : 0;
    if (d < best) {
      best = d;
      hit = true;
    }
  }
  return { dist: best, hit };
}

function sampleConeGroundY(
  map: CompiledMap,
  originY: number,
  px: number,
  pz: number,
  dx: number,
  dz: number,
  hit: boolean,
): number {
  // При попадании в грань стены/колонны отступаем чуть назад, чтобы не брать высоту верха стены (3 м).
  const sx = hit ? px - dx * 0.06 : px;
  const sz = hit ? pz - dz * 0.06 : pz;
  const y = groundHeightAt(map, sx, sz);
  if (!Number.isFinite(y) || y > originY + 1.4 || y < originY - 4) return originY;
  return y;
}

/**
 * Вычисляет полигон конуса обзора (веер `[origin, p0, p1, ..., p_rays]`) с 2D raycast по `map.blockers`
 * (`full` и `threeQuarters`), создавая настоящие тени за стенами, колоннами и крупными укрытиями.
 */
export function computeVisionConePolygon(
  map: CompiledMap,
  origin: Vec3,
  facing: number,
  range: number,
  halfAngle: number = VISION_CONE_HALF_ANGLE,
  rays = 28,
): Vec3[] {
  if (range <= 0 || halfAngle <= 0 || rays < 2) return [];
  const count = Math.max(2, Math.floor(rays));
  const points: Vec3[] = [{ x: origin.x, y: origin.y, z: origin.z }];
  const start = facing - halfAngle;
  const step = (2 * halfAngle) / count;

  for (let i = 0; i <= count; i++) {
    const angle = start + step * i;
    const [dx, dz] = detSinCos(angle);
    const { dist, hit } = castVisionRay(map, origin.x, origin.y, origin.z, dx, dz, range);
    const px = origin.x + dx * dist;
    const pz = origin.z + dz * dist;
    const py = sampleConeGroundY(map, origin.y, px, pz, dx, dz, hit);
    points.push({ x: px, y: py, z: pz });
  }
  return points;
}

/**
 * Точная проверка, видит ли `observer` точку `point` в своём конусе обзора:
 * - в пределах дальности `range`;
 * - внутри угла `±halfAngle` от `observer.facing`;
 * - не заслонено полным или `threeQuarters` укрытием / стеной (`hasLineOfSight` + луч без блокера ранга ≥ 2);
 * - не затемнено облаком вроде `Fog Cloud` (`obscured`, если передан `ctx`).
 */
export function isPointInVisionCone(
  map: CompiledMap | undefined,
  observer: Pick<Creature, 'pos' | 'facing' | 'size'> | Creature,
  point: Vec3,
  range: number,
  halfAngle: number = VISION_CONE_HALF_ANGLE,
  ctx?: { state?: GameState; content?: ContentBundle },
): boolean {
  if (range <= 0 || halfAngle <= 0) return false;
  const dx = point.x - observer.pos.x;
  const dy = point.y - observer.pos.y;
  const dz = point.z - observer.pos.z;
  const dist2d = Math.sqrt(dx * dx + dz * dz);
  const dist3d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist2d > range + EPS || dist3d > range + EPS) return false;

  if (dist2d > EPS) {
    const [fx, fz] = detSinCos(observer.facing);
    const dot = (dx * fx + dz * fz) / dist2d;
    const [, cosHalf] = detSinCos(halfAngle);
    if (dot < cosHalf - EPS) return false;
  }

  if (ctx?.state && ctx.content && 'id' in observer) {
    if (obscured(ctx.state, ctx.content, observer, point, dist2d)) return false;
  }

  if (map) {
    if (!hasLineOfSight(map, observer.pos, point)) return false;
    const rank = segmentCoverRank(
      blockerSet(map),
      observer.pos.x,
      observer.pos.y + EYE_HEIGHT,
      observer.pos.z,
      point.x,
      point.y + TARGET_CENTER_HEIGHT,
      point.z,
      2,
    );
    if (rank >= 2) return false;
  }

  return true;
}

/**
 * Список id живых врагов, в чьём конусе обзора находится `actorId` (в точке `atPos ?? actor.pos`),
 * отсортированный детерминированно. Учитывает `Fog Cloud` (`obscured`) и магическую невидимость.
 */
export function observedByEnemies(
  state: GameState,
  actorId: EntityId,
  content: ContentBundle,
  map: CompiledMap | undefined,
  atPos?: Vec3,
): EntityId[] {
  const actor = state.entities[actorId];
  if (!actor) return [];
  const pos = atPos ?? actor.pos;
  const observers: EntityId[] = [];

  for (const enemy of Object.values(state.entities)) {
    if (enemy.id === actor.id || enemy.life.state !== 'alive' || enemy.fled) continue;
    if (relationOf(actor, enemy) !== 'enemy') continue;
    const range = visionRangeOf(enemy, content, state);
    if (range <= 0) continue;
    if (isMagicallyUnseenBy(state, enemy, actor, pos, content)) continue;
    if (isPointInVisionCone(map, enemy, pos, range, VISION_CONE_HALF_ANGLE, { state, content })) {
      observers.push(enemy.id);
    }
  }
  return observers.sort();
}

/** Удобная обёртка расстояния по XZ (переиспользуется в проверках обнаружения). */
export { flatDistance };
