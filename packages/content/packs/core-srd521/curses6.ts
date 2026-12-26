import type {
  ActionDef,
  ActionOutcomes,
  Condition,
  Effect,
  FeatureDef,
  HazardDef,
  Modifier,
  ResourceDef,
  SpellInfo,
  StatusDef,
} from '@luprodo/rules';
import { A, SLOT } from './shared';

// Neither grants nor the cauldron's finite doses require permanent character resources.
export const curseFeatures: FeatureDef[] = [];
export const curseResources: ResourceDef[] = [];
export const curseHazards: HazardDef[] = [];

const minute = { minutes: 1 };
const hour = { hours: 1 };
const longRest = { untilRest: 'long' } as const;
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const friendly: Condition = {
  any: [
    { p: 'relation', a: 'self', b: 'target', is: 'ally' },
    { p: 'relation', a: 'self', b: 'target', is: 'self' },
  ],
};
const visible: Condition = { p: 'canSee', who: 'self', target: 'target' };
const auto = { kind: 'auto' } as const;
const save = (ability: 'wis' | 'int' | 'con') => ({ kind: 'save', ability, dc: { spellSave: 'self' } }) as const;
const target = (ft: number, filter: Condition = enemy, count = 1): ActionDef['targeting'] => ({
  type: 'creature',
  range: { ft },
  filter,
  count,
  distinct: true,
});
const touch = { type: 'creature', range: 'touch', filter: friendly } as const;
const spell = (
  school: string,
  components: SpellInfo['components'],
  duration: SpellInfo['duration'] = minute,
  concentration = true,
): SpellInfo => ({ level: 6, school, components, duration, ...(concentration ? { concentration: true } : {}) });
const cast = { economy: 'action', costs: SLOT } as const;
const status = (id: string, duration: SpellInfo['duration'] = 'concentration'): Effect => ({
  e: 'applyStatus',
  status: id,
  duration,
});
const against: Modifier = { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'advantage' };
const poorAttack: Modifier = { m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' };
const stop: Modifier = { m: 'speed', set: 0 };
const submit: Modifier[] = [
  { m: 'block', what: 'actions' },
  { m: 'block', what: 'bonusActions' },
  { m: 'block', what: 'reactions' },
];
const dancing: Modifier[] = [
  stop,
  poorAttack,
  against,
  { m: 'rollMode', on: { roll: 'save', ability: 'dex' }, mode: 'disadvantage' },
];
const wake = [{ event: 'damageTaken' as const }];

const gazeModes = { asleep: 'eyebiteAsleep', panicked: 'eyebitePanicked', sickened: 'eyebiteSickened' };
function gaze(id: 'eyebite' | 'eyebiteRepeat'): ActionDef {
  const initial = id === 'eyebite';
  const outcomes = (condition: string): ActionOutcomes => ({
    ...(initial
      ? {
          once: [
            { e: 'applyStatus', to: 'self', status: 'eyebite', duration: 'concentration' },
            { e: 'grantAction', action: 'eyebiteRepeat', until: 'concentration' },
          ],
        }
      : {}),
    onSaveFail: [status(condition)],
    onSaveSuccess: [status('eyebiteResisted')],
  });
  return A.action(id, {
    icon: 'eyebite',
    economy: 'action',
    tags: initial ? ['spell', 'harmful'] : ['harmful'],
    ...(initial
      ? { costs: SLOT, spell: spell('necromancy', ['V', 'S']) }
      : { requires: { p: 'isConcentrating' as const, who: 'self' as const, actions: ['eyebite'] } }),
    targeting: target(
      60,
      initial
        ? { all: [enemy, visible] }
        : {
            all: [enemy, visible, { not: { p: 'hasStatus', who: 'target', status: 'eyebiteResisted', from: 'self' } }],
          },
    ),
    resolution: save('wis'),
    outcomes: outcomes(gazeModes.asleep),
    variants: Object.entries(gazeModes).map(([choice, condition]) =>
      A.variant(id, choice, { outcomes: outcomes(condition) }),
    ),
  });
}
const orders = { retreat: 'suggestRetreat', drop: 'suggestDrop', freeze: 'suggestFreeze' };
const suggest = (condition: string): ActionOutcomes => ({ onSaveFail: [status(condition, { hours: 24 })] });
const healingPotion: Effect = { e: 'heal', amount: { sum: [{ dice: '4d4' }, 4] } };
const potions: Record<string, Effect> = {
  healing: healingPotion,
  strength: status('cauldronStrength', hour),
  fire: status('cauldronFire', hour),
  cold: status('cauldronCold', hour),
  lightning: status('cauldronLightning', hour),
};
function brew(id: 'tashaBubblingCauldron' | 'drawCauldron'): ActionDef {
  const initial = id === 'tashaBubblingCauldron';
  const outcomes = (dose: Effect): ActionOutcomes => ({
    once: initial
      ? [
          { e: 'applyStatus', status: 'tashaBubblingCauldron', to: 'self', duration: { minutes: 10 } },
          { e: 'applyStatus', status: 'cauldronDose', to: 'self', duration: 'instant' },
        ]
      : [{ e: 'applyStatus', status: 'cauldronDose', to: 'self', duration: 'instant' }],
    always: [dose],
  });
  return A.action(id, {
    icon: 'bubbling-cauldron',
    targeting: touch,
    resolution: auto,
    ...(initial
      ? { ...cast, spell: spell('conjuration', ['V', 'S', 'M'], { minutes: 10 }, false) }
      : {
          economy: 'bonus' as const,
          requires: { p: 'hasStatus' as const, who: 'self' as const, status: 'tashaBubblingCauldron' },
        }),
    tags: initial ? ['spell'] : ['item'],
    outcomes: outcomes(healingPotion),
    variants: Object.entries(potions).map(([choice, dose]) => A.variant(id, choice, { outcomes: outcomes(dose) })),
  });
}
const feastEffects = (to?: 'self'): Effect[] => [
  { e: 'removeStatus', from: to ?? 'target', status: 'poisoned' },
  { e: 'removeStatus', from: to ?? 'target', status: 'frightened' },
  { e: 'applyStatus', ...(to ? { to } : {}), status: 'heroesFeast', duration: longRest },
];
const teleport: Effect = { e: 'move', kind: 'teleport', who: 'target', d: { ft: 120 } };
const scatterFoes: Partial<ActionDef> = {
  targeting: target(30, enemy, 5),
  resolution: save('wis'),
  tags: ['spell', 'harmful'],
  outcomes: { onSaveFail: [teleport] },
};
const psychic: Effect = { e: 'damage', type: 'psychic', amount: { dice: '5d10' } };
export const curseActions: ActionDef[] = [
  gaze('eyebite'),
  gaze('eyebiteRepeat'),
  A.action('fleshToStone', {
    ...cast,
    icon: 'flesh-to-stone',
    tags: ['spell', 'harmful'],
    targeting: target(60),
    resolution: save('con'),
    spell: spell('transmutation', ['V', 'S', 'M']),
    outcomes: { onSaveFail: [status('fleshToStone')] },
  }),
  A.action('ottoIrresistibleDance', {
    ...cast,
    icon: 'otto-irresistible-dance',
    tags: ['spell', 'harmful'],
    targeting: target(30),
    resolution: save('wis'),
    spell: spell('enchantment', ['V']),
    outcomes: {
      onSaveFail: [status('ottoIrresistibleDance')],
      onSaveSuccess: [status('ottoBriefDance', { rounds: 1 })],
    },
  }),
  A.action('resistDance', {
    icon: 'otto-irresistible-dance',
    economy: 'action',
    tags: [],
    targeting: { type: 'self' },
    resolution: auto,
    requires: { p: 'hasStatus', who: 'self', status: 'ottoIrresistibleDance' },
    outcomes: { always: [{ e: 'applyStatus', status: 'danceAttempt', duration: 'instant' }] },
  }),
  A.action('mentalPrison', {
    ...cast,
    icon: 'mental-prison',
    tags: ['spell', 'harmful'],
    targeting: target(60),
    resolution: save('int'),
    spell: spell('illusion', ['S']),
    outcomes: { onSaveFail: [psychic, status('mentalPrison')], onSaveSuccess: [psychic] },
  }),
  A.action('breachPrison', {
    icon: 'mental-prison',
    economy: 'action',
    tags: [],
    targeting: { type: 'self' },
    resolution: auto,
    requires: { p: 'hasStatus', who: 'self', status: 'mentalPrison' },
    outcomes: { always: [{ e: 'applyStatus', status: 'prisonBreach', duration: 'instant' }] },
  }),
  A.action('massSuggestion', {
    ...cast,
    icon: 'mass-suggestion',
    tags: ['spell', 'harmful'],
    targeting: target(60, { all: [enemy, { not: { p: 'hasCondition', who: 'target', condition: 'deafened' } }] }, 12),
    resolution: save('wis'),
    spell: spell('enchantment', ['V', 'M'], { hours: 24 }, false),
    outcomes: suggest(orders.retreat),
    variants: Object.entries(orders).map(([id, condition]) =>
      A.variant('massSuggestion', id, { outcomes: suggest(condition) }),
    ),
  }),
  A.action('trueSeeing', {
    ...cast,
    icon: 'true-seeing',
    tags: ['spell'],
    targeting: touch,
    resolution: auto,
    spell: spell('divination', ['V', 'S', 'M'], hour, false),
    outcomes: { always: [status('trueSeeing', hour)] },
  }),
  A.action('heroesFeast', {
    ...cast,
    icon: 'heroes-feast',
    tags: ['spell'],
    limits: { per: 'longRest', count: 1 },
    targeting: { type: 'area', shape: 'emanation', origin: 'self', size: { ft: 30 }, filter: friendly },
    resolution: auto,
    spell: spell('conjuration', ['V', 'S', 'M'], 'instant', false),
    outcomes: { once: feastEffects('self'), always: feastEffects() },
  }),
  brew('tashaBubblingCauldron'),
  brew('drawCauldron'),
  A.action('scatter', {
    ...cast,
    icon: 'scatter',
    tags: ['spell', 'harmful'],
    targeting: target(30, enemy, 5),
    resolution: save('wis'),
    spell: spell('conjuration', ['V'], 'instant', false),
    outcomes: { onSaveFail: [teleport] },
    variants: [
      A.variant('scatter', 'disperse', scatterFoes),
      A.variant('scatter', 'regroup', {
        tags: ['spell'],
        targeting: target(30, { p: 'relation', a: 'self', b: 'target', is: 'ally' }, 5),
        resolution: auto,
        outcomes: { always: [teleport] },
      }),
    ],
  }),
];

export const curseStatuses: StatusDef[] = [
  A.status('eyebite', { icon: 'eyebite', groups: ['magical'] }),
  A.status('eyebiteResisted', { icon: 'eyebite', visibility: { portrait: false, overhead: false } }),
  A.status('eyebiteAsleep', { icon: 'eyebite', groups: ['magical', 'sleep'], implies: ['unconscious'], endsOn: wake }),
  A.status('eyebitePanicked', {
    icon: 'eyebite',
    groups: ['magical', 'fear'],
    implies: ['frightened'],
    modifiers: submit,
  }),
  A.status('eyebiteSickened', {
    icon: 'eyebite',
    groups: ['magical'],
    modifiers: [poorAttack, { m: 'rollMode', on: { roll: 'check', ability: 'all' }, mode: 'disadvantage' }],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' } }],
  }),
  A.status('fleshToStone', {
    icon: 'flesh-to-stone',
    groups: ['magical'],
    implies: ['restrained'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'con', dc: { spellSave: 'source' } }],
  }),
  A.status('turnedToStone', { icon: 'flesh-to-stone', groups: ['magical'], implies: ['petrified'] }),
  A.status('ottoIrresistibleDance', {
    icon: 'otto-irresistible-dance',
    groups: ['magical', 'charm'],
    implies: ['charmed'],
    modifiers: [...dancing, { m: 'grant', actions: ['resistDance'] }],
  }),
  A.status('ottoBriefDance', {
    icon: 'otto-irresistible-dance',
    groups: ['magical', 'charm'],
    implies: ['charmed'],
    modifiers: dancing,
  }),
  A.status('danceAttempt', {
    icon: 'otto-irresistible-dance',
    visibility: { portrait: false, overhead: false, log: false },
  }),
  A.status('mentalPrison', {
    icon: 'mental-prison',
    groups: ['magical', 'illusion'],
    implies: ['restrained', 'blinded', 'deafened'],
    modifiers: [{ m: 'grant', actions: ['breachPrison'] }],
  }),
  A.status('prisonBreach', { icon: 'mental-prison', visibility: { portrait: false, overhead: false, log: false } }),
  ...Object.values(orders).map((id) =>
    A.status(id, {
      icon: 'mass-suggestion',
      groups: ['magical', 'charm'],
      implies: ['charmed'],
      modifiers: id === 'suggestFreeze' ? [...submit, stop] : submit,
      endsOn: wake,
      stacking: { policy: 'replace', key: 'massSuggestion' },
    }),
  ),
  A.status('trueSeeing', {
    icon: 'true-seeing',
    groups: ['magical'],
    modifiers: [{ m: 'sense', sense: 'truesight', range: { ft: 120 } }],
    stacking: { policy: 'refresh' },
  }),
  A.status('heroesFeast', {
    icon: 'heroes-feast',
    stacking: { policy: 'ignore' },
    modifiers: [
      { m: 'resistance', level: 'immune', types: ['poison'] },
      { m: 'conditionImmunity', conditions: ['poisoned', 'frightened'] },
      { m: 'rollMode', on: { roll: 'save', ability: 'wis' }, mode: 'advantage' },
    ],
  }),
  A.status('tashaBubblingCauldron', {
    icon: 'bubbling-cauldron',
    groups: ['magical'],
    modifiers: [{ m: 'grant', actions: ['drawCauldron'] }],
    stacking: { policy: 'replace' },
  }),
  A.status('cauldronDose', {
    icon: 'bubbling-cauldron',
    visibility: { portrait: false, overhead: false, log: false },
  }),
  A.status('cauldronStrength', {
    icon: 'bubbling-cauldron',
    modifiers: [{ m: 'ability', ability: 'str', setMin: 21 }],
  }),
  ...(['fire', 'cold', 'lightning'] as const).map((type) =>
    A.status(`cauldron${type[0]?.toUpperCase()}${type.slice(1)}`, {
      icon: 'bubbling-cauldron',
      modifiers: [{ m: 'resistance', level: 'resist', types: [type] }],
    }),
  ),
];
