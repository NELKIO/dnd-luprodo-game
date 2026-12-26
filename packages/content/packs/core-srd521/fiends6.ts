import type { ActionDef, CreatureTemplate, FeatureDef, HazardDef, StatusDef } from '@luprodo/rules';
import { abilities } from '../../src/pack';
import { A, END_OF_MY_TURN, SLOT } from './shared';

const TEN_MINUTES = { minutes: 10 };
const ONE_HOUR = { hours: 1 };

const FIEND_BASE_SCALING = {
  baseSlotLevel: 6,
  hpPerSlotAbove: 15,
  acPerSlotAbove: 1,
  multiattackHalfSlotLevel: true,
} as const;

const FIEND_COMMON_ACTIONS = ['dash', 'disengage', 'help', 'escapeGrapple'] as const;

export const fiendFeatures: FeatureDef[] = [
  A.feature('fiendFireResist', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['fire'], level: 'resist' }],
  }),
  A.feature('fiendMagicResistance', {
    origin: 'monster',
    modifiers: [
      { m: 'rollMode', on: { roll: 'save', ability: 'all' }, mode: 'advantage', when: { p: 'action', isSpell: true } },
    ],
  }),
  A.feature('fiendDevilsSight', {
    origin: 'monster',
    modifiers: [{ m: 'tag', tags: ['devilsSight'] }],
  }),
  A.feature('fiendWingedFlight', {
    origin: 'monster',
    modifiers: [{ m: 'tag', tags: ['flying'] }],
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        if: { not: { p: 'hasStatus', who: 'self', status: 'fiendAirborne' } },
        do: [{ e: 'applyStatus', to: 'self', status: 'fiendAirborne', duration: 'permanent' }],
      },
    ],
  }),
  A.feature('fiendDeathThroes', {
    origin: 'monster',
  }),
];

export const fiendStatuses: StatusDef[] = [
  A.status('fiendAirborne', {
    icon: 'fiendish-spirit',
    modifiers: [{ m: 'tag', tags: ['flying'] }],
    visibility: { portrait: true, overhead: false, log: false },
  }),
  A.status('conjureFeyFrightened', {
    icon: 'conjure-fey',
    groups: ['fear', 'magical'],
    implies: ['frightened'],
    stacking: { policy: 'replace' },
  }),
];

export const fiendHazards: HazardDef[] = [
  A.hazard('conjureFey', {
    layer: 'cloud',
    duration: TEN_MINUTES,
  }),
];

function fiendTemplate(
  id: 'fiendishSpirit' | 'fiendishSpiritDevil' | 'fiendishSpiritYugoloth',
  form: 'demon' | 'devil' | 'yugoloth',
  hp: number,
  speedFt: number,
  darkvisionFt: number,
  features: string[],
  attackAction: 'fiendClaw' | 'fiendFire' | 'fiendSlash',
): CreatureTemplate {
  return A.creature(id, {
    kind: 'monster',
    size: 'large',
    creatureType: 'fiend',
    tags: ['summon', form],
    cr: 0,
    abilities: abilities(13, 16, 15, 10, 10, 16),
    speed: { ft: speedFt },
    ac: { value: 18 },
    hp: { max: hp },
    immunities: ['poison'],
    conditionImmunities: ['poisoned'],
    proficiencies: { saves: [], skills: {}, armor: [], weapons: [] },
    senses: [{ sense: 'darkvision', range: { ft: darkvisionFt } }],
    features,
    summonScaling: { ...FIEND_BASE_SCALING },
    actions: [attackAction, ...FIEND_COMMON_ACTIONS],
    reactions: ['opportunityAttack'],
    modelKey: 'iron-king',
    portrait: 'iron-king',
  });
}

