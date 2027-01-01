/**
 * Пропы карты по `MapProp.kind`: ворота (две кованые створки), перемычка арки, бочки с маслом, факелы (с огнём и
 * светом), сундук испытания (крышка на кости), приставная лестница, ящики, знамя, обломки. Состояние пропа
 * (`open`, `destroyed`) меняется анимацией; у каждого пропа — коллайдер пикинга по текущему виду.
 */
import type { CompiledMap, MapProp, PropId, PropState } from '@luprodo/rules';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { arenaProp } from './arenaProps';
import { fitMatrix, type KitContext, kitMaterial, mergeSimple, pieceInfo } from './buildMap';
import { sweep } from './characters/relief';
import { campHearth } from './fieldSetDressing';
import { hash01, type KitPlacement, rngFrom } from './kitMapping';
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

/** Matrices and per-ID geometry remain available to picking / TeamInk, not the main pass. */
export const PROP_PROXY_LAYER = 31;

function setSolidVisible(mesh: THREE.Object3D, visible: boolean) {
  mesh.visible = visible;
  if (visible) mesh.layers.set(mesh.userData.batchedProxy ? PROP_PROXY_LAYER : 0);
  else mesh.layers.disableAll(); // A raycaster doesn't respect Object3D.visible.
}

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

function meshesOf(o: THREE.Object3D, includeHidden = false): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((n) => {
    if ((n as THREE.Mesh).isMesh && (includeHidden || n.visible)) out.push(n as THREE.Mesh);
  });
  return out;
}

/** Брусок, все грани которого смотрят в одну ячейку атласа (иначе куб «растягивает» палитру радугой). */
function cellBox(w: number, h: number, d: number, col: number, row: number): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * 0.178);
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
    bevelSegments: 2,
    curveSegments: 22,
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
  const pieces: THREE.BufferGeometry[] = [];
  for (const x of [-0.28, 0.28])
    pieces.push(new RoundedBoxGeometry(0.07, len, 0.07, 1, 0.012).translate(x, len / 2, 0));
  for (let y = 0.3; y < len - 0.1; y += 0.32) {
    pieces.push(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 12).rotateZ(Math.PI / 2).translate(0, y, 0));
  }
  const ladder = new THREE.Mesh(mergeSimple(pieces), mat);
  ladder.castShadow = ladder.receiveShadow = true;
  kc.onMesh?.('wood', ladder);
  g.add(ladder);
  g.rotation.x = -0.2;
  // Authoring point is the upper contact; extend feet out along local +Z.
  g.position.z = h * Math.tan(0.2);
  return g;
}

const obsidian = '#393451',
  bronze = '#be7640',
  gilt = '#efb958',
  azure = '#61d8e6';

// Turned rims keep specular highlights along the lip rather than a hard cylinder seam.
function rim(s: Sculpt, color: string, y: number, r: number, thickness = 0.024) {
  s.add(color, new THREE.TorusGeometry(r, thickness, 6, 20).rotateX(Math.PI / 2), 0, y, 0);
}
function flameTongue(a: number, h: number) {
  const at = (r: number, y: number, offset: number) =>
    new THREE.Vector3(Math.cos(a + offset) * r, y, Math.sin(a + offset) * r);
  return sweep(
    [at(0.17, 0, 0), at(0.279, 0.42 * h, 0.39), at(0.337, 0.76 * h, 0.58), at(0.343, h, 0.424)],
    [0.153, 0.109, 0.072, 0],
    7,
    7,
  );
}

function addFlames(s: Sculpt) {
  for (let i = 0; i < 6; i++) s.add(i % 2 ? '#ff7431' : '#ffb137', flameTongue((i * TAU) / 6, i % 2 ? 0.39 : 0.63));
  s.add(
    '#ffe382',
    sweep(
      [
        new THREE.Vector3(0, -0.029, 0),
        new THREE.Vector3(0, 0.23, 0),
        new THREE.Vector3(-0.109, 0.612, 0.07),
        new THREE.Vector3(0, 0.93, 0.04),
      ],
      [0.2, 0.287, 0.164, 0],
      10,
      9,
    ),
  );
}
function hearthFire(kc: KitContext) {
  const fire = new Sculpt();
  fire.drum('#ff5923', 0, 0, 0, 0.36, 0.34, 0.05, 16);
  addFlames(fire);
  const mesh = fire.mesh(kc, 'vfx', 'forge:fire', { emissive: '#ff5915', emissiveIntensity: 1.55 });
  mesh.geometry.scale(0.81, 0.83, 0.81);
  return mesh;
}

