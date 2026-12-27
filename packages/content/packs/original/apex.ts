import type { Ability, ActionDef, CreatureTemplate, DamageType, Effect } from '@luprodo/rules';
import { abilities, authoring, ORIGINAL } from '../../src/pack';

const A = authoring('original', ORIGINAL);
const enemy = { p: 'relation', a: 'self', b: 'target', is: 'enemy' } as const;
const target = (ft: number) => ({ type: 'creature', range: { ft }, filter: enemy }) as const;
const burst = (ft: number) =>
  ({ type: 'area', origin: 'self', shape: 'emanation', size: { ft }, filter: enemy }) as const;
const cone = (ft: number) => ({ type: 'area', origin: 'self', shape: 'cone', size: { ft } }) as const;
const icon = (id: string) => id.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`);
const damage = (type: DamageType, dice: string): Effect => ({ e: 'damage', type, amount: { dice } });
const inflict = (status: string): Effect => ({ e: 'applyStatus', status, duration: { minutes: 1 } });
const push = (ft: number): Effect => ({ e: 'move', who: 'target', kind: 'push', d: { ft }, from: 'self' });
const attack = { economy: 'action', tags: ['attack', 'harmful'] } satisfies Partial<ActionDef>;
const harmful = { economy: 'action', tags: ['harmful'] } satisfies Partial<ActionDef>;
const auto = { kind: 'auto' } as const;
const save = (ability: Ability, dc = 17) => ({ kind: 'save', ability, dc }) as const;
function strike(id: string, reach: number, ...onHit: Effect[]) {
  return A.action(id, {
    ...attack,
    icon: icon(id),
    targeting: target(reach),
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit },
  });
}
function combo(id: string, reach: number, ...attacks: string[]) {
  return A.action(id, {
    ...attack,
    icon: icon(id),
    targeting: target(reach),
    resolution: auto,
    outcomes: { always: attacks.map((withId) => ({ e: 'attack', with: withId, target: 'target' })) },
  });
}
function ray(id: string, ability: Ability, ...onSaveFail: Effect[]) {
  return A.action(id, {
    ...harmful,
    icon: icon(id),
    targeting: target(120),
    resolution: save(ability),
    outcomes: { onSaveFail },
  });
}
function nova(id: string, ability: Ability, ...onSaveFail: Effect[]) {
  return A.action(id, {
    ...harmful,
    icon: icon(id),
    targeting: burst(20),
    resolution: save(ability, 20),
    outcomes: { onSaveFail, onSaveSuccess: 'half' },
  });
}
export const apexActions = [
  strike('seraphGreatsword', 10, damage('slashing', '4d6+7'), damage('radiant', '6d8')),
  combo('seraphFlurry', 10, 'seraphGreatsword', 'seraphGreatsword'),
  A.action('seraphLongbow', {
    ...attack,
    icon: 'seraph-longbow',
    targeting: target(150),
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: { onHit: [damage('piercing', '2d8+5'), damage('radiant', '3d8')] },
  }),
  nova('searingBurst', 'dex', damage('fire', '4d6'), damage('radiant', '4d6')),
  A.action('epicTeleport', {
    economy: 'bonus',
    tags: [],
    icon: 'epic-teleport',
    targeting: { type: 'point', range: { ft: 60 } },
    resolution: auto,
    outcomes: { once: [{ e: 'move', kind: 'teleport', d: { ft: 60 }, who: 'self' }] },
  }),
  A.action('lichTouch', {
    ...attack,
    icon: 'lich-touch',
    targeting: target(5),
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [
        damage('cold', '4d6'),
        { e: 'save', who: 'target', ability: 'con', dc: 20, onFail: [inflict('lichParalysis')] },
      ],
    },
  }),
  A.action('lichBolt', {
    ...attack,
    icon: 'lich-bolt',
    targeting: target(120),
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [damage('force', '4d10')] },
  }),
  nova('disruptLife', 'con', damage('necrotic', '6d6')),
  strike('balorLongsword', 10, damage('slashing', '3d8+8'), damage('lightning', '3d8')),
  strike('balorWhip', 30, damage('slashing', '2d6+8'), damage('fire', '3d6'), {
    e: 'move',
    who: 'target',
    kind: 'pull',
    d: { ft: 25 },
    from: 'self',
  }),
  combo('balorCombo', 10, 'balorLongsword', 'balorWhip'),
  strike('eclipseGreatsword', 5, damage('slashing', '2d6+6'), damage('necrotic', '3d8')),
  combo('eclipseFlurry', 5, 'eclipseGreatsword', 'eclipseGreatsword', 'eclipseGreatsword'),
  nova('eclipseWave', 'con', damage('radiant', '3d8'), damage('necrotic', '3d8')),
  strike('tempestGreatsword', 15, damage('slashing', '6d6+9')),
  combo('tempestFlurry', 15, 'tempestGreatsword', 'tempestGreatsword'),
  A.action('lightningStrike', {
    ...harmful,
    icon: 'lightning-strike',
    limits: { recharge: [5, 6] },
    targeting: { type: 'area', origin: 'point', range: { ft: 120 }, shape: 'sphere', size: { ft: 10 } },
    resolution: save('dex'),
    outcomes: { onSaveFail: [damage('lightning', '12d8')], onSaveSuccess: 'half' },
  }),
  A.action('thunderclapWave', {
    ...harmful,
    icon: 'thunderclap-wave',
    targeting: burst(15),
    resolution: save('str'),
    outcomes: { onSaveFail: [damage('thunder', '3d8'), push(15)] },
  }),
  strike('dreadClaw', 5, damage('slashing', '2d8+5'), {
    e: 'applyStatus',
    status: 'grappled',
    duration: { rounds: 1 },
    params: { escapeDc: 18 },
  }),
  strike('vampireBite', 5, damage('necrotic', '4d6')),
  combo('vampireCombo', 5, 'dreadClaw', 'dreadClaw', 'vampireBite'),
  A.action('shadowDash', {
    tags: [],
    economy: 'bonus',
    icon: 'shadow-dash',
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: auto,
    outcomes: { once: [{ e: 'move', kind: 'teleport', d: { ft: 30 }, who: 'self' }] },
  }),
  ray('eyeRayParalyzing', 'con', inflict('eyeRayParalyzed')),
  ray('eyeRayFear', 'wis', inflict('eyeRayFrightened')),
  ray('eyeRayTelekinetic', 'str', push(30), { e: 'applyStatus', status: 'eyeRayRestrained', duration: { rounds: 1 } }),
  ray('eyeRayEnervation', 'con', damage('necrotic', '8d8')),
  ray('eyeRayDisintegration', 'dex', damage('force', '10d8')),
  A.action('eyeRayVolley', {
    ...harmful,
    icon: 'eye-ray-volley',
    targeting: target(120),
    resolution: auto,
    outcomes: {
      always: ['eyeRayParalyzing', 'eyeRayEnervation', 'eyeRayDisintegration'].map((action) => ({
        e: 'useAction',
        action,
        free: true,
        target: 'target',
      })),
    },
  }),
  A.action('antimagicConeSweep', {
    icon: 'antimagic-cone-sweep',
    tags: ['harmful'],
    economy: 'bonus',
    targeting: cone(30),
    resolution: auto,
    outcomes: { always: [{ e: 'endConcentration', who: 'target' }] },
  }),
  strike('crimsonRend', 10, damage('slashing', '2d10+7'), damage('fire', '2d6')),
  combo('crimsonRendCombo', 10, 'crimsonRend', 'crimsonRend', 'crimsonRend'),
  A.action('crimsonFireBreath', {
    ...harmful,
    icon: 'crimson-fire-breath',
    limits: { recharge: [5, 6] },
    targeting: cone(60),
    resolution: save('dex', 21),
    outcomes: { onSaveFail: [damage('fire', '16d6')], onSaveSuccess: 'half' },
  }),
  A.action('frightfulPresence', {
    tags: ['harmful'],
    economy: 'bonus',
    icon: 'frightful-presence',
    targeting: {
      ...burst(120),
      filter: {
        all: [
          enemy,
          { not: { p: 'hasStatus', who: 'target', status: 'frightfulImmune' } },
          { not: { p: 'hasStatus', who: 'target', status: 'crimsonFrightened' } },
        ],
      },
    },
    resolution: save('wis', 18),
    outcomes: {
      onSaveFail: [inflict('crimsonFrightened')],
      onSaveSuccess: [{ e: 'applyStatus', status: 'frightfulImmune', duration: { hours: 24 } }],
    },
  }),
  A.action('crimsonWingAttack', {
    ...harmful,
    icon: 'crimson-wing-attack',
    targeting: burst(15),
    resolution: save('dex', 20),
    outcomes: { onSaveFail: [damage('bludgeoning', '2d6+7'), inflict('prone')] },
  }),
];
const flyers = ['astralHover', 'crimsonAirborne'];
function control(id: string, condition: 'paralyzed' | 'frightened' | 'restrained', ability: Ability, dc = 17) {
  return A.status(id, { icon: icon(id), implies: [condition], endsOn: [{ saveAt: 'endOfTurn', ability, dc }] });
}
export const apexStatuses = [
  A.status('lichParalysis', {
    icon: 'lich-paralysis',
    implies: ['paralyzed'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'con', dc: 20 }],
  }),
  ...flyers.map((id) => A.status(id, { icon: icon(id), modifiers: [{ m: 'tag', tags: ['flying'] }] })),
  A.status('vampireRadiantBurn', { icon: 'vampire-radiant-burn', stacking: { policy: 'refresh' } }),
  control('eyeRayParalyzed', 'paralyzed', 'con'),
  control('eyeRayFrightened', 'frightened', 'wis'),
  control('eyeRayRestrained', 'restrained', 'str'),
  control('crimsonFrightened', 'frightened', 'wis', 18),
  A.status('frightfulImmune', { icon: 'frightful-immune' }),
];
export const apexFeatures = [
  A.feature('seraphFlight', {
    origin: 'monster',
    modifiers: [{ m: 'speed', set: { ft: 90 } }],
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        if: { not: { p: 'hasStatus', who: 'self', status: 'wingedFlight' } },
        do: [{ e: 'applyStatus', status: 'wingedFlight', to: 'self', duration: 'permanent' }],
      },
    ],
  }),
  A.feature('balorInferno', {
    origin: 'monster',
    modifiers: [
      { m: 'resistance', level: 'resist', types: ['cold', 'lightning'] },
      { m: 'critRange', min: 19, when: { p: 'action', id: 'balorLongsword' } },
    ],
    aura: { radius: { ft: 5 }, affects: 'enemies', onTurnStart: [damage('fire', '3d6')] },
    triggers: [
      {
        on: 'attackHit',
        as: 'target',
        if: {
          all: [
            { p: 'attack', kind: 'melee' },
            { p: 'distance', a: 'self', b: 'attacker', cmp: '<=', d: { ft: 5 } },
          ],
        },
        do: [{ e: 'damage', to: 'attacker', type: 'fire', amount: { dice: '3d6' }, crit: 'none' }],
      },
    ],
  }),
  A.feature('eclipseMantleImperial', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', level: 'resist', types: ['radiant', 'necrotic'] }],
  }),
  ...flyers.map((id, i) =>
    A.feature(id, {
      origin: 'monster',
      modifiers: [{ m: 'speed', set: { ft: i ? 80 : 30 } }],
      triggers: [
        {
          on: 'turnStart',
          as: 'actor',
          if: { not: { p: 'hasStatus', who: 'self', status: id } },
          do: [{ e: 'applyStatus', status: id, to: 'self', duration: 'permanent' }],
        },
      ],
    }),
  ),
  A.feature('tempestWard', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['cold'], level: 'resist' }],
  }),
  A.feature('antimagicCone', {
    origin: 'monster',
    aura: {
      id: 'antimagicCone',
      radius: { ft: 30 },
      affects: 'all',
      includeSelf: false,
      modifiers: [{ m: 'block', what: 'spellcasting' }],
    },
  }),
  A.feature('vampireRegeneration', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', level: 'resist', types: ['necrotic'] }],
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        if: { not: { p: 'hasStatus', who: 'self', status: 'vampireRadiantBurn' } },
        do: [{ e: 'heal', to: 'self', amount: 20 }],
      },
    ],
  }),
];
const common = ['dash', 'disengage', 'escapeGrapple', 'escapeRestraint', 'search'];
const basic = {
  kind: 'monster',
  reactions: ['opportunityAttack'],
  spellcasting: { ability: 'cha' },
} satisfies Partial<CreatureTemplate>;
function pools(max: number, ...byLevel: number[]) {
  const total = byLevel.reduce((a, b) => a + b, 0);
  return {
    legendaryActions: { current: max, max },
    legendaryResistance: { current: max, max },
    spellSlot: { current: total, max: total, byLevel },
  };
}
const saves = (...saves: Ability[]) => ({ saves, skills: { perception: 1 as const }, armor: [], weapons: [] });
const sight = [{ sense: 'truesight', range: { ft: 120 } }] as const;
export const apexCreatures: CreatureTemplate[] = [
  A.creature('solarSeraph', {
    ...basic,
    size: 'large',
    creatureType: 'celestial',
    cr: 15,
    xp: 13000,
    abilities: abilities(24, 20, 22, 18, 22, 24),
    ac: { value: 19 },
    hp: { max: 235 },
    speed: { ft: 40 },
    proficiencies: saves('con', 'wis', 'cha'),
    immunities: ['necrotic', 'poison'],
    conditionImmunities: ['charmed', 'frightened'],
    features: ['seraphFlight', 'magicResistance'],
    resources: pools(3, 0, 0, 0, 0, 0, 1, 0, 1),
    actions: [
      'seraphFlurry',
      'seraphGreatsword',
      'seraphLongbow',
      'searingBurst',
      'epicTeleport',
      'heal',
      'holyAura',
      ...common,
    ],
    modelKey: 'proc:solarSeraph',
    portrait: 'solar-seraph',
  }),
  A.creature('dreadLichSovereign', {
    ...basic,
    size: 'medium',
    creatureType: 'undead',
    cr: 15,
    xp: 13000,
    abilities: abilities(11, 16, 18, 22, 16, 18),
    ac: { value: 18 },
    hp: { max: 215 },
    speed: { ft: 30 },
    proficiencies: saves('con', 'int', 'wis'),
    senses: [...sight],
    immunities: ['poison', 'necrotic', 'cold'],
    conditionImmunities: ['charmed', 'frightened', 'paralyzed', 'poisoned'],
    spellcasting: { ability: 'int' },
    resources: pools(3, 4, 0, 3, 0, 2, 2, 1, 1),
    actions: [
      'lichTouch',
      'lichBolt',
      'disruptLife',
      'cloudkill',
      'chainLightning',
      'disintegrate',
      'globeOfInvulnerability',
      'fingerOfDeath',
      'powerWordStun',
      'horridWilting',
      'maze',
      ...common,
    ],
    reactions: ['shield', 'counterspell', 'opportunityAttack'],
    modelKey: 'proc:dreadLichSovereign',
    portrait: 'dread-lich',
  }),
  A.creature('abyssalBalorOverlord', {
    ...basic,
    size: 'huge',
    creatureType: 'fiend',
    cr: 16,
    xp: 15000,
    abilities: abilities(26, 15, 22, 20, 16, 22),
    ac: { value: 19 },
    hp: { max: 287 },
    speed: { ft: 40 },
    proficiencies: saves('str', 'con', 'wis', 'cha'),
    senses: [...sight],
    immunities: ['fire', 'poison'],
    features: ['crimsonAirborne', 'balorInferno'],
    resources: pools(3, 0, 0, 0, 0, 0, 0, 0, 1),
    actions: ['balorCombo', 'balorLongsword', 'balorWhip', 'epicTeleport', 'incendiaryCloud', 'earthquake', ...common],
    conditionImmunities: ['poisoned'],
    modelKey: 'proc:abyssalBalorOverlord',
    portrait: 'abyssal-balor',
  }),
  A.creature('imperialEclipseEmperor', {
    ...basic,
    size: 'medium',
    creatureType: 'humanoid',
    cr: 16,
    xp: 15000,
    abilities: abilities(22, 16, 20, 18, 18, 22),
    ac: { value: 20 },
    hp: { max: 268 },
    speed: { ft: 35 },
    proficiencies: saves('str', 'dex', 'con', 'int', 'wis', 'cha'),
    features: ['auraOfProtection', 'eclipseMantleImperial'],
    resources: pools(3, 0, 0, 3, 0, 2, 0, 0, 1),
    actions: [
      'eclipseFlurry',
      'eclipseGreatsword',
      'eclipseWave',
      'shadowDash',
      'destructiveWave',
      'antimagicField',
      'powerWordStun',
      'sunburst',
      ...common,
    ],
    reactions: ['opportunityAttack', 'counterspell'],
    conditionImmunities: ['charmed', 'frightened'],
    modelKey: 'proc:imperialEclipseEmperor',
    portrait: 'imperial-emperor',
  }),
  A.creature('stormTempestGiant', {
    ...basic,
    size: 'huge',
    creatureType: 'giant',
    cr: 13,
    xp: 10000,
    abilities: abilities(29, 14, 20, 16, 18, 18),
    ac: { value: 17 },
    hp: { max: 230 },
    speed: { ft: 50 },
    proficiencies: saves('str', 'con', 'wis', 'cha'),
    immunities: ['lightning', 'thunder'],
    features: ['tempestWard'],
    resources: pools(2, 0, 0, 0, 0, 0, 1, 1),
    actions: [
      'tempestFlurry',
      'tempestGreatsword',
      'lightningStrike',
      'thunderclapWave',
      'chainLightning',
      'reverseGravity',
      'whirlwind',
      ...common,
    ],
    conditionImmunities: ['frightened'],
    modelKey: 'proc:stormTempestGiant',
    portrait: 'storm-giant',
  }),
  A.creature('vampireDreadLord', {
    ...basic,
    size: 'medium',
    creatureType: 'undead',
    cr: 13,
    xp: 10000,
    abilities: abilities(18, 20, 18, 17, 15, 20),
    ac: { value: 17 },
    hp: { max: 195 },
    speed: { ft: 40 },
    proficiencies: saves('dex', 'wis', 'cha'),
    features: ['vampireRegeneration'],
    resources: pools(3, 2, 0, 0, 0, 1, 0, 1),
    actions: [
      'vampireCombo',
      'dreadClaw',
      'vampireBite',
      'shadowDash',
      'dominatePerson',
      'fogCloud',
      'fingerOfDeath',
      'forcecage',
      ...common,
    ],
    modelKey: 'proc:vampireDreadLord',
    portrait: 'vampire-lord',
  }),
  A.creature('starspawnBeholder', {
    ...basic,
    reactions: [],
    size: 'large',
    creatureType: 'aberration',
    cr: 14,
    xp: 11500,
    abilities: abilities(10, 14, 18, 18, 16, 17),
    ac: { value: 18 },
    hp: { max: 210 },
    speed: { ft: 0 },
    proficiencies: saves('int', 'wis', 'cha'),
    spellcasting: { ability: 'int' },
    conditionImmunities: ['prone'],
    features: ['astralHover', 'antimagicCone'],
    resources: pools(3, 0, 0, 0, 0, 0, 0, 1),
    actions: [
      ...apexActions.filter((a) => a.id.startsWith('eyeRay')).map((a) => a.id),
      'antimagicConeSweep',
      'prismaticSpray',
      'crownOfStars',
      ...common,
    ],
    modelKey: 'proc:starspawnBeholder',
    portrait: 'astral-eye-tyrant',
  }),
  A.creature('adultCrimsonDragon', {
    ...basic,
    size: 'huge',
    creatureType: 'dragon',
    cr: 14,
    xp: 11500,
    abilities: abilities(25, 10, 23, 16, 13, 20),
    ac: { value: 19 },
    hp: { max: 243 },
    speed: { ft: 40 },
    proficiencies: saves('dex', 'con', 'wis', 'cha'),
    senses: [{ sense: 'truesight', range: { ft: 60 } }],
    immunities: ['fire'],
    features: ['crimsonAirborne'],
    resources: pools(3, 0, 3, 0, 0, 0, 0, 1),
    actions: [
      'crimsonRendCombo',
      'crimsonRend',
      'crimsonFireBreath',
      'frightfulPresence',
      'crimsonWingAttack',
      'scorchingRay',
      'fireStorm',
      'divineWord',
      ...common,
    ],
    conditionImmunities: ['frightened'],
    modelKey: 'proc:adultCrimsonDragon',
    portrait: 'crimson-dragon',
  }),
];
