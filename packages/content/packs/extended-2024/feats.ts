import type {
  Ability,
  ActionDef,
  Condition,
  Effect,
  FeatureDef,
  ListDef,
  Modifier,
  ReactionDef,
  ResourceDef,
  Trigger,
  ValueExpr,
} from '@luprodo/rules';
import { authoring, type ContentPack, type WithProvenance, XPHB } from '../../src/pack';

const A = authoring('extended-2024', XPHB);
const pb = { pb: 'self' } as const;
const once = { per: 'turn', count: 1 } as const;
const next = { until: 'startOfTurn', whose: 'self', which: 'next' } as const;
const turn = { until: 'endOfTurn', whose: 'self', which: 'current' } as const;
const self = { type: 'self' } as const;
const auto = { kind: 'auto' } as const;
const cost = (res: string) => ({ res, amount: 1 });
const react = [cost('reaction')];
const victim: Condition = { p: 'relation', a: 'self', b: 'target', is: 'self' };
const enemy: Condition = { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' };
const ally: Condition = { p: 'relation', a: 'self', b: 'target', is: 'ally' };
const shield: Condition = { p: 'wielding', who: 'self', shield: true };
const pole: Condition = {
  p: 'wielding',
  who: 'self',
  hand: 'main',
  weapon: { kinds: ['spear', 'quarterstaff'] },
};
const crossbow: Condition = {
  p: 'wielding',
  who: 'self',
  weapon: { kinds: ['handCrossbow', 'lightCrossbow', 'heavyCrossbow'] },
};
const dual: Condition = {
  all: [
    { p: 'wielding', who: 'self', hand: 'main', weapon: { range: 'melee' } },
    { p: 'wielding', who: 'self', hand: 'off', weapon: { range: 'melee' } },
  ],
};
const attack: Condition = { p: 'attack', via: 'weapon' };
const unarmed: Condition = { p: 'attack', via: 'unarmed' };
const melee: Condition = { p: 'attack', kind: 'melee' };
const spell: Condition = { p: 'action', isSpell: true };
const ranged = { roll: 'attack', side: 'by', attack: 'ranged' } as const;
const bySpell = { roll: 'attack', side: 'by', attack: 'spell' } as const;
const closeRange: Condition = { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { ft: 5 } };
const dex: Modifier = { m: 'ability', ability: 'dex', add: 1, max: 20 };
const feature = (id: string, body: Pick<FeatureDef, 'triggers' | 'grants' | 'modifiers'>) =>
  A.feature(id, { origin: 'feat', ...body });
const passive = (id: string, ...modifiers: Modifier[]) => feature(id, { modifiers });
const hit = (condition: Condition, ...effects: Effect[]): Trigger => ({
  on: 'attackHit',
  as: 'actor',
  if: condition,
  limit: once,
  do: effects,
});
const push = (ft: number): Effect => ({ e: 'move', who: 'target', kind: 'push', d: { ft }, from: 'self' });
const extra = (dice: string): Effect => ({ e: 'damage', type: 'weapon', amount: { dice } });
const learned = (...ids: string[]) => ids.map((id) => ({ res: `innate_${id}`, max: 1 }));
const study = (id: string, ...actions: string[]) =>
  feature(id, { grants: { actions, resources: learned(...actions) } });
const wizardGrant: FeatureDef['grants'] = {
  actions: ['fireBolt', 'rayOfFrost'],
  reactions: ['shield', 'initiateShield'],
  resources: learned('shield'),
};
const mental: Ability[] = ['int', 'wis', 'cha'];
const martial: Ability[] = ['str', 'dex'];
export const FEAT_ABILITY_OPTIONS: Record<string, Ability[]> = {
  greatWeaponMaster: ['str'],
  sharpshooter: ['dex'],
  warCaster: mental,
  sentinel: martial,
  resilient: ['str', 'dex', 'con', 'int', 'wis', 'cha'],
  defensiveDuelist: ['dex'],
  heavyArmorMaster: ['str', 'con'],
  mediumArmorMaster: martial,
  shieldMaster: ['str'],
  dualWielder: martial,
  polearmMaster: martial,
  crossbowExpert: ['dex'],
  feyTouched: mental,
  shadowTouched: mental,
  spellSniper: mental,
  mageSlayer: martial,
  charger: martial,
  speedy: ['dex', 'con'],
  elementalAdept: mental,
  inspiringLeader: ['wis', 'cha'],
  telekinetic: mental,
  observant: ['int', 'wis'],
};
const origin = [
  'alert',
  'crafter',
  'healer',
  'lucky',
  'magicInitiate',
  'musician',
  'savageAttacker',
  'skilled',
  'tavernBrawler',
  'tough',
];
const traditions = ['magicInitiateCleric', 'magicInitiateDruid', 'magicInitiateWizard'];
export const levelFourFeatsList: string[] = [
  'asi',
  ...Object.keys(FEAT_ABILITY_OPTIONS),
  ...origin.filter((id) => id !== 'magicInitiate'),
  ...traditions,
];
export const featLists: WithProvenance<ListDef>[] = [
  A.list('originFeats', origin),
  A.list('magicInitiateTraditions', traditions),
];

// This record belongs to this pack already. Replace it in records.features rather
// than patching our own record (patchOwnRecord), preserving the existing loc keys.
export const tavernBrawler = feature('tavernBrawler', {
  modifiers: [
    { m: 'proficiency', in: ['improvised'] },
    {
      m: 'damageBonus',
      on: { attack: 'melee' },
      type: 'bludgeoning',
      value: { sum: [{ dice: '1d4' }, -1] },
      when: { all: [unarmed, { not: { p: 'hasFeature', who: 'self', feature: 'martialArts' } }] },
    },
  ],
  triggers: [hit({ all: [unarmed, { p: 'isOwnTurn', who: 'self' }] }, push(5))],
});
const sharpshooter: Modifier[] = [
  dex,
  { m: 'rollBonus', on: ranged, when: attack, value: 2 },
  { m: 'rollMode', on: ranged, mode: 'advantage', when: { all: [attack, closeRange] } },
];
export const featPatches = {
  features: {
    sharpshooter: { modifiers: sharpshooter },
    magicInitiate: { grants: wizardGrant },
    skilled: { modifiers: [{ m: 'proficiency', in: ['perception', 'insight', 'investigation'] }] },
  },
  lists: { levelFourFeats: { items: levelFourFeatsList } },
} satisfies NonNullable<ContentPack['patches']>;

export const featFeatures: FeatureDef[] = [
  passive(
    'crafter',
    { m: 'proficiency', in: ['carpentersTools', 'smithsTools', 'tinkersTools'] },
    { m: 'rollBonus', on: { roll: 'check', ability: 'int', skill: 'investigation' }, value: pb },
  ),
  feature('healer', {
    grants: { actions: ['battleMedic'] },
    modifiers: [{ m: 'rollMode', on: { roll: 'check', ability: 'wis', skill: 'medicine' }, mode: 'advantage' }],
  }),
  feature('lucky', {
    grants: { actions: ['luckyAdvantage'], reactions: ['luckyDisrupt'], resources: [{ res: 'luckPoints', max: pb }] },
  }),
  feature('musician', {
    grants: { actions: ['inspiringSong'] },
    modifiers: [{ m: 'proficiency', in: ['lute', 'flute', 'drum'] }],
  }),
  feature('savageAttacker', { triggers: [hit(attack, extra('1d4'))] }),
  feature('magicInitiateCleric', {
    grants: { actions: ['sacredFlame', 'guidance', 'healingWord'], resources: learned('healingWord') },
  }),
  feature('magicInitiateDruid', {
    grants: { actions: ['produceFlame', 'shillelagh', 'entangle'], resources: learned('entangle') },
  }),
  feature('magicInitiateWizard', { grants: wizardGrant }),
  feature('sentinel', {
    grants: { reactions: ['opportunityAttack', 'sentinelStrike'] },
    triggers: [
      hit(
        { all: [melee, { not: { p: 'isOwnTurn', who: 'self' } }] },
        {
          e: 'applyStatus',
          status: 'sentinelStop',
          duration: { until: 'endOfTurn', whose: 'target', which: 'current' },
        },
      ),
    ],
  }),
  // Constitution is the default until the creator supplies the selected ability.
  passive('resilient', { m: 'proficiency', in: ['save:con'] }),
  feature('defensiveDuelist', { grants: { reactions: ['defensiveDuelist'] } }),
  feature('heavyArmorMaster', { grants: { reactions: ['heavyArmorMaster'] } }),
  passive('mediumArmorMaster', {
    m: 'ac',
    when: { p: 'armor', who: 'self', is: 'medium' },
    add: { max: [0, { min: [1, { sum: [{ abilityMod: 'dex' }, -2] }] }] },
  }),
  feature('shieldMaster', {
    grants: { actions: ['shieldBash'], reactions: ['shieldDeflect'] },
    modifiers: [{ m: 'rollMode', on: { roll: 'save', ability: 'dex' }, mode: 'advantage', when: shield }],
  }),
  passive(
    'dualWielder',
    { m: 'ac', add: 1, when: dual },
    {
      m: 'damageBonus',
      on: { attack: 'weapon' },
      when: { all: [dual, { p: 'action', id: 'offhandAttack' }] },
      value: { max: [0, { abilityMod: 'attack' }] },
    },
  ),
  feature('polearmMaster', { grants: { actions: ['poleStrike'], reactions: ['polearmOpportunity'] } }),
  feature('crossbowExpert', {
    grants: { actions: ['crossbowBonusShot'] },
    modifiers: [dex, { m: 'rollMode', on: ranged, mode: 'advantage', when: { all: [attack, crossbow, closeRange] } }],
  }),
  study('feyTouched', 'mistyStep', 'bless'),
  study('shadowTouched', 'invisibility', 'inflictWounds'),
  passive(
    'spellSniper',
    { m: 'rollBonus', on: bySpell, value: 1 },
    { m: 'rollMode', on: bySpell, mode: 'advantage', when: { all: [{ p: 'attack', kind: 'ranged' }, closeRange] } },
  ),
  feature('mageSlayer', {
    modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'advantage', when: spell }],
    triggers: [
      hit({ all: [attack, { p: 'isConcentrating', who: 'target' }] }, extra('1d6'), {
        e: 'applyStatus',
        to: 'self',
        status: 'mageSlayerGuard',
        duration: next,
      }),
    ],
  }),
  feature('charger', {
    grants: { actions: ['chargeStrike'] },
    modifiers: [{ m: 'speed', add: { ft: 10 }, when: { p: 'hasStatus', who: 'self', status: 'dashing' } }],
  }),
  passive(
    'speedy',
    { m: 'speed', add: { ft: 10 } },
    {
      m: 'rollMode',
      on: { roll: 'attack', side: 'against', attack: 'melee' },
      mode: 'disadvantage',
      when: { p: 'isOwnTurn', who: 'self' },
    },
  ),
  passive(
    'elementalAdept',
    { m: 'damageBonus', on: { attack: 'spell' }, value: 2, when: spell },
    { m: 'tag', tags: ['elementalAdept'] },
  ),
  feature('inspiringLeader', { grants: { actions: ['inspiringSpeech'] } }),
  feature('telekinetic', { grants: { actions: ['telekineticShove'] } }),
  feature('observant', {
    modifiers: [
      { m: 'proficiency', in: ['perception', 'investigation'] },
      { m: 'expertise', in: ['perception'] },
    ],
    grants: { actions: ['quickSearch'] },
  }),
];
const charge: Effect = { e: 'applyStatus', to: 'self', status: 'chargerMomentum', duration: turn };
const damage = (amount: ValueExpr, type: 'bludgeoning' | 'weapon'): Effect => ({
  e: 'damage',
  type,
  amount: { sum: [amount, { abilityMod: 'attack' }] },
});
export const featActions: ActionDef[] = [
  A.action('battleMedic', {
    icon: 'cure-wounds',
    tags: [],
    economy: 'action',
    targeting: {
      type: 'creature',
      range: 'touch',
      filter: { all: [{ any: [victim, ally] }, { not: { p: 'hasStatus', who: 'target', status: 'healerRally' } }] },
    },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'heal', amount: { sum: [{ dice: '1d8' }, pb] } },
        { e: 'applyStatus', status: 'healerRally', duration: { untilRest: 'short' } },
      ],
    },
  }),
  A.action('luckyAdvantage', {
    icon: 'bless',
    tags: [],
    economy: 'free',
    costs: [cost('luckPoints')],
    requires: { not: { p: 'hasStatus', who: 'self', status: 'luckyAdvantage' } },
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', status: 'luckyAdvantage', duration: next }] },
  }),
  A.action('inspiringSong', {
    icon: 'bardic-inspiration',
    tags: [],
    economy: 'action',
    limits: { per: 'shortRest', count: 1 },
    targeting: { type: 'creature', range: { ft: 30 }, filter: ally, count: pb, distinct: true },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'resource', who: 'target', res: 'heroicInspiration', delta: 1 },
        { e: 'applyStatus', status: 'musicianInspire', duration: { untilRest: 'long' } },
      ],
    },
  }),
  A.action('shieldBash', {
    icon: 'shield',
    tags: ['harmful'],
    economy: 'bonus',
    requires: shield,
    targeting: { type: 'creature', range: { ft: 5 }, filter: { p: 'size', who: 'target', cmp: '<=', size: 'large' } },
    resolution: { kind: 'save', ability: 'str', dc: { formula: 'weaponMastery' } },
    outcomes: { onSaveFail: [push(5)] },
    variants: [
      A.variant('shieldBash', 'shove', { outcomes: { onSaveFail: [push(5)] } }),
      A.variant('shieldBash', 'topple', {
        outcomes: { onSaveFail: [{ e: 'applyStatus', status: 'prone', duration: 'permanent' }] },
      }),
    ],
  }),
  // Bonus attacks, not Light off-hand attacks (which have separate engine prerequisites).
  A.action('poleStrike', {
    icon: 'melee-attack',
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    requires: pole,
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [damage({ dice: '1d4' }, 'bludgeoning')] },
  }),
  A.action('crossbowBonusShot', {
    icon: 'ranged-attack',
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    requires: crossbow,
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: { onHit: [damage({ weaponDamage: 'main' }, 'weapon')] },
  }),
  A.action('chargeStrike', {
    icon: 'dash',
    tags: [],
    economy: 'free',
    limits: once,
    targeting: self,
    resolution: auto,
    outcomes: { always: [charge] },
    variants: [
      A.variant('chargeStrike', 'damage', { outcomes: { always: [charge] } }),
      A.variant('chargeStrike', 'push', {
        tags: ['attack', 'harmful', 'weapon'],
        economy: 'action',
        requires: { p: 'wielding', who: 'self', hand: 'main', weapon: { range: 'melee' } },
        targeting: { type: 'creature', range: 'reach' },
        resolution: { kind: 'attack', attack: 'meleeWeapon' },
        outcomes: { onHit: [damage({ weaponDamage: 'main' }, 'weapon'), push(10)] },
      }),
    ],
  }),
  A.action('inspiringSpeech', {
    icon: 'bardic-inspiration',
    tags: [],
    economy: 'action',
    limits: { per: 'shortRest', count: 1 },
    targeting: { type: 'creature', range: { ft: 30 }, filter: { any: [victim, ally] }, count: 6, distinct: true },
    resolution: auto,
    outcomes: {
      always: [
        {
          e: 'tempHp',
          to: 'target',
          amount: { sum: [{ level: 'character' }, { max: [{ abilityMod: 'wis' }, { abilityMod: 'cha' }] }] },
        },
      ],
    },
  }),
  A.action('telekineticShove', {
    icon: 'shove',
    tags: ['harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'save', ability: 'str', dc: { formula: 'focus' } },
    outcomes: { onSaveFail: [push(5)] },
    variants: [
      A.variant('telekineticShove', 'push', { outcomes: { onSaveFail: [push(5)] } }),
      A.variant('telekineticShove', 'pull', {
        outcomes: { onSaveFail: [{ e: 'move', who: 'target', kind: 'pull', d: { ft: 5 }, from: 'self' }] },
      }),
      A.variant('telekineticShove', 'pullAlly', {
        tags: [],
        targeting: { type: 'creature', range: { ft: 30 }, filter: ally },
        resolution: auto,
        outcomes: { always: [{ e: 'move', who: 'target', kind: 'pull', d: { ft: 5 }, from: 'self' }] },
      }),
    ],
  }),
  A.action('quickSearch', {
    icon: 'search',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'creature', range: { ft: 60 }, filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' } },
    resolution: { kind: 'abilityCheck', ability: 'wis', skill: 'perception', dc: { tier: 'medium' } },
    outcomes: { onCheckSuccess: [{ e: 'applyStatus', to: 'target', status: 'distracted', duration: next }] },
  }),
];
const hitSelf: Condition = { all: [victim, { p: 'attack' }, { p: 'outcome', is: 'hit' }] };
const parry = (id: string, status: string, condition: Condition, costs = react) =>
  A.reaction(id, {
    icon: 'shield',
    window: 'afterRoll',
    scope: 'self',
    if: condition,
    cost: costs,
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'applyStatus', status, to: 'self', duration: next }],
  });
