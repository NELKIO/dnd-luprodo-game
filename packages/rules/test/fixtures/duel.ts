/**
 * Фикстура A4 «дуэль»: свои бойцы и монстры с фиксированными характеристиками, оружие с мастерством, заклинания,
 * реакции, поверхности и бочка с маслом — без паков контента.
 */
import type {
  ActionDef,
  ClassDef,
  ConditionDef,
  ContentBundle,
  Creature,
  CreatureTemplate,
  Effect,
  FeatureDef,
  GameEvent,
  GameState,
  HazardDef,
  ItemDef,
  PropDef,
  ReactionDef,
  ResourceDef,
  StatusDef,
  Vec3,
} from '../../src';
import { compileMap, createRng, DEFAULT_HOUSE_RULES, emptyContentBundle, newTurnState, rollDie } from '../../src';
import { makeMapDef, v } from './miniMap';

const prov = { source: 'test', license: 'project' } as const;
type Base = 'id' | 'name' | 'description' | 'source' | 'license';

const named = (kind: string, id: string) => ({
  id,
  name: `test.${kind}.${id}.name`,
  description: `test.${kind}.${id}.desc`,
  ...prov,
});

const status = (id: string, def: Omit<StatusDef, Base>): StatusDef => ({ ...named('status', id), ...def });
const item = (id: string, def: Omit<ItemDef, Base>): ItemDef => ({ ...named('item', id), ...def });
const action = (id: string, def: Omit<ActionDef, Base>): ActionDef => ({ ...named('action', id), ...def });
const reaction = (id: string, def: Omit<ReactionDef, 'id' | 'name' | 'source' | 'license'>): ReactionDef => ({
  id,
  name: `test.reaction.${id}.name`,
  ...prov,
  ...def,
});
const feature = (id: string, def: Omit<FeatureDef, Base>): FeatureDef => ({ ...named('feature', id), ...def });
const hazard = (id: string, def: Omit<HazardDef, Base>): HazardDef => ({ ...named('hazard', id), ...def });

const ownAttacks = (mode: 'advantage' | 'disadvantage') =>
  ({ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode }) as const;
const attacksAgainst = (mode: 'advantage' | 'disadvantage') =>
  ({ m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode }) as const;
/** «Только для наложившего»: атакующий — источник статуса. */
const BY_SOURCE = { p: 'relation', a: 'attacker', b: 'source', is: 'self' } as const;

const statuses: StatusDef[] = [
  status('prone', {
    groups: ['condition'],
    modifiers: [
      ownAttacks('disadvantage'),
      { ...attacksAgainst('advantage'), when: { p: 'distance', a: 'attacker', b: 'self', cmp: '<=', d: { ft: 5 } } },
      { ...attacksAgainst('disadvantage'), when: { p: 'distance', a: 'attacker', b: 'self', cmp: '>', d: { ft: 5 } } },
    ],
  }),
  status('incapacitated', {
    groups: ['condition'],
    modifiers: [
      { m: 'block', what: 'actions' },
      { m: 'block', what: 'bonusActions' },
      { m: 'block', what: 'reactions' },
    ],
  }),
  status('unconscious', {
    groups: ['condition'],
    implies: ['incapacitated', 'prone'],
    modifiers: [
      { m: 'autoResult', on: { roll: 'save', ability: 'str' }, result: 'fail' },
      { m: 'autoResult', on: { roll: 'save', ability: 'dex' }, result: 'fail' },
      { m: 'speed', set: 0 },
      { m: 'critOnHit', against: 'self', within: { ft: 5 } },
    ],
  }),
  status('grappled', { groups: ['condition'], modifiers: [{ m: 'speed', set: 0 }] }),
  status('exhaustion', {
    groups: ['condition'],
    levels: { max: 6, onMax: [{ e: 'kill', who: 'self' }] },
    modifiers: [{ m: 'rollBonus', on: { roll: 'd20Test' }, value: -2, perLevel: true }],
  }),
  // Мастерство: Sap — своя следующая атака с помехой; Vex — следующая атака наложившего по носителю с преимуществом.
  status('sapped', {
    groups: ['mastery'],
    modifiers: [ownAttacks('disadvantage')],
    endsOn: [{ event: 'attackRolled', as: 'actor' }],
  }),
  status('vexed', {
    groups: ['mastery'],
    modifiers: [{ ...attacksAgainst('advantage'), when: BY_SOURCE }],
    endsOn: [{ event: 'attackRolled', as: 'target', if: BY_SOURCE }],
  }),
  status('slowed', { groups: ['mastery'], modifiers: [{ m: 'speed', add: { ft: -10 } }] }),
  status('shieldSpell', { groups: ['magical'], modifiers: [{ m: 'ac', add: 5 }] }),
  status('disengaged', {}),
  status('dashing', { modifiers: [{ m: 'speed', multiply: 2 }] }),
  // Hide: кончается своей атакой и сотворением заклинания (actionDeclared); Help: следующая проверка с преимуществом.
  status('hidden', {
    endsOn: [
      { event: 'attackRolled', as: 'actor' },
      { event: 'actionDeclared', as: 'actor', if: { p: 'action', isSpell: true } },
    ],
  }),
  status('assisted', {
    modifiers: [{ m: 'rollMode', on: { roll: 'check', ability: 'all' }, mode: 'advantage' }],
    endsOn: [{ event: 'checkRolled', as: 'actor' }],
  }),
  // Help «отвлечь»: следующая атака союзника помогавшего по носителю — с преимуществом.
  status('distracted', {
    modifiers: [{ ...attacksAgainst('advantage'), when: { p: 'relation', a: 'attacker', b: 'source', is: 'ally' } }],
    endsOn: [{ event: 'attackRolled', as: 'target', if: { p: 'relation', a: 'attacker', b: 'source', is: 'ally' } }],
  }),
];

