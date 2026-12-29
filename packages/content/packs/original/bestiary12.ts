import type { Ability, ActionDef, CreatureTemplate, DamageType, Effect } from '@luprodo/rules';
import { abilities, authoring, ORIGINAL } from '../../src/pack';

const A = authoring('original', ORIGINAL);
const enemy = { p: 'relation', a: 'self', b: 'target', is: 'enemy' } as const;
const target = (m: number) => ({ type: 'creature', range: { m }, filter: enemy }) as const;
const area = (shape: 'sphere' | 'cone', m: number) =>
  ({ type: 'area', origin: 'self', shape, size: { m }, filter: enemy }) as const;
const recharge = { recharge: [5, 6] } satisfies ActionDef['limits'];
const damage = (type: DamageType, dice: string): Effect => ({ e: 'damage', type, amount: { dice } });
const push: Effect = { e: 'move', kind: 'push', who: 'target', from: 'self', d: { m: 3 } };
const prone: Effect = { e: 'applyStatus', status: 'prone', duration: 'permanent' };
const blink: Effect = { e: 'move', who: 'self', kind: 'teleport', from: 'target', d: { m: 9 } };
function strike(
  id: string,
  icon: string,
  m: number,
  attack: 'meleeWeapon' | 'rangedWeapon' | 'rangedSpell',
  ...onHit: Effect[]
) {
  return A.action(id, {
    icon,
    economy: 'action',
    tags: ['attack', 'harmful'],
    targeting: target(m),
    resolution: { kind: 'attack', attack },
    outcomes: { onHit },
  });
}
function multi(id: string, m: number, ...hits: string[]) {
  return A.action(id, {
    icon: 'multiattack',
    economy: 'action',
    tags: ['attack', 'harmful'],
    targeting: target(m),
    resolution: { kind: 'auto' },
    outcomes: { always: hits.map((withId) => ({ e: 'attack', with: withId, target: 'target' })) },
  });
}
function blast(
  id: string,
  icon: string,
  targeting: ActionDef['targeting'],
  dc: number,
  limits: NonNullable<ActionDef['limits']>,
  ...onSaveFail: Effect[]
) {
  return A.action(id, {
    icon,
    economy: 'action',
    tags: ['harmful'],
    targeting,
    limits,
    resolution: { kind: 'save', ability: 'dex', dc },
    outcomes: { onSaveFail, onSaveSuccess: 'half' },
  });
}
export const bestiaryActions = [
  strike('orcGreataxe', 'greataxe', 1.5, 'meleeWeapon', damage('slashing', '1d12+3')),
  A.action('orcAggressive', {
    icon: 'dash',
    tags: ['movement'],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'applyStatus',
          to: 'self',
          status: 'dashing',
          duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
        },
      ],
    },
  }),
  blast('cultistFireWave', 'burning-hands', area('cone', 3), 12, { per: 'combat', count: 2 }, damage('fire', '3d6')),
  strike('minotaurGreataxe', 'greataxe', 1.5, 'meleeWeapon', damage('slashing', '2d12+4')),
  strike('minotaurGore', 'bite', 1.5, 'meleeWeapon', damage('piercing', '2d8+4'), {
    e: 'save',
    who: 'target',
    ability: 'str',
    dc: 14,
    onFail: [push, prone],
  }),
  strike('wraithLifeDrain', 'vampire-bite', 1.5, 'meleeWeapon', damage('necrotic', '3d8+3'), {
    e: 'save',
    who: 'target',
    ability: 'con',
    dc: 13,
    onFail: [{ e: 'heal', to: 'self', amount: { dice: '2d6' } }],
  }),
  A.action('wraithShadowStep', {
    icon: 'shadow-dash',
    economy: 'bonus',
    tags: ['movement'],
    targeting: { type: 'point', range: { m: 9 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { m: 9 } }] },
  }),
  strike('gargoyleClaw', 'dread-claw', 1.5, 'meleeWeapon', damage('slashing', '2d6+4')),
  multi('gargoyleClaws', 1.5, 'gargoyleClaw', 'gargoyleClaw'),
  A.action('gargoyleSwoop', {
    icon: 'crimson-wing-attack',
    economy: 'action',
    tags: ['harmful', 'movement'],
    targeting: target(12),
    resolution: { kind: 'save', ability: 'str', dc: 14 },
    outcomes: {
      always: [{ e: 'move', who: 'self', from: 'target', kind: 'pull', d: { m: 12 } }],
      onSaveFail: [damage('bludgeoning', '2d6+4'), prone],
    },
  }),
  strike('manticoreSpike', 'tail-push', 30, 'rangedWeapon', damage('piercing', '1d8+3')),
  multi('manticoreTailSpikes', 30, 'manticoreSpike', 'manticoreSpike', 'manticoreSpike'),
  strike('manticoreBite', 'bite', 1.5, 'meleeWeapon', damage('piercing', '2d8+4')),
  strike('flameTouch', 'hurl-flame', 1.5, 'meleeWeapon', damage('fire', '2d6+3'), {
    e: 'applyStatus',
    status: 'ignited',
    duration: { rounds: 2 },
  }),
  multi('flameElementalTouch', 1.5, 'flameTouch', 'flameTouch'),
  blast('flameElementalFlare', 'fireball', area('sphere', 3), 14, recharge, damage('fire', '4d6')),
  strike('trollBite', 'bite', 1.5, 'meleeWeapon', damage('piercing', '1d6+4')),
  strike('trollClaws', 'dread-claw', 1.5, 'meleeWeapon', damage('slashing', '2d6+4')),
  multi('trollMultiattack', 1.5, 'trollBite', 'trollClaws', 'trollClaws'),
  strike('boneFist', 'titan-slam', 3, 'meleeWeapon', damage('bludgeoning', '3d8+6')),
  strike('boneHammer', 'titan-slam', 3, 'meleeWeapon', damage('bludgeoning', '3d8+6'), push),
  multi('boneColossusSlam', 3, 'boneFist', 'boneHammer'),
  blast('boneShardsVolley', 'abyssal-wound', area('sphere', 6), 16, recharge, damage('piercing', '6d6')),
  strike('hydraBite', 'bite', 3, 'meleeWeapon', damage('piercing', '2d8+5'), damage('acid', '1d6')),
  multi('hydraMultiBite', 3, 'hydraBite', 'hydraBite', 'hydraBite'),
  blast('hydraAcidBreath', 'poison-breath', area('cone', 9), 16, recharge, damage('acid', '8d6')),
  strike(
    'deathKnightRuneblade',
    'longsword',
    1.5,
    'meleeWeapon',
    damage('slashing', '1d10+5'),
    damage('necrotic', '3d8'),
  ),
  multi('deathKnightMultiattack', 1.5, 'deathKnightRuneblade', 'deathKnightRuneblade', 'deathKnightRuneblade'),
  blast(
    'deathKnightHellfireOrb',
    'fireball',
    { ...area('sphere', 6), origin: 'point', range: { m: 36 } },
    18,
    { per: 'combat', count: 1 },
    damage('fire', '10d6'),
    damage('necrotic', '10d6'),
  ),
  strike('chronoRay', 'radiant-lance', 36, 'rangedSpell', damage('force', '3d8'), damage('radiant', '2d6')),
  multi('chronoTimeBolt', 36, 'chronoRay', 'chronoRay', 'chronoRay'),
  A.action('chronoTemporalStasis', {
    icon: 'timeStop',
    economy: 'action',
    tags: ['harmful'],
    limits: recharge,
    targeting: target(27),
    resolution: { kind: 'save', ability: 'con', dc: 19 },
    outcomes: {
      onSaveFail: [
        damage('force', '6d10'),
        { e: 'applyStatus', status: 'stunned', duration: { until: 'endOfTurn', whose: 'target', which: 'next' } },
      ],
      onSaveSuccess: 'half',
    },
  }),
  A.action('chronoRewind', {
    icon: 'epic-teleport',
    economy: 'bonus',
    tags: ['movement'],
    targeting: target(9),
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        blink,
        { e: 'heal', to: 'self', amount: 25 },
        ...['prone', 'poisoned', 'blinded', 'frightened', 'restrained', 'grappled'].map(
          (status): Effect => ({ e: 'removeStatus', from: 'self', status }),
        ),
      ],
    },
  }),
];

