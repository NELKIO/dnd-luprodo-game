import type { Ability, ActionDef, AuraDef, Condition, CreatureTemplate, DamageType, Effect } from '@luprodo/rules';
import { abilities, authoring, ORIGINAL } from '../../src/pack';

const A = authoring('original', ORIGINAL);
const enemy = { p: 'relation', a: 'self', b: 'target', is: 'enemy' } as const;
const target = (m: number) => ({ type: 'creature', range: { m }, filter: enemy }) as const;
const burst = (m: number) => ({ type: 'area', origin: 'self', shape: 'sphere', size: { m }, filter: enemy }) as const;
const damage = (type: DamageType, dice: string): Effect => ({ e: 'damage', type, amount: { dice } });
const push = (m: number): Effect => ({ e: 'move', kind: 'push', who: 'target', from: 'self', d: { m } });
const control = (status: string): Effect => ({
  e: 'applyStatus',
  status,
  duration: { until: 'endOfTurn', which: 'next', whose: 'target' },
});
const attack = { economy: 'action', tags: ['attack', 'harmful'] } satisfies Partial<ActionDef>;
const harmful = { economy: 'action', tags: ['harmful'] } satisfies Partial<ActionDef>;
function strike(id: string, icon: string, reach: number, ...onHit: Effect[]) {
  return A.action(id, {
    ...attack,
    icon,
    targeting: target(reach),
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit },
  });
}
function combo(id: string, icon: string, reach: number, ...hits: string[]) {
  return A.action(id, {
    ...attack,
    icon,
    targeting: target(reach),
    resolution: { kind: 'auto' },
    outcomes: { always: hits.map((withId) => ({ e: 'attack', with: withId, target: 'target' })) },
  });
}
function step(id: string, icon: string) {
  return A.action(id, {
    icon,
    economy: 'bonus',
    tags: ['movement'],
    targeting: target(12),
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'move', kind: 'teleport', who: 'self', from: 'target', d: { m: 12 } }] },
  });
}
function blast(
  id: string,
  icon: string,
  ability: Ability,
  dc: number,
  targeting: ActionDef['targeting'],
  ...onSaveFail: Effect[]
) {
  return A.action(id, {
    ...harmful,
    icon,
    limits: { recharge: [5, 6] },
    targeting,
    resolution: { kind: 'save', ability, dc },
    outcomes: { onSaveFail, onSaveSuccess: 'half' },
  });
}
const distantSphere = { type: 'area', origin: 'point', range: { m: 36 }, shape: 'sphere', size: { m: 6 } } as const;
const wingCost = 2;
export const mythicActions = [
  strike('starThrust', 'radiant-lance', 4.5, damage('piercing', '2d10+8'), damage('radiant', '2d8')),
  combo('starLance', 'twin-lances', 4.5, 'starThrust', 'starThrust'),
  blast(
    'constellationNova',
    'searing-burst',
    'con',
    19,
    distantSphere,
    damage('radiant', '6d8'),
    damage('force', '4d8'),
  ),
  step('astralStep', 'epic-teleport'),
  A.action('blindingFlash', {
    ...harmful,
    icon: 'sunburst',
    targeting: burst(4.5),
    resolution: { kind: 'save', ability: 'con', dc: 18 },
    outcomes: { onSaveFail: [damage('radiant', '3d6'), control('blinded')] },
  }),
  strike('hellfireMace', 'titan-slam', 3, damage('bludgeoning', '2d8+8'), damage('fire', '2d6')),
  strike('infernalClaw', 'dread-claw', 3, damage('slashing', '2d8+8'), damage('poison', '3d6')),
  strike('whipTail', 'balor-whip', 4.5, damage('piercing', '2d10+8'), push(3)),
  // Only the final hit displaces the target.
  combo('sovereignMultiattack', 'infernal-flurry', 3, 'hellfireMace', 'infernalClaw', 'whipTail'),
  blast('abyssalFirestorm', 'fire-storm', 'dex', 20, distantSphere, damage('fire', '14d6')),
  step('infernalStep', 'shadow-dash'),
  A.action('commandFear', {
    ...harmful,
    icon: 'eye-ray-fear',
    targeting: target(18),
    resolution: { kind: 'save', ability: 'wis', dc: 19 },
    outcomes: { onSaveFail: [control('frightened')] },
  }),

  A.action('phylacteryDrain', {
    ...attack,
    icon: 'vampire-bite',
    targeting: target(36),
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [damage('necrotic', '8d8')] },
  }),
  A.action('eclipseCantrip', {
    economy: 'action',
    tags: ['spell', 'cantrip', 'attack', 'harmful'],
    icon: 'lich-bolt',
    targeting: target(36),
    spell: { level: 0, school: 'necromancy', components: ['S'], duration: 'instant' },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [damage('cold', '3d8')] },
  }),
  A.action('paralyzingTouch', {
    ...attack,
    icon: 'lich-touch',
    targeting: target(1.5),
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [
        damage('cold', '3d6'),
        { e: 'save', who: 'target', ability: 'con', dc: 18, onFail: [control('paralyzed')] },
      ],
    },
  }),

  strike('wyrmBite', 'crimson-rend', 4.5, damage('piercing', '2d12+10'), damage('fire', '3d6')),
  strike('wyrmClaw', 'dread-claw', 4.5, damage('slashing', '2d8+10')),
  combo('wyrmMultiattack', 'crimson-rend-combo', 4.5, 'wyrmBite', 'wyrmClaw', 'wyrmClaw'),
  blast(
    'cataclysmBreath',
    'crimson-fire-breath',
    'dex',
    21,
    { type: 'area', origin: 'self', shape: 'cone', size: { m: 18 } },
    damage('fire', '16d6'),
  ),
  A.action('magmaBomb', {
    ...harmful,
    icon: 'hurl-flame',
    targeting: target(36),
    resolution: { kind: 'save', ability: 'dex', dc: 19 },
    outcomes: { onSaveFail: [damage('bludgeoning', '4d8'), damage('fire', '4d6')], onSaveSuccess: 'half' },
  }),
  A.action('wingTempest', {
    ...harmful,
    icon: 'crimson-wing-attack',
    costs: [{ res: 'legendaryActions', amount: wingCost }],
    targeting: burst(4.5),
    resolution: { kind: 'save', ability: 'dex', dc: 20 },
    outcomes: {
      onSaveFail: [
        damage('bludgeoning', '2d6+10'),
        push(3),
        { e: 'applyStatus', status: 'prone', duration: 'permanent' },
      ],
    },
  }),
  {
    ...strike('tailSweep', 'tail-push', 6, damage('bludgeoning', '2d8+10')),
    costs: [{ res: 'legendaryActions', amount: 1 }],
  },
];

