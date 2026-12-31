import type { ActionDef, DamageType, Effect, Modifier, StatusDef, ValueExpr } from '@luprodo/rules';
import { abilities } from '../../src/pack';
import { A, END_OF_MY_NEXT_TURN, END_OF_MY_TURN, SLOT } from './shared';

const minute = { minutes: 1 };
const mist = { minutes: 10 };
const enemy = { p: 'relation', a: 'self', b: 'target', is: 'enemy' } as const;
const auto = { kind: 'auto' } as const;
const point = (ft: number) => ({ type: 'point', range: { ft } }) as const;
const save = (ability: 'wis' | 'str' | 'con') => ({ kind: 'save', ability, dc: { spellSave: 'self' } }) as const;
const spell = (
  school: string,
  duration: 'instant' | { minutes: number } | { hours: number } = mist,
): NonNullable<ActionDef['spell']> => ({
  level: 5,
  school,
  components: ['V', 'S', 'M'],
  duration,
  ...(duration === 'instant' ? {} : { concentration: true }),
});
const attack: Modifier = { m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'advantage' };
const bonus: Modifier = { m: 'rollMode', on: { roll: 'save' }, mode: 'advantage' };
const wisdom: ValueExpr = { max: [1, { abilityMod: 'wis' }] };
const power = (id: string, max: ValueExpr = 1) =>
  A.feature(id, {
    origin: id === 'moonlightStep' ? 'subclass' : 'class',
    grants: { actions: [id], resources: [{ res: id, max }] },
  });
