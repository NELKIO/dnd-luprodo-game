import type { MapBrush, MapDef, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const east = Math.PI / 2;
const brushes: MapBrush[] = [];
// Tile the full rectangle, including the rim: an omitted span compiles to walkable ground.
function tile(id: string, x: number, z: number, x1: number, z1: number, gap = false) {
  brushes.push({
    id,
    kind: gap ? 'wall' : 'floor',
    min: v(x, -0.8, z),
    max: v(x1, gap ? 0.01 : 0, z1),
    material: gap ? 'void' : 'astral_marble',
  });
}
tile('rimW', 0, 0, 1, 34, true);
tile('west', 1, 0, 12, 34);
tile('east', 32, 0, 43, 34);
tile('rimE', 43, 0, 44, 34, true);
tile('axisW', 12, 14, 17, 20);
tile('axisE', 27, 14, 32, 20);
tile('dial', 17, 10, 27, 24);
for (const [side, start] of [
  ['N', 5],
  ['S', 25],
] as const) {
  const north = side === 'N';
  tile(`rim${side}`, 12, north ? 0 : 29, 32, north ? 5 : 34, true);
  tile(`rift${side}`, 17, north ? 9 : 24, 27, north ? 10 : 25, true);
  brushes.push({
    id: `sight${side}`,
    kind: 'platform',
    min: v(18, 0, start),
    max: v(26, 2, start + 4),
    material: 'astral_tower',
  });
  for (const [edge, x] of [
    ['W', 12],
    ['E', 27],
  ] as const) {
    tile(`cut${side}${edge}`, x, north ? 9 : 20, x + 5, north ? 14 : 25, true);
    const base = edge === 'W' ? 12 : 26;
    brushes.push({
      id: `ramp${side}${edge}`,
      kind: 'ramp',
      min: v(base, 0, start),
      max: v(base + 6, 2, start + 4),
      rotY: edge === 'W' ? 90 : 270,
      material: 'astral_steps',
    });
    const px = edge === 'W' ? 18 : 25;
    const pz = north ? 11 : 22;
    brushes.push({
      id: `pier${side}${edge}`,
      kind: 'pillar',
      min: v(px, 0, pz),
      max: v(px + 1, 3.5, pz + 1),
      material: 'astral_column',
    });
  }
}
const gates = {
  relayNW: v(10.25, 0, 8.25),
  relaySW: v(10.25, 0, 25.75),
  relayNE: v(33.25, 0, 8.25),
  relaySE: v(33.25, 0, 25.75),
};
export const skyOrrery: MapDef = {
  id: 'skyOrrery',
  name: 'content.campaign-stage0.map.skyOrrery.name',
  size: { w: 44, d: 34 },
  cell: 0.5,
  brushes,
  props: Object.entries(gates).map(([id, pos]) => ({
    id,
    kind: 'relay',
    pos,
    rotY: pos.x < 22 ? east : -east,
    interact: ['use'],
  })),
  spawns: [
    { id: 'teamA_1', entityTemplate: 'kairen', pos: v(6.25, 0, 17.25), facing: east, faction: 'party' },
    { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(5.75, 0, 9.75), facing: east, faction: 'party' },
    { id: 'teamA_3', entityTemplate: 'tamir', pos: v(5.75, 0, 24.25), facing: east, faction: 'party' },
    { id: 'teamA_4', entityTemplate: 'pim', pos: v(3.25, 0, 14.75), facing: east, faction: 'party' },
    { id: 'teamB_1', entityTemplate: 'stormTempestGiant', pos: v(37.25, 0, 17.25), facing: -east, faction: 'hostile' },
    {
      id: 'teamB_2',
      entityTemplate: 'eclipsePaladin',
      pos: v(33.75, 0, 14.75),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_3',
      entityTemplate: 'eclipseGrandWarlock',
      pos: v(38.25, 0, 9.75),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_4',
      entityTemplate: 'astralDreadKnight',
      pos: v(38.25, 0, 24.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_5',
      entityTemplate: 'goblinArcher',
      pos: v(24.25, 2, 7.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_6',
      entityTemplate: 'skeletonArcher',
      pos: v(24.25, 2, 27.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
  ],
  zones: [],
  lighting: { timeOfDay: 'night', mood: 'outdoor-astral', sunDir: v(-0.65, 0.9, -0.45), fog: 0.006 },
  field: {
    weather: 'storm',
    allowed: ['clear', 'rain', 'storm', 'fog'],
    stormAction: 'stormBolt',
    patches: [
      { id: 'conductorW', kind: 'exposed', x0: 12, x1: 17, z0: 16, z1: 18, floorY: 0 },
      { id: 'conductorE', kind: 'exposed', x0: 27, x1: 32, z0: 16, z1: 18, floorY: 0 },
      { id: 'conductorN', kind: 'exposed', x0: 19, x1: 25, z0: 5, z1: 7.5, floorY: 2 },
      { id: 'conductorS', kind: 'exposed', x0: 19, x1: 25, z0: 26.5, z1: 29, floorY: 2 },
    ],
    anchors: [
      { id: 'rod1', at: v(14.25, 0, 17.25) },
      { id: 'rod2', at: v(22.25, 0, 17.25) },
      { id: 'rod3', at: v(29.75, 0, 17.25) },
      { id: 'rodN', at: v(22.25, 2, 7.25) },
      { id: 'rodS', at: v(22.25, 2, 27.25) },
    ],
    devices: [
      { kind: 'relay', prop: 'relayNW', exit: gates.relaySE },
      { kind: 'relay', prop: 'relaySE', exit: gates.relayNW },
      { kind: 'relay', prop: 'relaySW', exit: gates.relayNE },
      { kind: 'relay', prop: 'relayNE', exit: gates.relaySW },
    ],
    lair: {
      ownerTemplate: 'stormTempestGiant',
      patterns: [
        { id: 'meridianStrike', action: 'meridianStrike', anchors: ['rod1', 'rod2', 'rod3'] },
        { id: 'poles', action: 'poles', anchors: ['rodN', 'rodS'] },
      ],
    },
  },
};
