/**
 * Снаряжение на модели: предмет (`ItemInstance.defId`) → визуал (кусок KayKit или процедурный лук/булава) в слоте
 * кости `handslot.r` / `handslot.l`; дальнобойное оружие — за спиной, в руке только на время выстрела.
 * Встроенное оружие моделей KayKit (мечи, арбалеты, книга) скрывается — показывается то, что надето по состоянию.
 */
import type { Creature, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import type { AssetLoader } from '../assets';
import { mergeSimple } from '../buildMap';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { PALETTE } from '../materials/palette';
import { Sculpt } from '../sculpt';
import { cloneRig, disposeSkeletons } from '../skinned';
import { type ForgedWeapon, forge } from './armory';

export type VisualKey =
  | 'sword'
  | 'greataxe'
  | 'shortsword'
  | ForgedWeapon
  | 'dagger'
  | 'mace'
  | 'staff'
  | 'shield_round'
  | 'shield_badge'
  | 'shield_mentor'
  | 'shortbow'
  | 'longbow'
  | 'crossbow'
  | 'skeleton_blade'
  | 'skeleton_shield';

interface VisualDef {
  model?: string;
  proc?: 'bow' | 'longbow' | 'mace' | ForgedWeapon;
  scale?: number;
  tint?: string;
}

export const VISUALS: Record<VisualKey, VisualDef> = {
  sword: { model: 'kaykit-adventurers/items/sword_1handed' },
  greataxe: { model: 'kaykit-adventurers/items/axe_2handed' },
  shortsword: { model: 'kaykit-adventurers/items/sword_1handed', scale: 0.85 },
  scimitar: { proc: 'scimitar' },
  rapier: { proc: 'rapier' },
  greatsword: { proc: 'greatsword' },
  spear: { proc: 'spear' },
  javelin: { proc: 'javelin' },
  druidStaff: { proc: 'druidStaff' },
  whip: { proc: 'whip' },
  dagger: { model: 'kaykit-adventurers/items/dagger' },
  mace: { proc: 'mace' },
  warhammer: { proc: 'warhammer' },
  staff: { model: 'kaykit-adventurers/items/staff' },
  shield_round: { model: 'kaykit-adventurers/items/shield_round_color' },
  shield_badge: { model: 'kaykit-adventurers/items/shield_badge_color' },
  shield_mentor: { model: 'kaykit-adventurers/items/shield_spikes_color' },
  shortbow: { proc: 'bow' },
  longbow: { proc: 'longbow' },
  crossbow: { model: 'kaykit-adventurers/items/crossbow_1handed' },
  skeleton_blade: { model: 'kaykit-skeletons/items/Skeleton_Blade' },
  skeleton_shield: { model: 'kaykit-skeletons/items/Skeleton_Shield_Small_A' },
};

/** Предмет → визуал; `templateId` уточняет (скелеты получают свои клинки). */
export function visualForItem(defId: string, templateId: string, slot: string, classId?: string): VisualKey | null {
  const skeleton = templateId === 'skeleton' || templateId === 'skeletonArcher';
  switch (defId) {
    case 'longsword':
      return 'sword';
    case 'greataxe':
      return 'greataxe';
    case 'shortsword':
      return skeleton ? 'skeleton_blade' : 'shortsword';
    case 'scimitar':
    case 'spear':
    case 'javelin':
    case 'greatsword':
    case 'rapier':
    case 'whip':
      return defId;
    case 'dagger':
      return 'dagger';
    case 'mace':
    case 'club':
      return 'mace';
    case 'warhammer':
      return 'warhammer';
    case 'quarterstaff':
      return classId === 'druid' ? 'druidStaff' : 'staff';
    case 'shield':
      if (skeleton) return 'skeleton_shield';
      return templateId === 'tamir' || templateId === 'royalGuard' ? 'shield_badge' : 'shield_round';
    case 'mentorShield':
      return 'shield_mentor';
    case 'shortbow':
      return 'shortbow';
    case 'longbow':
      return 'longbow';
    case 'lightCrossbow':
    case 'handCrossbow':
    case 'heavyCrossbow':
      return 'crossbow';
    default:
      if (slot === 'offHand' && defId.toLowerCase().includes('shield')) return 'shield_round';
      return null;
  }
}

/** Модели, нужные для снаряжения (предзагрузка). */
export const EQUIPMENT_MODELS = [
  ...new Set(Object.values(VISUALS).flatMap((v) => (v.model ? [v.model] : []))),
] as const;

let procCache: Map<string, THREE.Object3D> | null = null;

/** Освободить заготовки процедурного оружия (вызывает `retainSharedCaches`, когда ушла последняя сцена). */
export function resetEquipmentProcs(): void {
  if (!procCache) return;
  for (const base of procCache.values())
    base.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    });
  procCache = null;
}

