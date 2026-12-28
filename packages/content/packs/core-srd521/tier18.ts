import {
  type ActionDef,
  ALL_EXCEPT_FORCE,
  type Condition,
  type Effect,
  type FeatureDef,
  type Modifier,
  type ValueExpr,
} from '@luprodo/rules';
import { features, scaleTables } from './features';
import { A, END_OF_MY_TURN, SLOT, START_OF_MY_NEXT_TURN } from './shared';

// Keep the lower tiers intact: the higher maxima replace, rather than add to, their last steps.
export const level18Tables = [
  ...scaleTables.map((t) => {
    const value = t.id === 'halfCasterSlots4' ? 3 : t.id === 'pactSlots5' ? 4 : undefined;
    return value ? { ...t, points: [...t.points, { at: 17, value }] } : t;
  }),
  A.table('halfCasterSlots5', [
    { at: 1, value: 0 },
    { at: 17, value: 1 },
  ]),
  A.table('supremeSpark', [
    { at: 1, value: 8 },
    { at: 7, value: 16 },
    { at: 13, value: 24 },
    { at: 18, value: 32 },
  ]),
  A.table('indomitableUses', [
    { at: 1, value: 1 },
    { at: 13, value: 2 },
    { at: 17, value: 3 },
  ]),
];
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const spell: Condition = { p: 'action', isSpell: true };
const focus = (amount: number) => ({ res: 'focus', amount });
const auto = { kind: 'auto' } as const;
const self = { type: 'self' } as const;
const minute = { minutes: 1 };
const hour = { hours: 1 };
const unlocked = (feature: string): Condition => ({ p: 'hasFeature', who: 'self', feature });
// Keep the normal spell (including its AI-visible heal and upcasting) intact. The
// gated variant uses the chosen slot directly instead of rolling extra upcast dice.
const maximumHeal: Record<string, ValueExpr> = {
  cureWounds: { sum: [{ mul: [{ slotLevel: true }, 16] }, { abilityMod: 'spellcasting' }] },
  healingWord: { sum: [{ mul: [{ slotLevel: true }, 8] }, { abilityMod: 'spellcasting' }] },
  massCureWounds: { sum: [{ mul: [{ slotLevel: true }, 8] }, { abilityMod: 'spellcasting' }] },
  regenerate: 47,
  divineSpark: { sum: [{ table: 'supremeSpark', by: { classLevel: 'cleric' } }, { abilityMod: 'wis' }] },
};
export function addSupremeHealing(def: ActionDef): ActionDef {
  const amount = maximumHeal[def.id];
  if (!amount) return def;
  const normal = def.variants ?? [{ id: 'normal', name: def.name, patch: {} }];
  return {
    ...def,
    variants: [
      ...normal,
      {
        id: 'supremeHealing',
        name: A.key('feature', 'supremeHealing', 'name'),
        patch: {
          requires: unlocked('supremeHealing'),
          ...(def.spell ? { spell: { ...def.spell, upcast: undefined } } : {}),
          outcomes: {
            ...def.outcomes,
            always: def.outcomes.always?.map((e) => (e.e === 'heal' ? { ...e, amount } : e)),
          },
        },
      },
    ],
  };
}
const ready = (status: string): Condition => ({ p: 'hasStatus', who: 'self', status });
const activate = (status: string): Effect => ({ e: 'applyStatus', to: 'self', status, duration: END_OF_MY_TURN });
const mark: Condition = { p: 'hasStatus', who: 'target', status: 'quiveringPalm', from: 'self' };
const palmMark = (days: number): Effect => ({
  e: 'applyStatus',
  to: 'target',
  status: 'quiveringPalm',
  duration: { hours: days * 24 },
});
const brutal = features.find((f) => f.id === 'brutalStrike')?.triggers?.[0];
if (!brutal) throw new Error('Missing Brutal Strike trigger');
// The original trigger resolves one rider (hamstring > sundering > staggering > push).
// A pair adds a second rider in the same attack packet, without spending another action.
const blows = ['hamstring', 'sundering', 'staggering', 'forceful'];
export const brutalPairs = blows.flatMap((first, i) =>
  blows.slice(i + 1).map((second) => ({ first, second, id: `${first}_${second}` })),
);
export function addBrutalPairs(action: ActionDef): ActionDef {
  if (action.id !== 'brutalStrike') return action;
  return {
    ...action,
    variants: [
      ...(action.variants ?? []),
      ...brutalPairs.map(({ first, second, id }) =>
        A.variant(action.id, id, {
          requires: { all: [ready('reckless'), unlocked('brutalStrikeMastery')] },
          outcomes: { always: [activate('brutalReady'), activate(`${first}Ready`), activate(`second_${second}`)] },
        }),
      ),
    ],
  };
}
const rider = (status: string): Effect => ({ e: 'applyStatus', status, to: 'target', duration: START_OF_MY_NEXT_TURN });
const extraRiders: Record<string, Effect[]> = {
  sundering: [rider('sunderingBlow')],
  staggering: [rider('staggeringBlow'), rider('staggeredSave')],
  forceful: [{ e: 'move', kind: 'push', who: 'target', from: 'self', d: { m: 4.5 } }],
};
const extraEffects = Object.entries(extraRiders).map(
  ([id, effects]): Effect => ({
    e: 'if',
    cond: ready(`second_${id}`),
    // biome-ignore lint/suspicious/noThenProperty: effect branch
    then: effects,
  }),
);
const inspiration: ValueExpr = { max: [0, { sum: [2, { mul: [{ resource: 'bardicInspiration' }, -1] }] }] };
const passive = (id: string, ...modifiers: Modifier[]) => A.feature(id, { origin: 'class', modifiers });
const active = (id: string, ...actions: string[]) => A.feature(id, { origin: 'class', grants: { actions } });
export const level18Features: FeatureDef[] = [
  ...['spellMastery', 'elusive', 'beastSpells', 'auraExpansion', 'searUndead'].map((id) =>
    A.feature(id, { origin: 'class' }),
  ),
  A.feature('brutalStrikeMastery', {
    origin: 'class',
    triggers: [
      { ...brutal, do: [{ e: 'damage', type: 'weapon', to: 'target', amount: { dice: '1d10' } }, ...extraEffects] },
    ],
  }),
  // minRoll applies to the die, not the total. These floors assume STR 20 and a proficient save (+6).
  passive(
    'indomitableMight',
    { m: 'minRoll', on: { roll: 'check', ability: 'str' }, min: 15 },
    { m: 'minRoll', on: { roll: 'save', ability: 'str' }, min: 9 },
  ),
  A.feature('superiorInspiration', {
    origin: 'class',
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        limit: { per: 'combat', count: 1 },
        do: [{ e: 'resource', who: 'self', res: 'bardicInspiration', delta: inspiration }],
      },
    ],
  }),
  passive('feralSenses', { m: 'sense', sense: 'blindsight', range: { m: 9 } }),
  A.feature('superiorDefense', { origin: 'class', grants: { reactions: ['superiorDefense'] } }),
  A.feature('mysticArcanum9', { origin: 'class', grants: { resources: [{ res: 'mysticArcanum9', max: 1 }] } }),
  A.feature('quiveringPalm', {
    origin: 'subclass',
    grants: { reactions: ['quiveringPalm'], actions: ['endQuiveringPalm'] },
  }),
  A.feature('dragonCompanion', {
    origin: 'subclass',
    grants: { actions: ['dragonCompanion'], resources: [{ res: 'dragonCompanion', max: 1 }] },
  }),
  A.feature('supremeHealing', { origin: 'subclass' }),
  active('corePactOfTheTome', 'guidance', 'sacredFlame', 'viciousMockery'),
  passive('coreEldritchMind', { m: 'rollMode', on: { roll: 'concentration' }, mode: 'advantage' }),
  active('coreFiendishVigor', 'coreFiendishVigor'),
  active('coreArmorOfShadows', 'coreArmorOfShadows'),
  passive(
    'coreDevilsSight',
    { m: 'sense', sense: 'darkvision', range: { m: 36 } },
    { m: 'tag', tags: ['devilsSight'] },
  ),
  passive('coreWitchSight', { m: 'sense', sense: 'truesight', range: { m: 9 } }),
  active('coreCarefulSpell', 'coreCarefulSpell'),
  active('coreHeightenedSpell', 'coreHeightenedSpell'),
];
export const level18Resources = ['mysticArcanum9', 'dragonCompanion'].map((id) =>
  A.resource(id, { max: 1, recharge: 'longRest', ui: { panel: true } }),
);
export const level18Reactions = [
  A.reaction('superiorDefense', {
    icon: 'superiorDefense',
    window: 'turnStart',
    scope: 'self',
    prompt: 'ask',
    cost: [focus(3)],
    if: {
      all: [{ not: ready('superiorDefense') }, { not: { p: 'hasCondition', who: 'self', condition: 'incapacitated' } }],
    },
    do: [{ e: 'applyStatus', to: 'self', status: 'superiorDefense', duration: minute }],
  }),
  A.reaction('quiveringPalm', {
    icon: 'unarmed-strike',
    window: 'onHit',
    scope: 'self',
    prompt: 'ask',
    cost: [focus(4)],
    if: {
      all: [
        { p: 'attack', via: 'unarmed' },
        { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
        { not: ready('quiveringPalmLink') },
      ],
    },
    do: [
      {
        e: 'if',
        cond: unlocked('superiorDefense'),
        // biome-ignore lint/suspicious/noThenProperty: effect branch
        then: [palmMark(18)],
        else: [palmMark(17)],
      },
    ],
  }),
];
export const level18Statuses = [
  ...Object.keys(extraRiders).map((id) => A.status(`second_${id}`, { icon: 'brutal-strike' })),
  A.status('superiorDefense', {
    icon: 'superiorDefense',
    modifiers: [{ m: 'resistance', level: 'resist', types: ALL_EXCEPT_FORCE }],
    endsOn: [{ event: 'statusApplied', if: { p: 'hasCondition', who: 'self', condition: 'incapacitated' } }],
  }),
  // Status triggers run with self = marked target and source = monk. Keep one
  // link per monk until the target's mark is released, detonated or expires.
  A.status('quiveringPalm', {
    icon: 'unarmed-strike',
    triggers: [
      {
        on: 'statusApplied',
        do: [{ e: 'applyStatus', to: 'source', status: 'quiveringPalmLink', duration: 'permanent' }],
      },
      { on: 'statusRemoved', do: [{ e: 'removeStatus', from: 'source', source: 'self', status: 'quiveringPalmLink' }] },
    ],
  }),
  A.status('quiveringPalmLink', { icon: 'unarmed-strike' }),
  A.status('swiftQuiver', {
    icon: 'shortbow',
    groups: ['magical'],
    modifiers: [{ m: 'grant', actions: ['swiftQuiverShots'] }],
  }),
  A.status('coreArmorOfShadows', {
    icon: 'shadow-of-moil',
    groups: ['magical'],
    modifiers: [{ m: 'ac', formula: { base: 13, abilities: ['dex'] } }],
  }),
  A.status('coreHeightenedSpell', {
    icon: 'empowered-spell',
    modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'disadvantage', when: spell }],
    endsOn: [{ event: 'saveRolled', as: 'actor', if: spell }],
  }),
  A.status('coreCarefulSpell', {
    icon: 'projected-ward',
    modifiers: [
      { m: 'autoResult', on: { roll: 'save' }, result: 'success', when: spell },
      { m: 'resistance', types: 'all', level: 'immune', when: spell },
    ],
  }),
];
const removeMark: Effect = { e: 'removeStatus', from: 'target', source: 'self', status: 'quiveringPalm' };
const dragon = (concentration: boolean, free: boolean): Partial<ActionDef> => {
  const duration = concentration ? hour : minute;
  return {
    costs: free ? [{ res: 'dragonCompanion', amount: 1 }] : SLOT,
    spell: { level: 5, school: 'conjuration', components: ['V', 'S'], duration, concentration },
    outcomes: {
      once: [
        { e: 'summon', controlledBy: 'self', creature: 'draconicSpirit', duration },
        { e: 'applyStatus', to: 'self', status: 'dragonBond', duration: concentration ? 'concentration' : minute },
      ],
    },
  };
};
export const level18Actions = [
  // Like Grapple and Shove, this save can replace one attack of the Attack action.
  A.extend('endQuiveringPalm', 'unarmedStrike', {
    icon: 'unarmed-strike',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { m: 1600 }, filter: mark },
    resolution: { kind: 'save', ability: 'con', dc: { formula: 'focus' } },
    outcomes: {
      always: [removeMark],
      onSaveFail: [{ e: 'damage', type: 'force', amount: { dice: '10d12' } }],
      onSaveSuccess: 'half',
    },
    variants: [
      A.variant('endQuiveringPalm', 'strike', {}),
      A.variant('endQuiveringPalm', 'release', {
        tags: [],
        economy: 'free',
        resolution: auto,
        outcomes: { always: [removeMark] },
      }),
    ],
  }),
  A.action('dragonCompanion', {
    icon: 'summon-dragon',
    tags: ['spell'],
    economy: 'action',
    targeting: { type: 'point', range: { m: 18 } },
    resolution: auto,
    outcomes: {},
    ...dragon(false, true),
    variants: [
      A.variant('dragonCompanion', 'brief', {}),
      A.variant('dragonCompanion', 'sustained', dragon(true, true)),
      A.variant('dragonCompanion', 'slot', dragon(false, false)),
    ],
  }),
  A.action('conjureVolley', {
    icon: 'hail-of-thorns',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'area', origin: 'point', shape: 'cylinder', size: { m: 12 }, range: { m: 45 }, filter: enemy },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', type: 'force', amount: { dice: '8d8' } }], onSaveSuccess: 'half' },
    spell: { level: 5, lists: ['ranger'], school: 'conjuration', components: ['V', 'S', 'M'], duration: 'instant' },
  }),
  A.action('swiftQuiver', {
    icon: 'shortbow',
    tags: ['spell'],
    economy: 'bonus',
    costs: SLOT,
    targeting: self,
    resolution: auto,
    spell: {
      level: 5,
      lists: ['ranger'],
      school: 'transmutation',
      components: ['V', 'S', 'M'],
      duration: minute,
      concentration: true,
    },
    outcomes: { always: [{ e: 'applyStatus', status: 'swiftQuiver', duration: 'concentration' }] },
  }),
  A.action('swiftQuiverShots', {
    icon: 'ranged-attack',
    tags: ['harmful'],
    economy: 'bonus',
    requires: { p: 'wielding', who: 'self', weapon: { range: 'ranged' } },
    targeting: { type: 'creature', range: { m: 45 }, filter: enemy },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'attack', with: 'rangedAttack', target: 'target' },
        { e: 'attack', with: 'rangedAttack', target: 'target' },
      ],
    },
  }),
  A.action('coreFiendishVigor', {
    icon: 'relentless-rage',
    tags: ['spell'],
    economy: 'action',
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'tempHp', amount: 12 }] },
  }),
  A.action('coreArmorOfShadows', {
    icon: 'shadow-of-moil',
    tags: ['spell'],
    economy: 'action',
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', status: 'coreArmorOfShadows', duration: { hours: 8 } }] },
  }),
  ...['coreHeightenedSpell', 'coreCarefulSpell'].map((id) => {
    const careful = id === 'coreCarefulSpell';
    return A.action(id, {
      icon: careful ? 'projected-ward' : 'empowered-spell',
      tags: [],
      economy: 'free',
      costs: [{ res: 'sorceryPoints', amount: careful ? 1 : 2 }],
      targeting: {
        type: 'creature',
        range: { m: 36 },
        distinct: true,
        count: careful ? { max: [1, { abilityMod: 'cha' }] } : 1,
        filter: careful ? { p: 'relation', a: 'self', b: 'target', is: 'ally' } : enemy,
      },
      resolution: auto,
      outcomes: { always: [{ e: 'applyStatus', status: id, duration: END_OF_MY_TURN }] },
    });
  }),
];
