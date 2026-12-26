/**
 * Геометрия и правила стен, колонн, сферы неуязвимости, врат и разрушения стен Дезинтеграцией.
 * Детерминированная математика: только `+ − × ÷` и `Math.sqrt` (без sin/cos/hypot).
 */
import { absentFromMap, bearsField, fieldContains, inNullField } from '../combat/antimagic';
import { crossesCage, isCage } from '../combat/seventh';
import { toMeters } from '../math/abilities';
import type { ContentBundle } from '../types/content';
import type { Vec3 } from '../types/core';
import type { CompiledMap, MapProp } from '../types/map';
import type { Creature, GameState, HazardInstance } from '../types/state';
import { flatDistance, footprintRadius } from './footprint';
import { canLand } from './nav';

export { disintegrateWall } from '../combat/hazards';

const EPS = 1e-6;
/** Длина одной 10-футовой секции стены, м. */
export const WALL_PANEL_LENGTH = toMeters({ ft: 10 }); // 3.048
/** Высота тела для проверки пересечения движения с 3D-стеной, м. */
const BODY_HEIGHT = 1.8;
/** Высота глаз и центра цели для лучей видимости и снарядов, м (совпадает с `los.ts`). */
const EYE_HEIGHT = 1.5;
const TARGET_CENTER_HEIGHT = 0.9;
/** Половина высоты/стороны правильного шестиугольника (`wallOfIce` ring → 6 секций по 10 фт). */
const HEX_Y = Math.sqrt(3) / 2;
const HEX_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0.5, HEX_Y],
  [-0.5, HEX_Y],
  [-1, 0],
  [-0.5, -HEX_Y],
  [0.5, -HEX_Y],
];

const SOLID_WALL_HAZARDS = new Set([
  'wallOfStone',
  'wallOfIce',
  'wallOfForce',
  'bonesOfTheEarth',
  'forcecage',
  'forcecageBox',
]);
const LINE_PANEL_HAZARDS = new Set(['wallOfStone', 'wallOfIce', 'wallOfForce']);
const DISINTEGRATABLE_HAZARDS = new Set([
  'wallOfForce',
  'forcecage',
  'forcecageBox',
  'wallOfStone',
  'wallOfIce',
  'bonesOfTheEarth',
]);
const BARRIER_ACTION_IDS = new Set(['wallOfIce', 'bladeBarrier', 'arcaneGate', 'bonesOfTheEarth']);

/** Высота стены/колонны над её основанием `h.center.y`, м. */
export function wallHeight(h: HazardInstance): number {
  if (h.hazard === 'bonesOfTheEarth') {
    return h.end && h.end.y > h.center.y + EPS ? h.end.y - h.center.y : 9;
  }
  if (h.hazard === 'bladeBarrier') return toMeters({ ft: 20 });
  if (isCage(h) && h.shape === 'cube') return 2 * h.radius;
  if (h.hazard === 'forcecage') {
    return h.end && h.end.y > h.center.y + EPS ? h.end.y - h.center.y : toMeters({ ft: 20 });
  }
  if (h.hazard === 'wallOfStone' || h.hazard === 'wallOfIce' || h.hazard === 'wallOfForce') {
    return WALL_PANEL_LENGTH;
  }
  return 6;
}

/** Можно ли уничтожить этот сегмент/колонну заклинанием `disintegrate`. */
export function canDisintegrateWall(h: HazardInstance): boolean {
  return DISINTEGRATABLE_HAZARDS.has(h.hazard);
}

/** Является ли поверхность твёрдой стеной/колонной, занимающей пространство. */
export function isSolidWallHazard(h: HazardInstance): boolean {
  return SOLID_WALL_HAZARDS.has(h.hazard);
}

/**
 * Представляет секцию стены или колонну как выбираемый объект карты (`MapProp`).
 * При `includeNonBreakable = true` также включает `forcecage` без `end`.
 */
