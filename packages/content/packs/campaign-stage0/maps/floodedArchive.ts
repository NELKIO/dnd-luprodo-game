import type { MapDef, MapProp, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const east = Math.PI / 2;
const shelves: MapProp[] = [];
// Broken stacks open diagonal shots from the gallery but never obstruct the dry spine.
for (const x of [8, 17, 26, 28]) {
  for (const z of x === 17 || x === 26 ? [6.5, 21.5] : [9, 19]) {
    shelves.push({
      id: `stack_${x}_${z * 2}`,
      kind: 'bookshelf',
      pos: v(x, 0, z),
      rotY: x === 8 || x === 28 ? east : 0,
      blocks: { min: v(-1.5, 0, -0.5), max: v(1.5, 2.2, 0.5) },
    });
  }
}

export const floodedArchive: MapDef = {
  id: 'floodedArchive',
  name: 'content.campaign-stage0.map.floodedArchive.name',
  size: { w: 36, d: 28 },
  cell: 0.5,
  ceilingY: 6,
  brushes: [
    { id: 'folio', kind: 'floor', min: v(0, -0.5, 0), max: v(36, 0, 28), material: 'archive_stone' },
    { id: 'gallery', kind: 'platform', min: v(9, 0, 1), max: v(27, 1.5, 5), material: 'archive_marble' },
    { id: 'gallery_w', kind: 'stairs', min: v(4, 0, 1.5), max: v(9, 1.5, 4.5), rotY: 90, material: 'archive_steps' },
    { id: 'gallery_e', kind: 'stairs', min: v(27, 0, 1.5), max: v(32, 1.5, 4.5), rotY: 270, material: 'archive_steps' },
    ...[9, 17, 25].map((x) => ({
      id: `pier_${x}`,
      kind: 'pillar' as const,
      min: v(x, 0, 24),
      max: v(x + 1, 3, 25),
      material: 'archive_marble',
    })),
  ],
  props: [
    ...shelves,
    { id: 'drainN', kind: 'drain', pos: v(12.25, 0, 5.75), rotY: 0, interact: ['use'] },
    { id: 'drainS', kind: 'drain', pos: v(12.25, 0, 22.25), rotY: Math.PI, interact: ['use'] },
  ],
  spawns: [
    { id: 'teamA_1', entityTemplate: 'kairen', pos: v(5.25, 0, 14.25), facing: east, faction: 'party' },
    { id: 'teamA_2', entityTemplate: 'ilvera', pos: v(4.25, 0, 7.25), facing: east, faction: 'party' },
    { id: 'teamA_3', entityTemplate: 'tamir', pos: v(3.75, 0, 20.75), facing: east, faction: 'party' },
    { id: 'teamA_4', entityTemplate: 'pim', pos: v(2.25, 0, 12.25), facing: east, faction: 'party' },
    {
      id: 'teamB_1',
      entityTemplate: 'youngObsidianDragon',
      pos: v(29.25, 0, 14.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    { id: 'teamB_2', entityTemplate: 'astralDreadKnight', pos: v(25.75, 0, 12.25), facing: -east, faction: 'hostile' },
    {
      id: 'teamB_3',
      entityTemplate: 'royalGuard',
      pos: v(31.75, 0, 20.75),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_4',
      entityTemplate: 'assassin',
      pos: v(31.75, 0, 7.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_5',
      entityTemplate: 'goblinArcher',
      pos: v(24.25, 1.5, 3.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
    {
      id: 'teamB_6',
      entityTemplate: 'skeletonArcher',
      pos: v(29.75, 0, 24.25),
      facing: -east,
      faction: 'hostile',
      hidden: true,
    },
  ],
  zones: [],
  lighting: { timeOfDay: 'dawn', mood: 'indoor-archive', sunDir: v(-0.35, 0.8, 0.45), fog: 0.008 },
  field: {
    weather: 'rain',
    allowed: ['clear', 'rain', 'fog', 'storm'],
    stormAction: 'stormBolt',
    patches: [
      { id: 'N', kind: 'water', x0: 9, x1: 27, z0: 6, z1: 11, floorY: 0, disabledBy: 'drainN' },
      { id: 'S', kind: 'water', x0: 9, x1: 27, z0: 17, z1: 22, floorY: 0, disabledBy: 'drainS' },
      { id: 'roofN', kind: 'exposed', x0: 11, x1: 15, z0: 6, z1: 11, floorY: 0, disabledBy: 'drainN' },
      { id: 'roofS', kind: 'exposed', x0: 20, x1: 24, z0: 17, z1: 22, floorY: 0, disabledBy: 'drainS' },
    ],
    anchors: [
      { id: 'lineN', at: v(13.25, 0, 8.25) },
      { id: 'lineS', at: v(22.25, 0, 19.25) },
      { id: 'spineW', at: v(18.25, 0, 14.25) },
      { id: 'spineE', at: v(25.25, 0, 14.25) },
    ],
    devices: [
      { kind: 'drain', prop: 'drainN', patch: 'N' },
      { kind: 'drain', prop: 'drainS', patch: 'S' },
    ],
    lair: {
      ownerTemplate: 'youngObsidianDragon',
      patterns: [
        { id: 'boilingLine', action: 'boilingLine', anchors: ['lineN', 'lineS'] },
        { id: 'tornBinding', action: 'tornBinding', anchors: ['spineW', 'spineE'] },
      ],
    },
  },
};
