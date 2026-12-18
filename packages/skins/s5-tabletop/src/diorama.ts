/**
 * Строитель макета (S5, изолирован в одном файле — после B4 можно перейти на общий kitMapping):
 * браши `CompiledMap` → картонные блоки, покрашенные «акрилом» под известняк; колонны — картонные тубусы;
 * лестница — слоёные ступени; щебень — камешки; мох и пучки «статической травы» у стен и в углах; пропы —
 * миниатюры KayKit / Quaternius в масштабе макета. Всё стоит на планшете (борт из слоёного картона) на столе.
 *
 * Правила не зависят от декора (контракты §6): геометрия пикинга и укрытий — данные карты.
 */
import type { CompiledMap, MapBrush, MapProp, PropId, PropState } from '@luprodo/rules';
import * as THREE from 'three';
import type { Assets } from './assets';
import { mulberry32 } from './dice/sim';
import { GeoBuilder, paintify, paintModel, rockGeometry, tuftGeometry } from './materials';
import { paintBoardEdge, paintBricks, paintCardboard, paintFlame, paintFloor, paintTopStone } from './paint';

/** Верх стола (планшет стоит на нём), м мира. */
export const TABLE_Y = -1.6;
/** Поля планшета вокруг карты. */
export const BOARD_MARGIN = 1.2;
/** Высота «пенька» опущенной стены, м. */
const CUT_STUB = 0.7;

export interface PropView {
  id: PropId;
  root: THREE.Group;
  /** Коллайдер для пикинга (корень — в `pos`). */
  collider: THREE.Object3D;
  setState(s: PropState | undefined, instant: boolean): void;
}

export interface Diorama {
  group: THREE.Group;
  props: Map<PropId, PropView>;
  /** Мировые точки огоньков факелов (для мерцания). */
  flames: THREE.Sprite[];
  /** Мерцание огней и выдвижные стены: `cam` — мировая позиция камеры, `cutaway` — опускать ли стены. */
  update(t: number, dt: number, cam: THREE.Vector3, cutaway: boolean): void;
  dispose(): void;
}

type P3 = [number, number, number];
const v3 = (p: { x: number; y: number; z: number }): P3 => [p.x, p.y, p.z];

/** Подогнать модель под размер: `fit` — целевые габариты (по наибольшей подходящей оси), низ — на y = 0. */
export function fitModel(src: THREE.Object3D, target: { w?: number; h?: number; d?: number }): THREE.Group {
  const inst = src.clone(true);
  const box = new THREE.Box3().setFromObject(inst);
  const size = box.getSize(new THREE.Vector3());
  const ks: number[] = [];
  if (target.w) ks.push(target.w / Math.max(size.x, 1e-3));
  if (target.h) ks.push(target.h / Math.max(size.y, 1e-3));
  if (target.d) ks.push(target.d / Math.max(size.z, 1e-3));
  const k = ks.length ? Math.min(...ks) : 1;
  const center = box.getCenter(new THREE.Vector3());
  inst.position.set(-center.x * k, -box.min.y * k, -center.z * k);
  inst.scale.setScalar(k);
  const g = new THREE.Group();
  g.add(inst);
  return g;
}

