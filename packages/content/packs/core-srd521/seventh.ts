import type { ActionDef, Condition, DurationSpec, Effect, SpellInfo, Targeting, ValueExpr } from '@luprodo/rules';
import { abilities } from '../../src/pack';
import { A, SLOT, SPELL_MOD } from './shared';

const minute = { minutes: 1 };
const hour = { minutes: 60 };
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const friendly: Condition = {
  any: [
    { p: 'relation', a: 'self', b: 'target', is: 'ally' },
    { p: 'relation', a: 'self', b: 'target', is: 'self' },
  ],
};
const dc = { spellSave: 'self' } as const;
const point = (ft: number): Targeting => ({ type: 'point', range: { ft } });
const target = (ft: number): Targeting => ({ type: 'creature', range: { ft }, filter: enemy });
const self = { type: 'self' } as const;
const icon = (id: string) =>
  id
    .replace('mordenkainenSword', 'arcaneSword')
    .replace('MordenkainenSword', 'ArcaneSword')
    .replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
const status = (id: string): Effect => ({ e: 'applyStatus', to: 'self', status: id, duration: 'concentration' });
const zone = (hazard: string, ft: number, triggerOnCreate = false): Effect => ({
  e: 'hazard',
  op: 'create',
  at: 'point',
  hazard,
  radius: { ft },
  triggerOnCreate,
});
function spell(
  id: string,
  lists: string[],
  school: string,
  components: SpellInfo['components'],
  targeting: Targeting,
  outcomes: ActionDef['outcomes'],
  options: {
    resolution?: ActionDef['resolution'];
    duration?: DurationSpec;
    concentration?: boolean;
    beneficial?: boolean;
    bonus?: boolean;
    upcast?: SpellInfo['upcast'];
    variants?: ActionDef['variants'];
  } = {},
): ActionDef {
  return A.action(id, {
    icon: icon(id),
    tags: [
      'spell',
      ...(options.beneficial ? [] : ['harmful' as const]),
      ...(options.resolution?.kind === 'attack' ? ['attack' as const] : []),
    ],
    economy: options.bonus ? 'bonus' : 'action',
    costs: SLOT,
    targeting,
    resolution: options.resolution ?? { kind: 'auto' },
    outcomes,
    spell: {
      level: 7,
      lists,
      school,
      components,
      duration: options.duration ?? (options.concentration ? minute : 'instant'),
      ...(options.concentration ? { concentration: true } : {}),
      ...(options.upcast ? { upcast: options.upcast } : {}),
    },
    ...(options.variants ? { variants: options.variants } : {}),
  });
}
const cage = (box: boolean): ActionDef['outcomes'] => ({
  once: [
    {
      e: 'hazard',
      op: 'create',
      at: 'point',
      hazard: box ? 'forcecageBox' : 'forcecage',
      radius: { ft: box ? 5 : 10 },
      shape: 'cube',
    },
  ],
});
const swordHit: Effect = { e: 'damage', type: 'force', amount: { sum: [{ dice: '4d12' }, SPELL_MOD] } };
const swordAttack = { kind: 'attack', attack: 'meleeSpell' } as const;
const dex = { kind: 'save', ability: 'dex', dc } as const;
const vsm: SpellInfo['components'] = ['V', 'S', 'M'];
const elementalists = ['druid', 'sorcerer', 'wizard'];
const arcanists = ['sorcerer', 'warlock', 'wizard'];
const condition = (id: string, duration: DurationSpec): Effect => ({ e: 'applyStatus', status: id, duration });
function branch(cond: Condition, success: Effect[], otherwise: Effect[] = []): Effect {
  // biome-ignore lint/suspicious/noThenProperty: effect branch
  return { e: 'if', cond, then: success, else: otherwise };
}
const hp = (value: number): Condition => ({ p: 'hp', who: 'target', cmp: '<=', value });
const divineWord = branch(
  hp(20),
  [{ e: 'kill' }],
  [
    branch(
      hp(30),
      ['deafened', 'blinded', 'stunned'].map((id) => condition(id, hour)),
      [
        branch(
          hp(40),
          ['deafened', 'blinded'].map((id) => condition(id, { minutes: 10 })),
          [branch(hp(50), [condition('deafened', minute)])],
        ),
      ],
    ),
  ],
);

