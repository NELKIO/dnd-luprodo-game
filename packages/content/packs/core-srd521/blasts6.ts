import type {
  ActionDef,
  Condition,
  Effect,
  FeatureDef,
  ReactionDef,
  ResourceDef,
  SpellInfo,
  StatusDef,
} from '@luprodo/rules';
import { A, SLOT } from './shared';

const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const friendly: Condition = {
  any: [
    { p: 'relation', a: 'self', b: 'target', is: 'ally' },
    { p: 'relation', a: 'self', b: 'target', is: 'self' },
  ],
};
const minute = { minutes: 1 };
const spell = (
  school: string,
  components: SpellInfo['components'],
  duration: SpellInfo['duration'] = 'instant',
  extra: Partial<Pick<SpellInfo, 'concentration' | 'upcast'>> = {},
): SpellInfo => ({ level: 6, school, components, duration, ...extra });
const cast = { economy: 'action', costs: SLOT } as const;
const save = (ability: 'dex' | 'con') => ({ kind: 'save', ability, dc: { spellSave: 'self' } }) as const;
const beamArea = { type: 'area', shape: 'line', origin: 'self', size: { ft: 60 }, width: { ft: 5 } } as const;
const beamFail: Effect[] = [
  { e: 'damage', type: 'radiant', amount: { dice: '6d8' } },
  { e: 'applyStatus', status: 'sunbeamBlindness', duration: { until: 'startOfTurn', whose: 'self', which: 'next' } },
];

export const blastFeatures: FeatureDef[] = [A.feature('relentlessRage', { origin: 'class' })];

export const blastResources: ResourceDef[] = [
  A.resource('legendaryResistance', { max: 2, recharge: 'longRest', ui: { panel: true } }),
];

// Prompt metadata only (names/icons for save-rescue prompts); do not grant as ordinary reactions.
export const blastReactions: ReactionDef[] = [
  A.reaction('indomitable', {
    icon: 'indomitable',
    window: 'afterRoll',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [{ res: 'indomitable', amount: 1 }],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', reroll: 'all', keep: 'new' }],
  }),
  A.reaction('legendaryResistance', {
    icon: 'legendary-resistance',
    window: 'afterRoll',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [{ res: 'legendaryResistance', amount: 1 }],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', setD20: 20 }],
  }),
];

export const blastStatuses: StatusDef[] = [
  A.status('disintegrated', { icon: 'disintegrate' }),
  A.status('harmReduction', { icon: 'harm', stacking: { policy: 'stackInstances' } }),
  A.status('sunbeamBlindness', { icon: 'sunbeam', groups: ['magical'], implies: ['blinded'] }),
];

export const blastActions: ActionDef[] = [
  A.action('chainLightning', {
    ...cast,
    icon: 'chain-lightning',
    tags: ['spell', 'harmful'],
    targeting: { type: 'creature', range: { ft: 120 }, count: 4, distinct: true, filter: enemy },
    resolution: save('dex'),
    outcomes: {
      onSaveFail: [{ e: 'damage', type: 'lightning', amount: { dice: '10d8' } }],
      onSaveSuccess: 'half',
    },
    spell: spell('evocation', ['V', 'S', 'M'], 'instant', { upcast: { perSlotAbove: { targets: 1 } } }),
  }),
  A.action('disintegrate', {
    ...cast,
    icon: 'disintegrate',
    tags: ['spell', 'harmful'],
    targeting: { type: 'creature', range: { ft: 60 }, filter: enemy },
    resolution: save('dex'),
    outcomes: {
      onSaveFail: [{ e: 'damage', type: 'force', amount: { sum: [{ dice: '10d6' }, 40] } }],
      onSaveSuccess: [],
    },
    spell: spell('transmutation', ['V', 'S', 'M'], 'instant', { upcast: { perSlotAbove: { damageDice: '3d6' } } }),
  }),
  A.action('heal', {
    ...cast,
    icon: 'heal',
    tags: ['spell'],
    targeting: { type: 'creature', range: { ft: 60 }, filter: friendly },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'heal', amount: 70 },
        { e: 'removeStatus', status: 'blinded' },
        { e: 'removeStatus', status: 'deafened' },
        { e: 'removeStatus', status: 'poisoned' },
      ],
    },
    spell: spell('abjuration', ['V', 'S'], 'instant', { upcast: { perSlotAbove: { damageDice: '10' } } }),
  }),
  A.action('harm', {
    ...cast,
    icon: 'harm',
    tags: ['spell', 'harmful'],
    targeting: { type: 'creature', range: { ft: 60 }, filter: enemy },
    resolution: save('con'),
    outcomes: {
      onSaveFail: [{ e: 'damage', type: 'necrotic', amount: { dice: '14d6' } }],
      onSaveSuccess: 'half',
    },
    spell: spell('necromancy', ['V', 'S']),
  }),
  A.action('circleOfDeath', {
    ...cast,
    icon: 'circle-of-death',
    tags: ['spell', 'harmful'],
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 120 }, size: { ft: 60 } },
    resolution: save('con'),
    outcomes: {
      onSaveFail: [{ e: 'damage', type: 'necrotic', amount: { dice: '8d8' } }],
      onSaveSuccess: 'half',
    },
    spell: spell('necromancy', ['V', 'S', 'M'], 'instant', { upcast: { perSlotAbove: { damageDice: '2d8' } } }),
  }),
  A.action('sunbeam', {
    ...cast,
    icon: 'sunbeam',
    tags: ['spell', 'harmful'],
    targeting: beamArea,
    resolution: save('con'),
    outcomes: {
      once: [{ e: 'grantAction', action: 'sunbeamRepeat', to: 'self', until: 'concentration' }],
      onSaveFail: beamFail,
      onSaveSuccess: 'half',
    },
    spell: spell('evocation', ['V', 'S', 'M'], minute, { concentration: true }),
  }),
  A.action('sunbeamRepeat', {
    icon: 'sunbeam',
    tags: ['harmful'],
    economy: 'action',
    requires: { p: 'isConcentrating', who: 'self', actions: ['sunbeam'] },
    targeting: beamArea,
    resolution: save('con'),
    outcomes: {
      onSaveFail: beamFail,
      onSaveSuccess: 'half',
    },
  }),
];
