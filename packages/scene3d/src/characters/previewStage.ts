import { createLoop } from '@luprodo/render-core';
import * as THREE from 'three';
import { academySeal } from '../arena';
import { createToonRamp, type MaterialHook } from '../materials/palette';
import { Sculpt, TAU } from '../sculpt';
import { applyCharacterAppearance, type CharacterAppearance3D, disposeAppearance, disposeParts } from './appearance3d';
import { forge } from './armory';
import { findNode, makeBow, stowWeapon, visualForItem } from './equipmentVisuals';

export interface CharacterPreviewEquipment {
  mainHand?: string;
  offHand?: string;
  body?: string;
  ranged?: string;
}

export interface CharacterPreviewStageOptions {
  initial?: CharacterAppearance3D;
  equipment?: CharacterPreviewEquipment;
  assetsBase?: string;
}

export interface CharacterPreviewStage {
  setAppearance(a: CharacterAppearance3D): void;
  setEquipment(eq: CharacterPreviewEquipment): void;
  resize(w: number, h: number): void;
  dispose(): void;
}

const DEFAULT_APPEARANCE: CharacterAppearance3D = {
  bodyType: 'athletic',
  heightScale: 1,
  skinTone: '#edbb92',
  hairStyle: 'short',
  hairColor: '#57352c',
  outfitPrimary: '#304880',
  outfitSecondary: '#242233',
  accentColor: '#ebc775',
  cloakColor: '#992e46',
};

function applyHook(mat: THREE.Material, materialHook?: MaterialHook): THREE.Material {
  const next = materialHook?.('character', mat);
  if (next && next !== mat) {
    mat.dispose();
    return next;
  }
  return mat;
}

function toonMat(color: string, gradientMap: THREE.DataTexture, extra?: Partial<THREE.MeshToonMaterialParameters>) {
  return new THREE.MeshToonMaterial({ color, gradientMap, ...extra });
}

function buildPedestal(gradientMap: THREE.DataTexture) {
  const group = new THREE.Group();
  group.name = 'preview:pedestal';

  const s = new Sculpt();
  // Stepped circular Magic Academy stone dais with warm marble & gold trim.
  s.drum('#d8cab0', 0, -0.22, 0, 1.38, 1.32, 0.14, 24);
  s.drum('#e8dcc6', 0, -0.1, 0, 1.24, 1.18, 0.12, 24);
  s.drum('#f6ecda', 0, -0.02, 0, 1.12, 1.1, 0.05, 24);
  s.drum('#f2c464', 0, -0.045, 0, 1.15, 1.15, 0.028, 24);
  s.drum('#c69244', 0, -0.155, 0, 1.27, 1.27, 0.025, 24);

  // Subtle academy runic stone studs around the lower rim.
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    const x = Math.cos(a) * 1.18;
    const z = Math.sin(a) * 1.18;
    s.gem('#f5cb70', x, -0.04, z, 0.065, 0.055, 0.065, -a);
  }

  const baseMesh = new THREE.Mesh(s.geometry(), new THREE.MeshToonMaterial({ vertexColors: true, gradientMap }));
  baseMesh.name = 'preview:pedestalBase';
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  const sealMat = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap,
    emissive: new THREE.Color('#4f95e8'),
    emissiveIntensity: 0.95,
  });
  const sealMesh = new THREE.Mesh(academySeal(), sealMat);
  sealMesh.name = 'preview:pedestalSeal';
  sealMesh.position.y = 0.009;
  sealMesh.scale.setScalar(0.56);
  group.add(sealMesh);

  return { group, sealMat };
}

interface HeroRig {
  root: THREE.Group;
  chest: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
}

/**
 * Stylized humanoid hero rig authored in KayKit-compatible local coordinates:
 * neck/head joint at y = 1.24, chest at y = 1.02, +Z forward.
 * Tagged with `userData.appearanceSlot` so `applyCharacterAppearance` dyes all slots
 * and attaches sculpted hair + flowing cape automatically.
 */
