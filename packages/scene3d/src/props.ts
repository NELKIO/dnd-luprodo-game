/**
 * Пропы карты по `MapProp.kind`: ворота (две кованые створки), перемычка арки, бочки с маслом, факелы (с огнём и
 * светом), сундук испытания (крышка на кости), приставная лестница, ящики, знамя, обломки. Состояние пропа
 * (`open`, `destroyed`) меняется анимацией; у каждого пропа — коллайдер пикинга по текущему виду.
 */
import type { CompiledMap, MapProp, PropId, PropState } from '@luprodo/rules';
import * as THREE from 'three';
import { arenaProp, forgeFire } from './arenaProps';
import { fitMatrix, type KitContext, kitMaterial, pieceInfo } from './buildMap';
import { campHearth } from './fieldSetDressing';
import { hash01, type KitPlacement } from './kitMapping';
import { PALETTE } from './materials/palette';
import { atlasCellUv } from './materials/recolor';
import { Sculpt, TAU } from './sculpt';
import { cloneRig, disposeSkeletons } from './skinned';

export const PROP_MODELS = [
  'kaykit-dungeon/barrel_small',
  'kaykit-dungeon/torch_mounted',
  'kaykit-dungeon/box_small',
  'kaykit-dungeon/box_large',
  'kaykit-dungeon/rubble_half',
  'kaykit-dungeon/pillar',
  'kaykit-dungeon/wall_half',
  'quaternius-fantasy-props/Chest_Wood',
  'quaternius-medieval-village/Prop_MetalFence_Ornament',
] as const;

export interface TorchInfo {
  id: string;
  /** Точка пламени в мире. */
  flame: THREE.Vector3;
  /** Направление «от стены». */
  out: THREE.Vector3;
}

export interface PropView {
  id: PropId;
  kind: string;
  root: THREE.Group;
  /** Коллайдер пикинга (меши текущего вида). */
  collider: THREE.Object3D;
  meshes: THREE.Mesh[];
  /** Применить состояние (без анимации при `instant`). */
  setState(s: Partial<PropState>, instant?: boolean): void;
  /** Покадровая анимация (створки, крышка). */
  update(dt: number): void;
  torch?: TorchInfo;
  dispose(): void;
}

/** Клон модели с материалами из фабрики (для пропов, которые двигаются целиком). */
function cloneModel(kc: KitContext, key: string, kind: 'prop' | 'wood' | 'metal' | 'stone' | 'cloth'): THREE.Object3D {
  const src = kc.assets.get(key).scene;
  const o = cloneRig(src);
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.frustumCulled = false;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const next = mats.map((mm) => kitMaterial(kc, key, kind, mm));
    m.material = Array.isArray(m.material) ? next : (next[0] as THREE.Material);
    m.castShadow = true;
    m.receiveShadow = true;
    kc.onMesh?.(kind, m);
  });
  return o;
}

/** Обёртка, вписывающая модель в бокс (локальные координаты пропа). */
function fitted(
  kc: KitContext,
  key: string,
  kind: Parameters<typeof cloneModel>[2],
  box: KitPlacement['box'],
  rotY = 0,
) {
  const model = cloneModel(kc, key, kind);
  const info = pieceInfo(kc.assets.get(key).scene);
  const holder = new THREE.Group();
  holder.add(model);
  fitMatrix(info.box, box, rotY, model.matrix);
  model.matrix.decompose(model.position, model.quaternion, model.scale);
  return holder;
}

const v3 = (x: number, y: number, z: number) => ({ x, y, z });

function meshesOf(o: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((n) => {
    if ((n as THREE.Mesh).isMesh && n.visible) out.push(n as THREE.Mesh);
  });
  return out;
}

/** Брусок, все грани которого смотрят в одну ячейку атласа (иначе куб «растягивает» палитру радугой). */
function cellBox(w: number, h: number, d: number, col: number, row: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const [u, v] = atlasCellUv(col, row);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u + (uv.getX(i) - 0.5) * 0.04, v + (uv.getY(i) - 0.5) * 0.1);
  return g;
}

