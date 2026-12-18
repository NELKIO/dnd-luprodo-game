/** Галерея моделей каталога для подбора кита: `gallery.html?set=walls|floors|props|…&keys=a,b`. */

import { type CheckpointId, createMockSession } from '@luprodo/game';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createAssetLoader } from '../src/assets';
import { EQUIPMENT_MODELS } from '../src/characters/equipmentVisuals';
import { CHARACTER_MODELS, type CharacterView, createCharacter } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';

const q = new URLSearchParams(location.search);
const SETS: Record<string, string[]> = {
  walls: [
    'wall',
    'wall_half',
    'wall_arched',
    'wall_broken',
    'wall_cracked',
    'wall_window_open',
    'wall_archedwindow_open',
    'wall_pillar',
    'wall_corner',
    'wall_endcap',
    'wall_doorway',
    'wall_gated',
    'wall_scaffold',
    'wall_sloped',
    'wall_half_endcap',
  ].map((k) => `kaykit-dungeon/${k}`),
  floors: [
    'floor_tile_small',
    'floor_tile_small_broken_A',
    'floor_tile_small_broken_B',
    'floor_tile_small_weeds_A',
    'floor_tile_small_weeds_B',
    'floor_tile_small_decorated',
    'floor_tile_large',
    'floor_tile_large_rocks',
    'floor_dirt_small_A',
    'floor_dirt_small_weeds',
    'floor_tile_small_corner',
    'floor_foundation_front',
    'floor_foundation_allsides',
    'floor_tile_grate',
  ].map((k) => `kaykit-dungeon/${k}`),
  struct: [
    'pillar',
    'pillar_decorated',
    'column',
    'stairs',
    'stairs_narrow',
    'stairs_walled',
    'stairs_wide',
    'barrier',
    'barrier_half',
    'barrier_column',
    'barrier_corner',
    'rubble_half',
    'rubble_large',
  ].map((k) => `kaykit-dungeon/${k}`),
  props: [
    'barrel_small',
    'barrel_large',
    'keg',
    'box_small',
    'box_large',
    'crates_stacked',
    'chest',
    'torch_mounted',
    'torch_lit',
    'banner_patternA_red',
    'banner_thin_red',
    'candle_triple',
    'table_medium_broken',
    'sword_shield_broken',
    'bottle_A_brown',
    'barrel_small_stack',
    'box_stacked',
  ].map((k) => `kaykit-dungeon/${k}`),
  qprops: [
    'Barrel',
    'Crate_Wooden',
    'Chest_Wood',
    'Lantern_Wall',
    'Banner_1',
    'Banner_2',
    'Bag',
    'Bench',
    'Cauldron',
    'Vase_2',
    'Vase_Rubble_Medium',
    'WeaponStand',
    'Torch_Metal',
    'Chain_Coil',
    'Rope_2',
    'Pot_1',
  ].map((k) => `quaternius-fantasy-props/${k}`),
  village: [
    'Prop_Vine1',
    'Prop_Vine2',
    'Prop_Vine4',
    'Prop_Vine5',
    'Prop_Vine6',
    'Prop_Vine9',
    'Prop_Brick1',
    'Prop_Brick2',
    'Prop_Support',
    'Prop_ExteriorBorder_Straight1',
    'Stairs_Exterior_Straight',
    'Stairs_Exterior_Straight_Center',
    'Wall_Arch',
    'Wall_UnevenBrick_Straight',
    'Prop_Wagon',
    'Prop_WoodenFence_Single',
    'Prop_MetalFence_Ornament',
    'Corner_ExteriorWide_Brick',
    'Floor_UnevenBrick',
  ].map((k) => `quaternius-medieval-village/${k}`),
  chars: [
    'kaykit-adventurers/characters/Knight',
    'kaykit-adventurers/characters/Rogue',
    'kaykit-adventurers/characters/Rogue_Hooded',
    'kaykit-adventurers/characters/Mage',
    'kaykit-adventurers/characters/Barbarian',
    'kaykit-skeletons/characters/Skeleton_Warrior',
    'kaykit-skeletons/characters/Skeleton_Minion',
    'kaykit-skeletons/characters/Skeleton_Rogue',
    'oga-animated-wolf/wolf',
  ],
  items: [
    'sword_1handed',
    'dagger',
    'shield_round',
    'shield_round_color',
    'shield_badge_color',
    'shield_square_color',
    'staff',
    'wand',
    'crossbow_1handed',
    'quiver',
    'axe_1handed',
    'arrow',
    'spellbook_closed',
  ].map((k) => `kaykit-adventurers/items/${k}`),
};
const keys = q.get('keys')?.split(',') ?? SETS[q.get('set') ?? 'walls'] ?? [];
const container = document.getElementById('view') as HTMLElement;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
container.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#3a3f47');
scene.add(new THREE.HemisphereLight('#ffffff', '#555555', 2));
const sun = new THREE.DirectionalLight('#ffffff', 2.5);
sun.position.set(5, 10, 7);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 500);
const controls = new OrbitControls(camera, renderer.domElement);
const grid = new THREE.GridHelper(200, 100, '#666', '#444');
scene.add(grid);
function label(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#fff';
  g.font = '28px monospace';
  g.fillText(text, 4, 40);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
  s.scale.set(4, 0.5, 1);
  return s;
}
const assets = await createAssetLoader('/assets');
const cols = Number(q.get('cols') ?? 5);
const step = Number(q.get('step') ?? 6);
let i = 0;
for (const k of keys) {
  const m = await assets.model(k);
  const o = skClone(m.scene) as THREE.Object3D;
  const x = (i % cols) * step;
  const z = Math.floor(i / cols) * step;
  o.position.set(x, 0, z);
  if (q.get('anim') && m.animations.length) {
    const mixer = new THREE.AnimationMixer(o);
    const clip = m.animations.find((a) => a.name === q.get('anim')) ?? m.animations[0];
    if (clip) mixer.clipAction(clip).play();
    mixer.update(0.5);
  }
  scene.add(o);
  const box = new THREE.Box3().setFromObject(o);
  const l = label(
    `${k.split('/').pop()} ${box
      .getSize(new THREE.Vector3())
      .toArray()
      .map((v) => v.toFixed(2))
      .join('x')}`,
  );
  l.position.set(x, -0.4, z + step / 2 - 0.5);
  scene.add(l);
  i++;
}
// `set=cast`: все существа контрольной точки через настоящий `createCharacter` (перекраска, снаряжение, аниматор).
const cast: CharacterView[] = [];
if (q.get('set') === 'cast') {
  const session = createMockSession((q.get('cp') ?? 'combat') as CheckpointId);
  const state = session.getState();
  const mode = (q.get('mode') ?? 'pbr') as 'pbr' | 'toon' | 'flat';
  const mats = createMaterialFactory(mode);
  await Promise.all([...CHARACTER_MODELS, ...EQUIPMENT_MODELS].map((k) => assets.model(k)));
  for (const c of Object.values(state.entities)) {
    const v = createCharacter(assets, mats, c, state);
    const x = (i % cols) * step;
    const z = Math.floor(i / cols) * step;
    v.root.position.set(x, 0, z);
    const anim = q.get('anim');
    if (anim) v.animator.play(anim as never);
    scene.add(v.root);
    const l = label(c.id);
    l.position.set(x, -0.3, z + 1);
    scene.add(l);
    cast.push(v);
    i++;
  }
  grid.visible = false;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#8a7a66' }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
}
const rows = Math.ceil(i / cols);
const center = new THREE.Vector3(((cols - 1) * step) / 2, 0, ((rows - 1) * step) / 2);
controls.target.copy(center);
camera.position.set(center.x, Number(q.get('h') ?? 14), center.z + Number(q.get('d') ?? 22));
controls.update();
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  for (const v of cast) v.animator.update(dt);
  renderer.render(scene, camera);
});
Object.assign(window, { __ready: true });
