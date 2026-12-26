import { bearsField, inNullField } from '../combat/antimagic';
import type { CompiledMap, MapProp } from '../types/map';
import type { GameState, HazardInstance } from '../types/state';
import { compileMap } from './compileMap';
import { globeBlocksHazard, isSolidWallHazard, stonePanel, wallHeight } from './walls';

// Кэш по исходной карте, а не по черновику: состояние меняется и внутри операции (цепной взрыв).
const roots = new WeakMap<CompiledMap, CompiledMap>();
const views = new WeakMap<CompiledMap, Map<string, CompiledMap>>();

const EPS = 1e-6;
const OPAQUE_WALL_HAZARDS = new Set(['wallOfStone', 'wallOfIce', 'bonesOfTheEarth']);

/** Расстояние в плоскости XZ от точки до отрезка. */
function pointSegDist2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > EPS ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return Math.sqrt((px - cx) ** 2 + (pz - cz) ** 2);
}

/**
 * Растеризует твёрдые стены и колонны в копию `walkable` и (для непрозрачных стен) в нарезанные по сетке
 * `blockers` с `propId = h.id`, чтобы `findPath`, `canLand`, `hasLineOfSight`, `coverBetween` и конусы обзора
 * видели стены без ложных треугольников на диагоналях.
 */
function applySolidWalls(
  map: CompiledMap,
  walls: HazardInstance[],
  fields: Pick<GameState, 'entities' | 'hazards'> | undefined,
): { walkable: Uint8Array; blockers: CompiledMap['blockers'] } {
  const cell = map.def.cell;
  const cols = map.cols;
  const rows = map.rows;
  const walkable = map.walkable.slice();
  const blockers = map.blockers.slice();

  for (const h of walls) {
    const suppressedAt = (x: number, z: number) => {
      if (!fields || (h.spellLevel === undefined && !h.concentrationOf)) return false;
      const p = { x, z, y: h.center.y };
      return inNullField(fields, p) || globeBlocksHazard(fields, h, p);
    };
    const topY = h.center.y + wallHeight(h);
    const opaque = OPAQUE_WALL_HAZARDS.has(h.hazard);

    if (h.hazard === 'bonesOfTheEarth') {
      const r = h.radius;
      const c0 = Math.max(0, Math.floor((h.center.x - r) / cell));
      const c1 = Math.min(cols - 1, Math.floor((h.center.x + r) / cell));
      const rw0 = Math.max(0, Math.floor((h.center.z - r) / cell));
      const rw1 = Math.min(rows - 1, Math.floor((h.center.z + r) / cell));
      for (let rw = rw0; rw <= rw1; rw++) {
        for (let c = c0; c <= c1; c++) {
          const cx = (c + 0.5) * cell;
          const cz = (rw + 0.5) * cell;
          if (Math.sqrt((cx - h.center.x) ** 2 + (cz - h.center.z) ** 2) <= r + cell * 0.35) {
            const idx = rw * cols + c;
            if ((map.height[idx] as number) < topY - EPS) walkable[idx] = 0;
          }
        }
      }
      if (opaque) {
        const half = r * 0.85;
        blockers.push({
          min: { x: h.center.x - half, y: h.center.y, z: h.center.z - half },
          max: { x: h.center.x + half, y: topY, z: h.center.z + half },
          cover: 'full',
          propId: h.id,
        });
      }
      continue;
    }

    if (h.shape === 'cube' && (h.hazard === 'forcecage' || h.hazard === 'forcecageBox')) {
      for (
        let z = Math.max(0, Math.floor((h.center.z - h.radius) / cell));
        z < rows && z * cell <= h.center.z + h.radius;
        z++
      ) {
        for (
          let x = Math.max(0, Math.floor((h.center.x - h.radius) / cell));
          x < cols && x * cell <= h.center.x + h.radius;
          x++
        ) {
          if (suppressedAt((x + 0.5) * cell, (z + 0.5) * cell)) continue;
          const edge = Math.max(Math.abs((x + 0.5) * cell - h.center.x), Math.abs((z + 0.5) * cell - h.center.z));
          if (edge >= h.radius - cell / 2 && (map.height[z * cols + x] as number) < topY) walkable[z * cols + x] = 0;
        }
      }
      continue;
    }
    if (!h.end) continue;
    const half = (h.width ?? 0.3) / 2;
    const minX = Math.min(h.center.x, h.end.x) - half;
    const maxX = Math.max(h.center.x, h.end.x) + half;
    const minZ = Math.min(h.center.z, h.end.z) - half;
    const maxZ = Math.max(h.center.z, h.end.z) + half;
    const c0 = Math.max(0, Math.floor(minX / cell));
    const c1 = Math.min(cols - 1, Math.floor(maxX / cell));
    const rw0 = Math.max(0, Math.floor(minZ / cell));
    const rw1 = Math.min(rows - 1, Math.floor(maxZ / cell));
    const reach = half + cell * 0.5;
    for (let rw = rw0; rw <= rw1; rw++) {
      for (let c = c0; c <= c1; c++) {
        const cx = (c + 0.5) * cell;
        const cz = (rw + 0.5) * cell;
        if (suppressedAt(cx, cz)) continue;
        if (pointSegDist2D(cx, cz, h.center.x, h.center.z, h.end.x, h.end.z) <= reach + EPS) {
          const idx = rw * cols + c;
          if ((map.height[idx] as number) < topY - EPS) walkable[idx] = 0;
        }
      }
    }

    if (opaque) {
      const dx = h.end.x - h.center.x;
      const dz = h.end.z - h.center.z;
      const len = Math.sqrt(dx * dx + dz * dz);
      const axisAligned = Math.abs(dx) <= EPS || Math.abs(dz) <= EPS;
      if (!fields && (axisAligned || len <= cell)) {
        blockers.push({
          min: { x: minX, y: h.center.y, z: minZ },
          max: { x: maxX, y: topY, z: maxZ },
          cover: 'full',
          propId: h.id,
        });
      } else {
        const steps = Math.max(1, Math.ceil(len / cell));
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps;
          const t1 = (k + 1) / steps;
          const x0 = h.center.x + dx * t0;
          const z0 = h.center.z + dz * t0;
          const x1 = h.center.x + dx * t1;
          const z1 = h.center.z + dz * t1;
          if (suppressedAt((x0 + x1) / 2, (z0 + z1) / 2)) continue;
          blockers.push({
            min: { x: Math.min(x0, x1) - half, y: h.center.y, z: Math.min(z0, z1) - half },
            max: { x: Math.max(x0, x1) + half, y: topY, z: Math.max(z0, z1) + half },
            cover: 'full',
            propId: h.id,
          });
        }
      }
    }
  }

  return { walkable, blockers };
}

