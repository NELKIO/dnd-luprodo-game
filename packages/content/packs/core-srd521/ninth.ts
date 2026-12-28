import {
  type Ability,
  type ActionDef,
  ALL_EXCEPT_FORCE,
  type Condition,
  type DamageType,
  type DurationSpec,
  type Effect,
  type SpellInfo,
  type Targeting,
  wishDuplicateVariant,
} from '@luprodo/rules';
import { abilities } from '../../src/pack';
import { blastActions } from './blasts6';
import { eighthSpells } from './eighth';
import { seventhSpells } from './seventh';
import { A, END_OF_MY_TURN, SLOT, TCE, XGE } from './shared';
import { spells } from './spells';

const minute = { minutes: 1 };
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const friendly: Condition = {
  any: [
    { p: 'relation', a: 'self', b: 'target', is: 'ally' },
    { p: 'relation', a: 'self', b: 'target', is: 'self' },
  ],
};
const target = (m: number, filter: Condition, count = 1): Targeting => ({
  type: 'creature',
  range: { m },
  filter,
  count,
  distinct: true,
});
const sphere = (radius: number, range: number): Extract<Targeting, { type: 'area' }> => ({
  type: 'area',
  origin: 'point',
  shape: 'sphere',
  size: { m: radius },
  range: { m: range },
});
const icon = (id: string) => id.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
const dc = { spellSave: 'self' } as const;
const save = (ability: Ability): ActionDef['resolution'] => ({ kind: 'save', ability, dc });
const damage = (type: DamageType, dice: string): Effect => ({ e: 'damage', type, amount: { dice } });
const apply = (status: string, duration: DurationSpec = 'concentration'): Effect => ({
  e: 'applyStatus',
  status,
  duration,
});
const arcane = ['sorcerer', 'wizard'];
const minds = ['bard', 'sorcerer', 'warlock', 'wizard'];
function spell(
  id: string,
  lists: string[],
  school: string,
  components: SpellInfo['components'],
  targeting: Targeting,
  outcomes: ActionDef['outcomes'],
  options: Pick<ActionDef, 'variants' | 'requires'> & {
    resolution?: ActionDef['resolution'];
    beneficial?: boolean;
    bonus?: boolean;
    concentration?: boolean;
    duration?: DurationSpec;
  } = {},
): ActionDef {
  const author = id === 'psychicScream' ? XGE : id === 'bladeOfDisaster' ? TCE : A;
  return author.action(id, {
    icon: icon(id),
    tags: options.beneficial ? ['spell'] : ['spell', 'harmful'],
    economy: options.bonus ? 'bonus' : 'action',
    costs: SLOT,
    targeting,
    outcomes,
    resolution: options.resolution ?? { kind: 'auto' },
    ...(options.variants ? { variants: options.variants } : {}),
    ...(options.requires ? { requires: options.requires } : {}),
    spell: {
      level: 9,
      lists,
      school,
      components,
      duration: options.duration ?? (options.concentration ? minute : 'instant'),
      ...(options.concentration ? { concentration: true } : {}),
    },
  });
}

// A duplicate borrows resolution, never the original action cost or spell slot.
const copies = new Set([
  'magicMissile',
  'scorchingRay',
  'fireball',
  'haste',
  'chainLightning',
  'disintegrate',
  'heal',
  'fingerOfDeath',
  'fireStorm',
  'sunburst',
  'holyAura',
  'powerWordStun',
  'maze',
]);
const elements = ['acid', 'cold', 'fire', 'lightning', 'thunder'] as const;
const party: Targeting = { type: 'area', origin: 'self', shape: 'emanation', size: { m: 18 }, filter: friendly };
const wishes = [
  A.variant('wish', 'restore', {}),
  ...[...spells, ...blastActions, ...seventhSpells, ...eighthSpells]
    .filter(({ id }) => copies.has(id))
    .map((s) => wishDuplicateVariant(s)),
  ...elements.map((type) => {
    const status = `wishResist_${type}`;
    // Ordinary self-originating areas omit the caster, unlike partyRestoration.
    return A.variant('wish', status, {
      requires: { p: 'inCombat', who: 'self' },
      outcomes: {
        once: [{ e: 'applyStatus', to: 'self', status, duration: 'permanent' }],
        always: [apply(status, 'permanent')],
      },
    });
  }),
];

