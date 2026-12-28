/**
 * Перемещение своим ходом и атаки по возможности (`02_combat.md` §6.4, SRD 5.2.1 «Opportunity Attacks»).
 *
 * - Провоцирует выход из досягаемости врага, который видит движущегося, не недееспособен, может реагировать и
 *   имеет реакцию окна `leftReach`. Досягаемость — от края до края (`creatureDistance`), с оружием Reach — 3 м.
 *   Каждый провоцирует не больше раза за перемещение (первый выход); вошёл и вышел — тоже выход.
 * - Не провоцируют: Disengage (статус `disengaged`), принудительное перемещение и телепорт (эффект `move`), движение
 *   вне боя. Прыжок (`move` с `provokes`) проверяется по прямой — `provokeAlong`.
 * - Конвейер движения: путь режется в точках выхода из досягаемости и входа в поверхности (по порядку вдоль пути);
 *   до каждой точки — событие `moved`, затем окно `leftReach` (реагирующий — `ctx.candidates`) или `onEnter`
 *   поверхности. Если движущийся упал, умер или сдвинут — движение кончается.
 * - Стоимость: `pathCost` карты с трудной местностью (A3: A* её не учитывает) — клетки карты и поверхности с
 *   `difficultTerrain`; без карты — длина по горизонтали (трудные поверхности — ×2). Списывается из
 *   `turn.movementLeft`, если это ход движущегося.
 */

import { syncControl } from '../combat/antimagic';
import { auraMatchesRecipient, collectActiveAuras, pulseAuras } from '../combat/auras';
import { breakMentalPrison } from '../combat/curses6';
import { dragFactor, dragPath, heldBy, releaseGrapples } from '../combat/grapple';
import { pulseGuardians } from '../combat/guardians';
import { hazardEntries, runHazard, syncVoidBlindness, touchesHazard } from '../combat/hazards';
import { checkTimeStopMove, interruptTimeStop } from '../combat/timeStop';
import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds, relationOf } from '../conditions/predicates';
import { emit } from '../events/emit';
import {
  collectModifiers,
  hasDazedActionCap,
  hasDirectTag,
  hasFreedomOfMovement,
  isBanished,
  isEnclosedSphere,
} from '../modifiers/collect';
import { speedOf, standUpCost } from '../queries/speed';
import { isDifficultTerrain } from '../spatial/compileMap';
import { creatureDistance, flatDistance, footprintRadius } from '../spatial/footprint';
import { pathCost } from '../spatial/nav';
import { facingBetween } from '../spatial/vision';
import { wallBlocks } from '../spatial/walls';
import { removeStatuses } from '../statuses/apply';
import type { CondResult, ContentBundle } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { updateBlinkSteps } from './apex';
import { reactionsOf } from './economy';
import type { MoveSpec, Session } from './session';
import { checkStealthReveal, checkStealthRevealByObserver } from './stealth';
import { EPS, lineOfSightFn, reachOf } from './targets';
import { openWindowIn } from './windows';

/** Шаг выборки пути (м). */
const STEP = 0.05;

function len2d(a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Путь с текущей позицией в начале. */
export function normalizePath(c: Creature, path: Vec3[]): Vec3[] {
  const first = path[0];
  if (first && flatDistance(first, c.pos) < EPS && Math.abs(first.y - c.pos.y) < 0.5)
    return [{ ...c.pos }, ...path.slice(1)];
  return [{ ...c.pos }, ...path];
}

function pathLength(path: Vec3[]): number {
  let s = 0;
  for (let i = 0; i + 1 < path.length; i++) s += len2d(path[i] as Vec3, path[i + 1] as Vec3);
  return s;
}

/** Точки ломаной между пройденными (по горизонтали) `s0` и `s1` метрами. */
export function slicePath(path: Vec3[], s0: number, s1: number): Vec3[] {
  const out: Vec3[] = [];
  let s = 0;
  const at = (a: Vec3, b: Vec3, t: number): Vec3 => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  });
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3;
    const b = path[i + 1] as Vec3;
    const l = len2d(a, b);
    const e = s + l;
    if (e + EPS >= s0 && s - EPS <= s1 && l > 0) {
      const t0 = Math.max(0, (s0 - s) / l);
      const t1 = Math.min(1, (s1 - s) / l);
      if (out.length === 0) out.push(at(a, b, t0));
      if (t1 > t0) out.push(at(a, b, t1));
    }
    s = e;
  }
  if (out.length === 0 && path[0]) out.push({ ...path[0] });
  return out;
}