const weapon = (
  id: string,
  w: Omit<NonNullable<ItemDef['weapon']>, 'kind'>,
  slots: ItemDef['slots'] = ['mainHand', 'offHand'],
): ItemDef => item(id, { kind: 'weapon', slots, weapon: { kind: id, ...w } });

const items: ItemDef[] = [
  weapon('longsword', {
    category: 'martial',
    range: 'melee',
    damage: '1d8',
    damageType: 'slashing',
    properties: ['versatile'],
    versatile: '1d10',
    mastery: 'sap',
  }),
  weapon('rapier', {
    category: 'martial',
    range: 'melee',
    damage: '1d8',
    damageType: 'piercing',
    properties: ['finesse'],
    mastery: 'vex',
  }),
  weapon('shortsword', {
    category: 'martial',
    range: 'melee',
    damage: '1d6',
    damageType: 'piercing',
    properties: ['finesse', 'light'],
    mastery: 'vex',
  }),
  weapon('scimitar', {
    category: 'martial',
    range: 'melee',
    damage: '1d6',
    damageType: 'slashing',
    properties: ['finesse', 'light'],
    mastery: 'nick',
  }),
  weapon('dagger', {
    category: 'simple',
    range: 'melee',
    damage: '1d4',
    damageType: 'piercing',
    properties: ['finesse', 'light', 'thrown'],
    rangeNormal: { ft: 20 },
    rangeLong: { ft: 60 },
    mastery: 'nick',
  }),
  weapon('greataxe', {
    category: 'martial',
    range: 'melee',
    damage: '1d12',
    damageType: 'slashing',
    properties: ['heavy', 'twoHanded'],
    mastery: 'cleave',
  }),
  weapon('quarterstaff', {
    category: 'simple',
    range: 'melee',
    damage: '1d6',
    damageType: 'bludgeoning',
    properties: ['versatile'],
    versatile: '1d8',
    mastery: 'topple',
  }),
  weapon('warhammer', {
    category: 'martial',
    range: 'melee',
    damage: '1d8',
    damageType: 'bludgeoning',
    properties: ['versatile'],
    versatile: '1d10',
    mastery: 'push',
  }),
  weapon('glaive', {
    category: 'martial',
    range: 'melee',
    damage: '1d10',
    damageType: 'slashing',
    properties: ['heavy', 'reach', 'twoHanded'],
    mastery: 'graze',
  }),
  weapon('greatsword', {
    category: 'martial',
    range: 'melee',
    damage: '2d6',
    damageType: 'slashing',
    properties: ['heavy', 'twoHanded'],
    mastery: 'graze',
  }),
  weapon(
    'lightCrossbow',
    {
      category: 'simple',
      range: 'ranged',
      damage: '1d8',
      damageType: 'piercing',
      properties: ['ammunition', 'loading', 'twoHanded'],
      rangeNormal: { ft: 80 },
      rangeLong: { ft: 320 },
      mastery: 'slow',
    },
    ['ranged'],
  ),
  weapon(
    'longbow',
    {
      category: 'martial',
      range: 'ranged',
      damage: '1d8',
      damageType: 'piercing',
      properties: ['ammunition', 'heavy', 'twoHanded'],
      rangeNormal: { ft: 150 },
      rangeLong: { ft: 600 },
      mastery: 'slow',
    },
    ['ranged'],
  ),
  item('shield', { kind: 'shield', slots: ['offHand'], shield: { bonus: 2 } }),
];

