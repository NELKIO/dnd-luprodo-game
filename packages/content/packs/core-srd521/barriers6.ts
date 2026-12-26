import type { ActionDef, Effect, ValueExpr } from '@luprodo/rules';
import { A, SLOT } from './shared';

const minute = { minutes: 1 };
const ten = { minutes: 10 };
const save = (ability: 'dex' | 'con', type: 'cold' | 'force', amount: ValueExpr): Effect[] => [
  {
    e: 'save',
    who: 'target',
    ability,
    dc: { spellSave: 'self' },
    onFail: [{ e: 'damage', type, amount }],
    onSuccess: [{ e: 'damage', type, amount: { half: amount } }],
  },
];
const blades = save('dex', 'force', { dice: '6d10' });

export const barrierTables = [
  A.table(
    'iceWallDice',
    Array.from({ length: 4 }, (_, i) => ({ at: 6 + i, value: `${10 + 2 * i}d6` })),
  ),
  A.table(
    'frigidAirDice',
    Array.from({ length: 4 }, (_, i) => ({ at: 6 + i, value: `${5 + i}d6` })),
  ),
];

export const barrierHazards = [
  A.hazard('globeOfInvulnerability', { layer: 'cloud', duration: minute }),
  A.hazard('bladeBarrier', {
    layer: 'cloud',
    duration: ten,
    difficultTerrain: true,
    oncePerTurn: true,
    onEnter: blades,
    onTurnEnd: blades,
  }),
  A.hazard('wallOfIce', {
    layer: 'ground',
    duration: ten,
    blocksSight: true,
    blocksMovement: true,
    blocksProjectiles: true,
    oncePerTurn: true,
    onEnter: save('dex', 'cold', { table: 'iceWallDice', by: 'slotLevel' }),
  }),
  A.hazard('frigidAir', {
    layer: 'cloud',
    duration: ten,
    oncePerTurn: true,
    onEnter: save('con', 'cold', { table: 'frigidAirDice', by: 'slotLevel' }),
  }),
  A.hazard('arcaneGate', { layer: 'cloud', duration: ten, blocksSight: true }),
  A.hazard('bonesOfTheEarth', {
    layer: 'ground',
    blocksSight: true,
    blocksMovement: true,
    blocksProjectiles: true,
  }),
  A.hazard('earthRubble', { layer: 'ground', difficultTerrain: true }),
];

export const barrierProps = [
  A.prop('icePanel', { breakable: { ac: 12, hp: 30 } }),
  A.prop('earthPillar', { breakable: { ac: 5, hp: 30 } }),
  A.prop('forcePanel'),
];

export const barrierStatuses = [
  A.status('pillarPinned', {
    icon: 'bones-of-the-earth',
    implies: ['restrained'],
    modifiers: [{ m: 'grant', actions: ['escapePillar'] }],
  }),
];

const common = { economy: 'action', costs: SLOT, resolution: { kind: 'auto' } } as const;
const wall = (hazard: 'wallOfIce' | 'bladeBarrier', ring = false): ActionDef['outcomes'] => ({
  once: [
    {
      e: 'hazard',
      op: 'create',
      at: 'point',
      hazard,
      duration: ten,
      shape: ring ? 'ring' : 'line',
      radius: { ft: ring ? (hazard === 'wallOfIce' ? 10 : 30) : 100 },
      width: { ft: hazard === 'wallOfIce' ? 1 : 5 },
      triggerOnCreate: true,
    },
  ],
});

export const barrierActions = [
  A.action('globeOfInvulnerability', {
    ...common,
    icon: 'globe-of-invulnerability',
    tags: ['spell'],
    targeting: { type: 'self' },
    outcomes: {
      once: [
        {
          e: 'hazard',
          op: 'create',
          at: 'self',
          hazard: 'globeOfInvulnerability',
          radius: { ft: 10 },
          duration: minute,
        },
      ],
    },
    spell: { level: 6, school: 'abjuration', components: ['V', 'S', 'M'], duration: minute, concentration: true },
  }),
  ...(['bladeBarrier', 'wallOfIce'] as const).map((id) =>
    A.action(id, {
      ...common,
      icon: id === 'bladeBarrier' ? 'blade-barrier' : 'wall-of-ice',
      tags: ['spell', 'harmful'],
      targeting: { type: 'point', range: { ft: id === 'bladeBarrier' ? 90 : 120 } },
      outcomes: wall(id),
      variants: [A.variant(id, 'line', {}), A.variant(id, 'ring', { outcomes: wall(id, true) })],
      spell: {
        level: 6,
        school: 'evocation',
        components: id === 'bladeBarrier' ? ['V', 'S'] : ['V', 'S', 'M'],
        duration: ten,
        concentration: true,
        ...(id === 'wallOfIce' ? { upcast: { perSlotAbove: { damageDice: '2d6' } } } : {}),
      },
    }),
  ),
  A.action('arcaneGate', {
    ...common,
    icon: 'arcane-gate',
    tags: ['spell'],
    targeting: { type: 'point', range: { ft: 500 } },
    outcomes: {
      once: [{ e: 'hazard', op: 'create', at: 'point', hazard: 'arcaneGate', radius: { ft: 5 }, duration: ten }],
    },
    spell: { level: 6, school: 'conjuration', components: ['V', 'S'], duration: ten, concentration: true },
  }),
  A.action('bonesOfTheEarth', {
    ...common,
    icon: 'bones-of-the-earth',
    tags: ['spell', 'harmful'],
    targeting: { type: 'point', range: { ft: 120 } },
    outcomes: {
      once: [{ e: 'hazard', op: 'create', at: 'point', hazard: 'bonesOfTheEarth', radius: { m: 0.75 } }],
    },
    spell: {
      level: 6,
      school: 'transmutation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { targets: 2 } },
    },
  }),
  A.action('escapePillar', {
    icon: 'bones-of-the-earth',
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'abilityCheck', ability: 'str', skill: 'athletics', dc: 17 },
    outcomes: { onCheckSuccess: [{ e: 'removeStatus', from: 'self', status: 'pillarPinned' }] },
    variants: [
      A.variant('escapePillar', 'athletics', {}),
      A.variant('escapePillar', 'acrobatics', {
        resolution: { kind: 'abilityCheck', ability: 'dex', skill: 'acrobatics', dc: 17 },
      }),
    ],
  }),
];