export const fiendCreatures: CreatureTemplate[] = [
  fiendTemplate(
    'fiendishSpirit',
    'demon',
    50,
    40,
    60,
    ['fiendFireResist', 'fiendMagicResistance', 'fiendDeathThroes'],
    'fiendClaw',
  ),
  fiendTemplate(
    'fiendishSpiritDevil',
    'devil',
    40,
    60,
    120,
    ['fiendFireResist', 'fiendMagicResistance', 'fiendDevilsSight', 'fiendWingedFlight'],
    'fiendFire',
  ),
  fiendTemplate(
    'fiendishSpiritYugoloth',
    'yugoloth',
    60,
    40,
    60,
    ['fiendFireResist', 'fiendMagicResistance'],
    'fiendSlash',
  ),
];

export const fiendActions: ActionDef[] = [
  A.action('summonFiend', {
    icon: 'summon-fiend',
    tags: ['spell'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'point', range: { ft: 90 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'summon', controlledBy: 'self', creature: 'fiendishSpirit', duration: ONE_HOUR }],
    },
    variants: [
      A.variant('summonFiend', 'demon', {}),
      A.variant('summonFiend', 'devil', {
        outcomes: {
          once: [{ e: 'summon', controlledBy: 'self', creature: 'fiendishSpiritDevil', duration: ONE_HOUR }],
        },
      }),
      A.variant('summonFiend', 'yugoloth', {
        outcomes: {
          once: [{ e: 'summon', controlledBy: 'self', creature: 'fiendishSpiritYugoloth', duration: ONE_HOUR }],
        },
      }),
    ],
    spell: {
      level: 6,
      school: 'conjuration',
      components: ['V', 'S', 'M'],
      duration: ONE_HOUR,
      concentration: true,
    },
  }),
  A.action('fiendClaw', {
    icon: 'fiend-claw',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          type: 'necrotic',
          amount: { sum: [{ dice: '1d12' }, 3, { slotLevel: true }] },
        },
      ],
    },
  }),
  A.action('fiendFire', {
    icon: 'fiend-fire',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 150 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          type: 'fire',
          amount: { sum: [{ dice: '2d6' }, 3, { slotLevel: true }] },
        },
      ],
    },
    variants: [
      A.variant('fiendFire', 'ranged', {}),
      A.variant('fiendFire', 'melee', {
        targeting: { type: 'creature', range: 'reach' },
        resolution: { kind: 'attack', attack: 'meleeSpell' },
      }),
    ],
  }),
  A.action('fiendSlash', {
    icon: 'fiend-slash',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      once: [{ e: 'grantAction', to: 'self', action: 'fiendTeleport', uses: 1, until: END_OF_MY_TURN }],
      onHit: [
        {
          e: 'damage',
          type: 'slashing',
          amount: { sum: [{ dice: '1d8' }, 3, { slotLevel: true }] },
        },
      ],
    },
  }),
  A.action('fiendTeleport', {
    icon: 'fiendish-spirit',
    tags: ['movement'],
    economy: 'free',
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 }, provokes: false }],
    },
  }),
  A.action('conjureFey', {
    icon: 'conjure-fey',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'point', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [
        {
          e: 'hazard',
          op: 'create',
          hazard: 'conjureFey',
          at: 'point',
          radius: { ft: 5 },
          duration: TEN_MINUTES,
          triggerOnCreate: false,
        },
        { e: 'grantAction', to: 'self', action: 'feyGuardianStrike', until: 'concentration' },
      ],
    },
    spell: {
      level: 6,
      school: 'conjuration',
      components: ['V', 'S'],
      duration: TEN_MINUTES,
      concentration: true,
      upcast: { perSlotAbove: { damageDice: '1d12' } },
    },
  }),
  A.action('feyGuardianStrike', {
    icon: 'fey-guardian-strike',
    tags: ['harmful'],
    economy: 'bonus',
    requires: { p: 'isConcentrating', who: 'self', actions: ['conjureFey'] },
    targeting: { type: 'point', range: { ft: 90 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'hazard', op: 'move', hazard: 'conjureFey', maxDistance: { ft: 30 }, triggerOnEnter: false }],
    },
  }),
];