export const bestiaryStatuses = [
  A.status('orcEndurance', { icon: 'rage', modifiers: [{ m: 'tag', tags: ['deathWard'] }] }),
  A.status('ignited', {
    icon: 'burning-hands',
    stacking: { policy: 'refresh' },
    triggers: [{ on: 'turnStart', do: [damage('fire', '1d6')] }],
  }),
  A.status('cauterized', { icon: 'fireball', stacking: { policy: 'refresh' } }),
];
const selfTarget = { p: 'relation', a: 'self', b: 'target', is: 'self' } as const;
export const bestiaryReactions = [
  // Arm the one-shot ward before the first damage packet, even before the orc's first turn.
  A.reaction('orcRelentlessEndurance', {
    window: 'beforeDamage',
    scope: 'self',
    if: selfTarget,
    prompt: 'auto',
    cost: [],
    limit: { per: 'combat', count: 1 },
    do: [{ e: 'applyStatus', to: 'self', status: 'orcEndurance', duration: 'permanent' }],
  }),
  A.reaction('deathKnightParry', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [selfTarget, { p: 'attack', kind: 'melee' }, { p: 'outcome', is: 'hit' }] },
    prompt: 'auto',
    cost: [{ res: 'reaction', amount: 1 }],
    usefulness: 'changesOutcome',
    do: [{ e: 'modifyWindow', op: 'addAC', amount: 6 }],
  }),
];
function regeneration(id: string, amount: number, types: DamageType[]) {
  return A.feature(id, {
    origin: 'monster',
    triggers: [
      {
        on: 'damageTaken',
        as: 'target',
        if: { p: 'damageType', in: types },
        do: [{ e: 'applyStatus', to: 'self', status: 'cauterized', duration: 'permanent' }],
      },
      // Status clocks tick before feature triggers, so consume the marker explicitly after checking it.
      {
        on: 'turnStart',
        as: 'actor',
        if: { not: { p: 'hasStatus', who: 'self', status: 'cauterized' } },
        do: [{ e: 'heal', to: 'self', amount }],
      },
      {
        on: 'turnStart',
        as: 'actor',
        if: { p: 'hasStatus', who: 'self', status: 'cauterized' },
        do: [{ e: 'removeStatus', from: 'self', status: 'cauterized' }],
      },
    ],
  });
}
const physical: DamageType[] = ['piercing', 'slashing', 'bludgeoning'];
// Named leader traits share their title with the encounter. The pack compiler validates
// record references, but does not walk the external battle catalog.
function signature(id: string, action: string) {
  return {
    ...A.feature(id, { origin: 'monster', grants: { actions: [action] } }),
    name: `content.original.enc.${id}`,
    description: `content.original.action.${action}.desc`,
  };
}
export const bestiaryFeatures = [
  signature('labyrinthRaiders', 'minotaurGore'),
  signature('cinderAndSwamp', 'flameElementalFlare'),
  signature('ossuaryHydraLair', 'boneShardsVolley'),
  signature('chronoMarshalVanguard', 'deathKnightHellfireOrb'),
  A.feature('wraithForm', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: [...physical, 'cold', 'lightning'], level: 'resist' }],
  }),
  A.feature('stoneHide', { origin: 'monster', modifiers: [{ m: 'resistance', types: physical, level: 'resist' }] }),
  A.feature('flameBody', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['cold'], level: 'vulnerable' }],
    triggers: [
      {
        on: 'damageTaken',
        as: 'target',
        if: { p: 'attack', kind: 'melee' },
        do: [{ e: 'damage', to: 'attacker', type: 'fire', amount: { dice: '1d6' } }],
      },
    ],
  }),
  regeneration('trollRegeneration', 10, ['fire', 'acid']),
  regeneration('hydraRegrowth', 15, ['fire']),
  A.feature('acidScales', { origin: 'monster', modifiers: [{ m: 'resistance', types: ['acid'], level: 'resist' }] }),
  A.feature('chronoDominion', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['force', 'radiant'], level: 'resist' }],
    aura: {
      radius: { m: 36 },
      affects: 'enemies',
      when: {
        all: [
          { not: { p: 'hasStatus', who: 'source', status: 'notYetActed' } },
          { p: 'hp', who: 'target', cmp: '>', value: 0 },
          { p: 'canSee', who: 'source', target: 'target' },
        ],
      },
      onTurnEnd: [
        {
          e: 'if',
          cond: {
            all: [
              { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { m: 9 } },
              { p: 'resource', who: 'self', res: 'legendaryActions', atLeast: 2 },
              { p: 'hp', who: 'self', cmp: '<=', value: { percent: 90 } },
            ],
          },
          // biome-ignore lint/suspicious/noThenProperty: effect branch
          then: [{ e: 'useAction', action: 'chronoRewind', free: true, target: 'target', legendaryCost: 2 }],
          else: [{ e: 'useAction', action: 'chronoRay', free: true, target: 'target', legendaryCost: 1 }],
        },
      ],
    },
  }),
];