/** Каменная перемычка арки: сегментная арка между опорами, глубина 1 м. */
export function archGeometry(span: number, pierW: number, spring: number, crown: number, top: number, depth: number) {
  const half = span / 2;
  const outer = half + pierW;
  // Окружность через (±half, spring) и (0, crown).
  const yc = (crown * crown - half * half - spring * spring) / (2 * (crown - spring));
  const R = crown - yc;
  const a0 = Math.atan2(spring - yc, half);
  const a1 = Math.PI - a0;
  const s = new THREE.Shape();
  s.moveTo(-outer, spring - 0.25);
  s.lineTo(-half, spring - 0.25);
  s.lineTo(-half, spring);
  s.absarc(0, yc, R, a1, a0, true);
  s.lineTo(half, spring - 0.25);
  s.lineTo(outer, spring - 0.25);
  s.lineTo(outer, top);
  s.lineTo(-outer, top);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.04,
    bevelSegments: 1,
    curveSegments: 18,
  });
  g.translate(0, 0, -depth / 2);
  const [u, v] = atlasCellUv(1, 0);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  g.computeVertexNormals();
  return g;
}

/** Приставная лестница: две тетивы и перекладины, высота `h`, наклон к стене. */
function ladderObject(kc: KitContext, h: number): THREE.Object3D {
  const mat = kc.mats.get({ kind: 'wood', color: PALETTE.wood, roughness: 0.85 });
  const g = new THREE.Group();
  const len = h / Math.cos(0.2);
  const railGeo = new THREE.BoxGeometry(0.07, len, 0.07);
  for (const x of [-0.28, 0.28]) {
    const r = new THREE.Mesh(railGeo, mat);
    r.position.set(x, len / 2, 0);
    r.castShadow = true;
    g.add(r);
  }
  const rungGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.6, 5);
  rungGeo.rotateZ(Math.PI / 2);
  for (let y = 0.3; y < len - 0.1; y += 0.32) {
    const r = new THREE.Mesh(rungGeo, mat);
    r.position.set(0, y, 0);
    r.castShadow = true;
    g.add(r);
  }
  g.rotation.x = -0.2;
  // Authoring point is the upper contact; extend feet out along local +Z.
  g.position.z = h * Math.tan(0.2);
  return g;
}