/** Each relic has a single opaque casting, plus only the parts that need a
 * separate transform or glass. Materials belong to the scene factory. */
function spireProp(kc: KitContext, root: THREE.Group, p: MapProp, initial: PropState): PropView {
  const body = new Sculpt(),
    magic = new Sculpt(),
    glass = new Sculpt();
  const chest = p.kind === 'spireChest';
  const vat = p.kind === 'spireVat';
  const crystal = p.kind === 'spireCrystal';
  const shrine = p.kind === 'spireShrine';
  const obelisk = p.kind === 'spireObelisk';
  const brazier = p.kind === 'spireBrazier';
  if (shrine) {
    body.add(obsidian, new RoundedBoxGeometry(1.14, 0.2, 1.14, 1, 0.06), 0, 0.1);
    body.drum(bronze, 0, 0.25, 0, 0.56, 0.47, 0.1, 16);
    body.drum('#625973', 0, 0.45, 0, 0.49, 0.36, 0.3, 16);
    body.drum(gilt, 0, 0.66, 0, 0.4, 0.51, 0.12, 16);
    rim(body, gilt, 0.312, 0.48);
    rim(body, bronze, 0.71, 0.502);
    body.add(bronze, new THREE.TorusGeometry(0.61, 0.054, 8, 36), 0, 1.28);
    for (let i = 0; i < 8; i++)
      body.gem(gilt, 0.61 * Math.cos((i * TAU) / 8), 1.28 + 0.61 * Math.sin((i * TAU) / 8), 0, 0.084, 0.13, 0.084);
    magic.gem(azure, 0, 0, 0, 0.27, 0.43, 0.27);
    for (const k of [-1, 1]) {
      magic.rod('#ffdc73', [0, -0.21, k * 0.17], [0, 0.19, k * 0.17], 0.033);
      for (const side of [-1, 1]) magic.rod('#ffdc73', [0, 0.07, k * 0.2], [side * 0.15, 0.23, k * 0.12], 0.036);
    }
  } else if (chest) {
    // Hollow box with an actual rear hinge; the sun seal travels with the lid.
    body.box('#211b35', 0, 0.09, 0, 1.18, 0.18, 0.8);
    for (const k of [-1, 1]) {
      body.box(obsidian, 0, 0.33, k * 0.35, 1.14, 0.3, 0.1);
      body.box(obsidian, k * 0.52, 0.33, 0, 0.1, 0.3, 0.6);
      body.box(gilt, k * 0.43, 0.258, 0, 0.105, 0.476, 0.89);
      body.box(bronze, 0, 0.435, k * 0.403, 1.175, 0.076, 0.042);
      body.gem(gilt, k * 0.18, 0.23, 0, 0.145, 0.135, 0.16);
      magic.add(gilt, new RoundedBoxGeometry(0.109, 0.29, 0.85, 1, 0.033), k * 0.43, 0.125, 0.4);
      for (const z of [-0.455, 0.455])
        for (const y of [0.105, 0.361]) body.add('#ffe2a1', new THREE.SphereGeometry(0.026, 8, 4), k * 0.43, y, z);
    }
    magic.add(obsidian, new RoundedBoxGeometry(1.18, 0.22, 0.8, 2, 0.096), 0, 0.11, 0.4);
    magic.add(gilt, new THREE.TorusGeometry(0.218, 0.036, 6, 24).rotateX(Math.PI / 2), 0, 0.26, 0.4);
    magic.gem(azure, 0, 0.282, 0.4, 0.12, 0.062, 0.18);
    magic.gem(gilt, 0, 0, 0.844, 0.142, 0.165, 0.05);
  } else if (vat) {
    body.drum(bronze, 0, 0.13, 0, 0.56, 0.51, 0.26, 12);
    body.drum('#27966c', 0, 0.57, 0, 0.42, 0.42, 0.62, 12);
    body.drum('#673d35', 0, 1.18, 0, 0.54, 0.33, 0.22, 12);
    body.drum(gilt, 0, 1.36, 0, 0.18, 0.18, 0.14, 16);
    rim(body, gilt, 0.26, 0.508);
    rim(body, gilt, 1.07, 0.523);
    glass.add('#69f8bf', new THREE.CylinderGeometry(0.49, 0.49, 0.81, 16, 1, true), 0, 0.665);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8,
        x = Math.cos(a),
        z = Math.sin(a);
      body.drum(bronze, x * 0.49, 0.655, z * 0.49, 0.046, 0.046, 0.88, 8);
      body.gem(gilt, x * 0.454, 1.145, z * 0.454, 0.047, 0.052, 0.047);
      magic.gem(i % 2 ? '#ffbe3d' : '#92ff99', 0.439 * x, 0.46 + ((i * 3) % 8) * 0.071, 0.439 * z, 0.057, 0.074, 0.057);
    }
    magic.drum('#64eb84', 0, 0.9, 0, 0.44, 0.44, 0.16, 12);
  } else if (brazier) {
    body.drum(obsidian, 0, 0.13, 0, 0.48, 0.31, 0.26, 16);
    body.drum(bronze, 0, 0.69, 0, 0.23, 0.13, 0.86, 16);
    body.drum('#6b4040', 0, 1.24, 0, 0.18, 0.55, 0.38, 20);
    body.drum(gilt, 0, 1.49, 0, 0.57, 0.57, 0.12, 20);
    rim(body, gilt, 0.273, 0.274);
    rim(body, bronze, 1.512, 0.572);
    for (let i = 0; i < 6; i++) {
      const a = (TAU * i) / 6,
        x = Math.cos(a),
        z = Math.sin(a);
      body.rod(bronze, [0.14 * x, 0.81, 0.14 * z], [0.52 * x, 1.73, 0.52 * z], 0.078, 0.026);
    }
    addFlames(magic);
  } else if (crystal) {
    // Vary the fan inside the blocker, not root.scale: the central spire still marks LOS height.
    const random = rngFrom(`prism:${p.id}`);
    const yaw = random() * TAU;
    body.drum(obsidian, 0, 0.14, 0, 0.69, 0.54, 0.28, 16);
    for (let i = 0; i < 5; i++) {
      const a = yaw + (i * TAU) / 5 + random() * 0.4;
      const scale = 0.8 + random() * 0.45;
      const spread = 0.35 + random() * 0.18;
      const tip: [number, number, number] = [
        Math.sin(a) * spread,
        (1.12 + (i % 3) * 0.32) * scale,
        Math.cos(a) * spread,
      ];
      body.rod(i % 2 ? '#7651ac' : '#309ab9', [0, 0.1, 0], tip, 0.27 * scale, 0.09, 6);
      glass.rod(
        i % 2 ? '#bb80f5' : '#73eaff',
        [Math.sin(a) * 0.19, 0.17, Math.cos(a) * 0.19],
        [tip[0] * 1.3, tip[1] + 0.32, tip[2] * 1.3],
        0.32 * scale,
        0,
        6,
      );
      if (i < 2) {
        const h = 0.35 + random() * 0.32;
        body.gem('#7fdce4', 0.45 * Math.sin(a - 0.6), h + 0.13, 0.45 * Math.cos(a - 0.6), 0.16, h, 0.18, a);
      }
    }
    const shoulder = 1.54 + random() * 0.57;
    body.drum('#7658bc', 0, (shoulder + 0.25) / 2, 0, 0.41, 0.29, shoulder - 0.25, 6);
    body.drum('#91ddff', 0, (2.57 + shoulder) / 2, 0, 0.29, 0, 2.57 - shoulder, 6);
    glass.add('#b289fa', new THREE.OctahedronGeometry(1, 1).scale(0.57, 1.27, 0.49).rotateY(yaw), 0, 1.52, 0);
  } else {
    body.add(obsidian, new RoundedBoxGeometry(1, 0.3, 1, 1, 0.053), 0, 0.15);
    body.drum(bronze, 0, 0.37, 0, 0.56, 0.52, 0.14, 16);
    body.drum('#504660', 0, 1.39, 0, 0.48, 0.48, 1.9, 16);
    body.drum(gilt, 0, 2.41, 0, 0.51, 0.51, 0.14, 16);
    body.drum(obsidian, 0, 2.82, 0, 0.48, 0, 0.68, 12);
    rim(body, gilt, 0.486, 0.484);
    rim(body, bronze, 2.319, 0.484);
    for (let i = 0; i < 4; i++) {
      const face = new Sculpt();
      for (const k of [-1, 1]) {
        face.rod(azure, [0, 2.15, 0.491], [k * 0.18, 1.8, 0.491], 0.041);
        face.rod(gilt, [k * 0.18, 1.8, 0.491], [0, 1.46, 0.491], 0.041);
        face.rod(azure, [0, 0.94, 0.491], [k * 0.17, 1.16, 0.491], 0.038);
      }
      face.rod(gilt, [0, 0.65, 0.491], [0, 1.51, 0.491], 0.04);
      magic.append(face.geometry().rotateY((i * Math.PI) / 2));
    }
  }
  const forged = chest || vat || brazier;
  const casting = body.mesh(kc, forged ? 'metal' : crystal ? 'prop' : 'stone', `carved:${p.kind}`, {
    roughness: crystal ? 0.21 : forged ? 0.35 : 0.68,
    metalness: forged ? 0.53 : 0.12,
  });
  // A maze can have ~20 separately pickable, destructible prisms. Bake the
  // tip into the core; the only additional draw is the translucent shell.
  const accent = crystal
    ? casting
    : magic.mesh(kc, chest ? 'metal' : 'vfx', `spire:${chest ? 'lid' : 'rune'}:${p.id}`, {
        roughness: 0.34,
        metalness: chest ? 0.53 : 0,
        emissive: brazier ? '#ff6524' : vat ? '#41cc77' : '#66b3db',
        emissiveIntensity: chest ? 0.04 : 0.29,
      });
  root.add(casting);
  if (!crystal) root.add(accent);
  if (crystal || vat) {
    const shell = glass.mesh(kc, 'vfx', `spire:glass:${p.id}`, { transparent: true, opacity: crystal ? 0.59 : 0.32 });
    (shell.material as THREE.Material).depthWrite = false;
    root.add(shell);
  }
  if (crystal || obelisk) root.userData.occluder = true;
  if (chest) accent.position.set(0, 0.51, -0.4);
  if (brazier) accent.position.y = 1.52;
  if (shrine) accent.position.y = 1.28;
  // Match procedural blocker dimensions before any animation (in particular,
  // an already-open lid must not shrink the chest when loading a save).
  if (p.blocks) {
    const { min, max } = p.blocks;
    const local = new THREE.Box3();
    for (const child of root.children)
      if (child instanceof THREE.Mesh) {
        local.union(child.geometry.boundingBox.clone().translate(child.position));
      }
    const size = local.getSize(new THREE.Vector3());
    // Flame and hovering gem are light, not solid cover. Size their supporting
    // casting to the blocker rather than squashing the flame into the bowl.
    const solidHeight = brazier ? 1.55 : shrine ? 1.48 : size.y;
    root.scale.set((max.x - min.x) / size.x, (max.y - min.y) / solidHeight, (max.z - min.z) / size.z);
    const offset = local.getCenter(new THREE.Vector3()).multiply(root.scale).negate();
    offset.add(new THREE.Vector3((max.x + min.x) / 2, 0, (max.z + min.z) / 2));
    offset.y = min.y - local.min.y * root.scale.y;
    root.position.add(offset.applyEuler(root.rotation));
  }
  const meshes = meshesOf(root);
  let phase = hash01(p.id) * TAU,
    target = 0;
  function setState(next: Partial<PropState>, instant = false) {
    // A seek supplies a complete snapshot: absent flags reset to their defaults.
    if (instant || next.destroyed !== undefined) {
      root.visible = !next.destroyed;
      // Raycaster ignores Object3D.visible: a broken vat must not swallow a pick.
      for (const mesh of meshes) mesh.layers.mask = next.destroyed ? 0 : 1;
    }
    if (chest && (instant || next.open !== undefined)) {
      target = next.open ? -1.78 : 0;
      if (instant) accent.rotation.x = target;
    }
    if ((shrine || brazier) && (instant || next.active !== undefined)) accent.visible = !next.active;
  }
  setState(initial, true);
  let disposed = false;
  return {
    id: p.id,
    kind: p.kind,
    root,
    collider: root,
    meshes,
    setState,
    update(dt) {
      if (!root.visible) return;
      phase += dt;
      if (chest) accent.rotation.x += THREE.MathUtils.clamp(target - accent.rotation.x, -dt * 3.6, dt * 3.6);
      if (shrine) accent.position.y = 1.28 + Math.sin(phase * 2.1) * 0.07;
      if (vat) {
        accent.position.y = Math.sin(phase * 3) * 0.046;
        accent.rotation.y = phase * 0.72;
      }
      if (brazier) {
        accent.scale.y = 1 + 0.11 * Math.sin(phase * 6.1);
        accent.rotation.y = phase * 0.81;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      for (const m of meshes) m.geometry.dispose();
      root.clear();
    },
  };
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
    case 'spireShrine':
    case 'spireChest':
    case 'spireObelisk':
    case 'spireVat':
    case 'spireBrazier':
    case 'spireCrystal':
      return spireProp(kc, root, p, st);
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
      // The keystone, cornice and imposts share the same atlas and occlusion fade.
      const outer = span / 2 + pierW + 0.12;
      const pieces = [
        geo,
        cellBox(0.5, 0.75, 1.42, 1, 0).translate(0, top - 0.2, 0),
        cellBox(outer * 2 + 0.3, 0.22, 1.55, 0, 3).translate(0, top + 0.46, 0),
      ];
      for (const side of [-1, 1]) {
        pieces.push(
          cellBox(pierW + 0.36, 0.18, 1.5, 0, 3).translate(side * (span / 2 + pierW / 2 + 0.06), top - 1.6, 0),
        );
      }
      const arch = new THREE.Mesh(mergeSimple(pieces), mat);
      arch.castShadow = arch.receiveShadow = true;
      kc.onMesh?.('stone', arch);
      root.add(arch);
      break;
    }
    case 'barrel_oil': {
      const oak = new Sculpt(),
        hoops = new Sculpt();
      const stave = new THREE.LatheGeometry(
        [
          [0, -0.012],
          [0.25, -0.012],
          [0.268, 0.018],
          [0.305, 0.29],
          [0.31, 0.48],
          [0.301, 0.675],
          [0.267, 0.899],
          [0.25, 0.92],
          [0, 0.92],
        ].map(([r, y]) => new THREE.Vector2(r, y)),
        20,
      );
      oak.add('#9e5032', stave);
      for (const y of [0.091, 0.821]) {
        hoops.drum('#463b3a', 0, y, 0, 0.291, 0.291, 0.074, 20);
        rim(hoops, bronze, y + 0.031, 0.29, 0.008);
      }
      hoops.drum('#a3241c', 0, 0.62, 0, 0.317, 0.313, 0.09, 20);
      hoops.drum(bronze, 0.133, 0.916, 0.04, 0.047, 0.039, 0.012, 12);
      const barrel = oak.mesh(kc, 'wood', 'barrel:staves', { roughness: 0.71 });
      const band = hoops.mesh(kc, 'metal', 'barrel:hoops', { roughness: 0.34, metalness: 0.68 });
      root.add(band);
      const puddle = new THREE.Mesh(
        new THREE.CircleGeometry(0.55, 20),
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
      setState = (s, instant) => {
        if (s.destroyed === undefined && !instant) return;
        setSolidVisible(band, !s.destroyed);
        setSolidVisible(barrel, !s.destroyed);
        puddle.scale.set(s.destroyed ? 1.8 : 1, s.destroyed ? 1.4 : 0.7, 1);
      };
      if (st.destroyed) setState(st, true);
      break;
    }
    case 'torch': {
      const t = fitted(kc, 'kaykit-dungeon/torch_mounted', 'metal', {
        min: v3(-0.22, -0.55, -0.05),
        max: v3(0.22, 0.3, 0.42),
      });
      const lantern = new Sculpt();
      for (const y of [0.093, 0.265])
        lantern.add(bronze, new THREE.TorusGeometry(0.124, 0.019, 6, 16).rotateX(Math.PI / 2), 0, y, 0.28);
      for (let i = 0; i < 6; i++) {
        const x = 0.124 * Math.cos((TAU * i) / 6),
          z = 0.28 + 0.124 * Math.sin((TAU * i) / 6);
        lantern.drum(gilt, x, 0.176, z, 0.013, 0.009, 0.186, 12);
      }
      t.add(lantern.mesh(kc, 'metal', 'torch:lantern', { metalness: 0.69, roughness: 0.33 }));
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
      s.drum(iron, 0, 0.09, 0, 0.48, 0.41, 0.18, 16);
      s.drum(brass, 0, 0.22, 0, 0.39, 0.33, 0.09, 16);
      s.drum(iron, 0, 0.49, 0, 0.23, 0.16, 0.53, 16);
      rim(s, gold, 0.251, 0.343, 0.014);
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
        s.drum(brass, 0, 0.77, 0, 0.19, 0.41, 0.39, 16);
        s.drum(iron, 0, 1, 0, 0.47, 0.47, 0.16, 16);
        for (const k of [-1, 1]) {
          s.rod(brass, [k * 0.35, 0.27, 0], [k * 0.41, 0.96, 0], 0.067);
          s.gem(gold, k * 0.36, 1.11, 0, 0.09, 0.19, 0.09);
        }
      }
      const body = s.mesh(kc, 'metal', `carved:${p.kind}`, { roughness: 0.41, metalness: 0.64 });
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
      const flame = hearthFire(kc);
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
        setState = (s, instant) => {
          if (instant || s.destroyed !== undefined) setSolidVisible(collider, !s.destroyed);
        };
        setState(st, true);
      }
      if (p.kind === 'brazier') {
        const fire = hearthFire(kc);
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
  // Include initially destroyed parts so an instant seek can revive their draw, cast and pick slots.
  const meshes = meshesOf(root, p.kind === 'barrel_oil' || p.kind === 'desk' || p.kind === 'bookshelf');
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
