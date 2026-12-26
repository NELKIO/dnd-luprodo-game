import type { ActionDef, Condition, DurationSpec, Effect, FeatureDef, Modifier, StatusDef } from '@luprodo/rules';
import { A, END_OF_MY_TURN, START_OF_MY_NEXT_TURN, WEAPON_DAMAGE } from './shared';

const minute = { minutes: 1 };
const ten = { minutes: 10 };
const icon = (id: string) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const cost = (res: string, amount = 1) => ({ res, amount });
const has = (status: string): Condition => ({ p: 'hasStatus', who: 'self', status });
const ally: Condition = { p: 'relation', a: 'self', b: 'target', is: 'ally' };
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const friendly: Condition = { any: [ally, { p: 'relation', a: 'self', b: 'target', is: 'self' }] };
const aura = { type: 'area', shape: 'emanation', size: { ft: 30 }, origin: 'self', filter: enemy } as const;
const apply = (status: string, duration: DurationSpec = minute, to: 'self' | 'target' = 'self'): Effect => ({
  e: 'applyStatus',
  status,
  duration,
  to,
});
const grant = (action: string, until: DurationSpec = END_OF_MY_TURN): Effect => ({
  e: 'grantAction',
  action,
  until,
  uses: 1,
});
const feature = (id: string, data: Partial<FeatureDef> = {}) => A.feature(id, { origin: 'subclass', ...data });
const active = (id: string, pool = false) =>
  feature(id, { grants: { actions: [id], ...(pool ? { resources: [{ res: id, max: 1 }] } : {}) } });
const tagged = (id: string) => feature(id, { modifiers: [{ m: 'tag', tags: [id] }] });
const afterRage = (id: string, effect: Effect) =>
  feature(id, { triggers: [{ on: 'actionResolved', as: 'actor', if: { p: 'action', id: 'rage' }, do: [effect] }] });
const spell: Condition = { p: 'action', isSpell: true };
const status = (id: string, body: Partial<StatusDef> = {}) => A.status(id, { icon: icon(id), ...body });
const flight: Modifier = { m: 'tag', tags: ['flying', 'ignoreDifficultTerrain'] };
const stance = (id: string, body: Partial<StatusDef>) =>
  status(id, { stacking: { key: 'powerOfTheWilds', policy: 'replace' }, ...body });
const action = (id: string, body: Partial<ActionDef>) =>
  A.action(id, {
    icon: icon(id),
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [apply(id)] },
    ...body,
  });
const jump = (id: string, ft: number, body: Partial<ActionDef>) =>
  action(id, {
    tags: ['movement'],
    targeting: { type: 'point', range: { ft } },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft } }] },
    ...body,
  });
const resistance = (types: Extract<Modifier, { m: 'resistance' }>['types'], when?: Condition): Modifier => ({
  m: 'resistance',
  types,
  level: 'resist',
  ...(when ? { when } : {}),
});
const castSchool = (spellSchool: string): Condition => ({ p: 'action', isSpell: true, spellSchool, spentSlot: true });
const variants = (id: string, options: Record<string, Partial<ActionDef>>) =>
  Object.entries(options).map(([name, patch]) => A.variant(id, name, patch));
const flesh = (...effects: string[]): Partial<ActionDef> => ({
  costs: [cost('sorceryPoints', effects.length)],
  outcomes: { always: effects.map((id) => apply(id, ten)) },
});
const charge = (id: string) => ({ costs: [cost(id)] });
const forms = ['wildFalcon', 'wildLion', 'wildRam'];
const prepared = (id: string) =>
  action(id, { economy: 'free', requires: { not: has(id) }, outcomes: { always: [apply(id, END_OF_MY_TURN)] } });