function buildHeroRig(gradientMap: THREE.DataTexture): HeroRig {
  const root = new THREE.Group();
  root.name = 'preview:hero';
  root.scale.set(0.76, 0.9, 0.76);

  const part = (name: string, geo: THREE.BufferGeometry, slot: string | null, color = '#ffffff'): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, toonMat(color, gradientMap));
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (slot) mesh.userData.appearanceSlot = slot;
    else mesh.userData.appearanceIgnore = true;
    return mesh;
  };

  // Legs & boots (y: 0..0.72)
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'r' : 'l';
    const x = side * 0.165;

    const boot = part(`boot.${tag}`, new THREE.CylinderGeometry(0.115, 0.125, 0.3, 10), 'outfitSecondary');
    boot.position.set(x, 0.15, 0.01);
    root.add(boot);

    const toe = part(`toe.${tag}`, new THREE.SphereGeometry(0.115, 10, 6).scale(0.95, 0.65, 1.35), 'outfitSecondary');
    toe.position.set(x, 0.075, 0.08);
    root.add(toe);

    const cuff = part(`bootCuff.${tag}`, new THREE.CylinderGeometry(0.128, 0.122, 0.06, 10), 'accentColor');
    cuff.position.set(x, 0.3, 0.01);
    root.add(cuff);

    const leg = part(`leg.${tag}`, new THREE.CylinderGeometry(0.12, 0.105, 0.44, 10), 'outfitSecondary');
    leg.position.set(x, 0.51, 0);
    root.add(leg);
  }

  // Hips & belt
  const hips = part('hips', new THREE.CylinderGeometry(0.27, 0.29, 0.2, 12).scale(1.06, 1, 0.78), 'outfitPrimary');
  hips.position.set(0, 0.74, 0);
  root.add(hips);

  const belt = part('belt', new THREE.CylinderGeometry(0.285, 0.285, 0.095, 12).scale(1.07, 1, 0.8), 'outfitSecondary');
  belt.position.set(0, 0.8, 0);
  root.add(belt);

  const buckle = part('buckle', new THREE.BoxGeometry(0.13, 0.11, 0.06), 'accentColor');
  buckle.position.set(0, 0.8, 0.22);
  root.add(buckle);

  // Chest group (anchor for cape, breathing, arms, head, armor & back weapons)
  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 1.02, 0);
  root.add(chest);

  const torso = part('torso', new THREE.CylinderGeometry(0.32, 0.255, 0.44, 12).scale(1.08, 1, 0.76), 'outfitPrimary');
  torso.position.set(0, 0, 0);
  chest.add(torso);

  const collar = part('collar', new THREE.TorusGeometry(0.175, 0.045, 6, 14).rotateX(Math.PI / 2), 'accentColor');
  collar.position.set(0, 0.21, 0.01);
  chest.add(collar);

  const brooch = part('brooch', new THREE.OctahedronGeometry(0.065).scale(1, 1.25, 0.5), 'accentColor');
  brooch.position.set(0, 0.14, 0.24);
  chest.add(brooch);

  // Arms & handslots (character right = -X, left = +X when facing +Z)
  const makeArm = (side: -1 | 1) => {
    const tag = side < 0 ? 'r' : 'l';
    const arm = new THREE.Group();
    arm.name = `arm.${tag}`;
    arm.position.set(side * 0.37, 0.16, 0);
    arm.rotation.z = side * 0.14;
    chest.add(arm);

    const shoulder = part(`shoulder.${tag}`, new THREE.SphereGeometry(0.13, 10, 8), 'outfitPrimary');
    arm.add(shoulder);

    const upper = part(`upperArm.${tag}`, new THREE.CylinderGeometry(0.105, 0.09, 0.32, 10), 'outfitPrimary');
    upper.position.set(0, -0.17, 0);
    arm.add(upper);

    const glove = part(`glove.${tag}`, new THREE.CylinderGeometry(0.095, 0.085, 0.2, 10), 'outfitSecondary');
    glove.position.set(0, -0.4, 0.04);
    glove.rotation.x = -0.22;
    arm.add(glove);

    const trim = part(
      `gloveTrim.${tag}`,
      new THREE.TorusGeometry(0.092, 0.02, 5, 10).rotateX(Math.PI / 2),
      'accentColor',
    );
    trim.position.set(0, -0.31, 0.02);
    arm.add(trim);

    const hand = part(`hand.${tag}`, new THREE.SphereGeometry(0.085, 10, 8), 'skinTone');
    hand.position.set(0, -0.52, 0.08);
    arm.add(hand);

    const slot = new THREE.Group();
    slot.name = `handslot.${tag}`;
    slot.position.set(0, -0.54, 0.1);
    arm.add(slot);

    return arm;
  };

  const armR = makeArm(-1);
  const armL = makeArm(1);

  // Head group at KayKit neck joint (local y = 0.22 above chest => 1.24 total)
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.22, 0);
  head.scale.setScalar(0.78);
  chest.add(head);

  const neck = part('neck', new THREE.CylinderGeometry(0.145, 0.165, 0.22, 10), 'skinTone');
  neck.position.set(0, 0.11, 0);
  head.add(neck);

  // Skull centered at (0, 0.50, 0) with radius 0.43 — matches buildHairMesh (radius 0.485 at y=0.538).
  const skull = part('face', new THREE.SphereGeometry(0.43, 16, 12).scale(0.98, 1.03, 0.96), 'skinTone');
  skull.position.set(0, 0.5, 0);
  head.add(skull);

  for (const side of [-1, 1]) {
    const ear = part(
      `ear.${side < 0 ? 'r' : 'l'}`,
      new THREE.SphereGeometry(0.085, 8, 6).scale(0.65, 1.15, 0.75),
      'skinTone',
    );
    ear.position.set(side * 0.41, 0.47, -0.02);
    head.add(ear);

    const eye = part(
      `eye.${side < 0 ? 'r' : 'l'}`,
      new THREE.SphereGeometry(0.056, 8, 6).scale(0.85, 1.15, 0.45),
      null,
      '#241e30',
    );
    eye.position.set(side * 0.145, 0.48, 0.395);
    head.add(eye);

    const glint = part(`glint.${side < 0 ? 'r' : 'l'}`, new THREE.SphereGeometry(0.02, 6, 6), null, '#fff8f0');
    glint.position.set(side * 0.145 + 0.018, 0.502, 0.418);
    head.add(glint);

    const brow = part(`brow.${side < 0 ? 'r' : 'l'}`, new THREE.BoxGeometry(0.12, 0.024, 0.02), null, '#382a2c');
    brow.position.set(side * 0.145, 0.575, 0.392);
    brow.rotation.z = side * -0.06;
    head.add(brow);
  }

  return { root, chest, head, armL, armR };
}

