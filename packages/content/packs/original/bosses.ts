import type { ActionDef, CreatureTemplate, DamageType, Effect } from '@luprodo/rules';
import { abilities, authoring, ORIGINAL } from '../../src/pack';

const A = authoring('original', ORIGINAL);
const common = ['dash', 'disengage', 'escapeGrapple', 'escapeRestraint', 'search'];
const enemy = { p: 'relation', a: 'self', b: 'target', is: 'enemy' } as const;
const target = (ft: number) => ({ type: 'creature', range: { ft }, filter: enemy }) as const;
const damage = (type: DamageType, dice: string): Effect => ({ e: 'damage', type, amount: { dice } });
const melee = { kind: 'attack', attack: 'meleeWeapon' } as const;
const projectile = { kind: 'attack', attack: 'rangedSpell' } as const;
function combo(id: string, icon: string, ...attacks: string[]) {
  return A.action(id, {
    icon,
    economy: 'action',
    tags: ['attack', 'harmful'],
    targeting: target(10),
    resolution: { kind: 'auto' },
    outcomes: { always: attacks.map((withId) => ({ e: 'attack', with: withId, target: 'target' })) },
  });
}

export const bossActions: ActionDef[] = [
  A.action('abyssalFork', {
    icon: 'abyssal-fork',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: target(10),
    resolution: melee,
    outcomes: { onHit: [damage('piercing', '2d8+6')] },
  }),
  A.action('barbedTail', {
    icon: 'barbed-tail',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: target(10),
    resolution: melee,
    outcomes: {
      onHit: [
        damage('piercing', '1d8+6'),
        {
          e: 'save',
          who: 'target',
          ability: 'con',
          dc: 17,
          onFail: [{ e: 'applyStatus', status: 'abyssalWound', duration: 'permanent' }],
        },
      ],
    },
  }),
  combo('infernalFlurry', 'infernal-flurry', 'abyssalFork', 'abyssalFork', 'barbedTail'),
  A.action('hurlFlame', {
    icon: 'hurl-flame',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: target(150),
    resolution: projectile,
    outcomes: { onHit: [damage('fire', '4d6')] },
  }),
  A.action('radiantLance', {
    icon: 'radiant-lance',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: target(10),
    resolution: melee,
    outcomes: { onHit: [damage('radiant', '3d8+5')] },
  }),
  combo('twinLances', 'twin-lances', 'radiantLance', 'radiantLance'),
  A.action('arcaneBolt', {
    icon: 'arcane-bolt',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: target(120),
    resolution: projectile,
    outcomes: { onHit: [damage('force', '4d10')] },
  }),
  A.action('titanImpact', {
    icon: 'titan-slam',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { m: 3 }, filter: enemy },
    resolution: melee,
    outcomes: { onHit: [damage('bludgeoning', '3d8+7')] },
  }),
  A.action('titanSlam', {
    icon: 'titan-slam',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: target(10),
    resolution: melee,
    outcomes: {
      onHit: [damage('bludgeoning', '3d8+7'), { e: 'move', who: 'target', kind: 'push', d: { ft: 10 }, from: 'self' }],
    },
  }),
  combo('titanBarrage', 'titan-barrage', 'titanImpact', 'titanSlam'),
  A.action('titanHurl', {
    icon: 'giant-boulder',
    tags: ['attack', 'harmful'],
    economy: 'action',
    limits: { recharge: [5, 6] },
    targeting: { type: 'creature', range: { m: 18 }, filter: enemy },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: { onHit: [damage('bludgeoning', '3d8+7')] },
  }),
  A.action('poisonBreath', {
    icon: 'poison-breath',
    tags: ['harmful'],
    economy: 'action',
    limits: { recharge: [5, 6] },
    targeting: { type: 'area', origin: 'self', shape: 'cone', size: { ft: 15 } },
    resolution: { kind: 'save', ability: 'con', dc: 18 },
    outcomes: { onSaveFail: [damage('poison', '10d8')], onSaveSuccess: 'half' },
  }),
];

export const bossStatuses = [
  A.status('abyssalWound', {
    icon: 'abyssal-wound',
    stacking: { policy: 'refresh' },
    triggers: [{ on: 'turnStart', do: [damage('piercing', '3d6')] }],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'con', dc: 17 }],
  }),
  // Floor hazards consult active status tags. Speed is on the feature so it also applies on the first turn.
  A.status('wingedFlight', {
    modifiers: [{ m: 'tag', tags: ['flying'] }],
    visibility: { portrait: false, log: false, overhead: false },
  }),
];