export function stonePanel(h: HazardInstance, includeNonBreakable = false): MapProp | undefined {
  if (h.hazard === 'bonesOfTheEarth') {
    return { id: h.id, kind: 'earthPillar', rotY: 0, pos: { ...h.center } };
  }
  if (isCage(h) && (h.end || includeNonBreakable || h.shape === 'cube')) {
    const pos = h.end
      ? { x: (h.center.x + h.end.x) / 2, y: h.center.y, z: (h.center.z + h.end.z) / 2 }
      : { ...h.center };
    return { id: h.id, kind: 'forcePanel', rotY: 0, pos };
  }
  if (!LINE_PANEL_HAZARDS.has(h.hazard) || !h.end) return undefined;
  return {
    id: h.id,
    kind: h.hazard === 'wallOfIce' ? 'icePanel' : h.hazard === 'wallOfForce' ? 'forcePanel' : 'stonePanel',
    rotY: 0,
    pos: { x: (h.center.x + h.end.x) / 2, y: h.center.y, z: (h.center.z + h.end.z) / 2 },
  };
}

/**
 * Делит линейную стену на 10-футовые секции (`panel0..panelN`), сохраняя снимок каста.
 * Кольцо-купол `wallOfIce` делится на 6 хорд по 10 футов (каждая — разрушаемая `icePanel`).
 */
export function wallPanels(h: HazardInstance): HazardInstance[] {
  if (h.hazard === 'wallOfIce' && h.shape === 'ring') {
    const r = h.radius > EPS ? h.radius : WALL_PANEL_LENGTH;
    const width = h.width ?? toMeters({ ft: 1 });
    return HEX_DIRS.map(([c0, s0], i) => {
      const [c1, s1] = HEX_DIRS[(i + 1) % HEX_DIRS.length] as readonly [number, number];
      return {
        ...h,
        id: `${h.id}:panel${i}`,
        shape: 'line' as const,
        radius: r,
        width,
        center: { x: h.center.x + r * c0, y: h.center.y, z: h.center.z + r * s0 },
        end: { x: h.center.x + r * c1, y: h.center.y, z: h.center.z + r * s1 },
      };
    });
  }
  const end = h.end;
  if (!end || !LINE_PANEL_HAZARDS.has(h.hazard)) return [h];
  const count = Math.max(1, Math.ceil(h.radius / WALL_PANEL_LENGTH - EPS));
  if (count === 1 && /:panel\d+$/.test(h.id)) return [h];
  const at = (i: number): Vec3 => ({
    x: h.center.x + ((end.x - h.center.x) * i) / count,
    y: h.center.y + ((end.y - h.center.y) * i) / count,
    z: h.center.z + ((end.z - h.center.z) * i) / count,
  });
  return Array.from({ length: count }, (_, i) => ({
    ...h,
    id: `${h.id}:panel${i}`,
    radius: h.radius / count,
    center: at(i),
    end: at(i + 1),
  }));
}

function pointToSegDist2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > EPS ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return Math.sqrt((px - cx) ** 2 + (pz - cz) ** 2);
}

type ClipMode = 'movement' | 'ray' | 'raw';

