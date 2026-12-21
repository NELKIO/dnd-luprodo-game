import type {
  ActionDef,
  Condition,
  DamageType,
  Effect,
  FeatureDef,
  ListDef,
  Modifier,
  ReactionDef,
  ResourceDef,
  SpeciesDef,
  ValueExpr,
} from '@luprodo/rules';
import { authoring, type WithProvenance, XPHB } from '../../src/pack';

const A = authoring('extended-2024', XPHB);
const pb = { pb: 'self' } as const;
const auto = { kind: 'auto' } as const;
const self = { type: 'self' } as const;
const minute = { minutes: 1 };
const turn = { until: 'endOfTurn', whose: 'self', which: 'current' } as const;
const next = { until: 'startOfTurn', whose: 'self', which: 'next' } as const;
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const victim: Condition = { p: 'relation', a: 'self', b: 'target', is: 'self' };
const cost = (res: string) => ({ res, amount: 1 });
const pool = (res: string, max: ValueExpr = 1) => ({ res, max });
const available = (res: string, atLeast = 1): Condition => ({ p: 'resource', who: 'self', res, atLeast });
const resist = (...types: DamageType[]): Modifier => ({ m: 'resistance', level: 'resist', types });
const feature = (id: string, body: Pick<FeatureDef, 'modifiers' | 'grants' | 'triggers'>) =>
  A.feature(id, { origin: 'species', ...body });
const power = (id: string, max: ValueExpr = 1) =>
  feature(id, { grants: { actions: [id], resources: [pool(id, max)] } });
const giant = (id: string, reaction: string) => feature(id, { grants: { reactions: [reaction] } });
const transform = (status: string): Effect => ({ e: 'applyStatus', to: 'self', status, duration: minute });
const breathTypes = ['fire', 'cold', 'lightning', 'acid', 'poison'] as const;
const ancestry = (type: string) => `dragonborn${type.charAt(0).toUpperCase()}${type.slice(1)}`;
const breath = (type: DamageType): Effect => ({
  e: 'damage',
  type,
  amount: { table: 'breathWeaponDice', by: 'characterLevel' },
});
const unlock = (level: number): ValueExpr => ({ min: [1, { max: [0, { sum: [{ level: 'character' }, 1 - level] }] }] });
const gifted = (id: string, level = 1) => pool(`innate_${id}`, unlock(level));
const tier = pool('lineageLevel', { level: 'character' });
const at = (level: number, ...actions: string[]): Modifier => ({
  m: 'grant',
  actions,
  when: available('lineageLevel', level),
});
const innate = (id: string, cantrips: string[], third: string, fifth: string, ...modifiers: Modifier[]) =>
  feature(id, {
    grants: { actions: cantrips, resources: [tier, gifted(third, 3), gifted(fifth, 5)] },
    modifiers: [...modifiers, at(3, third), at(5, fifth)],
  });

export const species: SpeciesDef[] = [
  A.species('dragonborn', {
    size: ['medium'],
    speed: { ft: 30 },
    traits: ['darkvision', 'draconicResistance', 'breathWeapon', 'draconicFlight'],
    lineage: { from: 'dragonbornAncestries' },
  }),
  A.species('goliath', {
    size: ['medium'],
    speed: { ft: 35 },
    traits: ['giantAncestry', 'powerfulBuild', 'largeForm'],
    lineage: { from: 'goliathAncestries' },
  }),
  A.species('orc', {
    size: ['medium'],
    speed: { ft: 30 },
    traits: ['darkvisionSuperior', 'adrenalineRush', 'relentlessEndurance'],
  }),
  A.species('aasimar', {
    size: ['medium', 'small'],
    speed: { ft: 30 },
    traits: ['darkvision', 'celestialResistance', 'healingHands', 'celestialRevelation'],
  }),
];
// Replace the fixed infernal trait rather than stacking it with a chosen legacy.
export const speciesPatches = {
  elf: { lineage: { from: 'elfLineages' } },
  gnome: { lineage: { from: 'gnomeLineages' } },
  tiefling: { traits: ['darkvision', 'otherworldlyPresence'], lineage: { from: 'tieflingLegacies' } },
};
export const speciesLists: WithProvenance<ListDef>[] = [
  A.list('elfLineages', ['elfDrow', 'elfHigh', 'elfWood']),
  A.list('gnomeLineages', ['gnomeForest', 'gnomeRock']),
  A.list('tieflingLegacies', ['tieflingAbyssal', 'tieflingChthonic', 'tieflingInfernal']),
  A.list('dragonbornAncestries', breathTypes.map(ancestry)),
  A.list('goliathAncestries', [
    'goliathCloud',
    'goliathFire',
    'goliathFrost',
    'goliathHill',
    'goliathStone',
    'goliathStorm',
  ]),
];
export const speciesTables = [
  A.table('breathWeaponDice', [
    { at: 1, value: '1d10' },
    { at: 5, value: '2d10' },
    { at: 11, value: '3d10' },
    { at: 17, value: '4d10' },
  ]),
  A.table(
    'healingHandsDice',
    Array.from({ length: 5 }, (_, i) => ({ at: 1 + 4 * i, value: `${i + 2}d4` })),
  ),
];
const gated = (id: string, level: number) =>
  feature(id, { grants: { resources: [tier, pool(id, unlock(level))] }, modifiers: [at(level, id)] });
