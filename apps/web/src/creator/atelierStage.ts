import type { CharacterAppearance, CharacterDraft } from '@luprodo/game';
import { createLoop, disposeObject3D } from '@luprodo/render-core';
import {
  applyCharacterAppearance,
  attachEquipmentVisuals,
  createStudioMaterials,
  disposeAppearance,
} from '@luprodo/scene3d';
import { currentVisualStyle, subscribeVisualStyle } from '@luprodo/ui';
import * as THREE from 'three';
import { ASSETS_BASE } from '../baseUrl';

// The studio owns its camera and turntable. Costume, face, species and equipment
// are the game's meshes, bound to the same named joints as the combat rig.
function mannequin() {
  const root = new THREE.Group();
  root.scale.set(0.76, 0.94, 0.76);
  function joint(parent: THREE.Group, name: string, x: number, y: number, z = 0) {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(x, y, z);
    parent.add(group);
    return group;
  }
  function piece(
    parent: THREE.Group,
    slot: 'outfitPrimary' | 'outfitSecondary' | 'accentColor' | 'skinTone',
    geometry: THREE.BufferGeometry,
    x: number,
    y: number,
    z = 0,
  ) {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: slot === 'accentColor' ? 0.35 : 0 }),
    );
    mesh.userData.appearanceSlot = slot;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const drum = (top: number, bottom: number, height: number) => new THREE.CylinderGeometry(top, bottom, height, 20);
  const oval = (x: number, y: number, z: number) => new THREE.SphereGeometry(1, 20, 12).scale(x, y, z);
  const chest = joint(root, 'chest', 0, 1.02);
  const head = joint(chest, 'head', 0, 0.22);
  head.scale.setScalar(0.72);
  piece(head, 'skinTone', drum(0.14, 0.155, 0.22), 0, 0.1);
  piece(chest, 'outfitPrimary', drum(0.32, 0.255, 0.44).scale(1.05, 1, 0.75), 0, 0);
  piece(chest, 'accentColor', drum(0.19, 0.21, 0.045), 0, 0.204);
  piece(root, 'outfitPrimary', drum(0.265, 0.305, 0.21).scale(1, 1, 0.75), 0, 0.715);
  piece(root, 'outfitSecondary', drum(0.28, 0.29, 0.097).scale(1.05, 1, 0.8), 0, 0.786);
  piece(root, 'accentColor', new THREE.OctahedronGeometry(0.076).scale(1, 0.95, 0.42), 0, 0.79, 0.235);
  for (const sign of [-1, 1]) {
    const leg = joint(root, 'leg', sign * 0.165, 0.68, sign * 0.044);
    leg.rotation.z = sign * 0.07;
    leg.rotation.y = sign * 0.19;
    piece(leg, 'outfitSecondary', drum(0.118, 0.095, 0.46), 0, -0.17);
    piece(leg, 'outfitSecondary', drum(0.122, 0.098, 0.28), 0, -0.48);
    piece(leg, 'accentColor', drum(0.126, 0.124, 0.038), 0, -0.338);
    piece(leg, 'outfitSecondary', oval(0.117, 0.083, 0.176), 0, -0.6, 0.066);
    piece(leg, 'accentColor', drum(0.105, 0.108, 0.023), 0, -0.544);
    const arm = joint(chest, 'arm', sign * 0.37, 0.16);
    arm.rotation.z = sign * 0.21;
    arm.rotation.x = sign === 1 ? -0.08 : -0.18;
    piece(arm, 'outfitPrimary', oval(0.14, 0.135, 0.14), 0, 0);
    piece(arm, 'outfitPrimary', drum(0.11, 0.089, 0.29), 0, -0.16);
    piece(arm, 'outfitSecondary', drum(0.108, 0.083, 0.204), 0, -0.393, 0.032).rotation.x = -0.26;
    piece(arm, 'accentColor', drum(0.111, 0.111, 0.032), 0, -0.299, 0.006);
    piece(arm, 'accentColor', drum(0.088, 0.09, 0.028), 0, -0.478, 0.055);
    piece(arm, 'skinTone', oval(0.082, 0.097, 0.088), 0, -0.54, 0.08);
    joint(arm, sign === 1 ? 'handslot.l' : 'handslot.r', 0, -0.55, 0.09);
  }
  return { root, chest, head };
}