// Combat profiles from the SRD bestiary. resolveBeastForm uses speedFt internally;
// provide every stat and an explicit attack rather than inheriting the default ape.
const forms = [
  {
    form: 'fireGiant',
    cr: 9,
    tempHp: 162,
    ac: 18,
    speedFt: 30,
    ...abilities(25, 9, 23, 10, 14, 13),
    multiattack: 2,
    action: 'flameSword',
    dice: '4d6',
    element: 'fire',
    extra: '3d6',
  },
  {
    form: 'stormGiant',
    cr: 13,
    tempHp: 230,
    ac: 16,
    speedFt: 50,
    ...abilities(29, 14, 20, 16, 20, 18),
    multiattack: 2,
    action: 'stormSword',
    dice: '4d6',
    element: 'lightning',
    extra: '3d8',
  },
  {
    form: 'adultRedDragon',
    cr: 17,
    tempHp: 256,
    ac: 19,
    speedFt: 40,
    ...abilities(27, 10, 25, 16, 13, 23),
    multiattack: 3,
    action: 'dragonRend',
    dice: '1d10',
    element: 'fire',
    extra: '2d4',
  },
] as const;
const transform = (params: Record<string, string | number>): Effect => ({
  e: 'applyStatus',
  status: 'polymorph',
  duration: 'concentration',
  params,
});
const transformations = [
  A.variant('truePolymorph', 'sheep', {}),
  ...forms.map(({ dice, element, extra, ...params }) =>
    A.variant('truePolymorph', params.form, {
      tags: ['spell'],
      targeting: target(9, friendly),
      resolution: { kind: 'auto' },
      outcomes: { always: [transform({ ...params, size: 'huge' })] },
    }),
  ),
];
// The blade is a concentration-owned position, not a creature in initiative.
// A command can resolve a pair immediately, or let the caster aim each strike separately.
// Command movement is checked from the hazard, not the caster. The generous
// caster-relative ceiling is only for the point/creature targeting schema.
const bladeTargetRange = 1600;
const bladeStrike: Effect = { e: 'attack', with: 'bladeOfDisasterStrike', target: 'target' };
const bladeArea = (range: number): Targeting => ({ ...sphere(1.5, range), filter: enemy });
function bladeCommand(move: boolean): Pick<ActionDef, 'targeting' | 'outcomes' | 'variants'> {
  const id = move ? 'commandBladeOfDisaster' : 'bladeOfDisaster';
  const range = move ? 9 : 18;
  const once: Effect[] = move
    ? [{ e: 'hazard', op: 'move', hazard: 'bladeOfDisaster', maxDistance: { m: 9 } }]
    : [
        { e: 'hazard', op: 'create', hazard: 'bladeOfDisaster', at: 'point', radius: { m: 1.5 } },
        { e: 'grantAction', action: 'commandBladeOfDisaster', until: 'concentration' },
      ];
  return {
    targeting: bladeArea(range),
    outcomes: {
      once,
      always: [
        {
          e: 'if',
          cond: { not: { p: 'hasStatus', who: 'self', status: 'bladePairSpent' } },
          // biome-ignore lint/suspicious/noThenProperty: effect branch
          then: [
            { e: 'applyStatus', to: 'self', status: 'bladePairSpent', duration: END_OF_MY_TURN },
            bladeStrike,
            bladeStrike,
          ],
        },
      ],
    },
    variants: [
      A.variant(id, 'pair', {}),
      A.variant(id, 'aim', {
        targeting: { type: 'point', range: { m: move ? bladeTargetRange : range } },
        outcomes: {
          once: [...once, { e: 'grantAction', action: 'bladeOfDisasterStrike', uses: 2, until: END_OF_MY_TURN }],
        },
      }),
    ],
  };
}
const bladeCast = bladeCommand(false);
export const ninthSpells = [
  spell(
    'meteorSwarm',
    arcane,
    'evocation',
    ['V', 'S'],
    { ...sphere(12, 1600), maxPoints: 4 },
    {
      onSaveFail: [damage('fire', '20d6'), damage('bludgeoning', '20d6')],
      onSaveSuccess: 'half',
    },
    { resolution: save('dex') },
  ),
  spell('powerWordKill', minds, 'enchantment', ['V'], target(18, enemy), { always: [{ e: 'powerWordKill' }] }),
  spell(
    'powerWordHeal',
    ['bard', 'cleric'],
    'enchantment',
    ['V'],
    target(18, friendly),
    { always: [{ e: 'powerWordHeal' }] },
    { beneficial: true },
  ),
  // At least one point per recipient; creature targeting lets the caller supply a split.
  spell(
    'massHeal',
    ['cleric'],
    'abjuration',
    ['V', 'S'],
    target(18, friendly, 700),
    { always: [{ e: 'massHeal', pool: 700 }] },
    { beneficial: true },
  ),
  spell(
    'timeStop',
    arcane,
    'transmutation',
    ['V'],
    { type: 'self' },
    { always: [{ e: 'extraTurns', amount: { dice: '1d4+1' } }] },
    { beneficial: true, requires: { p: 'isOwnTurn', who: 'self' } },
  ),
  spell(
    'wish',
    arcane,
    'conjuration',
    ['V'],
    party,
    { always: [{ e: 'partyRestoration' }] },
    { beneficial: true, variants: wishes },
  ),
  spell(
    'foresight',
    ['bard', 'druid', 'warlock', 'wizard'],
    'divination',
    ['V', 'S', 'M'],
    { type: 'creature', range: 'touch', filter: friendly },
    {
      once: [{ e: 'removeStatus', from: 'self', status: 'foresightLink' }],
      always: [apply('foresight', { hours: 8 })],
    },
    { beneficial: true, duration: { hours: 8 } },
  ),
  spell(
    'psychicScream',
    minds,
    'enchantment',
    ['S'],
    target(27, enemy, 10),
    {
      onSaveFail: [damage('psychic', '14d6'), apply('psychicScream', 'permanent')],
      onSaveSuccess: 'half',
    },
    { resolution: save('int') },
  ),
  spell(
    'weird',
    ['warlock', 'wizard'],
    'illusion',
    ['V', 'S'],
    { ...sphere(9, 36), filter: enemy },
    {
      onSaveFail: [damage('psychic', '10d10'), apply('weird')],
      onSaveSuccess: 'half',
    },
    { resolution: save('wis'), concentration: true },
  ),
  spell(
    'stormOfVengeance',
    ['druid'],
    'conjuration',
    ['V', 'S'],
    sphere(90, 1600),
    {
      once: [{ e: 'hazard', op: 'create', at: 'point', hazard: 'stormOfVengeance', radius: { m: 90 } }],
      onSaveFail: [damage('thunder', '2d6'), apply('deafened')],
    },
    { resolution: save('con'), concentration: true },
  ),
  spell(
    'truePolymorph',
    ['bard', 'warlock', 'wizard'],
    'transmutation',
    ['V', 'S', 'M'],
    target(9, enemy),
    { onSaveFail: [transform({ form: 'sheep' })] },
    { resolution: save('wis'), concentration: true, duration: { hours: 1 }, variants: transformations },
  ),
  spell(
    'bladeOfDisaster',
    ['sorcerer', 'warlock', 'wizard'],
    'conjuration',
    ['V', 'S'],
    bladeCast.targeting,
    bladeCast.outcomes,
    { bonus: true, concentration: true, variants: bladeCast.variants },
  ),
];
export const ninthList = (classId: string) =>
  ninthSpells.filter((s) => s.spell?.lists?.includes(classId)).map((s) => s.id);