/**
 * Сужающийся трубчатый профиль вдоль плоской кривой в плоскости X = 0 (без скручивания Френе):
 * нормаль сечения лежит в YZ, бинормаль всегда вдоль +X.
 */
function taperedPlanarTube(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  radial: number,
  rxAt: (s: number) => number,
  rzAt: (s: number) => number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    curve.getPoint(s, pt);
    curve.getTangent(s, tan).normalize();
    // Нормаль в плоскости YZ перпендикулярна касательной (0, ty, tz).
    nrm.set(0, -tan.z, tan.y).normalize();
    const rx = rxAt(s);
    const rz = rzAt(s);
    for (let j = 0; j <= radial; j++) {
      const u = j / radial;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ox = ca * rx;
      const oy = sa * nrm.y * rz;
      const oz = sa * nrm.z * rz;
      positions.push(pt.x + ox, pt.y + oy, pt.z + oz);
      // Нормаль эллипса пропорциональна (cos/rx, sin/rz).
      const nx = ca / Math.max(1e-4, rx);
      const ny = (sa * nrm.y) / Math.max(1e-4, rz);
      const nz = (sa * nrm.z) / Math.max(1e-4, rz);
      const nl = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nl, ny / nl, nz / nl);
      uvs.push(u, s);
    }
  }

  const stride = radial + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Рекурсивный фэнтези-лук: симметричные сужающиеся плечи вдоль оси Y относительно хвата `(0, 0, 0)`,
 * выпуклая спинка смотрит в `+Z`, тетива натянута строго от верхнего кончика `(0, +H, tipZ)` до нижнего `(0, -H, tipZ)`.
 */