const ALL_MASTERIES = items.filter((i) => i.weapon).map((i) => i.id);

const WEAPON_DAMAGE = (hand: 'main' | 'off'): Effect => ({
  e: 'damage',
  amount: { sum: [{ weaponDamage: hand }, { abilityMod: 'attack' }] },
  type: 'weapon',
});

const SELF_UNTIL_END = { until: 'endOfTurn', whose: 'self', which: 'current' } as const;

const actions: ActionDef[] = [
  action('meleeAttack', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [WEAPON_DAMAGE('main')] },
  }),
  action('rangedAttack', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 600 } },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: { onHit: [WEAPON_DAMAGE('main')] },
  }),
  action('offhandAttack', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [WEAPON_DAMAGE('off')] },
  }),
  action('bite', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [{ e: 'damage', amount: { sum: [{ dice: '1d6' }, { abilityMod: 'str' }] }, type: 'piercing' }] },
  }),
  action('fireBolt', {
    tags: ['attack', 'spell', 'cantrip', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 120 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { dice: '1d10' }, type: 'fire' }] },
    spell: {
      level: 0,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      cantripScaling: { at: [5, 11, 17], damageDice: '1d10' },
    },
  }),
  action('magicMissile', {
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'creature', range: { ft: 120 }, count: 3, distinct: false },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'damage', amount: { sum: [{ dice: '1d4' }, 1] }, type: 'force' }] },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
  action('burningHands', {
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'area', shape: 'cone', size: { ft: 15 }, origin: 'self' },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '3d6' }, type: 'fire' }], onSaveSuccess: 'half' },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '1d6' } },
    },
  }),
  action('grease', {
    tags: ['spell'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'point', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'hazard', op: 'create', hazard: 'grease', at: 'point', radius: { m: 1.5 } }] },
    spell: { level: 1, school: 'conjuration', components: ['V', 'S', 'M'], duration: { minutes: 1 } },
  }),
  action('actionSurge', {
    tags: [],
    economy: 'free',
    costs: [{ res: 'actionSurge', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'resource', who: 'self', res: 'action', delta: 1 }] },
    limits: { per: 'turn', count: 1 },
  }),
  action('disengage', {
    tags: ['movement'],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'disengaged', duration: SELF_UNTIL_END }] },
  }),
  action('dash', {
    tags: ['movement'],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'dashing', duration: SELF_UNTIL_END }] },
  }),
  action('help', {
    tags: [],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'auto' },
    outcomes: {},
    variants: [
      {
        id: 'distract',
        name: 'test.action.help.distract',
        patch: {
          targeting: { type: 'creature', range: { ft: 5 } },
          outcomes: {
            always: [
              {
                e: 'applyStatus',
                to: 'target',
                status: 'distracted',
                duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
              },
            ],
          },
        },
      },
    ],
  }),
  // Прыжок: перенос в точку, провоцирует атаки по возможности по прямой.
  action('leap', {
    tags: ['movement'],
    economy: 'bonus',
    targeting: { type: 'point', range: { m: 6 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { m: 6 }, provokes: true }] },
  }),
  action('escapeGrapple', {
    tags: [],
    economy: 'action',
    requires: { p: 'hasStatus', who: 'self', status: 'grappled' },
    targeting: { type: 'creature', range: 'reach', filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' } },
    resolution: {
      kind: 'abilityCheck',
      ability: 'str',
      skill: 'athletics',
      dc: { formula: 'weaponMastery', of: 'target' },
    },
    outcomes: { onCheckSuccess: [{ e: 'removeStatus', from: 'self', status: 'grappled' }] },
  }),
  action('preserveLife', {
    tags: [],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: 15, upToPercentOfMax: 50 }] },
  }),
  action('oilBarrelBurst', {
    tags: ['harmful'],
    economy: 'free',
    targeting: { type: 'area', shape: 'sphere', size: { ft: 10 }, origin: 'point' },
    resolution: { kind: 'save', ability: 'dex', dc: 13 },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '3d6' }, type: 'fire' }], onSaveSuccess: 'half' },
  }),
];

