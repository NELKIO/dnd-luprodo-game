/**
 * `move`: принудительное перемещение по прямой в плоскости XZ.
 * - `push` — от `from` (по умолчанию `self`), `pull` — к нему; `teleport` и `shift` — к `ctx.point`, не дальше `d`.
 * - `push`/`pull`/`shift` останавливаются перед препятствием: с картой — непроходимая клетка, край карты или подъём
 *   выше `MAX_STEP_HEIGHT` (падать можно); всегда — другое живое существо, чей след перекрылся бы со следом
 *   движущегося (`footprintRadius`), если путь к нему приближает. `teleport` препятствий не проверяет
 *   (место выбирает конвейер, A4).
 * - Высота точки: с картой — поверхность карты, без карты — прежняя (телепорт — линейно к высоте точки).
 * Событие `moved` (`forced` или `teleport`, `cost: 0`). Атаки по возможности — забота конвейера (A4).
 */

import { absentFromMap, inNullField } from '../../combat/antimagic';
import { breakMentalPrison, scatterDestination } from '../../combat/curses6';
import { touchesHazard } from '../../combat/hazards';
import { escapeCages } from '../../combat/seventh';
import { checkTimeStopMove, interruptTimeStop } from '../../combat/timeStop';
import { relationOf } from '../../conditions/predicates';
import { emit } from '../../events/emit';
import { toMeters } from '../../math/abilities';
import { collectModifiers, hasDirectTag } from '../../modifiers/collect';
import { requireCreature } from '../../queries/creature';
import { cellAt } from '../../spatial/compileMap';
import { flatDistance as flat, footprintRadius } from '../../spatial/footprint';
import { groundHeightAt } from '../../spatial/height';
import { mapView } from '../../spatial/mapView';
import { canLand, MAX_STEP_HEIGHT } from '../../spatial/nav';
import { facingBetween } from '../../spatial/vision';
import { wallBlocks } from '../../spatial/walls';
import type { ContentBundle, Effect } from '../../types/content';
import type { Vec3 } from '../../types/core';
import type { GameEvent } from '../../types/events';
import type { CompiledMap } from '../../types/map';
import type { Creature, GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';

const STEP = 0.1;
const EPS = 1e-9;

function blockedByMap(map: CompiledMap, prevY: number, x: number, z: number): number | undefined {
  const i = cellAt(map, x, z);
  if (i < 0 || map.walkable[i] === 0) return undefined;
  const y = groundHeightAt(map, x, z);
  return y - prevY > MAX_STEP_HEIGHT ? undefined : y;
}

/** Скольжение от `start` по `dir` на `len` м до первого препятствия. */
function slide(
  draft: GameState,
  content: ContentBundle,
  mover: Creature,
  dir: { x: number; z: number },
  len: number,
  map?: CompiledMap,
): Vec3 {
  if (map) map = mapView(map, draft);
  const start = mover.pos;
  const others = Object.values(draft.entities).filter(
    (e) => e.id !== mover.id && e.life.state !== 'dead' && !absentFromMap(draft, e),
  );
  let last: Vec3 = { ...start };
  const steps = Math.ceil(len / STEP - EPS);
  for (let k = 1; k <= steps; k++) {
    const t = Math.min(len, k * STEP);
    const x = start.x + dir.x * t;
    const z = start.z + dir.z * t;
    let y = start.y;
    if (wallBlocks(draft, content, last, { x, z, y: last.y }, 'blocksMovement', undefined, footprintRadius(mover.size)))
      break;
    if (map) {
      const ground = blockedByMap(map, last.y, x, z);
      if (ground === undefined) break;
      y = ground;
    }
    const p = { x, y, z };
    const hit = others.some((o) => {
      const d = flat(p, o.pos);
      const touch = footprintRadius(mover.size) + footprintRadius(o.size);
      return d < touch - EPS && d < flat(start, o.pos) && Math.abs(o.pos.y - y) < 1.5;
    });
    if (hit) break;
    last = p;
  }
  return last;
}

export function isTeleportBlocked(
  state: GameState,
  c: Creature,
  dest: Vec3 | undefined,
  content: ContentBundle,
): boolean {
  if (inNullField(state, c.pos, c.size) || (dest && inNullField(state, dest, c.size))) return true;
  if (
    hasDirectTag(state, c, content, 'teleportBlocked') ||
    collectModifiers(state, c.id, content, { unconditionalOnly: true }).some(
      (a) => a.mod.m === 'tag' && a.mod.tags.includes('teleportBlocked'),
    )
  ) {
    return true;
  }
  return state.hazards.some((h) => {
    if (h.hazard !== 'privateSanctum') return false;
    const owner = h.ownerId !== undefined ? state.entities[h.ownerId] : undefined;
    if (owner && (owner.id === c.id || relationOf(owner, c) === 'ally')) return false;
    if (touchesHazard(c, c.pos, h, content, state)) return true;
    if (dest && touchesHazard(c, dest, h, content, state)) return true;
    return false;
  });
}

export function moveEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'move' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): true | undefined {
  const who = subjectOf(ctx, effect.who, 'target');
  const c = requireCreature(draft, who);
  const d = toMeters(effect.d);
  if (d <= 0) return;
  const start = { ...c.pos };

  let end: Vec3;
  if (effect.kind === 'teleport' && effect.from) {
    // Teleport beside a creature, not along the ray to it. Try the near side first,
    // then fan out on both sides; a blocked ring never falls back to forced movement.
    const anchor = requireCreature(draft, subjectOf(ctx, effect.from, 'self'));
    const radius = footprintRadius(c.size);
    const gap = radius + footprintRadius(anchor.size);
    // A normalised square perimeter gives 32 directions without platform-dependent trigonometry.
    const dx = start.x - anchor.pos.x;
    const dz = start.z - anchor.pos.z;
    const directions = [{ x: dx, z: dz }];
    for (let k = -4; k < 4; k++) directions.push({ x: 4, z: k }, { x: -k, z: 4 }, { x: -4, z: -k }, { x: k, z: -4 });
    const map = ctx.map && mapView(ctx.map, draft);
    let landing: Vec3 | undefined;
    let nearest = d + EPS;
    for (const dir of directions) {
      const norm = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
      if (norm < EPS) continue;
      const x = anchor.pos.x + (gap * dir.x) / norm;
      const z = anchor.pos.z + (gap * dir.z) / norm;
      const point = { x, z, y: map ? groundHeightAt(map, x, z) : anchor.pos.y };
      const distance = flat(start, point);
      if (distance >= nearest || (map && !canLand(map, point, radius))) continue;
      if (
        Object.values(draft.entities).some(
          (other) =>
            other.id !== who &&
            other.life.state !== 'dead' &&
            !absentFromMap(draft, other) &&
            Math.abs(other.pos.y - point.y) < 1.5 &&
            flat(other.pos, point) < radius + footprintRadius(other.size) - EPS,
        )
      )
        continue;
      if (isTeleportBlocked(draft, c, point, content)) continue;
      landing = point;
      nearest = distance - EPS;
      if (dir === directions[0]) break;
    }
    if (!landing) return;
    end = landing;
  } else if (effect.kind === 'push' || effect.kind === 'pull') {
    const from = requireCreature(draft, subjectOf(ctx, effect.from ?? 'self', 'self'));
    const n = flat(start, from.pos);
    if (n < EPS) return;
    const s = effect.kind === 'push' ? 1 : -1;
    end = slide(
      draft,
      content,
      c,
      { x: (s * (start.x - from.pos.x)) / n, z: (s * (start.z - from.pos.z)) / n },
      d,
      ctx.map,
    );
  } else if (effect.kind === 'teleport' && ctx.event?.action === 'scatter') {
    const caster = ctx.roles.self !== undefined ? draft.entities[ctx.roles.self] : undefined;
    const mode = caster && c.id !== caster.id && relationOf(caster, c) === 'ally' ? 'regroup' : 'disperse';
    const landing = scatterDestination(draft, c, caster, d, mode, ctx, content);
    if (!landing) return;
    end = landing;
  } else {
    const point = ctx.point;
    if (!point) throw new Error(`rules.error.moveNoPoint: ${effect.kind}`);
    const n = flat(start, point);
    if (n < EPS) return;
    const len = Math.min(d, n);
    const dir = { x: (point.x - start.x) / n, z: (point.z - start.z) / n };
    if (effect.kind === 'shift') end = slide(draft, content, c, dir, len, ctx.map);
    else {
      const x = start.x + dir.x * len;
      const z = start.z + dir.z * len;
      const y = ctx.map ? groundHeightAt(ctx.map, x, z) : start.y + ((point.y - start.y) * len) / n;
      end = { x, y, z };
      if (effect.kind === 'teleport' && isTeleportBlocked(draft, c, end, content)) return;
    }
  }
  if (flat(start, end) < EPS && Math.abs(start.y - end.y) < EPS) return;
  if (effect.kind === 'teleport' && !escapeCages(draft, c, end, content, out, ctx.hooks)) return;
  if (
    effect.kind === 'jump' &&
    wallBlocks(draft, content, start, end, 'blocksMovement', undefined, footprintRadius(c.size))
  )
    return;
  if (
    draft.combat?.turn.actorId === who &&
    (effect.kind === 'teleport' || effect.kind === 'shift' || effect.kind === 'jump')
  )
    draft.combat.turn.moved = true;
  if (effect.kind === 'jump' || effect.kind === 'shift') {
    const f = facingBetween(start, end);
    if (f !== undefined) c.facing = f;
  }
  if (draft.combat?.turn.actorId === who) delete draft.combat.turn.chargeFrom;
  c.pos = end;
  checkTimeStopMove(draft, c.id, [end]);
  interruptTimeStop(draft, ctx.roles.self, c.id);
  emit(draft, out, {
    t: 'moved',
    actor: who,
    path: [start, { ...end }],
    kind: effect.kind === 'teleport' ? 'teleport' : effect.kind === 'jump' ? 'jump' : 'forced',
    cost: 0,
  });
  breakMentalPrison(draft, who, content, out, ctx.hooks);
  return true;
}
