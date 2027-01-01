/**
 * Сборка сцены карты из размещений кита (`kitMapping.ts`, `decor.ts`): инстансинг по (кусок × примитив),
 * перекрашенный атлас KayKit Dungeon (охристый известняк), процедурные куски (лестница), оттенок на инстанс.
 */
import * as THREE from 'three';
import type { AssetLoader } from './assets';
import { type Box3Like, type KitPlacement, stairCount } from './kitMapping';
import type { DetailMaps, MaterialFactory, MaterialKind } from './materials/palette';
import { ATLAS_COLS, ATLAS_ROWS, atlasCellUv, type RecolorRule, recolorTexture } from './materials/recolor';

/** Серый камень KayKit Dungeon → охристый известняк; остальное (дерево, металл, ткани) без изменений. */
export const DUNGEON_RECOLOR: RecolorRule[] = [
  { from: '#4b5155', to: '#9c7a52' },
  { from: '#828c91', to: '#d6b07a' },
  { from: '#7e8e9b', to: '#c8a26c' },
  { from: '#d5dcdf', to: '#efd9b0' },
  { from: '#908781', to: '#bfa078' },
  { from: '#6b5d53', to: '#9a7d5c' },
  { from: '#ddd1c4', to: '#ead2a8' },
  // Сорняки и плющ кита — из бирюзовых в оливковые, под выгоревшую траву двора.
  { from: '#38a48d', to: '#62783a' },
  { from: '#53ab47', to: '#76893f' },
  { from: '#68b46f', to: '#8a9a4e' },
];

export interface KitContext {
  assets: AssetLoader;
  mats: MaterialFactory;
  /** Детализация камня (режим `pbr`). */
  detail?: DetailMaps | null;
  /** Хук скина для каждого созданного меша. */
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void;
}

interface Prim {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
}
export interface PieceInfo {
  box: THREE.Box3;
  prims: Prim[];
}

const pieceCache = new WeakMap<THREE.Object3D, PieceInfo>();

/** Примитивы модели с матрицами относительно корня и общий бокс. */
export function pieceInfo(root: THREE.Object3D): PieceInfo {
  let info = pieceCache.get(root);
  if (info) return info;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const prims: Prim[] = [];
  const box = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const matrix = inv.clone().multiply(m.matrixWorld);
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const sk = o as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh && sk.skeleton) {
      sk.skeleton.update();
      sk.computeBoundingBox();
      sk.computeBoundingSphere();
      tmpBox.copy(sk.boundingBox as THREE.Box3).applyMatrix4(matrix);
    } else {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      tmpBox.copy(m.geometry.boundingBox as THREE.Box3).applyMatrix4(matrix);
    }
    box.union(tmpBox);
    if (mats.length === 1) prims.push({ geometry: m.geometry, material: mats[0] as THREE.Material, matrix });
    else
      for (const g of m.geometry.groups) {
        const sub = m.geometry.clone();
        sub.clearGroups();
        sub.setDrawRange(g.start, g.count);
        prims.push({ geometry: sub, material: mats[g.materialIndex ?? 0] as THREE.Material, matrix });
      }
  });
  info = { box, prims };
  pieceCache.set(root, info);
  return info;
}

const _m = new THREE.Matrix4();
const _s = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _v = new THREE.Vector3();

/** Bake a GLB instance in metres. The shipped meshopt positions are normalized
 * int16: applying a world transform directly to those attributes clamps at ±1.
 * Copy only the channels consumed by the static kit, never mutate the loader. */
export function bakeKitInstance(source: THREE.BufferGeometry, matrix: THREE.Matrix4) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const src = source.getAttribute(name);
    if (!src) continue;
    const dst = new THREE.BufferAttribute(new Float32Array(src.count * src.itemSize), src.itemSize);
    for (let i = 0; i < src.count; i++) {
      if (src.itemSize === 2) dst.setXY(i, src.getX(i), src.getY(i));
      else dst.setXYZ(i, src.getX(i), src.getY(i), src.getZ(i));
    }
    g.setAttribute(name, dst);
  }
  const { start, count } = source.drawRange;
  if (source.index) g.setIndex(new THREE.BufferAttribute(source.index.array.slice(start, start + count), 1));
  else if (Number.isFinite(count)) g.setIndex(Array.from({ length: count }, (_, i) => start + i));
  return g.applyMatrix4(matrix);
}

