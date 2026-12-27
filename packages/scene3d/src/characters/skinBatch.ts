import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A KayKit limb has its own inverse bind matrices even when it uses exactly the
// same bones as the torso. Compact *per primitive*, never deduplicate by Bone.
function combine(parts: THREE.SkinnedMesh[]) {
  const geometry = mergeGeometries(parts.map((p) => p.geometry));
  if (!geometry) return;
  const indices = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const bones: THREE.Bone[] = [];
  const inverses: THREE.Matrix4[] = [];
  let offset = 0;
  for (const part of parts) {
    const palette = new Map<number, number>();
    const end = offset + part.geometry.getAttribute('position').count;
    for (; offset < end; offset++) {
      for (let j = 0; j < 4; j++) {
        if (!weights.getComponent(offset, j)) {
          indices.setComponent(offset, j, 0);
          continue;
        }
        const old = indices.getComponent(offset, j);
        let slot = palette.get(old);
        if (slot === undefined) {
          const bone = part.skeleton.bones[old];
          const inverse = part.skeleton.boneInverses[old];
          if (!bone || !inverse || bones.length >= 256) {
            geometry.dispose();
            return;
          }
          slot = bones.length;
          palette.set(old, slot);
          bones.push(bone);
          inverses.push(inverse);
        }
        indices.setComponent(offset, j, slot);
      }
    }
  }
  return { geometry, skeleton: new THREE.Skeleton(bones, inverses) };
}

// Borrow the first mesh so outline layers and object identity survive a switch.
// Translucent stealth needs the original per-object depth sort, not one draw.
const switches = new WeakMap<THREE.Object3D, (enabled: boolean) => void>();
export function setSkinBatch(model: THREE.Object3D, enabled: boolean) {
  switches.get(model)?.(enabled);
}

export function batchSkin(model: THREE.Object3D, meshes: THREE.Mesh[], clips: THREE.AnimationClip[]) {
  // Keep secondary materials (e.g. glowing skeleton eyes) independent.
  const skins = meshes.filter((m): m is THREE.SkinnedMesh => m instanceof THREE.SkinnedMesh && m.visible);
  const parts = skins.filter((m) => m.material === skins[0]?.material);
  const first = parts[0];
  const parent = first?.parent;
  if (!parent || !first || parts.length < 2 || Array.isArray(first.material) || first.material.transparent) return;
  for (const p of parts) {
    const g = p.geometry;
    if (p.matrixAutoUpdate) p.updateMatrix();
    if (
      p.parent !== parent ||
      p.children.length ||
      p.material !== first.material ||
      p.renderOrder !== first.renderOrder ||
      p.bindMode !== first.bindMode ||
      !p.bindMatrix.equals(first.bindMatrix) ||
      !p.matrix.equals(first.matrix) ||
      !p.skeleton ||
      p.skeleton.boneTexture ||
      p.frustumCulled ||
      g.groups.length ||
      g.drawRange.start ||
      g.drawRange.count !== Infinity ||
      Object.keys(g.morphAttributes).length ||
      !g.index ||
      g.attributes.skinIndex?.itemSize !== 4 ||
      g.attributes.skinWeight?.itemSize !== 4 ||
      clips.some((clip) => clip.tracks.some((t) => t.name.startsWith(`${p.name}.`)))
    )
      return;
  }
  const batch = combine(parts);
  if (!batch) return;
  const geometry = first.geometry;
  const skeleton = first.skeleton;
  const tail = parts.slice(1).map((part) => ({ part, index: meshes.indexOf(part) }));
  let active = false;
  const toggle = (enabled: boolean) => {
    if (active === enabled) return;
    active = enabled;
    first.geometry = enabled ? batch.geometry : geometry;
    first.skeleton = enabled ? batch.skeleton : skeleton;
    // Three initializes both caches to null; invalidate them on each geometry change.
    Object.assign(first, { boundingBox: null, boundingSphere: null });
    if (enabled) {
      for (let i = tail.length - 1; i >= 0; i--) {
        const { part, index } = tail[i] as (typeof tail)[number];
        part.removeFromParent();
        meshes.splice(index, 1);
      }
    } else {
      for (const { part, index } of tail) {
        parent.add(part);
        meshes.splice(index, 0, part);
      }
    }
  };
  switches.set(model, toggle);
  toggle(true);
  return () => {
    switches.delete(model);
    toggle(false);
    batch.skeleton.dispose();
    batch.geometry.dispose();
  };
}
