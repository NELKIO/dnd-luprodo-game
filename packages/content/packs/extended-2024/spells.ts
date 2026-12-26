import type {
  Ability,
  ActionDef,
  ActionOutcomes,
  ActionResolution,
  Condition,
  DamageType,
  DurationSpec,
  Effect,
  ReactionDef,
  SpellInfo,
  Targeting,
  ValueExpr,
} from '@luprodo/rules';
import { authoring, XPHB } from '../../src/pack';
import { lists } from '../core-srd521/classes';
import { abilities, energyTypes, energyWard } from './statuses';

const A = authoring('extended-2024', XPHB);
const minute = { minutes: 1 };
const hour = { hours: 1 };
const next = { until: 'startOfTurn', whose: 'self', which: 'next' } as const;
const targetEnd = { until: 'endOfTurn', whose: 'target', which: 'next' } as const;
const self: Targeting = { type: 'self' };
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const ally: Condition = { p: 'relation', a: 'self', b: 'target', is: 'ally' };
const friend: Condition = { any: [ally, { p: 'relation', a: 'self', b: 'target', is: 'self' }] };
const down: Condition = { all: [ally, { p: 'hp', who: 'target', cmp: '<=', value: 0 }] };
const marked = (status: string): Condition => ({ p: 'hasStatus', who: 'target', status, from: 'self' });
const creature = (range: number | 'touch' | 'reach', filter?: Condition, count?: number): Targeting => ({
  type: 'creature',
  range: typeof range === 'number' ? { ft: range } : range,
  ...(filter ? { filter } : {}),
  ...(count ? { count, distinct: true } : {}),
});
const touch = creature('touch', friend, 1);
const smite = creature('reach', marked('smiteOpening'));
const area = (shape: 'cube' | 'sphere' | 'cylinder', range: number, size: number, filter?: Condition): Targeting => ({
  type: 'area',
  shape,
  origin: 'point',
  range: { ft: range },
  size: { ft: size },
  ...(filter ? { filter } : {}),
});
const emanation = (size: number, filter = ally): Targeting => ({
  type: 'area',
  shape: 'emanation',
  origin: 'self',
  size: { ft: size },
  filter,
});
const cone = (ft: number): Targeting => ({ type: 'area', shape: 'cone', size: { ft }, origin: 'self' });
const auto: ActionResolution = { kind: 'auto' };
const ranged: ActionResolution = { kind: 'attack', attack: 'rangedSpell' };
const melee: ActionResolution = { kind: 'attack', attack: 'meleeSpell' };
const save = (ability: Ability): ActionResolution => ({ kind: 'save', ability, dc: { spellSave: 'self' } });
const test = (ability: Ability, ...onFail: Effect[]): Effect => ({
  e: 'save',
  who: 'target',
  ability,
  dc: { spellSave: 'self' },
  onFail,
});
const hurt = (type: DamageType, dice: string | ValueExpr): Effect => ({
  e: 'damage',
  type,
  amount: typeof dice === 'string' ? { dice } : dice,
});
const heal = (amount: ValueExpr): Effect => ({ e: 'heal', amount });
const add = (status: string, duration: DurationSpec = 'concentration', to: 'target' | 'self' = 'target'): Effect => ({
  e: 'applyStatus',
  to,
  status,
  duration,
});
const strip = (status: string): Effect => ({ e: 'removeStatus', status });
const push = (ft: number): Effect => ({ e: 'move', who: 'target', kind: 'push', d: { ft }, from: 'self' });
const grant = (action: string): Effect => ({ e: 'grantAction', action, to: 'self', until: 'concentration' });
const ground = (hazard: string, ft: number): Effect => ({
  e: 'hazard',
  op: 'create',
  hazard,
  at: 'point',
  radius: { ft },
});
const transform = (reaction: 'ignite' | 'douse' | 'clear', ft: number): Effect => ({
  e: 'hazard',
  op: 'transform',
  reaction,
  radius: { ft },
});
const prone = add('prone', 'permanent');
const slot: ValueExpr = { table: 'slotLevel', by: 'slotLevel' };
const summonSlot: ValueExpr = { slotLevel: true };
const point = (ft: number): Targeting => ({ type: 'point', range: { ft } });
const summonSpell = (creatureId: string): ActionOutcomes => ({
  once: [{ e: 'summon', creature: creatureId, duration: hour, controlledBy: 'self' }],
});
const summonAttack = (
  id: string,
  icon: string,
  range: number | 'reach',
  attack: 'meleeWeapon' | 'rangedWeapon',
  outcomes: ActionOutcomes,
  variants?: ActionDef['variants'],
): ActionDef =>
  A.action(id, {
    icon,
    economy: 'action',
    tags: ['attack', 'harmful'],
    targeting: creature(range),
    resolution: { kind: 'attack', attack },
    outcomes,
    ...(variants ? { variants } : {}),
  });