/**
 * Может ли `r` провоцироваться движением `c`: враг, видит, может реагировать, есть реакция `leftReach` с политикой не
 * `off`.
 */
function canProvoke(
  state: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  r: Creature,
  c: Creature,
): boolean {
  if (r.id === c.id || r.life.state !== 'alive' || relationOf(r, c) !== 'enemy') return false;
  if (isBanished(state, r, content) || isBanished(state, c, content)) return false;
  if (isEnclosedSphere(state, r, content) || isEnclosedSphere(state, c, content)) return false;
  const conditions = activeStatusIds(r, content, state);
  if (conditions.has('incapacitated') || conditions.has('staggeringBlow')) return false;
  const reacts = reactionsOf(state, r, content).some((id) => {
    const def = content.reactions[id];
    return def?.window === 'leftReach' && (r.reactionPolicy[id] ?? def.prompt) !== 'off';
  });
  if (!reacts) return false;
  const los = lineOfSightFn(state, map);
  const roles = { self: r.id, target: c.id };
  const ectx = { state, content, roles, ...(los ? { lineOfSight: los } : {}) };
  return (
    evaluateCondition({ p: 'canReact', who: 'self' }, ectx, 'fast').ok &&
    evaluateCondition({ p: 'canSee', who: 'self', target: 'target' }, ectx, 'fast').ok
  );
}

interface Provocation {
  s: number;
  at: Vec3;
  by: EntityId;
}

function provocations(
  state: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  mover: EntityId,
  rawPath: Vec3[],
): Provocation[] {
  const c = state.entities[mover];
  if (!c || !state.combat || c.life.state !== 'alive') return [];
  if (activeStatusIds(c, content).has('disengaged')) return [];
  const path = normalizePath(c, rawPath);
  const out: Provocation[] = [];
  for (const r of Object.values(state.entities).sort((x, y) => (x.id < y.id ? -1 : 1))) {
    if (!canProvoke(state, content, map, r, c)) continue;
    const reach = reachOf(state, r, content);
    const inReach = (p: Vec3) => creatureDistance({ pos: p, size: c.size }, r) <= reach + EPS;
    let inside = inReach(path[0] as Vec3);
    let last = path[0] as Vec3;
    let s = 0;
    let found: Provocation | undefined;
    for (let i = 0; i + 1 < path.length && !found; i++) {
      const a = path[i] as Vec3;
      const b = path[i + 1] as Vec3;
      const l = len2d(a, b);
      const n = Math.max(1, Math.ceil(l / STEP));
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        const now = inReach(p);
        if (inside && !now) {
          found = { s: s + l * ((k - 1) / n), at: last, by: r.id };
          break;
        }
        inside = now;
        last = p;
      }
      s += l;
    }
    if (found) out.push(found);
  }
  return out.sort((x, y) => x.s - y.s || (x.by < y.by ? -1 : 1));
}

/**
 * Кто и где атакует движущегося по возможности на пути `path` (точки — по порядку; первая — текущая позиция или
 * следующая точка). Для предпросмотра пути и конвейера движения. Вне боя и после Disengage — пусто.
 */
export function leavingReachProvokes(
  state: GameState,
  mover: EntityId,
  path: Vec3[],
  content: ContentBundle,
  map?: CompiledMap,
): { at: Vec3; by: EntityId }[] {
  return provocations(state, content, map, mover, path).map(({ at, by }) => ({ at: { ...at }, by }));
}