export async function buildDiorama(
  map: CompiledMap,
  assets: Assets,
  props: Record<PropId, PropState>,
  matCache: Map<THREE.Material, THREE.Material>,
): Promise<Diorama> {
  const group = new THREE.Group();
  group.name = 's5.diorama';
  const W = map.def.size.w;
  const D = map.def.size.d;
  const rnd = mulberry32(4242);
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // ─── Текстуры и материалы ────────────────────────────────────────────────
  const floorPaint = paintFloor(map);
  own(floorPaint.map);
  own(floorPaint.bump);
  const bricksTex = own(paintBricks());
  const topTex = own(paintTopStone());
  const cardTex = own(paintCardboard());
  const edgeTex = own(paintBoardEdge());
  const flameTex = own(paintFlame());

  const floorMat = own(
    paintify(
      new THREE.MeshStandardMaterial({ map: floorPaint.map, bumpMap: floorPaint.bump, bumpScale: 1.6, roughness: 0.9 }),
      0.35,
    ),
  );
  const brickMat = own(paintify(new THREE.MeshStandardMaterial({ map: bricksTex, roughness: 0.88 }), 0.5));
  const topMat = own(paintify(new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.88 }), 0.5));
  const cardMat = own(new THREE.MeshStandardMaterial({ map: cardTex, roughness: 0.95, color: '#e8d2ae' }));
  const edgeMat = own(new THREE.MeshStandardMaterial({ map: edgeTex, roughness: 0.9 }));
  const rimMat = own(new THREE.MeshStandardMaterial({ color: '#241c15', roughness: 0.75 }));

  // ─── Планшет: поле, кромка, борт из слоёного картона ─────────────────────
  {
    const floorGeo = own(new THREE.PlaneGeometry(W, D, 1, 1));
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(W / 2, 0, D / 2);
    // u = x / W, v = 1 − z / D (холст: строка 0 — z = 0).
    const uv = floorGeo.getAttribute('uv') as THREE.BufferAttribute;
    const p = floorGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / W, 1 - p.getZ(i) / D);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    floor.name = 's5.floor';
    group.add(floor);

    const m = BOARD_MARGIN;
    const rim = new GeoBuilder();
    const y0 = TABLE_Y;
    // Кромка вокруг поля (тёмная «рамка» планшета) — четыре полосы на y = 0.
    const rimTopGeo = new GeoBuilder();
    for (const [a, b] of [
      [
        [-m, -0.02, -m],
        [W + m, 0, 0],
      ],
      [
        [-m, -0.02, D],
        [W + m, 0, D + m],
      ],
      [
        [-m, -0.02, 0],
        [0, 0, D],
      ],
      [
        [W, -0.02, 0],
        [W + m, 0, D],
      ],
    ] as [P3, P3][])
      new GeoBuilder().box(a, b, 4, 0, rimTopGeo);
    const rimMesh = new THREE.Mesh(own(rimTopGeo.build()), rimMat);
    rimMesh.receiveShadow = true;
    group.add(rimMesh);
    // Борт: от стола до верха планшета.
    rim.box([-m, y0, -m], [W + m, 0, D + m], 4, 0, null);
    const edgeGeo = own(rim.build());
    // Тайл борта: u — 4 м, v — вся высота (1,6 м) одним тайлом.
    const uvE = edgeGeo.getAttribute('uv') as THREE.BufferAttribute;
    const pE = edgeGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < uvE.count; i++) uvE.setY(i, (pE.getY(i) - y0) / -y0);
    const edge = new THREE.Mesh(edgeGeo, edgeMat);
    edge.receiveShadow = true;
    edge.castShadow = true;
    group.add(edge);
  }

  // ─── Браши ───────────────────────────────────────────────────────────────
  const sides = new GeoBuilder();
  const tops = new GeoBuilder();
  const caps = new GeoBuilder();
  const pillars = new GeoBuilder();
  const rocks: { p: THREE.Vector3; s: number; r: number; c: THREE.Color }[] = [];
  const tufts: { p: THREE.Vector3; s: number; r: number }[] = [];

  /** Выдвижные секции стен и всё, что на них висит (факелы, знамя, ворота). */
  const cutaways: {
    objs: { o: THREE.Object3D; y0: number }[];
    axis: 'x' | 'z';
    c: number;
    sign: number;
    lo: number;
    hi: number;
    drop: number;
    k: number;
  }[] = [];

  const addTuftsAlong = (a: THREE.Vector3, b: THREE.Vector3, density: number, jitter: number) => {
    const len = a.distanceTo(b);
    const n = Math.floor(len * density);
    for (let i = 0; i < n; i++) {
      if (rnd() < 0.35) continue;
      const t = rnd();
      const p = a.clone().lerp(b, t);
      p.x += (rnd() - 0.5) * jitter;
      p.z += (rnd() - 0.5) * jitter;
      tufts.push({ p, s: 0.22 + rnd() * 0.25, r: rnd() * Math.PI * 2 });
    }
  };

  const brushBox = (b: MapBrush, cap: GeoBuilder | null) => {
    sides.box(v3(b.min), v3(b.max), 2, rnd() * 4, cap, 2);
  };

  for (const b of map.def.brushes) {
    const w = b.max.x - b.min.x;
    const d = b.max.z - b.min.z;
    const tags = b.tags ?? [];
    switch (b.kind) {
      case 'floor':
        break;
      case 'wall': {
        const thin = Math.min(w, d) <= 0.6;
        const h = b.max.y - b.min.y;
        const cut = thin && h >= 2.5;
        if (cut) {
          // Наружная стена — отдельная «выдвижная» секция макета: уходит в планшет, когда заслоняет вид.
          const gs = new GeoBuilder();
          const gc = new GeoBuilder();
          gs.box([b.min.x, 0, b.min.z], [b.max.x, h, b.max.z], 2, rnd() * 4, gc, 2);
          const grp = new THREE.Group();
          grp.name = `wall:${b.id}`;
          grp.position.y = b.min.y;
          const ms = new THREE.Mesh(own(gs.build()), brickMat);
          const mc = new THREE.Mesh(own(gc.build()), cardMat);
          for (const m of [ms, mc]) {
            m.castShadow = true;
            m.receiveShadow = true;
          }
          grp.add(ms, mc);
          group.add(grp);
          const axis: 'x' | 'z' = w < d ? 'x' : 'z';
          const c = axis === 'x' ? (b.min.x + b.max.x) / 2 : (b.min.z + b.max.z) / 2;
          const mid = axis === 'x' ? W / 2 : D / 2;
          cutaways.push({
            objs: [{ o: grp, y0: grp.position.y }],
            axis,
            c,
            sign: Math.sign(c - mid) || 1,
            lo: axis === 'x' ? b.min.z : b.min.x,
            hi: axis === 'x' ? b.max.z : b.max.x,
            drop: h - CUT_STUB,
            k: 0,
          });
        } else brushBox(b, thin ? caps : tops);
        // Мох у подножия стен с плющом.
        if (tags.includes('ivy') || tags.includes('arch')) {
          const y = b.min.y + 0.01;
          if (d > w) {
            addTuftsAlong(
              new THREE.Vector3(b.max.x + 0.15, y, b.min.z),
              new THREE.Vector3(b.max.x + 0.15, y, b.max.z),
              2.2,
              0.3,
            );
            addTuftsAlong(
              new THREE.Vector3(b.min.x - 0.15, y, b.min.z),
              new THREE.Vector3(b.min.x - 0.15, y, b.max.z),
              2.2,
              0.3,
            );
          } else {
            addTuftsAlong(
              new THREE.Vector3(b.min.x, y, b.max.z + 0.15),
              new THREE.Vector3(b.max.x, y, b.max.z + 0.15),
              2.2,
              0.3,
            );
            addTuftsAlong(
              new THREE.Vector3(b.min.x, y, b.min.z - 0.15),
              new THREE.Vector3(b.max.x, y, b.min.z - 0.15),
              2.2,
              0.3,
            );
          }
          // И на гребне стены (кроме выдвижных секций).
          if (!cut)
            addTuftsAlong(
              new THREE.Vector3(b.min.x + 0.2, b.max.y, (b.min.z + b.max.z) / 2),
              new THREE.Vector3(b.max.x - 0.2, b.max.y, (b.min.z + b.max.z) / 2),
              d > w ? 0 : 0.8,
              0.1,
            );
        }
        break;
      }
      case 'platform':
      case 'block': {
        brushBox(b, tops);
        if (b.kind === 'platform') {
          // Пучки у края галереи и в щелях.
          addTuftsAlong(
            new THREE.Vector3(b.min.x + 0.5, b.max.y, b.max.z - 0.4),
            new THREE.Vector3(b.max.x - 0.5, b.max.y, b.max.z - 0.4),
            1.4,
            0.6,
          );
          addTuftsAlong(
            new THREE.Vector3(b.min.x + 0.5, b.min.y, b.min.z - 0.15),
            new THREE.Vector3(b.max.x - 0.5, b.min.y, b.min.z - 0.15),
            2.0,
            0.25,
          );
        }
        break;
      }
      case 'stairs': {
        const rot = b.rotY ?? 0;
        const alongZ = rot === 0 || rot === 180;
        const len = alongZ ? d : w;
        const n = Math.max(4, Math.round(len / 0.66));
        const rise = b.max.y - b.min.y;
        for (let i = 0; i < n; i++) {
          const k = rot === 180 || rot === 270 ? n - 1 - i : i;
          const top = b.min.y + ((k + 0.6) / n) * rise;
          const a0 = i / n;
          const a1 = (i + 1) / n;
          const min: P3 = alongZ ? [b.min.x, b.min.y, b.min.z + a0 * d] : [b.min.x + a0 * w, b.min.y, b.min.z];
          const max: P3 = alongZ ? [b.max.x, top, b.min.z + a1 * d] : [b.min.x + a1 * w, top, b.max.z];
          sides.box(min, max, 2, 0.3 * i, tops, 2);
        }
        break;
      }
      case 'pillar': {
        const h = b.max.y - b.min.y;
        const r = Math.min(w, d) * 0.46;
        const broken = tags.includes('broken');
        const geo = new THREE.CylinderGeometry(r, r * 1.04, h, 20, 4, false);
        if (broken) {
          const p = geo.getAttribute('position') as THREE.BufferAttribute;
          for (let i = 0; i < p.count; i++)
            if (p.getY(i) > h / 2 - 1e-3) p.setY(i, p.getY(i) - 0.25 - (p.getX(i) / r) * 0.3 - (p.getZ(i) / r) * 0.15);
          geo.computeVertexNormals();
          for (let i = 0; i < 5; i++)
            rocks.push({
              p: new THREE.Vector3(
                (b.min.x + b.max.x) / 2 + (rnd() - 0.5) * 2.2,
                0,
                (b.min.z + b.max.z) / 2 + (rnd() - 0.5) * 2.2,
              ),
              s: 0.12 + rnd() * 0.16,
              r: rnd() * 6,
              c: new THREE.Color().setHSL(0.11, 0.3, 0.5 + rnd() * 0.12),
            });
        }
        const m4 = new THREE.Matrix4().makeTranslation(
          (b.min.x + b.max.x) / 2,
          b.min.y + h / 2,
          (b.min.z + b.max.z) / 2,
        );
        // UV тубуса: окружность ≈ 3 м → 1,5 тайла кладки по u, высота — h/2 тайла.
        const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * (h / 2));
        pillars.add(geo, m4);
        geo.dispose();
        // База и капитель — кольца.
        const ring = new THREE.CylinderGeometry(r * 1.22, r * 1.28, 0.3, 20);
        pillars.add(ring, new THREE.Matrix4().makeTranslation((b.min.x + b.max.x) / 2, 0.15, (b.min.z + b.max.z) / 2));
        if (!broken)
          pillars.add(
            ring,
            new THREE.Matrix4().makeTranslation((b.min.x + b.max.x) / 2, b.max.y - 0.15, (b.min.z + b.max.z) / 2),
          );
        ring.dispose();
        for (let i = 0; i < 6; i++) {
          const a = rnd() * Math.PI * 2;
          tufts.push({
            p: new THREE.Vector3(
              (b.min.x + b.max.x) / 2 + Math.cos(a) * r * 1.5,
              0,
              (b.min.z + b.max.z) / 2 + Math.sin(a) * r * 1.5,
            ),
            s: 0.2 + rnd() * 0.2,
            r: rnd() * 6,
          });
        }
        break;
      }
      case 'rubble': {
        const n = Math.round(w * d * 9);
        for (let i = 0; i < n; i++) {
          const x = b.min.x + rnd() * w;
          const z = b.min.z + rnd() * d;
          const s = 0.14 + rnd() * 0.28;
          rocks.push({
            p: new THREE.Vector3(x, b.min.y + rnd() * (b.max.y - b.min.y) * 0.6, z),
            s,
            r: rnd() * 6,
            c: new THREE.Color().setHSL(0.1 + rnd() * 0.03, 0.22 + rnd() * 0.15, 0.42 + rnd() * 0.18),
          });
        }
        break;
      }
    }
  }

  const sideMesh = new THREE.Mesh(own(sides.build()), brickMat);
  const topMesh = new THREE.Mesh(own(tops.build()), topMat);
  const capMesh = new THREE.Mesh(own(caps.build()), cardMat);
  const pillarMesh = new THREE.Mesh(own(pillars.build()), brickMat);
  for (const m of [sideMesh, topMesh, capMesh, pillarMesh]) {
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // ─── Пропы ───────────────────────────────────────────────────────────────
  const propViews = new Map<PropId, PropView>();
  const flames: THREE.Sprite[] = [];
  const flameMat = own(
    new THREE.SpriteMaterial({
      map: flameTex,
      color: '#ffd9a0',
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  const colliderMat = own(new THREE.MeshBasicMaterial({ visible: false }));
  const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
  const want = (key: string) => assets.model(key);
  const [barrel, crate, chest, torch, banner, coins, bag, bucket, pot, vase, sword, shield, weaponStand, skull] =
    await Promise.all([
      want('quaternius-fantasy-props/Barrel'),
      want('quaternius-fantasy-props/Crate_Wooden'),
      want('kaykit-dungeon/chest'),
      want('kaykit-dungeon/torch_mounted'),
      want('kaykit-dungeon/banner_patternA_red'),
      want('kaykit-dungeon/coin_stack_small'),
      want('quaternius-fantasy-props/Bag'),
      want('quaternius-fantasy-props/Bucket_Wooden_1'),
      want('quaternius-fantasy-props/Pot_1_Lid'),
      want('quaternius-fantasy-props/Vase_4'),
      want('quaternius-fantasy-props/Sword_Bronze'),
      want('quaternius-fantasy-props/Shield_Wooden'),
      want('quaternius-fantasy-props/WeaponStand'),
      want('kaykit-dungeon/barrel_small'),
    ]);
  void skull;

  const place = (src: THREE.Group | null, fit: { w?: number; h?: number; d?: number }, pos: P3, rotY: number) => {
    if (!src) return null;
    const g = fitModel(src, fit);
    paintModel(g, matCache);
    g.position.set(pos[0], pos[1], pos[2]);
    g.rotation.y = rotY;
    group.add(g);
    return g;
  };

  const colliderFor = (p: MapProp): THREE.Object3D => {
    const c = new THREE.Group();
    c.position.set(p.pos.x, p.pos.y, p.pos.z);
    const b = p.blocks ?? { min: { x: -0.4, y: 0, z: -0.4 }, max: { x: 0.4, y: 1.2, z: 0.4 } };
    const m = new THREE.Mesh(boxGeo, colliderMat);
    m.scale.set(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
    m.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
    c.add(m);
    c.name = `prop:${p.id}`;
    return c;
  };

  const woodMat = own(paintify(new THREE.MeshStandardMaterial({ color: '#7a5532', roughness: 0.85 })));
  const darkWoodMat = own(paintify(new THREE.MeshStandardMaterial({ color: '#4d3320', roughness: 0.85 })));

  for (const p of map.def.props) {
    const root = new THREE.Group();
    root.name = `prop:${p.id}`;
    root.position.set(p.pos.x, p.pos.y, p.pos.z);
    group.add(root);
    let setState: PropView['setState'] = () => undefined;
    switch (p.kind) {
      case 'barrel_oil': {
        const m = place(barrel, { w: 0.62, h: 0.95 }, [0, 0, 0], rnd() * 6);
        if (m) {
          group.remove(m);
          root.add(m);
          // Красная «масляная» метка — капля краски на крышке.
          const mark = new THREE.Mesh(
            new THREE.CircleGeometry(0.12, 12),
            own(new THREE.MeshStandardMaterial({ color: '#b3261e', roughness: 0.6 })),
          );
          mark.rotation.x = -Math.PI / 2;
          mark.position.y = 0.955;
          root.add(mark);
        }
        setState = (s) => {
          root.visible = !s?.destroyed;
        };
        break;
      }
      case 'crate': {
        const m = place(crate, { w: 0.98, h: 0.9 }, [0, 0, 0], p.rotY + (rnd() - 0.5) * 0.1);
        if (m) {
          group.remove(m);
          root.add(m);
        }
        break;
      }
      case 'chest': {
        const m = place(chest, { w: 1.0, d: 0.9 }, [0, 0, 0], p.rotY);
        if (m) {
          group.remove(m);
          root.add(m);
        }
        const loot = coins ? fitModel(coins, { w: 0.55 }) : null;
        if (loot) {
          paintModel(loot, matCache, 0.5);
          loot.position.set(0, 0, -0.75);
          root.add(loot);
        }
        setState = (s) => {
          if (loot) loot.visible = !!s?.open;
        };
        break;
      }
      case 'torch': {
        const m = place(torch, { h: 1.05 }, [0, 0, 0], p.rotY);
        if (m) {
          group.remove(m);
          root.add(m);
          m.position.y = -0.5;
        }
        const f = new THREE.Sprite(flameMat);
        f.scale.set(0.42, 0.7, 1);
        const dir = new THREE.Vector3(Math.sin(p.rotY), 0, Math.cos(p.rotY));
        f.position.set(dir.x * 0.2, 0.62, dir.z * 0.2);
        root.add(f);
        flames.push(f);
        break;
      }
      case 'banner': {
        const m = place(banner, { h: 3.0 }, [0, -3.0, 0], p.rotY);
        if (m) {
          group.remove(m);
          root.add(m);
        }
        break;
      }
      case 'gate': {
        // Открытые створки на петлях у краёв проёма + перемычка над воротами.
        const b = p.blocks;
        const half = b ? (b.max.x - b.min.x) / 2 : 1.5;
        const h = b ? b.max.y - b.min.y : 3.5;
        const leaves: [THREE.Group, number][] = [];
        for (const s of [-1, 1]) {
          const leaf = new THREE.Group();
          leaf.position.set(s * half, 0, 0.15);
          const plank = new THREE.Mesh(new THREE.BoxGeometry(half - 0.05, h - 0.3, 0.12), woodMat);
          plank.position.set((-s * (half - 0.05)) / 2, (h - 0.3) / 2, 0);
          plank.castShadow = true;
          plank.receiveShadow = true;
          leaf.add(plank);
          for (const yy of [0.6, h - 1]) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(half - 0.1, 0.14, 0.16), darkWoodMat);
            band.position.set((-s * (half - 0.05)) / 2, yy, 0);
            leaf.add(band);
          }
          root.add(leaf);
          leaves.push([leaf, s]);
        }
        setState = (st) => {
          for (const [leaf, s] of leaves) leaf.rotation.y = st?.open === false ? 0 : s * -1.75;
        };
        const lintel = new GeoBuilder();
        lintel.box([-half - 0.3, h, -0.3], [half + 0.3, 4.6, 0.3], 2, 0.5, null);
        const lm = new THREE.Mesh(own(lintel.build()), brickMat);
        lm.castShadow = true;
        root.add(lm);
        break;
      }
      case 'arch': {
        const shape = new THREE.Shape();
        const span = 2.5;
        const outer = 3.42;
        shape.moveTo(-outer, 0);
        shape.lineTo(-span, 0);
        shape.absarc(0, 0, span, Math.PI, 0, true);
        shape.lineTo(outer, 0);
        shape.lineTo(outer, 2.6);
        shape.lineTo(-outer, 2.6);
        shape.closePath();
        const geo = own(new THREE.ExtrudeGeometry(shape, { depth: 0.9, bevelEnabled: false, curveSegments: 18 }));
        const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 0.5);
        const m = new THREE.Mesh(geo, brickMat);
        m.position.set(0, 2.2, -0.45);
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
        break;
      }
      case 'ladder': {
        // Приставная лестница из «зубочисток»: две тетивы и перекладины, прислонена к галерее.
        const top = 3.3;
        const lean = 0.5;
        const len = Math.hypot(top, lean);
        const lad = new THREE.Group();
        for (const s of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len, 6), woodMat);
          rail.position.set(s * 0.3, len / 2, 0);
          rail.castShadow = true;
          lad.add(rail);
        }
        for (let i = 1; i < 9; i++) {
          const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.62, 5), darkWoodMat);
          rung.rotation.z = Math.PI / 2;
          rung.position.set(0, (i * len) / 9, 0);
          lad.add(rung);
        }
        lad.rotation.x = Math.atan2(lean, top);
        lad.rotation.y = 0;
        root.add(lad);
        root.rotation.y = p.rotY + Math.PI;
        break;
      }
      case 'debris': {
        for (let i = 0; i < 14; i++)
          rocks.push({
            p: new THREE.Vector3(p.pos.x + (rnd() - 0.5) * 1.6, p.pos.y, p.pos.z + (rnd() - 0.5) * 1.2),
            s: 0.1 + rnd() * 0.2,
            r: rnd() * 6,
            c: new THREE.Color().setHSL(0.1, 0.25, 0.45 + rnd() * 0.15),
          });
        break;
      }
    }
    // Факелы, знамя, ворота у выдвижной стены опускаются вместе с ней.
    for (const cw of cutaways) {
      const along = cw.axis === 'x' ? p.pos.z : p.pos.x;
      const across = cw.axis === 'x' ? p.pos.x : p.pos.z;
      if (Math.abs(across - cw.c) < 0.8 && along >= cw.lo - 1.6 && along <= cw.hi + 1.6) {
        cw.objs.push({ o: root, y0: root.position.y });
        break;
      }
    }
    const collider = colliderFor(p);
    group.add(collider);
    const view: PropView = { id: p.id, root, collider, setState };
    view.setState(props[p.id] ?? p.state, true);
    propViews.set(p.id, view);
  }

  // ─── Декор вне правил: лагерь дезертиров, бытовые мелочи у стен ─────────
  const decor: [THREE.Group | null, { w?: number; h?: number; d?: number }, P3, number][] = [
    [weaponStand, { w: 1.1 }, [24.2, 0, 23.2], Math.PI],
    [bag, { h: 0.55 }, [22.6, 0, 18.6], 0.4],
    [bag, { h: 0.45 }, [10.2, 0, 21.6], 2.2],
    [bucket, { h: 0.35 }, [12.1, 0, 22.4], 0],
    [pot, { w: 0.45 }, [22.4, 0, 20.4], 1],
    [vase, { h: 0.45 }, [1.1, 0, 4.2], 0],
    [vase, { h: 0.38 }, [30.9, 0, 26.6], 1],
    [sword, { h: 0.9 }, [7.6, 0, 20.9], 1.2],
    [shield, { w: 0.6 }, [25.8, 0, 14.9], -0.6],
    [barrel, { w: 0.55, h: 0.8 }, [30.9, 0, 4.2], 0.7],
    [crate, { w: 0.8, h: 0.75 }, [1.2, 0, 10.6], 0.2],
    [bag, { h: 0.5 }, [1.0, 3, 30.8], 0.6],
    [crate, { w: 0.85, h: 0.8 }, [30.6, 3, 30.7], 0.3],
  ];
  for (const [src, fit, pos, rot] of decor) {
    const m = place(src, fit, pos, rot);
    if (m && fit === decor[7]?.[1]) m.rotation.z = 1.35;
  }
  // Лежанки дезертиров (войлочные коврики) у лагеря.
  const matGeo = own(new THREE.BoxGeometry(0.9, 0.06, 1.9));
  for (const [x, z, r, col] of [
    [23.3, 21.6, 0.3, '#6b4a2f'],
    [9.4, 23.4, -0.4, '#56622f'],
  ] as [number, number, number, string][]) {
    const m = new THREE.Mesh(matGeo, own(paintify(new THREE.MeshStandardMaterial({ color: col, roughness: 1 }))));
    m.position.set(x, 0.03, z);
    m.rotation.y = r;
    m.receiveShadow = true;
    group.add(m);
  }

  // ─── Камешки и трава (по одному вызову отрисовки) ───────────────────────
  // Пучки травы у стен двора, за воротами, вдоль кромки поля.
  for (let i = 0; i < 70; i++)
    tufts.push({ p: new THREE.Vector3(rnd() * W, 0, rnd() * 2.9), s: 0.22 + rnd() * 0.3, r: rnd() * 6 });
  for (let i = 0; i < 90; i++) {
    const side = Math.floor(rnd() * 4);
    const t = rnd();
    const p =
      side === 0
        ? new THREE.Vector3(0.7 + rnd() * 0.5, 0, 3.8 + t * 15)
        : side === 1
          ? new THREE.Vector3(31.3 - rnd() * 0.5, 0, 3.8 + t * 23)
          : side === 2
            ? new THREE.Vector3(3 + t * 26, 0, 27.3 - rnd() * 0.3)
            : new THREE.Vector3(0.7 + t * 30.6, 0, 3.75 + rnd() * 0.4);
    tufts.push({ p, s: 0.2 + rnd() * 0.25, r: rnd() * 6 });
  }
  const tuftGeo = own(tuftGeometry());
  const tuftMat = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
  const tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, tufts.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s3 = new THREE.Vector3();
  tufts.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.r);
    s3.set(t.s, t.s * (0.8 + (i % 5) * 0.1), t.s);
    m4.compose(t.p, q, s3);
    tuftMesh.setMatrixAt(i, m4);
  });
  tuftMesh.castShadow = false;
  tuftMesh.receiveShadow = true;
  group.add(tuftMesh);

  if (rocks.length) {
    const rockGeo = own(rockGeometry(7));
    const rockMat = own(paintify(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), 0.8));
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rocks.forEach((r, i) => {
      q.setFromEuler(new THREE.Euler(r.r * 0.3, r.r, r.r * 0.7));
      s3.set(r.s * 1.2, r.s, r.s);
      m4.compose(r.p.clone().setY(r.p.y + r.s * 0.4), q, s3);
      rockMesh.setMatrixAt(i, m4);
      rockMesh.setColorAt(i, r.c);
    });
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    group.add(rockMesh);
  }

  return {
    group,
    props: propViews,
    flames,
    update(t, dt, cam, cutaway) {
      for (const cw of cutaways) {
        const camAcross = cw.axis === 'x' ? cam.x : cam.z;
        const want = cutaway && (camAcross - cw.c) * cw.sign > 0 ? 1 : 0;
        const k0 = cw.k;
        cw.k += (want - cw.k) * Math.min(1, dt * 5);
        if (Math.abs(cw.k - want) < 1e-3) cw.k = want;
        if (cw.k === k0 && t > 0.1) continue;
        const e = cw.k * cw.k * (3 - 2 * cw.k);
        for (const { o, y0 } of cw.objs) {
          o.position.y = y0 - cw.drop * e;
          o.visible = cw.k < 0.999 || o.name.startsWith('wall:');
        }
      }
      flames.forEach((f, i) => {
        const k = 0.85 + 0.15 * Math.sin(t * 13 + i * 2.1) * Math.sin(t * 7.3 + i);
        f.scale.set(0.42 * (0.9 + 0.1 * k), 0.7 * k, 1);
      });
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