/** Отсечение отрезка по высоте стены/колонны. Для движения учитывает рост тела и позволяет лететь/стоять сверху. */
function clipY(h: HazardInstance, from: Vec3, to: Vec3, mode: ClipMode, radius: number): [number, number] | undefined {
  const baseY = h.center.y;
  const topY = baseY + wallHeight(h);
  let y0: number;
  let y1: number;
  let minY: number;
  let maxY: number;
  if (mode === 'movement') {
    y0 = from.y;
    y1 = to.y;
    // Тело существа занимает [y, y + BODY_HEIGHT]: на самой крыше колонны (y >= topY) проход свободен.
    if (y0 >= topY - EPS && y1 >= topY - EPS) return undefined;
    if (y0 + BODY_HEIGHT <= baseY + EPS && y1 + BODY_HEIGHT <= baseY + EPS) return undefined;
    minY = baseY - BODY_HEIGHT + EPS;
    maxY = topY - EPS;
  } else if (mode === 'ray') {
    y0 = from.y + EYE_HEIGHT;
    y1 = to.y + TARGET_CENTER_HEIGHT;
    minY = baseY;
    maxY = topY - EPS;
  } else {
    y0 = from.y;
    y1 = to.y;
    minY = baseY - radius;
    maxY = topY + radius;
  }
  const dy = y1 - y0;
  if (Math.abs(dy) < EPS) {
    return y0 >= minY - EPS && y0 <= maxY + EPS ? [0, 1] : undefined;
  }
  const p = (minY - y0) / dy;
  const q = (maxY - y0) / dy;
  const enter = Math.max(0, Math.min(p, q));
  const exit = Math.min(1, Math.max(p, q));
  return enter <= exit + EPS ? [enter, exit] : undefined;
}

function segmentHitsLineWall(h: HazardInstance, from: Vec3, to: Vec3, radius: number, mode: ClipMode): boolean {
  if (!h.end) return false;
  const ySpan = clipY(h, from, to, mode, radius);
  if (!ySpan) return false;
  const dx = h.end.x - h.center.x;
  const dz = h.end.z - h.center.z;
  const length = Math.sqrt(dx * dx + dz * dz);
  if (length < EPS) return false;
  const u = dx / length;
  const v = dz / length;
  const half = (h.width ?? 0.3) / 2 + radius;
  const a0 = (from.x - h.center.x) * u + (from.z - h.center.z) * v;
  const b0 = (from.z - h.center.z) * u - (from.x - h.center.x) * v;
  const da = (to.x - from.x) * u + (to.z - from.z) * v;
  const db = (to.z - from.z) * u - (to.x - from.x) * v;
  let [enter, exit] = ySpan;
  const clip = (start: number, delta: number, min: number, max: number): boolean => {
    if (Math.abs(delta) < EPS) return start >= min - EPS && start <= max + EPS;
    const p = (min - start) / delta;
    const q = (max - start) / delta;
    enter = Math.max(enter, Math.min(p, q));
    exit = Math.min(exit, Math.max(p, q));
    return enter <= exit + EPS;
  };
  return clip(a0, da, -radius, length + radius) && clip(b0, db, -half, half);
}

function segmentHitsRing(h: HazardInstance, from: Vec3, to: Vec3, radius: number, mode: ClipMode): boolean {
  const ySpan = clipY(h, from, to, mode, radius);
  if (!ySpan) return false;
  const [t0, t1] = ySpan;
  const ax = from.x + (to.x - from.x) * t0;
  const az = from.z + (to.z - from.z) * t0;
  const bx = from.x + (to.x - from.x) * t1;
  const bz = from.z + (to.z - from.z) * t1;
  const half = (h.width ?? 1.5) / 2 + radius;
  const rInner = Math.max(0, h.radius - half);
  const rOuter = h.radius + half;
  const dFrom = Math.sqrt((ax - h.center.x) ** 2 + (az - h.center.z) ** 2);
  const dTo = Math.sqrt((bx - h.center.x) ** 2 + (bz - h.center.z) ** 2);
  // Обе точки строго внутри полого кольца: отрезок целиком внутри и стену не пересекает.
  if (dFrom < rInner - EPS && dTo < rInner - EPS) return false;
  return pointToSegDist2D(h.center.x, h.center.z, ax, az, bx, bz) <= rOuter + EPS;
}

function segmentHitsPillar(h: HazardInstance, from: Vec3, to: Vec3, radius: number, mode: ClipMode): boolean {
  const ySpan = clipY(h, from, to, mode, radius);
  if (!ySpan) return false;
  const [t0, t1] = ySpan;
  const ax = from.x + (to.x - from.x) * t0;
  const az = from.z + (to.z - from.z) * t0;
  const bx = from.x + (to.x - from.x) * t1;
  const bz = from.z + (to.z - from.z) * t1;
  return pointToSegDist2D(h.center.x, h.center.z, ax, az, bx, bz) <= h.radius + radius + EPS;
}