/** Стоимость пути в метрах движения (трудная местность карты, поверхностей и модификаторов `movementCost`). */
function terrainCost(
  state: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  who: EntityId,
  path: Vec3[],
): number {
  const c = state.entities[who];
  if (!c || path.length < 2) return 0;
  const ignoreDifficult =
    hasFreedomOfMovement(state, c, content) ||
    hasDirectTag(state, c, content, 'ignoreDifficultTerrain') ||
    (c.features.includes('acrobaticMovement') &&
      collectModifiers(state, who, content, { skipAuras: true }).some(
        ({ mod }) => mod.m === 'tag' && mod.tags.includes('ignoreDifficultTerrain'),
      ));
  const difficultHazard = (p: Vec3) =>
    !ignoreDifficult &&
    state.hazards.some((h) => content.hazards[h.hazard]?.difficultTerrain && touchesHazard(c, p, h, content, state));
  // Own non-aura movementCost modifiers (e.g. direct status on mover).
  let baseCostFactor = 1;
  if (!ignoreDifficult) {
    for (const a of collectModifiers(state, who, content, { skipAuras: true })) {
      if (a.mod.m === 'movementCost' && a.mod.multiply > baseCostFactor) baseCostFactor = a.mod.multiply;
    }
  }
  // Collect dynamic auras that project `movementCost` (e.g. Conjure Minor Elementals).
  const movementAuras = ignoreDifficult
    ? []
    : Object.values(state.entities).flatMap((src) =>
        collectActiveAuras(state, src, content).filter((e) => e.aura.modifiers?.some((m) => m.m === 'movementCost')),
      );
  const costFactor = (p: Vec3): number => {
    if (ignoreDifficult) return 1;
    let k = baseCostFactor;
    for (const entry of movementAuras) {
      if (!auraMatchesRecipient(state, entry.src, c, entry.aura, content, { targetPos: p })) continue;
      for (const m of entry.aura.modifiers ?? []) {
        if (m.m === 'movementCost' && m.multiply > k) k = m.multiply;
      }
    }
    for (const h of state.hazards) {
      const hmods = content.hazards[h.hazard]?.modifiers;
      if (!hmods?.length || !touchesHazard(c, p, h, content, state)) continue;
      for (const m of hmods) {
        if (m.m === 'movementCost' && m.multiply > k) k = m.multiply;
      }
    }
    return k;
  };
  if (map)
    return pathCost(map, path, {
      difficult: ignoreDifficult ? () => false : (p) => isDifficultTerrain(map, p) || difficultHazard(p),
      ...(ignoreDifficult ? {} : { costFactor }),
    });
  let total = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3;
    const b = path[i + 1] as Vec3;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
    const k = Math.max(difficultHazard(mid) ? 2 : 1, costFactor(mid));
    total += len2d(a, b) * k;
  }
  return total;
}

/** Один подъём на весь путь, а не на каждый отрезок между окнами реакций. */
function movementPlan(
  state: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  c: Creature,
  path: Vec3[],
  drag?: string[],
) {
  const walking = terrainCost(state, content, map, c.id, path) * dragFactor(state, c, drag);
  if (walking < EPS || !activeStatusIds(c, content).has('prone')) return { cost: walking };
  const stand = standUpCost(state, c.id, content);
  if (stand !== undefined && walking + stand <= (state.combat?.turn.movementLeft ?? Infinity) + EPS)
    return { cost: walking + stand, stand };
  return { cost: walking * 2 };
}

// Check the approaching part of each segment, not only its endpoint (which can be farther
// away on the other side of the source). Re-evaluate sight along it, including around corners.
function approachesFear(state: GameState, c: Creature, path: Vec3[], content: ContentBundle, map?: CompiledMap) {
  for (const st of c.statuses) {
    const source = state.entities[st.sourceId];
    if (!source || source === c || !activeStatusIds({ ...c, statuses: [st] }, content, state).has('frightened'))
      continue;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      if (!a || !b) continue;
      const len = len2d(a, b);
      if (len <= EPS) continue;
      const until = Math.min(
        1,
        ((source.pos.x - a.x) * (b.x - a.x) + (source.pos.z - a.z) * (b.z - a.z)) / (len * len),
      );
      for (let t = 0; t < until - EPS; t += STEP / len) {
        const pos = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        const at = { ...state, entities: { ...state.entities, [c.id]: { ...c, pos } } };
        if (
          evaluateCondition(
            { p: 'canSee', who: 'self', target: 'source' },
            { state: at, content, roles: { self: c.id, source: source.id }, lineOfSight: lineOfSightFn(at, map) },
            'fast',
          ).ok
        )
          return true;
      }
    }
  }
  return false;
}

