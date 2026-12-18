/**
 * Поверхность «Жир» (Grease): тёмное глянцевое пятно с медленно ползущим бликом, появляется и исчезает плавно.
 * Обычная непрозрачная пятно-декаль на 2 см над полом; меш на каждую опасность.
 */
import * as THREE from 'three';

export interface SurfaceHandle {
  mesh: THREE.Mesh;
  update(t: number, dt: number): void;
  /** Убрать с затуханием; разрешается после исчезновения. */
  remove(): Promise<void>;
}

export function greaseSurface(center: THREE.Vector3, r: number): SurfaceHandle {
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
  const mat = new THREE.MeshStandardMaterial({
    color: '#1e1a10',
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  mat.name = 'scene3d.vfx.grease';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(center).add(new THREE.Vector3(0, 0.02, 0));
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  mesh.name = 'vfx:grease';
  let target = 0.85;
  let done: (() => void) | null = null;
  return {
    mesh,
    update(t, dt) {
      mat.opacity += (target - mat.opacity) * Math.min(1, dt * 3);
      mat.roughness = 0.08 + 0.05 * Math.sin(t * 0.7);
      if (target === 0 && mat.opacity < 0.02 && done) {
        done();
        done = null;
      }
    },
    remove() {
      target = 0;
      return new Promise<void>((r) => {
        done = () => {
          mesh.parent?.remove(mesh);
          geo.dispose();
          mat.dispose();
          r();
        };
      });
    },
  };
}