export const bossFeatures = [
  A.feature('wingedFlight', {
    origin: 'monster',
    modifiers: [{ m: 'speed', set: { ft: 60 } }],
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        if: { not: { p: 'hasStatus', who: 'self', status: 'wingedFlight' } },
        do: [{ e: 'applyStatus', to: 'self', status: 'wingedFlight', duration: 'permanent' }],
      },
    ],
  }),
  A.feature('magicResistance', {
    origin: 'monster',
    modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'advantage', when: { p: 'action', isSpell: true } }],
  }),
  A.feature('eclipseMantle', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: 'all', level: 'resist', when: { p: 'action', isSpell: true } }],
  }),
  A.feature('abyssalHide', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['cold'], level: 'resist' }],
  }),
  A.feature('archonAegis', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['radiant', 'bludgeoning', 'piercing', 'slashing'], level: 'resist' }],
  }),
  A.feature('titanThrow', {
    origin: 'monster',
    modifiers: [
      {
        // Ranged weapons default to Dexterity. Substitute Strength for this throw only.
        m: 'rollBonus',
        on: { roll: 'attack', side: 'by' },
        when: { p: 'action', id: 'titanHurl' },
        value: { sum: [{ abilityMod: 'str' }, { mul: [{ abilityMod: 'dex' }, -1] }] },
      },
    ],
  }),
  A.feature('fireAbsorption', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['fire'], level: 'immune' }],
  }),
];

function legendary(max: number) {
  return { legendaryActions: { current: max, max }, legendaryResistance: { current: max, max } };
}
function slots(...byLevel: number[]) {
  const max = byLevel.reduce((sum, n) => sum + n, 0);
  return { current: max, max, byLevel };
}
const saves = (...saves: CreatureTemplate['proficiencies']['saves']) => ({
  saves,
  skills: { perception: 1 as const },
  armor: [],
  weapons: [],
});
const basic = { kind: 'monster', speed: { ft: 30 } } as const;
export const bosses: CreatureTemplate[] = [
  A.creature('hornedAbyssalFiend', {
    ...basic,
    size: 'large',
    creatureType: 'fiend',
    cr: 11,
    xp: 7200,
    abilities: abilities(22, 17, 21, 12, 16, 18),
    ac: { value: 18 },
    hp: { max: 199 },
    proficiencies: saves('str', 'dex', 'wis', 'cha'),
    immunities: ['fire', 'poison'],
    conditionImmunities: ['poisoned'],
    features: ['wingedFlight', 'magicResistance', 'abyssalHide'],
    spellcasting: { ability: 'cha' },
    resources: { ...legendary(1), spellSlot: slots(0, 0, 0, 0, 0, 1) },
    actions: ['infernalFlurry', 'abyssalFork', 'barbedTail', 'hurlFlame', 'harm', 'summonFiend', ...common],
    reactions: ['opportunityAttack'],
    modelKey: 'proc:hornedAbyssalFiend',
    portrait: 'horned-abyssal-fiend',
  }),
  A.creature('arcaneArchon', {
    ...basic,
    size: 'medium',
    creatureType: 'celestial',
    cr: 11,
    xp: 7200,
    abilities: abilities(20, 16, 18, 16, 20, 20),
    ac: { value: 18 },
    hp: { max: 172 },
    proficiencies: saves('wis', 'cha'),
    features: ['archonAegis', 'wingedFlight'],
    spellcasting: { ability: 'wis' },
    resources: { ...legendary(1), spellSlot: slots(0, 0, 3, 0, 2, 1) },
    actions: ['twinLances', 'radiantLance', 'heal', 'sunbeam', 'bladeBarrier', 'flameStrike', ...common],
    reactions: ['opportunityAttack', 'counterspell'],
    modelKey: 'proc:arcaneArchon',
    portrait: 'arcane-archon',
  }),
  A.creature('archmageOfEclipse', {
    ...basic,
    size: 'medium',
    creatureType: 'humanoid',
    cr: 12,
    xp: 8400,
    abilities: abilities(10, 16, 16, 22, 16, 14),
    ac: { value: 17 },
    hp: { max: 170 },
    proficiencies: saves('int', 'wis', 'con'),
    features: ['magicResistance', 'eclipseMantle'],
    spellcasting: { ability: 'int' },
    resources: { ...legendary(2), spellSlot: slots(4, 3, 3, 3, 2, 1) },
    actions: [
      'arcaneBolt',
      'chainLightning',
      'disintegrate',
      'globeOfInvulnerability',
      'wallOfIce',
      'circleOfDeath',
      'wallOfForce',
      'coneOfCold',
      'mistyStep',
      ...common,
    ],
    reactions: ['shield', 'counterspell'],
    modelKey: 'proc:archmageOfEclipse',
    portrait: 'archmage-of-eclipse',
  }),
  A.creature('titanIronGolem', {
    ...basic,
    size: 'large',
    creatureType: 'construct',
    cr: 12,
    xp: 8400,
    abilities: abilities(24, 9, 22, 3, 11, 1),
    ac: { value: 20 },
    hp: { max: 230 },
    proficiencies: saves(),
    immunities: ['fire', 'poison', 'psychic'],
    conditionImmunities: ['charmed', 'frightened', 'paralyzed', 'poisoned'],
    features: ['magicResistance', 'fireAbsorption', 'titanThrow'],
    resources: legendary(1),
    actions: ['titanBarrage', 'titanSlam', 'titanHurl', 'poisonBreath', ...common],
    reactions: ['opportunityAttack'],
    modelKey: 'proc:titanIronGolem',
    portrait: 'titan-iron-golem',
  }),
];
