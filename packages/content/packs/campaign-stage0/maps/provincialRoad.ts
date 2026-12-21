/** Провинциальный тракт. Прострел с двух гряд, два объезда и короткий путь через разбитый обоз. */
import type { MapBrush, MapDef, MapProp, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const north = 3.5;
const south = 2.5;
const east = Math.PI / 2;
const west = -east;
const brushes: MapBrush[] = [
  {
    id: 'floor',
    kind: 'floor',
    min: v(0, -0.3, 0),
    max: v(44, 0, 36),
    material: 'countryside_meadow',
    tags: ['meadow'],
  },
  { id: 'road_main', kind: 'floor', min: v(0, -0.3, 14), max: v(44, 0, 22), material: 'cobble_road', tags: ['road'] },
  { id: 'road_cross', kind: 'floor', min: v(20, -0.3, 10), max: v(24, 0, 26), material: 'cobble_road', tags: ['road'] },
  {
    id: 'ridge_n',
    kind: 'platform',
    min: v(13, 0, 26),
    max: v(31, north, 34),
    material: 'limestone_blocks',
    tags: ['ridge', 'ivy'],
  },
  {
    id: 'ridge_s',
    kind: 'platform',
    min: v(15, 0, 2),
    max: v(29, south, 10),
    material: 'limestone_blocks',
    tags: ['ridge', 'ivy'],
  },
  { id: 'ramp_nw', kind: 'ramp', min: v(6, 0, 26), max: v(13, north, 31), rotY: 90, material: 'dirt_ramp' },
  { id: 'ramp_ne', kind: 'ramp', min: v(31, 0, 26), max: v(38, north, 31), rotY: 270, material: 'dirt_ramp' },
  { id: 'ramp_sw', kind: 'ramp', min: v(9, 0, 5), max: v(15, south, 10), rotY: 90, material: 'dirt_ramp' },
  { id: 'ramp_se', kind: 'ramp', min: v(29, 0, 5), max: v(35, south, 10), rotY: 270, material: 'dirt_ramp' },
  {
    id: 'rubble_nw',
    kind: 'rubble',
    min: v(6, 0, 22.5),
    max: v(10, 0.45, 24.5),
    material: 'limestone_rubble',
    tags: ['difficult'],
  },
  {
    id: 'rubble_se',
    kind: 'rubble',
    min: v(34, 0, 11.5),
    max: v(38, 0.45, 13.5),
    material: 'limestone_rubble',
    tags: ['difficult'],
  },
];
const crate = { min: v(-0.5, 0, -0.5), max: v(0.5, 0.9, 0.5) };
const wagon = { min: v(-1.25, 0, -0.75), max: v(1.25, 1.8, 0.75) };
const boulder = { min: v(-0.75, 0, -0.75), max: v(0.75, 1.4, 0.75) };
const tree = { min: v(-0.5, 0, -0.5), max: v(0.5, 3.8, 0.5) };
const props: MapProp[] = [
  // Поперёк северной колеи — сломанная повозка; вторая застряла на южной.
  { id: 'wagon_w', kind: 'wagon', pos: v(19.25, 0, 18.75), rotY: east, blocks: wagon },
  { id: 'wagon_e', kind: 'wagon', pos: v(25.25, 0, 16.75), rotY: Math.PI, blocks: wagon },
  { id: 'debris_w', kind: 'debris', pos: v(18, 0, 18.5), rotY: east },
  { id: 'crate_w1', kind: 'crate', pos: v(15.5, 0, 16.5), rotY: 0, blocks: crate },
  { id: 'crate_e1', kind: 'crate', pos: v(28.5, 0, 19.5), rotY: east, blocks: crate },
  { id: 'crate_n', kind: 'crate', pos: v(17.5, north, 27.5), rotY: 0, blocks: crate },
  { id: 'crate_s', kind: 'crate', pos: v(26.5, south, 8.5), rotY: 0, blocks: crate },
  { id: 'boulder_nw', kind: 'boulder', pos: v(12.25, 0, 23.75), rotY: 0, blocks: boulder },
  { id: 'boulder_ne', kind: 'boulder', pos: v(33.25, 0, 22.75), rotY: east, blocks: boulder },
  { id: 'boulder_sw', kind: 'boulder', pos: v(10.75, 0, 13.25), rotY: Math.PI, blocks: boulder },
  { id: 'boulder_se', kind: 'boulder', pos: v(31.75, 0, 12.25), rotY: west, blocks: boulder },
  { id: 'ladder_ridge_n', kind: 'ladder', pos: v(22.25, 0, 25.9), rotY: Math.PI, interact: ['climb'] },
];
for (const [id, x, z] of [
  ['w', 16.25, 19.75],
  ['c', 21.75, 17.75],
  ['e', 28.75, 16.25],
] as const) {
  props.push({
    id: `barrel_oil_${id}`,
    kind: 'barrel_oil',
    pos: v(x, 0, z),
    rotY: 0,
    blocks: { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) },
    hazardOnBreak: 'fire',
  });
}
for (const [side, x] of [
  ['w', 14],
  ['e', 24],
] as const) {
  for (const [end, z] of [
    ['n', 22],
    ['s', 13.5],
  ] as const) {
    brushes.push({
      id: `road_wall_${end}${side}`,
      kind: 'wall',
      min: v(x, 0, z),
      max: v(x + 6, 1, z + 0.5),
      material: 'limestone_balustrade',
      tags: ['parapet'],
    });
    // Рощицы за подъёмами; подступы к обоим скатам остаются свободны.
    const grove = [
      [3, 5],
      [4, 9],
      [8, 3],
      [2, 13],
      [11, 2],
    ] as const;
    for (const [i, [u, t]] of grove.entries()) {
      props.push({
        id: `tree_${end}${side}_${i}`,
        kind: 'tree',
        pos: v(side === 'w' ? u : 44 - u, 0, end === 'n' ? 36 - t : t),
        rotY: i * east,
        blocks: tree,
      });
    }
  }
}
export const provincialRoad: MapDef = {
  id: 'provincialRoad',
  name: 'content.campaign-stage0.map.provincialRoad.name',
  size: { w: 44, d: 36 },
  cell: 0.5,
  brushes,
  props,
  spawns: [
    { id: 'teamA_1', entityTemplate: 'kairen', pos: v(6.25, 0, 16.75), facing: east, faction: 'party' },
    { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(6.25, 0, 19.25), facing: east, faction: 'party' },
    { id: 'teamA_3', entityTemplate: 'tamir', pos: v(4.25, 0, 15.75), facing: east, faction: 'party' },
    { id: 'teamA_4', entityTemplate: 'pim', pos: v(4.25, 0, 18.25), facing: east, faction: 'party' },
    { id: 'teamB_1', entityTemplate: 'banditBruiser', pos: v(37.75, 0, 16.75), facing: west, faction: 'hostile' },
    { id: 'teamB_2', entityTemplate: 'direWolf', pos: v(37.75, 0, 19.25), facing: west, faction: 'hostile' },
    { id: 'teamB_3', entityTemplate: 'goblin', pos: v(39.75, 0, 15.75), facing: west, faction: 'hostile' },
    { id: 'teamB_4', entityTemplate: 'assassin', pos: v(39.75, 0, 20.25), facing: west, faction: 'hostile' },
    { id: 'teamB_5', entityTemplate: 'goblinArcher', pos: v(23.75, north, 28.25), facing: Math.PI, faction: 'hostile' },
    { id: 'teamB_6', entityTemplate: 'skeletonArcher', pos: v(20.25, south, 7.75), facing: 0, faction: 'hostile' },
  ],
  zones: [
    {
      id: 'camera',
      kind: 'cameraBounds',
      poly: [
        { x: 0, z: 0 },
        { x: 44, z: 0 },
        { x: 44, z: 36 },
        { x: 0, z: 36 },
      ],
    },
  ],
  lighting: { timeOfDay: 'day', sunDir: v(-0.7, 0.65, -0.35), fog: 0.01, mood: 'outdoor-countryside' },
  climbLinks: [{ from: v(22.25, 0, 25.25), to: v(22.25, north, 26.75), kind: 'ladder' }],
};
