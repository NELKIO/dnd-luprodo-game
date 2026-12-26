import { absentFromMap } from '../combat/antimagic';
import type { Vec3 } from '../types/core';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { cellAt, mapMeta, surfaceY } from './compileMap';
import { flatDistance, footprintRadius } from './footprint';
import { mapView } from './mapView';
import { canLand } from './nav';
import { solidWallBlocks } from './walls';

/** Return is not a walk: test the destination, not a path through a newly built wall. */
export function nearestLanding(
  state: GameState,
  c: Creature,
  map?: CompiledMap,
  allowed: (p: Vec3) => boolean = () => true,
) {
  const view = map && mapView(map, state);
  const radius = footprintRadius(c.size);
  const others = Object.values(state.entities).filter(
    (o) => o !== c && o.life.state !== 'dead' && !o.fled && !absentFromMap(state, o),
  );
  const valid = (p: Vec3) =>
    allowed(p) &&
    (!view || canLand(view, p, radius)) &&
    !solidWallBlocks(state, p, p, radius) &&
    !others.some(
      (o) => Math.abs(p.y - o.pos.y) < 1.8 && flatDistance(p, o.pos) < radius + footprintRadius(o.size) - 1e-6,
    );
  if (valid(c.pos)) return c.pos;
  const step = view?.def.cell ?? 0.5;
  const limit = view ? Math.max(view.cols, view.rows) : 16 * (others.length + state.hazards.length + 1);
  let best: Vec3 | undefined;
  let distance = Infinity;
  for (let ring = 1; ring <= limit && ring * step < distance; ring++) {
    for (let i = -ring; i < ring; i++)
      for (const [dx, dz] of [
        [i, -ring],
        [ring, i],
        [-i, ring],
        [-ring, -i],
      ] as const) {
        const p = { x: c.pos.x + dx * step, y: c.pos.y, z: c.pos.z + dz * step };
        const d = flatDistance(c.pos, p);
        if (d >= distance) continue;
        if (view) {
          const idx = cellAt(view, p.x, p.z);
          if (idx < 0) continue;
          p.y = surfaceY(view, mapMeta(view), idx, p.x, p.z);
        }
        if (valid(p)) {
          distance = d;
          best = p;
        }
      }
  }
  return best;
}