/** Полная цена пути для проверки команды, ИИ и предпросмотра. */
export function movementCost(
  state: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  who: EntityId,
  path: Vec3[],
  drag?: string[],
): number {
  const c = state.entities[who];
  for (const [i, p] of path.entries()) {
    const prev = path[i - 1];
    if (prev && wallBlocks(state, content, prev, p, 'blocksMovement', undefined, c ? footprintRadius(c.size) : 0))
      return Number.POSITIVE_INFINITY;
  }
  if (c && approachesFear(state, c, path, content, map)) return Number.POSITIVE_INFINITY;
  return c ? movementPlan(state, content, map, c, path, drag).cost : 0;
}

/** До первого шага проверяем всю стоимость: отказ не должен открывать окна реакций. */
export function validateMove(s: GameState, move: MoveSpec, content: ContentBundle, map?: CompiledMap): CondResult {
  const c = s.entities[move.actor];
  if (!c) return { ok: false, reasons: [{ code: 'noActor' }] };
  const turn = s.combat?.turn;
  if (turn && turn.actorId !== c.id) return { ok: false, reasons: [{ code: 'notYourTurn' }] };
  const need = movementCost(s, content, map, c.id, normalizePath(c, move.path), move.drag);
  if (!Number.isFinite(need)) return { ok: false, reasons: [{ code: 'notEnoughMovement' }] };
  if (turn) {
    if ((turn.actionUsed > 0 || turn.bonusUsed) && hasDazedActionCap(s, c, content))
      return { ok: false, reasons: [{ code: 'notEnoughMovement' }] };
    if (need > turn.movementLeft + EPS)
      return { ok: false, reasons: [{ code: 'notEnoughMovement', params: { need, left: turn.movementLeft } }] };
  }
  return { ok: true, reasons: [] };
}

function stillMoving(state: GameState, who: EntityId, at: Vec3): boolean {
  const c = state.entities[who];
  return !!c && c.life.state === 'alive' && flatDistance(c.pos, at) < EPS && Math.abs(c.pos.y - at.y) < EPS;
}