function solidWallKey(walls: HazardInstance[]): string {
  return walls
    .map(
      (h) =>
        `${h.id}|${h.hazard}|${h.spellLevel}|${h.concentrationOf}|${JSON.stringify(h.castFrom)}|${h.center.x.toFixed(3)},${h.center.y.toFixed(3)},${h.center.z.toFixed(3)}|${h.end ? `${h.end.x.toFixed(3)},${h.end.y.toFixed(3)},${h.end.z.toFixed(3)}` : ''}|${h.radius.toFixed(3)}|${(h.width ?? 0).toFixed(3)}`,
    )
    .join(';');
}

/** Перерастеризация только при смене набора препятствий или твёрдых стен. */
export function mapView(
  map: CompiledMap,
  state: Pick<GameState, 'props'> & Partial<Pick<GameState, 'hazards' | 'entities'>>,
): CompiledMap {
  const base = roots.get(map) ?? map;
  const changes = new Map<string, boolean>();
  for (const p of base.def.props) {
    if (!p.blocks) continue;
    const st = state.props[p.id];
    if (!st) continue;
    const door = /door|gate/.test(p.kind) || st.passableWhenOpen === true;
    const before = !!(p.state?.destroyed || (p.state?.open && /door|gate/.test(p.kind)));
    const after = !!((st.destroyed ?? p.state?.destroyed) || (door && (st.open ?? p.state?.open)));
    if (before !== after) changes.set(p.id, after);
  }
  const walls = state.hazards?.filter(isSolidWallHazard) ?? [];
  const panels: MapProp[] = state.hazards?.flatMap((h) => stonePanel(h) ?? []) ?? [];
  if (!changes.size && !walls.length && !panels.length) return base;

  const fields = Object.values(state.entities ?? {}).filter(bearsField);
  const globes = state.hazards?.filter((h) => h.hazard === 'globeOfInvulnerability') ?? [];
  const key = `${JSON.stringify([...changes])}#${solidWallKey([...walls, ...globes])}#${JSON.stringify(fields.map((c) => [c.pos, c.size]))}`;
  const cache = views.get(base) ?? new Map<string, CompiledMap>();
  const hit = cache.get(key);
  if (hit) return hit;

  const compiled = changes.size
    ? compileMap({
        ...base.def,
        props: base.def.props.map((p) =>
          changes.has(p.id) ? { ...p, state: { ...p.state, destroyed: changes.get(p.id) === true, open: false } } : p,
        ),
      })
    : base;

  const patched = walls.length
    ? applySolidWalls(
        compiled,
        walls,
        fields.length || globes.length ? { entities: state.entities ?? {}, hazards: globes } : undefined,
      )
    : { walkable: compiled.walkable, blockers: compiled.blockers };
  // Геймплей читает исходные определения; runtime-состояние всегда берётся из GameState.
  const view: CompiledMap = {
    def: panels.length ? { ...base.def, props: [...base.def.props, ...panels] } : base.def,
    height: compiled.height,
    walkable: patched.walkable,
    cols: compiled.cols,
    rows: compiled.rows,
    blockers: patched.blockers,
  };
  if (cache.size >= 32) cache.clear();
  cache.set(key, view);
  views.set(base, cache);
  roots.set(view, base);
  return view;
}
