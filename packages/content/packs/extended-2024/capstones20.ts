import type { Condition, DurationSpec, Effect, SpellInfo } from '@luprodo/rules';
import { authoring, XPHB } from '../../src/pack';

const A = authoring('extended-2024', XPHB);
export const oathAvatars: Record<string, string> = {
  oathOfGlory: 'livingLegend',
  oathOfTheAncients: 'elderChampion',
  oathOfVengeance: 'avengingAngel',
};
const self = { type: 'self' } as const;
const auto = { kind: 'auto' } as const;
const minute = { minutes: 1 };
const turn: DurationSpec = { until: 'endOfTurn', whose: 'self', which: 'current' };
const apply = (status: string, duration: DurationSpec, to: 'self' | 'target' = 'self'): Effect => ({
  e: 'applyStatus',
  status,
  duration,
  to,
});
const slot = [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }] as const;
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const wrath: Condition = {
  any: [
    { p: 'action', isSpell: true },
    { p: 'action', id: 'abjureFoes' },
    { p: 'action', id: 'naturesWrath' },
  ],
};
const auraActive: Condition = { not: { p: 'hasCondition', who: 'source', condition: 'incapacitated' } };
const menace: Effect = {
  e: 'save',
  who: 'target',
  ability: 'wis',
  dc: { spellSave: 'self' },
  onFail: [apply('frightfulAura', minute, 'target')],
};
const regal: Effect = {
  e: 'save',
  who: 'target',
  ability: 'wis',
  dc: { spellSave: 'self' },
  onFail: [
    { e: 'damage', type: 'psychic', amount: { dice: '4d6' } },
    apply('prone', 'permanent', 'target'),
    { e: 'move', who: 'target', kind: 'push', d: { m: 3 } },
  ],
  onSuccess: [{ e: 'damage', type: 'psychic', amount: { half: { dice: '4d6' } } }],
};
const divination = (id: string, spell: Partial<SpellInfo> = {}) =>
  A.action(id, {
    icon: 'divine-intervention',
    tags: ['spell'],
    economy: 'action',
    costs: [...slot],
    targeting: self,
    resolution: auto,
    requires: { not: { p: 'inCombat', who: 'self' } },
    spell: { level: 5, school: 'divination', components: ['V', 'S', 'M'], duration: 'instant', ...spell },
    // The DM supplies the lore, terrain information or remote scene, never a substitute attack.
    outcomes: spell.concentration ? { once: [apply(id, 'concentration')] } : {},
  });
