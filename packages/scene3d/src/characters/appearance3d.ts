import * as THREE from 'three';
import type { MaterialHook } from '../materials/palette';
import { type Point, Sculpt, TAU } from '../sculpt';
import { findNode } from './equipmentVisuals';

export interface CharacterAppearance3D {
  bodyType: 'athletic' | 'slim' | 'sturdy';
  heightScale: number;
  skinTone: string;
  hairStyle: 'short' | 'long' | 'ponytail' | 'spiky' | 'braid' | 'hood' | 'bald';
  hairColor: string;
  outfitPrimary: string;
  outfitSecondary: string;
  accentColor: string;
  cloakColor: string;
  portraitId?: string;
}

type Style = CharacterAppearance3D['hairStyle'];
type Dye = 'skinTone' | 'outfitPrimary' | 'outfitSecondary' | 'accentColor' | 'cloakColor' | 'hairColor';
type Options = { materialHook?: MaterialHook };
const white = '#ffffff';

export function proportions(a: CharacterAppearance3D) {
  return {
    width: a.bodyType === 'slim' ? 0.9 : a.bodyType === 'sturdy' ? 1.14 : 1,
    height: Number.isFinite(a.heightScale) ? THREE.MathUtils.clamp(a.heightScale, 0.85, 1.15) : 1,
  };
}

function hook(m: THREE.Material, opts: Options) {
  const next = opts.materialHook?.('character', m);
  if (next && next !== m) {
    m.dispose();
    return next;
  }
  return m;
}

/** Local coordinates relative to the KayKit neck joint, +Z forward. */
function locks(style: Style) {
  const s = new Sculpt();
  const tip = (a: Point, b: Point, r: number, c = white) => s.rod(c, a, b, r, 0, 6);
  const hood = style === 'hood';
  const radius = hood ? 0.551 : 0.485;
  s.add(white, new THREE.SphereGeometry(radius, 12, 6, 0, TAU, 0, 1.46).scale(1, 0.95, 1.035), 0, 0.538, -0.012);
  // Nape: leave a 130-degree opening for the face.
  for (let i = 0; i < 9; i++) {
    const a = 1.214 + i * 0.481;
    const x = Math.sin(a),
      z = Math.cos(a);
    const long = style === 'long';
    const start: Point = [x * (radius - 0.105), 0.63, z * (radius - 0.1)];
    const end: Point = [x * (hood ? 0.501 : 0.396), long ? -0.24 : 0.194, z * 0.431 - (long ? 0.182 : 0)];
    s.rod(i % 2 ? '#e1e1ea' : white, start, end, hood ? 0.192 : 0.158, hood ? 0.169 : 0.117);
    tip(
      end,
      [x * (hood ? 0.65 : 0.444), long ? -0.68 + 0.14 * Math.sin(i * 2) : hood ? -0.25 : 0.04, end[2] - 0.073],
      hood ? 0.201 : 0.141,
    );
  }
  if (hood) {
    for (const k of [-1, 1]) {
      s.rod(white, [k * 0.485, 0.574, 0.197], [k * 0.368, -0.112, 0.297], 0.158, 0.213);
      s.rod('#ded4dc', [k * 0.421, 0.639, 0.351], [0, 0.855, 0.42], 0.105, 0.116);
    }
    tip([0, 0.777, -0.195], [0, 0.533, -0.79], 0.321);
  } else {
    for (let i = -2; i <= 2; i++) {
      const x = 0.152 * i;
      tip(
        [x - 0.066, 0.828 - 0.033 * Math.abs(i), 0.281 - 0.013 * i * i],
        [x + 0.117, 0.476 + 0.077 * Math.cos(2 * i), 0.503 - 0.036 * i * i],
        0.149,
        i % 2 ? white : '#eee9fa',
      );
    }
    for (const k of [-1, 1])
      tip([k * 0.361, 0.666, 0.235], [k * 0.439, style === 'long' ? -0.18 : 0.219, 0.334], 0.155);
    if (style === 'spiky')
      for (let i = 0; i < 10; i++) {
        const a = (i * TAU) / 10,
          x = Math.sin(a),
          z = Math.cos(a),
          r = i % 2 ? 0.729 : 0.44;
        tip([x * 0.244, 0.746, z * 0.24], [x * r + 0.09, i % 2 ? 1.005 : 1.324, z * r - 0.244], 0.195);
      }
    if (style === 'ponytail') {
      s.rod(white, [0, 0.861, -0.433], [0.148, 0.652, -0.871], 0.114, 0.206);
      tip([0.148, 0.652, -0.871], [0.224, -0.232, -0.856], 0.224);
      tip([0.02, 0.66, -0.83], [-0.086, 0.072, -1.083], 0.152);
    }
    if (style === 'braid')
      for (const k of [-1, 1]) {
        for (let i = 0; i < 6; i++)
          s.add(
            i % 2 ? '#dedbe5' : white,
            new THREE.DodecahedronGeometry(0.132 - i * 0.008).scale(1, 1.28, 1),
            k * (0.463 + 0.042 * (i % 2)),
            0.288 - 0.144 * i,
            0.145 + 0.049 * i,
          );
        tip([k * 0.505, -0.484, 0.411], [k * 0.43, -0.696, 0.421], 0.089);
      }
  }
  return s.geometry();
}