function buildWeaponMesh(kind: string, materialHook?: MaterialHook): THREE.Mesh {
  const s = new Sculpt();
  const id = kind.toLowerCase();

  if (
    kind === 'rapier' ||
    kind === 'spear' ||
    kind === 'javelin' ||
    kind === 'greatsword' ||
    kind === 'scimitar' ||
    kind === 'whip' ||
    kind === 'druidStaff'
  ) {
    s.append(forge(kind));
  } else if (id.includes('axe')) {
    s.rod('#6d4429', [0, -0.25, 0], [0, 1.05, 0], 0.036, 0.032, 8);
    s.drum('#d9a44a', 0, 0.85, 0, 0.05, 0.05, 0.12, 8);
    s.relief(
      '#b8c3d4',
      [
        [0.03, 0.7],
        [0.36, 0.62],
        [0.42, 0.86],
        [0.34, 1.1],
        [0.03, 1.0],
      ],
      0,
      0.045,
      0.012,
    );
    s.relief(
      '#9aa6ba',
      [
        [-0.03, 0.76],
        [-0.22, 0.72],
        [-0.25, 0.88],
        [-0.2, 1.02],
        [-0.03, 0.96],
      ],
      0,
      0.04,
      0.01,
    );
  } else if (id.includes('staff')) {
    s.rod('#70442a', [0, -0.55, 0], [0, 1.28, 0], 0.038, 0.046, 8);
    s.drum('#e8b854', 0, 1.24, 0, 0.068, 0.082, 0.1, 8);
    for (const side of [-1, 1]) {
      s.rod('#f2c866', [side * 0.05, 1.26, 0], [side * 0.13, 1.46, 0], 0.025, 0.018, 6);
    }
    s.gem('#7fd8ff', 0, 1.45, 0, 0.11, 0.16, 0.11);
  } else if (id.includes('mace')) {
    s.rod('#6e452a', [0, -0.15, 0], [0, 0.66, 0], 0.034, 0.038, 8);
    s.drum('#e0b150', 0, 0.56, 0, 0.065, 0.065, 0.07, 8);
    s.gem('#9ea8b8', 0, 0.73, 0, 0.13, 0.165, 0.13);
    s.gem('#d8e2f0', 0, 0.73, 0, 0.145, 0.06, 0.145, Math.PI / 4);
  } else if (id.includes('dagger')) {
    s.rod('#543424', [0, -0.12, 0], [0, 0.1, 0], 0.028, 0.028, 6);
    s.box('#e8b854', 0, 0.12, 0, 0.18, 0.035, 0.045);
    s.rod('#d6e0ec', [0, 0.14, 0], [0, 0.52, 0], 0.038, 0.004, 4);
  } else {
    // Longsword / shortsword / default blade
    const len = id.includes('short') ? 0.72 : 0.96;
    s.rod('#523222', [0, -0.16, 0], [0, 0.12, 0], 0.032, 0.032, 8);
    s.gem('#f2c866', 0, -0.18, 0, 0.055, 0.055, 0.055);
    s.box('#f2c866', 0, 0.14, 0, 0.28, 0.045, 0.06);
    s.box('#d8e2f0', 0, 0.16 + (len - 0.14) / 2, 0, 0.085, len - 0.14, 0.026);
    s.rod('#eaf2fc', [0, len, 0], [0, len + 0.16, 0], 0.045, 0.004, 4);
  }

  const isArcane = id.includes('staff');
  const mat = applyHook(
    new THREE.MeshToonMaterial({
      vertexColors: true,
      ...(isArcane ? { emissive: new THREE.Color('#2864a8'), emissiveIntensity: 0.35 } : {}),
    }),
    materialHook,
  );
  const mesh = new THREE.Mesh(s.geometry(), mat);
  mesh.name = `preview:weapon:${kind}`;
  mesh.castShadow = true;
  mesh.rotation.x = isArcane || kind === 'spear' || kind === 'javelin' ? 0.32 : 0.68;
  return mesh;
}