export const speciesFeatures: FeatureDef[] = [
  power('breathWeapon', pb),
  gated('draconicFlight', 5),
  feature('draconicResistance', {
    modifiers: breathTypes.map((type) => ({
      ...resist(type),
      when: { p: 'hasFeature', who: 'self', feature: ancestry(type) },
    })),
  }),
  ...breathTypes.map((type) => feature(ancestry(type), { modifiers: [resist(type)] })),
  power('adrenalineRush', pb),
  feature('relentlessEndurance', {
    grants: { reactions: ['relentlessEndurance'], resources: [pool('relentlessEndurance')] },
    // The damage hook runs before the window, including on an unconscious owner.
    triggers: [
      {
        on: 'damageTaken',
        as: 'target',
        if: { p: 'hp', who: 'self', cmp: '<=', value: 0 },
        cost: [cost('relentlessEndurance')],
        do: [{ e: 'heal', to: 'self', amount: 1 }],
      },
    ],
  }),
  feature('celestialResistance', { modifiers: [resist('necrotic', 'radiant')] }),
  power('healingHands'),
  gated('celestialRevelation', 3),
  feature('giantAncestry', { grants: { resources: [pool('giantAncestry', pb)] } }),
  feature('powerfulBuild', {
    modifiers: [
      { m: 'rollMode', on: { roll: 'check', ability: 'str', skill: 'athletics' }, mode: 'advantage' },
      {
        m: 'rollMode',
        on: { roll: 'save', ability: 'str' },
        mode: 'advantage',
        when: { p: 'hasCondition', who: 'self', condition: 'grappled' },
      },
    ],
  }),
  gated('largeForm', 5),
  feature('goliathCloud', { grants: { actions: ['cloudsJaunt'] } }),
  giant('goliathFire', 'firesBurn'),
  giant('goliathFrost', 'frostsChill'),
  giant('goliathHill', 'hillsTumble'),
  giant('goliathStone', 'stonesEndurance'),
  giant('goliathStorm', 'stormsThunder'),
  innate('elfDrow', ['starryWisp'], 'faerieFire', 'darkness', { m: 'sense', sense: 'darkvision', range: { ft: 120 } }),
  feature('elfHigh', {
    grants: { actions: ['fireBolt'], resources: [tier, gifted('mistyStep', 5)] },
    modifiers: [at(5, 'mistyStep')],
  }),
  innate('elfWood', [], 'longstrider', 'passWithoutTrace', { m: 'speed', add: { ft: 5 } }),
  feature('gnomeForest', {
    grants: { actions: ['minorIllusion'] },
    modifiers: [
      { m: 'rollMode', on: { roll: 'check', skill: 'animalHandling', ability: 'wis' }, mode: 'advantage' },
      { m: 'rollBonus', on: { roll: 'check', skill: 'nature', ability: 'int' }, value: pb },
    ],
  }),
  feature('gnomeRock', {
    grants: { actions: ['tinkerSpark'] },
    modifiers: [
      { m: 'proficiency', in: ['tinkersTools'] },
      { m: 'rollBonus', on: { roll: 'save', ability: 'dex' }, value: 1 },
    ],
  }),
  innate('tieflingAbyssal', ['poisonSpray'], 'rayOfSickness', 'holdPerson', resist('poison')),
  innate('tieflingChthonic', ['chillTouch'], 'falseLife', 'rayOfEnfeeblement', resist('necrotic')),
  feature('tieflingInfernal', {
    grants: { actions: ['fireBolt'], resources: [tier, pool('hellishRebuke', unlock(3)), gifted('darkness', 5)] },
    modifiers: [
      resist('fire'),
      { m: 'grant', reactions: ['hellishRebuke'], when: available('lineageLevel', 3) },
      at(5, 'darkness'),
    ],
  }),
];

