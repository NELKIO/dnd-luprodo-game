import type {
  Ability,
  ActionDef,
  Condition,
  DamageType,
  DurationSpec,
  Effect,
  SpellInfo,
  Targeting,
} from '@luprodo/rules';
import { A, SLOT } from './shared';

const minute = { minutes: 1 };
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const target = (ft: number): Targeting => ({ type: 'creature', range: { ft }, filter: enemy });
const self = { type: 'self' } as const;
const dc = { spellSave: 'self' } as const;
const icon = (id: string) => id.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
const save = (ability: Ability): ActionDef['resolution'] => ({ kind: 'save', ability, dc });
const apply = (status: string, duration: DurationSpec = 'concentration'): Effect => ({
  e: 'applyStatus',
  status,
  duration,
});
const area = (ft: number, filter?: Condition): Extract<Targeting, { type: 'area' }> => ({
  type: 'area',
  shape: 'sphere',
  origin: 'point',
  range: { ft: 120 },
  size: { ft },
  ...(filter ? { filter } : {}),
});
const damage = (type: DamageType, dice: string): Effect => ({ e: 'damage', type, amount: { dice } });
const zone = (hazard: string, ft: number): ActionDef['outcomes'] => ({
  once: [
    { e: 'hazard', op: 'create', at: 'point', hazard, radius: { ft }, triggerOnCreate: hazard !== 'maddeningDarkness' },
  ],
});
const point: Targeting = { type: 'point', range: { ft: 120 } };
const arcanists = ['bard', 'sorcerer', 'warlock', 'wizard'];
const elements = ['cleric', 'druid', 'sorcerer'];
const mind = ['bard', 'druid', 'warlock', 'wizard'];
function spell(
  id: string,
  lists: string[],
  school: string,
  targeting: Targeting,
  outcomes: ActionDef['outcomes'],
  options: {
    resolution?: ActionDef['resolution'];
    components?: SpellInfo['components'];
    beneficial?: boolean;
    concentration?: boolean;
    duration?: DurationSpec;
  } = {},
): ActionDef {
  return A.action(id, {
    icon: icon(id),
    tags: options.beneficial ? ['spell'] : ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting,
    resolution: options.resolution ?? { kind: 'auto' },
    outcomes,
    spell: {
      level: 8,
      lists,
      school,
      components: options.components ?? ['V', 'S', 'M'],
      duration: options.duration ?? (options.concentration ? minute : 'instant'),
      ...(options.concentration ? { concentration: true } : {}),
    },
  });
}
const stun: Effect = {
  e: 'if',
  cond: { p: 'hp', who: 'target', cmp: '<=', value: 150 },
  // biome-ignore lint/suspicious/noThenProperty: effect branch
  then: [apply('powerWordStun', 'permanent')],
  else: [apply('wordHalt', { until: 'startOfTurn', whose: 'self', which: 'next' })],
};
export const eighthSpells = [
  spell('powerWordStun', arcanists, 'enchantment', target(60), { always: [stun] }, { components: ['V'] }),
  spell(
    'antimagicField',
    ['cleric', 'wizard'],
    'abjuration',
    self,
    { always: [apply('antimagicField')] },
    { beneficial: true, concentration: true, duration: { hours: 1 } },
  ),
  spell(
    'holyAura',
    ['cleric'],
    'abjuration',
    self,
    { always: [apply('holyAura')] },
    { beneficial: true, concentration: true },
  ),
  spell(
    'mindBlank',
    ['bard', 'wizard'],
    'abjuration',
    { type: 'creature', range: 'touch', filter: { not: enemy } },
    { always: [apply('mindBlank', { hours: 24 })] },
    { beneficial: true, duration: { hours: 24 }, components: ['V', 'S'] },
  ),
  spell(
    'dominateMonster',
    arcanists,
    'enchantment',
    target(60),
    { onSaveFail: [apply('dominated')] },
    { resolution: save('wis'), components: ['V', 'S'], concentration: true, duration: { hours: 1 } },
  ),
  spell(
    'sunburst',
    [...elements, 'wizard'],
    'evocation',
    area(60),
    {
      once: [{ e: 'hazard', op: 'transform', reaction: 'clear', radius: { ft: 60 } }],
      onSaveFail: [damage('radiant', '12d6'), apply('sunburst', minute)],
      onSaveSuccess: 'half',
    },
    { resolution: save('con') },
  ),
  spell(
    'befuddlement',
    mind,
    'enchantment',
    target(120),
    { onSaveFail: [damage('psychic', '10d12'), apply('befuddlement', 'permanent')], onSaveSuccess: 'half' },
    { resolution: save('int') },
  ),
  spell(
    'maze',
    ['wizard'],
    'conjuration',
    target(60),
    { always: [apply('maze')] },
    { concentration: true, duration: { minutes: 10 }, components: ['V', 'S'] },
  ),
  spell('incendiaryCloud', ['druid', 'sorcerer', 'wizard'], 'conjuration', point, zone('incendiaryCloud', 20), {
    concentration: true,
    components: ['V', 'S'],
  }),
  spell('earthquake', elements, 'transmutation', point, zone('earthquake', 40), { concentration: true }),
  spell('maddeningDarkness', ['warlock', 'wizard'], 'evocation', point, zone('maddeningDarkness', 60), {
    concentration: true,
    duration: { minutes: 10 },
    components: ['V', 'M'],
  }),
  spell(
    'horridWilting',
    ['sorcerer', 'wizard'],
    'necromancy',
    { ...area(30, { not: { p: 'creatureType', who: 'target', in: ['construct', 'undead'] } }), shape: 'cube' },
    { onSaveFail: [damage('necrotic', '12d8')], onSaveSuccess: 'half' },
    { resolution: save('con') },
  ),
];
export const eighthList = (classId: string) =>
  eighthSpells.filter((s) => s.spell?.lists?.includes(classId)).map((s) => s.id);