function buildShieldMesh(kind: string, materialHook?: MaterialHook): THREE.Mesh {
  const s = new Sculpt();
  const royal = kind.toLowerCase().includes('mentor');
  const face = royal ? '#9e2640' : '#2d4c86';
  s.relief(
    '#f2c866',
    [
      [-0.27, 0.28],
      [0.27, 0.28],
      [0.25, -0.06],
      [0, -0.34],
      [-0.25, -0.06],
    ],
    0,
    0.055,
    0.014,
  );
  s.relief(
    face,
    [
      [-0.22, 0.23],
      [0.22, 0.23],
      [0.2, -0.05],
      [0, -0.28],
      [-0.2, -0.05],
    ],
    0.025,
    0.035,
    0.008,
  );
  s.gem('#f7d67e', 0, 0.02, 0.06, 0.09, 0.12, 0.04);
  const mat = applyHook(new THREE.MeshToonMaterial({ vertexColors: true }), materialHook);
  const mesh = new THREE.Mesh(s.geometry(), mat);
  mesh.name = `preview:shield:${kind}`;
  mesh.castShadow = true;
  mesh.position.set(0.08, 0.02, 0.06);
  mesh.rotation.set(0, Math.PI * 0.42, 0);
  return mesh;
}

function buildRangedMesh(kind: string, materialHook?: MaterialHook): THREE.Object3D {
  const s = new Sculpt();
  const id = kind.toLowerCase();
  if (id.includes('crossbow')) {
    s.box('#6d4429', 0, 0, 0.06, 0.075, 0.08, 0.56);
    s.box('#9aa6ba', 0, 0.02, 0.28, 0.58, 0.045, 0.06);
    s.rod('#f2e6cc', [-0.28, 0.02, 0.26], [0, 0.03, 0.05], 0.008);
    s.rod('#f2e6cc', [0.28, 0.02, 0.26], [0, 0.03, 0.05], 0.008);
  } else if (id === 'shortbow' || id === 'longbow') {
    const bow = makeBow(id === 'longbow');
    bow.name = `preview:ranged:${kind}`;
    bow.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const src = node.material as THREE.MeshStandardMaterial;
      node.material = applyHook(
        new THREE.MeshToonMaterial({ color: src.color, vertexColors: src.vertexColors }),
        materialHook,
      );
      src.dispose();
      node.castShadow = true;
    });
    return bow;
  } else {
    const weapon = buildWeaponMesh(kind, materialHook);
    weapon.name = `preview:ranged:${kind}`;
    return weapon;
  }
  const mat = applyHook(new THREE.MeshToonMaterial({ vertexColors: true }), materialHook);
  const mesh = new THREE.Mesh(s.geometry(), mat);
  mesh.name = `preview:ranged:${kind}`;
  mesh.castShadow = true;
  return mesh;
}