// CPU templates only; every submitted geometry is an independent disposable clone.
const templates = new Map<Style, THREE.BufferGeometry>();
export function buildHairMesh(style: Style, color = '#57352c', opts: Options = {}): THREE.Mesh | null {
  if (style === 'bald') return null;
  let template = templates.get(style);
  if (!template) {
    template = locks(style);
    templates.set(style, template);
  }
  const mat = hook(new THREE.MeshToonMaterial({ color, vertexColors: true }), opts);
  const hair = new THREE.Mesh(template.clone(), mat);
  hair.name = `hair:${style}`;
  hair.castShadow = hair.receiveShadow = true;
  if (style === 'braid' || style === 'ponytail') {
    const s = new Sculpt();
    if (style === 'braid') for (const k of [-1, 1]) s.gem('#fc627b', k * 0.481, -0.475, 0.411, 0.167, 0.064, 0.11);
    else s.rod('#ffd35d', [0, 0.83, -0.434], [0.045, 0.779, -0.573], 0.174);
    hair.add(new THREE.Mesh(s.geometry(), hook(new THREE.MeshToonMaterial({ vertexColors: true }), opts)));
  }
  return hair;
}

/** Release only owned buffers/materials, never the hook's ramp or the GLB's shared texture. */
export function disposeParts(o: THREE.Object3D) {
  o.removeFromParent();
  o.traverse((n) => {
    if (!(n instanceof THREE.Mesh)) return;
    n.geometry.dispose();
    for (const m of Array.isArray(n.material) ? n.material : [n.material]) m.dispose();
  });
}

function dye(name: string): Dye | undefined {
  if (/cloak|cape|mantle/i.test(name)) return 'cloakColor';
  if (/skin|face|head|ears|hands/i.test(name)) return 'skinTone';
  if (/accent|gold|trim|buckle|brooch/i.test(name)) return 'accentColor';
  if (/secondary|pants|trouser|boot|belt|leg|glove/i.test(name)) return 'outfitSecondary';
  if (/primary|torso|chest|body|tunic|shirt|robe|jacket/i.test(name)) return 'outfitPrimary';
  return undefined;
}