export const capResources = [
  'intimidatingPresence',
  'rageOfTheGods',
  'unbreakableMajesty',
  'dragonWings',
  'tranceOfOrder',
  'hurlThroughHell',
  'searingVengeance',
  'grandCarillon',
].map((id) =>
  A.resource(id, {
    max: 1,
    recharge: ['grandCarillon', 'unbreakableMajesty'].includes(id) ? 'shortRest' : 'longRest',
    ui: { panel: true },
  }),
);
export const capFeatures = [
  active('intimidatingPresence', true),
  afterRage('powerOfTheWilds', grant('powerOfTheWilds')),
  feature('travelAlongTheTree', {
    grants: { actions: ['travelAlongTheTree'] },
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: { p: 'action', id: 'rage' },
        do: [apply('treeOpening', END_OF_MY_TURN)],
      },
    ],
  }),
  feature('rageOfTheGods', {
    grants: { actions: ['rageOfTheGods'], reactions: ['rageOfTheGods'], resources: [{ res: 'rageOfTheGods', max: 1 }] },
  }),
  feature('peerlessSkill', { grants: { reactions: ['peerlessSkill'] } }),
  feature('leadingEvasion', {
    aura: { radius: { ft: 5 }, affects: 'allies', modifiers: [{ m: 'tag', tags: ['evasion'] }] },
  }),
  active('unbreakableMajesty', true),
  tagged('battleMagic'),
  feature('lunarForm', {
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: has('wildShape'),
        limit: { per: 'turn', count: 1 },
        do: [{ e: 'damage', to: 'target', type: 'radiant', amount: { dice: '2d10' } }],
      },
    ],
  }),
  active('naturesSanctuary'),
  active('oceanicGift'),
  tagged('fullOfStars'),
  active('dragonWings', true),
  active('revelationInFlesh'),
  active('tranceOfOrder', true),
  tagged('controlledChaos'),
  feature('hurlThroughHell', {
    grants: { reactions: ['hurlThroughHell'], resources: [{ res: 'hurlThroughHell', max: 1 }] },
  }),
  feature('bewitchingMagic', {
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: { any: [castSchool('illusion'), castSchool('enchantment')] },
        do: [grant('bewitchingMagic')],
      },
    ],
  }),
  feature('searingVengeance', { grants: { resources: [{ res: 'searingVengeance', max: 1 }] } }),
  active('createThrall'),
  active('overchannel'),
  feature('spellResistance', {
    modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'advantage', when: spell }, resistance('all', spell)],
  }),
  // The resource belongs to extended-2024; its portentCount scale table supplies the third die.
  tagged('greaterPortent'),
  feature('illusoryReality', {
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: { p: 'action', spellSchool: 'illusion', spellLevelMin: 1 },
        limit: { per: 'turn', count: 1 },
        do: [grant('illusoryReality')],
      },
    ],
  }),
  active('grandCarillon', true),
];
export const capStatuses = [
  status('intimidatingPresence', {
    implies: ['frightened'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { formula: 'strength', of: 'source' } }],
  }),
  stance('wildFalcon', {
    modifiers: [
      {
        ...flight,
        when: { all: [has('rage'), { p: 'armor', who: 'self', is: 'none' }, { p: 'isOwnTurn', who: 'self' }] },
      },
    ],
  }),
  stance('wildLion', {
    auras: [
      {
        radius: { ft: 5 },
        affects: 'enemies',
        when: { p: 'hasStatus', who: 'source', status: 'rage' },
        modifiers: [
          {
            m: 'rollMode',
            mode: 'disadvantage',
            on: { roll: 'attack', side: 'by' },
            when: { p: 'relation', a: 'source', b: 'target', is: 'ally' },
          },
        ],
      },
    ],
  }),
  stance('wildRam', {
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: {
          all: [has('rage'), { p: 'attack', kind: 'melee' }, { p: 'size', who: 'target', cmp: '<=', size: 'large' }],
        },
        do: [apply('prone', 'permanent', 'target')],
      },
    ],
  }),
  status('oceanicGift', {
    auras: [{ id: 'seaAura', radius: { ft: 10 }, affects: 'enemies', modifiers: [{ m: 'speed', add: { ft: -5 } }] }],
  }),
  status('treeOpening'),
  status('rageOfTheGods', { modifiers: [flight, resistance(['necrotic', 'psychic', 'radiant'])] }),
  status('unbreakableMajesty'),
  status('draconicWings', { modifiers: [flight] }),
  status('fleshFlight', { modifiers: [flight, { m: 'tag', tags: ['hover'] }] }),
  status('fleshSight', { modifiers: [{ m: 'sense', sense: 'truesight', range: { ft: 60 } }] }),
  status('fleshFlow', {
    modifiers: [
      { m: 'tag', tags: ['ignoreDifficultTerrain'] },
      { m: 'speed', add: { ft: 10 } },
      { m: 'conditionImmunity', conditions: ['grappled'] },
    ],
    triggers: [{ on: 'statusApplied', do: [{ e: 'removeStatus', from: 'self', status: 'grappled' }] }],
  }),
  status('tranceOfOrder', { modifiers: [{ m: 'minRoll', on: { roll: 'd20Test' }, min: 10 }] }),
  status('createThrall'),
  status('overchannel'),
  status('hellPassage', { visibility: { portrait: false, log: false }, stacking: { policy: 'stackInstances' } }),
];
const inVines: Condition = {
  any: [
    { p: 'relation', a: 'source', b: 'self', is: 'ally' },
    { p: 'relation', a: 'source', b: 'self', is: 'self' },
  ],
};
export const capHazards = [
  A.hazard('naturesSanctuary', {
    layer: 'cloud',
    duration: minute,
    modifiers: [
      { m: 'ac', add: 2, when: inVines },
      { m: 'rollBonus', on: { roll: 'save', ability: 'dex' }, value: 2, when: inVines },
      resistance(['fire'], inVines),
    ],
  }),
];
export const capActions = [
  action('intimidatingPresence', {
    ...charge('intimidatingPresence'),
    tags: ['harmful'],
    targeting: aura,
    resolution: { kind: 'save', ability: 'wis', dc: { formula: 'strength' } },
    outcomes: { onSaveFail: [apply('intimidatingPresence', minute, 'target')] },
  }),
  action('powerOfTheWilds', {
    economy: 'free',
    requires: has('rage'),
    outcomes: { always: [apply('wildFalcon')] },
    variants: forms.map((id) => A.variant('powerOfTheWilds', id, { outcomes: { always: [apply(id)] } })),
  }),
  jump('travelAlongTheTree', 60, {
    requires: has('rage'),
    variants: variants('travelAlongTheTree', { solo: {}, group: {} }),
  }),
  action('rageOfTheGods', { ...charge('rageOfTheGods'), economy: 'free', requires: has('rage') }),
  action('unbreakableMajesty', charge('unbreakableMajesty')),
  action('battleMagic', {
    tags: ['attack', 'weapon', 'harmful'],
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [WEAPON_DAMAGE] },
    variants: variants('battleMagic', {
      melee: {},
      ranged: {
        targeting: { type: 'creature', range: { ft: 80 } },
        resolution: { kind: 'attack', attack: 'rangedWeapon' },
      },
    }),
  }),
  action('naturesSanctuary', {
    economy: 'action',
    costs: [cost('wildShape')],
    limits: { per: 'longRest', count: 1 },
    targeting: { type: 'point', range: { ft: 60 } },
    outcomes: {
      once: [
        {
          e: 'hazard',
          op: 'create',
          at: 'point',
          hazard: 'naturesSanctuary',
          shape: 'cube',
          radius: { ft: 7.5 },
          duration: minute,
        },
        { e: 'grantAction', action: 'moveSanctuary', until: minute },
      ],
    },
  }),
  action('moveSanctuary', {
    targeting: { type: 'point', range: { ft: 600 } },
    outcomes: { once: [{ e: 'hazard', op: 'move', hazard: 'naturesSanctuary', maxDistance: { ft: 60 } }] },
  }),
  action('oceanicGift', {
    targeting: { type: 'creature', range: { ft: 60 }, filter: ally },
    costs: [cost('wildShape')],
    variants: variants('oceanicGift', { ally: {}, both: { costs: [cost('wildShape', 2)] } }),
    outcomes: { always: [apply('oceanicGift', ten, 'target')] },
  }),
  action('dragonWings', { ...charge('dragonWings'), outcomes: { always: [apply('draconicWings', { hours: 1 })] } }),
  action('revelationInFlesh', {
    ...flesh('fleshFlight'),
    variants: variants('revelationInFlesh', {
      flight: flesh('fleshFlight'),
      sight: flesh('fleshSight'),
      flow: flesh('fleshFlow'),
      flightSight: flesh('fleshFlight', 'fleshSight'),
      flightFlow: flesh('fleshFlight', 'fleshFlow'),
      sightFlow: flesh('fleshSight', 'fleshFlow'),
      all: flesh('fleshFlight', 'fleshSight', 'fleshFlow'),
    }),
  }),
  action('tranceOfOrder', charge('tranceOfOrder')),
  jump('bewitchingMagic', 30, { economy: 'free' }),
  prepared('createThrall'),
  prepared('overchannel'),
  action('illusoryReality', {
    limits: { per: 'shortRest', count: 1 },
    targeting: { type: 'point', range: { ft: 60 } },
    outcomes: {
      once: [
        {
          e: 'hazard',
          op: 'create',
          at: 'point',
          hazard: 'wallOfForce',
          shape: 'line',
          radius: { ft: 10 },
          width: { ft: 1 },
          duration: minute,
        },
      ],
    },
  }),
  action('grandCarillon', {
    ...charge('grandCarillon'),
    economy: 'action',
    tags: ['harmful'],
    targeting: aura,
    resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
    outcomes: {
      once: [{ e: 'useAction', action: 'carillonChime', free: true }],
      onSaveFail: [
        { e: 'damage', amount: { dice: '6d8' }, type: 'thunder' },
        { e: 'damage', amount: { dice: '4d8' }, type: 'radiant' },
        { e: 'move', who: 'target', from: 'self', kind: 'push', d: { ft: 15 } },
        apply('stunned', START_OF_MY_NEXT_TURN, 'target'),
      ],
      onSaveSuccess: 'half',
    },
  }),
  action('carillonChime', {
    economy: 'free',
    targeting: { ...aura, filter: friendly },
    outcomes: {
      always: [
        { e: 'tempHp', to: 'target', amount: { mul: [{ level: { class: 'wizard' } }, 2] } },
        { e: 'removeStatus', from: 'target', status: 'frightened' },
        { e: 'removeStatus', from: 'target', status: 'charmed' },
      ],
    },
  }),
];
export const capReactions = [
  A.reaction('peerlessSkill', {
    icon: 'peerless-skill',
    window: 'afterRoll',
    prompt: 'ask',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
    cost: [cost('bardicInspiration')],
    do: [{ e: 'adjustRoll', add: { resourceDie: 'bardicInspiration' } }],
  }),
  A.reaction('rageOfTheGods', {
    icon: 'rage-of-the-gods',
    window: 'reducedToZero',
    prompt: 'ask',
    scope: { observerWithin: { ft: 30 } },
    if: {
      all: [
        has('rageOfTheGods'),
        ally,
        { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { ft: 30 } },
        { p: 'hp', who: 'target', cmp: '<=', value: 0 },
      ],
    },
    cost: [cost('reaction')],
    do: [{ e: 'heal', to: 'target', amount: { dice: '1d12' } }],
  }),
  A.reaction('hurlThroughHell', {
    icon: 'hurl-through-hell',
    window: 'onHit',
    prompt: 'ask',
    scope: 'self',
    if: { all: [enemy, { p: 'relation', a: 'self', b: 'attacker', is: 'self' }] },
    cost: [cost('hurlThroughHell')],
    do: [
      {
        e: 'save',
        ability: 'cha',
        who: 'target',
        dc: { spellSave: 'self' },
        onFail: [
          {
            e: 'if',
            cond: { not: { p: 'creatureType', who: 'target', in: ['fiend'] } },
            // biome-ignore lint/suspicious/noThenProperty: conditional effect
            then: [{ e: 'damage', to: 'target', type: 'psychic', amount: { dice: '8d10' }, crit: 'none' }],
          },
          apply('hellPassage', END_OF_MY_TURN, 'target'),
        ],
      },
    ],
  }),
];
