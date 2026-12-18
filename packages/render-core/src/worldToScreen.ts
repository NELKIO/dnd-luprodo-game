/**
 * Проекция мир ↔ экран без DOM: `worldToScreen` (для `FloatingText` и подписей UI) и обратный луч `screenToRay`
 * (для пикинга). Экран — CSS-пиксели от левого верхнего угла области рендера.
 */
import type { Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { ScreenPoint } from './types';

/**
 * Проекция точки матрицей `viewProj` (column-major, как `Matrix4.elements`).
 * `visible` — точка перед камерой и внутри кадра (включая ближнюю/дальнюю плоскости). Для точек за камерой
 * `x, y` не имеют смысла.
 */
export function projectToScreen(
  m: ArrayLike<number>,
  width: number,
  height: number,
  p: Vec3,
  out: ScreenPoint = { x: 0, y: 0, visible: false },
): ScreenPoint {
  const { x, y, z } = p;
  const cx = (m[0] as number) * x + (m[4] as number) * y + (m[8] as number) * z + (m[12] as number);
  const cy = (m[1] as number) * x + (m[5] as number) * y + (m[9] as number) * z + (m[13] as number);
  const cz = (m[2] as number) * x + (m[6] as number) * y + (m[10] as number) * z + (m[14] as number);
  const cw = (m[3] as number) * x + (m[7] as number) * y + (m[11] as number) * z + (m[15] as number);
  if (cw <= 1e-9) {
    out.x = Number.NaN;
    out.y = Number.NaN;
    out.visible = false;
    return out;
  }
  const nx = cx / cw;
  const ny = cy / cw;
  const nz = cz / cw;
  out.x = ((nx + 1) / 2) * width;
  out.y = ((1 - ny) / 2) * height;
  out.visible = nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1 && nz >= -1 && nz <= 1;
  return out;
}

const viewProj = new THREE.Matrix4();

/**
 * Мир → экран для камеры (её `matrixWorldInverse` должен быть актуален: риги обновляют его в `update`,
 * `WebGLRenderer.render` — перед кадром). `out` — для вызова каждый кадр без аллокаций.
 */
export function worldToScreen(
  camera: THREE.Camera,
  size: { width: number; height: number },
  p: Vec3,
  out?: ScreenPoint,
): ScreenPoint {
  viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return projectToScreen(viewProj.elements, size.width, size.height, p, out);
}

const near = new THREE.Vector3();
const far = new THREE.Vector3();

/**
 * Экран → луч в мире: `origin` на ближней плоскости, `dir` — единичный. Работает для перспективной и ортографической
 * камер (для орто лучи параллельны).
 */
export function screenToRay(
  camera: THREE.Camera,
  size: { width: number; height: number },
  x: number,
  y: number,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
): void {
  const nx = (x / size.width) * 2 - 1;
  const ny = 1 - (y / size.height) * 2;
  near.set(nx, ny, -1).unproject(camera);
  far.set(nx, ny, 1).unproject(camera);
  origin.copy(near);
  dir.subVectors(far, near).normalize();
}
