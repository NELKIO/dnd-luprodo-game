/**
 * «Зал Магии / Академическая аудитория» — крытая арена 28 × 28 м для боевого симулятора.
 *
 * Северная и восточная учебные галереи (+3 м) с каменными лестницами и приставной лестницей,
 * двухуровневый рунический помост в центре (+0,4 м → +0,75 м, проходимый со всех сторон),
 * шесть мраморных колонн для укрытия, магические жаровни, разрушаемые парты и бочки с маслом.
 */
import type { MapBrush, MapDef, MapProp, MapSpawn, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const FACE_NORTH = 0;
const FACE_EAST = Math.PI / 2;
const FACE_SOUTH = Math.PI;
const FACE_WEST = -Math.PI / 2;

const GALLERY_H = 3;
const PARAPET_TOP = GALLERY_H + 0.6;
const HALL_WALL = 'academy_marble_wall';

const brushes: MapBrush[] = [
  // Основной пол зала (крытый).
  {
    id: 'floor',
    kind: 'floor',
    min: v(0, -0.3, 0),
    max: v(28, 0, 28),
    material: 'academy_marble_floor',
    tags: ['indoor'],
  },
  // Периметр зала 28 × 28 м.
  { id: 'wall_w', kind: 'wall', min: v(0, 0, 0), max: v(0.5, 5.5, 28), material: HALL_WALL },
  { id: 'wall_e', kind: 'wall', min: v(27.5, 0, 0), max: v(28, 5.5, 28), material: HALL_WALL },
  { id: 'wall_n', kind: 'wall', min: v(0.5, 0, 27.5), max: v(27.5, 6.5, 28), material: HALL_WALL },
  { id: 'wall_s_w', kind: 'wall', min: v(0.5, 0, 0), max: v(12.5, 5, 0.5), material: HALL_WALL },
  { id: 'wall_s_e', kind: 'wall', min: v(15.5, 0, 0), max: v(27.5, 5, 0.5), material: HALL_WALL },

  // Северная галерея (+3 м) и восточный балкон (+3 м).
  {
    id: 'gallery_n',
    kind: 'platform',
    min: v(0.5, 0, 23.5),
    max: v(27.5, GALLERY_H, 27.5),
    material: 'academy_gallery',
    tags: ['gallery'],
  },
  {
    id: 'balcony_e',
    kind: 'platform',
    min: v(23.5, 0, 13.5),
    max: v(27.5, GALLERY_H, 23.5),
    material: 'academy_gallery',
    tags: ['gallery'],
  },
  // Балюстрады галерей (0,6 м) с проходами к лестницам.
  {
    id: 'parapet_n_w',
    kind: 'wall',
    min: v(2.5, GALLERY_H, 23.5),
    max: v(19.5, PARAPET_TOP, 24),
    material: 'academy_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'parapet_n_e',
    kind: 'wall',
    min: v(21.5, GALLERY_H, 23.5),
    max: v(23.5, PARAPET_TOP, 24),
    material: 'academy_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'parapet_e',
    kind: 'wall',
    min: v(23.5, GALLERY_H, 15.5),
    max: v(24, PARAPET_TOP, 23.5),
    material: 'academy_balustrade',
    tags: ['parapet'],
  },
  // Лестницы на северную галерею (запад) и восточный балкон (восток).
  {
    id: 'stairs_w',
    kind: 'stairs',
    min: v(0.5, 0, 15.5),
    max: v(2.5, GALLERY_H, 23.5),
    rotY: 0,
    material: 'academy_steps',
    tags: ['gallery_access'],
  },
  {
    id: 'stairs_e',
    kind: 'stairs',
    min: v(25.5, 0, 7.5),
    max: v(27.5, GALLERY_H, 13.5),
    rotY: 0,
    material: 'academy_steps',
    tags: ['gallery_access'],
  },

  // Центральный рунический помост: две ступени (+0,4 м → +0,75 м), можно зайти с любой стороны.
  {
    id: 'dais_base',
    kind: 'platform',
    min: v(10, 0, 10),
    max: v(18, 0.4, 18),
    material: 'academy_runic_stone',
    tags: ['runic'],
  },
  {
    id: 'dais_core',
    kind: 'platform',
    min: v(12, 0.4, 12),
    max: v(16, 0.75, 16),
    material: 'academy_runic_stone',
    tags: ['runic'],
  },

  // Шесть мраморных колонн зала.
  { id: 'pillar_w1', kind: 'pillar', min: v(6.5, 0, 7.5), max: v(7.5, 5.5, 8.5), material: 'academy_column' },
  { id: 'pillar_w2', kind: 'pillar', min: v(6.5, 0, 13.5), max: v(7.5, 5.5, 14.5), material: 'academy_column' },
  { id: 'pillar_w3', kind: 'pillar', min: v(6.5, 0, 19.5), max: v(7.5, 5.5, 20.5), material: 'academy_column' },
  { id: 'pillar_e1', kind: 'pillar', min: v(20.5, 0, 7.5), max: v(21.5, 5.5, 8.5), material: 'academy_column' },
  { id: 'pillar_e2', kind: 'pillar', min: v(20.5, 0, 13.5), max: v(21.5, 5.5, 14.5), material: 'academy_column' },
  { id: 'pillar_e3', kind: 'pillar', min: v(20.5, 0, 19.5), max: v(21.5, 5.5, 20.5), material: 'academy_column' },
];

const BARREL_BOX = { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) };
const BRAZIER_BOX = { min: v(-0.4, 0, -0.4), max: v(0.4, 1.1, 0.4) };
const DESK_BOX = { min: v(-0.75, 0, -0.4), max: v(0.75, 0.85, 0.4) };
const BOOKSHELF_BOX = { min: v(-1, 0, -0.4), max: v(1, 2.2, 0.4) };

