import type {
  ActionDef,
  Choice,
  ClassLevel,
  Condition,
  Effect,
  FeatureDef,
  Modifier,
  Trigger,
  ValueExpr,
} from '@luprodo/rules';
import { abilities, authoring, type ContentPack, XPHB } from '../../src/pack';
import { classes } from '../core-srd521/classes';
import { spells } from '../core-srd521/spells';

const A = authoring('extended-2024', XPHB);
const turn = { until: 'endOfTurn', which: 'current', whose: 'self' } as const;
const next = { until: 'startOfTurn', which: 'next', whose: 'self' } as const;
const once = { per: 'turn', count: 1 } as const;
const die: ValueExpr = { resourceDie: 'superiorityDice' };
const pb: ValueExpr = { pb: 'self' };
const cost = (res: string, amount = 1) => ({ res, amount });
const self = { type: 'self' } as const;
const auto = { kind: 'auto' } as const;
const by = { roll: 'attack', side: 'by' } as const;
const melee: Condition = { p: 'attack', via: 'weapon', kind: 'melee' };
const twoHanded: Condition = { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['twoHanded'] } };
const versatile: Condition = { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['versatile'] } };
const shield: Condition = { p: 'wielding', who: 'self', shield: true };
const main: Condition = { p: 'wielding', who: 'self', hand: 'main', weapon: { range: 'melee' } };
const off: Condition = { p: 'wielding', who: 'self', hand: 'off' };
const emptyHands: Condition = { not: { any: [shield, { p: 'wielding', who: 'self', hand: 'any' }] } };
const ally: Condition = { p: 'relation', a: 'self', b: 'target', is: 'ally' };
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const hostile: Condition = { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' };
const adjacent: Condition = { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { ft: 5 } };
const ownMiss: Condition[] = [
  { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
  { p: 'outcome', is: 'miss' },
];
const blast: Condition = { p: 'action', id: 'eldritchBlast' };
const spell: Condition = { p: 'action', isSpell: true };
const spellAttack = { ...by, attack: 'spell' } as const;
const proficiency = (inList: string[]): Modifier => ({ m: 'proficiency', in: inList });
const feat = (id: string, ...modifiers: Modifier[]) => A.feature(id, { origin: 'feat', modifiers });
const passive = (id: string, ...modifiers: Modifier[]) => A.feature(id, { origin: 'class', modifiers });
const active = (id: string, ...actions: string[]) => A.feature(id, { origin: 'class', grants: { actions } });

const styles = [
  feat('dueling', {
    m: 'damageBonus',
    on: { attack: 'melee' },
    value: 2,
    when: { all: [melee, main, { not: off }, { not: twoHanded }, { not: { all: [versatile, { not: shield }] } }] },
  }),
  feat('greatWeaponFighting', {
    m: 'damageBonus',
    on: { attack: 'melee' },
    value: 2,
    when: { all: [melee, { any: [twoHanded, { all: [versatile, { not: shield }, { not: off }] }] }] },
  }),
  ...['protection', 'interception'].map((id) => A.feature(id, { origin: 'feat', grants: { reactions: [id] } })),
  feat('blindFighting', { m: 'sense', sense: 'blindsight', range: { ft: 10 } }),
  feat('thrownWeaponFighting', {
    m: 'damageBonus',
    on: { attack: 'ranged' },
    value: 2,
    when: { p: 'action', id: 'throw' },
  }),
  // The core strike already adds 1 + STR. Replace the flat point, not the ability modifier.
  feat(
    'unarmedFighting',
    ...['1d8', '1d6'].map(
      (dice, i): Modifier => ({
        m: 'damageBonus',
        on: { attack: 'melee' },
        value: { sum: [{ dice }, -1] },
        when: { all: [{ p: 'attack', via: 'unarmed' }, i === 0 ? emptyHands : { not: emptyHands }] },
      }),
    ),
    {
      m: 'damageBonus',
      on: { attack: 'melee' },
      value: { dice: '1d4' },
      when: {
        all: [
          { p: 'attack', via: 'unarmed' },
          { p: 'hasStatus', who: 'target', status: 'grappled', from: 'self' },
        ],
      },
    },
  ),
];
const orders = [
  A.feature('primalOrderMagician', {
    origin: 'class',
    modifiers: ['arcana', 'nature'].map(
      (skill): Modifier => ({
        m: 'rollBonus',
        on: { roll: 'check', ability: 'int', skill },
        value: { max: [1, { abilityMod: 'wis' }] },
      }),
    ),
  }),
  passive('primalOrderWarden', proficiency(['medium', 'martial'])),
];

const maneuvers = [
  'menacingAttack',
  'pushingAttack',
  'lungingAttack',
  'feintingAttack',
  'disarmingAttack',
  'parry',
  'rally',
  'evasiveFootwork',
  'sweepingAttack',
  'goadingAttack',
  'commandersStrike',
].map((id) =>
  A.feature(`maneuver${id.charAt(0).toUpperCase()}${id.slice(1)}`, {
    origin: 'subclass',
    grants: id === 'parry' ? { reactions: ['maneuverParry'] } : { actions: [id] },
  }),
);
function maneuver(id: string, onFail?: Effect, ability: 'wis' | 'str' = 'str') {
  const onHit: Effect[] = [
    { e: 'damage', type: 'weapon', amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }, die] } },
    { e: 'resource', res: 'superiorityDice', delta: -1 },
  ];
  if (onFail) onHit.push({ e: 'save', who: 'target', ability, dc: { formula: 'maneuver' }, onFail: [onFail] });
  return A.action(id, {
    icon: 'trip-attack',
    economy: 'action',
    tags: ['attack', 'weapon', 'harmful'],
    requires: { p: 'resource', who: 'self', res: 'superiorityDice', atLeast: 1 },
    targeting: { type: 'creature', range: id === 'lungingAttack' ? { ft: 10 } : 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit },
  });
}

