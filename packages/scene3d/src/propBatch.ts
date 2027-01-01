import * as THREE from 'three';
import { batchArchitecture } from './architectureBatch';
import type { BuiltKit, KitContext } from './buildMap';
import { mergeIvy } from './decor';
import { PROP_PROXY_LAYER, type PropView } from './props';

// A ray to the hero can cross the supporting wall without crossing the narrow
// cloth. Attach it to the nearest actual wall segment, not a second fade test.
function mountBanners(props: readonly PropView[], kit: THREE.Group) {
  const banners = props.filter((p) => p.kind === 'banner' || p.kind === 'banner_royal');
  if (!banners.length) return;
  const walls = kit.children
    .filter((g) => g.userData.occluder && g.children.some((m) => m.name.includes('/wall')))
    .map((wall) => ({ wall, bounds: new THREE.Box3().setFromObject(wall) }));
  const mount = new THREE.Vector3();
  for (const { root } of banners) {
    root.getWorldPosition(mount);
    let support: THREE.Object3D | undefined;
    let nearest = 0.85;
    for (const { wall, bounds } of walls) {
      const d = bounds.distanceToPoint(mount);
      if (d >= nearest) continue;
      support = wall;
      nearest = d;
    }
    support?.attach(root);
  }
}

const kinds = new Set(['crate', 'barrel_oil', 'torch', 'desk', 'bookshelf', 'brazier']);

/** Preserve each prop's own pick / ink / cutaway mesh and ID. Only the opaque,
 * unfaded population uses the common draw; a fading shelf temporarily renders
 * its own correctly graded transparent material. No new materials on orbit. */
export function batchArenaProps(
  root: THREE.Group,
  props: readonly PropView[],
  kit: THREE.Group,
  decor: BuiltKit,
  kc: KitContext,
  instanceProps: boolean,
): () => void {
  mountBanners(props, kit);
  mergeIvy(decor, kc);
  // Legacy OutlineEffect takes over layer 0 when a selection changes.
  if (!instanceProps) return () => {};
  const updates = [batchArchitecture(kit, kc), batchArchitecture(decor.group, kc)];
  const groups = new Map<string, THREE.Mesh[]>();
  for (const view of props) {
    if (!kinds.has(view.kind)) continue;
    for (const mesh of view.meshes) {
      if (mesh instanceof THREE.SkinnedMesh || Array.isArray(mesh.material)) continue;
      // Imported primitives are shared already. Carved parts are identical by
      // construction, with each collision fit expressed by its own transform.
      const imported = view.kind === 'crate' || (view.kind === 'torch' && mesh.name !== 'torch:lantern');
      const key = `${view.kind}:${imported ? mesh.geometry.uuid : mesh.name}:${mesh.material.uuid}`;
      const group = groups.get(key);
      if (group) group.push(mesh);
      else groups.set(key, [mesh]);
    }
  }
  const relative = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  for (const [key, parts] of groups) {
    const first = parts[0];
    if (!first || parts.length < 2 || Array.isArray(first.material)) continue;
    const material = first.material;
    const draw = new THREE.InstancedMesh(first.geometry, material, parts.length);
    draw.name = `props:${key.split(':')[0]}:${first.name}`;
    draw.castShadow = first.castShadow;
    draw.receiveShadow = first.receiveShadow;
    draw.renderOrder = first.renderOrder;
    root.add(draw);
    const animated = first.name === 'forge:fire';
    const puddle = key.startsWith('barrel_oil:') && material.transparent;
    const active = new Uint8Array(parts.length);
    for (const mesh of parts) {
      mesh.userData.batchedProxy = true;
      if (mesh.geometry !== first.geometry) {
        mesh.geometry.dispose();
        mesh.geometry = first.geometry;
      }
    }
    let initialized = false;
    function sync() {
      // Point the proxy at the ordinary pass only during an independent fade.
      let dirty = !initialized || animated;
      for (let i = 0; i < parts.length; i++) {
        const m = parts[i] as THREE.Mesh;
        const batched = m.material === material;
        const enabled = Number(batched && m.visible);
        if (initialized && active[i] === enabled) continue;
        active[i] = enabled;
        if (m.visible) m.layers.set(batched ? PROP_PROXY_LAYER : 0);
        else m.layers.disableAll();
        dirty = true;
      }
      if (puddle) {
        // A broken barrel leaves an enlarged stain even after its solid slot disappears.
        for (const m of parts) {
          if (m.userData.puddleScale === m.scale.x) continue;
          m.userData.puddleScale = m.scale.x;
          dirty = true;
        }
      }
      if (!dirty) return;
      inverse.copy(root.matrixWorld).invert();
      draw.count = 0;
      for (let i = 0; i < parts.length; i++) {
        if (!active[i]) continue;
        const mesh = parts[i] as THREE.Mesh;
        mesh.updateWorldMatrix(true, false);
        draw.setMatrixAt(draw.count++, relative.multiplyMatrices(inverse, mesh.matrixWorld));
      }
      draw.instanceMatrix.needsUpdate = true;
      draw.visible = draw.count > 0;
      draw.computeBoundingSphere();
      initialized = true;
    }
    sync();
    if (animated || /^(barrel_oil|bookshelf|desk):/.test(key)) updates.push(sync);
    kc.onMesh?.(material.userData.kind, draw);
  }
  return () => {
    for (let i = 0; i < updates.length; i++) updates[i]?.();
  };
}
