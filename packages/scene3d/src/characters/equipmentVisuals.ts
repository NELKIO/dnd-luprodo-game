/**
 * Снаряжение на модели: предмет (`ItemInstance.defId`) → визуал (кусок KayKit или процедурный лук/булава) в слоте
 * кости `handslot.r` / `handslot.l`; дальнобойное оружие — за спиной, в руке только на время выстрела.
 * Встроенное оружие моделей KayKit (мечи, арбалеты, книга) скрывается — показывается то, что надето по состоянию.
 */
import type { Creature, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AssetLoader } from '../assets';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { PALETTE } from '../materials/palette';

export type VisualKey =
  | 'sword'
  | 'greataxe'
  | 'shortsword'
  | 'scimitar'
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
  proc?: 'bow' | 'longbow' | 'mace';
  scale?: number;
  tint?: string;
}

export const VISUALS: Record<VisualKey, VisualDef> = {
  sword: { model: 'kaykit-adventurers/items/sword_1handed' },
  greataxe: { model: 'kaykit-adventurers/items/axe_2handed' },
  shortsword: { model: 'kaykit-adventurers/items/sword_1handed', scale: 0.85 },
  scimitar: { model: 'kaykit-adventurers/items/sword_1handed', scale: 0.92, tint: '#c9b8a0' },
  dagger: { model: 'kaykit-adventurers/items/dagger' },
  mace: { proc: 'mace' },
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
export function visualForItem(defId: string, templateId: string, slot: string): VisualKey | null {
  const skeleton = templateId === 'skeleton' || templateId === 'skeletonArcher';
  switch (defId) {
    case 'longsword':
      return 'sword';
    case 'greataxe':
      return 'greataxe';
    case 'shortsword':
      return skeleton ? 'skeleton_blade' : 'shortsword';
    case 'scimitar':
      return 'scimitar';
    case 'dagger':
      return 'dagger';
    case 'mace':
      return 'mace';
    case 'quarterstaff':
      return 'staff';
    case 'shield':
      return skeleton ? 'skeleton_shield' : templateId === 'tamir' ? 'shield_badge' : 'shield_round';
    case 'mentorShield':
      return 'shield_mentor';
    case 'shortbow':
      return 'shortbow';
    case 'longbow':
      return 'longbow';
    case 'lightCrossbow':
    case 'handCrossbow':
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

/** Лук: дуга из трубки + тетива; хват в начале координат, ось лука — вдоль Y. */
function makeBow(long: boolean): THREE.Object3D {
  const g = new THREE.Group();
  const len = long ? 1.5 : 1.15;
  const r = len / 1.6;
  const arc = new THREE.TorusGeometry(r, 0.025, 5, 18, Math.PI * 0.62);
  arc.rotateZ(Math.PI / 2 - Math.PI * 0.31);
  arc.translate(-r * 0.9, 0, 0);
  const wood = new THREE.MeshStandardMaterial({ color: PALETTE.woodDark, roughness: 0.7 });
  const limb = new THREE.Mesh(arc, wood);
  const tip = Math.sin(Math.PI * 0.31) * r;
  const stringGeo = new THREE.CylinderGeometry(0.004, 0.004, tip * 2, 3);
  const string = new THREE.Mesh(stringGeo, new THREE.MeshBasicMaterial({ color: '#e8dfc8' }));
  string.position.x = -r * 0.9 + Math.cos(Math.PI * 0.31) * r;
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.16, 6),
    new THREE.MeshStandardMaterial({ color: PALETTE.rust }),
  );
  grip.position.x = r * 0.1;
  g.add(limb, string, grip);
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

export function makeVisual(assets: AssetLoader, key: VisualKey, em: EquipmentMaterials = {}): THREE.Object3D | null {
  const def = VISUALS[key];
  let obj: THREE.Object3D | null = null;
  if (def.proc) {
    procCache ??= new Map();
    let base = procCache.get(def.proc);
    if (!base) {
      base = def.proc === 'mace' ? makeMace() : makeBow(def.proc === 'longbow');
      procCache.set(def.proc, base);
    }
    obj = base.clone(true);
  } else if (def.model && assets.has(def.model)) {
    obj = skClone(assets.get(def.model).scene);
  }
  if (!obj) return null;
  if (def.scale) obj.scale.multiplyScalar(def.scale);
  obj.name = `equip:${key}`;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      if (em.mats) {
        const src = m.material as THREE.MeshStandardMaterial;
        m.material = em.mats.get({
          kind: 'character',
          source: src,
          ...(def.tint ? { tint: def.tint } : {}),
          roughness: src.roughness ?? 0.6,
          metalness: src.metalness ?? 0,
        });
        em.onMesh?.('character', m);
      } else if (def.tint) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.color.multiply(new THREE.Color(def.tint));
        m.material = mat;
      }
    }
  });
  return obj;
}

export interface EquipmentRig {
  /** Обновить снаряжение по состоянию (надето / снято). */
  apply(c: Creature, state: GameState): void;
  /** Взять дальнобойное оружие в руки (на время выстрела) или вернуть ближнее. */
  wield(mode: 'melee' | 'ranged'): void;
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

  const detach = (o: THREE.Object3D | null) => o?.parent?.remove(o);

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
    if (!r) return;
    detach(r);
    const k = keys.ranged;
    const isBow = k === 'shortbow' || k === 'longbow';
    if (mode === 'ranged') {
      const hand = isBow ? left : right;
      if (!hand) return;
      hand.add(r);
      r.position.set(0, 0, 0);
      r.rotation.set(0, 0, isBow ? Math.PI / 2 : 0);
      if (slots.main) slots.main.visible = false;
      if (slots.off && isBow) slots.off.visible = false;
    } else {
      // За спиной: наискосок.
      if (!chest) return;
      chest.add(r);
      r.position.set(0, 0.25, -0.38);
      r.rotation.set(0, Math.PI / 2, isBow ? 2.4 : 0.6);
      if (slots.main) slots.main.visible = true;
      if (slots.off) slots.off.visible = true;
    }
  };

  const rig: EquipmentRig = {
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
        return inst ? visualForItem(inst.defId, c.templateId, slot) : null;
      };
      const next = { main: vis('mainHand'), off: vis('offHand'), ranged: vis('ranged') };
      if (next.main === keys.main && next.off === keys.off && next.ranged === keys.ranged) return;
      for (const s of ['main', 'off', 'ranged'] as const) {
        if (next[s] === keys[s]) continue;
        detach(slots[s]);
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
    wield(m) {
      if (m === mode) return;
      mode = m;
      placeRanged();
      refreshMeshes();
      opts.onChange?.();
    },
    dispose() {
      for (const s of ['main', 'off', 'ranged'] as const) {
        detach(slots[s]);
        slots[s] = null;
      }
      visibleMeshes.length = 0;
      opts.onChange?.();
    },
  };
  return rig;
}
