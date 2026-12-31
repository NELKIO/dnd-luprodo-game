/**
 * Система прозрачного выреза препятствий (occlusion cutaway) без покадровых аллокаций:
 * объекты сцены с `userData.occluder = true` (арки, сегменты высоких стен, колонны, кроны сакуры, деревья)
 * кешируются вместе с мировыми AABB своих мешей. В кадре проверяются отрезки от активной камеры до торса и головы
 * каждого живого видимого существа; загораживающий объект плавно гасит непрозрачность к `fadedOpacity` (~0,28)
 * с `transparent = true, depthWrite = false`, а при освобождении линии взгляда плавно возвращается к исходному
 * общему материалу. Клоны создаются при прогреве до первого кадра и освобождаются в `dispose()`.
 */
import * as THREE from 'three';
import { compileMaterials } from './compileMaterials';
import { cloneSurface } from './materials/surfaces';

const EPS = 1e-8;
/** Отступ перед центром существа (м), чтобы стена позади бойца не затухала. */
const TARGET_STOP_MARGIN = 0.25;
/** Порог возврата к исходному непрозрачному материалу. */
const RESTORE_THRESHOLD = 0.995;

export interface OcclusionOptions {
  /** Целевая непрозрачность при перекрытии бойца (по умолчанию 0,28). */
  fadedOpacity?: number;
  /** Скорость экспоненциального сглаживания, 1/с (по умолчанию 14). */
  fadeSpeed?: number;
  /** Высота точки торса над ногами существа, м (по умолчанию 1,0). */
  torsoHeight?: number;
  /** Высота точки головы над ногами существа, м (по умолчанию 1,55). */
  headHeight?: number;
}

export interface OcclusionTarget {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly height?: number;
}

export interface OcclusionCutaway {
  /** Пересканировать `root` на предмет узлов с `userData.occluder === true` и обновить кеш мировых боксов. */
  refresh(): void;
  /** Compile with the real instance attributes, fog, lighting and render target. */
  warmup(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene): Promise<void>;
  /** Обновить прозрачность всех окклюдеров. Ноль аллокаций в установившемся кадре. */
  update(dt: number, camera: THREE.Camera, targets: readonly OcclusionTarget[], targetCount: number): void;
  /** Число отслеживаемых групп-окклюдеров. */
  readonly count: number;
  /** Вернуть исходные материалы и освободить все лениво склонированные материалы. */
  dispose(): void;
}

interface MeshSlot {
  mesh: THREE.Mesh;
  orig: THREE.Material | THREE.Material[];
  origOpacity: number[];
  fade: THREE.Material | THREE.Material[] | null;
}

interface OccluderEntry {
  object: THREE.Object3D;
  slots: MeshSlot[];
  boxes: THREE.Box3[];
  unionBox: THREE.Box3;
  opacity: number;
  faded: boolean;
}

/**
 * Проверка пересечения отрезка `P(t) = A + t·(B − A)` при `t ∈ [tMinInit, tMaxInit]` с AABB (метод слэбов).
 * Ноль аллокаций.
 */
