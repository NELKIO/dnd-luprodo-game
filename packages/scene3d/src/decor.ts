/**
 * Декор (на правила не влияет, контракты §6): плющ на стенах с тегом `ivy`, обломки и кирпичи у оснований стен
 * и обломанных колонн, кучи в углах двора, следы оссуария (свечи, кости-оружие у решётки), лагерь бандитов,
 * гнездо лучницы на галерее, подход за воротами (телега, бочки), трава у стен. Плотность — `decorDensity`
 * (0 — ничего, 1 — норма, 2 — гуще). Крупный декор ставится только в непроходимых клетках или вплотную к стенам;
 * по проходимым — только плоская мелочь. Детерминирован: одинаковая карта → одинаковый декор.
 */
import type { CompiledMap, MapBrush, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import { type BuiltKit, bakeKitInstance, type KitContext } from './buildMap';
import { DECAL_CRACKS, DECAL_DIRT, DECAL_LEAVES, DECAL_MOSS, type DecalCell, type GroundDecal } from './groundDecals';
import { type KitPlacement, rngFrom } from './kitMapping';
import { Sculpt } from './sculpt';

export interface DecorResult {
  placements: KitPlacement[];
  /** Пучки травы: позиция, масштаб, оттенок 0..1. */
  grass: { x: number; y: number; z: number; s: number; tone: number }[];
  /** Огоньки (свечи, костёр): точка и размер пламени. */
  flames: { at: Vec3; size: 'candle' | 'campfire'; light: boolean }[];
  /** Пятна на плитах: мох, грязь, листва, трещины. */
  decals: GroundDecal[];
  /** Камешки и сколы (плоская мелочь — можно и на проходимых клетках). */
  pebbles: { x: number; y: number; z: number; s: number; tone: number }[];
}

const VINES = [
  'quaternius-medieval-village/Prop_Vine1',
  'quaternius-medieval-village/Prop_Vine2',
  'quaternius-medieval-village/Prop_Vine4',
  'quaternius-medieval-village/Prop_Vine5',
  'quaternius-medieval-village/Prop_Vine6',
  'quaternius-medieval-village/Prop_Vine9',
] as const;
/** All six Quaternius vine GLBs embed the same T_VineLeaf atlas. Bake them per cutaway, retaining
 * their fitted depth, colour variation and independently fading wall sections. */
export function mergeIvy(decor: BuiltKit, kc: KitContext) {
  const groups = new Map<THREE.Object3D, THREE.InstancedMesh[]>();
  for (const mesh of decor.meshes) {
    if (!mesh.name.includes('/Prop_Vine') || !mesh.parent) continue;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (!mat.color || mat.transparent) continue;
    const group = groups.get(mesh.parent);
    if (group) group.push(mesh);
    else groups.set(mesh.parent, [mesh]);
  }
  const transform = new THREE.Matrix4();
  const tint = new THREE.Color();
  const removed = new Set<THREE.InstancedMesh>();
  for (const [parent, group] of groups) {
    if (group.length < 2) continue;
    const ivy = new Sculpt();
    const source = group[0]?.material as THREE.MeshStandardMaterial;
    let side: THREE.Side = THREE.FrontSide;
    for (const mesh of group) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat.side === THREE.DoubleSide) side = THREE.DoubleSide;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, transform);
        mesh.getColorAt(i, tint);
        const g = bakeKitInstance(mesh.geometry, transform);
        ivy.add(`#${tint.multiply(mat.color).getHexString()}`, g);
      }
      mesh.removeFromParent();
      mesh.dispose(); // Instancing buffers only. The loader still owns the GLB geometry.
      removed.add(mesh);
    }
    const leaves = ivy.mesh(kc, 'foliage', 'decor:ivy', {
      side,
      roughness: 0.88,
      map: source.map,
      alphaTest: source.alphaTest,
    });
    leaves.castShadow = false;
    parent.add(leaves);
  }
  if (removed.size) decor.meshes = decor.meshes.filter((mesh) => !removed.has(mesh));
}