function segmentHitsCloud(h: HazardInstance, from: Vec3, to: Vec3): boolean {
  const r = h.radius;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > EPS ? Math.max(0, Math.min(1, ((h.center.x - from.x) * dx + (h.center.z - from.z) * dz) / len2)) : 0;
  const cx = from.x + t * dx;
  const cy = from.y + t * (to.y - from.y);
  const cz = from.z + t * dz;
  const dist2d = Math.sqrt((cx - h.center.x) ** 2 + (cz - h.center.z) ** 2);
  return dist2d <= r + EPS && Math.abs(cy - h.center.y) <= r + EPS;
}

// Clip the ray locally: nullifying a crossing must not erase the rest of a long wall.
function activeSegment(
  state: GameState,
  h: HazardInstance,
  a: Vec3,
  b: Vec3,
  hit: (from: Vec3, to: Vec3) => boolean,
): boolean {
  if (!hit(a, b)) return false;
  if (h.hazard === 'bonesOfTheEarth' || (h.spellLevel === undefined && !h.concentrationOf)) return true;
  const fields = Object.values(state.entities).filter(bearsField);
  if (!fields.length && !state.hazards.some((x) => x.hazard === 'globeOfInvulnerability')) return true;
  function visit(from: Vec3, to: Vec3, depth: number): boolean {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, z: (from.z + to.z) / 2 };
    if (depth === 0) return !inNullField(state, mid) && !globeBlocksHazard(state, h, mid);
    // A single field is convex; the union of several fields need not be.
    if (fields.some((src) => fieldContains(src, from) && fieldContains(src, to))) return false;
    return (hit(from, mid) && visit(from, mid, depth - 1)) || (hit(mid, to) && visit(mid, to, depth - 1));
  }
  return visit(a, b, 11);
}
function segmentHitsWall(h: HazardInstance, from: Vec3, to: Vec3, radius: number, mode: ClipMode): boolean {
  if (isCage(h) && h.shape === 'cube') return crossesCage(h, from, to, radius);
  if (h.hazard === 'bonesOfTheEarth') return segmentHitsPillar(h, from, to, radius, mode);
  if (h.shape === 'ring') return segmentHitsRing(h, from, to, radius, mode);
  if (h.end) return segmentHitsLineWall(h, from, to, radius, mode);
  return false;
}

/** True, если стена/колонна перекрывает 3D-отрезок `from → to`. `radius` — радиус следа существа для движения. */
export function wallBlocks(
  state: GameState,
  content: ContentBundle,
  from: Vec3,
  to: Vec3,
  flag: 'blocksMovement' | 'blocksProjectiles' | 'blocksSight',
  except?: string,
  radius = 0,
): boolean {
  const mode: ClipMode = flag === 'blocksMovement' ? 'movement' : 'ray';
  return state.hazards.some(
    (h) =>
      h.id !== except &&
      content.hazards[h.hazard]?.[flag] === true &&
      activeSegment(state, h, from, to, (a, b) => segmentHitsWall(h, a, b, radius, mode)),
  );
}

/** Проверка столкновения с любой твёрдой стеной/колонной без `content` (для приземления и выталкивания). */
export function solidWallBlocks(state: GameState, from: Vec3, to: Vec3, radius = 0, except?: string): boolean {
  return state.hazards.some(
    (h) =>
      h.id !== except &&
      SOLID_WALL_HAZARDS.has(h.hazard) &&
      activeSegment(state, h, from, to, (a, b) => segmentHitsWall(h, a, b, radius, 'movement')),
  );
}

