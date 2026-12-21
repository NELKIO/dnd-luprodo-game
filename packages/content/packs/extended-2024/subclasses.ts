import type {
  Ability,
  ActionDef,
  ClassLevel,
  Condition,
  DamageType,
  DurationSpec,
  Effect,
  FeatureDef,
  Grant,
  Modifier,
  ReactionDef,
  RollSelector,
  StatusDef,
  SubclassDef,
  Subject,
  Targeting,
  Trigger,
  ValueExpr,
} from '@luprodo/rules';
import { abilities, authoring, XPHB } from '../../src/pack';

const A = authoring('extended-2024', XPHB);
const once = { per: 'turn', count: 1 } as const;
const turn: DurationSpec = { until: 'endOfTurn', whose: 'self', which: 'current' };
const next: DurationSpec = { until: 'startOfTurn', whose: 'self', which: 'next' };
const minute = { minutes: 1 };
const ten = { minutes: 10 };
const pb: ValueExpr = { pb: 'self' };
const die = (dice: string): ValueExpr => ({ dice });
const mod = (abilityMod: Ability): ValueExpr => ({ abilityMod });
const level = (id: string): ValueExpr => ({ level: { class: id } });
const sum = (...values: ValueExpr[]): ValueExpr => ({ sum: values });
const uses = (ability: Ability): ValueExpr => ({ max: [1, mod(ability)] });
const cost = (res: string, amount = 1) => ({ res, amount });
const stat = (status: string, who: Subject = 'self'): Condition => ({ p: 'hasStatus', who, status });
const relation = (b: Subject, is: 'self' | 'ally' | 'enemy'): Condition => ({ p: 'relation', a: 'self', b, is });
const near = (b: Subject, ft: number): Condition => ({ p: 'distance', a: 'self', b, cmp: '<=', d: { ft } });
const friend = (b: Subject): Condition => ({ any: [relation(b, 'self'), relation(b, 'ally')] });
const ally = relation('target', 'ally');
const friendly = friend('target');
const enemy = relation('target', 'enemy');
const rage = stat('rage');
const attack: Condition = { p: 'attack', via: 'weapon' };
const leveled: Condition = { p: 'action', isSpell: true, spellLevelMin: 1 };
const action = (id: string): Condition => ({ p: 'action', id });
const self = { type: 'self' } as const;
const point = (ft: number): Targeting => ({ type: 'point', range: { ft } });
const creature = (ft: number, filter?: Condition): Targeting => ({
  type: 'creature',
  range: { ft },
  ...(filter ? { filter } : {}),
});
const area = (ft: number, filter: Condition = enemy): Targeting => ({
  type: 'area',
  shape: 'emanation',
  size: { ft },
  origin: 'self',
  filter,
});
const auto = { kind: 'auto' } as const;
const save = (ability: Ability) => ({ kind: 'save', ability, dc: { spellSave: 'self' } }) as const;
const apply = (status: string, duration: DurationSpec, to: Subject = 'self'): Effect => ({
  e: 'applyStatus',
  status,
  duration,
  to,
});
const remove = (status: string): Effect => ({ e: 'removeStatus', status, from: 'self' });
const grant = (action: string, until: DurationSpec = turn, to: Subject = 'self'): Effect => ({
  e: 'grantAction',
  action,
  until,
  uses: 1,
  to,
});
const damage = (type: DamageType | 'weapon', amount: ValueExpr): Effect => ({
  e: 'damage',
  to: 'target',
  type,
  amount,
});
const heal = (amount: ValueExpr, to: Subject = 'target'): Effect => ({ e: 'heal', to, amount });
const temp = (amount: ValueExpr, to: Subject = 'self'): Effect => ({ e: 'tempHp', to, amount });
const branch = (cond: Condition, yes: Effect[], no: Effect[] = []): Effect => ({
  e: 'if',
  cond,
  // biome-ignore lint/suspicious/noThenProperty: Effect branch
  then: yes,
  else: no,
});
const chance = (percent: number, effects: Effect[]): Effect => ({
  e: 'chance',
  percent,
  // biome-ignore lint/suspicious/noThenProperty: Effect branch
  then: effects,
});
const push = (ft: number, kind: 'push' | 'pull' = 'push'): Effect => ({
  e: 'move',
  who: 'target',
  kind,
  d: { ft },
  from: 'self',
});
const by = { roll: 'attack', side: 'by' } as const;
const advantage = (on: RollSelector, when?: Condition): Modifier => ({
  m: 'rollMode',
  mode: 'advantage',
  on,
  ...(when ? { when } : {}),
});
const check = (skill: string): RollSelector => ({ roll: 'check', skill });
const speed = (ft: number): Modifier => ({ m: 'speed', add: { ft } });
const darkvision = (ft: number): Modifier => ({ m: 'sense', sense: 'darkvision', range: { ft } });
const psychicWard: Modifier = { m: 'resistance', level: 'resist', types: ['psychic'] };
const onHit = (condition: Condition, effects: Effect[], res?: string): Trigger => ({
  on: 'attackHit',
  as: 'actor',
  if: condition,
  limit: once,
  do: effects,
  ...(res ? { cost: [cost(res)] } : {}),
});
const after = (id: string, ...effects: Effect[]): Trigger => ({
  on: 'actionResolved',
  as: 'actor',
  if: action(id),
  do: effects,
});
const feature = (id: string, body: Omit<Parameters<typeof A.feature>[1], 'origin'>) =>
  A.feature(id, { origin: 'subclass', ...body });
const passive = (id: string, ...modifiers: Modifier[]) => feature(id, { modifiers });
const active = (id: string, ...actions: string[]) =>
  feature(id, { grants: { actions: actions.length ? actions : [id] } });
const react = (id: string, ...reactions: string[]) =>
  feature(id, { grants: { reactions: reactions.length ? reactions : [id] } });
