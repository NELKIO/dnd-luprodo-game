/**
 * «Тронный зал» — торжественная имперская арена 30 × 30 м.
 *
 * Широкая ковровая дорожка от южного входа к двухступенчатому тронному помосту (+1,5 м → +3 м),
 * две колоннады тяжёлых мраморных столбов, боковые балконы (+2,5 м) с лестницами и приставными
 * лестницами, имперский трон, жаровни и алые знамёна.
 */
import type { MapBrush, MapDef, MapProp, MapSpawn, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const FACE_NORTH = 0;
const FACE_EAST = Math.PI / 2;
const FACE_SOUTH = Math.PI;
const FACE_WEST = -Math.PI / 2;

const LOWER_DAIS_H = 1.5;
const UPPER_DAIS_H = 3.0;
const BALCONY_H = 2.5;
const BALCONY_PARAPET_TOP = BALCONY_H + 0.6;
const THRONE_WALL = 'imperial_marble_wall';

const brushes: MapBrush[] = [
  // Пол зала (крытый).
  {
    id: 'floor',
    kind: 'floor',
    min: v(0, -0.3, 0),
    max: v(30, 0, 30),
    material: 'imperial_marble_floor',
    tags: ['indoor'],
  },
  // Церемониальный алый ковёр от входа к лестнице помоста.
  {
    id: 'carpet_main',
    kind: 'floor',
    min: v(12, -0.3, 2),
    max: v(18, 0, 16),
    material: 'crimson_carpet',
    tags: ['carpet'],
  },

  // Периметр зала 30 × 30 м.
  { id: 'wall_w', kind: 'wall', min: v(0, 0, 0), max: v(0.5, 6, 30), material: THRONE_WALL },
  { id: 'wall_e', kind: 'wall', min: v(29.5, 0, 0), max: v(30, 6, 30), material: THRONE_WALL },
  { id: 'wall_n', kind: 'wall', min: v(0.5, 0, 29.5), max: v(29.5, 6.5, 30), material: THRONE_WALL },
  { id: 'wall_s_w', kind: 'wall', min: v(0.5, 0, 0), max: v(13.5, 5.5, 0.5), material: THRONE_WALL },
  { id: 'wall_s_e', kind: 'wall', min: v(16.5, 0, 0), max: v(29.5, 5.5, 0.5), material: THRONE_WALL },

  // Нижний тронный помост (+1,5 м) и три парадные лестницы.
  {
    id: 'dais_lower',
    kind: 'platform',
    min: v(6, 0, 20),
    max: v(24, LOWER_DAIS_H, 29.5),
    material: 'imperial_dais',
    tags: ['dais'],
  },
  {
    id: 'stairs_center',
    kind: 'stairs',
    min: v(12, 0, 16),
    max: v(18, LOWER_DAIS_H, 20),
    rotY: 0,
    material: 'imperial_steps',
  },
  {
    id: 'stairs_w',
    kind: 'stairs',
    min: v(6, 0, 16),
    max: v(8, LOWER_DAIS_H, 20),
    rotY: 0,
    material: 'imperial_steps',
  },
  {
    id: 'stairs_e',
    kind: 'stairs',
    min: v(22, 0, 16),
    max: v(24, LOWER_DAIS_H, 20),
    rotY: 0,
    material: 'imperial_steps',
  },

  // Верхний тронный помост (+3,0 м) и широкая ступень к трону.
  {
    id: 'dais_upper',
    kind: 'platform',
    min: v(10, LOWER_DAIS_H, 24),
    max: v(20, UPPER_DAIS_H, 29.5),
    material: 'imperial_dais',
    tags: ['dais'],
  },
  {
    id: 'stairs_throne',
    kind: 'stairs',
    min: v(12, LOWER_DAIS_H, 21),
    max: v(18, UPPER_DAIS_H, 24),
    rotY: 0,
    material: 'imperial_steps',
  },

  // Боковые балконы (+2,5 м) с парапетами и лестницами.
  {
    id: 'balcony_w',
    kind: 'platform',
    min: v(0.5, 0, 8),
    max: v(4.5, BALCONY_H, 22),
    material: 'imperial_balcony',
    tags: ['gallery'],
  },
  {
    id: 'stairs_balc_w',
    kind: 'stairs',
    min: v(0.5, 0, 3),
    max: v(2.5, BALCONY_H, 8),
    rotY: 0,
    material: 'imperial_steps',
  },
  {
    id: 'parapet_w',
    kind: 'wall',
    min: v(4, BALCONY_H, 8),
    max: v(4.5, BALCONY_PARAPET_TOP, 18),
    material: 'imperial_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'parapet_w_n',
    kind: 'wall',
    min: v(4, BALCONY_H, 20),
    max: v(4.5, BALCONY_PARAPET_TOP, 22),
    material: 'imperial_balustrade',
    tags: ['parapet'],
  },

  {
    id: 'balcony_e',
    kind: 'platform',
    min: v(25.5, 0, 8),
    max: v(29.5, BALCONY_H, 22),
    material: 'imperial_balcony',
    tags: ['gallery'],
  },
  {
    id: 'stairs_balc_e',
    kind: 'stairs',
    min: v(27.5, 0, 3),
    max: v(29.5, BALCONY_H, 8),
    rotY: 0,
    material: 'imperial_steps',
  },
  {
    id: 'parapet_e',
    kind: 'wall',
    min: v(25.5, BALCONY_H, 8),
    max: v(26, BALCONY_PARAPET_TOP, 18),
    material: 'imperial_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'parapet_e_n',
    kind: 'wall',
    min: v(25.5, BALCONY_H, 20),
    max: v(26, BALCONY_PARAPET_TOP, 22),
    material: 'imperial_balustrade',
    tags: ['parapet'],
  },

  // Две колоннады тяжёлых столбов.
  { id: 'pillar_w1', kind: 'pillar', min: v(9.5, 0, 5.5), max: v(10.5, 6, 6.5), material: 'imperial_column' },
  { id: 'pillar_w2', kind: 'pillar', min: v(9.5, 0, 10.5), max: v(10.5, 6, 11.5), material: 'imperial_column' },
  { id: 'pillar_w3', kind: 'pillar', min: v(9.5, 0, 15.5), max: v(10.5, 6, 16.5), material: 'imperial_column' },
  {
    id: 'pillar_w4',
    kind: 'pillar',
    min: v(8, LOWER_DAIS_H, 24.5),
    max: v(9, 6.5, 25.5),
    material: 'imperial_column',
  },
  { id: 'pillar_e1', kind: 'pillar', min: v(19.5, 0, 5.5), max: v(20.5, 6, 6.5), material: 'imperial_column' },
  { id: 'pillar_e2', kind: 'pillar', min: v(19.5, 0, 10.5), max: v(20.5, 6, 11.5), material: 'imperial_column' },
  { id: 'pillar_e3', kind: 'pillar', min: v(19.5, 0, 15.5), max: v(20.5, 6, 16.5), material: 'imperial_column' },
  {
    id: 'pillar_e4',
    kind: 'pillar',
    min: v(21, LOWER_DAIS_H, 24.5),
    max: v(22, 6.5, 25.5),
    material: 'imperial_column',
  },
];

const BARREL_BOX = { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) };
const BRAZIER_BOX = { min: v(-0.4, 0, -0.4), max: v(0.4, 1.1, 0.4) };
const THRONE_BOX = { min: v(-1, 0, -0.75), max: v(1, 2.4, 0.75) };