const elementalHit = (type: DamageType): ActionOutcomes => ({
  onHit: [hurt(type, { sum: [{ dice: '1d10' }, 4, summonSlot] })],
});
const vineLash: Effect[] = [
  hurt('bludgeoning', '4d8'),
  { e: 'move', who: 'target', kind: 'pull', d: { ft: 30 }, from: 'self' },
];
const always = (...effects: Effect[]): ActionOutcomes => ({ always: effects });
const fail = (...effects: Effect[]): ActionOutcomes => ({ onSaveFail: effects });
const half = (...effects: Effect[]): ActionOutcomes => ({ onSaveFail: effects, onSaveSuccess: 'half' });
const plusTarget = { targets: 1 };
const scale: SpellInfo['cantripScaling'] = { at: [5, 11, 17], damageDice: '1d8' };
const burst = (type: DamageType): ActionOutcomes => ({ onHit: [hurt(type, '1d8')] });
const aura = (id: string, child = id): ActionOutcomes => ({
  once: [add(id, 'concentration', 'self')],
  always: [add(child)],
});
const vampHit = [hurt('necrotic', '3d6'), { e: 'heal', to: 'self', amount: { dice: '2d6' } } satisfies Effect];
const commandHalt = fail(add('incapacitated', targetEnd));
const poisonCloud = add('stinkingCloudNausea', targetEnd);
const cleanse = ['charmed', 'frightened', 'irrationalFear', 'hypnotized', 'turned'].map(strip);
const metal: ActionOutcomes = { always: [hurt('fire', '2d8')], onSaveFail: [add('heatedMetal', next)] };
const slotDice = (table: string): ValueExpr => ({ table, by: 'slotLevel' });
export const spellTables = [
  A.table(
    'arrowArcDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(at - 1, 2)}d8` })),
  ),
  A.table(
    'sphereFireDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(at, 2)}d6` })),
  ),
  A.table(
    'knifeColdDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(at + 1, 2)}d6` })),
  ),
  A.table(
    'stormSphereWindDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(at - 2, 2)}d6` })),
  ),
  A.table(
    'stormSphereBoltDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(at, 4)}d6` })),
  ),
  A.table(
    'graspingVineDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(at, 4)}d8` })),
  ),
  A.table(
    'conjureAnimalsDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(at, 3)}d10` })),
  ),
];

type Options = Pick<ActionDef, 'variants' | 'requires'> & {
  bonus?: boolean;
  harmful?: boolean;
  duration?: DurationSpec;
  concentration?: boolean;
  scaling?: SpellInfo['cantripScaling'];
  upcast?: string | { targets: number };
};
function cast(
  id: string,
  level: number,
  school: string,
  components: 'V' | 'VS' | 'VM' | 'SM' | 'VSM',
  icon: string,
  targeting: Targeting,
  resolution: ActionResolution,
  outcomes: ActionOutcomes,
  options: Options = {},
): ActionDef {
  const { bonus, harmful, concentration, duration, upcast, scaling, ...extra } = options;
  const tags: ActionDef['tags'] = ['spell'];
  if (level === 0) tags.push('cantrip');
  if (resolution.kind === 'attack') tags.push('attack');
  if (harmful ?? resolution.kind !== 'auto') tags.push('harmful');
  return A.action(id, {
    ...extra,
    tags,
    icon,
    targeting,
    resolution,
    outcomes,
    economy: bonus ? 'bonus' : 'action',
    ...(level ? { costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }] } : {}),
    spell: {
      level,
      school,
      components: [...components] as SpellInfo['components'],
      duration: duration ?? (concentration ? minute : 'instant'),
      ...(concentration ? { concentration } : {}),
      ...(scaling ? { cantripScaling: scaling } : {}),
      ...(upcast ? { upcast: { perSlotAbove: typeof upcast === 'string' ? { damageDice: upcast } : upcast } } : {}),
    },
  });
}
const focus = { concentration: true };
const focusHour = { ...focus, duration: hour };
const extra = { upcast: plusTarget };
const bonus = { bonus: true };
const strike = { ...bonus, harmful: true, upcast: '1d6' };
const energy = (type: string) => always(add(energyWard(type)));
const enhance = (ability: Ability) => always(add(`enhance_${ability}`));
const repeat = (
  id: string,
  icon: string,
  targeting: Targeting,
  resolution: ActionResolution,
  outcomes: ActionOutcomes,
  economy: 'action' | 'bonus' = 'bonus',
) =>
  A.action(id, {
    icon,
    economy,
    tags: resolution.kind === 'attack' ? ['attack', 'harmful'] : ['harmful'],
    targeting,
    resolution,
    outcomes,
    requires: { p: 'isConcentrating', who: 'self' },
  });