const pool = (
  id: string,
  max: ValueExpr,
  die?: string | { table: string },
  recharge: 'shortRest' | 'longRest' = 'longRest',
) => A.resource(id, { max, recharge, ...(die ? { die } : {}), ui: { panel: true } });
const resource = (id: string) => {
  const def = subclassResources.find((r) => r.id === id);
  if (!def) throw new Error(`Unknown subclass resource ${id}`);
  return { res: id, max: def.max };
};
const channel = { res: 'channelDivinity', max: 2 };
const wardMax = sum({ mul: [level('wizard'), 2] }, mod('int'));
const psi = sum({ resourceDie: 'psionicDice' }, mod('int'));
const martial: ValueExpr = { table: 'mercyDie', by: { classLevel: 'monk' } };
const inspiration: ValueExpr = { resourceDie: 'bardicInspiration' };
export const subclassTables = [
  ...['ekSlots1', 'atSlots1'].map((id) =>
    A.table(id, [
      { at: 1, value: 0 },
      { at: 3, value: 2 },
      { at: 4, value: 3 },
    ]),
  ),
  A.table('psionicDie', [
    { at: 1, value: '1d6' },
    { at: 5, value: '1d8' },
  ]),
  A.table('mercyDie', [
    { at: 1, value: '1d6' },
    { at: 5, value: '1d8' },
  ]),
];
export const subclassResources = [
  pool('zealotDice', 4, '1d12'),
  pool('wardingFlare', uses('wis')),
  pool('warPriest', uses('wis'), undefined, 'shortRest'),
  pool('starMapBolts', pb),
  pool('psionicDice', { mul: [pb, 2] }, { table: 'psionicDie' }),
  pool('primalBond', 1),
  pool('dreadfulStrikes', pb),
  pool('restoreBalance', pb),
  pool('tidesOfChaos', 1),
  pool('feySteps', uses('cha')),
  pool('healingLightDice', sum(level('warlock'), 1), '1d6'),
  pool('arcaneWard', wardMax),
  pool('portentDice', 2),
];
export const subclassLists = [
  A.list('ekCantrips', ['fireBolt', 'rayOfFrost', 'shockingGrasp', 'trueStrike', 'bladeWard']),
  A.list('ekSpells', ['shield', 'magicMissile', 'burningHands', 'chromaticOrb', 'mageArmor', 'thunderwave']),
  A.list('atCantrips', ['minorIllusion', 'mindSliver', 'fireBolt', 'rayOfFrost', 'trueStrike']),
  A.list('atSpells', ['sleep', 'disguiseSelf', 'hideousLaughter', 'charmPerson', 'fogCloud', 'colorSpray', 'shield']),
];
const thirdCasters = { ek: 'fighter', at: 'rogue' } as const;
function thirdCaster(id: string, key: keyof typeof thirdCasters): SubclassDef {
  const classId = thirdCasters[key];
  const grants: Grant[] = [{ feature: `${key}Spellcasting` }];
  if (key === 'ek') grants.push({ feature: 'warBond' });
  return A.subclass(id, {
    classId,
    spellcasting: { ability: 'int', progression: 'third', prepared: 'known' },
    levels: [
      {
        level: 3,
        grants,
        choices: [
          { c: 'spells', from: `${key}Cantrips`, count: 2, maxLevel: 0 },
          { c: 'spells', from: `${key}Spells`, count: 3, maxLevel: 1 },
        ],
      },
      { level: 4, choices: [{ c: 'spells', from: `${key}Spells`, count: 1, maxLevel: 1 }] },
    ],
  });
}
function path(classId: string, id: string, features: string[], later: string[] = []): SubclassDef {
  const levels: ClassLevel[] = [{ level: 3, grants: features.map((feature) => ({ feature })) }];
  if (later.length) levels.push({ level: 5, grants: later.map((action) => ({ action })) });
  return A.subclass(id, { classId, levels });
}
export const subclasses: SubclassDef[] = [
  path('barbarian', 'wildHeart', ['rageOfTheWilds']),
  path('barbarian', 'worldTree', ['vitalityOfTheTree']),
  path('barbarian', 'zealot', ['divineFury', 'warriorOfTheGods']),
  path('bard', 'dance', ['dazzlingFootwork']),
  path('bard', 'glamour', ['mantleOfInspiration', 'beguilingMagic']),
  path('bard', 'valor', ['martialTraining', 'combatInspiration']),
  path('cleric', 'lightDomain', ['wardingFlare', 'radianceOfTheDawn', 'lightDomainSpells'], ['fireball', 'daylight']),
  path(
    'cleric',
    'trickeryDomain',
    ['blessingOfTheTrickster', 'invokeDuplicity', 'trickeryDomainSpells'],
    ['hypnoticPattern'],
  ),
  path('cleric', 'warDomain', ['warPriest', 'guidedStrike', 'warDomainSpells'], ['spiritGuardians', 'crusadersMantle']),
  path('druid', 'land', ['landsAid', 'circleOfTheLandSpells'], ['fireball', 'lightningBolt']),
  path('druid', 'sea', ['wrathOfTheSea', 'circleOfTheSeaSpells'], ['lightningBolt', 'sleetStorm']),
  path('druid', 'stars', ['starMap', 'starryForm']),
  path('fighter', 'champion', ['improvedCritical', 'remarkableAthlete']),
  thirdCaster('eldritchKnight', 'ek'),
  path('fighter', 'psiWarrior', ['psionicPower', 'protectiveField', 'psionicStrike']),
  path('monk', 'mercy', ['handOfHealing', 'handOfHarm']),
  path('monk', 'shadow', ['shadowArts']),
  path('monk', 'elements', ['elementalAttunement']),
  path(
    'paladin',
    'oathOfGlory',
    ['inspiringSmite', 'peerlessAthlete', 'oathOfGlorySpells'],
    ['enhanceAbility', 'magicWeapon'],
  ),
  path('paladin', 'oathOfTheAncients', ['naturesWrath', 'oathOfAncientsSpells'], ['moonbeam', 'mistyStep']),
  path('paladin', 'oathOfVengeance', ['vowOfEnmity', 'oathOfVengeanceSpells'], ['holdPerson', 'mistyStep']),
  path('ranger', 'beastMaster', ['primalCompanion']),
  path('ranger', 'feyWanderer', ['dreadfulStrikes', 'otherworldlyGlamour', 'feyWandererSpells'], ['mistyStep']),
  path('ranger', 'gloomStalker', ['dreadAmbusher', 'umbralSight', 'gloomStalkerSpells'], ['mistyStep']),
  thirdCaster('arcaneTrickster', 'at'),
  path('rogue', 'soulknife', ['psionicPowerRogue', 'psychicBlades']),
  path('rogue', 'thief', ['fastHands', 'secondStoryWork']),
  path('sorcerer', 'aberrant', ['psionicSpells', 'telepathicSpeech'], ['hungerOfHadar']),
  path('sorcerer', 'clockwork', ['restoreBalance', 'clockworkSpells'], ['dispelMagic', 'protectionFromEnergy']),
  path('sorcerer', 'wildMagic', ['tidesOfChaos', 'wildMagicSurge']),
  path('warlock', 'archfey', ['stepsOfTheFey', 'archfeySpells'], ['blink']),
  path('warlock', 'celestial', ['healingLight', 'celestialSpells'], ['revivify', 'daylight']),
  path('warlock', 'greatOldOne', ['awakenedMind', 'psychicSpells'], ['hungerOfHadar', 'bestowCurse']),
  A.subclass('abjurer', {
    classId: 'wizard',
    levels: [
      { level: 3, grants: [{ feature: 'arcaneWard' }, { feature: 'abjurationSavant' }] },
      { level: 5, grants: [{ action: 'dispelMagic' }, { feature: 'abjurerCounterspell' }] },
    ],
  }),
  path('wizard', 'diviner', ['portent', 'divinationSavant']),
  path('wizard', 'illusionist', ['improvedIllusions', 'illusionSavant'], ['hypnoticPattern']),
];