// A single end-of-turn branch per enemy: no allied windows or focus fire against the lowest-HP hero.
// Aura.when sees the recipient as self; effects see the boss as self.
const near = (m: number): Condition => ({ p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { m } });
const charges = (atLeast: number): Condition => ({ p: 'resource', who: 'self', res: 'legendaryActions', atLeast });
function choose(cond: Condition, yes: Effect[], no: Effect[]): Effect[] {
  // biome-ignore lint/suspicious/noThenProperty: effect branch
  return [{ e: 'if', cond, then: yes, else: no }];
}
function spend(action: string, cost = 1): Effect[] {
  return [{ e: 'useAction', action, free: true, target: 'target', legendaryCost: cost }];
}
export function legendary(m: number, onTurnEnd: Effect[]): AuraDef {
  return {
    radius: { m },
    affects: 'enemies',
    when: {
      all: [
        // The first initiative pass must not grant two full pools before round two.
        { not: { p: 'hasStatus', who: 'source', status: 'notYetActed' } },
        { p: 'hp', who: 'target', cmp: '>', value: 0 },
        { p: 'resource', who: 'source', res: 'legendaryActions', atLeast: 1 },
        { not: { p: 'hasCondition', who: 'source', condition: 'charmed' } },
        { p: 'canSee', who: 'source', target: 'target' },
      ],
    },
    onTurnEnd,
  };
}
export const mythicFeatures = [
  A.feature('stellarMantle', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['radiant', 'force'], level: 'resist' }],
    aura: legendary(
      12,
      choose(near(4.5), choose(charges(3), spend('blindingFlash', 2), spend('starThrust')), spend('astralStep')),
    ),
  }),
  A.feature('infernalDecree', {
    origin: 'monster',
    aura: legendary(
      18,
      choose(near(3), spend('hellfireMace'), choose(near(12), spend('infernalStep'), spend('commandFear'))),
    ),
  }),
  A.feature('eclipsePhylactery', {
    origin: 'monster',
    // One shared ninth-circle slot, sealed until the first turn ends. No opening execution.
    triggers: [
      {
        on: 'turnEnd',
        as: 'actor',
        limit: { per: 'combat', count: 1 },
        do: [{ e: 'resource', res: 'spellSlot', level: 9, delta: 1 }],
      },
      {
        on: 'damageDealt',
        as: 'actor',
        if: { p: 'action', id: 'phylacteryDrain' },
        do: [{ e: 'heal', to: 'self', amount: 18 }],
      },
    ],
    aura: legendary(
      36,
      choose(
        charges(2),
        choose(
          near(1.5),
          spend('paralyzingTouch', 2),
          choose(near(6), spend('disruptLife', 2), spend('eclipseCantrip')),
        ),
        spend('eclipseCantrip'),
      ),
    ),
  }),
  A.feature('calderaWings', {
    origin: 'monster',
    aura: legendary(
      18,
      choose(
        near(6),
        choose({ all: [near(4.5), charges(wingCost)] }, spend('wingTempest', wingCost), spend('tailSweep')),
        choose(charges(2), spend('magmaBomb', 2), []),
      ),
    ),
  }),
];