export const seventhSpells: ActionDef[] = [
  spell('forcecage', ['bard', 'warlock', 'wizard'], 'evocation', vsm, point(100), cage(false), {
    duration: hour,
    concentration: true,
    variants: [A.variant('forcecage', 'bars', {}), A.variant('forcecage', 'box', { outcomes: cage(true) })],
  }),
  spell(
    'fireStorm',
    ['cleric', 'druid', 'sorcerer'],
    'evocation',
    ['V', 'S'],
    { type: 'area', shape: 'sphere', size: { ft: 30 }, origin: 'point', range: { ft: 120 } },
    { onSaveFail: [{ e: 'damage', type: 'fire', amount: { dice: '7d10' } }], onSaveSuccess: 'half' },
    { resolution: dex },
  ),
  spell(
    'fingerOfDeath',
    arcanists,
    'necromancy',
    ['V', 'S'],
    target(60),
    { onSaveFail: [{ e: 'damage', type: 'necrotic', amount: { sum: [{ dice: '7d8' }, 30] } }], onSaveSuccess: 'half' },
    { resolution: { kind: 'save', ability: 'con', dc } },
  ),
  // Each target rolls its own rays before its save (combat/seventh.ts).
  spell(
    'prismaticSpray',
    ['bard', 'sorcerer', 'wizard'],
    'evocation',
    ['V', 'S'],
    { type: 'area', shape: 'cone', size: { ft: 60 }, origin: 'self' },
    { onSaveSuccess: 'half' },
    { resolution: dex },
  ),
  spell(
    'delayedBlastFireball',
    ['sorcerer', 'wizard'],
    'evocation',
    vsm,
    point(120),
    { once: [status('delayedBlastFireball'), zone('delayedBlastFireball', 20)] },
    { concentration: true, upcast: { perSlotAbove: { damageDice: '1d6' } } },
  ),
  spell(
    'reverseGravity',
    elementalists,
    'transmutation',
    vsm,
    point(100),
    { once: [zone('reverseGravity', 50, true)] },
    { concentration: true },
  ),
  spell(
    'mordenkainenSword',
    ['bard', 'wizard'],
    'evocation',
    vsm,
    target(90),
    {
      once: [status('mordenkainenSword'), zone('mordenkainenSword', 5)],
      onHit: [swordHit],
    },
    { concentration: true, resolution: swordAttack },
  ),
  spell(
    'crownOfStars',
    arcanists,
    'evocation',
    ['V', 'S'],
    self,
    { always: [{ e: 'applyStatus', status: 'crownOfStars', duration: hour, params: { stars: 7 } }] },
    { duration: hour, beneficial: true, upcast: { perSlotAbove: { targets: 2 } } },
  ),
  spell(
    'powerWordFortify',
    ['bard', 'cleric'],
    'enchantment',
    ['V'],
    { type: 'creature', range: { ft: 60 }, count: 6, distinct: true, filter: friendly },
    { always: [{ e: 'tempHp', amount: 120 }] },
    { beneficial: true },
  ),
  spell(
    'conjureCelestial',
    ['cleric'],
    'conjuration',
    ['V', 'S'],
    point(90),
    { once: [status('conjureCelestial'), zone('conjureCelestial', 10, true)] },
    { duration: { minutes: 10 }, concentration: true, upcast: { perSlotAbove: { damageDice: '1d12' } } },
  ),
  spell(
    'regenerate',
    ['bard', 'cleric', 'druid'],
    'transmutation',
    vsm,
    { type: 'creature', range: 'touch', filter: friendly },
    { always: [{ e: 'heal', amount: { sum: [{ dice: '4d8' }, 15] } }, condition('regenerate', hour)] },
    { beneficial: true, duration: hour },
  ),
  spell(
    'divineWord',
    ['cleric'],
    'evocation',
    ['V'],
    {
      type: 'area',
      shape: 'emanation',
      size: { ft: 30 },
      origin: 'self',
      filter: { all: [enemy, { not: { p: 'hasCondition', who: 'target', condition: 'deafened' } }] },
    },
    {
      onSaveFail: [
        divineWord,
        branch({ p: 'creatureType', who: 'target', in: ['celestial', 'elemental', 'fey', 'fiend'] }, [
          { e: 'applyStatus', status: 'banished', duration: { hours: 24 }, params: { permanent: true } },
        ]),
      ],
    },
    { bonus: true, resolution: { kind: 'save', ability: 'cha', dc } },
  ),
  spell(
    'whirlwind',
    elementalists,
    'evocation',
    vsm,
    point(120),
    { once: [status('whirlwind'), zone('whirlwind', 10, true)] },
    { concentration: true },
  ),
];