const reactions: ReactionDef[] = [
  reaction('opportunityAttack', {
    window: 'leftReach',
    scope: { observerWithin: { ft: 5 } },
    if: { p: 'relation', a: 'observer', b: 'source', is: 'enemy' },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [{ e: 'attack', with: 'main', target: 'source' }],
  }),
  reaction('shield', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [{ p: 'attack' }, { p: 'outcome', is: 'hit' }] },
    cost: [
      { res: 'reaction', amount: 1 },
      { res: 'spellSlot', amount: 1, level: 'chosenSlot' },
    ],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [
      {
        e: 'applyStatus',
        to: 'self',
        status: 'shieldSpell',
        duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
      },
    ],
  }),
  // Окна документа 11 §8 — реакции-зонды для тестов (по форме реакций паков).
  // Hellish Rebuke: получил урон от врага — урон огнём атакующему.
  reaction('rebuke', {
    window: 'afterDamage',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [{ e: 'damage', to: 'attacker', amount: 5, type: 'fire' }],
  }),
  // Перед уроном по себе — 5 временных хитов.
  reaction('brace', {
    window: 'beforeDamage',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [{ e: 'tempHp', to: 'self', amount: 5 }],
  }),
  // Враг объявил действие против меня — +5 к КД до броска (как Shield, но в beforeAction).
  reaction('warding', {
    window: 'beforeAction',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
        { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [
      {
        e: 'applyStatus',
        to: 'self',
        status: 'shieldSpell',
        duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
      },
    ],
  }),
  // Своё попадание — +4 излучением (как Divine Smite), раз в ход.
  reaction('smite', {
    window: 'onHit',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
    cost: [],
    limit: { per: 'turn', count: 1 },
    prompt: 'auto',
    do: [{ e: 'damage', to: 'target', amount: 4, type: 'radiant' }],
  }),
  // Precision Attack: свой промах оружием — кость превосходства к броску.
  reaction('precision', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        { p: 'attack', via: 'weapon' },
        { p: 'outcome', is: 'miss' },
        { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
      ],
    },
    cost: [{ res: 'superiorityDice', amount: 1 }],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { dice: '1d8' } }],
  }),
  // Parry монстра: −2 к попавшей рукопашной атаке.
  reaction('parry', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        { p: 'attack', kind: 'melee' },
        { p: 'outcome', is: 'hit' },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: -2 }],
  }),
  // Riposte: враг промахнулся по мне рукопашной — атака по нему.
  reaction('riposte', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        { p: 'attack', kind: 'melee' },
        { p: 'outcome', is: 'miss' },
        { p: 'relation', a: 'self', b: 'defender', is: 'self' },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [{ e: 'attack', with: 'main', target: 'attacker' }],
  }),
];