export function makeBow(long: boolean): THREE.Object3D {
  const g = new THREE.Group();
  const halfH = long ? 0.76 : 0.58;
  const depth = long ? 0.29 : 0.24;
  const tipZ = -0.9 * depth;

  // Recurve: the shoulder turns towards the string, the gilded horn sweeps back
  // towards the target. The string never crosses a limb on its way to the nock.
  const upper = [
    new THREE.Vector3(0, halfH, tipZ),
    new THREE.Vector3(0, 0.916 * halfH, -0.884 * depth),
    new THREE.Vector3(0, 0.76 * halfH, -0.732 * depth),
    new THREE.Vector3(0, 0.46 * halfH, -0.218 * depth),
    new THREE.Vector3(0, 0.16 * halfH, 0.02 * depth),
  ];
  const ctrl = [
    ...upper,
    new THREE.Vector3(0, 0, 0.04 * depth),
    ...upper
      .slice()
      .reverse()
      .map((p) => new THREE.Vector3(0, -p.y, p.z)),
  ];
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);
  const limbGeo = taperedPlanarTube(
    curve,
    40,
    8,
    (s) => {
      const k = Math.abs(s * 2 - 1);
      return (long ? 0.026 : 0.023) * (1 - 0.44 * k);
    },
    (s) => {
      const k = Math.abs(s * 2 - 1);
      return (long ? 0.036 : 0.031) * (1 - 0.48 * k);
    },
  );
  const wood = new THREE.MeshStandardMaterial({ color: long ? '#6b4228' : PALETTE.wood, roughness: 0.72 });
  const limbs = new THREE.Mesh(limbGeo, wood);
  limbs.name = 'bow:limbs';

  // Кожаная обмотка рукояти в центре хвата (0, 0, 0).
  const gripGeo = new THREE.CylinderGeometry(0.033, 0.033, 0.19, 8);
  gripGeo.scale(0.88, 1, 1.18);
  gripGeo.translate(0, 0, 0.032 * depth);
  const grip = new THREE.Mesh(gripGeo, new THREE.MeshStandardMaterial({ color: '#5c3120', roughness: 0.85 }));
  grip.name = 'bow:grip';

  // Латунные накладки на рукояти, плечах и наконечниках тетивы.
  const brassParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const collar = new THREE.CylinderGeometry(0.037, 0.037, 0.026, 8);
    collar.scale(0.9, 1, 1.18);
    collar.translate(0, side * 0.095, 0.028 * depth);
    brassParts.push(collar);

    const midS = side > 0 ? 0.25 : 0.75;
    const midP = curve.getPoint(midS);
    const midT = curve.getTangent(midS).normalize();
    const band = new THREE.CylinderGeometry(0.03, 0.03, 0.049, 8);
    band.scale(0.85, 1, 1.12);
    band.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), midT));
    band.translate(midP.x, midP.y, midP.z);
    brassParts.push(band);

    // Gold wing rising beyond the string anchor; keep the shooting string straight.
    const horn = new THREE.ConeGeometry(0.024, 0.112, 6);
    horn.rotateX(0.93).translate(0, 0.031, 0.044);
    if (side < 0) horn.rotateZ(Math.PI);
    brassParts.push(horn.translate(0, side * halfH, tipZ));
    const nock = new THREE.SphereGeometry(0.021, 7, 6);
    nock.scale(0.9, 1.15, 1.15);
    nock.translate(0, side * halfH, tipZ);
    brassParts.push(nock);
  }
  const brass = new THREE.Mesh(
    mergeSimple(brassParts),
    new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: 0.35, metalness: 0.75 }),
  );
  brass.name = 'bow:brass';

  // Идеально натянутая тетива строго между верхним (0, +halfH, tipZ) и нижним (0, -halfH, tipZ) кончиками.
  const stringGeo = new THREE.CylinderGeometry(0.007, 0.007, halfH * 2, 5);
  stringGeo.translate(0, 0, tipZ);
  const string = new THREE.Mesh(stringGeo, new THREE.MeshStandardMaterial({ color: '#f2e7cf', roughness: 0.9 }));
  string.name = 'bow:string';

  // Стрела на тетиве — видна только в боевой стойке (`mode === 'ranged'`), направлена вдоль +Z.
  const arrowGroup = new THREE.Group();
  arrowGroup.name = 'bow:arrow';
  arrowGroup.visible = false;
  // Nock sits on the string, shaft above the fingers. The slight yaw clears the riser
  // and compensates the KayKit wrist's inward yaw at impact.
  const arrow = new Sculpt();
  const len = Math.abs(tipZ) + 0.42;
  arrow.rod('#a77547', [0, 0, 0], [0, 0, len], 0.01, 0.01, 6);
  arrow.rod('#dfefff', [0, 0, len], [0, 0, len + 0.1], 0.029, 0, 4);
  for (const k of [-1, 1]) arrow.rod('#ffe9ca', [0, k * 0.024, 0.026], [0, 0, 0.123], 0.015, 0.008, 4);
  arrowGroup.position.set(0, 0.134, tipZ);
  arrowGroup.rotation.y = Math.atan2(0.047, -tipZ);
  arrowGroup.add(new THREE.Mesh(arrow.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true })));

  g.add(limbs, grip, brass, string, arrowGroup);
  g.name = long ? 'proc:longbow' : 'proc:bow';
  return g;
}

/** Булава: рукоять + гранёное навершие с латунью; рукоять вдоль +Y от начала координат. */
function makeMace(): THREE.Object3D {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.035, 0.62, 6),
    new THREE.MeshStandardMaterial({ color: PALETTE.wood, roughness: 0.8 }),
  );
  handle.position.y = 0.2;
  const head = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.12, 0),
    new THREE.MeshStandardMaterial({ color: PALETTE.iron, roughness: 0.4, metalness: 0.7 }),
  );
  head.scale.set(1, 1.25, 1);
  head.position.y = 0.55;
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.09, 0.02, 4, 8),
    new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: 0.35, metalness: 0.8 }),
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.48;
  g.add(handle, head, band);
  g.name = 'proc:mace';
  return g;
}

/** Через фабрику материалов (режим pbr/toon/flat и хук скина); без неё — исходные материалы. */
export interface EquipmentMaterials {
  mats?: MaterialFactory;
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void;
}

// Only the no-factory tint path creates slot-owned materials. Source maps remain shared.
const tintedMaterials = new WeakMap<THREE.Object3D, THREE.Material[]>();