function buildArmorMesh(kind: string, materialHook?: MaterialHook): THREE.Mesh {
  const s = new Sculpt();
  const id = kind.toLowerCase();
  if (id.includes('robe') || id.includes('cloth') || id.includes('mage')) {
    // Academy scholar stole & golden rune trim
    for (const side of [-1, 1]) {
      s.box('#f2c866', side * 0.16, 0.04, 0.23, 0.075, 0.42, 0.03);
      s.box('#62a8f0', side * 0.16, 0.06, 0.245, 0.035, 0.34, 0.015);
    }
  } else if (id.includes('leather') || id.includes('hide')) {
    // Reinforced leather pauldrons + diagonal bandolier
    for (const side of [-1, 1]) {
      s.add('#7b4c30', new THREE.SphereGeometry(0.155, 10, 6, 0, TAU, 0, Math.PI * 0.55), side * 0.37, 0.16, 0);
    }
    s.rod('#5e3722', [-0.26, 0.2, 0.22], [0.24, -0.2, 0.21], 0.045, 0.045, 6);
    s.box('#e6ba5c', 0.02, 0.02, 0.245, 0.09, 0.08, 0.035);
  } else {
    // Plate / chainMail / scaleMail / breastplate: steel pauldrons + cuirass trim
    for (const side of [-1, 1]) {
      s.add('#aeb9cc', new THREE.SphereGeometry(0.165, 10, 6, 0, TAU, 0, Math.PI * 0.58), side * 0.38, 0.17, 0);
      s.box('#f2c866', side * 0.38, 0.15, 0, 0.24, 0.03, 0.24);
    }
    s.box('#b7c2d4', 0, 0.05, 0.21, 0.44, 0.34, 0.075);
    s.gem('#f2c866', 0, 0.09, 0.255, 0.085, 0.11, 0.035);
  }

  const mat = applyHook(new THREE.MeshToonMaterial({ vertexColors: true }), materialHook);
  const mesh = new THREE.Mesh(s.geometry(), mat);
  mesh.name = `preview:armor:${kind}`;
  mesh.castShadow = true;
  return mesh;
}

const attachedByRoot = new WeakMap<THREE.Object3D, THREE.Object3D[]>();

/**
 * Attaches stylized 3D equipment visuals (weapons, shield, bow/crossbow, armor)
 * to a hero rig, cleanly disposing any previously attached preview equipment.
 */