export const ninthActions = [
  TCE.action('commandBladeOfDisaster', {
    icon: 'blade-of-disaster',
    tags: ['harmful'],
    economy: 'bonus',
    resolution: { kind: 'auto' },
    requires: { p: 'isConcentrating', who: 'self', actions: ['bladeOfDisaster'] },
    ...bladeCommand(true),
  }),
  TCE.action('bladeOfDisasterStrike', {
    icon: 'blade-of-disaster',
    tags: ['attack', 'harmful'],
    economy: 'free',
    requires: { p: 'isConcentrating', who: 'self', actions: ['bladeOfDisaster'] },
    targeting: target(bladeTargetRange, { all: [enemy, { p: 'inHazard', who: 'target', hazard: 'bladeOfDisaster' }] }),
    resolution: { kind: 'attack', attack: 'meleeSpell', critMin: 18, critDiceMultiplier: 3 },
    outcomes: { onHit: [damage('force', '4d12')] },
  }),
  ...forms.map(({ action, dice, element, extra }) =>
    A.action(action, {
      icon: 'true-polymorph',
      tags: ['attack', 'harmful'],
      economy: 'action',
      targeting: target(3, enemy),
      resolution: { kind: 'attack', attack: 'meleeWeapon' },
      outcomes: {
        onHit: [
          { e: 'damage', type: 'slashing', amount: { sum: [{ dice }, { abilityMod: 'str' }] } },
          damage(element, extra),
        ],
      },
    }),
  ),
];
export const ninthCreatures = [
  // Preserve the template ID for saved games; new casts don't spawn a combatant.
  TCE.creature('bladeOfDisasterToken', {
    kind: 'monster',
    creatureType: 'construct',
    size: 'small',
    tags: ['summon'],
    cr: 0,
    abilities: abilities(1, 20, 10, 1, 10, 10),
    speed: { m: 9 },
    ac: { value: 20 },
    hp: { max: 1 },
    proficiencies: { saves: [], skills: {}, armor: [], weapons: [] },
    immunities: [...ALL_EXCEPT_FORCE, 'force'],
    conditionImmunities: [
      'blinded',
      'charmed',
      'deafened',
      'exhaustion',
      'frightened',
      'grappled',
      'incapacitated',
      'paralyzed',
      'petrified',
      'poisoned',
      'prone',
      'restrained',
      'stunned',
      'unconscious',
    ],
    features: ['extraAttack'],
    actions: ['bladeOfDisasterStrike'],
    modelKey: 'proc:summon:bladeOfDisasterToken',
  }),
];
export const ninthStatuses = [
  A.status('foresight', {
    icon: 'foresight',
    groups: ['magical'],
    triggers: [
      {
        on: 'statusApplied',
        do: [{ e: 'applyStatus', to: 'source', status: 'foresightLink', duration: { hours: 8 } }],
      },
    ],
    modifiers: [
      { m: 'rollMode', on: { roll: 'd20Test' }, mode: 'advantage' },
      { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'disadvantage' },
    ],
  }),
  // On the caster, source is the previous recipient. Only remove this caster's spell.
  A.status('foresightLink', {
    icon: 'foresight',
    visibility: { portrait: false, log: false, overhead: false },
    triggers: [
      { on: 'statusRemoved', do: [{ e: 'removeStatus', from: 'source', source: 'self', status: 'foresight' }] },
    ],
  }),
  TCE.status('bladePairSpent', {
    icon: 'blade-of-disaster',
    visibility: { portrait: false, log: false, overhead: false },
  }),
  XGE.status('psychicScream', {
    icon: 'psychic-scream',
    groups: ['magical'],
    implies: ['stunned'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'int', dc: { spellSave: 'source' } }],
  }),
  A.status('weird', {
    icon: 'weird',
    groups: ['magical'],
    implies: ['frightened'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' }, onFail: [damage('psychic', '5d10')] }],
  }),
  ...elements.map((type) =>
    A.status(`wishResist_${type}`, {
      groups: ['magical'],
      icon: 'wish',
      endsOn: [{ event: 'combatEnd' }],
      modifiers: [{ m: 'resistance', types: [type], level: 'resist' }],
    }),
  ),
];
export const ninthHazards = [
  TCE.hazard('bladeOfDisaster', { layer: 'cloud', duration: minute }),
  A.hazard('stormOfVengeance', {
    layer: 'cloud',
    duration: minute,
    ownerTurnStages: [
      [damage('acid', '4d6')],
      [
        {
          e: 'save',
          who: 'target',
          ability: 'dex',
          dc,
          onFail: [damage('lightning', '10d6')],
          onSuccess: [{ e: 'damage', type: 'lightning', amount: { half: { dice: '10d6' } } }],
        },
      ],
      [damage('bludgeoning', '2d6')],
      ...Array.from({ length: 6 }, () => [damage('cold', '1d6')]),
    ],
  }),
];
// Metadata for the kernel's optional stand-up prompt; not a generally available reaction.
export const ninthReactions = [
  A.reaction('powerWordHealStand', {
    icon: 'power-word-heal',
    window: 'beforeAction',
    scope: 'self',
    prompt: 'ask',
    if: { p: 'hasStatus', who: 'self', status: 'prone' },
    cost: [{ res: 'reaction', amount: 1 }],
    do: [{ e: 'removeStatus', from: 'self', status: 'prone' }],
  }),
];