/** Матрица, вписывающая бокс модели `local` (после поворота `rotY`) в целевой бокс. */
export function fitMatrix(local: THREE.Box3, target: Box3Like, rotY: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  const lx = Math.max(local.max.x - local.min.x, 1e-4);
  const ly = Math.max(local.max.y - local.min.y, 1e-4);
  const lz = Math.max(local.max.z - local.min.z, 1e-4);
  const tx = target.max.x - target.min.x;
  const ty = target.max.y - target.min.y;
  const tz = target.max.z - target.min.z;
  const quarter = Math.round(rotY / (Math.PI / 2));
  const swap = Math.abs(quarter) % 2 === 1;
  const sx = (swap ? tz : tx) / lx;
  const sz = (swap ? tx : tz) / lz;
  const sy = ty / ly;
  _s.makeScale(sx, sy, sz);
  _r.makeRotationY(rotY);
  out.multiplyMatrices(_r, _s);
  // Мин. угол повёрнутого масштабированного бокса.
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 8; i++) {
    _v.set(i & 1 ? local.max.x : local.min.x, i & 2 ? local.max.y : local.min.y, i & 4 ? local.max.z : local.min.z);
    _v.applyMatrix4(out);
    minX = Math.min(minX, _v.x);
    minY = Math.min(minY, _v.y);
    minZ = Math.min(minZ, _v.z);
  }
  _m.makeTranslation(target.min.x - minX, target.min.y - minY, target.min.z - minZ);
  out.premultiply(_m);
  return out;
}

/** Свободная постановка: низ-центр бокса модели в `at`, поворот, равномерный масштаб. */
export function placeMatrix(
  local: THREE.Box3,
  at: { x: number; y: number; z: number },
  rotY: number,
  scale: number,
  out = new THREE.Matrix4(),
  lie = false,
): THREE.Matrix4 {
  const cx = (local.min.x + local.max.x) / 2;
  const cy = (local.min.y + local.max.y) / 2;
  const cz = (local.min.z + local.max.z) / 2;
  if (lie) {
    // Положить плашмя: поворот на 90° вокруг X относительно центра, низ — на `at.y`.
    _m.makeTranslation(-cx, -cy, -cz);
    _s.makeScale(scale, scale, scale);
    out
      .copy(_m)
      .premultiply(_s)
      .premultiply(_r.makeRotationX(Math.PI / 2))
      .premultiply(_r.makeRotationY(rotY));
    _m.makeTranslation(at.x, at.y + ((local.max.z - local.min.z) / 2) * scale, at.z);
    return out.premultiply(_m);
  }
  _m.makeTranslation(-cx, -local.min.y, -cz);
  _s.makeScale(scale, scale, scale);
  _r.makeRotationY(rotY);
  out.copy(_m).premultiply(_s).premultiply(_r);
  _m.makeTranslation(at.x, at.y, at.z);
  out.premultiply(_m);
  return out;
}

const atlasCache = new Map<unknown, THREE.Texture>();
/** Атлас KayKit Dungeon у материала куска → общий перекрашенный (один на все куски с одинаковой картинкой). */
export function dungeonAtlas(src: THREE.Texture): THREE.Texture {
  const image = src.image ?? src;
  const cached = atlasCache.get(image);
  if (cached) return cached;
  const tex = recolorTexture(src, DUNGEON_RECOLOR, 512);
  tex.userData.shared = true;
  atlasCache.set(image, tex);
  return tex;
}
/** Освободить общий атлас (вызывает `retainSharedCaches`, когда ушла последняя сцена). */
export function resetDungeonAtlas(): void {
  for (const tex of atlasCache.values()) tex.dispose();
  atlasCache.clear();
}