export function attachEquipmentVisuals(
  heroRoot: THREE.Object3D,
  eq: CharacterPreviewEquipment,
  materialHook?: MaterialHook,
): void {
  const prev = attachedByRoot.get(heroRoot);
  if (prev) {
    for (const node of prev) disposeParts(node);
  }
  const next: THREE.Object3D[] = [];
  const right = findNode(heroRoot, 'handslot.r') ?? heroRoot;
  const left = findNode(heroRoot, 'handslot.l') ?? heroRoot;
  const chest = findNode(heroRoot, 'chest') ?? heroRoot;

  if (eq.mainHand) {
    const druid = eq.mainHand === 'quarterstaff' && eq.offHand === 'shield';
    const weapon = buildWeaponMesh(druid ? 'druidStaff' : eq.mainHand, materialHook);
    weapon.name = `preview:weapon:${eq.mainHand}`;
    right.add(weapon);
    next.push(weapon);
  }

  if (eq.offHand) {
    const isShield = eq.offHand.toLowerCase().includes('shield');
    const off = isShield ? buildShieldMesh(eq.offHand, materialHook) : buildWeaponMesh(eq.offHand, materialHook);
    left.add(off);
    next.push(off);
  }

  if (eq.ranged) {
    const ranged = buildRangedMesh(eq.ranged, materialHook);
    if (!eq.mainHand && !eq.offHand) {
      const bow = eq.ranged === 'shortbow' || eq.ranged === 'longbow';
      (bow ? left : right).add(ranged);
      if (bow) ranged.rotation.set(0.13, 0.5, -0.35);
    } else {
      chest.add(ranged);
      stowWeapon(ranged, visualForItem(eq.ranged, '', 'ranged'));
    }
    next.push(ranged);
  }

  if (eq.body && !heroRoot.userData.appearanceOutfit) {
    const armor = buildArmorMesh(eq.body, materialHook);
    chest.add(armor);
    next.push(armor);
  }

  attachedByRoot.set(heroRoot, next);
}

function tryCreateWebGLRenderer(
  container: HTMLElement,
): { renderer: THREE.WebGLRenderer; canvas: HTMLCanvasElement } | null {
  try {
    const doc = container?.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.createElement !== 'function') return null;
    const canvas = doc.createElement('canvas');
    if (typeof canvas.getContext !== 'function') return null;
    const attrs: WebGLContextAttributes = { antialias: true, alpha: true, powerPreference: 'default' };
    const gl = canvas.getContext('webgl2', attrs) ?? canvas.getContext('webgl', attrs);
    if (!gl) return null;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      context: gl as WebGLRenderingContext,
      antialias: true,
      alpha: true,
    });
    return { renderer, canvas };
  } catch {
    return null;
  }
}

