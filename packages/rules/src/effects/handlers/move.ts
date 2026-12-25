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
import { emit } from '../../events/emit';
import { toMeters } from '../../math/abilities';
import { requireCreature } from '../../queries/creature';
import { cellAt } from '../../spatial/compileMap';
import { flatDistance as flat, footprintRadius } from '../../spatial/footprint';
import { groundHeightAt } from '../../spatial/height';
import { mapView } from '../../spatial/mapView';
import { MAX_STEP_HEIGHT } from '../../spatial/nav';
import { facingBetween } from '../../spatial/vision';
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
function slide(draft: GameState, mover: Creature, dir: { x: number; z: number }, len: number, map?: CompiledMap): Vec3 {
  if (map) map = mapView(map, draft);
  const start = mover.pos;
  const others = Object.values(draft.entities).filter(
    (e) => e.id !== mover.id && e.life.state !== 'dead' && !e.statuses.some((s) => s.statusId === 'banished'),
  );
  let last: Vec3 = { ...start };
  const steps = Math.ceil(len / STEP - EPS);
  for (let k = 1; k <= steps; k++) {
    const t = Math.min(len, k * STEP);
    const x = start.x + dir.x * t;
    const z = start.z + dir.z * t;
    let y = start.y;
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

export function moveEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'move' }>,
  ctx: EffectContext,
  _content: ContentBundle,
  out: GameEvent[],
): void {
  const who = subjectOf(ctx, effect.who, 'target');
  const c = requireCreature(draft, who);
  const d = toMeters(effect.d);
  if (d <= 0) return;
  const start = { ...c.pos };

  let end: Vec3;
  if (effect.kind === 'push' || effect.kind === 'pull') {
    const from = requireCreature(draft, subjectOf(ctx, effect.from ?? 'self', 'self'));
    const n = flat(start, from.pos);
    if (n < EPS) return;
    const s = effect.kind === 'push' ? 1 : -1;
    end = slide(draft, c, { x: (s * (start.x - from.pos.x)) / n, z: (s * (start.z - from.pos.z)) / n }, d, ctx.map);
  } else {
    const point = ctx.point;
    if (!point) throw new Error(`rules.error.moveNoPoint: ${effect.kind}`);
    const n = flat(start, point);
    if (n < EPS) return;
    const len = Math.min(d, n);
    const dir = { x: (point.x - start.x) / n, z: (point.z - start.z) / n };
    if (effect.kind === 'shift') end = slide(draft, c, dir, len, ctx.map);
    else {
      const x = start.x + dir.x * len;
      const z = start.z + dir.z * len;
      const y = ctx.map ? groundHeightAt(ctx.map, x, z) : start.y + ((point.y - start.y) * len) / n;
      end = { x, y, z };
    }
  }
  if (flat(start, end) < EPS && Math.abs(start.y - end.y) < EPS) return;
  if (
    draft.combat?.turn.actorId === who &&
    (effect.kind === 'teleport' || effect.kind === 'shift' || effect.kind === 'jump')
  )
    draft.combat.turn.moved = true;
  if (effect.kind === 'jump' || effect.kind === 'shift') {
    const f = facingBetween(start, end);
    if (f !== undefined) c.facing = f;
  }
  c.pos = end;
  emit(draft, out, {
    t: 'moved',
    actor: who,
    path: [start, { ...end }],
    kind: effect.kind === 'teleport' ? 'teleport' : effect.kind === 'jump' ? 'jump' : 'forced',
    cost: 0,
  });
}