/** True, если точка `p` лежит внутри сферы `globeOfInvulnerability` (3D-евклидово расстояние). */
export function inGlobe(p: Vec3, h: HazardInstance): boolean {
  if (h.hazard !== 'globeOfInvulnerability' || h.radius <= 0) return false;
  const dx = p.x - h.center.x;
  const dy = p.y - h.center.y;
  const dz = p.z - h.center.z;
  return dx * dx + dy * dy + dz * dz <= (h.radius + EPS) * (h.radius + EPS);
}

/**
 * Сфера неуязвимости направленная: заклинание базового круга `baseLevel` (НЕ `slotLevel`!),
 * сотворённое снаружи купола (`from`), не действует на цели внутри (`to`).
 */
export function globeBlocksSpell(
  state: Pick<GameState, 'entities' | 'hazards'>,
  from: Vec3,
  to: Vec3,
  baseLevel: number,
): boolean {
  if (inNullField(state, to)) return true;
  return state.hazards.some((h) => {
    if (h.hazard !== 'globeOfInvulnerability' || h.radius <= 0) return false;
    const blockedThrough = h.spellLevel ?? 5;
    if (baseLevel > blockedThrough) return false;
    return !inGlobe(from, h) && inGlobe(to, h);
  });
}

/**
 * Блокирует ли активная сфера неуязвимости действие магической зоны `h` в точке `pos`.
 * Используется базовый круг `h.spellLevel` и снимок позиции кастера `h.castFrom ?? h.center`.
 */
export function globeBlocksHazard(
  state: Pick<GameState, 'entities' | 'hazards'>,
  h: HazardInstance,
  pos: Vec3,
): boolean {
  if (h.hazard === 'globeOfInvulnerability' || h.spellLevel === undefined) return false;
  return globeBlocksSpell(state, h.castFrom ?? h.center, pos, h.spellLevel);
}

/** Удаляет из `targets` существ и объекты внутри купола, защищённые от заклинания с базовым кругом `baseLevel`. */
export function filterGlobeTargets<T extends { entities: string[]; props: string[] }>(
  state: GameState,
  from: Vec3,
  baseLevel: number,
  targets: T,
  map?: CompiledMap,
): T {
  if (
    !state.hazards.some((h) => h.hazard === 'globeOfInvulnerability') &&
    !Object.values(state.entities).some((c) => c.statuses.some((s) => s.statusId === 'antimagicField'))
  )
    return targets;
  targets.entities = targets.entities.filter((id) => {
    const e = state.entities[id];
    return !e || (!inNullField(state, e.pos, e.size) && !globeBlocksSpell(state, from, e.pos, baseLevel));
  });
  targets.props = targets.props.filter((pid) => {
    const wall = state.hazards.find((h) => h.id === pid);
    const prop = wall ? stonePanel(wall, true) : map?.def.props.find((p) => p.id === pid);
    return !prop || !globeBlocksSpell(state, from, prop.pos, baseLevel);
  });
  return targets;
}

/** Укрытие на три четверти (+5 к КД и спасброскам Ловкости) от линии или кольца `bladeBarrier`. */
export function bladeBarrierCover(state: GameState, from: Vec3, to: Vec3): boolean {
  return state.hazards.some(
    (h) =>
      h.hazard === 'bladeBarrier' && activeSegment(state, h, from, to, (a, b) => segmentHitsWall(h, a, b, 0, 'ray')),
  );
}

/**
 * Перекрывает ли поверхность/стена `h` обзор между `from` и `to`.
 * Для атакуемой панели стены или колонны её собственная грань не даёт помеху (`P1-3`).
 * Для заклинательного облака, заблокированного куполом, обзор между двумя точками внутри купола чист.
 */