/** Конвейер перемещения своим ходом. МУТИРУЕТ `draft`; пауза — `PipelinePause` из окна `leftReach`. */
export function resolveMoveIn(draft: GameState, session: Session, move: MoveSpec, out: GameEvent[]): void {
  const content = session.content;
  const c = draft.entities[move.actor];
  if (c?.life.state !== 'alive') return;
  const path = normalizePath(c, move.path);
  if (approachesFear(draft, c, path, content, session.map)) return;
  const total = pathLength(path);
  const turn = draft.combat?.turn;
  let crawling = activeStatusIds(c, content).has('prone');
  if (crawling) {
    const { stand } = movementPlan(draft, content, session.map, c, path, move.drag);
    if (stand !== undefined) {
      if (turn?.actorId === c.id) turn.movementLeft = Math.max(0, turn.movementLeft - stand);
      removeStatuses(draft, c.id, 'prone', content, out);
      crawling = false;
    }
  }
  type Stop = { s: number; at: Vec3; oa?: EntityId; hazard?: string };
  const stops: Stop[] = [
    ...provocations(draft, content, session.map, c.id, path).map((p): Stop => ({ s: p.s, at: p.at, oa: p.by })),
    ...hazardEntries(draft, content, c, path).map((h): Stop => ({ s: h.s, at: h.at, hazard: h.hazard })),
  ];
  stops.sort((x, y) => x.s - y.s || (x.oa !== undefined ? -1 : 1));
  let sPrev = 0;
  let spent = 0;
  const step = (s1: number): Vec3 | undefined => {
    const seg = slicePath(path, sPrev, s1);
    const end = seg[seg.length - 1];
    sPrev = s1;
    if (!end || seg.length < 2 || pathLength(seg) < EPS) return end;
    const cost =
      terrainCost(draft, content, session.map, c.id, seg) * dragFactor(draft, c, move.drag) * (crawling ? 2 : 1);
    spent += cost;
    for (let k = seg.length - 2; k >= 0; k--) {
      const f = facingBetween(seg[k] as Vec3, end);
      if (f !== undefined) {
        c.facing = f;
        break;
      }
    }
    if (turn?.actorId === c.id && c.features.includes('charger')) {
      for (let i = 1; i < seg.length; i++) {
        const a = seg[i - 1],
          b = seg[i];
        if (!a || !b || len2d(a, b) < EPS) continue;
        const from = turn.chargeFrom;
        if (!from || len2d(from, a) + len2d(a, b) > len2d(from, b) + EPS) turn.chargeFrom = { ...a };
      }
    }
    c.pos = { ...end };
    updateBlinkSteps(c, false);
    checkTimeStopMove(draft, c.id, seg);
    syncVoidBlindness(draft, c, content, out);
    emit(draft, out, { t: 'moved', actor: c.id, path: seg.map((p) => ({ ...p })), kind: move.kind, cost });
    breakMentalPrison(draft, c.id, content, out, session.hooks());
    checkStealthReveal(draft, c.id, content, session.map, out, seg);
    checkStealthRevealByObserver(draft, c.id, content, session.map, out);
    pulseGuardians(draft, session, c.id, out, seg);
    pulseAuras(draft, session, c.id, out, seg);
    for (const id of move.drag ?? []) {
      const target = draft.entities[id];
      if (!target || !heldBy(target, c.id)) continue;
      const forced = dragPath(target, seg),
        dest = forced.at(-1);
      if (!dest) continue;
      target.pos = { ...dest };
      interruptTimeStop(draft, c.id, id);
      syncVoidBlindness(draft, target, content, out);
      emit(draft, out, { t: 'moved', actor: id, path: forced, kind: 'forced', cost: 0 });
      breakMentalPrison(draft, id, content, out, session.hooks());
      pulseGuardians(draft, session, id, out, forced);
      pulseAuras(draft, session, id, out, forced);
      for (const entry of hazardEntries(draft, content, target, forced)) {
        const hazard = draft.hazards.find((h) => h.id === entry.hazard);
        if (hazard) runHazard(draft, session, hazard, id, 'onEnter', out);
      }
    }
    releaseGrapples(draft, content, out);
    return end;
  };
  let stopped = false;
  for (const stop of stops) {
    const at = step(stop.s) ?? c.pos;
    if (stop.oa !== undefined) {
      openWindowIn(draft, session, 'leftReach', { actor: c.id, candidates: [stop.oa] }, out);
    } else if (stop.hazard !== undefined) {
      const h = draft.hazards.find((x) => x.id === stop.hazard);
      if (h) runHazard(draft, session, h, c.id, 'onEnter', out);
    }
    if (
      !stillMoving(draft, c.id, at) ||
      speedOf(draft, c.id, content) === 0 ||
      (!crawling && activeStatusIds(c, content).has('prone'))
    ) {
      stopped = true;
      break;
    }
  }
  if (!stopped) step(total);
  syncControl(draft);
  if (turn?.actorId === c.id && spent > EPS) turn.moved = true;
  if (turn && turn.actorId === c.id && draft.entities[c.id])
    turn.movementLeft = speedOf(draft, c.id, content) === 0 ? 0 : Math.max(0, turn.movementLeft - spent);
}

/**
 * Атаки по возможности на уже совершённом перемещении-эффекте с `provokes` (прыжок): существо на время окна
 * возвращается в точку выхода из досягаемости, затем — в конечную точку (если его не сдвинули); оба переноса —
 * события `moved` (`jump`, без стоимости), чтобы UI показал атаку там, где она случилась.
 */
export function provokeAlong(draft: GameState, session: Session, who: EntityId, path: Vec3[], out: GameEvent[]): void {
  const c = draft.entities[who];
  if (!c) return;
  const end = { ...c.pos };
  c.pos = { ...(path[0] ?? end) };
  const provs = provocations(draft, session.content, session.map, who, path);
  c.pos = end;
  for (const p of provs) {
    const x = draft.entities[who];
    if (x?.life.state !== 'alive') return;
    const from = { ...x.pos };
    x.pos = { ...p.at };
    emit(draft, out, { t: 'moved', actor: who, path: [from, { ...p.at }], kind: 'jump', cost: 0 });
    openWindowIn(draft, session, 'leftReach', { actor: who, candidates: [p.by] }, out);
    const y = draft.entities[who];
    if (!y || !stillMoving(draft, who, p.at)) return;
    y.pos = { ...end };
    emit(draft, out, { t: 'moved', actor: who, path: [{ ...p.at }, { ...end }], kind: 'jump', cost: 0 });
  }
}