const common = ['dash', 'disengage', 'escapeGrapple', 'escapeRestraint', 'search'];
const monster = {
  kind: 'monster',
  reactions: ['opportunityAttack'],
  spellcasting: { ability: 'cha' },
} satisfies Partial<CreatureTemplate>;
const saves = (...saves: Ability[]) => ({ saves, skills: { perception: 1 as const }, armor: [], weapons: [] });
const pools = () => ({ legendaryActions: { current: 3, max: 3 }, legendaryResistance: { current: 3, max: 3 } });
function slots(...byLevel: number[]) {
  const max = byLevel.reduce((sum, n) => sum + n, 0);
  return { current: max, max, byLevel };
}
const lichSlots = slots(3, 0, 3, 2, 0, 2, 1, 0, 1);
export const mythicCreatures = [
  A.creature('astralStarTitan', {
    ...monster,
    size: 'huge',
    creatureType: 'giant',
    cr: 17,
    xp: 18000,
    abilities: abilities(26, 16, 24, 18, 20, 20),
    ac: { value: 20 },
    hp: { max: 285 },
    speed: { m: 15 },
    proficiencies: saves('str', 'con', 'wis', 'cha'),
    senses: [{ sense: 'blindsight', range: { m: 18 } }],
    conditionImmunities: ['charmed', 'frightened', 'exhaustion'],
    features: ['stellarMantle'],
    resources: { ...pools(), spellSlot: slots(0, 3, 0, 0, 0, 2, 0, 1) },
    actions: [
      'starLance',
      'starThrust',
      'constellationNova',
      'chainLightning',
      'sunburst',
      'mistyStep',
      'astralStep',
      'blindingFlash',
      ...common,
    ],
    modelKey: 'astralStarTitan',
    portrait: 'astralStarTitan',
  }),
  A.creature('pitFiendSovereign', {
    ...monster,
    size: 'large',
    creatureType: 'fiend',
    cr: 18,
    xp: 20000,
    abilities: abilities(27, 16, 25, 19, 18, 22),
    ac: { value: 20 },
    hp: { max: 310 },
    speed: { m: 12 },
    proficiencies: saves('dex', 'con', 'wis', 'cha'),
    immunities: ['fire', 'poison'],
    conditionImmunities: ['poisoned', 'frightened'],
    features: ['magicResistance', 'wingedFlight', 'infernalDecree'],
    resources: { ...pools(), spellSlot: slots(0, 0, 3, 0, 2) },
    actions: [
      'sovereignMultiattack',
      'hellfireMace',
      'infernalClaw',
      'whipTail',
      'abyssalFirestorm',
      'holdMonster',
      'fireball',
      'infernalStep',
      'commandFear',
      ...common,
    ],
    modelKey: 'pitFiendSovereign',
    portrait: 'pitFiendSovereign',
  }),
  A.creature('eclipseArchlich', {
    ...monster,
    size: 'medium',
    creatureType: 'undead',
    cr: 19,
    xp: 22000,
    abilities: abilities(12, 16, 20, 20, 18, 19),
    ac: { value: 19 },
    hp: { max: 270 },
    speed: { m: 9 },
    proficiencies: saves('con', 'int', 'wis'),
    senses: [{ sense: 'truesight', range: { m: 36 } }],
    immunities: ['poison', 'necrotic'],
    conditionImmunities: ['charmed', 'exhaustion', 'frightened', 'paralyzed', 'poisoned'],
    features: ['eclipsePhylactery'],
    spellcasting: { ability: 'int' },
    resources: {
      ...pools(),
      spellSlot: {
        ...lichSlots,
        current: lichSlots.max - 1,
        byLevelMax: lichSlots.byLevel,
        byLevel: [...lichSlots.byLevel.slice(0, 8), 0],
      },
    },
    actions: [
      'phylacteryDrain',
      'powerWordKill',
      'psychicScream',
      'fingerOfDeath',
      'disintegrate',
      'globeOfInvulnerability',
      'dimensionDoor',
      'eclipseCantrip',
      'paralyzingTouch',
      'disruptLife',
      ...common,
    ],
    reactions: ['shield', 'counterspell', 'opportunityAttack'],
    modelKey: 'eclipseArchlich',
    portrait: 'eclipseArchlich',
  }),
  A.creature('ancientMagmaWyrm', {
    kind: 'monster',
    size: 'huge',
    creatureType: 'dragon',
    cr: 20,
    xp: 25000,
    abilities: abilities(30, 12, 27, 18, 17, 22),
    ac: { value: 21 },
    hp: { max: 365 },
    speed: { m: 12 },
    proficiencies: saves('dex', 'con', 'wis', 'cha'),
    senses: [{ sense: 'blindsight', range: { m: 18 } }],
    immunities: ['fire'],
    conditionImmunities: ['frightened'],
    features: ['crimsonAirborne', 'calderaWings'],
    resources: pools(),
    actions: [
      'wyrmMultiattack',
      'wyrmBite',
      'wyrmClaw',
      'cataclysmBreath',
      'magmaBomb',
      'wingTempest',
      'tailSweep',
      ...common,
    ],
    reactions: ['opportunityAttack'],
    modelKey: 'ancientMagmaWyrm',
    portrait: 'ancientMagmaWyrm',
  }),
];
