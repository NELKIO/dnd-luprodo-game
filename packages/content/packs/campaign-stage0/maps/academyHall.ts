/** Зал Магии: парные читальные залы под П-образной галереей, в центре — кафедра печати. */
import type { MapBrush, MapDef, MapProp, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const H = 3;
const wall = 'academy_marble_wall';
const brushes: MapBrush[] = [
  {
    id: 'floor',
    kind: 'floor',
    min: v(0, -0.3, 0),
    max: v(38, 0, 36),
    material: 'academy_marble_floor',
    tags: ['indoor'],
  },
  { id: 'wall_n', kind: 'wall', min: v(0.5, 0, 35.5), max: v(37.5, 6.5, 36), material: wall },
  {
    id: 'gallery_n',
    kind: 'platform',
    min: v(0.5, 0, 29.5),
    max: v(37.5, H, 35.5),
    material: 'academy_gallery',
    tags: ['gallery'],
  },
  // Разрыв напротив приставной лестницы, свободный обход по обоим балконам.
  {
    id: 'parapet_n_w',
    kind: 'wall',
    min: v(6.5, H, 29.5),
    max: v(24, H + 0.6, 30),
    material: 'academy_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'parapet_n_e',
    kind: 'wall',
    min: v(26, H, 29.5),
    max: v(31.5, H + 0.6, 30),
    material: 'academy_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'dais_base',
    kind: 'platform',
    min: v(13, 0, 12),
    max: v(25, 0.4, 24),
    material: 'academy_runic_stone',
    tags: ['runic'],
  },
  {
    id: 'dais_core',
    kind: 'platform',
    min: v(16, 0.4, 15),
    max: v(22, 0.75, 21),
    material: 'academy_runic_stone',
    tags: ['runic'],
  },
];
const shelf = { min: v(-1, 0, -0.4), max: v(1, 2.2, 0.4) };
const desk = { min: v(-0.75, 0, -0.4), max: v(0.75, 0.85, 0.4) };
const brazier = { min: v(-0.4, 0, -0.4), max: v(0.4, 1.1, 0.4) };
const props: MapProp[] = [
  {
    id: 'gate_south',
    kind: 'gate',
    pos: v(19, 0, 0.25),
    rotY: 0,
    blocks: { min: v(-1.5, 0, -0.25), max: v(1.5, 3.5, 0.25) },
    interact: ['open'],
    state: { open: true },
  },
  { id: 'ladder_n', kind: 'ladder', pos: v(25.25, 0, 29.4), rotY: Math.PI, interact: ['climb'] },
];

// Размеры отсчитываются от ближайшей боковой стены; восточная лестница начинается ближе ко входу.
for (const side of ['w', 'e']) {
  const west = side === 'w';
  const x = (n: number) => (west ? n : 38 - n);
  const span = (a: number, b: number, y: number, top: number, z: number, end: number) => ({
    min: v(x(west ? a : b), y, z),
    max: v(x(west ? b : a), top, end),
  });
  const inward = west ? Math.PI / 2 : -Math.PI / 2;
  const landing = west ? 20 : 16;
  brushes.push(
    { id: `wall_${side}`, kind: 'wall', ...span(0, 0.5, 0, 5.5, 0, 36), material: wall },
    { id: `wall_s_${side}`, kind: 'wall', ...span(0.5, 17.5, 0, 5, 0, 0.5), material: wall },
    {
      id: `balcony_${side}`,
      kind: 'platform',
      ...span(0.5, 6.5, 0, H, landing, 29.5),
      material: 'academy_gallery',
      tags: ['gallery'],
    },
    {
      id: `stairs_${side}`,
      kind: 'stairs',
      ...span(0.5, 4, 0, H, landing - 8, landing),
      rotY: 0,
      material: 'academy_steps',
      tags: ['gallery_access'],
    },
    {
      id: `parapet_${side}`,
      kind: 'wall',
      ...span(6, 6.5, H, H + 0.6, landing, 29.5),
      material: 'academy_balustrade',
      tags: ['parapet'],
    },
  );
  for (const [i, z] of [8, 14, 20, 26].entries()) {
    brushes.push({
      id: `pillar_${side}${i + 1}`,
      kind: 'pillar',
      ...span(9.5, 10.5, 0, 5.5, z - 0.5, z + 0.5),
      material: 'academy_column',
    });
  }
  for (const z of [8, 13, 18, 23]) {
    // Полоса между лестницей и колоннадой остаётся сквозной.
    props.push({ id: `desk_${side}_${z}`, kind: 'desk', pos: v(x(7.5), 0, z), rotY: inward, blocks: desk });
  }
  for (const z of [3, 6, landing + 2, landing + 6]) {
    props.push({
      id: `bookshelf_${side}_${z}`,
      kind: 'bookshelf',
      pos: v(x(1.25), z < landing ? 0 : H, z),
      rotY: inward,
      blocks: shelf,
    });
  }
  for (const [end, z] of [
    ['s', 11],
    ['n', 25],
  ] as const) {
    props.push({ id: `brazier_${end}${side}`, kind: 'brazier', pos: v(x(12.5), 0, z), rotY: 0, blocks: brazier });
  }
  props.push(
    {
      id: `barrel_oil_${side}`,
      kind: 'barrel_oil',
      pos: v(x(11.25), 0, 17.25),
      rotY: 0,
      blocks: { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) },
      hazardOnBreak: 'fire',
    },
    { id: `desk_gallery_${side}`, kind: 'desk', pos: v(x(10.25), H, 32.5), rotY: Math.PI, blocks: desk },
    { id: `bookshelf_n_${side}`, kind: 'bookshelf', pos: v(x(9), H, 34.75), rotY: Math.PI, blocks: shelf },
    { id: `banner_n_${side}`, kind: 'banner', pos: v(x(14), 5.2, 35.45), rotY: Math.PI },
    { id: `torch_${side}1`, kind: 'torch', pos: v(x(0.6), 2.6, 7.5), rotY: inward, interact: ['use'] },
    { id: `torch_n_${side}`, kind: 'torch', pos: v(x(6), 5.2, 35.4), rotY: Math.PI, interact: ['use'] },
  );
}

