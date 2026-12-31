/** Тронный зал: парадная анфилада, два верхних обхода и три подхода к подножию трона. */
import type { MapBrush, MapDef, MapProp, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const lower = 1.5;
const upper = 3;
const balcony = 2.5;
const wall = 'imperial_marble_wall';
const brushes: MapBrush[] = [
  {
    id: 'floor',
    kind: 'floor',
    min: v(0, -0.3, 0),
    max: v(42, 0, 34),
    material: 'imperial_marble_floor',
    tags: ['indoor'],
  },
  {
    id: 'carpet_main',
    kind: 'floor',
    min: v(17, -0.3, 0.5),
    max: v(25, 0, 19),
    material: 'crimson_carpet',
    tags: ['carpet'],
  },
  { id: 'wall_n', kind: 'wall', min: v(0.5, 0, 33.5), max: v(41.5, 6.5, 34), material: wall },
  {
    id: 'dais_lower',
    kind: 'platform',
    min: v(8, 0, 23),
    max: v(34, lower, 33.5),
    material: 'imperial_dais',
    tags: ['dais'],
  },
  {
    id: 'stairs_center',
    kind: 'stairs',
    min: v(17, 0, 19),
    max: v(25, lower, 23),
    rotY: 0,
    material: 'imperial_steps',
  },
  {
    id: 'dais_upper',
    kind: 'platform',
    min: v(14, lower, 28),
    max: v(28, upper, 33.5),
    material: 'imperial_dais',
    tags: ['dais'],
  },
  {
    id: 'stairs_throne',
    kind: 'stairs',
    min: v(17, lower, 25),
    max: v(25, upper, 28),
    rotY: 0,
    material: 'imperial_steps',
  },
];
const props: MapProp[] = [
  {
    id: 'gate_south',
    kind: 'gate',
    pos: v(21, 0, 0.25),
    rotY: 0,
    blocks: { min: v(-1.5, 0, -0.25), max: v(1.5, 3.5, 0.25) },
    interact: ['open'],
    state: { open: true },
  },
  {
    id: 'imperial_throne',
    kind: 'throne',
    pos: v(21, upper, 31.75),
    rotY: Math.PI,
    blocks: { min: v(-1, 0, -0.75), max: v(1, 2.4, 0.75) },
  },
];
const brazier = { min: v(-0.4, 0, -0.4), max: v(0.4, 1.1, 0.4) };
for (const side of ['w', 'e']) {
  const west = side === 'w';
  const x = (n: number) => (west ? n : 42 - n);
  const span = (a: number, b: number, y: number, top: number, z: number, end: number) => ({
    min: v(x(west ? a : b), y, z),
    max: v(x(west ? b : a), top, end),
  });
  const inward = west ? Math.PI / 2 : -Math.PI / 2;
  brushes.push(
    { id: `wall_${side}`, kind: 'wall', ...span(0, 0.5, 0, 6, 0, 34), material: wall },
    { id: `wall_s_${side}`, kind: 'wall', ...span(0.5, 19.5, 0, 5.5, 0, 0.5), material: wall },
    { id: `stairs_${side}`, kind: 'stairs', ...span(8, 12, 0, lower, 19, 23), rotY: 0, material: 'imperial_steps' },
    {
      id: `balcony_${side}`,
      kind: 'platform',
      ...span(0.5, 6.5, 0, balcony, 9, 26),
      material: 'imperial_balcony',
      tags: ['gallery'],
    },
    {
      id: `stairs_balc_${side}`,
      kind: 'stairs',
      ...span(0.5, 4, 0, balcony, 3, 9),
      rotY: 0,
      material: 'imperial_steps',
    },
    {
      id: `parapet_${side}`,
      kind: 'wall',
      ...span(6, 6.5, balcony, balcony + 0.6, 9, 20),
      material: 'imperial_balustrade',
      tags: ['parapet'],
    },
    {
      id: `parapet_${side}_n`,
      kind: 'wall',
      ...span(6, 6.5, balcony, balcony + 0.6, 22, 26),
      material: 'imperial_balustrade',
      tags: ['parapet'],
    },
    // Вторая лестница открывает обход за спинами лучников.
    {
      id: `return_${side}`,
      kind: 'stairs',
      ...span(0.5, 4, 0, balcony, 26, 32),
      rotY: 180,
      material: 'imperial_steps',
    },
  );
  for (const [i, z] of [5, 10, 15, 20, 27, 31].entries()) {
    const onDais = z > 23;
    const u = onDais ? 11 : 14;
    brushes.push({
      id: `pillar_${side}${i + 1}`,
      kind: 'pillar',
      ...span(u - 0.5, u + 0.5, onDais ? lower : 0, onDais ? 6.5 : 6, z - 0.5, z + 0.5),
      material: 'imperial_column',
    });
  }
  for (const [i, z] of [7.75, 12.75, 17.75].entries()) {
    props.push({ id: `brazier_${side}${i + 1}`, kind: 'brazier', pos: v(x(16), 0, z), rotY: 0, blocks: brazier });
  }
  props.push(
    { id: `brazier_throne_${side}`, kind: 'brazier', pos: v(x(16), upper, 30.75), rotY: 0, blocks: brazier },
    {
      id: `barrel_oil_${side}`,
      kind: 'barrel_oil',
      pos: v(x(9.25), 0, 12.75),
      rotY: 0,
      blocks: { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) },
      hazardOnBreak: 'fire',
    },
    { id: `ladder_${side}`, kind: 'ladder', pos: v(x(6.6), 0, 21.25), rotY: inward, interact: ['climb'] },
    { id: `banner_n_${side}`, kind: 'banner_royal', pos: v(x(17), 5.8, 33.45), rotY: Math.PI },
    { id: `banner_s_${side}`, kind: 'banner_royal', pos: v(x(16), 4.8, 0.55), rotY: 0 },
    { id: `torch_n_${side}`, kind: 'torch', pos: v(x(12), 5.4, 33.4), rotY: Math.PI, interact: ['use'] },
    { id: `torch_${side}1`, kind: 'torch', pos: v(x(0.6), 4.8, 16), rotY: inward, interact: ['use'] },
  );
}
export const throneHall: MapDef = {
  id: 'throneHall',
  name: 'content.campaign-stage0.map.throneHall.name',
  size: { w: 42, d: 34 },
  cell: 0.5,
  ceilingY: 6.5,
  brushes,
  props,
  spawns: [
    { id: 'teamA_1', entityTemplate: 'kairen', pos: v(19.25, 0, 5.25), facing: 0, faction: 'party' },
    { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(22.75, 0, 5.25), facing: 0, faction: 'party' },
    { id: 'teamA_3', entityTemplate: 'tamir', pos: v(12.75, 0, 4.25), facing: 0, faction: 'party' },
    { id: 'teamA_4', entityTemplate: 'pim', pos: v(29.25, 0, 4.25), facing: 0, faction: 'party' },
    { id: 'teamB_1', entityTemplate: 'battleMage', pos: v(21.25, upper, 29.25), facing: Math.PI, faction: 'hostile' },
    {
      id: 'teamB_2',
      entityTemplate: 'banditBruiser',
      pos: v(14.25, lower, 25.25),
      facing: Math.PI,
      faction: 'hostile',
    },
    { id: 'teamB_3', entityTemplate: 'assassin', pos: v(27.75, lower, 25.25), facing: Math.PI, faction: 'hostile' },
    { id: 'teamB_4', entityTemplate: 'direWolf', pos: v(10.25, 0, 17.25), facing: Math.PI, faction: 'hostile' },
    {
      id: 'teamB_5',
      entityTemplate: 'goblinArcher',
      pos: v(3.25, balcony, 16.75),
      facing: Math.PI / 2,
      faction: 'hostile',
    },
    {
      id: 'teamB_6',
      entityTemplate: 'skeletonArcher',
      pos: v(38.75, balcony, 16.75),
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
        { x: 42, z: 0 },
        { x: 42, z: 34 },
        { x: 0, z: 34 },
      ],
    },
  ],
  lighting: { timeOfDay: 'day', sunDir: v(-0.55, 0.72, -0.4), fog: 0.009, mood: 'indoor-throne' },
  climbLinks: [
    { from: v(7.25, 0, 21.25), to: v(5.25, balcony, 21.25), kind: 'ladder' },
    { from: v(34.75, 0, 21.25), to: v(36.75, balcony, 21.25), kind: 'ladder' },
  ],
};