const props: MapProp[] = [
  // Парадные двери аудитории (открыты).
  {
    id: 'gate_south',
    kind: 'gate',
    pos: v(14, 0, 0.25),
    rotY: FACE_NORTH,
    blocks: { min: v(-1.5, 0, -0.25), max: v(1.5, 3.5, 0.25) },
    interact: ['open'],
    state: { open: true },
  },
  // Четыре магические жаровни по углам рунического помоста.
  { id: 'brazier_sw', kind: 'brazier', pos: v(9.25, 0, 9.25), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_se', kind: 'brazier', pos: v(18.75, 0, 9.25), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_nw', kind: 'brazier', pos: v(9.25, 0, 18.75), rotY: 0, blocks: BRAZIER_BOX },
  { id: 'brazier_ne', kind: 'brazier', pos: v(18.75, 0, 18.75), rotY: 0, blocks: BRAZIER_BOX },

  // Учебные парты (разрушаемое половинное укрытие).
  { id: 'desk_w1', kind: 'desk', pos: v(4.25, 0, 9.25), rotY: FACE_EAST, blocks: DESK_BOX },
  { id: 'desk_w2', kind: 'desk', pos: v(4.25, 0, 13.75), rotY: FACE_EAST, blocks: DESK_BOX },
  { id: 'desk_e1', kind: 'desk', pos: v(23.25, 0, 9.25), rotY: FACE_WEST, blocks: DESK_BOX },
  { id: 'desk_gallery', kind: 'desk', pos: v(10.5, GALLERY_H, 26.5), rotY: FACE_SOUTH, blocks: DESK_BOX },

  // Книжные шкафы вдоль стен.
  { id: 'bookshelf_w', kind: 'bookshelf', pos: v(1.25, 0, 5), rotY: FACE_EAST, blocks: BOOKSHELF_BOX },
  { id: 'bookshelf_n', kind: 'bookshelf', pos: v(8, GALLERY_H, 26.75), rotY: FACE_SOUTH, blocks: BOOKSHELF_BOX },

  // Две алхимические бочки с маслом в узких проходах.
  {
    id: 'barrel_oil_w',
    kind: 'barrel_oil',
    pos: v(8.25, 0, 14.25),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },
  {
    id: 'barrel_oil_e',
    kind: 'barrel_oil',
    pos: v(19.75, 0, 14.25),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },

  // Приставная лестница на северную галерею.
  { id: 'ladder_n', kind: 'ladder', pos: v(20.25, 0, 23.4), rotY: FACE_SOUTH, interact: ['climb'] },

  // Знамена и факелы зала.
  { id: 'banner_n_w', kind: 'banner', pos: v(10, 5.2, 27.45), rotY: FACE_SOUTH },
  { id: 'banner_n_e', kind: 'banner', pos: v(18, 5.2, 27.45), rotY: FACE_SOUTH },
  { id: 'torch_w1', kind: 'torch', pos: v(0.6, 2.6, 10), rotY: FACE_EAST, interact: ['use'] },
  { id: 'torch_e1', kind: 'torch', pos: v(27.4, 2.6, 4), rotY: FACE_WEST, interact: ['use'] },
  { id: 'torch_n1', kind: 'torch', pos: v(6, 5.2, 27.4), rotY: FACE_SOUTH, interact: ['use'] },
  { id: 'torch_n2', kind: 'torch', pos: v(22, 5.2, 27.4), rotY: FACE_SOUTH, interact: ['use'] },
];