export const tierResources = [
  'indomitable',
  'tireless',
  'divineIntervention',
  'contactPatron',
  'moonlightStep',
  'naturesVeil',
].map((id) => A.resource(id, { max: 1, recharge: 'longRest', ui: { panel: true } }));
export const tierFeatures = [
  A.feature('retaliation', { origin: 'subclass', grants: { reactions: ['retaliation'] } }),
  power('tireless', wisdom),
  power('naturesVeil', wisdom),
  power('moonlightStep', wisdom),
  power('divineIntervention'),
  A.feature('abjureFoes', {
    origin: 'class',
    grants: { actions: ['abjureFoes'], resources: [{ res: 'channelDivinity', max: 2 }] },
  }),
  power('contactPatron'),
  A.feature('indomitable', {
    origin: 'class',
    grants: { resources: [{ res: 'indomitable', max: { table: 'indomitableUses', by: { classLevel: 'fighter' } } }] },
  }),
  A.feature('fiendishResilience', {
    origin: 'subclass',
    modifiers: [{ m: 'resistance', types: ['fire'], level: 'resist' }],
  }),
  A.feature('empoweredEvocation', {
    origin: 'subclass',
    modifiers: [
      {
        m: 'damageBonus',
        on: { attack: 'spell' },
        value: { abilityMod: 'int' },
        oncePerCast: true,
        when: { p: 'action', spellSchool: 'evocation' },
      },
    ],
  }),
];
// Project these dynamically: leaving the circle or losing concentration immediately ends both benefits.
const ward: Modifier[] = [
  {
    ...bonus,
    when: {
      any: [
        { p: 'action', isSpell: true },
        { p: 'action', id: 'holyBurst' },
        { p: 'action', id: 'telekineticPull' },
      ],
    },
  },
  { m: 'tag', tags: ['circleWard'] },
];
export const tierStatuses: StatusDef[] = [
  A.status('banishingSmiteOpening', { icon: 'banishing-smite' }),
  A.status('elementalRestraint', { icon: 'conjure-elemental', groups: ['magical'], implies: ['restrained'] }),
  A.status('holyBurstBlindness', {
    icon: 'holy-weapon',
    groups: ['magical'],
    implies: ['blinded'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'con', dc: { spellSave: 'source' } }],
  }),
  A.status('windStride', { icon: 'dash', modifiers: [{ m: 'speed', add: { ft: 10 } }] }),
  A.status('handCover', {
    icon: 'arcane-hand',
    modifiers: [
      { m: 'ac', add: 2 },
      { m: 'rollBonus', on: { roll: 'save', ability: 'dex' }, value: 2 },
    ],
  }),
  A.status('synapticNoise', {
    icon: 'synaptic-static',
    groups: ['magical'],
    modifiers: (
      [{ roll: 'attack', side: 'by' }, { roll: 'check', ability: 'all' }, { roll: 'concentration' }] as const
    ).map((on) => ({ m: 'rollBonus', on, value: { mul: [{ dice: '1d6' }, -1] } })),
    endsOn: [{ saveAt: 'endOfTurn', ability: 'int', dc: { spellSave: 'source' } }],
  }),
  A.status('holyWeapon', {
    icon: 'holy-weapon',
    groups: ['magical'],
    modifiers: [{ m: 'damageBonus', on: { attack: 'weapon' }, type: 'radiant', value: { dice: '2d8' } }],
  }),
  A.status('dragonBond', {
    icon: 'fire-shield',
    groups: ['magical'],
    modifiers: [{ m: 'resistance', types: ['fire'], level: 'resist' }],
  }),
  A.status('abjured', {
    icon: 'frightened',
    groups: ['fear', 'magical'],
    implies: ['frightened'],
    modifiers: [{ m: 'tag', tags: ['dazedActionCap'] }],
    endsOn: [{ event: 'damageTaken' }],
  }),
  A.status('patronWhisper', { icon: 'magic', modifiers: [attack, bonus] }),
  A.status('moonlit', { icon: 'misty-step', modifiers: [attack], endsOn: [{ event: 'attackRolled', as: 'actor' }] }),
  A.status('circleOfPower', {
    icon: 'circle-of-power',
    groups: ['magical'],
    auras: [{ id: 'circleWard', radius: { ft: 30 }, affects: 'allies', includeSelf: true, modifiers: ward }],
  }),
  A.status('circleWard', {
    icon: 'circle-of-power',
    groups: ['magical'],
    modifiers: ward,
  }),
  A.status('misled', {
    icon: 'invisible',
    groups: ['magical'],
    implies: ['invisible'],
    endsOn: [
      { event: 'attackRolled', as: 'actor' },
      {
        event: 'actionResolved',
        as: 'actor',
        if: { all: [{ p: 'action', isSpell: true }, { not: { p: 'action', id: 'mislead' } }] },
      },
    ],
  }),
];
const hazardSave = (type: DamageType, amount: ValueExpr): Effect[] => [
  {
    e: 'save',
    who: 'target',
    ability: 'con',
    dc: { spellSave: 'self' },
    onFail: [{ e: 'damage', type, amount }],
    onSuccess: [{ e: 'damage', type, amount: { half: amount } }],
  },
];
const cloud = hazardSave('poison', { table: 'cloudkillDice', by: 'slotLevel' });
const insects = hazardSave('piercing', { table: 'insectPlagueDice', by: 'slotLevel' });
// The spirit's damage type is chosen once per cast (concentration.variant), including later saves.
const seize: Effect[] = [
  {
    e: 'if',
    cond: enemy,
    // biome-ignore lint/suspicious/noThenProperty: effect branch
    then: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [
          { e: 'damage', type: 'fire', amount: { table: 'conjureElementalDice', by: 'slotLevel' } },
          { e: 'applyStatus', status: 'elementalRestraint', duration: 'concentration' },
        ],
      },
    ],
  },
];
const elementalTurn: Effect[] = [
  {
    e: 'if',
    cond: { p: 'hasStatus', who: 'target', status: 'elementalRestraint', from: 'self' },
    // biome-ignore lint/suspicious/noThenProperty: effect branch
    then: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'damage', type: 'fire', amount: { table: 'elementalRestraintDice', by: 'slotLevel' } }],
        onSuccess: [{ e: 'removeStatus', status: 'elementalRestraint', source: 'self' }],
      },
    ],
    else: seize,
  },
];
const dawn = hazardSave('radiant', { dice: '4d10' });
export const tierHazards = [
  A.hazard('dawn', { layer: 'cloud', oncePerTurn: true, onEnter: dawn, onTurnEnd: dawn, duration: minute }),
  ...['wallOfStone', 'wallOfForce'].map((id) =>
    A.hazard(id, {
      layer: 'ground',
      blocksSight: id === 'wallOfStone',
      blocksMovement: true,
      blocksProjectiles: true,
      duration: mist,
    }),
  ),
  A.hazard('cloudkill', {
    layer: 'cloud',
    blocksSight: true,
    oncePerTurn: true,
    onEnter: cloud,
    onTurnEnd: cloud,
    transforms: { clear: null },
    duration: mist,
  }),
  A.hazard('insectPlague', {
    layer: 'cloud',
    difficultTerrain: true,
    modifiers: [{ m: 'tag', tags: ['lightlyObscured'] }],
    oncePerTurn: true,
    onEnter: insects,
    onTurnEnd: insects,
    duration: mist,
  }),
  A.hazard('conjureElemental', {
    layer: 'cloud',
    oncePerTurn: true,
    onEnter: seize,
    onTurnStart: elementalTurn,
    duration: mist,
  }),
];
const summons = [
  ['animateObjects', 'animatedObjectSwarm', 'construct', 30, 15, 'force', '2d12', 'animate-objects'],
  ['bigbysHand', 'arcaneHand', 'construct', 50, 20, 'force', '5d8', 'arcane-hand'],
  ['mislead', 'illusoryDouble', 'humanoid', 1, 10, 'psychic', '1d4', 'mislead'],
] as const;
export const spirits = [true, false].map((dragon) =>
  A.creature(dragon ? 'draconicSpirit' : 'celestialSpirit', {
    kind: 'monster',
    creatureType: dragon ? 'dragon' : 'celestial',
    size: dragon ? 'large' : 'medium',
    cr: 0,
    abilities: abilities(18, 16, 16, 10, 14, 16),
    speed: { ft: 60 },
    ac: { value: dragon ? 19 : 16 },
    hp: { max: dragon ? 50 : 40 },
    proficiencies: { saves: [], skills: {}, armor: [], weapons: [] },
    summonScaling: { baseSlotLevel: 5, hpPerSlotAbove: 10, acPerSlotAbove: 1, multiattackHalfSlotLevel: true },
    actions: [
      ...(dragon ? ['draconicBite', 'spiritBreath'] : ['celestialBow', 'celestialSword']),
      'dash',
      'disengage',
      'escapeGrapple',
    ],
    modelKey: dragon ? 'iron-king' : 'spellbreaker-knight',
    portrait: dragon ? 'obsidian-dragon' : 'spellbreaker-knight',
  }),
);
export const tierCreatures = summons.map(([, id, creatureType, max, value]) =>
  A.creature(id, {
    kind: 'monster',
    creatureType,
    size: id === 'arcaneHand' ? 'large' : 'medium',
    tags: ['summon'],
    cr: 0,
    abilities: abilities(18, 14, 14, 6, 10, 6),
    speed: { ft: 30 },
    ac: { value },
    hp: { max },
    proficiencies: { saves: [], skills: {}, armor: [], weapons: [] },
    actions: [
      ...(id === 'illusoryDouble' ? ['dodge'] : [`${id}Strike`]),
      ...(id === 'arcaneHand' ? ['forcefulHand', 'graspingHand', 'interposingHand'] : []),
      'dash',
      'disengage',
      'escapeGrapple',
    ],
    modelKey: id === 'illusoryDouble' ? 'dark-archmage' : 'iron-king',
  }),
);
export const tierActions: ActionDef[] = [
  A.action('forcefulHand', {
    icon: 'arcane-hand',
    tags: ['harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach', filter: enemy },
    resolution: save('str'),
    outcomes: { onSaveFail: [{ e: 'move', who: 'target', kind: 'push', d: { ft: 30 }, from: 'self' }] },
  }),
  A.action('graspingHand', {
    icon: 'arcane-hand',
    tags: ['harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach', filter: enemy },
    resolution: save('str'),
    outcomes: {
      onSaveFail: [
        { e: 'applyStatus', status: 'grappled', duration: 'permanent' },
        { e: 'damage', type: 'force', amount: { sum: [{ dice: '4d6' }, { abilityMod: 'spellcasting' }] } },
      ],
    },
  }),
  A.action('interposingHand', {
    icon: 'arcane-hand',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach', filter: { not: enemy } },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'applyStatus', status: 'handCover', duration: { until: 'startOfTurn', whose: 'self', which: 'next' } },
      ],
    },
  }),
  A.action('steelWindStrike', {
    icon: 'steel-wind-strike',
    tags: ['attack', 'spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 30 }, count: 5, distinct: true },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: { onHit: [{ e: 'damage', type: 'force', amount: { dice: '6d10' } }] },
    spell: spell('conjuration', 'instant'),
  }),
  A.action('synapticStatic', {
    icon: 'synaptic-static',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'area', origin: 'point', range: { ft: 120 }, size: { ft: 20 }, shape: 'sphere' },
    resolution: { kind: 'save', ability: 'int', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [
        { e: 'damage', type: 'psychic', amount: { dice: '8d6' } },
        { e: 'applyStatus', status: 'synapticNoise', duration: minute },
      ],
      onSaveSuccess: 'half',
    },
    spell: spell('enchantment', 'instant'),
  }),
  A.action('holyWeapon', {
    icon: 'holy-weapon',
    tags: ['spell'],
    economy: 'bonus',
    costs: SLOT,
    targeting: { type: 'creature', range: 'touch', filter: { not: enemy } },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'applyStatus', status: 'holyWeapon', duration: 'concentration' },
        { e: 'grantAction', action: 'holyBurst', to: 'self', until: 'concentration' },
      ],
    },
    spell: { ...spell('evocation', { hours: 1 }), components: ['V', 'S'] },
  }),
  A.action('holyBurst', {
    icon: 'holy-weapon',
    requires: { p: 'isConcentrating', who: 'self', actions: ['holyWeapon'] },
    tags: ['harmful'],
    economy: 'bonus',
    targeting: { type: 'area', shape: 'emanation', origin: 'self', size: { ft: 30 }, filter: enemy },
    resolution: save('con'),
    outcomes: {
      onSaveFail: [
        { e: 'damage', type: 'radiant', amount: { dice: '4d8' } },
        { e: 'applyStatus', status: 'holyBurstBlindness', duration: minute, params: { spellLevel: 5 } },
      ],
      onSaveSuccess: 'half',
      once: [{ e: 'endConcentration', who: 'self' }],
    },
  }),
  A.action('moveDawn', {
    icon: 'dawn',
    tags: [],
    economy: 'bonus',
    targeting: point(60),
    resolution: auto,
    outcomes: { once: [{ e: 'hazard', op: 'move', hazard: 'dawn', maxDistance: { ft: 60 } }] },
  }),
  A.action('dawn', {
    icon: 'dawn',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: point(60),
    resolution: auto,
    outcomes: {
      once: [
        {
          e: 'hazard',
          op: 'create',
          hazard: 'dawn',
          at: 'point',
          radius: { ft: 30 },
          duration: minute,
          triggerOnCreate: true,
        },
        { e: 'grantAction', action: 'moveDawn', to: 'self', until: 'concentration' },
      ],
    },
    spell: spell('evocation', minute),
  }),
  ...[true, false].map((dragon) =>
    A.action(dragon ? 'summonDragon' : 'summonCelestial', {
      icon: dragon ? 'summon-dragon' : 'summon-celestial',
      tags: ['spell'],
      economy: 'action',
      costs: SLOT,
      targeting: point(dragon ? 60 : 90),
      resolution: auto,
      outcomes: {
        once: [
          {
            e: 'summon',
            controlledBy: 'self',
            creature: dragon ? 'draconicSpirit' : 'celestialSpirit',
            duration: { hours: 1 },
          },
          ...(dragon
            ? [
                {
                  e: 'applyStatus' as const,
                  to: 'self' as const,
                  status: 'dragonBond',
                  duration: 'concentration' as const,
                },
              ]
            : []),
        ],
      },
      spell: spell('conjuration', { hours: 1 }),
    }),
  ),
  ...(['draconicBite', 'celestialBow', 'celestialSword'] as const).map((id) =>
    A.action(id, {
      icon: id === 'draconicBite' ? 'summon-dragon' : 'summon-celestial',
      economy: 'action',
      tags: ['attack', 'harmful'],
      targeting: { type: 'creature', range: id === 'celestialBow' ? { ft: 120 } : 'reach' },
      resolution: { kind: 'attack', attack: id === 'celestialBow' ? 'rangedWeapon' : 'meleeWeapon' },
      outcomes: {
        onHit: [
          {
            e: 'damage',
            type: id === 'draconicBite' ? 'piercing' : 'radiant',
            amount: {
              sum: [
                { dice: id === 'celestialBow' ? '2d6' : '1d10' },
                id === 'celestialBow' ? 2 : 3,
                { slotLevel: true },
              ],
            },
          },
          ...(id === 'celestialSword' ? [{ e: 'tempHp' as const, to: 'self' as const, amount: { dice: '1d10' } }] : []),
        ],
      },
    }),
  ),
  A.action('spiritBreath', {
    icon: 'summon-dragon',
    economy: 'action',
    tags: ['harmful'],
    targeting: { type: 'area', shape: 'cone', origin: 'self', size: { ft: 30 } },
    resolution: { kind: 'save', ability: 'dex', dc: 15 },
    outcomes: { onSaveFail: [{ e: 'damage', type: 'fire', amount: { dice: '2d6' } }], onSaveSuccess: 'half' },
  }),
  ...summons.flatMap(([id, creature, , , , type, dice, icon]) => [
    A.action(id, {
      icon,
      economy: 'action',
      tags: ['spell'],
      costs: SLOT,
      targeting: id === 'mislead' ? { type: 'self' } : point(120),
      resolution: auto,
      outcomes: {
        once: [
          { e: 'summon', creature, controlledBy: 'self', duration: id === 'mislead' ? { hours: 1 } : minute },
          ...(id === 'mislead'
            ? [{ e: 'applyStatus' as const, status: 'misled', to: 'self' as const, duration: 'concentration' as const }]
            : []),
        ],
      },
      spell: spell(
        id === 'mislead' ? 'illusion' : id === 'animateObjects' ? 'transmutation' : 'evocation',
        id === 'mislead' ? { hours: 1 } : minute,
      ),
    }),
    ...(id === 'mislead'
      ? []
      : [
          A.action(`${creature}Strike`, {
            icon,
            economy: 'bonus',
            tags: ['attack', 'harmful'],
            targeting: { type: 'creature', range: 'reach' },
            resolution: { kind: 'attack', attack: id === 'bigbysHand' ? 'meleeSpell' : 'meleeWeapon' },
            outcomes: {
              onHit: [
                {
                  e: 'damage',
                  type,
                  amount: id === 'animateObjects' ? { sum: [{ dice }, { abilityMod: 'spellcasting' }] } : { dice },
                },
              ],
            },
          }),
        ]),
  ]),
  ...(['cloudkill', 'insectPlague', 'conjureElemental', 'wallOfForce'] as const).map((id) =>
    A.action(id, {
      icon: {
        cloudkill: 'cloudkill',
        insectPlague: 'insect-plague',
        conjureElemental: 'conjure-elemental',
        wallOfForce: 'wall-of-force',
      }[id],
      tags: id === 'wallOfForce' ? ['spell'] : ['spell', 'harmful'],
      economy: 'action',
      costs: SLOT,
      targeting: point(id === 'conjureElemental' ? 60 : 120),
      resolution: auto,
      outcomes: {
        once: [
          {
            e: 'hazard',
            op: 'create',
            hazard: id,
            at: 'point',
            duration: mist,
            radius: { ft: id === 'wallOfForce' ? 100 : id === 'conjureElemental' ? 10 : 20 },
            ...(id === 'wallOfForce'
              ? { shape: 'line' as const, width: { ft: 1 } }
              : { triggerOnCreate: id !== 'conjureElemental' }),
          },
        ],
      },
      ...(id === 'conjureElemental'
        ? {
            variants: ['fire', 'air', 'earth', 'water'].map((element) => A.variant(id, element, {})),
          }
        : {}),
      spell: {
        ...spell(id === 'wallOfForce' ? 'evocation' : 'conjuration'),
        ...(id === 'cloudkill' || id === 'conjureElemental' ? { components: ['V' as const, 'S' as const] } : {}),
        ...(id === 'wallOfForce'
          ? {}
          : { upcast: { perSlotAbove: { damageDice: id === 'insectPlague' ? '1d10' : '1d8' } } }),
      },
    }),
  ),
  A.action('dominatePerson', {
    icon: 'dominate-person',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 60 }, filter: { p: 'creatureType', who: 'target', in: ['humanoid'] } },
    resolution: save('wis'),
    outcomes: { onSaveFail: [{ e: 'applyStatus', status: 'dominated', duration: 'concentration' }] },
    spell: spell('enchantment', minute),
  }),
  A.action('telekinesis', {
    icon: 'telekinesis',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: save('str'),
    outcomes: {
      onSaveFail: [
        { e: 'move', who: 'target', kind: 'pull', d: { ft: 30 }, from: 'self' },
        { e: 'applyStatus', status: 'restrained', duration: END_OF_MY_NEXT_TURN },
      ],
      once: [{ e: 'grantAction', to: 'self', action: 'telekineticPull', until: 'concentration' }],
    },
    spell: spell('transmutation'),
  }),
  A.action('telekineticPull', {
    icon: 'telekinesis',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: save('str'),
    outcomes: {
      onSaveFail: [
        { e: 'move', who: 'target', kind: 'pull', d: { ft: 30 }, from: 'self' },
        { e: 'applyStatus', status: 'restrained', duration: END_OF_MY_NEXT_TURN },
      ],
    },
  }),
  A.action('circleOfPower', {
    icon: 'circle-of-power',
    tags: ['spell'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'self' },
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', status: 'circleOfPower', duration: 'concentration' }] },
    spell: { ...spell('abjuration'), components: ['V'] },
  }),
  A.action('destructiveWave', {
    icon: 'destructive-wave',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'area', shape: 'emanation', size: { ft: 30 }, origin: 'self', filter: enemy },
    resolution: save('con'),
    outcomes: {
      onSaveFail: [
        { e: 'damage', type: 'thunder', amount: { dice: '5d6' } },
        { e: 'damage', type: 'radiant', amount: { dice: '5d6' } },
        { e: 'applyStatus', status: 'prone', duration: 'permanent' },
      ],
      onSaveSuccess: 'half',
    },
    variants: (['radiant', 'necrotic'] as const).map((type) =>
      A.variant('destructiveWave', type, {
        outcomes: {
          onSaveFail: [
            { e: 'damage', type: 'thunder', amount: { dice: '5d6' } },
            { e: 'damage', type, amount: { dice: '5d6' } },
            { e: 'applyStatus', status: 'prone', duration: 'permanent' },
          ],
          onSaveSuccess: 'half',
        },
      }),
    ),
    spell: spell('evocation', 'instant'),
  }),
  A.action('banishingSmite', {
    icon: 'banishing-smite',
    tags: ['spell', 'harmful'],
    economy: 'bonus',
    costs: SLOT,
    targeting: {
      type: 'creature',
      range: { ft: 600 },
      filter: {
        any: [
          { p: 'hasStatus', who: 'target', status: 'banishingSmiteOpening', from: 'self' },
          { p: 'hasStatus', who: 'target', status: 'smiteOpening', from: 'self' },
        ],
      },
    },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'damage', type: 'force', amount: { dice: '5d10' } },
        {
          e: 'if',
          cond: {
            all: [
              { p: 'hp', who: 'target', cmp: '>', value: 0 },
              { p: 'hp', who: 'target', cmp: '<=', value: 50 },
            ],
          },
          // biome-ignore lint/suspicious/noThenProperty: effect branch
          then: [
            { e: 'applyStatus', status: 'banished', duration: 'concentration', params: { temporaryBanish: true } },
          ],
        },
        { e: 'removeStatus', status: 'banishingSmiteOpening', source: 'self' },
        { e: 'removeStatus', status: 'smiteOpening', source: 'self' },
      ],
    },
    spell: { ...spell('conjuration', minute), components: ['V'] },
  }),
  A.action('naturesVeil', {
    icon: 'natures-veil',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'naturesVeil', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'applyStatus',
          to: 'self',
          status: 'invisible',
          duration: { until: 'endOfTurn', whose: 'self', which: 'next' },
        },
      ],
    },
  }),
  A.action('tireless', {
    icon: 'tireless',
    tags: [],
    economy: 'action',
    costs: [{ res: 'tireless', amount: 1 }],
    targeting: { type: 'self' },
    resolution: auto,
    outcomes: { always: [{ e: 'tempHp', amount: { sum: [{ dice: '1d8' }, { abilityMod: 'wis' }] } }] },
  }),
  A.action('moonlightStep', {
    icon: 'moonlight-step',
    tags: ['movement'],
    economy: 'bonus',
    costs: [{ res: 'moonlightStep', amount: 1 }],
    targeting: point(30),
    resolution: auto,
    outcomes: {
      once: [
        { e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } },
        { e: 'applyStatus', to: 'self', status: 'moonlit', duration: END_OF_MY_TURN },
      ],
    },
  }),
  A.action('abjureFoes', {
    icon: 'abjure-foes',
    tags: ['harmful'],
    economy: 'action',
    costs: [{ res: 'channelDivinity', amount: 1 }],
    targeting: {
      type: 'creature',
      range: { ft: 60 },
      filter: enemy,
      distinct: true,
      count: { max: [1, { abilityMod: 'cha' }] },
    },
    resolution: save('wis'),
    outcomes: { onSaveFail: [{ e: 'applyStatus', status: 'abjured', duration: minute }] },
  }),
  A.action('contactPatron', {
    icon: 'contact-patron',
    tags: [],
    economy: 'action',
    costs: [{ res: 'contactPatron', amount: 1 }],
    targeting: { type: 'area', shape: 'emanation', origin: 'self', size: { ft: 60 }, filter: enemy },
    resolution: auto,
    outcomes: {
      once: [{ e: 'applyStatus', to: 'self', status: 'patronWhisper', duration: END_OF_MY_NEXT_TURN }],
      always: [{ e: 'removeStatus', status: 'hidden' }],
    },
  }),
];
