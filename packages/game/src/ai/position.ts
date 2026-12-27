import {
  type ActionDef,
  type CompiledMap,
  type Creature,
  coverAgainst,
  creatureDistance,
  flatDistance,
  footprintRadius,
  type GameState,
  groundHeightAt,
  hazardEntries,
  relationOf,
  toMeters,
  touchesHazard,
  type Vec3,
} from '@luprodo/rules';
import { coverBonus } from '@luprodo/rules/src/pipeline/targets';
import { type Context, EPS } from '../rulesAdapter';
import type { AiDifficulty } from './tactics';

/** Ограничиваем число якорей, а не число жертв. Реальный состав зоны всегда определяет areaTargets. */
export const MAX_ANCHORS = 8;

export function aoeCandidatePoints(
  origin: Vec3,
  t: Extract<ActionDef['targeting'], { type: 'area' }>,
  hostiles: Creature[],
  map: CompiledMap,
  difficulty: AiDifficulty,
): Vec3[] {
  const size = toMeters(t.size);
  const maxDist = t.origin === 'self' ? size * 1.12 + 2 : toMeters(t.range ?? t.size) + size + 2;
  const near = hostiles.filter((e) => flatDistance(origin, e.pos) <= maxDist).slice(0, MAX_ANCHORS);
  const points: Vec3[] = [];
  const seen = new Set<string>();
  const push = (x: number, z: number, y?: number) => {
    if (t.origin === 'point' && (x < 0 || z < 0 || x >= map.def.size.w || z >= map.def.size.d)) return;
    const key = `${Math.round(x * 20)},${Math.round(z * 20)}`;
    if (seen.has(key)) return;
    seen.add(key);
    points.push({ x, z, y: y ?? groundHeightAt(map, x, z) });
  };
  for (const { pos } of near) push(pos.x, pos.z, pos.y);
  // Новичок целится прямо в противника. Не ошибается намеренно и не использует RNG.
  if (difficulty === 'novice') return points;
  const radius = t.shape === 'cube' ? size / 2 : size;
  for (const [i, a] of near.entries()) {
    const dx = a.pos.x - origin.x;
    const dz = a.pos.z - origin.z;
    const length = Math.max(EPS, flatDistance(a.pos, origin));
    if (t.origin === 'self') {
      // Направление вдоль края конуса или узкой линии, а не фиксированный угол для любой дальности.
      const slope =
        t.shape === 'line' ? (toMeters(t.width ?? { ft: 5 }) / 2 + footprintRadius(a.size) * 0.8) / length : 0.49;
      for (const k of [-slope, -slope / 2, slope / 2, slope]) push(a.pos.x - dz * k, a.pos.z + dx * k, a.pos.y);
    } else {
      // Позволяет отодвинуть ближнюю границу от самого мага или достать цель за пределом дальности.
      for (const k of [radius / length, -radius / length]) push(a.pos.x + dx * k, a.pos.z + dz * k);
    }
    for (const b of near.slice(i + 1)) {
      const d = flatDistance(a.pos, b.pos);
      if (d < EPS) continue;
      const x = (a.pos.x + b.pos.x) / 2;
      const z = (a.pos.z + b.pos.z) / 2;
      push(x, z);
      if (t.origin === 'self') continue;
      // Центры на границе пересечения двух дисков: обе цели остаются внутри, а союзник за ними — нет.
      const r = radius + Math.min(footprintRadius(a.size), footprintRadius(b.size)) - 0.08;
      if (t.shape === 'cube') {
        const sx = r - Math.abs(a.pos.x - b.pos.x) / 2;
        const sz = r - Math.abs(a.pos.z - b.pos.z) / 2;
        if (sx < 0 || sz < 0) continue;
        push(x - sx, z);
        push(x + sx, z);
        push(x, z - sz);
        push(x, z + sz);
      } else if (d <= 2 * r) {
        const k = Math.sqrt(r * r - (d * d) / 4) / d;
        const sx = (a.pos.z - b.pos.z) * k;
        const sz = (b.pos.x - a.pos.x) * k;
        push(x - sx, z - sz);
        push(x + sx, z + sz);
      }
    }
  }
  return points;
}

/** Штраф за вход и за окончание пути в опасности. Телепорт проверяет только место прибытия. */
export function terrainRisk(s: GameState, actor: Creature, enemies: Creature[], { content }: Context) {
  const hazards = s.hazards.filter((h) => {
    const def = content.hazards[h.hazard];
    const owner = s.entities[h.ownerId ?? h.concentrationOf ?? ''];
    if (
      owner &&
      ['conjureAnimalsPack', 'conjureCelestial', 'conjureFey'].includes(h.hazard) &&
      relationOf(actor, owner) !== 'enemy'
    )
      return false;
    return (
      def?.onEnter?.length ||
      def?.onTurnEnd?.length ||
      def?.onTurnStart?.length ||
      def?.transforms?.ignite ||
      ['oil', 'delayedBlastFireball'].includes(h.hazard)
    );
  });
  const dangerState = { ...s, hazards };
  const aura = content.actions.spiritGuardians?.targeting;
  const guardians = enemies.filter((e) => e.concentration?.actionId === 'spiritGuardians');
  const at = (pos: Vec3) => {
    let cost = 0;
    for (const h of hazards) {
      if (touchesHazard(actor, pos, h, content, s)) cost += h.hazard === 'oil' || h.hazard === 'grease' ? 12 : 42;
    }
    if (
      aura?.type === 'area' &&
      guardians.some((e) => creatureDistance({ pos, size: actor.size }, e) <= toMeters(aura.size))
    )
      cost += 30;
    return cost;
  };
  const path = (points: Vec3[]) => {
    const dest = points.at(-1);
    if (!dest) return 0;
    const exposure = at(dest);
    if (exposure || !hazards.length) return exposure;
    return hazardEntries(dangerState, content, actor, points).length ? 32 : 0;
  };
  return { at, path };
}

/** Укрытие оценивается со стороны угрозы, а не по направлению собственного выстрела. */
export function shelter(s: GameState, actor: Creature, pos: Vec3, enemies: Creature[], ctx: Context): number {
  const body = { ...actor, pos };
  let value = 0;
  for (const enemy of enemies.slice(0, 3)) {
    const cover = coverAgainst(s, ctx.map, enemy.pos, body, [enemy.id]);
    value += cover === 'full' ? 6 : coverBonus(cover);
  }
  return value / Math.max(1, Math.min(3, enemies.length));
}