function monster(
  id: string,
  cr: number,
  xp: number,
  hp: number,
  ac: number,
  creatureType: string,
  stats: CreatureTemplate['abilities'],
  actions: string[],
  extra: Partial<CreatureTemplate> = {},
) {
  return A.creature(id, {
    kind: 'monster',
    creatureType,
    cr,
    xp,
    hp: { max: hp },
    ac: { value: ac },
    size: 'medium',
    speed: { m: 9 },
    abilities: stats,
    proficiencies: saves(),
    actions: [...actions, 'dash', 'disengage', 'escapeGrapple', 'escapeRestraint', 'search'],
    reactions: ['opportunityAttack'],
    modelKey: id,
    portrait: id,
    ...extra,
  });
}
const saves = (...saves: Ability[]) => ({ saves, skills: { perception: 1 as const }, armor: [], weapons: [] });
const undead = {
  immunities: ['necrotic', 'poison'],
  conditionImmunities: ['poisoned'],
} satisfies Partial<CreatureTemplate>;
const large = { size: 'large' } as const;
export const bestiaryCreatures = [
  monster(
    'orcBerserker',
    1,
    200,
    30,
    13,
    'humanoid',
    abilities(16, 12, 16, 8, 11, 10),
    ['orcGreataxe', 'orcAggressive'],
    { reactions: ['opportunityAttack', 'orcRelentlessEndurance'] },
  ),
  monster(
    'cultistPyromancer',
    1,
    200,
    27,
    12,
    'humanoid',
    abilities(9, 14, 12, 14, 10, 12),
    ['fireBolt', 'cultistFireWave', 'scorchingRay'],
    { spellcasting: { ability: 'int' }, resources: { spellSlot: { current: 1, max: 1, byLevel: [0, 1] } } },
  ),
  monster(
    'minotaurCharger',
    3,
    700,
    76,
    14,
    'monstrosity',
    abilities(18, 12, 16, 7, 12, 9),
    ['minotaurGreataxe', 'minotaurGore', 'recklessAttack'],
    { ...large, speed: { m: 12 }, features: ['recklessAttack', 'labyrinthRaiders'] },
  ),
  monster(
    'wraithReaper',
    3,
    700,
    58,
    13,
    'undead',
    abilities(8, 16, 14, 12, 14, 15),
    ['wraithLifeDrain', 'wraithShadowStep'],
    { ...undead, features: ['wraithForm'] },
  ),
  monster(
    'stoneGargoyle',
    4,
    1100,
    84,
    16,
    'elemental',
    abilities(18, 12, 18, 6, 12, 8),
    ['gargoyleClaws', 'gargoyleClaw', 'gargoyleSwoop'],
    { immunities: ['poison'], conditionImmunities: ['poisoned'], features: ['stoneHide', 'wingedFlight'] },
  ),
  monster(
    'manticoreHunter',
    4,
    1100,
    78,
    14,
    'monstrosity',
    abilities(18, 16, 16, 7, 12, 9),
    ['manticoreTailSpikes', 'manticoreSpike', 'manticoreBite'],
    { ...large, features: ['wingedFlight'] },
  ),
  monster(
    'flameElemental',
    5,
    1800,
    102,
    14,
    'elemental',
    abilities(12, 16, 16, 6, 11, 8),
    ['flameElementalTouch', 'flameTouch', 'flameElementalFlare'],
    { ...large, immunities: ['fire'], features: ['flameBody', 'cinderAndSwamp'], speed: { m: 15 } },
  ),
  monster(
    'trollRegenerator',
    5,
    1800,
    94,
    15,
    'giant',
    abilities(18, 13, 20, 7, 10, 7),
    ['trollMultiattack', 'trollBite', 'trollClaws'],
    { ...large, features: ['trollRegeneration'] },
  ),
  monster(
    'boneGolem',
    9,
    5000,
    165,
    17,
    'construct',
    abilities(22, 9, 20, 4, 12, 5),
    ['boneColossusSlam', 'boneFist', 'boneHammer', 'boneShardsVolley'],
    { ...large, ...undead, features: ['magicResistance', 'ossuaryHydraLair'] },
  ),
  monster(
    'abyssalHydra',
    10,
    5900,
    184,
    15,
    'monstrosity',
    abilities(20, 12, 20, 3, 14, 7),
    ['hydraMultiBite', 'hydraBite', 'hydraAcidBreath'],
    { size: 'huge', features: ['hydraRegrowth', 'acidScales'], proficiencies: saves('con', 'wis') },
  ),
  monster(
    'deathKnightMarshal',
    14,
    11500,
    210,
    20,
    'undead',
    abilities(20, 14, 20, 14, 16, 19),
    ['deathKnightMultiattack', 'deathKnightRuneblade', 'deathKnightHellfireOrb'],
    {
      ...undead,
      proficiencies: saves('str', 'con', 'wis'),
      features: ['magicResistance', 'chronoMarshalVanguard'],
      reactions: ['deathKnightParry', 'opportunityAttack'],
      resources: { legendaryResistance: { current: 2, max: 2 } },
    },
  ),
  monster(
    'chronoArchon',
    17,
    18000,
    265,
    19,
    'celestial',
    abilities(16, 18, 22, 20, 20, 20),
    ['chronoTimeBolt', 'chronoRay', 'chronoTemporalStasis', 'chronoRewind'],
    {
      ...large,
      proficiencies: saves('con', 'int', 'wis', 'cha'),
      features: ['magicResistance', 'chronoDominion'],
      spellcasting: { ability: 'int' },
      reactions: ['counterspell', 'opportunityAttack'],
      resources: {
        legendaryResistance: { current: 3, max: 3 },
        legendaryActions: { current: 3, max: 3 },
        spellSlot: { current: 3, max: 3, byLevel: [0, 0, 3] },
      },
    },
  ),
];