export function createProp(kc: KitContext, map: CompiledMap, p: MapProp, state: PropState | undefined): PropView {
  const root = new THREE.Group();
  root.name = `prop:${p.id}`;
  root.position.set(p.pos.x, p.pos.y, p.pos.z);
  root.rotation.y = p.rotY;
  let collider: THREE.Object3D = root;
  let update: (dt: number) => void = () => {};
  let setState: PropView['setState'] = () => {};
  let torch: TorchInfo | undefined;
  const st: PropState = { ...(p.state ?? {}), ...(state ?? {}) };

  switch (p.kind) {
    case 'gate': {
      const b = p.blocks ?? { min: v3(-1.5, 0, -0.25), max: v3(1.5, 3.5, 0.25) };
      const w = (b.max.x - b.min.x) / 2;
      const h = b.max.y - b.min.y;
      const leaves: THREE.Group[] = [];
      for (const side of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(side * w, 0, 0);
        const leaf = fitted(kc, 'quaternius-medieval-village/Prop_MetalFence_Ornament', 'metal', {
          min: v3(side < 0 ? 0 : -w, 0, -0.06),
          max: v3(side < 0 ? w : 0, h * 0.86, 0.06),
        });
        hinge.add(leaf);
        hinge.userData.side = side;
        leaves.push(hinge);
        root.add(hinge);
      }
      // Башенки ворот и перемычка над проёмом (окклюдер — плавно исчезают, когда герои проходят под воротами).
      const gateFrame = new THREE.Group();
      gateFrame.name = 'gate:frame';
      gateFrame.userData.occluder = true;
      for (const side of [-1, 1]) {
        const tower = fitted(kc, 'kaykit-dungeon/pillar', 'stone', {
          min: v3(side < 0 ? b.min.x - 0.95 : b.max.x + 0.05, -0.012, -0.45),
          max: v3(side < 0 ? b.min.x - 0.05 : b.max.x + 0.95, 5.4, 0.45),
        });
        gateFrame.add(tower);
      }
      const lintel = fitted(kc, 'kaykit-dungeon/wall_half', 'stone', {
        min: v3(b.min.x, h, -0.3),
        max: v3(b.max.x, 4.6, 0.3),
      });
      gateFrame.add(lintel);
      root.add(gateFrame);
      let openT = st.open ? 1 : 0;
      let goal = openT;
      const apply = () => {
        for (const hinge of leaves) {
          const side = hinge.userData.side as number;
          // Открыто — створки внутрь двора (+Z локально), вдоль стены.
          hinge.rotation.y = side * openT * (Math.PI * 0.47);
        }
      };
      apply();
      setState = (s, instant) => {
        if (s.open === undefined) return;
        goal = s.open ? 1 : 0;
        if (instant) openT = goal;
        apply();
      };
      update = (dt) => {
        if (openT === goal) return;
        openT += Math.sign(goal - openT) * Math.min(Math.abs(goal - openT), dt * 0.8);
        apply();
      };
      const col = new THREE.Group();
      for (const l of leaves) col.add(l);
      root.add(col);
      collider = col;
      break;
    }
    case 'arch': {
      root.userData.occluder = true;
      // Опоры — браши `arch_pier_*` (их рисует кит); перемычку строим по ближайшим опорам.
      const piers = map.def.brushes.filter((b) => b.tags?.includes('arch'));
      const span =
        piers.length >= 2 ? Math.abs((piers[1] as (typeof piers)[0]).min.x - (piers[0] as (typeof piers)[0]).max.x) : 5;
      const pierW = piers[0] ? piers[0].max.x - piers[0].min.x : 1;
      const top = piers[0]?.max.y ?? 4.5;
      // Глубже и шире опор: капители колонн-опор не должны проступать сквозь лицевую грань.
      const geo = archGeometry(span, pierW + 0.12, top - 1.35, top - 0.45, top + 0.35, 1.3);
      const wall = kc.assets.has('kaykit-dungeon/wall') ? pieceInfo(kc.assets.get('kaykit-dungeon/wall').scene) : null;
      const src = wall?.prims[0]?.material;
      const mat = src
        ? kitMaterial(kc, 'kaykit-dungeon/wall', 'stone', src)
        : kc.mats.get({ kind: 'stone', color: '#d6b07a' });
      const arch = new THREE.Mesh(geo, mat);
      arch.castShadow = true;
      arch.receiveShadow = true;
      kc.onMesh?.('stone', arch);
      root.add(arch);
      // Замковый камень.
      const key = new THREE.Mesh(cellBox(0.5, 0.75, 1.42, 1, 0), mat);
      key.position.set(0, top - 0.2, 0);
      key.castShadow = true;
      root.add(key);
      // Карниз поверх перемычки — читаемый силуэт вместо гладкой плиты.
      const outer = span / 2 + pierW + 0.12;
      const cornice = new THREE.Mesh(cellBox(outer * 2 + 0.3, 0.22, 1.55, 0, 3), mat);
      cornice.position.set(0, top + 0.35 + 0.11, 0);
      cornice.castShadow = true;
      cornice.receiveShadow = true;
      root.add(cornice);
      // Импосты — пояски на уровне пяты арки.
      for (const side of [-1, 1]) {
        const imp = new THREE.Mesh(cellBox(pierW + 0.36, 0.18, 1.5, 0, 3), mat);
        imp.position.set(side * (span / 2 + pierW / 2 + 0.06), top - 1.6, 0);
        imp.castShadow = true;
        root.add(imp);
      }
      break;
    }
    case 'barrel_oil': {
      const barrel = fitted(
        kc,
        'kaykit-dungeon/barrel_small',
        'wood',
        {
          min: v3(-0.31, -0.012, -0.31),
          max: v3(0.31, 0.92, 0.31),
        },
        hash01(p.id) * Math.PI * 2,
      );
      // Маслянистая перекраска и метка «огнеопасно».
      barrel.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh) {
          const mat = (m.material as THREE.Material).clone() as THREE.MeshStandardMaterial;
          mat.color?.multiply(new THREE.Color('#b8644a'));
          m.material = mat;
        }
      });
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.335, 0.335, 0.09, 12, 1, true),
        kc.mats.get({ kind: 'prop', color: '#a3241c', roughness: 0.6 }),
      );
      band.position.y = 0.62;
      root.add(band);
      const puddle = new THREE.Mesh(
        new THREE.CircleGeometry(0.55, 14),
        kc.mats.get({ kind: 'prop', color: '#1b1410', roughness: 0.12, transparent: true, opacity: 0.75 }),
      );
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(0.12, 0.022, 0.08);
      Object.assign(puddle.material, {
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      puddle.scale.set(1, 0.7, 1);
      puddle.renderOrder = 2;
      root.add(barrel, puddle);
      collider = barrel;
      setState = (s) => {
        if (s.destroyed) {
          band.visible = barrel.visible = false;
          puddle.scale.set(1.8, 1.4, 1);
        }
      };
      if (st.destroyed) setState(st, true);
      break;
    }
    case 'torch': {
      const t = fitted(kc, 'kaykit-dungeon/torch_mounted', 'metal', {
        min: v3(-0.22, -0.55, -0.05),
        max: v3(0.22, 0.3, 0.42),
      });
      root.add(t);
      const flame = new THREE.Vector3(0, 0.32, 0.3).applyEuler(root.rotation).add(root.position);
      const out = new THREE.Vector3(0, 0, 1).applyEuler(root.rotation);
      torch = { id: p.id, flame, out };
      break;
    }
    case 'chest': {
      const b = p.blocks ?? { min: v3(-0.5, 0, -0.5), max: v3(0.5, 0.7, 0.5) };
      const chest = fitted(kc, 'quaternius-fantasy-props/Chest_Wood', 'wood', {
        min: v3(b.min.x - 0.1, -0.012, -0.38),
        max: v3(b.max.x + 0.1, b.max.y, 0.38),
      });
      root.add(chest);
      let lid: THREE.Object3D | null = null;
      chest.traverse((n) => {
        if (n.name === 'Chest_Top') lid = n;
      });
      const lidBone = lid as THREE.Object3D | null;
      const base = lidBone ? lidBone.rotation.x : 0;
      let openT = st.open ? 1 : 0;
      let goal = openT;
      const apply = () => {
        if (lidBone) lidBone.rotation.x = base - openT * 1.7;
      };
      apply();
      setState = (s, instant) => {
        if (s.open === undefined) return;
        goal = s.open ? 1 : 0;
        if (instant) openT = goal;
        apply();
      };
      update = (dt) => {
        if (openT === goal) return;
        openT += Math.sign(goal - openT) * Math.min(Math.abs(goal - openT), dt * 1.6);
        apply();
      };
      collider = chest;
      break;
    }
    case 'ladder': {
      const link = map.def.climbLinks?.find(
        (l) => l.kind === 'ladder' && Math.hypot(l.from.x - p.pos.x, l.from.z - p.pos.z) < 2,
      );
      const h = link ? Math.abs(link.to.y - link.from.y) : 3;
      const ladder = ladderObject(kc, h + 0.6);
      root.add(ladder);
      collider = ladder;
      break;
    }
    case 'crate': {
      const b = p.blocks ?? { min: v3(-0.5, 0, -0.5), max: v3(0.5, 0.9, 0.5) };
      const crate = fitted(
        kc,
        'kaykit-dungeon/box_small',
        'wood',
        { min: { ...b.min, y: b.min.y - 0.012 }, max: b.max },
        hash01(p.id) < 0.5 ? 0 : Math.PI / 2,
      );
      root.add(crate);
      if (hash01(`${p.id}:stack`) < 0.6) {
        const top = fitted(
          kc,
          'kaykit-dungeon/box_small',
          'wood',
          {
            min: v3(-0.3, b.max.y, -0.28),
            max: v3(0.3, b.max.y + 0.55, 0.32),
          },
          0.4,
        );
        top.rotation.y = 0.35;
        root.add(top);
      }
      collider = crate;
      break;
    }
    case 'drain':
    case 'relay':
    case 'quench': {
      const iron = '#40394c',
        brass = '#d18a42',
        gold = '#ffd276';
      const s = new Sculpt();
      s.drum(iron, 0, 0.09, 0, 0.48, 0.41, 0.18);
      s.drum(brass, 0, 0.22, 0, 0.39, 0.33, 0.09);
      s.drum(iron, 0, 0.49, 0, 0.23, 0.16, 0.53);
      if (p.kind === 'drain') {
        s.rod(brass, [0, 0.64, 0], [0, 0.91, 0.2], 0.109);
        s.add('#d75037', new THREE.TorusGeometry(0.45, 0.072, 6, 16).rotateX(-0.65), 0, 0.91, 0.2);
        for (let i = 0; i < 6; i++) {
          const a = (TAU * i) / 6;
          s.rod(
            gold,
            [0, 0.91, 0.2],
            [0.45 * Math.cos(a), 0.91 + 0.358 * Math.sin(a), 0.2 - 0.272 * Math.sin(a)],
            0.034,
          );
        }
      } else if (p.kind === 'relay') {
        for (const a of [-0.69, 0, 0.69])
          s.add(a ? brass : gold, new THREE.TorusGeometry(0.56, 0.039, 6, 24).rotateX(a).rotateY(a), 0, 1.21, 0);
        s.rod(gold, [-0.39, 0.6, 0], [0.39, 1.82, 0], 0.035);
      } else {
        s.drum(brass, 0, 0.77, 0, 0.19, 0.41, 0.39);
        s.drum(iron, 0, 1, 0, 0.47, 0.47, 0.16);
        for (const k of [-1, 1]) {
          s.rod(brass, [k * 0.35, 0.27, 0], [k * 0.41, 0.96, 0], 0.067);
          s.gem(gold, k * 0.36, 1.11, 0, 0.09, 0.19, 0.09);
        }
      }
      const body = s.mesh(kc, 'metal', `carved:${p.kind}`);
      const light = new Sculpt();
      const relay = p.kind === 'relay',
        drain = p.kind === 'drain';
      const color = relay ? '#8ff5ff' : drain ? '#7fdafe' : '#ffb74c';
      light.gem(color, 0, 0, 0, drain ? 0.13 : 0.22, relay ? 0.39 : 0.18, drain ? 0.13 : 0.22);
      const gem = light.mesh(kc, 'vfx', `device:${p.id}`, { emissive: color, emissiveIntensity: 1.3 });
      gem.position.set(0, drain ? 0.92 : 1.2, drain ? 0.21 : 0);
      root.add(body, gem);
      setState = (s) => {
        if (s.destroyed !== undefined) root.visible = !s.destroyed;
        if (s.active !== undefined) gem.visible = !s.active;
      };
      setState(st);
      break;
    }
    case 'camp': {
      collider = campHearth().mesh(kc, 'stone', 'camp:hearth');
      const flame = forgeFire(kc);
      flame.position.y = 0.23;
      root.add(collider, flame);
      setState = (s) => {
        flame.visible = !s.destroyed && s.active !== false;
      };
      setState(st);
      let t = 0;
      update = (dt) => {
        t += dt;
        flame.scale.y = 1 + 0.09 * Math.sin(t * 7);
      };
      break;
    }
    case 'banner':
    case 'banner_royal':
    case 'desk':
    case 'bookshelf':
    case 'throne':
    case 'wagon':
    case 'tree':
    case 'boulder':
    case 'brazier': {
      collider = arenaProp(kc, map, p);
      root.add(collider);
      if (p.kind === 'tree' || p.kind === 'bookshelf') root.userData.occluder = true;
      if (p.kind === 'desk' || p.kind === 'bookshelf') {
        setState = (s) => {
          if (s.destroyed !== undefined) collider.visible = !s.destroyed;
        };
        setState(st, true);
      }
      if (p.kind === 'brazier') {
        const fire = forgeFire(kc);
        fire.position.y = p.blocks?.max.y ?? 1.1;
        root.add(fire);
        torch = { id: p.id, flame: fire.position.clone().add(root.position), out: new THREE.Vector3(0, 1, 0) };
        // Only animate the silhouette. Point intensity belongs to the existing torch/stableLights path.
        let t = hash01(p.id) * Math.PI * 2;
        update = (dt) => {
          t += dt * 4;
          fire.scale.y = 1 + 0.075 * Math.sin(t) + 0.045 * Math.sin(1.7 * t);
          fire.rotation.z = 0.057 * Math.cos(t);
        };
      }
      break;
    }
    case 'debris': {
      const r = fitted(
        kc,
        'kaykit-dungeon/rubble_half',
        'stone',
        { min: v3(-0.9, 0, -0.6), max: v3(0.9, 0.55, 0.6) },
        hash01(p.id) * 6,
      );
      root.add(r);
      break;
    }
    default: {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.5, 0.5),
        kc.mats.get({ kind: 'prop', color: PALETTE.wood }),
      );
      box.position.y = 0.25;
      root.add(box);
    }
  }
  const meshes = meshesOf(root);
  return {
    id: p.id,
    kind: p.kind,
    root,
    collider,
    meshes,
    setState,
    update,
    ...(torch ? { torch } : {}),
    dispose() {
      disposeSkeletons(root);
    },
  };
}