export const spells: ActionDef[] = [
  cast(
    'shockingGrasp',
    0,
    'evocation',
    'VS',
    'lightning-bolt',
    creature('touch'),
    melee,
    { onHit: [hurt('lightning', '1d8'), add('shocked', next)] },
    { scaling: scale },
  ),
  cast('sorcerousBurst', 0, 'evocation', 'VS', 'chromatic-orb', creature(120), ranged, burst('fire'), {
    scaling: scale,
    variants: ([...energyTypes, 'poison', 'psychic'] as const).map((type) =>
      A.variant('sorcerousBurst', type, { outcomes: burst(type) }),
    ),
  }),
  cast('spareTheDying', 0, 'necromancy', 'VS', 'lay-on-hands', creature(15, down), auto, always(heal(1))),
  cast(
    'minorIllusion',
    0,
    'illusion',
    'SM',
    'hypnotic-pattern',
    creature(30, enemy),
    auto,
    always(add('distracted', next)),
    { duration: { rounds: 1 } },
  ),
  cast('elementalism', 0, 'transmutation', 'VS', 'thunderwave', creature(30), save('str'), fail(push(5)), {
    variants: [
      A.variant('elementalism', 'wind', { resolution: save('str'), outcomes: fail(push(5)) }),
      ...(['ignite', 'douse'] as const).map((reaction) =>
        A.variant('elementalism', reaction, {
          tags: reaction === 'ignite' ? ['spell', 'cantrip', 'harmful'] : ['spell', 'cantrip'],
          targeting: { type: 'point', range: { ft: 30 } },
          resolution: auto,
          outcomes: { once: [transform(reaction, 5)] },
        }),
      ),
    ],
  }),
  // 1
  cast(
    'mageArmor',
    1,
    'abjuration',
    'VSM',
    'shield',
    creature('touch', { all: [friend, { p: 'armor', who: 'target', is: 'none' }] }),
    auto,
    always(add('mageArmor', { hours: 8 })),
    { duration: { hours: 8 } },
  ),
  cast(
    'falseLife',
    1,
    'necromancy',
    'VSM',
    'second-wind',
    self,
    auto,
    always({ e: 'tempHp', amount: { sum: [{ dice: '2d4' }, 4, { mul: [{ max: [0, { sum: [slot, -1] }] }, 5] }] } }),
  ),
  cast('sleep', 1, 'enchantment', 'VSM', 'hourglass', area('sphere', 60, 5), save('wis'), fail(add('drowsy')), focus),
  cast('bane', 1, 'enchantment', 'VSM', 'hex', creature(30, enemy, 3), save('cha'), fail(add('bane')), {
    ...focus,
    ...extra,
  }),
  cast('command', 1, 'enchantment', 'V', 'hold-person', creature(60, enemy, 1), save('wis'), commandHalt, {
    ...extra,
    duration: { rounds: 1 },
    variants: [
      A.variant('command', 'halt', { outcomes: commandHalt }),
      A.variant('command', 'grovel', { outcomes: fail(prone, add('incapacitated', targetEnd)) }),
      A.variant('command', 'flee', { outcomes: fail(push(30), add('incapacitated', targetEnd)) }),
    ],
  }),
  cast(
    'inflictWounds',
    1,
    'necromancy',
    'VS',
    'toll-the-dead',
    creature('touch'),
    save('con'),
    half(hurt('necrotic', '2d10')),
    { upcast: '1d10' },
  ),
  cast(
    'heroism',
    1,
    'enchantment',
    'VS',
    'bless',
    touch,
    auto,
    always(strip('frightened'), strip('irrationalFear'), add('heroism')),
    { ...focus, ...extra },
  ),
  cast(
    'dissonantWhispers',
    1,
    'enchantment',
    'V',
    'vicious-mockery',
    creature(60),
    save('wis'),
    half(hurt('psychic', '3d6'), push(30)),
    { upcast: '1d6' },
  ),
  cast(
    'hideousLaughter',
    1,
    'enchantment',
    'VSM',
    'vicious-mockery',
    creature(30, enemy, 1),
    save('wis'),
    fail(add('laughing')),
    { ...focus, ...extra },
  ),
  cast('iceKnife', 1, 'conjuration', 'SM', 'ray-of-frost', creature(60), ranged, {
    onHit: [hurt('piercing', '1d10')],
    always: [
      test('dex', hurt('cold', slotDice('knifeColdDice'))),
      { e: 'hazard', op: 'create', at: 'target', hazard: 'iceShards', radius: { ft: 5 }, duration: { rounds: 1 } },
    ],
  }),
  cast(
    'witchBolt',
    1,
    'evocation',
    'VSM',
    'lightning-bolt',
    creature(60),
    ranged,
    { once: [grant('witchBoltRepeat')], onHit: [hurt('lightning', '2d12')], always: [add('witchBoltLink')] },
    { ...focus, upcast: '1d12' },
  ),
  repeat(
    'witchBoltRepeat',
    'lightning-bolt',
    creature(60, marked('witchBoltLink')),
    auto,
    always(hurt('lightning', '1d12')),
  ),
  cast(
    'rayOfSickness',
    1,
    'necromancy',
    'VS',
    'poisoned',
    creature(60),
    ranged,
    { onHit: [hurt('poison', '2d8'), add('poisoned', { until: 'endOfTurn', whose: 'self', which: 'next' })] },
    { upcast: '1d8' },
  ),
  cast(
    'ensnaringStrike',
    1,
    'conjuration',
    'V',
    'entangle',
    creature(150, enemy),
    save('str'),
    fail(hurt('piercing', '1d6'), add('thornSnare')),
    { ...focus, ...strike },
  ),
  cast(
    'wrathfulSmite',
    1,
    'necromancy',
    'V',
    'searing-smite',
    smite,
    save('wis'),
    { always: [hurt('necrotic', '1d6')], onSaveFail: [add('irrationalFear', minute)] },
    { ...strike, duration: minute },
  ),
  cast(
    'thunderousSmite',
    1,
    'evocation',
    'V',
    'thunderwave',
    smite,
    save('str'),
    { always: [hurt('thunder', '2d6')], onSaveFail: [push(10), prone] },
    strike,
  ),
  cast('sanctuary', 1, 'abjuration', 'VSM', 'shield', creature(30, friend), auto, always(add('sanctuary', minute)), {
    ...bonus,
    duration: minute,
  }),
  cast('colorSpray', 1, 'illusion', 'VSM', 'faerie-fire', cone(15), save('con'), fail(add('blinded', next)), {
    duration: { rounds: 1 },
  }),
  cast('longstrider', 1, 'transmutation', 'VSM', 'dash', touch, auto, always(add('longstrider', hour)), {
    ...extra,
    duration: hour,
  }),
  cast(
    'protectionFromEvilAndGood',
    1,
    'abjuration',
    'VSM',
    'shield',
    touch,
    auto,
    always(add('protectionFromEvilAndGood')),
    { ...focus, duration: { minutes: 10 } },
  ),
  cast(
    'charmPerson',
    1,
    'enchantment',
    'VS',
    'charmed',
    creature(30, { p: 'creatureType', who: 'target', in: ['humanoid'] }, 1),
    save('wis'),
    fail(add('charmed', hour)),
    { ...extra, duration: hour },
  ),
  cast('disguiseSelf', 1, 'illusion', 'VS', 'hide', self, auto, always(add('disguiseSelf', hour)), { duration: hour }),
  // 2
  cast(
    'aid',
    2,
    'abjuration',
    'VSM',
    'healing-word',
    creature(30, friend, 3),
    auto,
    always(strip('aid'), add('aid', { hours: 8 }), heal({ mul: [{ sum: [slot, -1] }, 5] })),
    { duration: { hours: 8 } },
  ),
  cast('blur', 2, 'illusion', 'V', 'misty-step', self, auto, always(add('blur')), focus),
  cast('alterSelf', 2, 'transmutation', 'VS', 'polymorph', self, auto, always(add('alterSelfClaws', hour, 'self')), {
    ...focusHour,
    variants: [
      A.variant('alterSelf', 'naturalWeapons', { outcomes: always(add('alterSelfClaws', hour, 'self')) }),
      A.variant('alterSelf', 'disguise', { outcomes: always(add('disguiseSelf', hour, 'self')) }),
      A.variant('alterSelf', 'aquatic', { outcomes: always(add('alterSelfAquatic', hour, 'self')) }),
    ],
  }),
  cast('mirrorImage', 2, 'illusion', 'VS', 'misty-step', self, auto, always(add('mirrorImage', minute)), {
    duration: minute,
  }),
  cast('invisibility', 2, 'illusion', 'VSM', 'invisible', touch, auto, always(add('vanished')), {
    ...focusHour,
    ...extra,
  }),
  cast(
    'darkness',
    2,
    'evocation',
    'VM',
    'fog-cloud',
    area('sphere', 60, 15),
    auto,
    { once: [ground('darkness', 15)], always: [add('darknessObscured', { rounds: 1 })] },
    { ...focus, duration: { minutes: 10 }, harmful: true },
  ),
  cast(
    'blindnessDeafness',
    2,
    'transmutation',
    'V',
    'blinded',
    creature(120, enemy, 1),
    save('con'),
    fail(add('spellBlind', minute)),
    {
      ...extra,
      duration: minute,
      variants: ['spellBlind', 'spellDeaf'].map((id) =>
        A.variant('blindnessDeafness', id, { outcomes: fail(add(id, minute)) }),
      ),
    },
  ),
  cast(
    'flamingSphere',
    2,
    'conjuration',
    'VSM',
    'fireball',
    area('sphere', 60, 5),
    save('dex'),
    { once: [ground('flamingSphere', 5)], ...half(hurt('fire', '2d6')) },
    { ...focus, upcast: '1d6' },
  ),
  cast(
    'spikeGrowth',
    2,
    'transmutation',
    'VSM',
    'hail-of-thorns',
    area('sphere', 150, 20),
    auto,
    { once: [ground('spikeGrowth', 20)] },
    { ...focus, duration: { minutes: 10 }, harmful: true },
  ),
  cast(
    'heatMetal',
    2,
    'transmutation',
    'VSM',
    'searing-smite',
    creature(60, {
      any: [
        { p: 'wielding', who: 'target' },
        { p: 'armor', who: 'target', is: 'medium' },
        { p: 'armor', who: 'target', is: 'heavy' },
        { p: 'wielding', who: 'target', shield: true },
      ],
    }),
    save('con'),
    { ...metal, once: [grant('reheatMetal')], always: [add('metalLink'), hurt('fire', '2d8')] },
    { ...focus, upcast: '1d8' },
  ),
  repeat('reheatMetal', 'searing-smite', creature(60, marked('metalLink')), save('con'), metal),
  cast(
    'lesserRestoration',
    2,
    'abjuration',
    'VS',
    'cure-wounds',
    touch,
    auto,
    always(
      ...[
        'blinded',
        'deafened',
        'paralyzed',
        'poisoned',
        'spellBlind',
        'spellDeaf',
        'holdPerson',
        'stinkingCloudNausea',
      ].map(strip),
    ),
    bonus,
  ),
  cast('magicWeapon', 2, 'transmutation', 'VS', 'spiritual-weapon', touch, auto, always(add('magicWeapon', hour)), {
    ...bonus,
    duration: hour,
  }),
  cast(
    'passWithoutTrace',
    2,
    'abjuration',
    'VSM',
    'hide',
    emanation(30),
    auto,
    aura('passWithoutTrace', 'veiledSteps'),
    focusHour,
  ),
  cast(
    'rayOfEnfeeblement',
    2,
    'necromancy',
    'VS',
    'ray-of-frost',
    creature(60),
    save('con'),
    { onSaveFail: [add('rayOfEnfeeblement')], onSaveSuccess: [add('sapped', next)] },
    focus,
  ),
  cast(
    'shiningSmite',
    2,
    'transmutation',
    'V',
    'divine-smite',
    smite,
    auto,
    always(hurt('radiant', '2d6'), strip('invisible'), strip('vanished'), strip('hidden'), add('shiningSmite')),
    { ...strike, ...focus },
  ),
  cast(
    'prayerOfHealing',
    2,
    'abjuration',
    'V',
    'healing-word',
    creature(30, friend, 5),
    auto,
    always(heal({ dice: '2d8' })),
    { upcast: '1d8', requires: { not: { p: 'inCombat', who: 'self' } } },
  ),
  cast(
    'calmEmotions',
    2,
    'enchantment',
    'VS',
    'charmed',
    area('sphere', 60, 20, { p: 'creatureType', who: 'target', in: ['humanoid'] }),
    save('cha'),
    {
      always: cleanse,
      onSaveFail: [
        {
          e: 'if',
          cond: enemy,
          // biome-ignore lint/suspicious/noThenProperty: Effect branch
          then: [add('charmed')],
        },
      ],
    },
    focus,
  ),
  cast('enhanceAbility', 2, 'transmutation', 'VSM', 'bless', touch, auto, enhance('str'), {
    ...focusHour,
    ...extra,
    variants: abilities.map((a) => A.variant('enhanceAbility', a, { outcomes: enhance(a) })),
  }),
  cast(
    'gustOfWind',
    2,
    'evocation',
    'VSM',
    'thunderwave',
    { type: 'area', origin: 'self', shape: 'line', size: { ft: 60 }, width: { ft: 10 } },
    save('str'),
    { once: [grant('redirectWind')], onSaveFail: [push(15)] },
    focus,
  ),
  repeat(
    'redirectWind',
    'thunderwave',
    { type: 'area', origin: 'self', shape: 'line', size: { ft: 60 }, width: { ft: 10 } },
    save('str'),
    fail(push(15)),
  ),
  cast('seeInvisibility', 2, 'divination', 'VSM', 'invisible', self, auto, always(add('seeInvisibility', hour)), {
    duration: hour,
  }),
  cast(
    'acidArrow',
    2,
    'evocation',
    'VSM',
    'chromatic-orb',
    creature(90),
    ranged,
    { onHit: [hurt('acid', '4d4'), add('acidResidue', targetEnd)], onMiss: [hurt('acid', '2d4')] },
    { upcast: '1d4' },
  ),
  cast('barkskin', 2, 'transmutation', 'VSM', 'shield', touch, auto, always(add('barkskin', hour)), {
    ...bonus,
    duration: hour,
  }),
  cast('summonBeast', 2, 'conjuration', 'VSM', 'wild-shape', point(90), auto, summonSpell('bestialSpirit'), focusHour),
  summonAttack('bestialRend', 'bite', 'reach', 'meleeWeapon', {
    onHit: [hurt('piercing', { sum: [{ dice: '1d8' }, 4, summonSlot] })],
  }),
  // 3
  cast('revivify', 3, 'necromancy', 'VSM', 'lay-on-hands', creature('touch', down), auto, always(heal(1))),
  cast(
    'massHealingWord',
    3,
    'abjuration',
    'V',
    'healing-word',
    creature(60, friend, 6),
    auto,
    always(heal({ sum: [{ dice: '2d4' }, { abilityMod: 'spellcasting' }] })),
    { ...bonus, upcast: '1d4' },
  ),
  cast(
    'dispelMagic',
    3,
    'abjuration',
    'VS',
    'counterspell',
    creature(120),
    auto,
    always(
      { e: 'removeStatus', status: { group: 'magical' } },
      ...['haste', 'shieldOfFaith', 'spiritGuardians', 'huntersMark', 'searing', 'invisible'].map(strip),
    ),
  ),
  cast('slow', 3, 'transmutation', 'VSM', 'slow', area('cube', 120, 40, enemy), save('wis'), fail(add('slow')), {
    ...focus,
    variants: [A.variant('slow', 'select', { targeting: creature(120, enemy, 6) })],
  }),
  cast('fear', 3, 'illusion', 'VSM', 'frightened', cone(30), save('wis'), fail(add('irrationalFear'), push(15)), focus),
  cast(
    'vampiricTouch',
    3,
    'necromancy',
    'VS',
    'toll-the-dead',
    creature('touch'),
    melee,
    { once: [grant('vampiricDrain')], onHit: vampHit },
    { ...focus, upcast: '1d6' },
  ),
  repeat('vampiricDrain', 'toll-the-dead', creature('touch'), melee, { onHit: vampHit }, 'action'),
  cast(
    'bestowCurse',
    3,
    'necromancy',
    'VS',
    'hex',
    creature('touch'),
    save('wis'),
    fail(add('bestowCurse'), add('curseCaster', 'concentration', 'self')),
    focus,
  ),
  cast(
    'crusadersMantle',
    3,
    'transmutation',
    'V',
    'spirit-guardians',
    emanation(30),
    auto,
    aura('crusadersMantle', 'mantleRadiance'),
    focus,
  ),
  cast('beaconOfHope', 3, 'abjuration', 'VS', 'bless', emanation(30), auto, aura('beaconOfHope'), focus),
  cast(
    'daylight',
    3,
    'evocation',
    'VS',
    'sacred-flame',
    area('sphere', 60, 60, enemy),
    save('con'),
    { once: [transform('clear', 60)], always: [strip('darknessObscured')], ...half(hurt('radiant', '1d8')) },
    { duration: hour },
  ),
  cast(
    'sleetStorm',
    3,
    'conjuration',
    'VSM',
    'ray-of-frost',
    area('cylinder', 150, 40),
    save('dex'),
    {
      once: [ground('sleetStorm', 40)],
      always: [add('sleetStormZone', { rounds: 1 })],
      onSaveFail: [prone, { e: 'endConcentration', who: 'target' }],
    },
    focus,
  ),
  cast(
    'stinkingCloud',
    3,
    'conjuration',
    'VSM',
    'poisoned',
    area('sphere', 90, 20),
    save('con'),
    { once: [ground('stinkingCloud', 20)], onSaveFail: [poisonCloud] },
    focus,
  ),
  cast('conjureBarrage', 3, 'conjuration', 'VSM', 'hail-of-thorns', cone(60), save('dex'), half(hurt('force', '5d8')), {
    upcast: '1d8',
  }),
  cast(
    'lightningArrow',
    3,
    'transmutation',
    'VS',
    'lightning-bolt',
    creature(150, enemy),
    { kind: 'attack', attack: 'rangedWeapon' },
    {
      onHit: [hurt('lightning', '4d8')],
      onMiss: [hurt('lightning', '2d8')],
      always: [
        { e: 'hazard', op: 'create', at: 'target', hazard: 'arrowArc', radius: { ft: 10 }, duration: { rounds: 1 } },
      ],
    },
    { ...bonus, upcast: '1d8', requires: { p: 'wielding', who: 'self', weapon: { range: 'ranged' } } },
  ),
  cast('fly', 3, 'transmutation', 'VSM', 'dash', touch, auto, always(add('fly')), {
    ...focus,
    ...extra,
    duration: { minutes: 10 },
  }),
  cast('protectionFromEnergy', 3, 'abjuration', 'VS', 'shield', touch, auto, energy('fire'), {
    ...focusHour,
    variants: energyTypes.map((type) => A.variant('protectionFromEnergy', type, { outcomes: energy(type) })),
  }),
  cast('blink', 3, 'transmutation', 'VS', 'misty-step', self, auto, always(add('blink', minute)), { duration: minute }),
  cast(
    'summonFey',
    3,
    'conjuration',
    'VSM',
    'conjure-woodland-beings',
    point(90),
    auto,
    summonSpell('feySpirit'),
    focusHour,
  ),
  summonAttack('feyBlade', 'melee-attack', 'reach', 'meleeWeapon', {
    onHit: [hurt('force', { sum: [{ dice: '2d6' }, 3, summonSlot] })],
  }),
  A.action('feyStepSpirit', {
    icon: 'misty-step',
    economy: 'bonus',
    tags: ['movement'],
    targeting: point(30),
    resolution: auto,
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 }, provokes: false }] },
  }),
  cast(
    'summonUndead',
    3,
    'necromancy',
    'VSM',
    'toll-the-dead',
    point(90),
    auto,
    summonSpell('undeadSpirit'),
    focusHour,
  ),
  summonAttack('undeadTouch', 'toll-the-dead', 'reach', 'meleeWeapon', {
    onHit: [
      hurt('necrotic', { sum: [{ dice: '1d8' }, 3, summonSlot] }),
      {
        e: 'save',
        who: 'target',
        ability: 'wis',
        dc: { spellSave: 'self' },
        onFail: [add('frightened', targetEnd)],
      },
    ],
  }),
  cast(
    'conjureAnimals',
    3,
    'conjuration',
    'VS',
    'wild-shape',
    area('sphere', 60, 10, enemy),
    save('dex'),
    {
      once: [ground('conjureAnimalsPack', 10), grant('moveConjureAnimals')],
      onSaveFail: [hurt('slashing', '3d10')],
    },
    { ...focus, duration: { minutes: 10 }, upcast: '1d10' },
  ),
  repeat(
    'moveConjureAnimals',
    'wild-shape',
    point(60),
    auto,
    { once: [{ e: 'hazard', op: 'move', hazard: 'conjureAnimalsPack', maxDistance: { ft: 30 } }] },
    'bonus',
  ),
  cast(
    'auraOfVitality',
    3,
    'abjuration',
    'V',
    'healing-word',
    self,
    auto,
    always(add('auraOfVitality', 'concentration', 'self')),
    focus,
  ),
  A.action('vitalityPulse', {
    icon: 'healing-word',
    economy: 'bonus',
    tags: [],
    targeting: creature(30, friend),
    resolution: auto,
    outcomes: always(heal({ dice: '2d6' })),
    requires: { p: 'hasStatus', who: 'self', status: 'auraOfVitality' },
  }),
  // 4
  cast(
    'auraOfLife',
    4,
    'abjuration',
    'V',
    'aura-of-life',
    self,
    auto,
    always(add('auraOfLife', 'concentration', 'self')),
    { ...focus, duration: { minutes: 10 } },
  ),
  cast(
    'auraOfPurity',
    4,
    'abjuration',
    'V',
    'aura-of-purity',
    self,
    auto,
    always(add('auraOfPurity', 'concentration', 'self')),
    { ...focus, duration: { minutes: 10 } },
  ),
  cast(
    'charmMonster',
    4,
    'enchantment',
    'VS',
    'charm-monster',
    creature(30, enemy, 1),
    save('wis'),
    {
      once: [add('charmCombatWard', { until: 'endOfTurn', whose: 'self', which: 'current' }, 'self')],
      onSaveFail: [add('charmedSpell', hour)],
    },
    {
      ...extra,
      duration: hour,
    },
  ),
  cast(
    'fountOfMoonlight',
    4,
    'evocation',
    'VS',
    'fount-of-moonlight',
    self,
    auto,
    always(add('fountOfMoonlight', 'concentration', 'self')),
    { ...focus, duration: { minutes: 10 } },
  ),
  cast(
    'graspingVine',
    4,
    'conjuration',
    'VS',
    'grasping-vine',
    creature(30),
    melee,
    {
      once: [add('graspingVineActive', 'concentration', 'self'), grant('lashGraspingVine')],
      onHit: [...vineLash, add('grappled', 'concentration')],
    },
    { ...bonus, ...focus, upcast: '1d8' },
  ),
  repeat(
    'lashGraspingVine',
    'grasping-vine',
    creature(30),
    melee,
    {
      onHit: [
        hurt('bludgeoning', slotDice('graspingVineDice')),
        { e: 'move', who: 'target', kind: 'pull', d: { ft: 30 }, from: 'self' },
        add('grappled', 'concentration'),
      ],
    },
    'bonus',
  ),
  cast(
    'staggeringSmite',
    4,
    'enchantment',
    'V',
    'staggering-smite',
    smite,
    save('wis'),
    {
      always: [hurt('psychic', '4d6')],
      onSaveFail: [add('stunned', { until: 'endOfTurn', whose: 'self', which: 'next' })],
    },
    strike,
  ),
  cast(
    'vitriolicSphere',
    4,
    'evocation',
    'VSM',
    'vitriolic-sphere',
    area('sphere', 150, 20),
    save('dex'),
    half(hurt('acid', '10d4'), add('vitriolicBurn', targetEnd)),
    { upcast: '2d4' },
  ),
  cast(
    'stormSphere',
    4,
    'evocation',
    'VS',
    'storm-sphere',
    area('sphere', 150, 20),
    save('str'),
    {
      once: [ground('stormSphere', 20), grant('stormSphereBolt'), add('stormSphereLink', 'concentration', 'self')],
      onSaveFail: [hurt('bludgeoning', '2d6')],
    },
    { ...focus, upcast: '1d6' },
  ),
  repeat(
    'stormSphereBolt',
    'storm-sphere',
    creature(150),
    ranged,
    { onHit: [hurt('lightning', slotDice('stormSphereBoltDice'))] },
    'bonus',
  ),
  cast(
    'waterySphere',
    4,
    'conjuration',
    'VSM',
    'watery-sphere',
    area('sphere', 90, 5, { p: 'size', who: 'target', cmp: '<=', size: 'large' }),
    save('str'),
    {
      once: [ground('waterySphere', 5), grant('moveWaterySphere')],
      onSaveFail: [add('waterySphereEngulfed')],
    },
    focus,
  ),
  repeat(
    'moveWaterySphere',
    'watery-sphere',
    point(90),
    auto,
    { once: [{ e: 'hazard', op: 'move', hazard: 'waterySphere', maxDistance: { ft: 30 } }] },
    'action',
  ),
  cast(
    'sickeningRadiance',
    4,
    'evocation',
    'VS',
    'sickening-radiance',
    area('sphere', 120, 30),
    auto,
    { once: [ground('sickeningRadiance', 30)] },
    { ...focus, duration: { minutes: 10 }, harmful: true },
  ),
  cast(
    'shadowOfMoil',
    4,
    'necromancy',
    'VSM',
    'shadow-of-moil',
    self,
    auto,
    always(add('shadowOfMoil', 'concentration', 'self')),
    focus,
  ),
  cast(
    'psychicLance',
    4,
    'enchantment',
    'V',
    'psychic-lance',
    creature(120),
    save('int'),
    half(hurt('psychic', '7d6'), add('incapacitated', next)),
    { upcast: '1d6' },
  ),
  cast(
    'summonAberration',
    4,
    'conjuration',
    'VSM',
    'summon-aberration',
    point(90),
    auto,
    summonSpell('aberrantSpirit'),
    focusHour,
  ),
  summonAttack('aberrantSlam', 'summon-aberration', 'reach', 'meleeWeapon', {
    onHit: [hurt('psychic', { sum: [{ dice: '1d8' }, 3, summonSlot] })],
  }),
  summonAttack('aberrantEyeRay', 'summon-aberration', 150, 'rangedWeapon', {
    onHit: [hurt('psychic', { sum: [{ dice: '1d8' }, 3, summonSlot] })],
  }),
  cast(
    'summonConstruct',
    4,
    'conjuration',
    'VSM',
    'summon-construct',
    point(90),
    auto,
    summonSpell('constructSpirit'),
    focusHour,
  ),
  summonAttack('constructSlam', 'summon-construct', 'reach', 'meleeWeapon', {
    onHit: [hurt('bludgeoning', { sum: [{ dice: '1d8' }, 4, summonSlot] })],
  }),
  cast(
    'summonElemental',
    4,
    'conjuration',
    'VSM',
    'summon-elemental',
    point(90),
    auto,
    summonSpell('elementalSpirit'),
    focusHour,
  ),
  summonAttack(
    'elementalSlam',
    'summon-elemental',
    'reach',
    'meleeWeapon',
    elementalHit('fire'),
    (['fire', 'cold', 'lightning'] as const).map((type) =>
      A.variant('elementalSlam', type, { outcomes: elementalHit(type) }),
    ),
  ),
  cast(
    'privateSanctum',
    4,
    'abjuration',
    'VS',
    'shield',
    area('sphere', 120, 30),
    auto,
    {
      once: [
        {
          e: 'hazard',
          op: 'create',
          hazard: 'privateSanctum',
          at: 'point',
          radius: { ft: 30 },
          duration: { hours: 24 },
        },
      ],
      always: [
        {
          e: 'if',
          cond: friend,
          // biome-ignore lint/suspicious/noThenProperty: Effect branch
          then: [add('privateSanctumWard', { rounds: 1 })],
          else: [add('privateSanctumBlocked', { rounds: 1 })],
        },
      ],
    },
    { duration: { hours: 24 } },
  ),
  cast('stoneShape', 4, 'transmutation', 'VSM', 'shatter', area('sphere', 30, 10, enemy), save('str'), {
    once: [
      { e: 'hazard', op: 'create', hazard: 'stoneBarrier', at: 'point', radius: { ft: 10 }, duration: { minutes: 10 } },
    ],
    ...half(hurt('bludgeoning', '3d8')),
  }),
];