export function hazardObscures(
  state: GameState,
  content: ContentBundle,
  h: HazardInstance,
  from: Vec3,
  to: Vec3,
  except?: string,
): boolean {
  if (h.id === except || content.hazards[h.hazard]?.blocksSight !== true) return false;
  if (h.hazard === 'bonesOfTheEarth') {
    const topY = h.center.y + wallHeight(h);
    if (flatDistance(to, h.center) <= h.radius + EPS && to.y >= h.center.y - EPS && to.y <= topY + EPS) {
      return false;
    }
    return activeSegment(state, h, from, to, (a, b) => segmentHitsPillar(h, a, b, 0, 'ray'));
  }
  if (h.end) {
    const half = (h.width ?? 0.3048) / 2;
    const topY = h.center.y + wallHeight(h);
    if (
      pointToSegDist2D(to.x, to.z, h.center.x, h.center.z, h.end.x, h.end.z) <= half + EPS &&
      to.y >= h.center.y - 1 &&
      to.y <= topY + EPS
    ) {
      return false;
    }
    return activeSegment(state, h, from, to, (a, b) => segmentHitsLineWall(h, a, b, 0, 'ray'));
  }
  if (h.shape === 'ring') {
    return activeSegment(state, h, from, to, (a, b) => segmentHitsRing(h, a, b, 0, 'ray'));
  }
  if (h.spellLevel !== undefined) {
    const origin = h.castFrom ?? h.center;
    const bothInsideSameBlockingGlobe = state.hazards.some(
      (g) =>
        g.hazard === 'globeOfInvulnerability' &&
        h.spellLevel !== undefined &&
        h.spellLevel <= (g.spellLevel ?? 5) &&
        !inGlobe(origin, g) &&
        inGlobe(from, g) &&
        inGlobe(to, g),
    );
    if (bothInsideSameBlockingGlobe) return false;
  }
  return activeSegment(state, h, from, to, (a, b) => segmentHitsCloud(h, a, b));
}

/** Единая проверка для ИИ и UI: заблокировано ли заклинание стеной снарядов или сферой неуязвимости. */
export function isSpellBlockedByBarrier(
  state: GameState,
  content: ContentBundle,
  from: Vec3,
  to: Vec3,
  baseSpellLevel?: number,
  except?: string,
): boolean {
  if (wallBlocks(state, content, from, to, 'blocksProjectiles', except)) return true;
  return baseSpellLevel !== undefined && globeBlocksSpell(state, from, to, baseSpellLevel);
}

type MapBounds = { def: { size: { w: number; d: number } } } | CompiledMap | undefined;

function inMapBounds(map: MapBounds, p: Vec3): boolean {
  if (!map) return true;
  return p.x >= -EPS && p.z >= -EPS && p.x <= map.def.size.w + EPS && p.z <= map.def.size.d + EPS;
}

function isCompiledMap(map: MapBounds): map is CompiledMap {
  return !!map && 'walkable' in map;
}

/** Подбирает свободную точку для ближнего портала `arcaneGate` в пределах 10 фт (3 м) от кастера. */
export function defaultGateNearPoint(
  state: GameState,
  caster: Vec3 | Pick<Creature, 'pos' | 'facing'>,
  map?: MapBounds,
  far?: Vec3,
): Vec3 {
  const origin: Vec3 = 'pos' in caster ? caster.pos : caster;
  const facing = 'facing' in caster ? caster.facing : Math.PI / 2;
  const dirs: [number, number][] = [];
  if (far) {
    const dx = far.x - origin.x;
    const dz = far.z - origin.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > EPS) dirs.push([dx / len, dz / len]);
  }
  if (Math.abs(facing - Math.PI / 2) < 0.01) dirs.push([1, 0]);
  dirs.push(
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [Math.SQRT1_2, Math.SQRT1_2],
    [-Math.SQRT1_2, Math.SQRT1_2],
    [Math.SQRT1_2, -Math.SQRT1_2],
    [-Math.SQRT1_2, -Math.SQRT1_2],
  );
  const dists = [2.5, 2.0, 1.5];
  for (const d of dists) {
    for (const [ux, uz] of dirs) {
      const p: Vec3 = { x: origin.x + ux * d, y: origin.y, z: origin.z + uz * d };
      if (!inMapBounds(map, p)) continue;
      if (far && flatDistance(p, far) < 1.5 - EPS) continue;
      if (solidWallBlocks(state, origin, p, 0)) continue;
      if (isCompiledMap(map) && !canLand(map, p, 0)) continue;
      const occupied = Object.values(state.entities).some(
        (e) =>
          !e.fled &&
          e.life.state !== 'dead' &&
          !absentFromMap(state, e) &&
          Math.abs(e.pos.y - p.y) < 1.5 &&
          flatDistance(e.pos, p) < footprintRadius(e.size) + 0.5 - EPS,
      );
      if (occupied) continue;
      return p;
    }
  }
  return { x: origin.x + 2.5, y: origin.y, z: origin.z };
}

