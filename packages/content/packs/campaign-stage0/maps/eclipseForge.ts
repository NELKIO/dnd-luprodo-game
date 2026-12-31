import type { MapBrush, MapDef, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const east = Math.PI / 2;
const brushes: MapBrush[] = [
  { id: 'floor', kind: 'floor', min: v(0, -0.5, 0), max: v(40, 0, 32), material: 'forge_basalt' },
  { id: 'anvil', kind: 'platform', min: v(30, 0, 10), max: v(40, 1, 22), material: 'forge_iron' },
  { id: 'descent', kind: 'stairs', min: v(27, 0, 10), max: v(30, 1, 22), rotY: 90, material: 'forge_steps' },
];
// The crucibles are sealed. Their glow is scenery, not traversable damage terrain.
for (const [side, rim, screen] of [
  ['N', 0, 11],
  ['S', 30, 20],
] as const) {
  brushes.push({
    id: `crucible${side}`,
    kind: 'wall',
    min: v(9, 0, rim),
    max: v(31, 0.9, rim + 2),
    material: 'forge_crucible',
  });
  for (const x of [11, 18, 24]) {
    brushes.push({
      id: `guard${side}_${x}`,
      kind: 'wall',
      min: v(x, 0, screen),
      max: v(x + 2, 1, screen + 1),
      material: 'forge_iron',
      tags: ['parapet'],
    });
  }
}
export const eclipseForge: MapDef = {
  id: 'eclipseForge',
  name: 'content.campaign-stage0.map.eclipseForge.name',
  size: { w: 40, d: 32 },
  cell: 0.5,
  ceilingY: 9,
  brushes,
  props: [
    {
      id: 'throne',
      kind: 'throne',
      pos: v(37, 1, 16),
      rotY: -east,
      blocks: { min: v(-1.5, 0, -1), max: v(1.5, 2.5, 1) },
    },
    { id: 'quenchN', kind: 'quench', pos: v(16.25, 0, 7.25), rotY: 0, interact: ['use'] },
    { id: 'quenchS', kind: 'quench', pos: v(23.25, 0, 24.25), rotY: Math.PI, interact: ['use'] },
  ],
  spawns: [
    { id: 'teamA_1', entityTemplate: 'kairen', pos: v(5.25, 0, 16.25), facing: east, faction: 'party' },
    { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(5.75, 0, 8.25), facing: east, faction: 'party' },
    { id: 'teamA_3', entityTemplate: 'tamir', pos: v(5.75, 0, 23.75), facing: east, faction: 'party' },
    { id: 'teamA_4', entityTemplate: 'pim', pos: v(2.75, 0, 13.75), facing: east, faction: 'party' },
    {
      id: 'teamB_1',
      entityTemplate: 'imperialEclipseEmperor',
      pos: v(33.25, 1, 16.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    { id: 'teamB_2', entityTemplate: 'titanIronGolem', pos: v(25.25, 0, 16.25), facing: -east, faction: 'hostile' },
    {
      id: 'teamB_3',
      entityTemplate: 'archmageOfEclipse',
      pos: v(34.25, 0, 7.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_4',
      entityTemplate: 'royalGuard',
      pos: v(34.25, 0, 24.75),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_5',
      entityTemplate: 'goblinArcher',
      pos: v(31.75, 1, 12.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_6',
      entityTemplate: 'skeletonArcher',
      pos: v(31.75, 1, 19.75),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
  ],
  zones: [],
  lighting: { timeOfDay: 'dusk', mood: 'indoor-forge', sunDir: v(-0.2, 0.95, 0.35), fog: 0.007 },
  field: {
    weather: 'eclipse',
    allowed: ['clear', 'eclipse', 'sakura', 'fog'],
    patches: [
      { id: 'lensW', kind: 'light', x0: 13, x1: 17, z0: 5, z1: 27, floorY: 0 },
      { id: 'lensE', kind: 'light', x0: 23, x1: 27, z0: 5, z1: 27, floorY: 0 },
      { id: 'petalsN', kind: 'petals', x0: 13, x1: 17, z0: 6, z1: 10, floorY: 0 },
      { id: 'petalsS', kind: 'petals', x0: 23, x1: 27, z0: 22, z1: 26, floorY: 0 },
    ],
    anchors: [
      { id: 'forgeN', at: v(20.25, 0, 9.25) },
      { id: 'forgeS', at: v(20.25, 0, 22.75) },
      { id: 'brandW', at: v(15.25, 0, 16.25) },
      { id: 'brandE', at: v(25.25, 0, 16.25) },
    ],
    devices: [
      { kind: 'quench', prop: 'quenchN', anchor: 'forgeN' },
      { kind: 'quench', prop: 'quenchS', anchor: 'forgeS' },
    ],
    lair: {
      ownerTemplate: 'imperialEclipseEmperor',
      patterns: [
        { id: 'blackBrand', action: 'blackBrand', anchors: ['brandW', 'brandE'] },
        { id: 'whiteTemper', action: 'whiteTemper', anchors: ['forgeN', 'forgeS'] },
      ],
    },
  },
};