// An innate use spends the feature pool, not a spell slot. Keep a normal slot choice
// so characters with both sources can still upcast the base spell.
const innateIds = [
  'faerieFire',
  'darkness',
  'mistyStep',
  'longstrider',
  'passWithoutTrace',
  'rayOfSickness',
  'holdPerson',
  'falseLife',
  'rayOfEnfeeblement',
  'healingWord',
  'entangle',
  'bless',
  'invisibility',
  'inflictWounds',
];
const innateVariants = (id: string) => [
  A.variant(id, 'slot', { costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }] }),
  A.variant(id, 'innate', { costs: [{ res: `innate_${id}`, amount: 1 }] }),
  ...(id === 'mistyStep' ? [A.variant(id, 'mistyWanderer', {})] : []),
];
export const spellActionPatches: Record<string, Pick<ActionDef, 'variants'>> = {};
for (const id of innateIds) {
  const local = spells.find((action) => action.id === id);
  if (local) local.variants = innateVariants(id);
  else spellActionPatches[id] = { variants: innateVariants(id) };
}

// Reactions granted by extended spell effects (base reaction spells live in core-srd521).
export const spellReactions: ReactionDef[] = [
  A.reaction('moonlightBlaze', {
    icon: 'fount-of-moonlight',
    window: 'afterDamage',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
        { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
        { p: 'distance', a: 'self', b: 'attacker', cmp: '<=', d: { ft: 60 } },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'ask',
    do: [
      {
        e: 'save',
        who: 'attacker',
        ability: 'con',
        dc: { spellSave: 'self' },
        onFail: [
          {
            e: 'applyStatus',
            to: 'attacker',
            status: 'blinded',
            duration: { until: 'endOfTurn', whose: 'attacker', which: 'next' },
          },
        ],
      },
    ],
  }),
];
const combined = (list: string, more: string) => [
  ...new Set([...(lists.find((l) => l.id === list)?.items ?? []), ...more.split(' ')]),
];
const clericCantrips = combined('clericCantrips', 'spareTheDying tollTheDead');
const wizardSpellsPatched = combined(
  'wizardSpells',
  'charmPerson chromaticOrb colorSpray disguiseSelf falseLife fogCloud hideousLaughter iceKnife longstrider mageArmor protectionFromEvilAndGood rayOfSickness sleep thunderwave witchBolt acidArrow alterSelf blindnessDeafness blur darkness enhanceAbility flamingSphere gustOfWind invisibility magicWeapon mirrorImage rayOfEnfeeblement seeInvisibility bestowCurse blink dispelMagic fear fly hypnoticPattern protectionFromEnergy sleetStorm slow stinkingCloud summonFey summonUndead vampiricTouch charmMonster privateSanctum psychicLance sickeningRadiance stoneShape stormSphere summonAberration summonConstruct summonElemental vitriolicSphere waterySphere',
);
const clericSpellsPatched = combined(
  'clericSpells',
  'bane command inflictWounds protectionFromEvilAndGood sanctuary aid blindnessDeafness calmEmotions enhanceAbility lesserRestoration prayerOfHealing auraOfVitality beaconOfHope bestowCurse daylight dispelMagic massHealingWord protectionFromEnergy revivify auraOfLife auraOfPurity stoneShape',
);
const druidSpellsPatched = combined(
  'druidSpells',
  'charmPerson iceKnife longstrider protectionFromEvilAndGood thunderwave aid barkskin enhanceAbility flamingSphere gustOfWind heatMetal lesserRestoration passWithoutTrace spikeGrowth summonBeast conjureAnimals daylight dispelMagic protectionFromEnergy revivify sleetStorm summonFey charmMonster fountOfMoonlight graspingVine stoneShape summonElemental waterySphere',
);
export const spellListsPatch: Record<string, string[]> = {
  wizardCantrips: combined('wizardCantrips', 'shockingGrasp minorIllusion elementalism tollTheDead'),
  wizardSpells: wizardSpellsPatched,
  clericCantrips,
  clericCoreCantrips: [...clericCantrips],
  clericSpells: clericSpellsPatched,
  bardCantrips: combined('bardCantrips', 'minorIllusion'),
  bardSpells: combined(
    'bardSpells',
    'bane charmPerson colorSpray command disguiseSelf dissonantWhispers heroism hideousLaughter longstrider sleep aid blindnessDeafness calmEmotions enhanceAbility heatMetal invisibility lesserRestoration mirrorImage seeInvisibility bestowCurse dispelMagic fear massHealingWord slow stinkingCloud charmMonster fountOfMoonlight psychicLance',
  ),
  druidCantrips: combined('druidCantrips', 'elementalism spareTheDying'),
  druidSpells: druidSpellsPatched,
  sorcererCantrips: combined('sorcererCantrips', 'shockingGrasp sorcerousBurst minorIllusion elementalism'),
  sorcererSpells: combined(
    'sorcererSpells',
    'charmPerson colorSpray disguiseSelf falseLife fogCloud grease iceKnife mageArmor rayOfSickness sleep thunderwave witchBolt alterSelf blindnessDeafness blur darkness enhanceAbility flamingSphere gustOfWind holdPerson invisibility magicWeapon mirrorImage seeInvisibility web blink daylight dispelMagic fear fly hypnoticPattern protectionFromEnergy sleetStorm slow stinkingCloud vampiricTouch charmMonster psychicLance sickeningRadiance stormSphere vitriolicSphere waterySphere',
  ),
  warlockCantrips: combined('warlockCantrips', 'minorIllusion tollTheDead'),
  warlockSpells: combined(
    'warlockSpells',
    'bane charmPerson hideousLaughter protectionFromEvilAndGood witchBolt darkness invisibility mirrorImage rayOfEnfeeblement dispelMagic fear fly hypnoticPattern summonFey summonUndead vampiricTouch charmMonster psychicLance shadowOfMoil sickeningRadiance summonAberration',
  ),
  paladinSpells: combined(
    'paladinSpells',
    'divineSmite command heroism protectionFromEvilAndGood thunderousSmite wrathfulSmite aid lesserRestoration magicWeapon prayerOfHealing shiningSmite auraOfVitality crusadersMantle daylight dispelMagic revivify auraOfLife auraOfPurity staggeringSmite',
  ),
  rangerSpells: combined(
    'rangerSpells',
    'huntersMark ensnaringStrike longstrider aid barkskin enhanceAbility gustOfWind lesserRestoration magicWeapon passWithoutTrace spikeGrowth summonBeast conjureAnimals conjureBarrage daylight dispelMagic lightningArrow protectionFromEnergy revivify summonFey graspingVine summonElemental',
  ),
  magicalDiscoveriesSpells: [...new Set([...clericSpellsPatched, ...druidSpellsPatched, ...wizardSpellsPatched])],
};