/**
 * Проверяет геометрию размещения барьеров (`wallOfIce`, `bladeBarrier`, `arcaneGate`, `bonesOfTheEarth`).
 * Для всех остальных действий возвращает `true` (безопасно вызывать для любых `point`-заклинаний).
 */
export function validBarrierPlacement(
  state: GameState,
  _content: ContentBundle,
  map: MapBounds,
  caster: Vec3 | Pick<Creature, 'pos' | 'facing' | 'statuses'>,
  actionId: string,
  targets: { point?: Vec3; points?: Vec3[] },
  slotLevel = 6,
): boolean {
  if (!BARRIER_ACTION_IDS.has(actionId)) return true;
  if (slotLevel < 6) return false;
  const casterPos: Vec3 = 'pos' in caster ? caster.pos : caster;
  const distant = 'statuses' in caster && caster.statuses.some((s) => s.statusId === 'distantSpellReady') ? 2 : 1;
  const point = targets.point;
  if (!point || !Number.isFinite(point.x + point.y + point.z)) return false;
  if (!inMapBounds(map, point)) return false;

  if (actionId === 'wallOfIce' || actionId === 'bladeBarrier') {
    const maxRange = toMeters({ ft: actionId === 'bladeBarrier' ? 90 : 120 }) * distant;
    return flatDistance(casterPos, point) <= maxRange + EPS;
  }

  if (actionId === 'arcaneGate') {
    const maxRange = toMeters({ ft: 500 }) * distant;
    const nearRange = toMeters({ ft: 10 });
    const near = targets.points?.[0] ?? defaultGateNearPoint(state, caster, map, point);
    if (!Number.isFinite(near.x + near.y + near.z)) return false;
    if (!inMapBounds(map, near)) return false;
    if (flatDistance(casterPos, point) > maxRange + EPS) return false;
    if (targets.points?.[0] && flatDistance(casterPos, near) > nearRange + EPS) return false;
    if (flatDistance(point, near) < 1.5 - EPS) return false;
    if (isCompiledMap(map) && (!canLand(map, point, 0) || !canLand(map, near, 0))) return false;
    if (solidWallBlocks(state, point, point, 0) || solidWallBlocks(state, near, near, 0)) return false;
    return true;
  }

  // bonesOfTheEarth: 6 колонн базово + 2 за каждый круг выше 6-го.
  const maxPillars = 6 + 2 * Math.max(0, slotLevel - 6);
  const allPoints = [point, ...(targets.points ?? [])];
  if (allPoints.length > maxPillars) return false;
  const maxRange = toMeters({ ft: 120 }) * distant;
  for (let i = 0; i < allPoints.length; i++) {
    const p = allPoints[i] as Vec3;
    if (!Number.isFinite(p.x + p.y + p.z)) return false;
    if (!inMapBounds(map, p)) return false;
    if (flatDistance(casterPos, p) > maxRange + EPS) return false;
    if (solidWallBlocks(state, casterPos, p, 0)) return false;
    if (isCompiledMap(map) && !canLand(map, p, 0)) return false;
    for (let j = i + 1; j < allPoints.length; j++) {
      const q = allPoints[j] as Vec3;
      if (flatDistance(p, q) < 1.5 - EPS && Math.abs(p.y - q.y) < 3) return false;
    }
  }
  return true;
}