// Four equally likely outcomes after the surge check. The transient marker prevents a second result.
const surgeResult = (effect: Effect) => [effect, apply('surgeSpent', turn)];
const surge: Effect[] = [
  chance(50, [
    chance(50, surgeResult(heal(die('2d6'), 'self'))),
    branch({ not: stat('surgeSpent') }, surgeResult(temp(10))),
  ]),
  branch({ not: stat('surgeSpent') }, [
    chance(50, surgeResult({ e: 'useAction', action: 'surgeWave', free: true })),
    branch({ not: stat('surgeSpent') }, [grant('surgeBlink')]),
  ]),
  remove('surgeSpent'),
];
const abjurations: Condition = {
  any: [
    'mageArmor',
    'dispelMagic',
    'protectionFromEvilAndGood',
    'protectionFromEnergy',
    'aid',
    'lesserRestoration',
    'sanctuary',
    'cureWounds',
    'healingWord',
    'revivify',
  ].map(action),
};
const hasDarkvision: Condition = {
  any: ['darkvision', 'darkvisionSuperior'].map((feature) => ({ p: 'hasFeature', who: 'self', feature })),
};
export const subclassFeatures: FeatureDef[] = [
  active('rageOfTheWilds'),
  feature('vitalityOfTheTree', {
    grants: { actions: ['branchesOfTheTree'] },
    triggers: [after('rage', temp(level('barbarian')))],
  }),
  feature('divineFury', {
    triggers: [
      onHit({ all: [rage, { p: 'attack', kind: 'melee' }] }, [
        damage('radiant', sum(die('1d6'), { half: level('barbarian') })),
      ]),
    ],
  }),
  feature('warriorOfTheGods', { grants: { actions: ['zealotHeal'], resources: [resource('zealotDice')] } }),
  feature('dazzlingFootwork', {
    modifiers: [
      {
        m: 'ac',
        formula: { base: 10, abilities: ['dex', 'cha'] },
        when: {
          all: [
            { p: 'armor', who: 'self', is: 'none' },
            { p: 'wielding', who: 'self', shield: false },
          ],
        },
      },
    ],
    triggers: [after('bardicInspiration', grant('agileStrikes'))],
  }),
  active('mantleOfInspiration'),
  active('beguilingMagic', 'charmPerson', 'mirrorImage'),
  passive('martialTraining', { m: 'proficiency', in: ['medium', 'shield', 'martial'] }),
  feature('combatInspiration', { triggers: [after('bardicInspiration', apply('valorDie', ten, 'target'))] }),
  feature('wardingFlare', { grants: { reactions: ['wardingFlare'], resources: [resource('wardingFlare')] } }),
  active('radianceOfTheDawn'),
  active('lightDomainSpells', 'burningHands', 'faerieFire', 'scorchingRay', 'seeInvisibility'),
  active('blessingOfTheTrickster'),
  active('invokeDuplicity'),
  active('trickeryDomainSpells', 'charmPerson', 'disguiseSelf', 'mirrorImage', 'passWithoutTrace'),
  feature('warPriest', { grants: { actions: ['warPriest'], resources: [resource('warPriest')] } }),
  react('guidedStrike'),
  active('warDomainSpells', 'guidingBolt', 'shieldOfFaith', 'magicWeapon', 'spiritualWeapon'),
  active('landsAid'),
  active('circleOfTheLandSpells', 'burningHands', 'mistyStep', 'web'),
  active('wrathOfTheSea', 'wrathOfTheSea', 'seaPulse'),
  active('circleOfTheSeaSpells', 'fogCloud', 'thunderwave', 'gustOfWind', 'shatter'),
  feature('starMap', {
    grants: { actions: ['guidance', 'guidingBolt', 'starMapBolt'], resources: [resource('starMapBolts')] },
  }),
  active('starryForm', 'starryForm', 'archerBolt'),
  passive('improvedCritical', { m: 'critRange', min: 19, when: attack }),
  feature('remarkableAthlete', {
    modifiers: [advantage({ roll: 'initiative' }), advantage(check('athletics'))],
    triggers: [onHit({ p: 'outcome', is: 'crit' }, [grant('athleteShift')])],
  }),
  ...Object.entries(thirdCasters).map(([key, classLevel]) =>
    passive(`${key}Spellcasting`, {
      m: 'resourceMax',
      res: 'spellSlot',
      level: 1,
      add: { table: `${key}Slots1`, by: { classLevel } },
    }),
  ),
  passive(
    'warBond',
    { m: 'conditionImmunity', conditions: ['sapped'] },
    advantage({ roll: 'save', ability: 'str' }, { p: 'wielding', who: 'self', hand: 'main' }),
  ),
  feature('psionicPower', { grants: { resources: [resource('psionicDice')] } }),
  react('protectiveField', 'protectiveField', 'personalField'),
  feature('psionicStrike', { triggers: [onHit(attack, [damage('force', psi)], 'psionicDice')] }),
  active('handOfHealing'),
  feature('handOfHarm', {
    triggers: [
      onHit(
        { p: 'attack', via: 'unarmed' },
        [damage('necrotic', sum(martial, mod('wis'))), apply('poisoned', next, 'target')],
        'focus',
      ),
    ],
  }),
  feature('shadowArts', {
    grants: { actions: ['minorIllusion', 'shadowDarkness'] },
    modifiers: [
      darkvision(120),
      advantage(check('stealth'), {
        any: [
          { p: 'inHazard', who: 'self', hazard: 'darkness' },
          { p: 'hasTag', who: 'self', tag: 'dimLight' },
          { p: 'hasTag', who: 'self', tag: 'darkness' },
        ],
      }),
    ],
  }),
  active('elementalAttunement', 'elementalAttunement', 'elementalStrike'),
  ...['inspiringSmite', 'naturesWrath', 'vowOfEnmity'].map((id) =>
    feature(id, { grants: { actions: [id], resources: [channel] } }),
  ),
  active('peerlessAthlete'),
  active('oathOfGlorySpells', 'guidingBolt', 'heroism'),
  active('oathOfAncientsSpells', 'ensnaringStrike'),
  active('oathOfVengeanceSpells', 'bane', 'huntersMark'),
  feature('primalCompanion', { grants: { actions: ['summonPrimalBeast'], resources: [resource('primalBond')] } }),
  feature('dreadfulStrikes', { triggers: [onHit(attack, [damage('psychic', die('1d4'))])] }),
  passive('otherworldlyGlamour', { m: 'rollBonus', on: { roll: 'check', ability: 'cha' }, value: mod('wis') }),
  active('feyWandererSpells', 'charmPerson'),
  feature('dreadAmbusher', {
    modifiers: [{ m: 'rollBonus', on: { roll: 'initiative' }, value: mod('wis') }, speed(10)],
    grants: { resources: [resource('dreadfulStrikes')], actions: ['dreadfulStrike'] },
  }),
  passive('umbralSight', darkvision(60), { ...darkvision(90), when: hasDarkvision }, advantage(check('stealth'))),
  active('gloomStalkerSpells', 'disguiseSelf'),
  feature('psionicPowerRogue', { grants: { resources: [resource('psionicDice')], reactions: ['psiBolsteredKnack'] } }),
  feature('psychicBlades', {
    grants: { actions: ['psychicBlades', 'psychicBladeOffhand'] },
    modifiers: [
      {
        m: 'rollBonus',
        on: { ...by, attack: 'melee' },
        value: sum(mod('dex'), { mul: [mod('str'), -1] }),
        when: {
          all: [
            { any: [action('psychicBlades'), action('psychicBladeOffhand')] },
            { not: { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['finesse'] } } },
          ],
        },
      },
    ],
  }),
  active('fastHands', 'fastHandsPotion', 'fastHandsHelp', 'fastHandsUtilize'),
  feature('secondStoryWork', {
    modifiers: [speed(5), advantage(check('acrobatics'))],
    grants: { actions: ['agileJump'] },
  }),
  active('psionicSpells', 'mindSliver', 'dissonantWhispers', 'calmEmotions'),
  passive('telepathicSpeech', psychicWard, {
    m: 'damageBonus',
    on: { attack: 'spell' },
    value: die('1d4'),
    type: 'psychic',
    when: { p: 'action', tag: 'cantrip' },
  }),
  feature('restoreBalance', { grants: { reactions: ['restoreBalance'], resources: [resource('restoreBalance')] } }),
  active('clockworkSpells', 'aid', 'protectionFromEvilAndGood', 'lesserRestoration'),
  feature('tidesOfChaos', { grants: { actions: ['tidesOfChaos'], resources: [resource('tidesOfChaos')] } }),
  feature('wildMagicSurge', {
    triggers: [{ on: 'actionResolved', as: 'actor', if: leveled, do: [chance(25, surge)] }],
  }),
  feature('stepsOfTheFey', { grants: { actions: ['feyStep'], resources: [resource('feySteps')] } }),
  active('archfeySpells', 'faerieFire', 'sleep', 'calmEmotions', 'mistyStep'),
  feature('healingLight', { grants: { actions: ['healingLight'], resources: [resource('healingLightDice')] } }),
  active('celestialSpells', 'sacredFlame', 'cureWounds', 'guidingBolt', 'aid', 'lesserRestoration'),
  passive('awakenedMind', psychicWard, advantage({ roll: 'save', ability: 'int' })),
  active('psychicSpells', 'dissonantWhispers', 'hideousLaughter', 'calmEmotions'),
  feature('arcaneWard', {
    grants: { actions: ['activateArcaneWard'], resources: [resource('arcaneWard')] },
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: abjurations,
        // actionResolved carries the action ID, not a ValueContext slot level.
        do: [
          branch(
            { p: 'action', spellLevelMin: 3 },
            [{ e: 'resource', res: 'arcaneWard', delta: 6 }],
            [
              branch(
                { p: 'action', spellLevelMin: 2 },
                [{ e: 'resource', res: 'arcaneWard', delta: 4 }],
                [{ e: 'resource', res: 'arcaneWard', delta: 2 }],
              ),
            ],
          ),
        ],
      },
    ],
  }),
  feature('abjurationSavant', { grants: { actions: ['mageArmor'], reactions: ['shield'] } }),
  react('abjurerCounterspell', 'counterspell'),
  feature('portent', {
    grants: {
      resources: [resource('portentDice')],
      reactions: ['portentBoon', 'portentDoom', 'personalPortent', 'portentResistance'],
    },
  }),
  active('divinationSavant', 'seeInvisibility'),
  active('improvedIllusions', 'minorIllusion', 'swiftIllusion', 'phantomDecoy'),
  active('illusionSavant', 'disguiseSelf', 'mirrorImage', 'blur'),
];