export function makeVisual(assets: AssetLoader, key: VisualKey, em: EquipmentMaterials = {}): THREE.Object3D | null {
  const def = VISUALS[key];
  let obj: THREE.Object3D | null = null;
  if (def.proc) {
    procCache ??= new Map();
    let base = procCache.get(def.proc);
    if (!base) {
      if (def.proc === 'mace') base = makeMace();
      else if (def.proc === 'bow' || def.proc === 'longbow') base = makeBow(def.proc === 'longbow');
      else base = new THREE.Mesh(forge(def.proc), new THREE.MeshStandardMaterial({ vertexColors: true }));
      procCache.set(def.proc, base);
    }
    obj = base.clone(true);
  } else if (def.model && assets.has(def.model)) {
    obj = cloneRig(assets.get(def.model).scene);
  }
  if (!obj) return null;
  if (def.scale) obj.scale.multiplyScalar(def.scale);
  obj.name = `equip:${key}`;
  const owned = def.tint && !em.mats ? ([] as THREE.Material[]) : null;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      if (em.mats) {
        const src = m.material as THREE.MeshStandardMaterial;
        const timber = /bow|staff|whip|spear|javelin/i.test(key) || def.proc === 'mace';
        m.material = em.mats.get({
          kind: timber && src.metalness < 0.45 ? 'wood' : 'metal',
          source: src,
          vertexColors: src.vertexColors,
          ...(def.tint ? { tint: def.tint } : {}),
          roughness: src.roughness ?? 0.6,
          metalness: src.metalness ?? 0,
        });
        em.onMesh?.('character', m);
      } else if (def.tint) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.color.multiply(new THREE.Color(def.tint));
        owned?.push(mat);
        m.material = mat;
      }
    }
  });
  if (owned) tintedMaterials.set(obj, owned);
  return obj;
}

const TWO_HAND_GRIPS = new Set<VisualKey>(['greatsword', 'greataxe', 'staff', 'druidStaff', 'spear', 'warhammer']);

export interface EquipmentRig {
  readonly twoHanded: boolean;
  readonly meleeKind: VisualKey | null;
  weaponOrigin(): THREE.Vector3 | undefined;
  /** Обновить снаряжение по состоянию (надето / снято). */
  apply(c: Creature, state: GameState): void;
  /** Взять дальнобойное оружие в руки (на время выстрела) или вернуть ближнее. */
  wield(mode: 'melee' | 'ranged'): void;
  /** Hand the nocked arrow or thrown weapon off to the flight system on the impact frame. */
  release(): THREE.Vector3 | undefined;
  readonly hasRanged: boolean;
  /** Ключ визуала дальнобойного оружия: лук/арбалет. */
  readonly rangedKind: VisualKey | null;
  /** Видимые меши прикреплённого снаряжения (для контуров подсветки и `TeamInk`). */
  readonly meshes: readonly THREE.Mesh[];
  dispose(): void;
}

/** Найти кость/узел по имени в модели персонажа. */
/** Имя узла без служебных символов: GLTFLoader санитизирует имена (`handslot.r` → `handslotr`). */
const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]/g, '');

export function findNode(root: THREE.Object3D, name: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  let loose: THREE.Object3D | null = null;
  const want = normName(name);
  root.traverse((o) => {
    if (found) return;
    if (o.name === name) found = o;
    else if (!loose && normName(o.name) === want) loose = o;
  });
  return found ?? loose;
}

/** Flat against the back in chest coordinates. The robe's flared hem reaches -0.63.
 * Rotate the bow plane before the diagonal, keeping the string parallel to the back. */
export function stowWeapon(obj: THREE.Object3D, kind: VisualKey | null) {
  const bow = kind === 'shortbow' || kind === 'longbow';
  obj.position.set(bow ? 0.105 : 0, -0.07, kind === 'crossbow' ? -0.78 : -0.69);
  obj.rotation.set(kind === 'crossbow' ? -Math.PI / 2 : 0, bow ? Math.PI / 2 : 0, 0.81, 'ZYX');
}