function cape() {
  const s = new Sculpt();
  s.relief(
    white,
    [
      [-0.298, 0.188],
      [0.298, 0.188],
      [0.468, -0.565],
      [0.317, -0.514],
      [0.14, -0.692],
      [-0.194, -0.595],
      [-0.467, -0.68],
    ],
    -0.28,
    0.064,
    0.024,
  );
  for (const k of [-1, 1]) s.rod('#dbd9ef', [k * 0.235, 0.138, -0.25], [k * 0.293, 0.118, 0.139], 0.116, 0.076);
  const g = s.geometry();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setZ(i, pos.getZ(i) + Math.min(0, y) * (0.29 + 0.069 * Math.cos(pos.getX(i) * 25)));
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

interface Binding {
  mesh: THREE.Mesh;
  index: number;
  source: THREE.Material;
  slot: Dye;
  owned?: THREE.Material;
  value?: string;
}
interface Look {
  scale: THREE.Vector3;
  head: THREE.Object3D;
  bindings: Binding[];
  hair?: THREE.Mesh;
  cape?: THREE.Mesh;
  cut?: string;
  cloak?: string;
}
const looks = new WeakMap<THREE.Object3D, Look>();

function bind(root: THREE.Object3D) {
  const head = findNode(root, 'head') ?? findNode(root, 'HeadAnchor') ?? root;
  const bindings: Binding[] = [];
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || mesh.userData.appearanceIgnore) return;
    const materials: THREE.Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (Array.isArray(mesh.material)) mesh.material = materials.slice();
    materials.forEach((source, index) => {
      const slot =
        dye(mesh.userData.appearanceSlot ?? source.userData.appearanceSlot ?? '') ?? dye(source.name) ?? dye(mesh.name);
      if (slot && 'color' in source) bindings.push({ mesh, index, source, slot });
    });
  });
  const look: Look = { head, scale: root.scale.clone(), bindings };
  looks.set(root, look);
  return look;
}

function assign(b: Binding, mat: THREE.Material) {
  if (Array.isArray(b.mesh.material)) b.mesh.material[b.index] = mat;
  else b.mesh.material = mat;
}

export function applyCharacterAppearance(root: THREE.Object3D, a: CharacterAppearance3D, opts: Options = {}): void {
  const state = looks.get(root) ?? bind(root);
  const { width, height } = proportions(a);
  root.scale.set(width, height, width).multiply(state.scale);
  for (const b of state.bindings) {
    const value = a[b.slot];
    if (b.value === value) continue;
    const m = b.source.clone() as THREE.MeshToonMaterial;
    m.color.set(value);
    b.owned?.dispose();
    b.owned = hook(m, opts);
    b.value = value;
    assign(b, b.owned);
  }
  const color = a.hairStyle === 'hood' ? a.cloakColor : a.hairColor;
  const cut = `${a.hairStyle}:${color}`;
  if (cut !== state.cut) {
    if (state.hair) disposeParts(state.hair);
    delete state.hair;
    const hair = buildHairMesh(a.hairStyle, color, opts);
    if (hair) {
      state.head.add(hair);
      if (state.head === root) {
        hair.position.y = 1.18;
        hair.scale.setScalar(0.68);
      }
      state.hair = hair;
    }
    root.userData.appearanceHair = hair;
    state.cut = cut;
  }
  if (state.cloak !== a.cloakColor && !state.bindings.some((b) => b.slot === 'cloakColor')) {
    const chest = findNode(root, 'chest') ?? findNode(root, 'spine') ?? root;
    const mat = hook(new THREE.MeshToonMaterial({ color: a.cloakColor, vertexColors: true }), opts);
    if (state.cape) {
      (state.cape.material as THREE.Material).dispose();
      state.cape.material = mat;
    } else {
      state.cape = new THREE.Mesh(cape(), mat);
      state.cape.name = 'appearance:cape';
      state.cape.castShadow = true;
      if (chest === root) state.cape.position.y = 1;
      chest.add(state.cape);
    }
    state.cloak = a.cloakColor;
  }
}

export function disposeAppearance(root: THREE.Object3D) {
  const state = looks.get(root);
  if (!state) return;
  if (state.hair) disposeParts(state.hair);
  if (state.cape) disposeParts(state.cape);
  for (const b of state.bindings) {
    assign(b, b.source);
    b.owned?.dispose();
  }
  delete root.userData.appearanceHair;
  root.scale.copy(state.scale);
  looks.delete(root);
}