export const subclassCreatures = [
  A.creature('primalBeastLand', {
    kind: 'monster',
    creatureType: 'beast',
    size: 'medium',
    tags: ['summon'],
    speed: { ft: 40 },
    abilities: abilities(14, 14, 15, 8, 14, 11),
    ac: { value: 15 },
    cr: 0,
    hp: { max: 20 },
    proficiencies: { saves: [], skills: { perception: 1, athletics: 1, stealth: 1 }, weapons: [], armor: [] },
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    actions: ['beastMaul', 'beastCharge', 'dash', 'disengage', 'help', 'escapeGrapple'],
    modelKey: 'wolf',
    portrait: 'wolf',
  }),
];

export const subclassStatuses: StatusDef[] = [
  A.status('wildBear', {
    modifiers: [
      {
        m: 'resistance',
        types: [
          'acid',
          'bludgeoning',
          'cold',
          'fire',
          'force',
          'lightning',
          'necrotic',
          'piercing',
          'poison',
          'radiant',
          'slashing',
          'thunder',
        ],
        level: 'resist',
        when: rage,
      },
    ],
  }),
  A.status('wildEagle', { modifiers: [{ m: 'grant', actions: ['eagleFlight'], when: rage }] }),
  A.status('wildWolf', { modifiers: [{ m: 'grant', reactions: ['wolfPack'], when: rage }] }),
  A.status('packOpening', { modifiers: [advantage(by)], endsOn: [{ event: 'attackRolled', as: 'actor' }] }),
  A.status('valorDie', {
    modifiers: [
      { m: 'damageBonus', on: {}, value: inspiration },
      { m: 'grant', reactions: ['valorDefense'] },
    ],
    triggers: [{ on: 'attackHit', as: 'actor', do: [remove('valorDie')] }],
  }),
  A.status('tricksterBlessing', { modifiers: [advantage(check('stealth'))] }),
  A.status('duplicity', { modifiers: [advantage(by)] }),
  A.status('seaAura', {
    aura: { radius: { ft: 5 }, affects: enemy, apply: 'undertow' },
    modifiers: [{ m: 'grant', actions: ['seaPulse'] }],
  }),
  A.status('undertow', { modifiers: [{ m: 'speed', add: { ft: -5 } }] }),
  A.status('starArcher', { modifiers: [{ m: 'grant', actions: ['archerBolt'] }] }),
  A.status('starChalice', {
    triggers: [{ on: 'healed', as: 'actor', if: leveled, do: [heal(sum(die('1d8'), mod('wis')))], limit: once }],
  }),
  A.status('starDragon', {
    modifiers: [
      advantage({ roll: 'concentration' }),
      advantage({ roll: 'check', ability: 'int' }),
      advantage({ roll: 'check', ability: 'wis' }),
    ],
  }),
  A.status('elementalStance', { modifiers: [{ m: 'grant', actions: ['elementalStrike'] }] }),
  A.status('peerlessAthlete', {
    modifiers: [speed(10), advantage(check('athletics')), advantage(check('acrobatics'))],
  }),
  A.status('enmityMark', {
    modifiers: [
      advantage({ roll: 'attack', side: 'against' }, { p: 'relation', a: 'source', b: 'attacker', is: 'self' }),
    ],
  }),
  A.status('beastMomentum', {
    modifiers: [speed(10)],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: action('beastMaul') }],
  }),
  A.status('psychicFollowUp', {
    modifiers: [{ m: 'grant', actions: ['psychicBladeOffhand'] }],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: action('psychicBladeOffhand') }],
  }),
  A.status('chaosBoon', {
    modifiers: [advantage(by), advantage({ roll: 'save' })],
    endsOn: [
      { event: 'attackRolled', as: 'actor' },
      { event: 'saveRolled', as: 'actor' },
    ],
  }),
  A.status('surgeSpent', { groups: ['magical'], visibility: { portrait: false, log: false } }),
  A.status('tauntingStep', {
    modifiers: [
      {
        m: 'rollMode',
        on: by,
        mode: 'disadvantage',
        when: { not: { p: 'relation', a: 'source', b: 'target', is: 'self' } },
      },
    ],
  }),
];