const features: FeatureDef[] = [
  feature('sneakAttack', {
    origin: 'class',
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: { ref: 'sneakAttackEligible' },
        do: [
          {
            e: 'damage',
            to: 'target',
            amount: { table: 'sneakAttackDice', by: { classLevel: 'rogue' } },
            type: 'weapon',
          },
        ],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
];

const conditionDefs: ConditionDef[] = [
  {
    id: 'sneakAttackEligible',
    cond: {
      all: [
        { p: 'attack', via: 'weapon' },
        {
          any: [
            { p: 'attack', kind: 'ranged', via: 'weapon' },
            { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['finesse'] } },
          ],
        },
        { not: { p: 'rollHad', mode: 'disadvantage' } },
        {
          any: [
            { p: 'rollHad', mode: 'advantage' },
            { p: 'allyAdjacentTo', who: 'target', within: { ft: 5 }, excludeIncapacitated: true },
          ],
        },
      ],
    },
  },
];

const resources: ResourceDef[] = [
  { id: 'spellSlot', name: 'test.resource.spellSlot.name', ...prov, max: 0, recharge: 'longRest', levels: 9 },
  { id: 'actionSurge', name: 'test.resource.actionSurge.name', ...prov, max: 1, recharge: 'shortRest' },
  { id: 'superiorityDice', name: 'test.resource.superiorityDice.name', ...prov, max: 4, recharge: 'shortRest' },
];

const hazards: HazardDef[] = [
  hazard('grease', {
    layer: 'ground',
    difficultTerrain: true,
    transforms: { ignite: 'fire' },
    duration: { minutes: 1 },
  }),
  hazard('fire', {
    layer: 'ground',
    onEnter: [{ e: 'damage', to: 'target', amount: { dice: '1d4' }, type: 'fire' }],
    onTurnStart: [{ e: 'damage', to: 'target', amount: { dice: '1d4' }, type: 'fire' }],
    transforms: { douse: null },
    duration: { rounds: 3 },
  }),
];

const props: PropDef[] = [
  {
    ...named('prop', 'barrel_oil'),
    breakable: { ac: 10, hp: 5, breakOn: { damageTypes: ['fire'] }, burst: 'oilBarrelBurst' },
  },
];

const cls = (id: string, extra: Partial<ClassDef> = {}): ClassDef => ({
  ...named('class', id),
  hitDie: 10,
  primary: ['str'],
  saves: ['str', 'con'],
  proficiencies: { armor: [], weapons: ['simple', 'martial'], skills: { choose: 2, from: 'skills' } },
  subclassLevel: 3,
  levels: [],
  ...extra,
});

const classes: ClassDef[] = [
  cls('fighter'),
  cls('rogue', { saves: ['dex', 'int'] }),
  cls('wizard', { saves: ['int', 'wis'], spellcasting: { ability: 'int', progression: 'full', prepared: 'book' } }),
];

const template = (
  id: string,
  t: Partial<CreatureTemplate> & Pick<CreatureTemplate, 'abilities'>,
): CreatureTemplate => ({
  id,
  name: `test.creature.${id}.name`,
  ...prov,
  kind: 'character',
  size: 'medium',
  creatureType: 'humanoid',
  speed: { ft: 30 },
  hp: { max: 30 },
  proficiencies: { saves: [], skills: {}, weapons: ['simple', 'martial'], armor: [] },
  weaponMasteries: ALL_MASTERIES,
  modelKey: id,
  ...t,
});

const templates: CreatureTemplate[] = [
  template('duel.fighter', { abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 } }),
  template('duel.rogue', {
    abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 10, cha: 10 },
    features: ['sneakAttack'],
  }),
  template('duel.wizard', { abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 }, weaponMasteries: [] }),
  template('duel.brute', {
    kind: 'monster',
    abilities: { str: 14, dex: 10, con: 12, int: 8, wis: 10, cha: 8 },
    ac: { value: 14 },
    cr: 1,
    weaponMasteries: [],
  }),
  template('duel.wolf', {
    kind: 'monster',
    creatureType: 'beast',
    abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
    ac: { value: 13 },
    cr: 0.25,
    actions: ['bite'],
    weaponMasteries: [],
  }),
  template('duel.giant', {
    kind: 'monster',
    size: 'huge',
    abilities: { str: 20, dex: 8, con: 18, int: 6, wis: 10, cha: 6 },
    ac: { value: 12 },
    hp: { max: 100 },
    cr: 5,
    weaponMasteries: [],
  }),
];

function byId<T extends { id: string }>(list: T[]): Record<string, T> {
  return Object.fromEntries(list.map((x) => [x.id, x]));
}

export function duelContent(): ContentBundle {
  return {
    ...emptyContentBundle(),
    statuses: byId(statuses),
    items: byId(items),
    actions: byId(actions),
    reactions: byId(reactions),
    features: byId(features),
    conditionDefs: byId(conditionDefs),
    resources: byId(resources),
    hazards: byId(hazards),
    props: byId(props),
    classes: byId(classes),
    creatures: byId(templates),
    scaleTables: {
      sneakAttackDice: {
        id: 'sneakAttackDice',
        points: [
          { at: 1, value: '1d6' },
          { at: 3, value: '2d6' },
          { at: 5, value: '3d6' },
        ],
      },
    },
  };
}

const TEMPLATE_CLASS: Record<string, Creature['classes']> = {
  'duel.fighter': [{ classId: 'fighter', level: 3 }],
  'duel.rogue': [{ classId: 'rogue', level: 3 }],
  'duel.wizard': [{ classId: 'wizard', level: 3 }],
};

