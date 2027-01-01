/**
 * Поверхность для декалей: верх каждой клетки heightfield — отдельный квад (рампы и лестницы — наклонные),
 * без вертикальных боков. AoE и кольца рисуются шейдером по мировой позиции фрагмента, поэтому сами ложатся на
 * рельеф (галерея, лестница, щебень) и не красят стены уступов. Геометрия строится один раз на карту.
 *
 * `aFloor`: 1 — «пол» (проходимая клетка или клетка с пропом на уровне соседей), 0 — верх стены/колонны
 * (кольца там не рисуются, чтобы не висеть дугами на 5 м).
 */
import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import { surfaceInCell } from '../picking';

/** Квад клетки `i = row · cols + col`: вершины `4i … 4i+3` (позиции — `12i … 12i+11`). */
export interface SurfaceArrays {
  positions: Float32Array;
  floor: Float32Array;
  index: Uint32Array;
}

/** Порог «поднятой» клетки над самым низким соседом в окне 5×5, м. */
const RAISED = 0.5;

function floorMask(map: CompiledMap): Uint8Array {
  const { cols, rows, height, walkable } = map;
  const out = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (walkable[i] === 1) {
        out[i] = 1;
        continue;
      }
      let lowest = Number.POSITIVE_INFINITY;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          lowest = Math.min(lowest, height[rr * cols + cc] as number);
        }
      }
      out[i] = (height[i] as number) - lowest > RAISED ? 0 : 1;
    }
  }
  return out;
}

export function buildSurfaceArrays(map: CompiledMap): SurfaceArrays {
  const { cols, rows } = map;
  const cell = map.def.cell;
  const n = cols * rows;
  const positions = new Float32Array(n * 4 * 3);
  const floor = new Float32Array(n * 4);
  const index = new Uint32Array(n * 6);
  const mask = floorMask(map);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const x0 = c * cell;
      const x1 = x0 + cell;
      const z0 = r * cell;
      const z1 = z0 + cell;
      const corners: [number, number][] = [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ];
      for (let k = 0; k < 4; k++) {
        const [x, z] = corners[k] as [number, number];
        const v = (i * 4 + k) * 3;
        positions[v] = x;
        positions[v + 1] = surfaceInCell(map, c, r, x, z);
        positions[v + 2] = z;
        floor[i * 4 + k] = mask[i] as number;
      }
      const b = i * 4;
      const t = i * 6;
      // Обход против часовой при взгляде сверху (+Y): (0, 3, 2), (0, 2, 1).
      index[t] = b;
      index[t + 1] = b + 3;
      index[t + 2] = b + 2;
      index[t + 3] = b;
      index[t + 4] = b + 2;
      index[t + 5] = b + 1;
    }
  }
  return { positions, floor, index };
}

/** Shared with scene3d's procedural stair mesh and fitted carpets. */
export const stairCount = (height: number, riser = 0.25) => Math.max(1, Math.round(height / riser));

/**
 * The navigation surface is a slope, up to a full riser below the visible steps.
 * Replace just those cells with flat treads for the GPU; keep the indexed 4-vertex
 * cell layout of the source arrays intact for highlights and height queries.
 */
function fitTreads(map: CompiledMap, a: SurfaceArrays): SurfaceArrays {
  const { cell, brushes } = map.def;
  const treads: number[] = [];
  const replaced = new Set<number>();
  for (const { kind, min, max, rotY = 0 } of brushes) {
    if (kind !== 'stairs') continue;
    const turn = ((rotY % 360) + 360) % 360;
    const alongX = turn === 90 || turn === 270;
    const axis = alongX ? 'x' : 'z';
    const count = stairCount(max.y - min.y);
    const run = (max[axis] - min[axis]) / count;
    for (let step = 0; step < count; step++) {
      const from = min[axis] + step * run;
      const to = from + run;
      const y = min.y + ((turn >= 180 ? count - step : step + 1) * (max.y - min.y)) / count;
      const x0 = alongX ? from : min.x,
        x1 = alongX ? to : max.x;
      const z0 = alongX ? min.z : from,
        z1 = alongX ? max.z : to;
      // A wall, pillar or higher platform can interrupt a staircase.
      for (let r = Math.max(0, Math.floor(z0 / cell)); r < Math.min(map.rows, z1 / cell); r++) {
        for (let c = Math.max(0, Math.floor(x0 / cell)); c < Math.min(map.cols, x1 / cell); c++) {
          const i = r * map.cols + c;
          const base = i * 12;
          if (!a.floor[4 * i] || a.positions[base + 1] === a.positions[base + 7]) continue;
          const left = Math.max(x0, c * cell),
            right = Math.min(x1, (c + 1) * cell);
          const near = Math.max(z0, r * cell),
            far = Math.min(z1, (r + 1) * cell);
          if (right - left < 1e-6 || far - near < 1e-6) continue;
          replaced.add(i);
          treads.push(left, y, near, right, y, near, right, y, far, left, y, far);
        }
      }
    }
  }
  if (!treads.length) return a;
  const positions = new Float32Array(a.positions.length + treads.length);
  positions.set(a.positions);
  positions.set(treads, a.positions.length);
  const floor = new Float32Array(positions.length / 3);
  floor.set(a.floor);
  floor.fill(1, a.floor.length);
  const index = new Uint32Array((floor.length / 4 - replaced.size) * 6);
  let offset = 0;
  for (let b = 0; b < floor.length; b += 4) {
    if (replaced.has(b / 4)) continue;
    index.set([b, b + 3, b + 2, b, b + 2, b + 1], offset);
    offset += 6;
  }
  return { positions, floor, index };
}

/** Геометрия поверхности карты (своя у каждого слоя; освобождает владелец слоя). */
export function createSurfaceGeometry(map: CompiledMap, arrays = buildSurfaceArrays(map)): THREE.BufferGeometry {
  return surfaceGeometryFromArrays(fitTreads(map, arrays));
}

/** Геометрия из готовых массивов (слой строит их один раз и делит с подсветками). */
export function surfaceGeometryFromArrays(a: SurfaceArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3));
  g.setAttribute('aFloor', new THREE.BufferAttribute(a.floor, 1));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
