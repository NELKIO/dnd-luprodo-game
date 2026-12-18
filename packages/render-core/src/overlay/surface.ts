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

/** Геометрия поверхности карты (своя у каждого слоя; освобождает владелец слоя). */
export function createSurfaceGeometry(map: CompiledMap): THREE.BufferGeometry {
  return surfaceGeometryFromArrays(buildSurfaceArrays(map));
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
