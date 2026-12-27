/**
 * Проверка автообнаружения скрытых существ (`hidden`) при движении и повороте врагов,
 * а также активный поиск (`search`).
 */
import { activeStatusIds, obscured, relationOf } from '../conditions/predicates';
import { checkBonus } from '../queries/save';
import { flatDistance } from '../spatial/footprint';
import { hasLineOfSight } from '../spatial/los';
import {
  facingBetween,
  isMagicallyUnseenBy,
  isPointInVisionCone,
  VISION_CONE_HALF_ANGLE,
  visionRangeOf,
} from '../spatial/vision';
import { removeStatuses } from '../statuses/apply';
import type { ContentBundle } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { EPS } from './targets';

/** Дистанция мгновенного обнаружения в конусе обзора (м) — «прямо перед носом». */
export const INSTANT_REVEAL_DISTANCE = 2.5;

/** Шаг выборки отрезка движения при проверке попадания в чужой конус обзора (м). */
const PATH_VISION_STEP = 0.5;

/** Сохранённый результат броска Скрытности статуса `hidden` (по умолчанию 10). */
export function stealthRollOf(c: Creature): number {
  const inst = c.statuses.find((s) => s.statusId === 'hidden');
  const raw = inst?.params?.stealthRoll;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 10;
}

/** Пассивная Внимательность существа (`10 + skillBonus(perception)`). */
export function passivePerceptionOf(state: GameState, who: EntityId, content: ContentBundle): number {
  return 10 + checkBonus(state, who, content, 'wis', 'perception');
}

/**
 * Проверяет, замечает ли `observer` скрытого врага `target` в точке `atPos`.
 * Если замечает — немедленно снимает `hidden` (`statusRemoved`) и возвращает `true`.
 */
export function checkStealthPair(
  draft: GameState,
  observer: Creature,
  target: Creature,
  atPos: Vec3,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
): boolean {
  if (observer.id === target.id || observer.life.state !== 'alive' || observer.fled) return false;
  if (target.life.state !== 'alive' || target.fled) return false;
  if (relationOf(observer, target) !== 'enemy') return false;
  if (!activeStatusIds(target, content).has('hidden')) return false;

  const range = visionRangeOf(observer, content, draft);
  const dist = flatDistance(observer.pos, atPos);
  if (range <= 0 || dist > range + EPS) return false;
  if (isMagicallyUnseenBy(draft, observer, target, atPos, content)) return false;
  if (!isPointInVisionCone(map, observer, atPos, range, VISION_CONE_HALF_ANGLE, { state: draft, content })) {
    return false;
  }

  if (dist < INSTANT_REVEAL_DISTANCE) {
    removeStatuses(draft, target.id, 'hidden', content, out);
    return true;
  }

  const stealth = stealthRollOf(target);
  const passive = passivePerceptionOf(draft, observer.id, content);
  if (stealth <= passive) {
    removeStatuses(draft, target.id, 'hidden', content, out);
    return true;
  }
  return false;
}

/**
 * Проверяет, обнаруживают ли живые враги скрытого `actorId` вдоль пути `path` (или в текущей точке).
 * Возвращает `true`, если `hidden` снят.
 */
export function checkStealthReveal(
  draft: GameState,
  actorId: EntityId,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
  path?: readonly Vec3[],
): boolean {
  const actor = draft.entities[actorId];
  if (actor?.life.state !== 'alive' || actor.fled) return false;
  if (!activeStatusIds(actor, content).has('hidden')) return false;

  const samples: Vec3[] = [];
  if (path && path.length >= 2) {
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i] as Vec3;
      const b = path[i + 1] as Vec3;
      const len = flatDistance(a, b);
      const n = Math.max(1, Math.ceil(len / PATH_VISION_STEP));
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        samples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
      }
    }
  } else {
    samples.push(actor.pos);
  }

  const observers = Object.values(draft.entities)
    .filter((e) => e.id !== actor.id && e.life.state === 'alive' && !e.fled && relationOf(e, actor) === 'enemy')
    .sort((a, b) => (a.id < b.id ? -1 : 1));

  for (const pt of samples) {
    for (const obs of observers) {
      if (checkStealthPair(draft, obs, actor, pt, content, map, out)) return true;
    }
  }
  return false;
}

/**
 * Проверяет, раскрывает ли двинувшийся или повернувшийся `observerId` своим конусом обзора
 * каких-либо скрытых врагов на открытом месте. Возвращает список раскрытых `EntityId`.
 */
export function checkStealthRevealByObserver(
  draft: GameState,
  observerId: EntityId,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
): EntityId[] {
  const observer = draft.entities[observerId];
  if (observer?.life.state !== 'alive' || observer.fled) return [];
  if (visionRangeOf(observer, content, draft) <= 0) return [];

  const revealed: EntityId[] = [];
  const targets = Object.values(draft.entities)
    .filter(
      (e) =>
        e.id !== observer.id &&
        e.life.state === 'alive' &&
        !e.fled &&
        relationOf(observer, e) === 'enemy' &&
        activeStatusIds(e, content).has('hidden'),
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1));

  for (const t of targets) {
    if (checkStealthPair(draft, observer, t, t.pos, content, map, out)) revealed.push(t.id);
  }
  return revealed;
}

/**
 * Активный поиск (`search`): после броска Внимательности ищет всех скрытых врагов вокруг
 * в пределах дальности зрения (обзор на 360° при осмотре) и раскрывает тех, чей `stealthRoll <= rollTotal`.
 */
export function revealBySearch(
  draft: GameState,
  searcherId: EntityId,
  rollTotal: number,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
): EntityId[] {
  const searcher = draft.entities[searcherId];
  if (searcher?.life.state !== 'alive' || searcher.fled) return [];
  const range = visionRangeOf(searcher, content, draft);
  if (range <= 0) return [];

  const revealed: EntityId[] = [];
  const targets = Object.values(draft.entities)
    .filter(
      (e) =>
        e.id !== searcher.id &&
        e.life.state === 'alive' &&
        !e.fled &&
        relationOf(searcher, e) === 'enemy' &&
        activeStatusIds(e, content).has('hidden'),
    )
    .sort((a, b) => flatDistance(searcher.pos, a.pos) - flatDistance(searcher.pos, b.pos) || (a.id < b.id ? -1 : 1));

  for (const t of targets) {
    const dist = flatDistance(searcher.pos, t.pos);
    if (dist > range + EPS) continue;
    if (obscured(draft, content, searcher, t.pos, dist)) continue;
    if (isMagicallyUnseenBy(draft, searcher, t, t.pos, content)) continue;
    if (map && !hasLineOfSight(map, searcher.pos, t.pos)) continue;
    if (rollTotal >= stealthRollOf(t)) {
      removeStatuses(draft, t.id, 'hidden', content, out);
      revealed.push(t.id);
    }
  }
  const first = revealed[0] ? draft.entities[revealed[0]] : undefined;
  if (first) {
    const f = facingBetween(searcher.pos, first.pos);
    if (f !== undefined) searcher.facing = f;
  }
  return revealed;
}