/** Concentric brass inlay and a contact shadow, baked once, not every frame. */
function seal() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d');
  if (!c) return null;
  c.translate(512, 512);
  const shadow = c.createRadialGradient(0, 0, 50, 0, 0, 512);
  shadow.addColorStop(0, '#100d12');
  shadow.addColorStop(0.58, '#503331');
  shadow.addColorStop(0.95, '#271a1d');
  shadow.addColorStop(1, '#a56534');
  c.fillStyle = shadow;
  c.fillRect(-512, -512, 1024, 1024);
  c.strokeStyle = '#ffcb71';
  c.lineWidth = 3;
  for (const r of [300, 317, 395, 407, 488, 505]) {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();
  }
  for (let i = 0; i < 32; i++) {
    c.rotate(Math.PI / 16);
    c.beginPath();
    c.moveTo(-21, 447);
    c.lineTo(0, 420);
    c.lineTo(21, 447);
    c.lineTo(0, 472);
    c.closePath();
    c.moveTo(0, 434);
    c.lineTo(0, 463);
    c.moveTo(42, 428);
    c.lineTo(47, 466);
    c.moveTo(0, 317);
    c.lineTo(36, 392);
    c.lineTo(61, 311);
    c.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function pedestal() {
  const base = new THREE.Group();
  for (const [r, y, h, color] of [
    [0.85, -0.13, 0.052, 0x95623c],
    [0.83, -0.077, 0.063, 0x38212a],
    [0.814, -0.049, 0.011, 0xffc15e],
    [0.78, -0.023, 0.045, 0x986237],
  ] as const) {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r + 0.01, h, 64),
      new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.35 }),
    );
    ring.position.y = y;
    base.add(ring);
  }
  const top = new THREE.Mesh(new THREE.CircleGeometry(0.778, 64), new THREE.MeshBasicMaterial({ map: seal() }));
  top.rotation.x = -Math.PI / 2;
  base.add(top);
  return base;
}

export function createAtelier(host: HTMLElement, initial: CharacterAppearance, equipment: CharacterDraft['equipment']) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 30);
  const { root, chest, head } = mannequin();
  const base = pedestal();
  const studio = createStudioMaterials(renderer, scene, ASSETS_BASE, currentVisualStyle());
  const materialHook = studio.hook;
  const unsubscribe = subscribeVisualStyle(() => studio.select(currentVisualStyle()));
  base.traverse((node) => {
    if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial)
      materialHook('metal', node.material);
  });
  if (!studio.high) renderer.setPixelRatio(1);
  scene.add(root, base, new THREE.HemisphereLight('#fff1dd', '#a990a5', 0.65));
  function light(color: string, intensity: number, x: number, y: number, z: number) {
    const l = new THREE.DirectionalLight(color, intensity);
    l.position.set(x, y, z);
    scene.add(l);
  }
  light('#ffe6cb', 2.32, -3, 4, 4);
  light('#bdd5ff', 0.56, 4, 2, 2);
  light('#ffc367', 2.15, 1, 3, -4);
  let yaw = -0.32;
  let height = 2;
  let aspect = 1;
  const frame = () => {
    const half = Math.max((height + 0.44) * 0.53, (0.92 * base.scale.x) / aspect);
    const target = (height - 0.3) / 2;
    camera.position.set(0, target + 1.85, 9);
    camera.lookAt(0, target, 0);
    camera.top = half;
    camera.bottom = -half;
    camera.right = half * aspect;
    camera.left = -half * aspect;
    camera.updateProjectionMatrix();
  };
  const setAppearance = (a: CharacterAppearance) => {
    applyCharacterAppearance(root, a, { customFace: true, materialHook });
    head.updateWorldMatrix(true, true);
    height = new THREE.Box3().setFromObject(head).max.y;
    const size = Math.max(0.78, Math.min(1.28, height / 1.94));
    base.scale.set(size, 1, size);
    frame();
  };
  const resize = (w: number, h: number) => {
    if (!w || !h) return;
    aspect = w / h;
    renderer.setSize(w, h, false);
    frame();
  };
  const setEquipment = (eq: CharacterDraft['equipment']) => attachEquipmentVisuals(root, eq, materialHook);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let elapsed = 0;
  const loop = createLoop(
    {
      frame(dt) {
        elapsed += dt;
        root.rotation.y += (yaw - root.rotation.y) * (reduced.matches ? 1 : Math.min(1, dt * 15));
        chest.position.y = 1.02 + (reduced.matches ? 0 : Math.sin(elapsed * 2) * 0.009);
        renderer.render(scene, camera);
      },
    },
    { maxFps: 30, maxDelta: 0.05, pauseWhenHidden: true },
  );
  const dispose = () => {
    loop.stop();
    disposeAppearance(root);
    attachEquipmentVisuals(root, {});
    unsubscribe();
    studio.dispose();
    disposeObject3D(scene);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
  try {
    root.rotation.y = yaw;
    setAppearance(initial);
    setEquipment(equipment);
    resize(host.clientWidth, host.clientHeight);
    renderer.render(scene, camera);
    host.append(canvas);
    loop.start();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    setAppearance,
    setEquipment,
    resize,
    dispose,
    rotate(delta: number) {
      yaw += delta;
    },
  };
}