/** Высота моделей плюща (catalog bbox). */
const VINE_H: Record<string, number> = {
  'quaternius-medieval-village/Prop_Vine1': 2.6,
  'quaternius-medieval-village/Prop_Vine2': 2.6,
  'quaternius-medieval-village/Prop_Vine4': 1.59,
  'quaternius-medieval-village/Prop_Vine5': 2.99,
  'quaternius-medieval-village/Prop_Vine6': 2.47,
  'quaternius-medieval-village/Prop_Vine9': 1.47,
};
const BRICKS = [
  'quaternius-medieval-village/Prop_Brick1',
  'quaternius-medieval-village/Prop_Brick2',
  'quaternius-medieval-village/Prop_Brick3',
  'quaternius-medieval-village/Prop_Brick4',
] as const;

/** Все модели, которые может поставить декор (предзагрузка). */
export const DECOR_MODELS = [
  ...VINES,
  ...BRICKS,
  'kaykit-dungeon/rubble_half',
  'kaykit-dungeon/crates_stacked',
  'kaykit-dungeon/barrel_small_stack',
  'kaykit-dungeon/barrel_small',
  'kaykit-dungeon/box_small',
  'kaykit-dungeon/candle_melted',
  'kaykit-dungeon/candle_triple',
  'kaykit-dungeon/bed_floor',
  'kaykit-dungeon/sword_shield_broken',
  'kaykit-dungeon/table_medium_broken',
  'kaykit-dungeon/torch',
  'kaykit-skeletons/items/Skeleton_Shield_Small_B',
  'kaykit-skeletons/items/Skeleton_Arrow_Broken',
  'kaykit-skeletons/items/Skeleton_Blade',
  'kaykit-skeletons/items/Skeleton_Axe',
  'quaternius-fantasy-props/Bag',
  'quaternius-fantasy-props/Vase_2',
  'quaternius-fantasy-props/Vase_Rubble_Medium',
  'quaternius-fantasy-props/WeaponStand',
  'quaternius-fantasy-props/Bucket_Wooden_1',
  'quaternius-fantasy-props/Chain_Coil',
  'quaternius-fantasy-props/Rope_2',
  'quaternius-fantasy-props/Cauldron',
  'quaternius-fantasy-props/Lantern_Wall',
  'quaternius-medieval-village/Prop_Wagon',
  'quaternius-medieval-village/Prop_WoodenFence_Single',
  'kaykit-adventurers/items/quiver',
  'kaykit-adventurers/items/arrow_bundle',
] as const;

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

interface Face {
  brush: MapBrush;
  axis: 'x' | 'z';
  /** Координата плоскости грани. */
  at: number;
  /** Нормаль наружу от стены, ±1 по поперечной оси. */
  n: 1 | -1;
  from: number;
  to: number;
  y0: number;
  y1: number;
}

/** Грани стен, смотрящие во двор (и наружу у южной стены — её видно с подхода). */
function wallFaces(map: CompiledMap): Face[] {
  const W = map.def.size.w;
  const D = map.def.size.d;
  const out: Face[] = [];
  for (const b of map.def.brushes) {
    if (b.kind !== 'wall' && b.kind !== 'platform') continue;
    const w = b.max.x - b.min.x;
    const d = b.max.z - b.min.z;
    if (w <= 1.6 && d <= 1.6) continue;
    if (b.max.y - b.min.y < 1.2) continue;
    const axis: 'x' | 'z' = w >= d ? 'x' : 'z';
    const mid = axis === 'x' ? (b.min.z + b.max.z) / 2 : (b.min.x + b.max.x) / 2;
    const center = axis === 'x' ? D / 2 : W / 2;
    const n: 1 | -1 = mid < center ? 1 : -1;
    const face = (nn: 1 | -1): Face => ({
      brush: b,
      axis,
      at: axis === 'x' ? (nn > 0 ? b.max.z : b.min.z) : nn > 0 ? b.max.x : b.min.x,
      n: nn,
      from: axis === 'x' ? b.min.x : b.min.z,
      to: axis === 'x' ? b.max.x : b.max.z,
      y0: b.min.y,
      y1: b.max.y,
    });
    out.push(face(n));
    if (b.kind === 'wall' && axis === 'x' && mid < D / 4) out.push(face(n > 0 ? -1 : 1));
  }
  return out;
}