export function createCharacterPreviewStage(
  container: HTMLElement,
  opts: CharacterPreviewStageOptions = {},
): CharacterPreviewStage {
  const created = tryCreateWebGLRenderer(container);

  // Graceful no-op fallback when WebGL context creation is unavailable (e.g. headless jsdom/Node).
  if (!created) {
    let disposed = false;
    let currentAppearance = opts.initial ? { ...opts.initial } : { ...DEFAULT_APPEARANCE };
    let currentEquipment = opts.equipment ? { ...opts.equipment } : {};
    return {
      setAppearance(a) {
        if (disposed) return;
        currentAppearance = { ...a };
      },
      setEquipment(eq) {
        if (disposed) return;
        currentEquipment = { ...eq };
      },
      resize() {
        // No-op without WebGL surface.
      },
      dispose() {
        disposed = true;
        void currentAppearance;
        void currentEquipment;
      },
    };
  }

  const { renderer, canvas } = created;
  const initW = Math.max(1, container.clientWidth || 320);
  const initH = Math.max(1, container.clientHeight || 420);

  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
  renderer.setSize(initW, initH, false);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.06;

  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  canvas.style.cursor = 'grab';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, initW / initH, 0.1, 30);
  camera.position.set(0, 1.48, 4.35);
  camera.lookAt(0, 0.92, 0);

  // Warm cheerful `sakura` 3-point toon lighting + soft rim light.
  const hemi = new THREE.HemisphereLight('#b6deff', '#e0c2ae', 1.15);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#fff4da', 2.45);
  keyLight.position.set(3.2, 5.2, 3.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(512, 512);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 14;
  keyLight.shadow.camera.left = -2;
  keyLight.shadow.camera.right = 2;
  keyLight.shadow.camera.top = 2.6;
  keyLight.shadow.camera.bottom = -1.2;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.03;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#cfe5ff', 0.9);
  fillLight.position.set(-3.4, 2.4, 2.6);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#ffd0e4', 1.35);
  rimLight.position.set(-1.1, 3.4, -3.8);
  scene.add(rimLight);

  const toonRamp = createToonRamp(4);
  const materialHook: MaterialHook = (_kind, mat) => {
    const toon = mat as THREE.MeshToonMaterial;
    if (toon.isMeshToonMaterial) {
      toon.gradientMap = toonRamp;
      toon.needsUpdate = true;
    }
  };

  const turntable = new THREE.Group();
  turntable.name = 'preview:turntable';
  scene.add(turntable);

  const pedestal = buildPedestal(toonRamp);
  turntable.add(pedestal.group);

  const hero = buildHeroRig(toonRamp);
  turntable.add(hero.root);

  const baseChestY = hero.chest.position.y;

  let currentEquipment: CharacterPreviewEquipment = opts.equipment ? { ...opts.equipment } : {};
  applyCharacterAppearance(hero.root, opts.initial ?? DEFAULT_APPEARANCE, { materialHook });
  if (opts.equipment) {
    attachEquipmentVisuals(hero.root, currentEquipment, materialHook);
  }

  let disposed = false;
  let dragging = false;
  let lastX = 0;
  let targetYaw = 0.24;
  let currentYaw = targetYaw;
  turntable.rotation.y = currentYaw;

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    canvas.style.cursor = 'grabbing';
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    targetYaw += dx * 0.012;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = 'grab';
    canvas.releasePointerCapture?.(e.pointerId);
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  let elapsed = 0;

  const stepFrame = (dt: number) => {
    if (disposed) return;
    elapsed += dt;

    currentYaw += (targetYaw - currentYaw) * Math.min(1, dt * 14 || 1);
    turntable.rotation.y = currentYaw;

    // Gentle idle breathing & subtle arm sway.
    const breath = Math.sin(elapsed * 2.1);
    hero.chest.position.y = baseChestY + breath * 0.014;
    hero.armL.rotation.z = 0.14 + breath * 0.025;
    hero.armR.rotation.z = -0.14 - breath * 0.025;
    pedestal.sealMat.emissiveIntensity = 0.85 + 0.18 * Math.sin(elapsed * 1.6);

    renderer.render(scene, camera);
  };

  stepFrame(0);
  const loop =
    typeof globalThis.requestAnimationFrame === 'function'
      ? createLoop({ frame: (dt) => stepFrame(dt) }, { maxDelta: 0.05, maxFps: 30, pauseWhenHidden: true })
      : null;
  loop?.start();

  return {
    setAppearance(a) {
      if (disposed) return;
      const hadOutfit = Boolean(hero.root.userData.appearanceOutfit);
      applyCharacterAppearance(hero.root, a, { materialHook });
      const hasOutfit = Boolean(hero.root.userData.appearanceOutfit);
      if (hadOutfit !== hasOutfit && currentEquipment.body) {
        attachEquipmentVisuals(hero.root, currentEquipment, materialHook);
      }
    },
    setEquipment(eq) {
      if (disposed) return;
      currentEquipment = { ...eq };
      attachEquipmentVisuals(hero.root, currentEquipment, materialHook);
    },
    resize(w, h) {
      if (disposed || w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      renderer.render(scene, camera);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      loop?.stop();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);

      disposeAppearance(hero.root);
      const eqNodes = attachedByRoot.get(hero.root);
      if (eqNodes) {
        for (const n of eqNodes) disposeParts(n);
        attachedByRoot.delete(hero.root);
      }
      disposeParts(hero.root);
      disposeParts(pedestal.group);
      keyLight.shadow.map?.dispose();
      keyLight.shadow.map = null;
      keyLight.dispose();
      hemi.dispose();
      fillLight.dispose();
      rimLight.dispose();
      scene.remove(keyLight, hemi, fillLight, rimLight);
      scene.clear();
      toonRamp.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
    },
  };
}
