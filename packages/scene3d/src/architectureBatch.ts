import * as THREE from 'three';
import { bakeKitInstance, type KitContext } from './buildMap';
import { cloneSurface } from './materials/surfaces';
import { Sculpt } from './sculpt';

/** Wall sections keep their original bounds and fade materials. The opaque pass
 * uses one static vertex buffer per compatible atlas/surface. Only the index
 * ranges change when a section enters or leaves the cutaway. */
export function batchArchitecture(group: THREE.Group, kc: KitContext) {
  const buckets = new Map<string, THREE.Mesh[]>();
  group.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || Array.isArray(mesh.material) || !mesh.visible) return;
    if (
      !mesh.name.startsWith(`${group.name}:`) ||
      (!(mesh instanceof THREE.InstancedMesh) && mesh.name !== 'decor:ivy')
    )
      return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (!mat.color || mat.transparent || !mesh.geometry.hasAttribute('normal')) return;
    // These shipped kits embed byte-identical copies of the named atlases in
    // separate GLBs. Never conflate arbitrary or unnamed texture sources.
    let atlas = mat.map?.uuid ?? '';
    if (mat.map) {
      if (mesh.name.includes('kaykit-dungeon/')) atlas = 'dungeon';
      else if (mesh.name === 'decor:ivy' || mesh.name.includes('/Prop_Vine')) atlas = 'vine';
      else if (mesh.name.includes('quaternius-') && mat.map.name) atlas = mat.map.name;
    }
    const key = [
      mat.type,
      mat.userData.kind,
      atlas,
      mat.side,
      mat.alphaTest,
      mat.color.getHexString(),
      mat.emissive?.getHexString(),
      mat.emissiveIntensity,
      mat.roughness,
      mat.metalness,
      mesh.castShadow,
      mesh.receiveShadow,
      mesh.renderOrder,
    ].join(':');
    const bucket = buckets.get(key);
    if (bucket) bucket.push(mesh);
    else buckets.set(key, [mesh]);
  });
  const updates: (() => void)[] = [];
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (const parts of buckets.values()) {
    const first = parts[0];
    if (!first || parts.length < 2) continue;
    const sculpt = new Sculpt();
    let end = 0;
    const slots = parts.map((mesh) => {
      const start = end;
      const source = mesh.material;
      const inst = mesh instanceof THREE.InstancedMesh ? mesh : null;
      for (let i = 0; i < (inst?.count ?? 1); i++) {
        if (inst) {
          inst.getMatrixAt(i, matrix);
          inst.getColorAt(i, color);
        }
        const g = inst ? bakeKitInstance(mesh.geometry, matrix) : mesh.geometry.clone();
        end += g.index?.count ?? g.getAttribute('position').count;
        if (inst) sculpt.add(`#${color.getHexString()}`, g);
        else sculpt.append(g);
      }
      mesh.layers.disableAll();
      return { mesh, source, start, end, opaque: true };
    });
    const base = first.material as THREE.MeshStandardMaterial;
    const material = cloneSurface(base);
    // The skin grades the original palette on mood/preset changes.
    material.color = base.color;
    material.vertexColors = true;
    const geometry = sculpt.geometry();
    const draw = new THREE.Mesh(geometry, material);
    draw.name = `${group.name}:atlas:${material.userData.kind}`;
    draw.castShadow = first.castShadow;
    draw.receiveShadow = first.receiveShadow;
    draw.renderOrder = first.renderOrder;
    group.add(draw);
    kc.onMesh?.(material.userData.kind, draw);
    if (!parts.some((mesh) => mesh.parent?.userData.occluder)) continue;
    const index = geometry.getIndex() as THREE.BufferAttribute;
    const original = index.array.slice();
    updates.push(() => {
      let changed = false;
      for (const slot of slots) {
        const opaque = slot.mesh.material === slot.source;
        if (slot.opaque === opaque) continue;
        slot.opaque = opaque;
        slot.mesh.layers.mask = opaque ? 0 : 1;
        changed = true;
      }
      if (!changed) return;
      let cursor = 0;
      for (const slot of slots) {
        if (!slot.opaque) continue;
        index.array.set(original.subarray(slot.start, slot.end), cursor);
        cursor += slot.end - slot.start;
      }
      geometry.setDrawRange(0, cursor);
      index.needsUpdate = true;
    });
  }
  return () => {
    for (const update of updates) update();
  };
}