const revelation = (id: string, status: string) =>
  A.variant('celestialRevelation', id, { outcomes: { always: [transform(status)] } });
const bonusForm = (id: string, status: string) =>
  A.action(id, {
    icon: 'dash',
    tags: ['movement'],
    economy: 'bonus',
    costs: [cost(id)],
    requires: available(id),
    targeting: self,
    resolution: auto,
    outcomes: { always: [transform(status)] },
  });
export const speciesActions: ActionDef[] = [
  A.action('breathWeapon', {
    icon: 'burning-hands',
    tags: ['harmful'],
    economy: 'action',
    costs: [cost('breathWeapon')],
    targeting: { type: 'area', shape: 'cone', size: { ft: 15 }, origin: 'self' },
    // Species abilities must also work on noncasters. The engine has no Constitution DC formula.
    resolution: { kind: 'save', ability: 'dex', dc: { formula: 'maneuver' } },
    outcomes: { onSaveFail: [breath('fire')], onSaveSuccess: 'half' },
    requires: { p: 'hasFeature', who: 'self', feature: 'dragonbornFire' },
    variants: breathTypes.map((type) =>
      A.variant('breathWeapon', type, {
        requires: { p: 'hasFeature', who: 'self', feature: ancestry(type) },
        outcomes: { onSaveFail: [breath(type)], onSaveSuccess: 'half' },
      }),
    ),
  }),
  bonusForm('draconicFlight', 'dragonWings'),
  bonusForm('largeForm', 'goliathLargeForm'),
  A.action('adrenalineRush', {
    icon: 'dash',
    tags: ['movement'],
    economy: 'bonus',
    costs: [cost('adrenalineRush')],
    targeting: self,
    resolution: auto,
    outcomes: {
      always: [
        { e: 'applyStatus', status: 'dashing', duration: turn },
        { e: 'tempHp', amount: pb },
      ],
    },
  }),
  A.action('healingHands', {
    icon: 'lay-on-hands',
    tags: [],
    economy: 'action',
    costs: [cost('healingHands')],
    targeting: { type: 'creature', range: 'touch', filter: { not: enemy } },
    resolution: auto,
    outcomes: { always: [{ e: 'heal', amount: { table: 'healingHandsDice', by: 'characterLevel' } }] },
  }),
  A.action('celestialRevelation', {
    icon: 'sacred-flame',
    tags: [],
    economy: 'bonus',
    costs: [cost('celestialRevelation')],
    requires: available('celestialRevelation'),
    targeting: self,
    resolution: auto,
    outcomes: { always: [transform('celestialRadiantSoul')] },
    variants: [
      revelation('radiantSoul', 'celestialRadiantSoul'),
      A.variant('celestialRevelation', 'necroticShroud', {
        tags: ['harmful'],
        targeting: { type: 'area', shape: 'emanation', size: { ft: 10 }, origin: 'self', filter: enemy },
        // Use the non-spell mental DC rather than requiring a casting class.
        resolution: { kind: 'save', ability: 'cha', dc: { formula: 'focus' } },
        outcomes: {
          once: [transform('celestialNecroticShroud')],
          onSaveFail: [{ e: 'applyStatus', status: 'frightened', duration: next }],
        },
      }),
      A.variant('celestialRevelation', 'radiantConsumption', {
        tags: ['harmful'],
        targeting: { type: 'area', shape: 'emanation', size: { ft: 10 }, origin: 'self' },
        outcomes: {
          once: [transform('celestialRadiantConsumption')],
          always: [{ e: 'damage', type: 'radiant', amount: pb }],
        },
      }),
    ],
  }),
  A.action('cloudsJaunt', {
    icon: 'misty-step',
    tags: ['movement'],
    economy: 'bonus',
    costs: [cost('giantAncestry')],
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: auto,
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 }, provokes: false }] },
  }),
  A.action('tinkerSpark', {
    icon: 'fire-bolt',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 5 } },
    resolution: auto,
    outcomes: { once: [{ e: 'hazard', op: 'transform', reaction: 'ignite', radius: { ft: 5 } }] },
  }),
];
const giantHit = (id: string, icon: string, ...effects: Effect[]) =>
  A.reaction(id, {
    icon,
    window: 'onHit',
    scope: 'self',
    prompt: 'ask',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
        enemy,
        ...(id === 'hillsTumble' ? [{ p: 'size', who: 'target', cmp: '<=', size: 'large' } as const] : []),
      ],
    },
    cost: [cost('giantAncestry')],
    do: effects,
  });