// Keep weapon resolution (and Extra Attack); cancel the normal attack modifier on the pact strike only.
const pactAim = (finesse: boolean): Modifier => ({
  m: 'rollBonus',
  on: { ...by, attack: 'weapon' },
  when: { all: [{ p: 'action', id: 'pactBladeStrike' }, finesse ? finesseWeapon : { not: finesseWeapon }] },
  value: {
    sum: [
      { abilityMod: 'cha' },
      { mul: [finesse ? { max: [{ abilityMod: 'str' }, { abilityMod: 'dex' }] } : { abilityMod: 'str' }, -1] },
    ],
  },
});
const finesseWeapon: Condition = { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['finesse'] } };
const invocations = [
  passive('witchSight', { m: 'sense', sense: 'truesight', range: { ft: 30 } }),
  A.feature('pactOfTheBlade', {
    origin: 'class',
    grants: { actions: ['pactBladeStrike'] },
    modifiers: [{ ...proficiency(['martial', 'simple']), when: melee }, pactAim(false), pactAim(true)],
  }),
  active('pactOfTheTome', 'guidance', 'sacredFlame', 'viciousMockery'),
  A.feature('pactOfTheChain', {
    origin: 'class',
    grants: { actions: ['summonFamiliar'], resources: [{ res: 'chainCall', max: 1 }] },
  }),
  passive('devilsSight', { m: 'sense', sense: 'darkvision', range: { ft: 120 } }, { m: 'tag', tags: ['devilsSight'] }),
  active('armorOfShadows', 'armorOfShadowsCast'),
  active('fiendishVigor', 'fiendishVigorCast'),
  passive('eldritchMind', { m: 'rollMode', on: { roll: 'concentration' }, mode: 'advantage' }),
  passive('thirstingBlade', {
    m: 'resourceMax',
    res: 'attack',
    add: { table: 'thirstingBladeAttacks', by: { classLevel: 'warlock' } },
    when: { p: 'hasFeature', who: 'self', feature: 'pactOfTheBlade' },
  }),
  passive('devouringBlade', {
    m: 'resourceMax',
    res: 'attack',
    add: { table: 'devouringBladeAttacks', by: { classLevel: 'warlock' } },
    when: {
      all: [
        { p: 'hasFeature', who: 'self', feature: 'pactOfTheBlade' },
        { p: 'hasFeature', who: 'self', feature: 'thirstingBlade' },
      ],
    },
  }),
  passive(
    'eldritchSpear',
    { m: 'rollBonus', on: spellAttack, value: 1, when: blast },
    { m: 'damageBonus', on: { attack: 'spell' }, type: 'force', value: { dice: '1d4' }, when: blast },
  ),
  passive('lessonsOfTheFirstOnes', { m: 'hpMax', add: { mul: [{ level: 'character' }, 2] } }),
  A.feature('eldritchSmite', {
    origin: 'class',
    grants: { actions: ['eldritchSmite'] },
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: { all: [melee, { p: 'hasFeature', who: 'self', feature: 'pactOfTheBlade' }] },
        do: [{ e: 'applyStatus', to: 'target', status: 'eldritchSmiteOpening', duration: turn }],
      },
    ],
  }),
  A.feature('lifedrinker', {
    origin: 'class',
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        limit: once,
        if: {
          all: [
            { p: 'action', id: 'pactBladeStrike' },
            { p: 'hasFeature', who: 'self', feature: 'pactOfTheBlade' },
          ],
        },
        do: [
          { e: 'damage', to: 'target', type: 'necrotic', amount: { dice: '1d6' } },
          { e: 'heal', to: 'self', spendHitDie: 'warlock', amount: { sum: [{ dice: '1d8' }, { abilityMod: 'con' }] } },
        ],
      },
    ],
  }),
  active('visionsOfDistantRealms', 'arcaneEye'),
  active('oneWithShadows', 'oneWithShadowsCast'),
  A.feature('whispersOfTheGrave', {
    origin: 'class',
    grants: { actions: ['whispersOfTheGraveCast'] },
    modifiers: ['history', 'investigation', 'religion'].map(
      (skill): Modifier => ({ m: 'rollMode', on: { roll: 'check', ability: 'int', skill }, mode: 'advantage' }),
    ),
  }),
  active('gazeOfTwoMinds', 'gazeOfTwoMindsCast'),
  active('masterOfMyriadForms', 'alterSelfCast'),
  A.feature('investmentOfTheChainMaster', {
    origin: 'class',
    grants: { actions: ['summonInvestedFamiliar'], reactions: ['chainMasterResistance'] },
  }),
];
const metamagic = [
  'Quickened',
  'Empowered',
  'Twinned',
  'Heightened',
  'Careful',
  'Subtle',
  'Seeking',
  'Distant',
  'Transmuted',
].map((name) => {
  const id = `metamagic${name}`;
  if (name === 'Seeking') return A.feature(id, { origin: 'class', grants: { reactions: ['seekingSpell'] } });
  return active(id, `${name.toLowerCase()}Spell`);
});
export const classOptionFeatures: FeatureDef[] = [
  ...styles,
  ...orders,
  ...maneuvers,
  ...invocations,
  ...metamagic,
  A.feature('wildResurgence', {
    origin: 'class',
    grants: {
      actions: ['wildResurgence', 'wildResurgenceSlot'],
      resources: [{ res: 'wildResurgenceSlot', max: 1 }],
    },
  }),
  A.feature('tacticalShift', {
    origin: 'class',
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: {
          all: [
            { p: 'action', id: 'secondWind' },
            { p: 'isOwnTurn', who: 'self' },
          ],
        },
        do: [{ e: 'applyStatus', to: 'self', status: 'tacticalShiftReady', duration: turn }],
      },
    ],
  }),
];
export const classOptionTables = [
  A.table('thirstingBladeAttacks', [
    { at: 1, value: 0 },
    { at: 5, value: 1 },
  ]),
  A.table('devouringBladeAttacks', [
    { at: 1, value: 0 },
    { at: 12, value: 1 },
  ]),
  A.table('eldritchSmiteDice', [
    { at: 0, value: '2d8' },
    { at: 2, value: '3d8' },
    { at: 3, value: '4d8' },
    { at: 4, value: '5d8' },
    { at: 5, value: '6d8' },
  ]),
];
export const classOptionResources = [
  A.resource('chainCall', { max: 1, recharge: 'longRest', ui: { panel: true } }),
  A.resource('wildResurgenceSlot', { max: 1, recharge: 'longRest', ui: { panel: true } }),
];
export const classOptionCreatures = [
  A.creature('pactFamiliar', {
    kind: 'monster',
    creatureType: 'fiend',
    size: 'tiny',
    tags: ['summon'],
    abilities: abilities(6, 16, 12, 10, 12, 10),
    speed: { ft: 40 },
    cr: 0,
    ac: { value: 13 },
    hp: { max: 10 },
    proficiencies: { saves: [], skills: { stealth: 1, perception: 1 }, armor: [], weapons: [] },
    actions: ['familiarSting', 'help', 'disengage', 'escapeGrapple'],
    senses: [{ sense: 'darkvision', range: { ft: 120 } }],
    modelKey: 'wolf',
    portrait: 'wolf',
  }),
  A.creature('pactFamiliarInvested', {
    kind: 'monster',
    creatureType: 'fiend',
    size: 'tiny',
    tags: ['summon', 'flying'],
    abilities: abilities(6, 16, 14, 10, 12, 12),
    speed: { ft: 40 },
    cr: 0,
    ac: { value: 14 },
    hp: { max: 18 },
    proficiencies: { saves: [], skills: { stealth: 1, perception: 1 }, armor: [], weapons: [] },
    actions: ['familiarStingRadiant', 'familiarStingNecrotic', 'help', 'disengage', 'escapeGrapple'],
    senses: [{ sense: 'darkvision', range: { ft: 120 } }],
    modelKey: 'wolf',
    portrait: 'wolf',
  }),
];