/** Точка на грани: `s` вдоль, `off` от плоскости по нормали. */
function onFace(f: Face, s: number, off: number, y: number): Vec3 {
  return f.axis === 'x' ? v(s, y, f.at + f.n * off) : v(f.at + f.n * off, y, s);
}
/** Поворот модели, плоской по Z, «лицом» от стены. */
const faceRot = (f: Face) => (f.axis === 'x' ? (f.n > 0 ? 0 : Math.PI) : f.n > 0 ? Math.PI / 2 : -Math.PI / 2);

function cellWalkable(map: CompiledMap, x: number, z: number): boolean {
  const c = Math.floor(x / map.def.cell);
  const r = Math.floor(z / map.def.cell);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
  return map.walkable[r * map.cols + c] === 1;
}
function groundAt(map: CompiledMap, x: number, z: number): number {
  const c = Math.floor(x / map.def.cell);
  const r = Math.floor(z / map.def.cell);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return 0;
  return map.height[r * map.cols + c] as number;
}

export function generateDecor(map: CompiledMap, density: number): DecorResult {
  const placements: KitPlacement[] = [];
  const grass: DecorResult['grass'] = [];
  const flames: DecorResult['flames'] = [];
  const decals: GroundDecal[] = [];
  const pebbles: DecorResult['pebbles'] = [];
  // Bridge trim is baked in the arena. Ground scatter would hang over the chasms.
  if (density <= 0 || map.def.id === 'astralBridge') return { placements, grass, flames, decals, pebbles };
  const rnd = rngFrom(`${map.def.id}:decor`);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
  const W = map.def.size.w;
  const D = map.def.size.d;
  const isCourtyard = map.def.id === 'trialCourtyard';
  const isIndoor =
    (map.def.lighting.mood?.toLowerCase().includes('indoor') ?? false) ||
    map.def.brushes.some((b) => b.tags?.includes('indoor'));
  const spawns = map.def.spawns.map((s) => s.pos);
  const props = map.def.props;
  /** Свободно ли место от спавнов и пропов (крупный декор их не загораживает). */
  const clear = (x: number, z: number, r: number) =>
    spawns.every((p) => Math.hypot(p.x - x, p.z - z) > r + 0.55) &&
    props.every((p) => !p.blocks || Math.hypot(p.pos.x - x, p.pos.z - z) > r + 0.9);
  const put = (
    piece: string,
    at: Vec3,
    rotY: number,
    scale: number,
    kind: KitPlacement['kind'],
    tint?: string,
    shadow = true,
    occluder?: string,
  ) =>
    placements.push({
      piece,
      box: { min: at, max: at },
      at,
      rotY,
      scale,
      kind,
      ...(tint ? { tint } : {}),
      ...(occluder ? { occluder } : {}),
      castShadow: shadow,
      receiveShadow: true,
    });

  // ─── Плющ ──────────────────────────────────────────────────────────────────
  for (const f of wallFaces(map)) {
    const ivy = f.brush.tags?.includes('ivy');
    if (!ivy) continue;
    const len = f.to - f.from;
    const n = Math.round((len / 3.2) * density);
    for (let i = 0; i < n; i++) {
      const s = f.from + ((i + 0.2 + rnd() * 0.6) / n) * len;
      const piece = pick(VINES);
      const h = (VINE_H[piece] ?? 2.5) * (0.8 + rnd() * 0.6);
      const sc = h / (VINE_H[piece] ?? 2.5);
      const top = f.y1 - rnd() * 0.25;
      const ivyOcc =
        f.brush.kind === 'wall' && f.y1 - f.y0 > 1.8
          ? `${f.brush.id}:ivy:s${Math.floor(Math.max(0, s - f.from) / 8)}`
          : undefined;
      put(
        piece,
        onFace(f, s, 0.06, Math.max(f.y0, top - h)),
        faceRot(f),
        sc,
        'foliage',
        rnd() < 0.5 ? '#9fb07a' : '#c4c98e',
        false,
        ivyOcc,
      );
    }
  }
  // Плющ на колоннах и опорах арки с тегом ivy.
  for (const b of map.def.brushes) {
    if (!(b.kind === 'pillar' || (b.kind === 'wall' && b.max.x - b.min.x <= 1.6)) || !b.tags?.includes('ivy')) continue;
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    const half = (b.max.x - b.min.x) / 2;
    for (const [dx, dz, rot] of [
      [0, -1, Math.PI],
      [1, 0, Math.PI / 2],
    ] as const) {
      if (rnd() > 0.8 * density) continue;
      const piece = pick([
        'quaternius-medieval-village/Prop_Vine4',
        'quaternius-medieval-village/Prop_Vine9',
        'quaternius-medieval-village/Prop_Vine2',
      ]);
      const h = Math.min(b.max.y - 0.3, VINE_H[piece] ?? 2);
      put(
        piece,
        v(cx + dx * (half + 0.06), b.max.y - h - 0.2, cz + dz * (half + 0.06)),
        rot,
        0.55,
        'foliage',
        '#a8b47e',
        false,
        b.max.y - b.min.y > 1.8 ? `${b.id}:ivy` : undefined,
      );
    }
  }

  // ─── Обломки у оснований стен ───────────────────────────────────────────────
  if (!isIndoor) {
    for (const f of wallFaces(map)) {
      if (f.brush.kind === 'platform' && f.n > 0) continue;
      const len = f.to - f.from;
      const n = Math.round((len / 2.4) * density);
      for (let i = 0; i < n; i++) {
        const s = f.from + rnd() * len;
        const p = onFace(f, s, 0.45 + rnd() * 0.25, 0);
        if (p.x < 0 || p.z < 0 || p.x > W || p.z > D) continue;
        const y = groundAt(map, p.x, p.z);
        if (y > 0.6) continue;
        put(pick(BRICKS), v(p.x, y - 0.012, p.z), rnd() * Math.PI * 2, 1 + rnd() * 0.5, 'stone', '#e8cfa0');
        if (rnd() < 0.35)
          put(
            pick(BRICKS),
            v(p.x + rnd() * 0.2 - 0.1, y - 0.014, p.z + rnd() * 0.2 - 0.1),
            rnd() * 6,
            0.9,
            'stone',
            '#dcc093',
          );
        // Трава у основания.
        for (let k = 0; k < 3; k++) {
          const q = onFace(f, s + (rnd() - 0.5) * 1.6, 0.08 + rnd() * 0.35, 0);
          grass.push({ x: q.x, y: groundAt(map, q.x, q.z), z: q.z, s: 0.6 + rnd() * 0.7, tone: rnd() });
        }
      }
    }
  }
  // Колонны: обломки у обломанных, трава у всех (на открытых картах).
  for (const b of map.def.brushes) {
    if (b.kind !== 'pillar') continue;
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    if (b.tags?.includes('broken')) {
      put('kaykit-dungeon/rubble_half', v(cx + 0.55, 0, cz - 0.45), rnd() * 6, 0.22, 'stone', '#f2d5a5');
      put(pick(BRICKS), v(cx - 0.7, 0, cz - 0.4), rnd() * 6, 1.3, 'stone', '#e8cfa0');
      put(pick(BRICKS), v(cx + 0.2, 0, cz - 0.75), rnd() * 6, 1.1, 'stone', '#e8cfa0');
    }
    if (!isIndoor) {
      for (let k = 0; k < Math.round(6 * density); k++) {
        const a = rnd() * Math.PI * 2;
        const r = 0.6 + rnd() * 0.25;
        grass.push({ x: cx + Math.cos(a) * r, y: 0, z: cz + Math.sin(a) * r, s: 0.5 + rnd() * 0.6, tone: rnd() });
      }
    }
  }
  // Щебень: россыпь кирпичей вокруг.
  for (const b of map.def.brushes) {
    if (b.kind !== 'rubble') continue;
    const n = Math.round(10 * density);
    for (let i = 0; i < n; i++) {
      const x = b.min.x - 0.6 + rnd() * (b.max.x - b.min.x + 1.2);
      const z = b.min.z - 0.6 + rnd() * (b.max.z - b.min.z + 1.2);
      put(pick(BRICKS), v(x, groundAt(map, x, z), z), rnd() * 6, 1 + rnd() * 0.6, 'stone', '#e3c794');
    }
  }

  // ─── Углы двора (только Старый двор испытаний) ───────────────────────────────
  if (isCourtyard) {
    // ЮЗ-угол (у ворот слева): штабель ящиков и бочки — вплотную к стенам.
    const corners: { x: number; z: number; set: 'crates' | 'barrels' | 'rubble' }[] = [
      { x: 1.4, z: 4.6, set: 'crates' },
      { x: 30.4, z: 8.5, set: 'barrels' },
      { x: 30.3, z: 25.8, set: 'rubble' },
      { x: 4.2, z: 26.6, set: 'rubble' },
    ];
    for (const c of corners) {
      if (density < 0.3) break;
      if (!clear(c.x, c.z, 0.8)) continue;
      if (c.set === 'crates') {
        put('kaykit-dungeon/crates_stacked', v(c.x, 0, c.z), 0.3, 0.62, 'wood');
        put('kaykit-dungeon/barrel_small', v(c.x + 1.3, 0, c.z - 0.6), 1.1, 0.62, 'wood');
        put('quaternius-fantasy-props/Bag', v(c.x + 0.9, 0, c.z + 0.6), 0.8, 0.9, 'cloth');
      } else if (c.set === 'barrels') {
        put('kaykit-dungeon/barrel_small_stack', v(c.x, 0, c.z), -Math.PI / 2, 0.6, 'wood');
        put('quaternius-fantasy-props/Bucket_Wooden_1', v(c.x - 0.4, 0, c.z - 1.1), 0.2, 1.1, 'wood');
        put('quaternius-fantasy-props/Rope_2', v(c.x - 0.6, 0, c.z + 1.1), 0.7, 1, 'cloth', undefined, false);
      } else {
        put('kaykit-dungeon/rubble_half', v(c.x, groundAt(map, c.x, c.z), c.z), rnd() * 6, 0.26, 'stone', '#f2d5a5');
        put('quaternius-fantasy-props/Vase_Rubble_Medium', v(c.x - 0.7, 0, c.z + 0.2), 0.5, 1, 'prop');
      }
    }
  }

  // ─── Оссуарий: свечи у решётки и кости-оружие ──────────────────────────────
  const crypt = map.def.brushes.find((b) => b.tags?.includes('ossuary'));
  if (crypt && density >= 0.3) {
    const cx = (crypt.min.x + crypt.max.x) / 2;
    const cz = (crypt.min.z + crypt.max.z) / 2;
    const candles: [number, number][] = [
      [crypt.min.x + 0.35, crypt.min.z + 0.3],
      [crypt.max.x - 0.35, crypt.min.z + 0.3],
      [crypt.min.x + 0.35, crypt.max.z - 0.35],
      [crypt.max.x - 0.4, crypt.max.z - 0.3],
    ];
    for (const [x, z] of candles) {
      put(
        rnd() < 0.5 ? 'kaykit-dungeon/candle_melted' : 'kaykit-dungeon/candle_triple',
        v(x, 0, z),
        rnd() * 6,
        0.45,
        'prop',
      );
      flames.push({ at: v(x, 0.42, z), size: 'candle', light: false });
    }
    const bones = [
      'kaykit-skeletons/items/Skeleton_Shield_Small_B',
      'kaykit-skeletons/items/Skeleton_Arrow_Broken',
      'kaykit-skeletons/items/Skeleton_Blade',
      'kaykit-skeletons/items/Skeleton_Axe',
    ];
    for (let i = 0; i < Math.round(5 * density); i++) {
      const x = cx + (rnd() - 0.5) * (crypt.max.x - crypt.min.x);
      const z = cz + (rnd() - 0.5) * (crypt.max.z - crypt.min.z);
      if (!clear(x, z, 0.1)) continue;
      // Лежат плашмя.
      placements.push({
        piece: pick(bones),
        box: { min: v(x, 0, z), max: v(x, 0, z) },
        at: v(x, 0.02, z),
        rotY: rnd() * 6,
        scale: 0.7,
        kind: 'metal',
        tint: '#b9a27a',
        castShadow: false,
        receiveShadow: true,
        params: { lie: 1 },
      });
    }
  }

  // ─── Лагерь бандитов (у ящика): лежанка, оружейная стойка, костёр ───────────
  const camp = isCourtyard ? props.find((p) => p.id === 'crate_camp' || p.kind === 'crate') : undefined;
  if (camp && density >= 0.3) {
    put('kaykit-dungeon/bed_floor', v(camp.pos.x + 1.9, 0, camp.pos.z + 1.6), 0.25, 0.5, 'cloth');
    put(
      'quaternius-fantasy-props/WeaponStand',
      v(camp.pos.x + 2.6, 0, camp.pos.z - 0.2),
      -Math.PI / 2 + 0.2,
      0.75,
      'wood',
    );
    const fx = camp.pos.x + 1.8;
    const fz = camp.pos.z - 1.4;
    if (clear(fx, fz, 0.2)) {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        put(pick(BRICKS), v(fx + Math.cos(a) * 0.38, 0, fz + Math.sin(a) * 0.38), a, 1.1, 'stone', '#8f7a62');
      }
      flames.push({ at: v(fx, 0.05, fz), size: 'campfire', light: true });
    }
  }

  // ─── Галерея: гнездо лучницы у северной стены (только Старый двор) ─────────
  const gallery = isCourtyard ? map.def.brushes.find((b) => b.kind === 'platform') : undefined;
  if (gallery && density >= 0.3) {
    const y = gallery.max.y;
    const z = gallery.max.z - 0.35;
    const items: [string, number, number, KitPlacement['kind']][] = [
      ['kaykit-dungeon/box_small', 0.55, 0.6, 'wood'],
      ['kaykit-dungeon/barrel_small', 0.6, 0.5, 'wood'],
      ['quaternius-fantasy-props/Bag', 0.9, 1, 'cloth'],
      ['kaykit-adventurers/items/arrow_bundle', 0.6, 1, 'wood'],
      ['quaternius-fantasy-props/Vase_2', 0.5, 1, 'prop'],
      ['kaykit-dungeon/table_medium_broken', 0.7, 0.45, 'wood'],
    ];
    const n = Math.round(9 * density);
    for (let i = 0; i < n; i++) {
      const x = gallery.min.x + 3 + rnd() * (gallery.max.x - gallery.min.x - 6);
      if (Math.abs(x - 18.25) < 1 || Math.abs(x - 16.25) < 1.2) continue;
      const [piece, off, sc, kind] = pick(items);
      put(piece, v(x, y, z - off * 0.3), rnd() * 6, sc, kind);
    }
  }

  // ─── Подход за воротами: телега, ограда, бочки (вне двора) ──────────────────
  if (isCourtyard && density >= 0.3) {
    put('quaternius-medieval-village/Prop_Wagon', v(7.5, 0, 1.2), Math.PI / 2 + 0.15, 0.95, 'wood');
    put('kaykit-dungeon/barrel_small', v(10.2, 0, 2.3), 0.4, 0.62, 'wood');
    put('kaykit-dungeon/box_small', v(22.5, 0, 2.2), 0.3, 0.7, 'wood');
    put('kaykit-dungeon/barrel_small', v(23.6, 0, 1.9), 1.3, 0.62, 'wood');
    for (let i = 0; i < 4; i++)
      put('quaternius-medieval-village/Prop_WoodenFence_Single', v(-1.5 - i * 2.05, 0, -1), 0, 1, 'wood');
    for (let i = 0; i < 4; i++)
      put('quaternius-medieval-village/Prop_WoodenFence_Single', v(33.5 + i * 2.05, 0, -1), 0, 1, 'wood');
  }

  if (isIndoor) return { placements, grass, flames, decals, pebbles };

  // ─── Трава по швам плит у стен и в углах ────────────────────────────────────
  const tufts = Math.round(140 * density);
  for (let i = 0; i < tufts; i++) {
    const x = 0.5 + rnd() * (W - 1);
    const z = 3.6 + rnd() * (D - 4);
    const nearWall = Math.min(x - 0.5, W - 0.5 - x, z - 3.5);
    if (nearWall > 2.2 && rnd() < 0.85) continue;
    if (!cellWalkable(map, x, z) && groundAt(map, x, z) > 0.6) continue;
    grass.push({ x, y: groundAt(map, x, z), z, s: 0.45 + rnd() * 0.6, tone: rnd() });
  }
  // За воротами — гуще.
  if (isCourtyard) {
    for (let i = 0; i < Math.round(60 * density); i++) {
      const x = rnd() * W;
      const z = rnd() * 2.8;
      if (Math.abs(x - 16) < 3) continue;
      grass.push({ x, y: 0, z, s: 0.6 + rnd() * 0.8, tone: rnd() });
    }
  }

  // ─── Пятна на плитах: мох у стен, грязь и листва по двору, трещины ─────────
  const decalN = Math.round(420 * density);
  const flat = (x: number, z: number, r: number) => {
    const y = groundAt(map, x, z);
    for (const [dx, dz] of [
      [-r, -r],
      [r, -r],
      [r, r],
      [-r, r],
    ] as const) {
      if (!cellWalkable(map, x + dx, z + dz) || groundAt(map, x + dx, z + dz) !== y) return null;
    }
    return y;
  };
  for (let i = 0; i < decalN; i++) {
    const x = 0.6 + rnd() * (W - 1.2);
    const z = 3.6 + rnd() * (D - 4.2);
    const nearWall = Math.min(x - 0.5, W - 0.5 - x, z - 3.5, D - 0.5 - z);
    const roll = rnd();
    let cell: DecalCell;
    let size: number;
    if (nearWall < 2.6 && roll < 0.55) {
      cell = DECAL_MOSS;
      size = 1.2 + rnd() * 1.6;
    } else if (roll < 0.42) {
      cell = DECAL_DIRT;
      size = 1.4 + rnd() * 2.2;
    } else if (roll < 0.72) {
      cell = DECAL_LEAVES;
      size = 0.8 + rnd() * 1.1;
    } else if (roll < 0.9) {
      cell = DECAL_CRACKS;
      size = 0.9 + rnd() * 1.2;
    } else {
      cell = DECAL_MOSS;
      size = 0.8 + rnd() * 1.2;
    }
    const y = flat(x, z, size * 0.35);
    if (y === null) continue;
    decals.push({ x, y, z, rot: rnd() * Math.PI * 2, size, cell, alpha: 0.6 + rnd() * 0.4 });
  }
  // Натоптанная тропа от ворот к арке и в обход колонн: грязь и песок, вдоль неё — листва.
  if (isCourtyard) {
    for (let z = 3.8; z < 17.5; z += 0.7) {
      const x = 16 + Math.sin(z * 0.45) * 0.9 + (rnd() - 0.5) * 0.9;
      const y = flat(x, z, 0.6);
      if (y === null) continue;
      decals.push({
        x,
        y,
        z,
        rot: rnd() * Math.PI * 2,
        size: 1.7 + rnd() * 0.9,
        cell: DECAL_DIRT,
        alpha: 0.55 + rnd() * 0.3,
      });
      if (rnd() < 0.45) {
        const lx = x + (rnd() < 0.5 ? -1 : 1) * (1.3 + rnd() * 0.8);
        const ly = flat(lx, z, 0.4);
        if (ly !== null)
          decals.push({
            x: lx,
            y: ly,
            z,
            rot: rnd() * Math.PI * 2,
            size: 0.8 + rnd() * 0.7,
            cell: DECAL_LEAVES,
            alpha: 0.85,
          });
      }
    }

    // За воротами — грязь дороги и листва.
    for (let i = 0; i < Math.round(30 * density); i++) {
      const x = 2 + rnd() * (W - 4);
      const z = 0.2 + rnd() * 2.6;
      decals.push({
        x,
        y: 0,
        z,
        rot: rnd() * Math.PI * 2,
        size: 1.2 + rnd() * 1.8,
        cell: rnd() < 0.6 ? DECAL_DIRT : DECAL_LEAVES,
        alpha: 0.7 + rnd() * 0.3,
      });
    }
  }
  // Камешки: кучнее у стен и вокруг обломков, редко — посреди двора.
  for (let i = 0; i < Math.round(320 * density); i++) {
    const x = 0.4 + rnd() * (W - 0.8);
    const z = 3.6 + rnd() * (D - 4);
    const nearWall = Math.min(x - 0.5, W - 0.5 - x, z - 3.5, D - 0.5 - z);
    if (nearWall > 3 && rnd() < 0.6) continue;
    if (!cellWalkable(map, x, z)) continue;
    const s = 0.1 + rnd() ** 2 * 0.22;
    // Кучка из 1–3 камешков.
    const n = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const px = x + (rnd() - 0.5) * 0.4;
      const pz = z + (rnd() - 0.5) * 0.4;
      pebbles.push({ x: px, y: groundAt(map, px, pz), z: pz, s: s * (0.6 + rnd() * 0.6), tone: rnd() });
    }
  }
  // Вход во двор изнутри (первый кадр `start`): натоптано от ворот — грязь, листва, сколы, трава в швах, камешки.
  // В конце генератора — прежний декор не сдвигается.
  if (isCourtyard && density >= 0.3) {
    const inYard = (x: number, z: number) => cellWalkable(map, x, z) && groundAt(map, x, z) < 0.3;
    for (let i = 0; i < Math.round(26 * density); i++) {
      const x = 9.5 + rnd() * 13;
      const z = 3.8 + rnd() * 6;
      const roll = rnd();
      const cell = roll < 0.4 ? DECAL_DIRT : roll < 0.75 ? DECAL_LEAVES : DECAL_CRACKS;
      const size = cell === DECAL_DIRT ? 1.1 + rnd() * 1.4 : 0.7 + rnd() * 0.9;
      const y = flat(x, z, size * 0.35);
      if (y === null) continue;
      decals.push({ x, y, z, rot: rnd() * Math.PI * 2, size, cell, alpha: 0.6 + rnd() * 0.35 });
    }
    for (let i = 0; i < Math.round(36 * density); i++) {
      const x = 9.5 + rnd() * 13;
      const z = 3.8 + rnd() * 6;
      if (!inYard(x, z)) continue;
      // Пучки — в швах сетки 2 м.
      const sx = Math.round(x / 2) * 2 + (rnd() - 0.5) * 0.25;
      grass.push({ x: sx, y: groundAt(map, sx, z), z, s: 0.3 + rnd() * 0.35, tone: rnd() });
    }
    for (let i = 0; i < Math.round(40 * density); i++) {
      const x = 9.5 + rnd() * 13;
      const z = 3.8 + rnd() * 6;
      if (!inYard(x, z)) continue;
      pebbles.push({ x, y: groundAt(map, x, z), z, s: 0.06 + rnd() ** 2 * 0.16, tone: rnd() });
    }
  }
  return { placements, grass, flames, decals, pebbles };
}