const bonus = (id: string, targeting: Targeting, effects: Effect[], res?: string, requires?: Condition) =>
  A.action(id, {
    tags: [],
    economy: 'bonus',
    targeting,
    resolution: auto,
    outcomes: { always: effects },
    ...(res ? { costs: [cost(res)] } : {}),
    ...(requires ? { requires } : {}),
  });
const shift = (id: string, ft: number, kind: 'shift' | 'teleport' = 'shift') =>
  A.action(id, {
    tags: ['movement'],
    economy: 'free',
    targeting: point(ft),
    resolution: auto,
    outcomes: { once: [{ e: 'move', kind, who: 'self', d: { ft }, provokes: false }] },
  });
const strike = (id: string, res: string, extra?: Effect) =>
  A.action(id, {
    tags: ['attack', 'harmful'],
    economy: extra ? 'action' : 'bonus',
    costs: [cost(res)],
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [damage('weapon', sum({ weaponDamage: 'main' }, { abilityMod: 'attack' })), ...(extra ? [extra] : [])],
    },
  });
// Variant patches aren't visited for description keys by the compiler. Also materialize each
// mode as a complete action, usable as a standalone hotbar entry with the very same cost.
function modes(base: ActionDef, options: Record<string, Partial<ActionDef>>): ActionDef[] {
  const variants = Object.entries(options).map(([key, patch]) =>
    A.variant(base.id, key, { ...patch, description: A.key('action', `${base.id}.variant.${key}`, 'desc') }),
  );
  return [
    { ...base, variants },
    ...variants.map((v) => ({ ...base, ...v.patch, id: `${base.id}.variant.${v.id}`, name: v.name })),
  ];
}
function form(prefix: 'wild' | 'star', choice: string): Effect[] {
  const forms = prefix === 'wild' ? ['Bear', 'Eagle', 'Wolf'] : ['Archer', 'Chalice', 'Dragon'];
  return [...forms.map((name) => remove(prefix + name)), apply(prefix + choice, prefix === 'wild' ? minute : ten)];
}
const elementHit = (type: DamageType, kind: 'push' | 'pull'): Effect[] => [
  damage(type, sum(martial, { abilityMod: 'attack' })),
  { e: 'save', who: 'target', ability: 'str', dc: { formula: 'focus' }, onFail: [push(10, kind)] },
];
const elements: DamageType[] = ['fire', 'cold', 'lightning', 'acid', 'thunder'];
const elementalModes = Object.fromEntries(
  elements.flatMap((type) =>
    (['push', 'pull'] as const).map((kind) => [
      kind === 'push' ? type : `${type}Pull`,
      { outcomes: { onHit: elementHit(type, kind) } },
    ]),
  ),
);
const feyMove: Effect = { e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } };
const refresh = [feyMove, temp(die('1d10'))];
const blade = (off: boolean, melee = false): Partial<ActionDef> => ({
  resolution: { kind: 'attack', attack: melee ? 'meleeWeapon' : 'rangedWeapon' },
  targeting: creature(melee ? 5 : 60, enemy),
  outcomes: {
    ...(!off ? { once: [apply('psychicFollowUp', turn)] } : {}),
    onHit: [damage('psychic', sum(die(off ? '1d4' : '1d6'), mod('dex')))],
  },
});
function psychicBlade(off: boolean) {
  const id = off ? 'psychicBladeOffhand' : 'psychicBlades';
  return modes(
    A.action(id, {
      tags: ['attack', 'harmful'],
      economy: off ? 'bonus' : 'action',
      ...(off ? { requires: stat('psychicFollowUp') } : {}),
      targeting: creature(60, enemy),
      resolution: { kind: 'attack', attack: 'rangedWeapon' },
      outcomes: { onHit: [damage('psychic', sum(die(off ? '1d4' : '1d6'), mod('dex')))] },
      ...blade(off),
    }),
    { thrown: blade(off), melee: blade(off, true) },
  );
}
// There is no current-resource ValueExpr. Convert the largest available pool once, then stop.
function releaseWard(n: number): Effect {
  const use = [temp(n), { e: 'resource', res: 'arcaneWard', delta: -n } satisfies Effect];
  return n === 1
    ? branch({ p: 'resource', who: 'self', res: 'arcaneWard', atLeast: 1 }, use)
    : branch({ p: 'resource', who: 'self', res: 'arcaneWard', atLeast: n }, use, [releaseWard(n - 1)]);
}
export const subclassActions: ActionDef[] = [
  ...modes(
    A.action('rageOfTheWilds', {
      tags: [],
      economy: 'free',
      targeting: self,
      requires: rage,
      resolution: auto,
      limits: once,
      outcomes: { always: form('wild', 'Bear') },
    }),
    {
      bear: { outcomes: { always: form('wild', 'Bear') } },
      eagle: { outcomes: { always: form('wild', 'Eagle') } },
      wolf: { outcomes: { always: form('wild', 'Wolf') } },
    },
  ),
  bonus('eagleFlight', self, [apply('dashing', turn), apply('disengaged', turn)], undefined, {
    all: [rage, stat('wildEagle')],
  }),
  bonus('branchesOfTheTree', creature(10, ally), [temp(die('2d6'), 'target')], undefined, rage),
  bonus('zealotHeal', self, [heal({ resourceDie: 'zealotDice' }, 'self')], 'zealotDice'),
  A.action('agileStrikes', {
    tags: ['attack', 'harmful'],
    economy: 'free',
    targeting: creature(5, enemy),
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: { onHit: [damage('bludgeoning', sum(inspiration, mod('dex')))] },
  }),
  bonus(
    'mantleOfInspiration',
    { type: 'creature', range: { ft: 60 }, filter: ally, distinct: true, count: uses('cha') },
    [
      temp({ mul: [inspiration, 2] }, 'target'),
      grant('mantleShift', { until: 'endOfTurn', whose: 'target', which: 'next' }, 'target'),
    ],
    'bardicInspiration',
  ),
  shift('mantleShift', 30),
  A.action('radianceOfTheDawn', {
    tags: ['harmful'],
    economy: 'action',
    costs: [cost('channelDivinity')],
    targeting: area(30),
    resolution: save('con'),
    outcomes: {
      once: [{ e: 'hazard', op: 'transform', reaction: 'clear', radius: { ft: 30 } }],
      onSaveFail: [damage('radiant', sum(die('2d10'), level('cleric')))],
      onSaveSuccess: 'half',
    },
  }),
  A.action('blessingOfTheTrickster', {
    tags: [],
    economy: 'action',
    targeting: creature(5, friendly),
    resolution: auto,
    outcomes: { always: [apply('tricksterBlessing', { hours: 1 }, 'target')] },
  }),
  bonus('invokeDuplicity', self, [apply('duplicity', minute)], 'channelDivinity'),
  strike('warPriest', 'warPriest'),
  A.action('landsAid', {
    tags: ['harmful'],
    economy: 'action',
    costs: [cost('wildShape')],
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 60 }, size: { ft: 10 }, filter: enemy },
    resolution: save('con'),
    outcomes: { once: [grant('landsHealing')], onSaveFail: [damage('necrotic', die('2d6'))], onSaveSuccess: 'half' },
  }),
  A.action('landsHealing', {
    tags: [],
    economy: 'free',
    targeting: creature(60, friendly),
    resolution: auto,
    outcomes: { always: [heal(die('2d6'))] },
  }),
  bonus('wrathOfTheSea', self, [apply('seaAura', ten)], 'wildShape'),
  A.action('seaPulse', {
    tags: ['harmful'],
    economy: 'bonus',
    requires: stat('seaAura'),
    targeting: area(5),
    resolution: save('con'),
    outcomes: { onSaveFail: [damage('cold', die('3d6')), push(15), apply('undertow', next, 'target')] },
  }),
  A.action('starMapBolt', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    costs: [cost('starMapBolts')],
    targeting: creature(120, enemy),
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: {
      onHit: [
        damage('radiant', die('4d6')),
        apply('guided', { until: 'endOfTurn', whose: 'self', which: 'next' }, 'target'),
      ],
    },
  }),
  ...modes(bonus('starryForm', self, form('star', 'Archer'), 'wildShape'), {
    archer: { outcomes: { always: form('star', 'Archer') } },
    chalice: { outcomes: { always: form('star', 'Chalice') } },
    dragon: { outcomes: { always: form('star', 'Dragon') } },
  }),
  A.action('archerBolt', {
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    requires: stat('starArcher'),
    targeting: creature(60, enemy),
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [damage('radiant', sum(die('1d8'), mod('wis')))] },
  }),
  shift('athleteShift', 15),
  bonus('handOfHealing', creature(5, friendly), [heal(sum(martial, mod('wis')))], 'focus'),
  A.action('shadowDarkness', {
    tags: [],
    economy: 'bonus',
    costs: [cost('focus')],
    targeting: point(60),
    resolution: auto,
    outcomes: {
      once: [{ e: 'hazard', op: 'create', hazard: 'darkness', at: 'point', radius: { ft: 15 }, duration: ten }],
    },
  }),
  bonus('elementalAttunement', self, [apply('elementalStance', ten)], 'focus'),
  ...modes(
    A.action('elementalStrike', {
      tags: ['attack', 'harmful'],
      economy: 'action',
      requires: stat('elementalStance'),
      targeting: creature(15, enemy),
      resolution: { kind: 'attack', attack: 'unarmed' },
      outcomes: { onHit: elementHit('fire', 'push') },
    }),
    elementalModes,
  ),
  bonus(
    'inspiringSmite',
    creature(30, friendly),
    [temp(sum(die('2d8'), level('paladin')), 'target')],
    'channelDivinity',
  ),
  bonus('peerlessAthlete', self, [apply('peerlessAthlete', { hours: 1 })], 'channelDivinity'),
  A.action('naturesWrath', {
    tags: ['harmful'],
    economy: 'action',
    costs: [cost('channelDivinity')],
    targeting: area(15),
    resolution: save('str'),
    outcomes: { onSaveFail: [apply('restrained', minute, 'target')] },
  }),
  bonus('vowOfEnmity', creature(30, enemy), [apply('enmityMark', minute, 'target')], 'channelDivinity'),
  A.action('summonPrimalBeast', {
    tags: [],
    economy: 'action',
    costs: [cost('primalBond')],
    targeting: point(10),
    resolution: auto,
    outcomes: { once: [{ e: 'summon', controlledBy: 'self', creature: 'primalBeastLand', duration: { hours: 8 } }] },
  }),
  bonus('beastCharge', self, [apply('beastMomentum', turn)]),
  A.action('beastMaul', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: creature(5, enemy),
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        damage('slashing', sum(die('1d8'), 2, pb)),
        branch(stat('beastMomentum'), [
          {
            e: 'save',
            who: 'target',
            ability: 'str',
            dc: { formula: 'weaponMastery' },
            onFail: [apply('prone', 'permanent', 'target')],
          },
        ]),
      ],
    },
  }),
  strike('dreadfulStrike', 'dreadfulStrikes', damage('psychic', die('2d6'))),
  ...psychicBlade(false),
  ...psychicBlade(true),
  A.action('fastHandsPotion', {
    tags: ['item'],
    economy: 'bonus',
    limits: { per: 'longRest', count: 1 },
    targeting: creature(5, friendly),
    resolution: auto,
    outcomes: { always: [heal(sum(die('2d4'), 2))] },
  }),
  bonus('fastHandsHelp', creature(5, { any: [ally, enemy] }), [
    branch(ally, [apply('assisted', next, 'target')], [apply('distracted', next, 'target')]),
  ]),
  A.action('fastHandsUtilize', {
    tags: ['item'],
    economy: 'bonus',
    targeting: creature(5, enemy),
    resolution: { kind: 'abilityCheck', ability: 'dex', skill: 'sleightOfHand', dc: 13 },
    outcomes: { onCheckSuccess: [apply('sapped', next, 'target')] },
  }),
  A.action('agileJump', {
    tags: ['movement'],
    economy: 'free',
    limits: once,
    targeting: self,
    resolution: { kind: 'abilityCheck', ability: 'dex', skill: 'acrobatics', dc: 12 },
    outcomes: { onCheckSuccess: [grant('rooftopLeap')], onCheckFail: [grant('shortLeap')] },
  }),
  ...[20, 10].map((ft) =>
    A.action(ft === 20 ? 'rooftopLeap' : 'shortLeap', {
      tags: ['movement'],
      economy: { movement: { ft } },
      targeting: point(ft),
      resolution: auto,
      outcomes: { once: [{ e: 'move', kind: 'jump', who: 'self', d: { ft } }] },
    }),
  ),
  A.action('tidesOfChaos', {
    tags: [],
    economy: 'free',
    costs: [cost('tidesOfChaos')],
    targeting: self,
    resolution: auto,
    outcomes: { always: [apply('chaosBoon', { untilRest: 'long' })] },
  }),
  A.action('surgeWave', {
    tags: ['harmful'],
    economy: 'free',
    targeting: area(10),
    resolution: auto,
    outcomes: { always: [damage('force', die('2d6'))] },
  }),
  shift('surgeBlink', 30, 'teleport'),
  ...modes(
    A.action('feyStep', {
      tags: ['movement'],
      economy: 'bonus',
      costs: [cost('feySteps')],
      targeting: point(30),
      resolution: auto,
      outcomes: { once: refresh },
    }),
    {
      refreshing: { outcomes: { once: refresh } },
      taunting: { outcomes: { once: [feyMove, { e: 'useAction', action: 'feyTaunt', free: true }] } },
    },
  ),
  A.action('feyTaunt', {
    tags: ['harmful'],
    economy: 'free',
    targeting: area(5),
    resolution: save('wis'),
    outcomes: { onSaveFail: [apply('tauntingStep', next, 'target')] },
  }),
  bonus('healingLight', creature(60, friendly), [heal({ resourceDie: 'healingLightDice' })], 'healingLightDice'),
  bonus('activateArcaneWard', self, [releaseWard(20)], undefined, {
    p: 'resource',
    who: 'self',
    res: 'arcaneWard',
    atLeast: 1,
  }),
  bonus('swiftIllusion', creature(30, enemy), [
    { e: 'useAction', action: 'minorIllusion', free: true, target: 'target' },
  ]),
  bonus('phantomDecoy', creature(60, enemy), [apply('distracted', next, 'target')]),
];

