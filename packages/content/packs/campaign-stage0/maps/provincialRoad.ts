/**
 * «Провинциальный тракт» — светлая загородная арена 32 × 32 м на перекрёстке дорог.
 *
 * Широкий мощёный тракт (запад ↔ восток) и поперечная тропа, две каменистые возвышенности
 * (+2,5 м на севере и +2 м на юге) с пологими подъёмами и лестницей для лучников,
 * каменные парапеты у обочины, повозки, бочки с маслом, валуны и придорожные деревья.
 */
import type { MapBrush, MapDef, MapProp, MapSpawn, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const FACE_NORTH = 0;
const FACE_EAST = Math.PI / 2;
const FACE_SOUTH = Math.PI;
const FACE_WEST = -Math.PI / 2;

const RIDGE_N_H = 2.5;
const RIDGE_S_H = 2.0;

const brushes: MapBrush[] = [
  // Луг и обочина тракта 32 × 32 м.
  {
    id: 'floor',
    kind: 'floor',
    min: v(0, -0.3, 0),
    max: v(32, 0, 32),
    material: 'countryside_meadow',
    tags: ['meadow'],
  },
  // Главный мощёный тракт (запад–восток) и перекрёсток (визуальный слой пола).
  {
    id: 'road_main',
    kind: 'floor',
    min: v(0, -0.3, 12),
    max: v(32, 0, 20),
    material: 'cobble_road',
    tags: ['road'],
  },
  {
    id: 'road_cross',
    kind: 'floor',
    min: v(14, -0.3, 8),
    max: v(18, 0, 24),
    material: 'cobble_road',
    tags: ['road'],
  },

  // Северная скальная гряда (+2,5 м) с двумя пологими подъёмами.
  {
    id: 'ridge_n',
    kind: 'platform',
    min: v(10, 0, 24),
    max: v(22, RIDGE_N_H, 30),
    material: 'limestone_blocks',
    tags: ['ridge', 'ivy'],
  },
  {
    id: 'ramp_nw',
    kind: 'ramp',
    min: v(6, 0, 24),
    max: v(10, RIDGE_N_H, 28),
    rotY: 90,
    material: 'dirt_ramp',
  },
  {
    id: 'ramp_ne',
    kind: 'ramp',
    min: v(22, 0, 24),
    max: v(26, RIDGE_N_H, 28),
    rotY: 270,
    material: 'dirt_ramp',
  },

  // Южная сторожевая терраса (+2,0 м) с двумя подъёмами.
  {
    id: 'ridge_s',
    kind: 'platform',
    min: v(10, 0, 2),
    max: v(22, RIDGE_S_H, 8),
    material: 'limestone_blocks',
    tags: ['ridge', 'ivy'],
  },
  {
    id: 'ramp_sw',
    kind: 'ramp',
    min: v(6, 0, 4),
    max: v(10, RIDGE_S_H, 8),
    rotY: 90,
    material: 'dirt_ramp',
  },
  {
    id: 'ramp_se',
    kind: 'ramp',
    min: v(22, 0, 4),
    max: v(26, RIDGE_S_H, 8),
    rotY: 270,
    material: 'dirt_ramp',
  },

  // Невысокие каменные стенки моста/обочины вдоль перекрёстка (1 м — укрытие).
  {
    id: 'road_wall_nw',
    kind: 'wall',
    min: v(10, 0, 20),
    max: v(14, 1, 20.5),
    material: 'limestone_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'road_wall_ne',
    kind: 'wall',
    min: v(18, 0, 20),
    max: v(22, 1, 20.5),
    material: 'limestone_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'road_wall_sw',
    kind: 'wall',
    min: v(10, 0, 11.5),
    max: v(14, 1, 12),
    material: 'limestone_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'road_wall_se',
    kind: 'wall',
    min: v(18, 0, 11.5),
    max: v(22, 1, 12),
    material: 'limestone_balustrade',
    tags: ['parapet'],
  },

  // Осыпи камней на флангах (трудная местность).
  {
    id: 'rubble_nw',
    kind: 'rubble',
    min: v(4, 0, 20.5),
    max: v(7.5, 0.45, 22.5),
    material: 'limestone_rubble',
    tags: ['difficult'],
  },
  {
    id: 'rubble_se',
    kind: 'rubble',
    min: v(24.5, 0, 9.5),
    max: v(28, 0.45, 11.5),
    material: 'limestone_rubble',
    tags: ['difficult'],
  },
];

const BARREL_BOX = { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) };
const CRATE_BOX = { min: v(-0.5, 0, -0.5), max: v(0.5, 0.9, 0.5) };
const WAGON_BOX = { min: v(-1.25, 0, -0.75), max: v(1.25, 1.8, 0.75) };
const BOULDER_BOX = { min: v(-0.75, 0, -0.75), max: v(0.75, 1.4, 0.75) };
const TREE_BOX = { min: v(-0.5, 0, -0.5), max: v(0.5, 3.8, 0.5) };