export function createEquipmentRig(
  assets: AssetLoader,
  model: THREE.Object3D,
  opts: { templateId: string; onChange?: () => void } & EquipmentMaterials,
): EquipmentRig {
  const right = findNode(model, 'handslot.r');
  const left = findNode(model, 'handslot.l');
  const chest = findNode(model, 'chest');
  const slots = {
    main: null as THREE.Object3D | null,
    off: null as THREE.Object3D | null,
    ranged: null as THREE.Object3D | null,
  };
  const visibleMeshes: THREE.Mesh[] = [];
  let keys = { main: null as VisualKey | null, off: null as VisualKey | null, ranged: null as VisualKey | null };
  let mode: 'melee' | 'ranged' = 'melee';

  const releaseSlot = (o: THREE.Object3D | null) => {
    if (!o) return;
    o.removeFromParent();
    disposeSkeletons(o);
    for (const mat of tintedMaterials.get(o) ?? []) mat.dispose();
    tintedMaterials.delete(o);
  };

  const collectVisible = (root: THREE.Object3D | null) => {
    if (!root?.visible || !root.parent) return;
    root.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) visibleMeshes.push(m);
    });
  };

  const refreshMeshes = () => {
    visibleMeshes.length = 0;
    collectVisible(slots.main);
    collectVisible(slots.off);
    collectVisible(slots.ranged);
  };

  const placeRanged = () => {
    const r = slots.ranged;
    if (slots.main) slots.main.visible = true;
    if (slots.off) slots.off.visible = true;
    if (!r) return;
    r.visible = true;
    r.removeFromParent();
    const k = keys.ranged;
    const isBow = k === 'shortbow' || k === 'longbow';
    const arrow = isBow ? r.getObjectByName('bow:arrow') : undefined;
    if (arrow) arrow.visible = mode === 'ranged';
    if (mode === 'ranged') {
      const hand = isBow ? left : right;
      if (!hand) return;
      hand.add(r);
      r.position.set(0, 0, 0);
      r.rotation.order = 'XYZ';
      // В позе KayKit `2H_Ranged_Shoot` у `handslot.l` локальный +Z смотрит вверх (+Y мира), а -Y — вперёд (+Z мира).
      // Поворот лука (+Y плечи, +Z спинка вперёд) на +π/2 вокруг X ставит его строго вертикально дугой к цели.
      if (isBow) r.rotation.set(Math.PI / 2, 0, 0);
      else if (k === 'crossbow') r.rotation.set(0, Math.PI / 2, 0);
      else r.rotation.set(0, 0, -Math.PI / 2);
      if (slots.main) slots.main.visible = false;
      if (slots.off && isBow) slots.off.visible = false;
    } else {
      // За спиной: плоско и наискосок позади торса и плаща, не протыкая тело.
      if (!chest) return;
      chest.add(r);
      stowWeapon(r, k);
    }
  };

  const rig: EquipmentRig = {
    get twoHanded() {
      return !!keys.main && TWO_HAND_GRIPS.has(keys.main);
    },
    get meleeKind() {
      return keys.main;
    },
    weaponOrigin() {
      return slots.main?.getWorldPosition(new THREE.Vector3());
    },
    get hasRanged() {
      return !!slots.ranged;
    },
    get rangedKind() {
      return keys.ranged;
    },
    get meshes() {
      return visibleMeshes;
    },
    apply(c, state) {
      const vis = (slot: 'mainHand' | 'offHand' | 'ranged'): VisualKey | null => {
        const itemId = c.equipment[slot];
        const inst = itemId ? state.items[itemId] : undefined;
        return inst ? visualForItem(inst.defId, c.templateId, slot, c.classes?.[0]?.classId) : null;
      };
      const next = { main: vis('mainHand'), off: vis('offHand'), ranged: vis('ranged') };
      if (next.main === keys.main && next.off === keys.off && next.ranged === keys.ranged) return;
      for (const s of ['main', 'off', 'ranged'] as const) {
        if (next[s] === keys[s]) continue;
        releaseSlot(slots[s]);
        slots[s] = next[s] ? makeVisual(assets, next[s] as VisualKey, opts) : null;
      }
      keys = next;
      if (slots.main && right) {
        right.add(slots.main);
      }
      if (slots.off && left) {
        left.add(slots.off);
      }
      placeRanged();
      refreshMeshes();
      opts.onChange?.();
    },
    release() {
      const r = slots.ranged;
      if (mode !== 'ranged' || !r?.parent) return;
      const arrow = r.getObjectByName('bow:arrow');
      const start = arrow ? arrow.localToWorld(new THREE.Vector3(0, 0, 0.34)) : r.getWorldPosition(new THREE.Vector3());
      if (arrow) arrow.visible = false;
      else if (keys.ranged !== 'crossbow') r.visible = false;
      refreshMeshes();
      opts.onChange?.();
      return start;
    },
    wield(m) {
      if (m === mode) return;
      mode = m;
      placeRanged();
      refreshMeshes();
      opts.onChange?.();
    },
    dispose() {
      for (const s of ['main', 'off', 'ranged'] as const) {
        releaseSlot(slots[s]);
        slots[s] = null;
      }
      visibleMeshes.length = 0;
      opts.onChange?.();
    },
  };
  return rig;
}