export const apexFeatures = [
  ...Object.values(oathAvatars).map((id) => A.feature(id, { origin: 'subclass', grants: { actions: [id] } })),
  A.feature('primalArmor', {
    origin: 'subclass',
    hidden: true,
    modifiers: [{ m: 'ac', add: { abilityMod: 'spellcasting' } }],
  }),
];
export const apexActions = [
  ...Object.values(oathAvatars).map((id) =>
    A.action(id, {
      icon: id,
      apex: 'paladinAvatar',
      economy: 'bonus',
      tags: [],
      limits: { per: 'longRest', count: 1 },
      targeting: self,
      resolution: auto,
      outcomes: { once: [apply(id, id === 'elderChampion' ? minute : { minutes: 10 })] },
    }),
  ),
  ...(['elderChampion', 'avengingAngel'] as const).map((id) =>
    A.action(`end_${id}`, {
      icon: id,
      tags: [],
      economy: 'free',
      targeting: self,
      resolution: auto,
      outcomes: { once: [{ e: 'removeStatus', from: 'self', status: id }] },
    }),
  ),
  A.action('elderMagic', {
    icon: 'quickened-spell',
    economy: 'bonus',
    tags: [],
    targeting: self,
    resolution: auto,
    limits: { per: 'turn', count: 1 },
    requires: { p: 'hasStatus', who: 'self', status: 'elderChampion' },
    outcomes: { once: [apply('quickenedSpellReady', turn)] },
  }),
  divination('legendLore', { materialCostGp: 250, materialConsumed: true }),
  divination('communeWithNature', { components: ['V', 'S'], ritual: true }),
  divination('scrying', { concentration: true, duration: { minutes: 10 }, materialCostGp: 1000 }),
  A.action('treeStride', {
    icon: 'tree-stride',
    tags: ['spell'],
    economy: 'action',
    costs: [...slot],
    targeting: self,
    resolution: auto,
    spell: { level: 5, school: 'conjuration', components: ['V', 'S'], duration: minute, concentration: true },
    outcomes: { once: [apply('treeStride', 'concentration')] },
  }),
  A.action('yolandesRegalPresence', {
    icon: 'royal-command',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: [...slot],
    targeting: { type: 'area', shape: 'emanation', origin: 'self', size: { m: 3 }, filter: enemy },
    resolution: auto,
    spell: { level: 5, school: 'enchantment', components: ['V', 'S', 'M'], duration: minute, concentration: true },
    outcomes: { once: [apply('yolandesRegalPresence', 'concentration')], always: [regal] },
  }),
];
export const apexStatuses = [
  A.status('livingLegend', {
    icon: 'livingLegend',
    groups: ['magical'],
    modifiers: [
      { m: 'rollMode', on: { roll: 'check', ability: 'cha' }, mode: 'advantage' },
      { m: 'grant', reactions: ['unerringStrike', 'legendaryResolve'] },
    ],
  }),
  A.status('elderChampion', {
    icon: 'elderChampion',
    groups: ['magical'],
    modifiers: [{ m: 'grant', actions: ['elderMagic', 'end_elderChampion'] }],
    triggers: [
      { on: 'turnStart', as: 'actor', do: [{ e: 'heal', to: 'self', amount: 10 }] },
      { on: 'actionDeclared', as: 'actor', if: wrath, do: [apply('elderWrath', turn)] },
      { on: 'actionResolved', as: 'actor', if: wrath, do: [{ e: 'removeStatus', from: 'self', status: 'elderWrath' }] },
    ],
  }),
  // Project only during this paladin's resolution, not during an ally's spell.
  A.status('elderWrath', {
    icon: 'elderChampion',
    visibility: { portrait: false, log: false },
    auras: [
      {
        radius: { m: 9 },
        affects: 'enemies',
        when: auraActive,
        modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'disadvantage', when: wrath }],
      },
    ],
  }),
  A.status('avengingAngel', {
    icon: 'avengingAngel',
    groups: ['magical'],
    modifiers: [
      { m: 'grant', actions: ['end_avengingAngel'] },
      { m: 'tag', tags: ['flying', 'hover'] },
      { m: 'speed', set: { m: 18 } },
    ],
    auras: [
      {
        radius: { m: 9 },
        affects: 'enemies',
        onTurnStart: [menace],
        when: auraActive,
      },
    ],
  }),
  A.status('frightfulAura', {
    icon: 'frightened',
    implies: ['frightened'],
    endsOn: [{ event: 'damageTaken' }],
    modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'advantage' }],
  }),
  A.status('yolandesRegalPresence', {
    icon: 'royal-command',
    groups: ['magical'],
    auras: [{ radius: { m: 3 }, affects: 'enemies', oncePerTurn: true, onEnter: [regal], onTurnEnd: [regal] }],
  }),
  A.status('treeStride', { icon: 'tree-stride', groups: ['magical'] }),
  A.status('scrying', { icon: 'arcane-eye', groups: ['magical'] }),
];
export const apexReactions = [
  A.reaction('unerringStrike', {
    icon: 'livingLegend',
    window: 'afterRoll',
    scope: 'self',
    cost: [],
    prompt: 'ask',
    limit: { per: 'turn', count: 1 },
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
        { p: 'isOwnTurn', who: 'self' },
        { p: 'attack', via: 'weapon' },
        { p: 'outcome', is: 'miss' },
      ],
    },
    // Avoid both a natural 1 and a critical hit: the kernel exposes roll adjustments, not forceHit.
    do: [{ e: 'adjustRoll', setD20: 10, add: 30 }],
  }),
  A.reaction('legendaryResolve', {
    icon: 'livingLegend',
    window: 'afterRoll',
    scope: 'self',
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'ask',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
        { p: 'outcome', is: 'saveFailed' },
      ],
    },
    do: [{ e: 'adjustRoll', reroll: 'all', keep: 'new' }],
  }),
];