/** Существо по шаблону фикстуры. */
export function fighter(id: string, templateId: string, pos: Vec3, extra: Partial<Creature> = {}): Creature {
  const t = templates.find((x) => x.id === templateId);
  if (!t) throw new Error(`no template ${templateId}`);
  const party = t.kind === 'character';
  return {
    id,
    templateId,
    name: { text: id },
    faction: party ? 'party' : 'hostile',
    controller: party ? 'p1' : 'ai',
    pos,
    facing: 0,
    size: t.size,
    abilities: { ...t.abilities },
    classes: TEMPLATE_CLASS[templateId] ?? [],
    hp: { current: t.hp.max, max: t.hp.max, temp: 0 },
    resources: {},
    statuses: [],
    features: [...(t.features ?? [])],
    actions: ['meleeAttack', 'rangedAttack', 'offhandAttack', 'disengage', 'dash', 'help'],
    reactions: ['opportunityAttack'],
    proficiencies: { saves: [], skills: {}, weapons: ['simple', 'martial'], armor: [] },
    equipment: {},
    inventory: [],
    life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
    reactionPolicy: {},
    modelKey: templateId,
    ...extra,
  };
}

/** Состояние боя: порядок — по списку, ход у первого. */
export function duelState(creatures: Creature[], content: ContentBundle, seed = 'duel'): GameState {
  const state: GameState = {
    version: 1,
    rng: createRng(seed),
    seq: 0,
    mode: 'combat',
    houseRules: {
      ...DEFAULT_HOUSE_RULES,
      highGroundAdvantage: false,
      helpRevivesDowned: false,
      nat20AutoSuccessChecks: false,
    },
    mapId: 'test',
    props: {},
    hazards: [],
    entities: Object.fromEntries(creatures.map((c) => [c.id, c])),
    party: {
      members: creatures.filter((c) => c.faction === 'party').map((c) => c.id),
      leader: creatures[0]?.id ?? '',
      groups: [],
    },
    items: {},
    flags: {},
    xp: 0,
  };
  const first = creatures[0];
  if (first) {
    state.combat = {
      round: 1,
      order: creatures.map((c, i) => ({ entityId: c.id, initiative: 20 - i, tiebreak: 0 })),
      index: 0,
      turn: newTurnState(state, first.id, content),
    };
  }
  return state;
}

/** Передаёт ход существу `who` (свежая экономия хода). */
export function giveTurn(state: GameState, who: string, content: ContentBundle): void {
  if (!state.combat) throw new Error('no combat');
  state.combat.turn = newTurnState(state, who, content, state.combat.turn);
  state.combat.index = state.combat.order.findIndex((o) => o.entityId === who);
}

/** Экипирует экземпляр предмета. */
export function arm(state: GameState, who: string, slot: keyof Creature['equipment'], defId: string): string {
  const c = state.entities[who];
  if (!c) throw new Error(`no creature ${who}`);
  const itemId = `${who}.${slot}.${defId}`;
  state.items[itemId] = { id: itemId, defId };
  c.equipment[slot] = itemId;
  return itemId;
}

/** Ячейки заклинаний: `byLevel[i]` — ячейки круга i+1. */
export function slots(c: Creature, byLevel: number[]): void {
  const total = byLevel.reduce((s, n) => s + n, 0);
  c.resources.spellSlot = { current: total, max: total, byLevel: [...byLevel] };
}

/**
 * Сид, при котором последовательность бросков костей с гранями `sides` удовлетворяет `pred`
 * (так тест задаёт натуральные 17, 20, 1 и т.п.).
 */
export function seedWhere(sides: number[], pred: (rolls: number[]) => boolean, prefix = 's'): string {
  for (let i = 0; i < 200000; i++) {
    const seed = `${prefix}${i}`;
    const rng = createRng(seed);
    const rolls = sides.map((s) => rollDie(rng, s));
    if (pred(rolls)) return seed;
  }
  throw new Error('no seed');
}

/** Ставит RNG состояния на сид. */
export function reseed(state: GameState, seed: string): void {
  state.rng = createRng(seed);
}

export function eventsOf<T extends GameEvent['t']>(events: GameEvent[], t: T): Extract<GameEvent, { t: T }>[] {
  return events.filter((e): e is Extract<GameEvent, { t: T }> => e.t === t);
}

/** Карта для высоты и бочек: мини-карта A3 (платформа 3 м на x 8..12, z 0..6) с двумя бочками масла. */
export function duelMap() {
  return compileMap(
    makeMapDef({
      props: [
        { id: 'barrel1', kind: 'barrel_oil', pos: v(3, 0, 3), rotY: 0, hazardOnBreak: 'fire' },
        { id: 'barrel2', kind: 'barrel_oil', pos: v(4.5, 0, 3), rotY: 0, hazardOnBreak: 'fire' },
      ],
    }),
  );
}

export { v };