const spawns: MapSpawn[] = [
  // Команда A (южный вход, лицом к центру).
  { id: 'teamA_1', entityTemplate: 'kairen', pos: v(11.75, 0, 3.75), facing: FACE_NORTH, faction: 'party' },
  { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(13.75, 0, 3.75), facing: FACE_NORTH, faction: 'party' },
  { id: 'teamA_3', entityTemplate: 'tamir', pos: v(15.75, 0, 3.75), facing: FACE_NORTH, faction: 'party' },
  { id: 'teamA_4', entityTemplate: 'pim', pos: v(13.75, 0, 2.25), facing: FACE_NORTH, faction: 'party' },
  // Команда B (северный край зала и галереи).
  { id: 'teamB_1', entityTemplate: 'battleMage', pos: v(11.75, 0, 20.75), facing: FACE_SOUTH, faction: 'hostile' },
  { id: 'teamB_2', entityTemplate: 'banditBruiser', pos: v(15.75, 0, 20.75), facing: FACE_SOUTH, faction: 'hostile' },
  { id: 'teamB_3', entityTemplate: 'goblin', pos: v(9.25, 0, 21.75), facing: FACE_SOUTH, faction: 'hostile' },
  { id: 'teamB_4', entityTemplate: 'assassin', pos: v(18.25, 0, 21.75), facing: FACE_SOUTH, faction: 'hostile' },
  {
    id: 'teamB_5',
    entityTemplate: 'goblinArcher',
    pos: v(13.75, GALLERY_H, 25.25),
    facing: FACE_SOUTH,
    faction: 'hostile',
  },
  {
    id: 'teamB_6',
    entityTemplate: 'skeletonArcher',
    pos: v(25.75, GALLERY_H, 18.75),
    facing: FACE_WEST,
    faction: 'hostile',
  },
];

export const academyHall: MapDef = {
  id: 'academyHall',
  name: 'content.campaign-stage0.map.academyHall.name',
  size: { w: 28, d: 28 },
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
        { x: 28, z: 0 },
        { x: 28, z: 28 },
        { x: 0, z: 28 },
      ],
    },
  ],
  lighting: { timeOfDay: 'day', sunDir: v(-0.6, 0.75, -0.35), fog: 0.008, mood: 'indoor-academy' },
  climbLinks: [{ from: v(20.25, 0, 22.75), to: v(20.25, GALLERY_H, 24.75), kind: 'ladder' }],
};