const props: MapProp[] = [
  // Две обозные повозки у перекрёстка (укрытие 3/4).
  { id: 'wagon_w', kind: 'wagon', pos: v(9.5, 0, 17.75), rotY: FACE_NORTH, blocks: WAGON_BOX },
  { id: 'wagon_e', kind: 'wagon', pos: v(22.5, 0, 14.25), rotY: FACE_SOUTH, blocks: WAGON_BOX },

  // Придорожные ящики с припасами.
  { id: 'crate_w1', kind: 'crate', pos: v(11.5, 0, 14.5), rotY: 0, blocks: CRATE_BOX },
  { id: 'crate_e1', kind: 'crate', pos: v(20.5, 0, 17.5), rotY: FACE_EAST, blocks: CRATE_BOX },
  { id: 'crate_n', kind: 'crate', pos: v(13.5, RIDGE_N_H, 25.5), rotY: 0, blocks: CRATE_BOX },
  { id: 'crate_s', kind: 'crate', pos: v(18.5, RIDGE_S_H, 6.5), rotY: 0, blocks: CRATE_BOX },

  // Бочки с маслом у повозок и перекрёстка.
  {
    id: 'barrel_oil_w',
    kind: 'barrel_oil',
    pos: v(11.25, 0, 18.25),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },
  {
    id: 'barrel_oil_c',
    kind: 'barrel_oil',
    pos: v(16.25, 0, 15.75),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },
  {
    id: 'barrel_oil_e',
    kind: 'barrel_oil',
    pos: v(20.75, 0, 13.75),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },

  // Придорожные валуны на флангах.
  { id: 'boulder_nw', kind: 'boulder', pos: v(8.25, 0, 21.75), rotY: 0, blocks: BOULDER_BOX },
  { id: 'boulder_ne', kind: 'boulder', pos: v(24.75, 0, 21.75), rotY: FACE_EAST, blocks: BOULDER_BOX },
  { id: 'boulder_sw', kind: 'boulder', pos: v(7.25, 0, 10.25), rotY: FACE_SOUTH, blocks: BOULDER_BOX },
  { id: 'boulder_se', kind: 'boulder', pos: v(23.75, 0, 10.25), rotY: FACE_WEST, blocks: BOULDER_BOX },

  // Деревья по краям тракта.
  { id: 'tree_nw', kind: 'tree', pos: v(3.5, 0, 26.5), rotY: 0, blocks: TREE_BOX },
  { id: 'tree_ne', kind: 'tree', pos: v(28.5, 0, 26.5), rotY: FACE_EAST, blocks: TREE_BOX },
  { id: 'tree_sw', kind: 'tree', pos: v(3.5, 0, 5.5), rotY: FACE_SOUTH, blocks: TREE_BOX },
  { id: 'tree_se', kind: 'tree', pos: v(28.5, 0, 5.5), rotY: FACE_WEST, blocks: TREE_BOX },

  // Приставная лестница на северную гряду.
  { id: 'ladder_ridge_n', kind: 'ladder', pos: v(16.25, 0, 23.9), rotY: FACE_SOUTH, interact: ['climb'] },
];

const spawns: MapSpawn[] = [
  // Команда A (западный въезд по тракту, лицом на восток).
  { id: 'teamA_1', entityTemplate: 'kairen', pos: v(4.25, 0, 15.25), facing: FACE_EAST, faction: 'party' },
  { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(4.25, 0, 17.25), facing: FACE_EAST, faction: 'party' },
  { id: 'teamA_3', entityTemplate: 'tamir', pos: v(2.75, 0, 14.25), facing: FACE_EAST, faction: 'party' },
  { id: 'teamA_4', entityTemplate: 'pim', pos: v(2.75, 0, 16.75), facing: FACE_EAST, faction: 'party' },
  // Команда B (восточный заслон и стрелки на грядах).
  { id: 'teamB_1', entityTemplate: 'banditBruiser', pos: v(26.75, 0, 15.25), facing: FACE_WEST, faction: 'hostile' },
  { id: 'teamB_2', entityTemplate: 'direWolf', pos: v(26.75, 0, 17.25), facing: FACE_WEST, faction: 'hostile' },
  { id: 'teamB_3', entityTemplate: 'goblin', pos: v(28.25, 0, 13.75), facing: FACE_WEST, faction: 'hostile' },
  { id: 'teamB_4', entityTemplate: 'assassin', pos: v(28.25, 0, 18.25), facing: FACE_WEST, faction: 'hostile' },
  {
    id: 'teamB_5',
    entityTemplate: 'goblinArcher',
    pos: v(16.25, RIDGE_N_H, 26.75),
    facing: FACE_SOUTH,
    faction: 'hostile',
  },
  {
    id: 'teamB_6',
    entityTemplate: 'skeletonArcher',
    pos: v(16.25, RIDGE_S_H, 4.75),
    facing: FACE_NORTH,
    faction: 'hostile',
  },
];

export const provincialRoad: MapDef = {
  id: 'provincialRoad',
  name: 'content.campaign-stage0.map.provincialRoad.name',
  size: { w: 32, d: 32 },
  cell: 0.5,
  brushes,
  props,
  spawns,
  zones: [
    {
      id: 'camera',
      kind: 'cameraBounds',
      poly: [
        { x: 0, z: 0 },
        { x: 32, z: 0 },
        { x: 32, z: 32 },
        { x: 0, z: 32 },
      ],
    },
  ],
  lighting: { timeOfDay: 'day', sunDir: v(-0.7, 0.65, -0.35), fog: 0.01, mood: 'outdoor-countryside' },
  climbLinks: [{ from: v(16.25, 0, 23.25), to: v(16.25, RIDGE_N_H, 24.75), kind: 'ladder' }],
};
