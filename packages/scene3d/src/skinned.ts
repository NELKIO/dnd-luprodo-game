import type * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// Geometry and materials can be shared with the asset cache, but a cloned
// skeleton allocates its own bone texture on first render.
const templates = new WeakSet<THREE.Skeleton>();
export const isRigTemplate = (skeleton: THREE.Skeleton) => templates.has(skeleton);
const registered = new WeakSet<THREE.Object3D>();

export function cloneRig(source: THREE.Object3D) {
  if (!registered.has(source)) {
    source.traverse((node) => {
      const sk = node as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh && sk.skeleton) templates.add(sk.skeleton);
    });
    registered.add(source);
  }
  return clone(source);
}

export function disposeSkeletons(root: THREE.Object3D) {
  const seen = new Set<THREE.Skeleton>();
  root.traverse((node) => {
    const sk = node as THREE.SkinnedMesh;
    if (!sk.isSkinnedMesh || !sk.skeleton || templates.has(sk.skeleton) || seen.has(sk.skeleton)) return;
    seen.add(sk.skeleton);
    sk.skeleton.dispose();
  });
}