/**
 * Тактический подбор точки размещения барьеров для ИИ (детерминированно, без случайности).
 * Возвращает валидную геометрию (`point`, опциональные `points`/`direction`) и ориентировочный вес.
 */
export function suggestBarrierPlacement(
  state: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  caster: Creature,
  actionId: string,
  enemies: Creature[],
  allies: Creature[],
  slotLevel = 6,
): { point: Vec3; points?: Vec3[]; direction?: Vec3; score: number } | undefined {
  const aliveEnemies = enemies.filter((e) => e.life.state === 'alive' && !e.fled);
  if (!aliveEnemies.length) return undefined;

  if (actionId === 'globeOfInvulnerability') {
    const r = toMeters({ ft: 10 });
    const outside = aliveEnemies.filter((e) => flatDistance(caster.pos, e.pos) > r + EPS);
    if (!outside.length) return undefined;
    const sheltered = [caster, ...allies].filter(
      (a) => a.life.state === 'alive' && flatDistance(caster.pos, a.pos) <= r + EPS,
    ).length;
    return { point: { ...caster.pos }, score: 30 + sheltered * 15 + Math.min(3, outside.length) * 12 };
  }

  if (actionId === 'bonesOfTheEarth') {
    const maxPillars = 6 + 2 * Math.max(0, slotLevel - 6);
    const chosen: Vec3[] = [];
    for (const enemy of aliveEnemies) {
      if (chosen.length >= maxPillars) break;
      if ([caster, ...allies].some((a) => flatDistance(a.pos, enemy.pos) <= 0.75 + footprintRadius(a.size))) continue;
      const next = [...chosen, { ...enemy.pos }];
      if (
        validBarrierPlacement(
          state,
          content,
          map,
          caster,
          actionId,
          { point: next[0], points: next.slice(1) },
          slotLevel,
        )
      ) {
        chosen.push({ ...enemy.pos });
      }
    }
    if (!chosen[0]) return undefined;
    return { point: chosen[0], points: chosen.slice(1), score: chosen.length * 40 };
  }

  if (actionId === 'wallOfIce' || actionId === 'bladeBarrier') {
    const closest = [...aliveEnemies].sort(
      (a, b) => flatDistance(caster.pos, a.pos) - flatDistance(caster.pos, b.pos),
    )[0];
    if (!closest) return undefined;
    const mid: Vec3 = {
      x: (caster.pos.x + closest.pos.x) / 2,
      y: caster.pos.y,
      z: (caster.pos.z + closest.pos.z) / 2,
    };
    const dx = closest.pos.x - caster.pos.x;
    const dz = closest.pos.z - caster.pos.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    const direction: Vec3 = len > EPS ? { x: -dz / len, y: 0, z: dx / len } : { x: 1, y: 0, z: 0 };
    if (!validBarrierPlacement(state, content, map, caster, actionId, { point: mid }, slotLevel)) return undefined;
    return { point: mid, direction, score: 45 + aliveEnemies.length * 10 };
  }

  if (actionId === 'arcaneGate') {
    const furthest = [...aliveEnemies].sort(
      (a, b) => flatDistance(caster.pos, b.pos) - flatDistance(caster.pos, a.pos),
    )[0];
    if (!furthest) return undefined;
    const near = defaultGateNearPoint(state, caster, map, furthest.pos);
    const far: Vec3 = { x: furthest.pos.x, y: furthest.pos.y, z: furthest.pos.z };
    if (flatDistance(near, far) < 9) return undefined;
    if (!validBarrierPlacement(state, content, map, caster, actionId, { point: far, points: [near] }, slotLevel)) {
      return undefined;
    }
    return { point: far, points: [near], score: 35 };
  }

  return undefined;
}
