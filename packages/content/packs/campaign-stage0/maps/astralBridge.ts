/** Мост Звёздных Руин. Три независимых пролёта: храм в середине, две дозорные башни над разломом. */
import type { MapBrush, MapDef, MapProp, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const east = Math.PI / 2;
const H = 2;
const brushes: MapBrush[] = [];
const props: MapProp[] = [];

// Неперекрывающиеся полосы. Без поверхности compileMap создаёт проходимую землю на y=0.
// Маска разлома выше неё, но ниже порога LOS (5 см); кит пропускает её целиком.
function strip(id: string, x: number, z: number, right: number, end: number, gap = false) {
  brushes.push({
    id,
    kind: gap ? 'wall' : 'floor',
    min: v(x, -0.8, z),
    max: v(right, gap ? 0.01 : 0, end),
    material: gap ? 'void' : 'astral_marble',
  });
}
function rail(id: string, x: number, z: number, right: number, end: number, y = 0) {
  brushes.push({
    id,
    kind: 'wall',
    min: v(x, y, z),
    max: v(right, y + 0.9, end),
    material: 'astral_balustrade',
    tags: ['parapet'],
  });
}
strip('span_w', 0, 12, 16, 22);
strip('sanctuary', 16, 8, 28, 26);
strip('span_e', 28, 12, 44, 22);

for (const side of ['s', 'n'] as const) {
  const south = side === 's';
  const z = (t: number) => (south ? t : 34 - t);
  const band = (id: string, x: number, right: number, a: number, b: number, gap = false) =>
    strip(`${id}_${side}`, x, z(south ? a : b), right, z(south ? b : a), gap);
  band('rim', 0, 44, 0, 2, true);
  band('drop_w', 0, 2, 2, 12, true);
  band('drop_e', 42, 44, 2, 12, true);
  band('ledge', 2, 42, 2, 6);
  band('court_w', 2, 10, 6, 12);
  band('court_e', 34, 42, 6, 12);
  band('rift_w', 10, 16, 6, 12, true);
  band('rift_e', 28, 34, 6, 12, true);
  band('moat', 16, 28, 6, 8, true);
  const start = south ? 2 : 28;
  brushes.push({
    id: `tower_${side}`,
    kind: 'platform',
    min: v(18, 0, start),
    max: v(26, H, start + 4),
    material: 'astral_tower',
    tags: ['runic'],
  });
  const lip = south ? 5.5 : 28;
  rail(`battlement_${side}`, 20, lip, 24, lip + 0.5, H);
  for (const west of [true, false]) {
    const corner = side + (west ? 'w' : 'e');
    const x = (t: number) => (west ? t : 44 - t);
    const foot = west ? 12 : 26;
    brushes.push({
      id: `stairs_${corner}`,
      kind: 'stairs',
      min: v(foot, 0, start),
      max: v(foot + 6, H, start + 4),
      rotY: west ? 90 : 270,
      material: 'astral_steps',
    });
    for (const [u, t, height] of [
      [17.5, 11.5, 3.75],
      [10.5, 14.5, 2.75],
    ] as const) {
      const cx = x(u),
        cz = z(t);
      brushes.push({
        id: `column_${corner}_${Math.floor(u)}`,
        kind: 'pillar',
        min: v(cx - 0.5, 0, cz - 0.5),
        max: v(cx + 0.5, height, cz + 0.5),
        material: 'astral_column',
      });
    }
    const edge = south ? 12 : 21.5;
    rail(`rail_${corner}`, west ? 10 : 30, edge, west ? 14 : 34, edge + 0.5);
    const screen = west ? 15 : 28.5;
    rail(`screen_${corner}`, screen, south ? 14 : 18, screen + 0.5, south ? 16 : 20);
    props.push(
      {
        id: `barrel_oil_${corner}`,
        kind: 'barrel_oil',
        pos: v(x(10.75), 0, z(5.25)),
        rotY: 0,
        blocks: { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) },
        hazardOnBreak: 'fire',
      },
      {
        id: `brazier_${corner}`,
        kind: 'brazier',
        pos: v(x(19), 0, z(9)),
        rotY: 0,
        blocks: { min: v(-0.4, 0, -0.4), max: v(0.4, 1.1, 0.4) },
      },
    );
  }
}

export const astralBridge: MapDef = {
  id: 'astralBridge',
  name: 'content.campaign-stage0.map.astralBridge.name',
  size: { w: 44, d: 34 },
  cell: 0.5,
  brushes,
  props,
  spawns: [
    { id: 'teamA_1', entityTemplate: 'kairen', pos: v(8.25, 0, 16.25), facing: east, faction: 'party' },
    { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(6.75, 0, 13.75), facing: east, faction: 'party' },
    { id: 'teamA_3', entityTemplate: 'tamir', pos: v(8.25, 0, 18.25), facing: east, faction: 'party' },
    { id: 'teamA_4', entityTemplate: 'pim', pos: v(5.75, 0, 17.25), facing: east, faction: 'party' },
    { id: 'teamB_1', entityTemplate: 'battleMage', pos: v(38.25, 0, 17.25), facing: -east, faction: 'hostile' },
    { id: 'teamB_2', entityTemplate: 'banditBruiser', pos: v(35.75, 0, 16.25), facing: -east, faction: 'hostile' },
    { id: 'teamB_3', entityTemplate: 'goblin', pos: v(35.75, 0, 18.25), facing: -east, faction: 'hostile' },
    { id: 'teamB_4', entityTemplate: 'assassin', pos: v(37.25, 0, 20.25), facing: -east, faction: 'hostile' },
    { id: 'teamB_5', entityTemplate: 'goblinArcher', pos: v(23.25, H, 30.25), facing: Math.PI, faction: 'hostile' },
    { id: 'teamB_6', entityTemplate: 'skeletonArcher', pos: v(23.25, H, 3.75), facing: 0, faction: 'hostile' },
  ],
  zones: [
    {
      id: 'camera',
      kind: 'cameraBounds',
      poly: [
        { x: 0, z: 2 },
        { x: 44, z: 2 },
        { x: 44, z: 32 },
        { x: 0, z: 32 },
      ],
    },
  ],
  lighting: { timeOfDay: 'dusk', sunDir: v(-0.72, 0.8, -0.33), fog: 0.009, mood: 'outdoor-astral' },
};