const grants = {
  delayedBlastFireball: 'detonateFireball',
  mordenkainenSword: 'strikeMordenkainenSword',
  crownOfStars: 'launchStar',
  conjureCelestial: 'moveCelestial',
  whirlwind: 'moveWhirlwind',
  whirlwindCaught: 'escapeWhirlwind',
};
export const seventhStatuses = [
  ...Object.entries(grants).map(([id, action]) =>
    A.status(id, {
      icon: icon(id),
      groups: ['magical'],
      ...(id === 'whirlwindCaught' ? { implies: ['restrained' as const] } : {}),
      modifiers: [{ m: 'grant', actions: [action] }],
    }),
  ),
  A.status('gravitySuspended', { icon: 'gravity-suspended', groups: ['magical'], modifiers: [{ m: 'speed', set: 0 }] }),
  A.status('regenerate', {
    icon: 'regenerate',
    groups: ['magical'],
    triggers: [{ on: 'turnStart', do: [{ e: 'heal', amount: 1 }] }],
  }),
  A.status('indigoRay', {
    icon: 'indigo-ray',
    groups: ['magical'],
    implies: ['restrained'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'con', dc: { spellSave: 'source' } }],
  }),
  A.status('violetRay', {
    icon: 'violet-ray',
    groups: ['magical'],
    implies: ['blinded'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' } }],
  }),
];
const requires = (status: string): Condition => ({ p: 'hasStatus', who: 'self', status });
export const seventhActions: ActionDef[] = [
  A.action('detonateFireball', {
    icon: 'detonate-fireball',
    tags: ['harmful'],
    economy: 'free',
    requires: { p: 'isConcentrating', who: 'self', actions: ['delayedBlastFireball'] },
    targeting: self,
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'endConcentration', who: 'self' }] },
  }),
  A.action('launchStar', {
    icon: 'launch-star',
    tags: ['harmful', 'attack'],
    economy: 'bonus',
    requires: requires('crownOfStars'),
    targeting: target(120),
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [{ e: 'damage', type: 'radiant', amount: { dice: '4d12' } }] },
  }),
  A.action('strikeMordenkainenSword', {
    icon: icon('strikeMordenkainenSword'),
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    requires: requires('mordenkainenSword'),
    targeting: target(30),
    resolution: swordAttack,
    outcomes: { onHit: [swordHit] },
  }),
  ...(['conjureCelestial', 'whirlwind'] as const).map((hazard) =>
    A.action(grants[hazard], {
      icon: icon(grants[hazard]),
      tags: [],
      economy: hazard === 'whirlwind' ? 'action' : 'bonus',
      requires: requires(hazard),
      targeting: point(hazard === 'whirlwind' ? 120 : 90),
      resolution: { kind: 'auto' },
      outcomes: { once: [{ e: 'hazard', op: 'move', hazard, maxDistance: { ft: 30 }, triggerOnEnter: true }] },
    }),
  ),
  A.action('escapeWhirlwind', {
    icon: 'escape-whirlwind',
    tags: [],
    economy: 'action',
    requires: requires('whirlwindCaught'),
    targeting: self,
    resolution: { kind: 'abilityCheck', ability: 'str', skill: 'athletics', dc: { spellSave: 'source' } },
    outcomes: { onCheckSuccess: [{ e: 'removeStatus', status: 'whirlwindCaught' }] },
  }),
  A.action('zombieSlam', {
    icon: 'zombie-slam',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach', filter: enemy },
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: { onHit: [{ e: 'damage', type: 'bludgeoning', amount: { sum: [{ dice: '1d6' }, 1] } }] },
  }),
];
export const seventhCreatures = [
  A.creature('zombie', {
    kind: 'monster',
    creatureType: 'undead',
    size: 'medium',
    tags: ['summon'],
    cr: 0.25,
    abilities: abilities(13, 6, 16, 3, 6, 5),
    speed: { ft: 20 },
    ac: { value: 8 },
    hp: { max: 15 },
    immunities: ['poison'],
    conditionImmunities: ['poisoned', 'exhaustion'],
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    proficiencies: { saves: ['wis'], skills: {}, armor: [], weapons: [] },
    actions: ['zombieSlam', 'dash', 'disengage', 'escapeGrapple'],
    modelKey: 'skeleton',
    portrait: 'skeleton',
  }),
];
export const seventhTables = [4, 6].map((base) =>
  A.table(
    `celestialDice${base}`,
    [7, 8, 9].map((at) => ({ at, value: `${base + at - 7}d12` })),
  ),
);
function saveHalf(type: 'bludgeoning' | 'radiant', amount: ValueExpr): Effect {
  return {
    e: 'save',
    who: 'target',
    ability: 'dex',
    dc,
    onFail: [{ e: 'damage', type, amount }],
    onSuccess: [{ e: 'damage', type, amount: { half: amount } }],
  };
}
const celestial = [
  branch(
    friendly,
    [{ e: 'heal', amount: { sum: [{ table: 'celestialDice4', by: 'slotLevel' }, SPELL_MOD] } }],
    [branch(enemy, [saveHalf('radiant', { table: 'celestialDice6', by: 'slotLevel' })])],
  ),
];
const whirlwind: Effect[] = [
  saveHalf('bludgeoning', { dice: '10d6' }),
  branch(
    {
      all: [
        { p: 'size', who: 'target', cmp: '<=', size: 'large' },
        { not: { p: 'hasStatus', who: 'target', status: 'whirlwindCaught' } },
      ],
    },
    [{ e: 'save', ability: 'str', who: 'target', dc, onFail: [condition('whirlwindCaught', 'concentration')] }],
  ),
];
export const seventhHazards = [
  A.hazard('forcecage', { layer: 'cloud', blocksMovement: true }),
  A.hazard('forcecageBox', { layer: 'cloud', blocksMovement: true, blocksProjectiles: true }),
  A.hazard('delayedBlastFireball', { layer: 'cloud' }),
  A.hazard('mordenkainenSword', { layer: 'cloud' }),
  A.hazard('conjureCelestial', { layer: 'cloud', oncePerTurn: true, onEnter: celestial, onTurnEnd: celestial }),
  A.hazard('whirlwind', { layer: 'cloud', oncePerTurn: true, onEnter: whirlwind, onTurnStart: whirlwind }),
  A.hazard('reverseGravity', {
    layer: 'cloud',
    oncePerTurn: true,
    onEnter: [
      branch({ not: { p: 'hasTag', who: 'target', tag: 'flying' } }, [
        { e: 'save', who: 'target', ability: 'dex', dc, onFail: [condition('gravitySuspended', 'concentration')] },
      ]),
    ],
  }),
];
