import type { ContentBundle } from '../types/content';
import type { Vec3 } from '../types/core';
import type { MapProp } from '../types/map';
import type { GameState, HazardInstance } from '../types/state';

/** Each 10-foot stone panel is also a targetable prop; force walls have no prop. */
export function stonePanel(h: HazardInstance): MapProp | undefined {
  if (h.hazard !== 'wallOfStone' || !h.end) return;
  return {
    id: h.id,
    kind: 'stonePanel',
    rotY: 0,
    pos: { x: (h.center.x + h.end.x) / 2, y: h.center.y, z: (h.center.z + h.end.z) / 2 },
  };
}
export function wallPanels(h: HazardInstance): HazardInstance[] {
  const end = h.end;
  if (!end || h.hazard !== 'wallOfStone') return [h];
  const count = Math.ceil(h.radius / 3);
  const at = (i: number) => ({
    x: h.center.x + ((end.x - h.center.x) * i) / count,
    y: h.center.y,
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

/** Clip a swept segment in wall-local coordinates, including the two end caps. */
export function wallBlocks(
  state: GameState,
  content: ContentBundle,
  from: Vec3,
  to: Vec3,
  flag: 'blocksMovement' | 'blocksProjectiles' | 'blocksSight',
  except?: string,
): boolean {
  for (const h of state.hazards) {
    if (h.id === except || !h.end || !content.hazards[h.hazard]?.[flag]) continue;
    const dx = h.end.x - h.center.x,
      dz = h.end.z - h.center.z;
    const length = Math.sqrt(dx * dx + dz * dz);
    if (!length) continue;
    const u = dx / length,
      v = dz / length,
      half = (h.width ?? 0.3) / 2;
    const x = from.x - h.center.x,
      z = from.z - h.center.z;
    const a = x * u + z * v,
      b = z * u - x * v;
    const vx = to.x - from.x,
      vz = to.z - from.z;
    const da = vx * u + vz * v,
      db = vz * u - vx * v;
    // A wall created across an occupied tile must allow an exit on the same side.
    if (flag === 'blocksMovement' && a >= 0 && a <= length && Math.abs(b) <= half && b * db >= 0) continue;
    let enter = 0,
      exit = 1;
    const clip = (start: number, d: number, min: number, max: number) => {
      if (Math.abs(d) < 1e-8) return start >= min && start <= max;
      const p = (min - start) / d,
        q = (max - start) / d;
      enter = Math.max(enter, Math.min(p, q));
      exit = Math.min(exit, Math.max(p, q));
      return enter <= exit;
    };
    if (clip(a, da, 0, length) && clip(b, db, -half, half)) return true;
  }
  return false;
}