/** Материал куска кита по исходному материалу glTF. */
export function kitMaterial(
  kc: KitContext,
  piece: string,
  kind: MaterialKind,
  src: THREE.Material,
  tint?: string,
): THREE.Material {
  const s = src as THREE.MeshStandardMaterial;
  const isDungeon = piece.startsWith('kaykit-dungeon/');
  const map = s.map ? (isDungeon ? dungeonAtlas(s.map) : s.map) : null;
  const glow = s.emissive && (s.emissive.r > 0.2 || s.emissive.g > 0.2) ? s.emissive : undefined;
  const detail = kind === 'stone' || kind === 'ground' || kind === 'meadow' ? kc.detail : null;
  return kc.mats.get({
    kind,
    source: src,
    map,
    // Куски подземелья берут цвет из перекрашенного атласа; у остальных (плющ Quaternius) цвет материала — часть вида.
    ...(isDungeon ? { color: '#ffffff' } : {}),
    ...(tint ? { tint } : {}),
    roughness: kind === 'metal' ? 0.45 : 0.88,
    metalness: kind === 'metal' ? 0.6 : 0,
    ...(glow ? { emissive: glow, emissiveIntensity: 1.5 } : {}),
    detail,
    transparent: s.transparent,
    alphaTest: s.alphaTest,
    side: s.side,
  });
}

// ─── Процедурные куски ───────────────────────────────────────────────────────

/** ExtrudeGeometry is still in metres: XY is the cut profile, Z runs across the path.
 * Project onto each face's tangent plane before the placement turn. Leave the bright
 * atlas trim at the right of each cell out, shrinking the chart only for oversized runs. */
function masonryUVs(g: THREE.ExtrudeGeometry) {
  const pos = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  g.computeBoundingBox();
  const bounds = g.boundingBox as THREE.Box3;
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const top = atlasCellUv(1, 0);
  const side = atlasCellUv(0, 0);
  for (let i = 0; i < pos.count; i++) {
    const nx = normal.getX(i);
    const ny = normal.getY(i);
    const cap = Math.abs(normal.getZ(i)) > 0.5;
    const x = pos.getX(i) - center.x;
    const y = pos.getY(i) - center.y;
    const u = cap ? x : pos.getZ(i) - center.z;
    const v = cap ? -y : ny * x - nx * y;
    const width = cap ? size.x : size.z;
    const height = cap ? size.y : Math.abs(ny) * size.x + Math.abs(nx) * size.y;
    const [u0, v0] = ny > 0.5 ? top : side;
    const scale = Math.min(1 / 32, 0.66 / (ATLAS_COLS * width), 0.86 / (ATLAS_ROWS * height));
    uv.setXY(i, u0 + scale * u, v0 + scale * v);
  }
}

/** Continuous slope, matching rampY even between cell centres.
 * Skirt sinks below floor tiles (`-0.20`), toe clears ground (`+0.012`), sides inset 1 cm and high back wall
 * tucks 2 cm into the ridge — preventing both Z-fighting and ground-seam gaps at ramp/platform edges. */