export function segmentIntersectsBox3(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: THREE.Box3,
  tMinInit = 0,
  tMaxInit = 1,
): boolean {
  if (!Number.isFinite(ax + ay + az + bx + by + bz) || box.isEmpty() || tMaxInit < tMinInit) return false;
  let tmin = tMinInit;
  let tmax = tMaxInit;

  const dx = bx - ax;
  if (Math.abs(dx) < EPS) {
    if (ax < box.min.x || ax > box.max.x) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (box.min.x - ax) * inv;
    let t2 = (box.max.x - ax) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  const dy = by - ay;
  if (Math.abs(dy) < EPS) {
    if (ay < box.min.y || ay > box.max.y) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (box.min.y - ay) * inv;
    let t2 = (box.max.y - ay) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  const dz = bz - az;
  if (Math.abs(dz) < EPS) {
    if (az < box.min.z || az > box.max.z) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (box.min.z - az) * inv;
    let t2 = (box.max.z - az) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  return true;
}

function isObjectVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function computeMeshWorldBox(mesh: THREE.Mesh): THREE.Box3 | null {
  mesh.updateWorldMatrix(true, false);
  if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
    const im = mesh as THREE.InstancedMesh;
    if (im.count <= 0) return null;
    if (!im.boundingBox) im.computeBoundingBox();
    if (!im.boundingBox || im.boundingBox.isEmpty()) return null;
    return im.boundingBox.clone().applyMatrix4(im.matrixWorld);
  }
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  if (!mesh.geometry.boundingBox || mesh.geometry.boundingBox.isEmpty()) return null;
  return mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
}

function cloneForFade(src: THREE.Material): THREE.Material {
  const mat = cloneSurface(src);
  mat.transparent = true;
  mat.depthWrite = false;
  return mat;
}

function syncMaterialColor(dst: THREE.Material, src: THREE.Material): void {
  const dColor = (dst as THREE.MeshToonMaterial).color;
  const sColor = (src as THREE.MeshToonMaterial).color;
  if (dColor?.isColor && sColor?.isColor) dColor.copy(sColor);
}

function ensureFadeMaterial(slot: MeshSlot): THREE.Material | THREE.Material[] {
  if (!slot.fade) {
    slot.fade = Array.isArray(slot.orig) ? slot.orig.map(cloneForFade) : cloneForFade(slot.orig);
  }
  return slot.fade;
}

function syncFadeColors(slot: MeshSlot): void {
  if (!slot.fade) return;
  if (Array.isArray(slot.fade) && Array.isArray(slot.orig)) {
    for (let i = 0; i < slot.fade.length; i++) {
      syncMaterialColor(slot.fade[i] as THREE.Material, slot.orig[i] as THREE.Material);
    }
  } else if (!Array.isArray(slot.fade) && !Array.isArray(slot.orig)) {
    syncMaterialColor(slot.fade, slot.orig);
  }
}

function applyFadeOpacity(slot: MeshSlot, factor: number): void {
  const fade = ensureFadeMaterial(slot);
  if (slot.mesh.material !== fade) {
    slot.mesh.material = fade;
  }
  syncFadeColors(slot);
  if (Array.isArray(fade)) {
    for (let i = 0; i < fade.length; i++) {
      const m = fade[i] as THREE.Material;
      m.opacity = factor * (slot.origOpacity[i] ?? 1);
      m.transparent = true;
      m.depthWrite = false;
    }
  } else {
    fade.opacity = factor * (slot.origOpacity[0] ?? 1);
    fade.transparent = true;
    fade.depthWrite = false;
  }
}

function restoreSlot(slot: MeshSlot): void {
  if (slot.mesh.material === slot.fade) {
    slot.mesh.material = slot.orig;
  }
}

function disposeSlotFade(slot: MeshSlot): void {
  restoreSlot(slot);
  if (!slot.fade) return;
  if (Array.isArray(slot.fade)) {
    for (const m of slot.fade) m.dispose();
  } else {
    slot.fade.dispose();
  }
  slot.fade = null;
}

export function createOcclusionCutaway(root: THREE.Object3D, opts: OcclusionOptions = {}): OcclusionCutaway {
  const fadedOpacity = opts.fadedOpacity ?? 0.28;
  const fadeSpeed = opts.fadeSpeed ?? 14;
  const torsoHeight = opts.torsoHeight ?? 1.0;
  const headHeight = opts.headHeight ?? 1.55;

  const byObject = new Map<THREE.Object3D, OccluderEntry>();
  const entries: OccluderEntry[] = [];
  const camPos = new THREE.Vector3();
  const back = new THREE.Vector3();
  // Each camera→target segment is shared by all occluders, even on an orthographic rig.
  const rays: { a: THREE.Vector3; b: THREE.Vector3; end: number }[] = [];
  function prepareRay(index: number, x: number, y: number, z: number, target: OcclusionTarget, height: number) {
    rays[index] ??= { a: new THREE.Vector3(), b: new THREE.Vector3(), end: 0 };
    const ray = rays[index];
    ray.a.set(x, y, z);
    ray.b.set(target.x, height, target.z);
    const len = ray.a.distanceTo(ray.b);
    ray.end = len < TARGET_STOP_MARGIN + 0.05 ? 0 : Math.max(0.05, 1 - TARGET_STOP_MARGIN / len);
  }
  let lastRootChildren = -1;

  function buildEntry(obj: THREE.Object3D, prev?: OccluderEntry): OccluderEntry | null {
    const old = new Map(prev?.slots.map((s) => [s.mesh, s]));
    const slots: MeshSlot[] = [];
    const boxes: THREE.Box3[] = [];
    const unionBox = new THREE.Box3();
    obj.traverse((n) => {
      const m = n as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const box = computeMeshWorldBox(m);
      if (!box) return;
      const existing = old.get(m);
      if (existing && (m.material === existing.orig || m.material === existing.fade)) {
        slots.push(existing);
        old.delete(m);
      } else {
        const orig = m.material;
        const origOpacity = Array.isArray(orig) ? orig.map((mat) => mat.opacity) : [orig.opacity];
        slots.push({ mesh: m, orig, origOpacity, fade: null });
      }
      boxes.push(box);
      unionBox.union(box);
    });
    for (const slot of old.values()) disposeSlotFade(slot);
    if (!slots.length || unionBox.isEmpty()) return null;
    return { object: obj, slots, boxes, unionBox, opacity: 1, faded: false };
  }

  function refresh() {
    root.updateMatrixWorld(true);
    const found = new Set<THREE.Object3D>();
    const visit = (node: THREE.Object3D) => {
      if (node.userData?.occluder === true) {
        found.add(node);
        // Не уходим внутрь помеченной группы-окклюдера: она гасится целиком.
        return;
      }
      const children = node.children;
      for (let i = 0; i < children.length; i++) visit(children[i] as THREE.Object3D);
    };
    visit(root);

    // Удалить исчезнувшие окклюдеры и освободить их клоны.
    for (const [obj, entry] of byObject) {
      if (!found.has(obj)) {
        for (const s of entry.slots) disposeSlotFade(s);
        byObject.delete(obj);
      }
    }

    // A refresh also invalidates cached transforms and nested meshes. Never clone a fade clone.
    for (const obj of found) {
      const prev = byObject.get(obj);
      const entry = buildEntry(obj, prev);
      if (!entry) {
        byObject.delete(obj);
        continue;
      }
      if (prev?.faded) {
        entry.opacity = prev.opacity;
        entry.faded = true;
        for (const slot of entry.slots) applyFadeOpacity(slot, entry.opacity);
      }
      byObject.set(obj, entry);
    }

    entries.length = 0;
    for (const entry of byObject.values()) entries.push(entry);
    lastRootChildren = root.children.length;
  }

  function hitsEntry(
    entry: OccluderEntry,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    tMax: number,
  ): boolean {
    if (!tMax) return false;
    if (!segmentIntersectsBox3(ax, ay, az, bx, by, bz, entry.unionBox, 0, tMax)) return false;
    const boxes = entry.boxes;
    for (let b = 0; b < boxes.length; b++) {
      if (
        segmentIntersectsBox3(ax, ay, az, bx, by, bz, boxes[b] as THREE.Box3, 0, tMax) &&
        isObjectVisible((entry.slots[b] as MeshSlot).mesh)
      )
        return true;
    }
    return false;
  }

  return {
    refresh,
    async warmup(renderer, camera, scene) {
      // Both compile paths capture the drawables synchronously.
      // Restore bindings before yielding; never reparent or clone scene nodes.
      const batch = new THREE.Group();
      try {
        for (const entry of entries)
          for (const slot of entry.slots) {
            slot.mesh.material = ensureFadeMaterial(slot);
            batch.children.push(slot.mesh);
          }
        if (batch.children.length) return compileMaterials(renderer, batch, camera, scene);
      } finally {
        for (const entry of entries) if (!entry.faded) for (const slot of entry.slots) restoreSlot(slot);
      }
    },
    get count() {
      return entries.length;
    },
    update(dt, camera, targets, targetCount) {
      if (!Number.isFinite(dt) || dt < 0) return;
      if (root.children.length !== lastRootChildren) refresh();
      if (!entries.length) return;
      camera.getWorldPosition(camPos);
      // Orthographic sightlines are parallel, not rays converging on the camera position.
      const ortho = (camera as THREE.OrthographicCamera).isOrthographicCamera;
      if (ortho) camera.getWorldDirection(back).negate();
      const d = Math.min(0.1, Math.max(0, dt));
      const k = d > 0 ? 1 - Math.exp(-fadeSpeed * d) : 1;

      let count = 0;
      for (let j = 0; j < targetCount && j < targets.length; j++) {
        const t = targets[j] as OcclusionTarget;
        const scale = t.height && t.height > 0 ? t.height / 1.7 : 1;
        const torso = t.y + torsoHeight * scale;
        const head = t.y + headHeight * scale;
        const depth = ortho ? (camPos.x - t.x) * back.x + (camPos.y - t.y) * back.y + (camPos.z - t.z) * back.z : 0;
        const x = ortho ? t.x + depth * back.x : camPos.x;
        const z = ortho ? t.z + depth * back.z : camPos.z;
        prepareRay(count++, x, ortho ? torso + depth * back.y : camPos.y, z, t, torso);
        prepareRay(count++, x, ortho ? head + depth * back.y : camPos.y, z, t, head);
      }
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i] as OccluderEntry;
        let blocked = false;
        if (count > 0 && isObjectVisible(entry.object)) {
          for (let j = 0; j < count; j++) {
            const { a, b, end } = rays[j] as (typeof rays)[number];
            if (hitsEntry(entry, a.x, a.y, a.z, b.x, b.y, b.z, end)) {
              blocked = true;
              break;
            }
          }
        }

        const goal = blocked ? fadedOpacity : 1;
        if (!blocked && entry.opacity === 1 && !entry.faded) continue;

        const next = Math.abs(goal - entry.opacity) < 1e-3 ? goal : entry.opacity + (goal - entry.opacity) * k;
        entry.opacity = next;

        const slots = entry.slots;
        if (!blocked && entry.opacity >= RESTORE_THRESHOLD) {
          entry.opacity = 1;
          if (entry.faded) {
            for (let s = 0; s < slots.length; s++) restoreSlot(slots[s] as MeshSlot);
            entry.faded = false;
          }
        } else {
          for (let s = 0; s < slots.length; s++) applyFadeOpacity(slots[s] as MeshSlot, entry.opacity);
          entry.faded = true;
        }
      }
    },
    dispose() {
      for (let i = 0; i < entries.length; i++) {
        const slots = (entries[i] as OccluderEntry).slots;
        for (let s = 0; s < slots.length; s++) disposeSlotFade(slots[s] as MeshSlot);
      }
      entries.length = 0;
      byObject.clear();
      lastRootChildren = -1;
    },
  };
}