export const featReactions: ReactionDef[] = [
  parry('initiateShield', 'shieldSpell', hitSelf, [...react, cost('innate_shield')]),
  parry('defensiveDuelist', 'duelistParry', {
    all: [hitSelf, melee, { p: 'wielding', who: 'self', weapon: { properties: ['finesse'] } }],
  }),
  A.reaction('luckyDisrupt', {
    icon: 'hex',
    window: 'beforeAction',
    scope: 'self',
    if: { all: [victim, enemy, { p: 'action', tag: 'attack' }] },
    cost: [cost('luckPoints')],
    prompt: 'ask',
    do: [{ e: 'applyStatus', to: 'attacker', status: 'sapped', duration: { rounds: 1 } }],
  }),
  A.reaction('sentinelStrike', {
    icon: 'melee-attack',
    window: 'onHit',
    scope: { observerWithin: { ft: 5 }, canSee: true },
    if: { all: [enemy, ally, { p: 'distance', a: 'self', b: 'attacker', cmp: '<=', d: { ft: 5 } }] },
    cost: react,
    prompt: 'ask',
    do: [{ e: 'attack', with: 'main', target: 'attacker' }],
  }),
  A.reaction('polearmOpportunity', {
    icon: 'melee-attack',
    // Movement emits leftReach but not enteredReach. Brace before the foe's attack instead.
    window: 'beforeAction',
    scope: { observerWithin: { ft: 5 }, canSee: true },
    if: { all: [pole, enemy, { p: 'action', tag: 'attack' }] },
    cost: react,
    prompt: 'ask',
    do: [{ e: 'attack', with: 'main', target: 'source' }],
  }),
  A.reaction('heavyArmorMaster', {
    icon: 'shield',
    window: 'beforeDamage',
    scope: 'self',
    if: {
      all: [
        victim,
        { p: 'armor', who: 'self', is: 'heavy' },
        { p: 'damageType', in: ['bludgeoning', 'piercing', 'slashing'] },
      ],
    },
    cost: [],
    prompt: 'auto',
    do: [{ e: 'modifyWindow', op: 'reduceDamage', amount: pb }],
  }),
  A.reaction('shieldDeflect', {
    icon: 'shield',
    window: 'beforeDamage',
    scope: 'self',
    if: { all: [victim, shield, { p: 'outcome', is: 'saveSucceeded' }] },
    cost: react,
    prompt: 'ask',
    do: [{ e: 'modifyWindow', op: 'reduceDamage', amount: 1000 }],
  }),
];
export const featResources: ResourceDef[] = [
  A.resource('luckPoints', { max: pb, recharge: 'longRest', ui: { panel: true } }),
  ...['healingWord', 'entangle', 'shield', 'bless', 'invisibility', 'inflictWounds'].map((id) =>
    A.resource(`innate_${id}`, { max: 1, recharge: 'longRest', ui: { panel: false } }),
  ),
];