const repeat = { saveAt: 'endOfTurn', ability: 'con', dc: { spellSave: 'source' } } as const;
const magic = (id: string) => ({ icon: icon(id), groups: ['magical'] });
export const eighthStatuses = [
  A.status('powerWordStun', { ...magic('powerWordStun'), implies: ['stunned'], endsOn: [repeat] }),
  A.status('wordHalt', { ...magic('wordHalt'), modifiers: [{ m: 'speed', set: 0 }] }),
  A.status('sunburst', { ...magic('sunburst'), implies: ['blinded'], endsOn: [repeat] }),
  A.status('maze', {
    ...magic('maze'),
    modifiers: [
      { m: 'tag', tags: ['banished'] },
      { m: 'block', what: 'reactions' },
    ],
  }),
  A.status('befuddlement', {
    ...magic('befuddlement'),
    endsOn: [{ event: 'combatEnd' }],
    modifiers: [{ m: 'block', what: 'spellcasting' }],
  }),
  A.status('mindBlank', {
    ...magic('mindBlank'),
    modifiers: [
      { m: 'conditionImmunity', conditions: ['charmed'] },
      { m: 'resistance', level: 'immune', types: ['psychic'] },
    ],
  }),
  A.status('antimagicField', {
    ...magic('antimagicField'),
    auras: [
      {
        id: 'antimagicField',
        radius: { ft: 10 },
        affects: 'all',
        includeSelf: true,
        modifiers: [{ m: 'block', what: 'spellcasting' }],
      },
    ],
  }),
  A.status('holyAura', {
    ...magic('holyAura'),
    auras: [
      {
        id: 'holyAura',
        radius: { ft: 30 },
        affects: 'allies',
        modifiers: [
          { m: 'rollMode', on: { roll: 'save' }, mode: 'advantage' },
          { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'disadvantage' },
        ],
      },
    ],
  }),
];
const pulse = (ability: Ability, type: DamageType, dice: string): Effect[] => [
  {
    e: 'save',
    who: 'target',
    ability,
    dc,
    onFail: [damage(type, dice)],
    onSuccess: [{ e: 'damage', type, amount: { half: { dice } } }],
  },
];
const fire = pulse('dex', 'fire', '10d8');
const tremor: Effect[] = [
  {
    e: 'if',
    cond: { all: [enemy, { p: 'isConcentrating', who: 'target' }] },
    // biome-ignore lint/suspicious/noThenProperty: effect branch
    then: [{ e: 'save', who: 'target', ability: 'con', dc, onFail: [{ e: 'endConcentration', who: 'target' }] }],
  },
  { e: 'save', who: 'target', ability: 'dex', dc, onFail: [apply('prone', 'permanent'), damage('bludgeoning', '4d6')] },
];
export const eighthHazards = [
  A.hazard('incendiaryCloud', {
    layer: 'cloud',
    blocksSight: true,
    oncePerTurn: true,
    onEnter: fire,
    onTurnEnd: fire,
    transforms: { clear: null },
    duration: minute,
  }),
  A.hazard('maddeningDarkness', {
    layer: 'cloud',
    magicalDarkness: true,
    transforms: { clear: null },
    blocksSight: true,
    onTurnStart: pulse('wis', 'psychic', '8d8'),
    duration: { minutes: 10 },
  }),
  A.hazard('earthquake', {
    layer: 'ground',
    difficultTerrain: true,
    oncePerTurn: true,
    onEnter: tremor,
    duration: minute,
  }),
];
