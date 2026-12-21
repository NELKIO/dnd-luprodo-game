import type {
  Ability,
  Condition,
  DamageType,
  Effect,
  HazardDef,
  Modifier,
  RollSelector,
  StatusDef,
  StatusEndsOn,
  ValueExpr,
} from '@luprodo/rules';
import { authoring, XPHB } from '../../src/pack';

const A = authoring('extended-2024', XPHB);
const spell = (id: string, icon: string, modifiers: Modifier[], extra: Partial<StatusDef> = {}) =>
  A.status(id, { icon, groups: ['magical'], stacking: { policy: 'replace' }, modifiers, ...extra });
const advantage = (on: RollSelector): Modifier => ({ m: 'rollMode', on, mode: 'advantage' });
const penalty = (on: RollSelector): Modifier => ({ m: 'rollMode', on, mode: 'disadvantage' });
const by = { roll: 'attack', side: 'by' } as const;
const against = { roll: 'attack', side: 'against' } as const;
const save = { roll: 'save' } as const;
const ward = penalty(against);
const endSave = (ability: Ability): StatusEndsOn => ({ saveAt: 'endOfTurn', ability, dc: { spellSave: 'source' } });
const harmful: StatusEndsOn = { event: 'actionDeclared', as: 'actor', if: { p: 'action', tag: 'harmful' } };
const onTest: StatusEndsOn[] = [
  { event: 'attackRolled', as: 'actor' },
  { event: 'saveRolled', as: 'actor' },
  { event: 'checkRolled', as: 'actor' },
];
const conscious: StatusEndsOn = { event: 'damageTaken', as: 'target' };
const bane: ValueExpr = { mul: [{ dice: '1d4' }, -1] };
const friend: Condition = {
  any: [
    { p: 'relation', a: 'self', b: 'target', is: 'ally' },
    { p: 'relation', a: 'self', b: 'target', is: 'self' },
  ],
};
const checks = (ability: Ability) => advantage({ roll: 'check', ability });
const stealth = (value: number): Modifier => ({
  m: 'rollBonus',
  on: { roll: 'check', skill: 'stealth', ability: 'dex' },
  value,
});
const illuminated: Modifier = { m: 'tag', tags: ['illuminated'] };
const noStealth: Modifier = { m: 'conditionImmunity', conditions: ['invisible'] };
const tenFeet: Modifier = { m: 'speed', add: { ft: 10 } };
const flight: Modifier = { m: 'tag', tags: ['flying'] };
const allSaves = advantage(save);
const melee: Condition = { p: 'attack', kind: 'melee' };
const inZone = (hazard: string): Condition => ({ p: 'inHazard', who: 'self', hazard });
const celestial = (id: string, type: DamageType, modifiers: Modifier[]) =>
  A.status(id, {
    icon: type === 'necrotic' ? 'frightened' : 'sacred-flame',
    stacking: { key: 'celestialRevelation', policy: 'replace' },
    modifiers,
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: { p: 'isOwnTurn', who: 'self' },
        limit: { per: 'turn', count: 1 },
        do: [{ e: 'damage', to: 'target', type, amount: { pb: 'self' }, crit: 'none' }],
      },
    ],
  });