// Echo the spell once on another creature. Recasting a concentration spell ends the original,
// so only non-concentration spells qualify for this implementation.
const twins = [
  'fireBolt',
  'rayOfFrost',
  'chillTouch',
  'mindSliver',
  'poisonSpray',
  'shockingGrasp',
  'sorcerousBurst',
  'chromaticOrb',
  'rayOfSickness',
  'charmPerson',
  'blindnessDeafness',
];
const twinRanges: Record<string, number> = {
  fireBolt: 120,
  chillTouch: 5,
  poisonSpray: 30,
  shockingGrasp: 5,
  sorcerousBurst: 120,
  chromaticOrb: 90,
  charmPerson: 30,
  blindnessDeafness: 120,
};
const echoId = (id: string) => `twin${id.charAt(0).toUpperCase()}${id.slice(1)}`;
const echoes = twins.map(
  (id): Trigger => ({
    on: 'actionResolved',
    as: 'actor',
    if: { p: 'action', id },
    do: [
      { e: 'applyStatus', to: 'target', status: 'twinFirstTarget', duration: turn },
      { e: 'grantAction', to: 'self', action: echoId(id), until: turn, uses: 1 },
      { e: 'removeStatus', from: 'self', status: 'twinnedSpellReady' },
    ],
  }),
);
const prepare = (id: string, status: string, amount = 1, targeting: ActionDef['targeting'] = self) =>
  A.action(id, {
    tags: [],
    economy: 'free',
    costs: [cost('sorceryPoints', amount)],
    limits: once,
    targeting,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', status, duration: turn }] },
  });
