/**
 * Поверхность-лужа (жир, лёд, кислота…): глянцевое пятно с неровным краем и медленно ползущим бликом, появляется и
 * исчезает плавно. Прозрачная декаль на 3 см над полом; меш на каждую опасность. Материал даёт вызывающий
 * (из фабрики материалов сцены — с хуком скина); лужа владеет им и освобождает при удалении.
 */
import * as THREE from 'three';

export interface SurfaceHandle {
  mesh: THREE.Mesh;
  update(t: number, dt: number): void;
  /** Новый центр и радиус (`hazard changed`). */
  setShape(center: THREE.Vector3, r: number): void;
  /** Убрать с затуханием; разрешается после исчезновения. */
  remove(): Promise<void>;
  /** Убрать сразу (повторный вызов — без эффекта). */
  dispose(): void;
}

function blobGeometry(r: number): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(r, 40);
  geo.rotateX(-Math.PI / 2);
  // Неровный край.
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 1; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const k = 0.86 + 0.1 * Math.sin(a * 5 + 1.3) + 0.05 * Math.sin(a * 11);
    pos.setXYZ(i, x * k, 0, z * k);
  }
  return geo;
}

export function greaseSurface(center: THREE.Vector3, r: number, mat: THREE.Material): SurfaceHandle {
  const safeRadius = (r: number): number => (Number.isFinite(r) && r > 0 ? r : 0.1);
  const geo = blobGeometry(1);
  const peak = mat.opacity < 1 ? mat.opacity : 0.85;
  mat.transparent = true;
  mat.opacity = 0;
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  const std = mat as THREE.MeshStandardMaterial;
  const baseRough = std.isMeshStandardMaterial ? std.roughness : 0;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(center).add(new THREE.Vector3(0, 0.03, 0));
  mesh.scale.setScalar(safeRadius(r));
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  mesh.name = 'vfx:grease';
  let target = peak;
  let done: (() => void) | null = null;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    mesh.parent?.remove(mesh);
    geo.dispose();
    mat.dispose();
    const d = done;
    done = null;
    d?.();
  };
  return {
    mesh,
    update(t, dt) {
      if (disposed) return;
      mat.opacity += (target - mat.opacity) * Math.min(1, dt * 3);
      if (std.isMeshStandardMaterial) std.roughness = baseRough + 0.05 * Math.sin(t * 0.7);
      if (target === 0 && mat.opacity < 0.02 && done) dispose();
    },
    setShape(c, radius) {
      mesh.position.copy(c).add(new THREE.Vector3(0, 0.03, 0));
      mesh.scale.setScalar(safeRadius(radius));
    },
    remove() {
      if (disposed) return Promise.resolve();
      target = 0;
      return new Promise<void>((res) => {
        done = res;
      });
    },
    dispose,
  };
}