export const energyTypes = ['fire', 'cold', 'lightning', 'acid', 'thunder'] as const;
export const abilities: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const energyWard = (type: string) => `prot${type.charAt(0).toUpperCase()}${type.slice(1)}`;
export const statuses: StatusDef[] = [
  spell('mageArmor', 'shield', [
    { m: 'ac', formula: { base: 13, abilities: ['dex'] }, when: { p: 'armor', who: 'self', is: 'none' } },
  ]),
  spell('bane', 'hex', [
    { m: 'rollBonus', on: by, value: bane },
    { m: 'rollBonus', on: save, value: bane },
  ]),
  spell('heroism', 'bless', [{ m: 'conditionImmunity', conditions: ['frightened'] }], {
    triggers: [
      {
        on: 'turnStart',
        do: [{ e: 'tempHp', to: 'self', amount: { max: [0, { abilityMod: 'spellcasting', of: 'source' }] } }],
      },
    ],
  }),
  spell('sanctuary', 'shield', [ward], { endsOn: [harmful, { event: 'attackRolled', as: 'actor' }] }),
  spell('longstrider', 'dash', [tenFeet]),
  spell('protectionFromEvilAndGood', 'shield', [
    {
      ...ward,
      when: {
        p: 'creatureType',
        who: 'attacker',
        in: ['fiend', 'undead', 'fey', 'celestial', 'aberration', 'elemental'],
      },
    },
    { m: 'conditionImmunity', conditions: ['charmed', 'frightened'] },
  ]),
  spell('aid', 'healing-word', [{ m: 'hpMax', add: 5 }]),
  spell('spellBlind', 'blinded', [], { implies: ['blinded'], endsOn: [endSave('con')] }),
  spell('spellDeaf', 'thunderwave', [], { implies: ['deafened'], endsOn: [endSave('con')] }),
  spell('blur', 'misty-step', [ward]),
  spell('mirrorImage', 'misty-step', [{ m: 'ac', add: 3 }]),
  spell('magicWeapon', 'spiritual-weapon', [
    { m: 'rollBonus', on: { ...by, attack: 'weapon' }, value: 1 },
    { m: 'damageBonus', on: { attack: 'weapon' }, value: 1 },
  ]),
  spell('passWithoutTrace', 'hide', [stealth(10)], {
    aura: { radius: { ft: 30 }, affects: friend, apply: 'veiledSteps' },
  }),
  spell(
    'veiledSteps',
    'hide',
    [{ ...stealth(10), when: { p: 'distance', a: 'self', b: 'source', cmp: '<=', d: { ft: 30 } } }],
    { stacking: { key: 'passWithoutTrace', policy: 'replace' } },
  ),
  spell(
    'rayOfEnfeeblement',
    'ray-of-frost',
    [
      { ...penalty(by), when: melee },
      { m: 'damageBonus', on: { attack: 'weapon' }, value: bane },
    ],
    { endsOn: [endSave('con')] },
  ),
  spell('shiningSmite', 'divine-smite', [advantage(against), illuminated, noStealth]),
  spell(
    'slow',
    'slow',
    [
      { m: 'ac', add: -2 },
      { m: 'rollBonus', on: { roll: 'save', ability: 'dex' }, value: -2 },
      { m: 'speed', multiply: 0.5 },
      { m: 'block', what: 'bonusActions' },
      { m: 'block', what: 'reactions' },
    ],
    { endsOn: [endSave('wis')] },
  ),
  spell(
    'crusadersMantle',
    'spirit-guardians',
    [{ m: 'damageBonus', on: { attack: 'weapon' }, type: 'radiant', value: { dice: '1d4' } }],
    { aura: { radius: { ft: 30 }, affects: friend, apply: 'mantleRadiance' } },
  ),
  spell(
    'mantleRadiance',
    'sacred-flame',
    [
      {
        m: 'damageBonus',
        on: { attack: 'weapon' },
        type: 'radiant',
        value: { dice: '1d4' },
        when: { p: 'distance', a: 'self', b: 'source', cmp: '<=', d: { ft: 30 } },
      },
    ],
    { stacking: { key: 'crusadersMantle', policy: 'replace' } },
  ),
  spell('beaconOfHope', 'bless', [advantage({ roll: 'save', ability: 'wis' }), advantage({ roll: 'deathSave' })]),
  spell('fly', 'dash', [{ m: 'speed', set: { ft: 60 } }, flight]),
  ...energyTypes.map((type) =>
    spell(energyWard(type), 'shield', [{ m: 'resistance', types: [type], level: 'resist' }]),
  ),
  spell('blink', 'misty-step', [ward]),
  spell('bestowCurse', 'hex', [penalty(save), penalty(by)]),
  spell('curseCaster', 'hex', [
    {
      m: 'damageBonus',
      on: {},
      type: 'necrotic',
      value: { dice: '1d8' },
      when: { p: 'hasStatus', who: 'target', status: 'bestowCurse', from: 'self' },
    },
  ]),
  spell('barkskin', 'shield', [{ m: 'ac', formula: { base: 17, abilities: [] } }]),
  spell('darknessObscured', 'blinded', [{ ...penalty(by), when: inZone('darkness') }]),
  spell('sleetStormZone', 'ray-of-frost', [
    { ...penalty(by), when: inZone('sleetStorm') },
    { ...penalty({ roll: 'concentration' }), when: inZone('sleetStorm') },
  ]),
  spell(
    'stinkingCloudNausea',
    'poisoned',
    [
      { m: 'block', what: 'actions' },
      { m: 'block', what: 'bonusActions' },
    ],
    { implies: ['poisoned'], groups: ['magical', 'poison'] },
  ),
  spell('shocked', 'lightning-bolt', [{ m: 'block', what: 'reactions' }]),
  spell('disguiseSelf', 'hide', [
    stealth(2),
    { m: 'rollBonus', on: { roll: 'check', skill: 'deception', ability: 'cha' }, value: 2 },
  ]),
  spell('drowsy', 'hourglass', [], {
    implies: ['incapacitated'],
    endsOn: [conscious],
    triggers: [
      {
        on: 'turnEnd',
        if: { not: { p: 'hasStatus', who: 'self', status: 'deepSleep' } },
        do: [
          {
            e: 'save',
            who: 'self',
            ability: 'wis',
            dc: { spellSave: 'source' },
            onFail: [{ e: 'applyStatus', to: 'self', status: 'deepSleep', duration: { minutes: 1 } }],
            onSuccess: [{ e: 'removeStatus', from: 'self', status: 'drowsy' }],
          },
        ],
      },
      // A trigger applies its child as the bearer. Keep the parent tied to the caster
      // so damage, dispelling or losing concentration also wakes a sleeping target.
      { on: 'statusRemoved', do: [{ e: 'removeStatus', from: 'self', status: 'deepSleep' }] },
    ],
  }),
  spell('deepSleep', 'hourglass', [], { implies: ['unconscious'], endsOn: [conscious] }),
  spell('laughing', 'vicious-mockery', [], {
    implies: ['incapacitated', 'prone'],
    endsOn: [endSave('wis'), conscious],
  }),
  spell('irrationalFear', 'frightened', [], { implies: ['frightened'], endsOn: [endSave('wis')] }),
  spell('thornSnare', 'entangle', [], {
    implies: ['restrained'],
    endsOn: [endSave('str')],
    triggers: [{ on: 'turnStart', do: [{ e: 'damage', to: 'self', type: 'piercing', amount: { dice: '1d6' } }] }],
  }),
  spell('witchBoltLink', 'lightning-bolt', [{ m: 'tag', tags: ['conductive'] }]),
  spell('heatedMetal', 'burning-hands', [penalty(by), penalty({ roll: 'check' })]),
  spell('metalLink', 'searing-smite', [{ m: 'tag', tags: ['hotMetal'] }]),
  spell('seeInvisibility', 'invisible', [{ m: 'sense', sense: 'truesight', range: { ft: 120 } }]),
  spell('vanished', 'invisible', [], {
    implies: ['invisible'],
    endsOn: [
      harmful,
      { event: 'attackRolled', as: 'actor' },
      { event: 'actionDeclared', as: 'actor', if: { p: 'action', isSpell: true } },
    ],
  }),
  spell('acidResidue', 'chromatic-orb', [], {
    triggers: [
      {
        on: 'turnEnd',
        do: [
          { e: 'damage', type: 'acid', amount: { dice: '2d4' }, to: 'self' },
          { e: 'removeStatus', from: 'self', status: 'acidResidue' },
        ],
      },
    ],
  }),
  ...abilities.map((ability) => spell(`enhance_${ability}`, 'bless', [checks(ability)])),
  A.status('healerRally', { icon: 'cure-wounds', modifiers: [advantage({ roll: 'deathSave' })] }),
  A.status('musicianInspire', {
    icon: 'bardic-inspiration',
    modifiers: [advantage({ roll: 'd20Test' })],
    endsOn: onTest,
  }),
  A.status('luckyAdvantage', { icon: 'bless', modifiers: [advantage({ roll: 'd20Test' })], endsOn: onTest }),
  celestial('celestialRadiantSoul', 'radiant', [flight]),
  celestial('celestialNecroticShroud', 'necrotic', [{ m: 'conditionImmunity', conditions: ['frightened'] }]),
  celestial('celestialRadiantConsumption', 'radiant', [illuminated]),
  A.status('goliathLargeForm', {
    icon: 'rage',
    modifiers: [tenFeet, checks('str'), { m: 'tag', tags: ['largeForm'] }],
  }),
  A.status('dragonWings', { icon: 'dash', modifiers: [flight, { m: 'speed', add: { ft: 30 } }] }),
  A.status('chargerMomentum', {
    icon: 'dash',
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: melee,
        limit: { per: 'turn', count: 1 },
        do: [
          { e: 'damage', type: 'weapon', amount: { dice: '1d8' } },
          { e: 'removeStatus', from: 'self', status: 'chargerMomentum' },
        ],
      },
    ],
  }),
  A.status('mageSlayerGuard', {
    icon: 'counterspell',
    modifiers: [allSaves],
    endsOn: [{ event: 'saveRolled', as: 'actor' }],
  }),
  A.status('sentinelStop', {
    icon: 'restrained',
    modifiers: [
      { m: 'speed', set: 0 },
      { m: 'block', what: 'movement' },
    ],
  }),
  A.status('duelistParry', { icon: 'shield', modifiers: [{ m: 'ac', add: { pb: 'self' } }] }),
];