export const academyHall: MapDef = {
  id: 'academyHall',
  name: 'content.campaign-stage0.map.academyHall.name',
  size: { w: 38, d: 36 },
  cell: 0.5,
  ceilingY: 6.5,
  brushes,
  props,
  spawns: [
    { id: 'teamA_1', entityTemplate: 'kairen', pos: v(12.25, 0, 5.75), facing: 0, faction: 'party' },
    { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(19.25, 0, 5.75), facing: 0, faction: 'party' },
    { id: 'teamA_3', entityTemplate: 'tamir', pos: v(26.25, 0, 5.75), facing: 0, faction: 'party' },
    { id: 'teamA_4', entityTemplate: 'pim', pos: v(19.25, 0, 3.75), facing: 0, faction: 'party' },
    { id: 'teamB_1', entityTemplate: 'battleMage', pos: v(16.75, 0, 26.75), facing: Math.PI, faction: 'hostile' },
    { id: 'teamB_2', entityTemplate: 'banditBruiser', pos: v(21.25, 0, 26.75), facing: Math.PI, faction: 'hostile' },
    { id: 'teamB_3', entityTemplate: 'goblin', pos: v(13.75, 0, 27.75), facing: Math.PI, faction: 'hostile' },
    { id: 'teamB_4', entityTemplate: 'assassin', pos: v(24.75, 0, 27.75), facing: Math.PI, faction: 'hostile' },
    { id: 'teamB_5', entityTemplate: 'goblinArcher', pos: v(19.25, H, 31.75), facing: Math.PI, faction: 'hostile' },
    {
      id: 'teamB_6',
      entityTemplate: 'skeletonArcher',
      pos: v(33.25, H, 21.75),
      facing: -Math.PI / 2,
      faction: 'hostile',
    },
  ],
  zones: [
    {
      id: 'camera',
      kind: 'cameraBounds',
      poly: [
        { x: 0, z: 0 },
        { x: 38, z: 0 },
        { x: 38, z: 36 },
        { x: 0, z: 36 },
      ],
    },
  ],
  lighting: { timeOfDay: 'day', sunDir: v(-0.6, 0.75, -0.35), fog: 0.008, mood: 'indoor-academy' },
  climbLinks: [{ from: v(25.25, 0, 28.75), to: v(25.25, H, 30.75), kind: 'ladder' }],
};