const observer = (ft: number) => ({ observerWithin: { ft }, canSee: true });
const reaction = cost('reaction');
const attackDeclared: Condition = { p: 'action', tag: 'attack' };
const attackMiss: Condition = { p: 'outcome', is: 'miss' };
const hit: Condition = { p: 'outcome', is: 'hit' };
function portent(id: string, boon: boolean, personal: boolean) {
  const roller = (who: Subject) =>
    personal ? relation(who, 'self') : boon ? relation(who, 'ally') : relation(who, 'enemy');
  // A save's roller is the target, not the action's source. Observer windows exclude the source.
  const condition: Condition =
    personal && !boon
      ? { all: [relation('attacker', 'self'), relation('target', 'enemy'), { p: 'outcome', is: 'saveSucceeded' }] }
      : {
          any: [
            { all: [roller('attacker'), boon ? attackMiss : hit] },
            { all: [roller('target'), { p: 'outcome', is: boon ? 'saveFailed' : 'saveSucceeded' }] },
          ],
        };
  return A.reaction(id, {
    window: 'afterRoll',
    scope: personal ? 'self' : observer(60),
    if: condition,
    cost: [cost('portentDice')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', setD20: boon ? 18 : 3 }],
  });
}
export const subclassReactions: ReactionDef[] = [
  A.reaction('valorDefense', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [hit, relation('target', 'self'), stat('valorDie')] },
    cost: [reaction],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { mul: [inspiration, -1] } }, remove('valorDie'), remove('bardicInspiration')],
  }),
  A.reaction('wolfPack', {
    window: 'beforeAction',
    scope: { observerWithin: { ft: 610 } },
    if: { all: [rage, stat('wildWolf'), relation('attacker', 'ally'), attackDeclared, enemy, near('target', 5)] },
    cost: [],
    prompt: 'auto',
    do: [apply('packOpening', turn, 'attacker')],
  }),
  A.reaction('wardingFlare', {
    window: 'beforeAction',
    scope: observer(30),
    if: { all: [relation('attacker', 'enemy'), attackDeclared] },
    cost: [reaction, cost('wardingFlare')],
    prompt: 'ask',
    do: [apply('sapped', { rounds: 1 }, 'attacker')],
  }),
  A.reaction('guidedStrike', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [relation('attacker', 'self'), attackMiss] },
    cost: [cost('channelDivinity')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: 10 }],
  }),
  ...[true, false].map((personal) =>
    A.reaction(personal ? 'personalField' : 'protectiveField', {
      window: 'beforeDamage',
      scope: personal ? 'self' : { observerWithin: { ft: 30 } },
      if: {
        all: [
          personal ? relation('target', 'self') : ally,
          near('target', 30),
          { p: 'canSee', who: 'self', target: 'target' },
        ],
      },
      cost: [reaction, cost('psionicDice')],
      prompt: 'ask',
      do: [{ e: 'modifyWindow', op: 'reduceDamage', amount: psi }],
    }),
  ),
  A.reaction('psiBolsteredKnack', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        relation('attacker', 'self'),
        attackMiss,
        { any: [action('psychicBlades'), action('psychicBladeOffhand')] },
      ],
    },
    cost: [cost('psionicDice')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { resourceDie: 'psionicDice' } }],
  }),
  A.reaction('restoreBalance', {
    window: 'afterRoll',
    scope: observer(60),
    if: {
      all: [
        { p: 'attack' },
        {
          any: [
            { all: [relation('attacker', 'enemy'), { p: 'rollHad', mode: 'advantage' }, hit] },
            { all: [relation('attacker', 'ally'), { p: 'rollHad', mode: 'disadvantage' }, attackMiss] },
          ],
        },
      ],
    },
    cost: [reaction, cost('restoreBalance')],
    prompt: 'ask',
    do: [{ e: 'adjustRoll', setD20: 10 }],
  }),
  portent('portentBoon', true, false),
  portent('portentDoom', false, false),
  portent('personalPortent', true, true),
  portent('portentResistance', false, true),
];