const zone = (status: string): Effect => ({ e: 'applyStatus', status, duration: { rounds: 1 } });
const sleet: Effect[] = [
  zone('sleetStormZone'),
  {
    e: 'save',
    who: 'target',
    ability: 'dex',
    dc: { spellSave: 'self' },
    onFail: [
      { e: 'applyStatus', status: 'prone', duration: 'permanent' },
      { e: 'endConcentration', who: 'target' },
    ],
  },
];
const fire: ValueExpr = { table: 'sphereFireDice', by: 'slotLevel' };
const splash = (id: string, type: DamageType, table: string): HazardDef => {
  const amount: ValueExpr = { table, by: 'slotLevel' };
  const hit: Effect = {
    e: 'save',
    who: 'target',
    ability: 'dex',
    dc: { spellSave: 'self' },
    onFail: [{ e: 'damage', type, amount }],
    ...(type === 'lightning' ? { onSuccess: [{ e: 'damage' as const, type, amount: { half: amount } }] } : {}),
  };
  return A.hazard(id, { layer: 'cloud', duration: { rounds: 1 }, onEnter: [hit], onTurnStart: [hit] });
};
export const hazards: HazardDef[] = [
  splash('iceShards', 'cold', 'knifeColdDice'),
  splash('arrowArc', 'lightning', 'arrowArcDice'),
  A.hazard('darkness', {
    layer: 'cloud',
    blocksSight: true,
    modifiers: [penalty(by)],
    onEnter: [zone('darknessObscured')],
    onTurnStart: [zone('darknessObscured')],
    duration: { minutes: 10 },
    transforms: { clear: null },
  }),
  A.hazard('spikeGrowth', {
    layer: 'ground',
    difficultTerrain: true,
    onEnter: [{ e: 'damage', amount: { dice: '2d4' }, type: 'piercing' }],
    duration: { minutes: 10 },
    transforms: { clear: null },
  }),
  A.hazard('sleetStorm', {
    layer: 'cloud',
    blocksSight: true,
    difficultTerrain: true,
    onEnter: sleet,
    onTurnStart: sleet,
    duration: { minutes: 1 },
    transforms: { clear: null },
  }),
  A.hazard('stinkingCloud', {
    layer: 'cloud',
    blocksSight: true,
    onTurnStart: [
      {
        e: 'save',
        who: 'target',
        ability: 'con',
        dc: { spellSave: 'self' },
        onFail: [
          {
            e: 'applyStatus',
            status: 'stinkingCloudNausea',
            duration: { until: 'endOfTurn', whose: 'target', which: 'current' },
          },
        ],
      },
    ],
    duration: { minutes: 1 },
    transforms: { clear: null },
  }),
  A.hazard('flamingSphere', {
    layer: 'ground',
    onTurnEnd: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'damage', amount: fire, type: 'fire' }],
        onSuccess: [{ e: 'damage', amount: { half: fire }, type: 'fire' }],
      },
    ],
    duration: { minutes: 1 },
    transforms: { douse: null, clear: null },
  }),
];