const transmuteTypes = ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'] as const;
const familiarInvestedSting = (id: string, type: 'radiant' | 'necrotic') =>
  A.action(id, {
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [
        { e: 'damage', type, amount: { sum: [{ dice: '1d4' }, 3] }, magical: true },
        { e: 'damage', type: 'poison', amount: { dice: '1d4' }, magical: true },
        {
          e: 'save',
          who: 'target',
          ability: 'con',
          dc: 14,
          onFail: [
            {
              e: 'applyStatus',
              to: 'target',
              status: 'poisoned',
              duration: { until: 'endOfTurn', whose: 'self', which: 'next' },
            },
          ],
        },
      ],
    },
  });

export const classOptionActions: ActionDef[] = [
  A.action('wildResurgence', {
    icon: 'wild-shape',
    tags: [],
    economy: 'free',
    limits: once,
    requires: { not: { p: 'resource', who: 'self', res: 'wildShape', atLeast: 1 } },
    costs: [{ res: 'spellSlot', amount: 1, level: 1 }],
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'resource', res: 'wildShape', delta: 1 }] },
    variants: [
      A.variant('wildResurgence', 'lowest', {}),
      ...[1, 2, 3, 4].map((level) =>
        A.variant('wildResurgence', `slot${level}`, {
          costs: [{ res: 'spellSlot', amount: 1, level }],
        }),
      ),
    ],
  }),
  A.action('wildResurgenceSlot', {
    icon: 'magic',
    tags: [],
    economy: 'free',
    costs: [cost('wildShape'), cost('wildResurgenceSlot')],
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'resource', res: 'spellSlot', level: 1, delta: 1 }] },
  }),
  A.action('tacticalShift', {
    icon: 'disengage',
    tags: ['movement'],
    economy: 'free',
    // Declaration caps this shift at half the fighter's current Speed, excluding Dash.
    targeting: { type: 'point', range: { ft: 120 } },
    resolution: auto,
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'shift', d: { ft: 120 }, provokes: false }] },
  }),
  maneuver('menacingAttack', { e: 'applyStatus', status: 'frightened', duration: next }, 'wis'),
  maneuver('pushingAttack', { e: 'move', who: 'target', kind: 'push', d: { ft: 15 }, from: 'self' }),
  maneuver('lungingAttack'),
  maneuver('disarmingAttack', { e: 'applyStatus', status: 'sapped', duration: next }),
  maneuver(
    'goadingAttack',
    { e: 'applyStatus', status: 'goaded', duration: { until: 'endOfTurn', whose: 'self', which: 'next' } },
    'wis',
  ),
  A.action('evasiveFootwork', {
    icon: 'disengage',
    tags: ['movement'],
    economy: 'bonus',
    costs: [cost('superiorityDice')],
    targeting: self,
    resolution: auto,
    outcomes: {
      always: [
        { e: 'applyStatus', to: 'self', status: 'disengaged', duration: turn },
        { e: 'applyStatus', to: 'self', status: 'evasiveFootwork', duration: next },
      ],
    },
  }),
  A.action('sweepingAttack', {
    icon: 'trip-attack',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    costs: [cost('superiorityDice')],
    targeting: { type: 'creature', range: 'reach', count: 2, distinct: true, filter: enemy },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', type: 'weapon', amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }, die] } },
      ],
    },
  }),
  A.action('commandersStrike', {
    tags: [],
    economy: 'bonus',
    costs: [cost('superiorityDice')],
    targeting: { type: 'creature', range: { ft: 30 }, filter: ally },
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', to: 'target', status: 'commandedStrike', duration: next }] },
  }),
  A.action('feintingAttack', {
    tags: [],
    economy: 'bonus',
    costs: [cost('superiorityDice')],
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', status: 'feintReady', duration: turn }] },
  }),
  A.action('rally', {
    tags: [],
    economy: 'bonus',
    costs: [cost('superiorityDice')],
    targeting: { type: 'creature', range: { ft: 30 }, filter: ally },
    resolution: auto,
    outcomes: { always: [{ e: 'tempHp', amount: { sum: [die, pb] } }] },
  }),
  A.action('pactBladeStrike', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    requires: main,
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          type: 'weapon',
          magical: true,
          amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'cha' }] },
        },
      ],
    },
  }),
  A.action('eldritchSmite', {
    icon: 'divine-smite',
    tags: ['harmful'],
    economy: 'free',
    limits: once,
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    requires: { p: 'hasFeature', who: 'self', feature: 'pactOfTheBlade' },
    targeting: {
      type: 'creature',
      range: 'reach',
      filter: { p: 'hasStatus', who: 'target', status: 'eldritchSmiteOpening', from: 'self' },
    },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'damage', type: 'force', amount: { table: 'eldritchSmiteDice', by: 'slotLevel' }, magical: true },
        {
          e: 'if',
          cond: { p: 'size', who: 'target', cmp: '<=', size: 'huge' },
          // biome-ignore lint/suspicious/noThenProperty: Effect branch
          then: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
        },
        { e: 'removeStatus', from: 'target', status: 'eldritchSmiteOpening' },
      ],
    },
  }),
  A.action('oneWithShadowsCast', {
    icon: 'invisible',
    tags: [],
    economy: 'action',
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'vanished', duration: { hours: 1 } }] },
  }),
  A.action('whispersOfTheGraveCast', {
    icon: 'toll-the-dead',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 30 }, filter: enemy },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [
        { e: 'applyStatus', to: 'target', status: 'sapped', duration: next },
        { e: 'applyStatus', to: 'target', status: 'distracted', duration: next },
      ],
    },
  }),
  A.action('gazeOfTwoMindsCast', {
    tags: [],
    economy: 'bonus',
    targeting: { type: 'creature', range: { ft: 60 }, filter: ally },
    resolution: auto,
    outcomes: {
      once: [
        {
          e: 'applyStatus',
          to: 'self',
          status: 'sharedSenses',
          duration: { until: 'endOfTurn', whose: 'self', which: 'next' },
        },
      ],
      always: [{ e: 'applyStatus', to: 'target', status: 'assisted', duration: next }],
    },
  }),
  A.action('alterSelfCast', {
    tags: [],
    economy: 'action',
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'alterSelfClaws', duration: { hours: 1 } }] },
    variants: [
      A.variant('alterSelfCast', 'naturalWeapons', {
        outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'alterSelfClaws', duration: { hours: 1 } }] },
      }),
      A.variant('alterSelfCast', 'disguise', {
        outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'disguiseSelf', duration: { hours: 1 } }] },
      }),
      A.variant('alterSelfCast', 'aquatic', {
        outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'alterSelfAquatic', duration: { hours: 1 } }] },
      }),
    ],
  }),
  A.action('alterSelfStrike', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    requires: { p: 'hasStatus', who: 'self', status: 'alterSelfClaws' },
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          type: 'slashing',
          magical: true,
          amount: { sum: [{ dice: '1d6' }, { abilityMod: 'cha' }] },
        },
      ],
    },
  }),
  A.action('summonFamiliar', {
    tags: [],
    economy: 'action',
    costs: [cost('chainCall')],
    targeting: { type: 'point', range: { ft: 10 } },
    resolution: auto,
    outcomes: { once: [{ e: 'summon', controlledBy: 'self', creature: 'pactFamiliar', duration: { hours: 8 } }] },
  }),
  A.action('summonInvestedFamiliar', {
    tags: [],
    economy: 'action',
    costs: [cost('chainCall')],
    requires: { p: 'hasFeature', who: 'self', feature: 'pactOfTheChain' },
    targeting: { type: 'point', range: { ft: 10 } },
    resolution: auto,
    outcomes: {
      once: [{ e: 'summon', controlledBy: 'self', creature: 'pactFamiliarInvested', duration: { hours: 8 } }],
    },
  }),
  A.action('familiarSting', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', type: 'piercing', amount: { sum: [{ dice: '1d4' }, 3] } },
        { e: 'damage', type: 'poison', amount: { dice: '1d4' } },
      ],
    },
  }),
  familiarInvestedSting('familiarStingRadiant', 'radiant'),
  familiarInvestedSting('familiarStingNecrotic', 'necrotic'),
  A.action('armorOfShadowsCast', {
    tags: [],
    economy: 'action',
    requires: { p: 'armor', who: 'self', is: 'none' },
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', status: 'mageArmor', duration: { hours: 8 } }] },
  }),
  A.action('fiendishVigorCast', {
    tags: [],
    economy: 'action',
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'tempHp', amount: 12 }] },
  }),
  prepare('twinnedSpell', 'twinnedSpellReady'),
  ...twins.map((id) =>
    A.action(echoId(id), {
      tags: [],
      economy: 'free',
      targeting: {
        type: 'creature',
        range: { ft: twinRanges[id] ?? 60 },
        filter: {
          all: [
            { not: { p: 'hasStatus', who: 'target', status: 'twinFirstTarget', from: 'self' } },
            id === 'charmPerson' ? { p: 'creatureType', who: 'target', in: ['humanoid'] } : enemy,
          ],
        },
      },
      resolution: auto,
      outcomes: { always: [{ e: 'useAction', action: id, target: 'target', free: true }] },
    }),
  ),
  prepare('heightenedSpell', 'heightenedSpellReady', 2, {
    type: 'creature',
    range: { ft: 120 },
    filter: enemy,
  }),
  prepare('carefulSpell', 'carefulSpellWard', 1, {
    type: 'creature',
    range: { ft: 120 },
    filter: ally,
    distinct: true,
    count: { max: [1, { abilityMod: 'cha' }] },
  }),
  prepare('subtleSpell', 'subtleSpellReady'),
  prepare('distantSpell', 'distantSpellReady'),
  A.action('transmutedSpell', {
    tags: [],
    economy: 'free',
    costs: [cost('sorceryPoints', 1)],
    limits: once,
    targeting: self,
    resolution: auto,
    outcomes: {
      always: [{ e: 'applyStatus', status: 'transmutedSpellReady', params: { type: 'fire' }, duration: turn }],
    },
    variants: transmuteTypes.map((type) =>
      A.variant('transmutedSpell', type, {
        outcomes: {
          always: [{ e: 'applyStatus', status: 'transmutedSpellReady', params: { type }, duration: turn }],
        },
      }),
    ),
  }),
];
export const classOptionStatuses = [
  A.status('tacticalShiftReady', {
    icon: 'disengage',
    modifiers: [{ m: 'grant', actions: ['tacticalShift'] }],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: { p: 'action', id: 'tacticalShift' } }],
  }),
  A.status('feintReady', {
    modifiers: [
      { m: 'rollMode', on: by, mode: 'advantage' },
      { m: 'damageBonus', on: {}, value: die },
    ],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: { p: 'action', tag: 'attack' } }],
  }),
  A.status('evasiveFootwork', {
    modifiers: [{ m: 'rollBonus', on: { roll: 'attack', side: 'against' }, value: { mul: [die, -1] } }],
  }),
  A.status('goaded', {
    modifiers: [
      {
        m: 'rollMode',
        on: by,
        mode: 'disadvantage',
        when: { not: { p: 'relation', a: 'target', b: 'source', is: 'self' } },
      },
    ],
  }),
  A.status('commandedStrike', {
    modifiers: [
      { m: 'rollMode', on: { ...by, attack: 'weapon' }, mode: 'advantage' },
      { m: 'damageBonus', on: { attack: 'weapon' }, value: die },
    ],
    endsOn: [{ event: 'attackRolled', as: 'actor', if: { p: 'attack', via: 'weapon' } }],
  }),
  A.status('eldritchSmiteOpening', { icon: 'divine-smite' }),
  A.status('sharedSenses', {
    modifiers: [
      { m: 'sense', sense: 'darkvision', range: { ft: 60 } },
      { m: 'rollMode', on: { roll: 'check', skill: 'perception' }, mode: 'advantage' },
      { m: 'rollBonus', on: spellAttack, value: 1 },
    ],
  }),
  A.status('alterSelfClaws', {
    groups: ['magical'],
    modifiers: [{ m: 'grant', actions: ['alterSelfStrike'] }],
  }),
  A.status('alterSelfAquatic', {
    groups: ['magical'],
    modifiers: [
      { m: 'speed', add: { ft: 10 } },
      { m: 'tag', tags: ['ignoreDifficultTerrain'] },
    ],
  }),
  A.status('twinnedSpellReady', { triggers: echoes }),
  A.status('twinFirstTarget', { stacking: { policy: 'stackInstances' } }),
  A.status('heightenedSpellReady', {
    modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'disadvantage', when: spell }],
    endsOn: [{ event: 'saveRolled', as: 'actor', if: spell }],
  }),
  A.status('carefulSpellWard', {
    modifiers: [
      { m: 'autoResult', on: { roll: 'save' }, result: 'success', when: spell },
      { m: 'resistance', types: 'all', level: 'immune', when: spell },
    ],
  }),
  A.status('subtleSpellReady', {
    modifiers: [{ m: 'rollMode', on: spellAttack, mode: 'advantage' }],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: spell }],
  }),
  A.status('distantSpellReady', {
    endsOn: [{ event: 'actionResolved', as: 'actor', if: spell }],
  }),
  A.status('transmutedSpellReady', {
    endsOn: [{ event: 'actionResolved', as: 'actor', if: spell }],
  }),
];
export const classOptionReactions = [
  // beforeAction scopes measure from the attacker; check distance to the protected ally separately.
  A.reaction('protection', {
    window: 'beforeAction',
    scope: { observerWithin: { ft: 610 } },
    if: { all: [hostile, ally, adjacent, shield, { p: 'action', tag: 'attack' }] },
    cost: [cost('reaction')],
    prompt: 'ask',
    do: [{ e: 'applyStatus', to: 'attacker', status: 'sapped', duration: { rounds: 1 } }],
  }),
  A.reaction('interception', {
    window: 'beforeDamage',
    scope: { observerWithin: { ft: 5 } },
    if: { all: [hostile, ally, adjacent, { p: 'attack' }, { any: [shield, { p: 'wielding', who: 'self' }] }] },
    cost: [cost('reaction')],
    prompt: 'ask',
    do: [{ e: 'modifyWindow', op: 'reduceDamage', amount: { sum: [{ dice: '1d10' }, pb] } }],
  }),
  A.reaction('maneuverParry', {
    window: 'beforeDamage',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
        { p: 'attack', kind: 'melee' },
      ],
    },
    cost: [cost('reaction'), cost('superiorityDice')],
    prompt: 'ask',
    do: [
      {
        e: 'modifyWindow',
        op: 'reduceDamage',
        amount: { sum: [die, { max: [{ abilityMod: 'str' }, { abilityMod: 'dex' }] }] },
      },
    ],
  }),
  A.reaction('chainMasterResistance', {
    window: 'beforeDamage',
    scope: { observerWithin: { ft: 60 } },
    if: { all: [ally, { p: 'hasTag', who: 'target', tag: 'summon' }] },
    cost: [cost('reaction')],
    prompt: 'ask',
    do: [{ e: 'modifyWindow', op: 'halveDamage' }],
  }),
  A.reaction('seekingSpell', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [...ownMiss, { p: 'attack', via: 'spell' }] },
    cost: [cost('sorceryPoints')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', reroll: 'one', keep: 'new' }],
  }),
];
const ids = (records: FeatureDef[]) => records.map((f) => f.id);
export const classOptionLists = [
  A.list('primalOrders', ids(orders)),
  A.list('warlockInvocations', ['agonizingBlast', 'repellingBlast', ...ids(invocations)]),
  A.list('metamagicOptions', ids(metamagic)),
];
const choose = (from: string, id: string, count: number): Choice => ({
  c: 'feature',
  from,
  id,
  count,
  replaceOn: 'levelUp',
});
// Patches replace whole level arrays. Preserve all slot, spell, and feat entries from the base class.
function progression(classId: string, changes: Record<number, Choice>, fifthLevelFeature?: string): ClassLevel[] {
  const base = classes.find((c) => c.id === classId);
  if (!base) throw new Error(`Unknown class: ${classId}`);
  return base.levels.map((l) => {
    if (l.level === 5 && fifthLevelFeature)
      return { ...l, grants: [...(l.grants ?? []), { feature: fifthLevelFeature }] };
    const choice = changes[l.level];
    if (!choice) return l;
    // Replace the SRD fallback pool, not the spell/feat choices sharing this level.
    const retained = (l.choices ?? []).filter(
      (c) => c.c !== 'feature' || !['coreWarlockInvocations', 'coreMetamagic'].includes(c.from),
    );
    const result = { ...l, choices: [...retained, choice] };
    if (classId === 'warlock' && l.level === 2)
      result.grants = [{ feature: 'eldritchInvocations' }, { feature: 'magicalCunning' }];
    return result;
  });
}
const invocation = (count: number) => choose('warlockInvocations', 'invocations', count);
// Use variants of known spells, not new grants: the original cast still checks slots,
// upcasting, concentration and the canonical action ID. The normal cast must come first.
const rangedCasts = new Set([
  'fireBolt',
  'rayOfFrost',
  'mindSliver',
  'poisonSpray',
  'chillTouch',
  'magicMissile',
  'scorchingRay',
  'haste',
  'shatter',
  'web',
  'fireball',
  'eldritchBlast',
]);
const rangePatches: Record<string, Pick<ActionDef, 'variants'>> = {};
for (const { id, targeting, name, description } of spells) {
  if (!rangedCasts.has(id) || (targeting.type !== 'creature' && targeting.type !== 'area')) continue;
  const range = targeting.range;
  const spear = id === 'eldritchBlast';
  if (!range || range === 'reach' || (range !== 'touch' && !('ft' in range))) continue;
  const ft = range === 'touch' ? 30 : spear ? 270 : range.ft * 2;
  const mode = spear ? 'eldritchSpear' : 'distantSpell';
  rangePatches[id] = {
    variants: [
      { id: 'normal', name, patch: { description } },
      {
        id: mode,
        name: A.key(spear ? 'feature' : 'action', mode, 'name'),
        patch: {
          requires: spear
            ? { p: 'hasFeature', who: 'self', feature: 'eldritchSpear' }
            : { p: 'hasStatus', who: 'self', status: 'distantSpellReady' },
          targeting: { ...targeting, range: { ft } },
          description: A.key(spear ? 'feature' : 'action', mode, 'desc'),
        },
      },
    ],
  };
}
export const classOptionPatches = {
  actions: rangePatches,
  reactions: {
    counterspell: {
      if: {
        all: [
          { p: 'relation', a: 'self', b: 'source', is: 'enemy' },
          spell,
          { not: { p: 'hasStatus', who: 'source', status: 'subtleSpellReady' } },
        ],
      } satisfies Condition,
    },
  },
  lists: {
    fightingStyles: { items: ['defense', 'archery', 'twoWeaponFighting', ...ids(styles)] },
    rangerStyles: { items: ['archery', 'twoWeaponFighting', 'defense', ...ids(styles)] },
    battleMasterManeuvers: {
      items: ['maneuverTripAttack', 'maneuverPrecisionAttack', 'maneuverRiposte', ...ids(maneuvers)],
    },
  },
  classes: {
    druid: { levels: progression('druid', { 1: choose('primalOrders', 'primalOrder', 1) }, 'wildResurgence') },
    fighter: { levels: progression('fighter', {}, 'tacticalShift') },
    warlock: {
      levels: progression('warlock', {
        1: invocation(1),
        2: invocation(2),
        5: invocation(2),
        7: invocation(1),
        9: invocation(1),
        12: invocation(1),
        15: invocation(1),
        18: invocation(1),
      }),
    },
    sorcerer: {
      levels: progression('sorcerer', {
        2: choose('metamagicOptions', 'metamagic', 2),
        10: choose('metamagicOptions', 'metamagic', 2),
        17: choose('metamagicOptions', 'metamagic', 2),
      }),
    },
  },
  // Colossus Slayer is already implemented in rollPacket, before HP loss. An attackHit trigger
  // would double it and incorrectly qualify the first hit on a full-health enemy.
  features: {
    metamagic: {
      grants: { actions: [] },
      name: A.key('feature', 'metamagic', 'name'),
      description: A.key('feature', 'metamagic', 'desc'),
    },
  },
} satisfies NonNullable<ContentPack['patches']>;
