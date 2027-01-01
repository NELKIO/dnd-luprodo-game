import * as THREE from 'three';

let shared: { geometry: THREE.CylinderGeometry; material: THREE.MeshBasicMaterial; users: number } | undefined;

/** Raycast a scaled unit cylinder. Standalone previews can outlive a battle, so ownership
 * follows live rigs (and the reusable weapon template), not a particular renderer. */
export function createCharacterCollider(radius: number, height: number, name: string) {
  shared ??= {
    geometry: new THREE.CylinderGeometry(1, 1, 1, 8),
    material: new THREE.MeshBasicMaterial({ visible: false }),
    users: 0,
  };
  const pool = shared;
  pool.users++;
  const collider = new THREE.Mesh(pool.geometry, pool.material);
  collider.name = name;
  collider.scale.set(radius, height, radius);
  collider.position.y = height / 2;
  let released = false;
  return {
    collider,
    releaseCollider() {
      if (released) return;
      released = true;
      if (--pool.users !== 0) return;
      shared = undefined;
      pool.geometry.dispose();
      pool.material.dispose();
    },
  };
}