const props: MapProp[] = [
  // Парадные врата тронного зала (открыты).
  {
    id: 'gate_south',
    kind: 'gate',
    pos: v(15, 0, 0.25),
    rotY: FACE_NORTH,
    blocks: { min: v(-1.5, 0, -0.25), max: v(1.5, 3.5, 0.25) },
    interact: ['open'],
    state: { open: true },
  },
  // Имперский трон на верхнем помосте.
  { id: 'imperial_throne', kind: 'throne', pos: v(15, UPPER_DAIS_H, 27.75), rotY: FACE_SOUTH, blocks: THRONE_BOX },

  // Шесть церемониальных жаровен.
  { id: 'brazier_w1', kind: 'brazier', pos: v(11.25, 0, 8.25), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_e1', kind: 'brazier', pos: v(18.75, 0, 8.25), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_w2', kind: 'brazier', pos: v(11.25, 0, 13.75), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_e2', kind: 'brazier', pos: v(18.75, 0, 13.75), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_throne_w', kind: 'brazier', pos: v(11.25, UPPER_DAIS_H, 26.75), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_throne_e', kind: 'brazier', pos: v(18.75, UPPER_DAIS_H, 26.75), rotY: 0, blocks: BRAZIER_BOX },

  // Бочки с маслом в боковых проходах.
  {
    id: 'barrel_oil_w',
    kind: 'barrel_oil',
    pos: v(7.25, 0, 11.75),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },
  {
    id: 'barrel_oil_e',
    kind: 'barrel_oil',
    pos: v(22.75, 0, 11.75),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },

  // Приставные лестницы на боковые балконы.
  { id: 'ladder_w', kind: 'ladder', pos: v(4.6, 0, 19.25), rotY: FACE_EAST, interact: ['climb'] },
  { id: 'ladder_e', kind: 'ladder', pos: v(25.4, 0, 19.25), rotY: FACE_WEST, interact: ['climb'] },

  // Алые имперские знамёна и факелы.
  { id: 'banner_n_w', kind: 'banner_royal', pos: v(12, 5.8, 29.45), rotY: FACE_SOUTH },
  { id: 'banner_n_e', kind: 'banner_royal', pos: v(18, 5.8, 29.45), rotY: FACE_SOUTH },
  { id: 'banner_s_w', kind: 'banner_royal', pos: v(11, 4.8, 0.55), rotY: FACE_NORTH },
  { id: 'banner_s_e', kind: 'banner_royal', pos: v(19, 4.8, 0.55), rotY: FACE_NORTH },
  { id: 'torch_n1', kind: 'torch', pos: v(8, 5.4, 29.4), rotY: FACE_SOUTH, interact: ['use'] },
  { id: 'torch_n2', kind: 'torch', pos: v(22, 5.4, 29.4), rotY: FACE_SOUTH, interact: ['use'] },
  { id: 'torch_w1', kind: 'torch', pos: v(0.6, 4.8, 15), rotY: FACE_EAST, interact: ['use'] },
  { id: 'torch_e1', kind: 'torch', pos: v(29.4, 4.8, 15), rotY: FACE_WEST, interact: ['use'] },
];

const spawns: MapSpawn[] = [
  // Команда A (у южных врат, лицом к трону).
  { id: 'teamA_1', entityTemplate: 'kairen', pos: v(13.25, 0, 4.25), facing: FACE_NORTH, faction: 'party' },
  { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(16.75, 0, 4.25), facing: FACE_NORTH, faction: 'party' },
  { id: 'teamA_3', entityTemplate: 'tamir', pos: v(14.25, 0, 2.75), facing: FACE_NORTH, faction: 'party' },
  { id: 'teamA_4', entityTemplate: 'pim', pos: v(15.75, 0, 2.75), facing: FACE_NORTH, faction: 'party' },
  // Команда B (защитники помоста и стрелки на балконах).
  {
    id: 'teamB_1',
    entityTemplate: 'battleMage',
    pos: v(15.25, UPPER_DAIS_H, 25.25),
    facing: FACE_SOUTH,
    faction: 'hostile',
  },
  {
    id: 'teamB_2',
    entityTemplate: 'banditBruiser',
    pos: v(10.25, LOWER_DAIS_H, 22.25),
    facing: FACE_SOUTH,
    faction: 'hostile',
  },
  {
    id: 'teamB_3',
    entityTemplate: 'assassin',
    pos: v(19.75, LOWER_DAIS_H, 22.25),
    facing: FACE_SOUTH,
    faction: 'hostile',
  },
  { id: 'teamB_4', entityTemplate: 'direWolf', pos: v(7.25, 0, 14.25), facing: FACE_SOUTH, faction: 'hostile' },
  {
    id: 'teamB_5',
    entityTemplate: 'goblinArcher',
    pos: v(2.25, BALCONY_H, 14.75),
    facing: FACE_EAST,
    faction: 'hostile',
  },
  {
    id: 'teamB_6',
    entityTemplate: 'skeletonArcher',
    pos: v(27.75, BALCONY_H, 14.75),
    facing: FACE_WEST,
    faction: 'hostile',
  },
];

export const throneHall: MapDef = {
  id: 'throneHall',
  name: 'content.campaign-stage0.map.throneHall.name',
  size: { w: 30, d: 30 },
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
        { x: 30, z: 0 },
        { x: 30, z: 30 },
        { x: 0, z: 30 },
      ],
    },
  ],
  lighting: { timeOfDay: 'day', sunDir: v(-0.55, 0.72, -0.4), fog: 0.009, mood: 'indoor-throne' },
  climbLinks: [
    { from: v(5.25, 0, 19.25), to: v(3.25, BALCONY_H, 19.25), kind: 'ladder' },
    { from: v(24.75, 0, 19.25), to: v(26.75, BALCONY_H, 19.25), kind: 'ladder' },
  ],
};