const retaliation = [cost('reaction'), cost('giantAncestry')];
export const speciesReactions: ReactionDef[] = [
  A.reaction('relentlessEndurance', {
    icon: 'second-wind',
    window: 'reducedToZero',
    scope: 'self',
    prompt: 'auto',
    if: { all: [victim, { p: 'hp', who: 'self', cmp: '<=', value: 0 }] },
    cost: [cost('relentlessEndurance')],
    do: [{ e: 'heal', to: 'self', amount: 1 }],
  }),
  giantHit('firesBurn', 'fire-bolt', { e: 'damage', to: 'target', type: 'fire', amount: { dice: '1d10' } }),
  giantHit(
    'frostsChill',
    'ray-of-frost',
    { e: 'damage', to: 'target', type: 'cold', amount: { dice: '1d6' } },
    { e: 'applyStatus', to: 'target', status: 'chilled', duration: next },
  ),
  giantHit('hillsTumble', 'prone', { e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }),
  A.reaction('stonesEndurance', {
    icon: 'shield',
    window: 'beforeDamage',
    scope: 'self',
    if: victim,
    cost: retaliation,
    prompt: 'ask',
    do: [
      {
        e: 'modifyWindow',
        op: 'reduceDamage',
        amount: { max: [0, { sum: [{ dice: '1d12' }, { abilityMod: 'con' }] }] },
      },
    ],
  }),
  A.reaction('stormsThunder', {
    icon: 'thunderwave',
    window: 'afterDamage',
    scope: 'self',
    if: {
      all: [
        victim,
        { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
        { p: 'distance', a: 'self', b: 'attacker', cmp: '<=', d: { ft: 60 } },
      ],
    },
    cost: retaliation,
    prompt: 'ask',
    do: [{ e: 'damage', to: 'attacker', type: 'thunder', amount: { dice: '1d8' } }],
  }),
];
export const speciesResources: ResourceDef[] = [
  A.resource('lineageLevel', { max: { level: 'character' }, recharge: 'never', ui: { panel: false, hidden: true } }),
  ...['breathWeapon', 'giantAncestry'].map((id) =>
    A.resource(id, { max: pb, recharge: 'longRest', ui: { panel: true } }),
  ),
  A.resource('adrenalineRush', { max: pb, recharge: 'shortRest', ui: { panel: true } }),
  ...['draconicFlight', 'largeForm', 'relentlessEndurance', 'healingHands', 'celestialRevelation'].map((id) =>
    A.resource(id, { max: 1, recharge: 'longRest', ui: { panel: true } }),
  ),
  ...[
    'faerieFire',
    'darkness',
    'mistyStep',
    'longstrider',
    'passWithoutTrace',
    'rayOfSickness',
    'holdPerson',
    'falseLife',
    'rayOfEnfeeblement',
  ].map((id) => A.resource(`innate_${id}`, { max: 1, recharge: 'longRest', ui: { panel: false } })),
];