function rampGeometry(box: Box3Like, turn: number) {
  const { min, max } = box;
  const swap = Math.abs(Math.sin(turn)) > 0.5;
  const rawW = swap ? max.z - min.z : max.x - min.x;
  const w = rawW > 0.5 ? rawW - 0.02 : rawW;
  const d = swap ? max.x - min.x : max.z - min.z;
  const h = max.y - min.y;
  const skirt = 0.2;
  const toe = Math.min(0.012, h * 0.05);
  const tuck = 0.02;
  const profile = new THREE.Shape([
    new THREE.Vector2(-d / 2 - tuck, -skirt),
    new THREE.Vector2(-d / 2 - tuck, Math.max(toe, h - 0.08)),
    new THREE.Vector2(-d / 2, h),
    new THREE.Vector2(d / 2, toe),
    new THREE.Vector2(d / 2, -skirt),
  ]);
  const g = new THREE.ExtrudeGeometry(profile, { depth: w, bevelEnabled: false });
  masonryUVs(g);
  g.translate(0, 0, -w / 2)
    .rotateY(Math.PI / 2 + turn)
    .translate((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
  return g;
}

/** Лестница: `n` ступеней сплошными блоками, подъём вдоль +Z локально (поворот `rotY` — направление вверх). */
export function stairsGeometry(box: Box3Like, rotY: number, riser = 0.25): THREE.BufferGeometry {
  const quarter = ((Math.round(rotY / (Math.PI / 2)) % 4) + 4) % 4;
  const swap = quarter % 2 === 1;
  const W = swap ? box.max.z - box.min.z : box.max.x - box.min.x;
  const L = swap ? box.max.x - box.min.x : box.max.z - box.min.z;
  const H = box.max.y - box.min.y;
  const n = stairCount(H, riser);
  const tread = L / n;
  const profile = new THREE.Shape();
  profile.moveTo(L / 2, 0);
  for (let i = 0; i < n; i++) {
    const y = (H * (i + 1)) / n;
    profile.lineTo(L / 2 - i * tread, y);
    profile.lineTo(L / 2 - (i + 1) * tread, y);
  }
  profile.lineTo(-L / 2, 0);
  const merged = new THREE.ExtrudeGeometry(profile, { depth: W, bevelEnabled: false });
  masonryUVs(merged);
  merged.translate(0, 0, -W / 2).rotateY(((quarter + 1) * Math.PI) / 2);
  merged.translate((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  return merged;
}

/** Слить неиндексированные/индексированные геометрии с одинаковыми атрибутами (position, normal, uv). */
export function mergeSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const p of parts) {
    vCount += p.getAttribute('position').count;
    iCount += p.index ? p.index.count : p.getAttribute('position').count;
  }
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const idx = new Uint32Array(iCount);
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    const pa = p.getAttribute('position') as THREE.BufferAttribute;
    const na = p.getAttribute('normal') as THREE.BufferAttribute;
    const ua = p.getAttribute('uv') as THREE.BufferAttribute | undefined;
    for (let k = 0; k < pa.count; k++) {
      pos.set([pa.getX(k), pa.getY(k), pa.getZ(k)], (vo + k) * 3);
      nor.set([na.getX(k), na.getY(k), na.getZ(k)], (vo + k) * 3);
      if (ua) uvs.set([ua.getX(k), ua.getY(k)], (vo + k) * 2);
    }
    if (p.index) for (let k = 0; k < p.index.count; k++) idx[io++] = (p.index.getX(k) as number) + vo;
    else for (let k = 0; k < pa.count; k++) idx[io++] = k + vo;
    vo += pa.count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// ─── Сборка ──────────────────────────────────────────────────────────────────

export interface BuiltKit {
  group: THREE.Group;
  /** Число инстансов по кускам (для отчёта). */
  counts: Record<string, number>;
  meshes: THREE.InstancedMesh[];
}

/** Загрузить куски и собрать инстансированные меши. */
export async function buildKit(placements: readonly KitPlacement[], kc: KitContext, name = 'kit'): Promise<BuiltKit> {
  const group = new THREE.Group();
  group.name = name;
  const byPiece = new Map<string, KitPlacement[]>();
  for (const p of placements) {
    const list = byPiece.get(p.piece);
    if (list) list.push(p);
    else byPiece.set(p.piece, [p]);
  }
  const keys = [...byPiece.keys()].filter((k) => !k.startsWith('proc:'));
  await Promise.all(keys.map((k) => kc.assets.model(k)));
  const counts: Record<string, number> = {};
  const meshes: THREE.InstancedMesh[] = [];
  const occluderGroups = new Map<string, THREE.Group>();
  const color = new THREE.Color();
  const fit = new THREE.Matrix4();
  const inst = new THREE.Matrix4();

  const occluderParent = (id: string): THREE.Group => {
    let g = occluderGroups.get(id);
    if (!g) {
      g = new THREE.Group();
      g.name = `${name}:occluder:${id}`;
      g.userData.occluder = true;
      occluderGroups.set(id, g);
      group.add(g);
    }
    return g;
  };

  for (const [piece, list] of byPiece) {
    counts[piece] = list.length;
    if (piece.startsWith('proc:')) {
      // Opposed approaches to the orrery share geometry format, tint and shadow policy.
      if (
        piece === 'proc:ramp' &&
        list.length > 1 &&
        list.every((p) => p.kind === list[0]?.kind && p.tint === list[0]?.tint && p.castShadow === list[0]?.castShadow)
      ) {
        const first = list[0] as KitPlacement;
        group.add(proceduralPiece(kc, first, mergeSimple(list.map((p) => rampGeometry(p.box, p.rotY)))));
      } else for (const p of list) group.add(proceduralPiece(kc, p));
      continue;
    }
    const info = pieceInfo(kc.assets.get(piece).scene);
    // Разделить по (вид, тень, группа-окклюдер) — у одного куска могут быть разные виды материала и секции выреза.
    const buckets = new Map<string, KitPlacement[]>();
    for (const p of list) {
      const k = `${p.kind}|${p.castShadow ? 1 : 0}|${p.receiveShadow ? 1 : 0}|${p.occluder ?? ''}`;
      const b = buckets.get(k);
      if (b) b.push(p);
      else buckets.set(k, [p]);
    }
    for (const bucket of buckets.values()) {
      const first = bucket[0] as KitPlacement;
      const targetParent = first.occluder ? occluderParent(first.occluder) : group;
      for (const prim of info.prims) {
        const mat = kitMaterial(kc, piece, first.kind, prim.material);
        const mesh = new THREE.InstancedMesh(prim.geometry, mat, bucket.length);
        mesh.name = `${name}:${piece}`;
        bucket.forEach((p, i) => {
          if (p.at) placeMatrix(info.box, p.at, p.rotY, p.scale ?? 1, fit, !!p.params?.lie);
          else fitMatrix(info.box, p.box, p.rotY, fit);
          // Keep the vine's spread along the wall but compress its depth about the fitted centre.
          if (p.at && p.piece.includes('Prop_Vine')) {
            const z = (info.box.min.z + info.box.max.z) / 2;
            const k = Math.min(1, 0.16 / ((info.box.max.z - info.box.min.z) * (p.scale ?? 1)));
            fit.multiply(_s.makeScale(1, 1, k).setPosition(0, 0, z * (1 - k)));
          }
          inst.multiplyMatrices(fit, prim.matrix);
          mesh.setMatrixAt(i, inst);
          mesh.setColorAt(i, color.set(p.tint ?? '#ffffff'));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.castShadow = !!first.castShadow;
        mesh.receiveShadow = first.receiveShadow ?? true;
        mesh.computeBoundingSphere();
        mesh.computeBoundingBox();
        mesh.userData.kind = first.kind;
        kc.onMesh?.(first.kind, mesh);
        targetParent.add(mesh);
        meshes.push(mesh);
      }
    }
  }
  return { group, counts, meshes };
}

function proceduralPiece(kc: KitContext, p: KitPlacement, merged?: THREE.BufferGeometry): THREE.Object3D {
  if (p.piece === 'proc:stairs' || p.piece === 'proc:ramp') {
    // Материал — тот же перекрашенный атлас, что у стен (ячейки кладки).
    const wall = kc.assets.has('kaykit-dungeon/wall') ? pieceInfo(kc.assets.get('kaykit-dungeon/wall').scene) : null;
    const src = wall?.prims[0]?.material;
    const mat = src
      ? kitMaterial(kc, 'kaykit-dungeon/wall', p.kind, src, p.tint)
      : kc.mats.get({ kind: p.kind, color: p.tint ?? '#d6b07a', detail: kc.detail ?? null });
    const geo = merged ?? (p.piece === 'proc:ramp' ? rampGeometry(p.box, p.rotY) : stairsGeometry(p.box, p.rotY));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `kit:${p.piece}:${p.brush ?? ''}`;
    mesh.castShadow = !!p.castShadow;
    mesh.receiveShadow = true;
    mesh.userData.kind = p.kind;
    kc.onMesh?.(p.kind, mesh);
    return mesh;
  }
  return new THREE.Group();
}
