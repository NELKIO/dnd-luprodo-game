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
import { oathAvatars } from './capstones20';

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
const charmFearSource: Condition = { ref: 'charmFearSource' };
const onHit = (condition: Condition, effects: Effect[]): Trigger => ({
  on: 'attackHit',
  as: 'actor',
  if: condition,
  limit: once,
  do: effects,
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
const optionalStrike = (id: string) => ({ ...react(id), description: A.key('reaction', id, 'desc') });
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
const bastionLevels = [1, 2, 3, 4, 5] as const;

export const subclassTables = [
  A.table('portentCount', [
    { at: 1, value: 2 },
    { at: 14, value: 3 },
  ]),
  A.table('landsAidDice', [
    { at: 1, value: '2d6' },
    { at: 10, value: '3d6' },
    { at: 14, value: '4d6' },
  ]),
  A.table('treeVitalityDice', [
    { at: 1, value: '2d6' },
    { at: 9, value: '3d6' },
    { at: 16, value: '4d6' },
  ]),
  A.table('starDice', [
    { at: 1, value: '1d8' },
    { at: 10, value: '2d8' },
  ]),
  ...['ekSlots1', 'atSlots1'].map((id) =>
    A.table(id, [
      { at: 1, value: 0 },
      { at: 3, value: 2 },
      { at: 4, value: 3 },
      { at: 7, value: 4 },
    ]),
  ),
  ...['ekSlots2', 'atSlots2'].map((id) =>
    A.table(id, [
      { at: 1, value: 0 },
      { at: 7, value: 2 },
      { at: 10, value: 3 },
    ]),
  ),
  ...['ekSlots3', 'atSlots3'].map((id) =>
    A.table(id, [
      { at: 1, value: 0 },
      { at: 13, value: 2 },
      { at: 16, value: 3 },
    ]),
  ),
  ...['ekSlots4', 'atSlots4'].map((id) =>
    A.table(id, [
      { at: 1, value: 0 },
      { at: 19, value: 1 },
    ]),
  ),
  A.table('psionicDie', [
    { at: 1, value: '1d6' },
    { at: 5, value: '1d8' },
    { at: 11, value: '1d10' },
    { at: 17, value: '1d12' },
  ]),
  A.table('mercyDie', [
    { at: 1, value: '1d6' },
    { at: 5, value: '1d8' },
    { at: 11, value: '1d10' },
    { at: 17, value: '1d12' },
  ]),
  A.table('elementalBurstDie', [
    { at: 1, value: '3d6' },
    { at: 5, value: '3d8' },
    { at: 11, value: '3d10' },
    { at: 17, value: '3d12' },
  ]),
  A.table(
    'seaPulseDice',
    Array.from({ length: 10 }, (_, i) => ({ at: i + 1, value: `${i + 1}d6` })),
  ),
  A.table('zealotDiceCount', [
    { at: 1, value: 4 },
    { at: 6, value: 5 },
    { at: 12, value: 6 },
    { at: 17, value: 7 },
    { at: 19, value: 8 },
    { at: 20, value: 9 },
  ]),
];
export const subclassResources = [
  pool('illusorySelf', 1, undefined, 'shortRest'),
  pool('zealotDice', { table: 'zealotDiceCount', by: { classLevel: 'barbarian' } }, '1d12'),
  pool('fanaticalFocus', 1, undefined, 'shortRest'),
  pool('beguilingMagic', 1),
  pool('mantleOfMajesty', 1),
  pool('wardingFlare', uses('wis')),
  pool('warPriest', uses('wis'), undefined, 'shortRest'),
  pool('naturalRecovery', 1),
  pool('starMapBolts', uses('wis')),
  pool('cosmicOmen', uses('wis')),
  A.resource('psionicDice', {
    max: { mul: [pb, 2] },
    recharge: 'longRest',
    shortRestRestore: 1,
    die: { table: 'psionicDie' },
    ui: { panel: true },
  }),
  pool('psiLeapFree', 1, undefined, 'shortRest'),
  pool('primalBond', 1),
  pool('dreadfulStrikes', uses('wis')),
  pool('feyReinforcements', 1),
  pool('restoreBalance', pb),
  pool('tidesOfChaos', 1),
  pool('feySteps', uses('cha')),
  pool('healingLightDice', sum(level('warlock'), 1), '1d6'),
  pool('clairvoyantCombatant', 1, undefined, 'shortRest'),
  pool('arcaneWard', wardMax),
  pool('portentDice', { table: 'portentCount', by: { classLevel: 'wizard' } }),
  pool('phantasmalBeastFree', 1),
  pool('phantasmalFeyFree', 1),
];
const thirdCasterSpells = [
  'banishment',
  'dimensionDoor',
  'greaterInvisibility',
  'iceStorm',
  'polymorph',
  'stoneskin',
  'wallOfFire',
  'charmMonster',
  'privateSanctum',
  'psychicLance',
  'sickeningRadiance',
  'stoneShape',
  'stormSphere',
  'summonAberration',
  'summonConstruct',
  'summonElemental',
  'vitriolicSphere',
  'waterySphere',
  'fireball',
  'lightningBolt',
  'haste',
  'counterspell',
  'dispelMagic',
  'fly',
  'slow',
  'fear',
  'burningHands',
  'grease',
  'magicMissile',
  'shield',
  'charmPerson',
  'chromaticOrb',
  'colorSpray',
  'disguiseSelf',
  'falseLife',
  'fogCloud',
  'hideousLaughter',
  'iceKnife',
  'longstrider',
  'mageArmor',
  'protectionFromEvilAndGood',
  'rayOfSickness',
  'sleep',
  'thunderwave',
  'witchBolt',
  'acidArrow',
  'alterSelf',
  'blindnessDeafness',
  'blur',
  'darkness',
  'enhanceAbility',
  'flamingSphere',
  'gustOfWind',
  'holdPerson',
  'invisibility',
  'magicWeapon',
  'mirrorImage',
  'mistyStep',
  'rayOfEnfeeblement',
  'scorchingRay',
  'seeInvisibility',
  'shatter',
  'web',
];
export const subclassLists = [
  A.list('ekCantrips', ['fireBolt', 'rayOfFrost', 'shockingGrasp', 'trueStrike', 'bladeWard']),
  A.list('ekSpells', [...thirdCasterSpells]),
  A.list('atCantrips', ['minorIllusion', 'mindSliver', 'fireBolt', 'rayOfFrost', 'trueStrike']),
  A.list('atSpells', [...thirdCasterSpells]),
];
const thirdCasters = { ek: 'fighter', at: 'rogue' } as const;
function thirdCaster(id: string, key: keyof typeof thirdCasters): SubclassDef {
  const classId = thirdCasters[key];
  const grants: Grant[] = [{ feature: `${key}Spellcasting` }];
  if (key === 'ek') grants.push({ feature: 'warBond' });
  const level7: ClassLevel = {
    level: 7,
    ...(key === 'ek' ? { grants: [{ feature: 'warMagic' }] } : {}),
    choices: [{ c: 'spells', from: `${key}Spells`, count: 1, maxLevel: 2 }],
  };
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
      level7,
      { level: 8, choices: [{ c: 'spells', from: `${key}Spells`, count: 1, maxLevel: 2 }] },
      ...(key === 'at' ? [lvlFeatures(9, 'magicalAmbush')] : []),
      {
        level: 10,
        ...(key === 'ek' ? { grants: [{ feature: 'eldritchStrike' }] } : {}),
        choices: [
          { c: 'spells', from: `${key}Cantrips`, count: 1, maxLevel: 0 },
          { c: 'spells', from: `${key}Spells`, count: 1, maxLevel: 2 },
        ],
      },
      ...[11, 13, 14, 16, 19, 20].map((level) => ({
        level,
        ...(level === 13 && key === 'at' ? { grants: [{ feature: 'versatileTrickster' }] } : {}),
        ...(level === 19 && key === 'at' ? { grants: [{ feature: 'atFourthCircle' }] } : {}),
        choices: [
          { c: 'spells' as const, from: `${key}Spells`, count: 1, maxLevel: level < 13 ? 2 : level < 19 ? 3 : 4 },
        ],
      })),
      ...(key === 'ek'
        ? [lvlFeatures(15, 'arcaneCharge'), lvlFeatures(18, 'improvedWarMagic')]
        : [lvlFeatures(17, 'spellThief')]),
    ].sort((a, b) => a.level - b.level) as ClassLevel[],
  });
}
function path(
  classId: string,
  id: string,
  features: string[],
  later: string[] = [],
  higher: ClassLevel[] = [],
): SubclassDef {
  const levels: ClassLevel[] = [{ level: 3, grants: features.map((feature) => ({ feature })) }];
  if (later.length) levels.push({ level: 5, grants: later.map((action) => ({ action })) });
  levels.push(...higher);
  const spells: Record<string, string[]> = {
    lightDomain: ['flameStrike', 'dawn'],
    trickeryDomain: ['dominatePerson', 'mislead'],
    warDomain: ['holdMonster', 'steelWindStrike'],
    land: ['coneOfCold', 'wallOfStone'],
    sea: ['conjureElemental', 'holdMonster'],
    oathOfGlory: ['haste', 'protectionFromEnergy'],
    oathOfTheAncients: ['sleetStorm', 'protectionFromEnergy'],
    oathOfVengeance: ['haste', 'protectionFromEnergy'],
    feyWanderer: ['summonFey'],
    gloomStalker: ['fear'],
    aberrant: ['synapticStatic', 'telekinesis'],
    clockwork: ['greaterRestoration', 'wallOfForce'],
    archfey: ['mislead', 'synapticStatic'],
    celestial: ['greaterRestoration', 'summonCelestial'],
    greatOldOne: ['telekinesis', 'synapticStatic'],
  };
  const powers: Record<string, string> = {
    wildHeart: 'speakerOfTheWilds',
    worldTree: 'batteringRoots',
    zealot: 'zealousPresence',
    land: 'naturesWard',
    sea: 'stormborn',
    stars: 'twinklingConstellations',
    champion: 'heroicWarrior',
    psiWarrior: 'guardedMind',
    soulknife: 'soulBlades',
    thief: 'supremeSneak',
    archfey: 'beguilingDefenses',
    celestial: 'celestialResilience',
    greatOldOne: 'eldritchHex',
    diviner: 'thirdEye',
    illusionist: 'illusorySelf',
  };
  if (spells[id]) levels.push(lvlSpells(9, ...spells[id]));
  if (powers[id]) levels.push(lvlFeatures(classId === 'rogue' ? 9 : 10, powers[id]));
  const advanced: Record<string, ClassLevel> = {
    oathOfGlory: lvlSpells(13, 'compulsion', 'freedomOfMovement'),
    oathOfTheAncients: lvlSpells(13, 'iceStorm', 'stoneskin'),
    oathOfVengeance: lvlSpells(13, 'banishment', 'dimensionDoor'),
    feyWanderer: lvlSpells(13, 'dimensionDoor'),
    gloomStalker: lvlSpells(13, 'greaterInvisibility'),
    soulknife: lvlFeatures(13, 'psychicVeil'),
    thief: lvlFeatures(13, 'useMagicDevice'),
    wildHeart: lvlFeatures(14, 'powerOfTheWilds'),
    worldTree: lvlFeatures(14, 'travelAlongTheTree'),
    zealot: lvlFeatures(14, 'rageOfTheGods'),
    dance: lvlFeatures(14, 'leadingEvasion'),
    glamour: lvlFeatures(14, 'unbreakableMajesty'),
    valor: lvlFeatures(14, 'battleMagic'),
    land: lvlFeatures(14, 'naturesSanctuary'),
    sea: lvlFeatures(14, 'oceanicGift'),
    stars: lvlFeatures(14, 'fullOfStars'),
    aberrant: lvlFeatures(14, 'revelationInFlesh'),
    clockwork: lvlFeatures(14, 'tranceOfOrder'),
    wildMagic: lvlFeatures(14, 'controlledChaos'),
    archfey: lvlFeatures(14, 'bewitchingMagic'),
    celestial: lvlFeatures(14, 'searingVengeance'),
    greatOldOne: lvlFeatures(14, 'createThrall'),
    diviner: lvlFeatures(14, 'greaterPortent'),
    illusionist: lvlFeatures(14, 'illusoryReality'),
  };
  if (advanced[id]) levels.push(advanced[id]);
  const fifteenth: Record<string, string> = {
    champion: 'superiorCritical',
    psiWarrior: 'bulwarkOfForce',
    oathOfGlory: 'gloriousDefense',
    oathOfTheAncients: 'undyingSentinel',
    oathOfVengeance: 'soulOfVengeance',
    beastMaster: 'shareSpells',
    feyWanderer: 'mistyWanderer',
    gloomStalker: 'shadowyDodge',
  };
  if (fifteenth[id]) levels.push(lvlFeatures(15, fifteenth[id]));
  const capstones: Record<string, ClassLevel> = {
    lightDomain: lvlFeatures(17, 'coronaOfLight'),
    trickeryDomain: lvlFeatures(17, 'improvedDuplicity'),
    warDomain: lvlFeatures(17, 'avatarOfBattle'),
    champion: lvlFeatures(18, 'survivor'),
    psiWarrior: lvlFeatures(18, 'telekineticMaster'),
    mercy: lvlFeatures(17, 'handOfUltimateMercy'),
    shadow: lvlFeatures(17, 'cloakOfShadows'),
    elements: lvlFeatures(17, 'elementalEpitome'),
    oathOfGlory: lvlSpells(17, 'legendLore', 'yolandesRegalPresence'),
    oathOfTheAncients: lvlSpells(17, 'communeWithNature', 'treeStride'),
    oathOfVengeance: lvlSpells(17, 'holdMonster', 'scrying'),
    feyWanderer: lvlSpells(17, 'mislead'),
    gloomStalker: lvlSpells(17, 'seeming'),
    soulknife: lvlFeatures(17, 'rendMind'),
    thief: lvlFeatures(17, 'thiefsReflexes'),
    aberrant: lvlFeatures(18, 'warpingImplosion'),
    clockwork: lvlFeatures(18, 'clockworkCavalcade'),
    wildMagic: lvlFeatures(18, 'tamedSurge'),
  };
  if (capstones[id]) levels.push(capstones[id]);
  const avatar = oathAvatars[id];
  if (avatar) levels.push(lvlFeatures(20, avatar));
  return A.subclass(id, { classId, levels: levels.sort((a, b) => a.level - b.level) });
}
const lvlFeatures = (lvl: number, ...features: string[]): ClassLevel => ({
  level: lvl,
  grants: features.map((feature) => ({ feature })),
});
const lvlSpells = (lvl: number, ...actions: string[]): ClassLevel => ({
  level: lvl,
  grants: actions.map((action) => ({ action })),
});

export const subclasses: SubclassDef[] = [
  path('barbarian', 'wildHeart', ['rageOfTheWilds'], [], [lvlFeatures(6, 'aspectOfTheWilds')]),
  path('barbarian', 'worldTree', ['vitalityOfTheTree'], [], [lvlFeatures(6, 'branchesOfTheTree')]),
  path('barbarian', 'zealot', ['divineFury', 'warriorOfTheGods'], [], [lvlFeatures(6, 'fanaticalFocus')]),
  path('bard', 'dance', ['dazzlingFootwork'], [], [lvlFeatures(6, 'inspiringMovement', 'tandemFootwork')]),
  path('bard', 'glamour', ['mantleOfInspiration', 'beguilingMagic'], [], [lvlFeatures(6, 'mantleOfMajesty')]),
  path('bard', 'valor', ['martialTraining', 'combatInspiration'], [], [lvlFeatures(6, 'valorExtraAttack')]),
  path(
    'cleric',
    'lightDomain',
    ['wardingFlare', 'radianceOfTheDawn', 'lightDomainSpells'],
    ['fireball', 'daylight'],
    [lvlFeatures(6, 'improvedWardingFlare'), lvlSpells(7, 'arcaneEye', 'wallOfFire')],
  ),
  path(
    'cleric',
    'trickeryDomain',
    ['blessingOfTheTrickster', 'invokeDuplicity', 'trickeryDomainSpells'],
    ['hypnoticPattern'],
    [lvlFeatures(6, 'trickstersTransposition'), lvlSpells(7, 'confusion', 'dimensionDoor')],
  ),
  path(
    'cleric',
    'warDomain',
    ['warPriest', 'guidedStrike', 'warDomainSpells'],
    ['spiritGuardians', 'crusadersMantle'],
    [lvlFeatures(6, 'warGodsBlessing'), lvlSpells(7, 'fireShield', 'freedomOfMovement')],
  ),
  path(
    'druid',
    'land',
    ['landsAid', 'circleOfTheLandSpells'],
    ['fireball', 'lightningBolt'],
    [
      lvlFeatures(6, 'naturalRecovery'),
      {
        level: 7,
        grants: [{ action: 'iceStorm' }, { action: 'wallOfFire' }, { modifier: { m: 'tag', tags: ['druidLevel7'] } }],
      },
    ],
  ),
  path(
    'druid',
    'sea',
    ['wrathOfTheSea', 'circleOfTheSeaSpells'],
    ['lightningBolt', 'sleetStorm'],
    [lvlFeatures(6, 'aquaticAffinity'), lvlSpells(7, 'controlWater', 'iceStorm')],
  ),
  path('druid', 'stars', ['starMap', 'starryForm'], [], [lvlFeatures(6, 'cosmicOmen')]),
  path(
    'fighter',
    'champion',
    ['improvedCritical', 'remarkableAthlete'],
    [],
    [
      {
        level: 7,
        grants: [{ feature: 'additionalFightingStyle' }],
        choices: [{ c: 'feature', from: 'fightingStyles', count: 1, id: 'fightingStyle', replaceOn: 'levelUp' }],
      },
    ],
  ),
  thirdCaster('eldritchKnight', 'ek'),
  path(
    'fighter',
    'psiWarrior',
    ['psionicPower', 'protectiveField', 'psionicStrike'],
    [],
    [lvlFeatures(7, 'telekineticAdept')],
  ),
  path(
    'monk',
    'mercy',
    ['handOfHealing', 'handOfHarm'],
    [],
    [lvlFeatures(6, 'physiciansTouch'), lvlFeatures(11, 'flurryOfHealingAndHarm')],
  ),
  path('monk', 'shadow', ['shadowArts'], [], [lvlFeatures(6, 'shadowStep'), lvlFeatures(11, 'improvedShadowStep')]),
  path(
    'monk',
    'elements',
    ['elementalAttunement'],
    [],
    [lvlFeatures(6, 'environmentalBurst'), lvlFeatures(11, 'strideOfTheElements')],
  ),
  path(
    'paladin',
    'oathOfGlory',
    ['inspiringSmite', 'peerlessAthlete', 'oathOfGlorySpells'],
    ['enhanceAbility', 'magicWeapon'],
    [lvlFeatures(7, 'auraOfAlacrity')],
  ),
  path(
    'paladin',
    'oathOfTheAncients',
    ['naturesWrath', 'oathOfAncientsSpells'],
    ['moonbeam', 'mistyStep'],
    [lvlFeatures(7, 'auraOfWarding')],
  ),
  path(
    'paladin',
    'oathOfVengeance',
    ['vowOfEnmity', 'oathOfVengeanceSpells'],
    ['holdPerson', 'mistyStep'],
    [lvlFeatures(7, 'relentlessAvenger')],
  ),
  path(
    'ranger',
    'beastMaster',
    ['primalCompanion'],
    [],
    [lvlFeatures(7, 'exceptionalTraining'), lvlFeatures(11, 'bestialFury')],
  ),
  path(
    'ranger',
    'feyWanderer',
    ['dreadfulStrikes', 'otherworldlyGlamour', 'feyWandererSpells'],
    ['mistyStep'],
    [lvlFeatures(7, 'beguilingTwist'), lvlFeatures(11, 'feyReinforcements')],
  ),
  path(
    'ranger',
    'gloomStalker',
    ['dreadAmbusher', 'umbralSight', 'gloomStalkerSpells'],
    ['mistyStep'],
    [lvlFeatures(7, 'ironMind'), lvlFeatures(11, 'stalkersFlurry')],
  ),
  thirdCaster('arcaneTrickster', 'at'),
  path('rogue', 'soulknife', ['psionicPowerRogue', 'psychicBlades']),
  path('rogue', 'thief', ['fastHands', 'secondStoryWork']),
  path(
    'sorcerer',
    'aberrant',
    ['psionicSpells', 'telepathicSpeech'],
    ['hungerOfHadar'],
    [
      lvlFeatures(6, 'psionicSorcery', 'psychicDefenses'),
      {
        level: 7,
        grants: [
          { action: 'summonAberration' },
          { action: 'blackTentacles' },
          { modifier: { m: 'tag', tags: ['sorcererLevel7'] } },
        ],
      },
    ],
  ),
  path(
    'sorcerer',
    'clockwork',
    ['restoreBalance', 'clockworkSpells'],
    ['dispelMagic', 'protectionFromEnergy'],
    [lvlFeatures(6, 'bastionOfLaw'), lvlSpells(7, 'freedomOfMovement', 'summonConstruct')],
  ),
  path('sorcerer', 'wildMagic', ['tidesOfChaos', 'wildMagicSurge'], [], [lvlFeatures(6, 'bendLuck')]),
  path(
    'warlock',
    'archfey',
    ['stepsOfTheFey', 'archfeySpells'],
    ['blink'],
    [lvlFeatures(6, 'mistyEscape'), lvlSpells(7, 'dominateBeast', 'greaterInvisibility')],
  ),
  path(
    'warlock',
    'celestial',
    ['healingLight', 'celestialSpells'],
    ['revivify', 'daylight'],
    [lvlFeatures(6, 'radiantSoul'), lvlSpells(7, 'guardianOfFaith', 'wallOfFire')],
  ),
  path(
    'warlock',
    'greatOldOne',
    ['awakenedMind', 'psychicSpells'],
    ['hungerOfHadar', 'bestowCurse'],
    [lvlFeatures(6, 'clairvoyantCombatant'), lvlSpells(7, 'confusion', 'summonAberration')],
  ),
  A.subclass('abjurer', {
    classId: 'wizard',
    levels: [
      { level: 3, grants: [{ feature: 'arcaneWard' }, { feature: 'abjurationSavant' }] },
      { level: 5, grants: [{ action: 'dispelMagic' }, { feature: 'abjurerCounterspell' }] },
      lvlFeatures(6, 'projectedWard'),
      lvlFeatures(10, 'spellBreaker'),
      lvlFeatures(14, 'spellResistance'),
    ],
  }),
  path('wizard', 'diviner', ['portent', 'divinationSavant'], [], [lvlFeatures(6, 'expertDivination')]),
  path(
    'wizard',
    'illusionist',
    ['improvedIllusions', 'illusionSavant'],
    ['hypnoticPattern'],
    [lvlFeatures(6, 'phantasmalCreatures')],
  ),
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
const abjurations: Condition = { p: 'action', isSpell: true, spellLevelMin: 1, spellSchool: 'abjuration' };
const hasDarkvision: Condition = {
  any: ['darkvision', 'darkvisionSuperior'].map((feature) => ({ p: 'hasFeature', who: 'self', feature })),
};

export const subclassFeatures: FeatureDef[] = [
  passive('infiltrationExpertise', advantage(check('deception')), { m: 'tag', tags: ['rovingAim'] }),
  passive('speakerOfTheWilds', advantage(check('perception'), rage), advantage(check('stealth'), rage), {
    m: 'speed',
    add: { ft: 10 },
    when: rage,
  }),
  feature('batteringRoots', {
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: {
          all: [
            { p: 'attack', kind: 'melee', via: 'weapon' },
            { p: 'isOwnTurn', who: 'self' },
            {
              any: [
                { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['heavy'] } },
                { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['versatile'] } },
              ],
            },
          ],
        },
        do: [push(10)],
      },
    ],
  }),
  active('zealousPresence'),
  passive(
    'naturesWard',
    { m: 'conditionImmunity', conditions: ['poisoned'] },
    { m: 'resistance', level: 'resist', types: ['fire'] },
  ),
  passive('stormborn', { m: 'resistance', level: 'resist', types: ['cold', 'lightning', 'thunder'] }),
  passive('twinklingConstellations', { m: 'speed', add: { ft: 20 }, when: stat('starDragon') }),
  feature('heroicWarrior', {
    grants: { resources: [{ res: 'heroicInspiration', max: 1 }], reactions: ['heroicResolve'] },
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        if: { not: { p: 'resource', who: 'self', res: 'heroicInspiration', atLeast: 1 } },
        do: [{ e: 'resource', who: 'self', res: 'heroicInspiration', delta: 1 }],
      },
    ],
  }),
  passive('guardedMind', psychicWard),
  feature('eldritchStrike', {
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: attack,
        do: [apply('eldritchWeakness', { until: 'endOfTurn', whose: 'self', which: 'next' }, 'target')],
      },
    ],
  }),
  active('soulBlades', 'psychicTeleportation'),
  passive('supremeSneak', advantage(check('stealth'))),
  passive('magicalAmbush', advantage(check('stealth'))),
  passive('beguilingDefenses', { m: 'conditionImmunity', conditions: ['charmed'] }),
  feature('celestialResilience', {
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        limit: { per: 'combat', count: 1 },
        do: [temp(sum(level('warlock'), mod('cha')))],
      },
    ],
  }),
  active('eldritchHex', 'hex'),
  active('spellBreaker', 'dispelMagic'),
  active('thirdEye'),
  feature('illusorySelf', { grants: { reactions: ['illusorySelf'], resources: [resource('illusorySelf')] } }),
  active('rageOfTheWilds'),
  active('aspectOfTheWilds'),
  feature('vitalityOfTheTree', {
    grants: { actions: ['branchesOfTheTree'] },
    triggers: [after('rage', temp(level('barbarian')))],
  }),
  react('branchesOfTheTree'),
  feature('divineFury', {
    triggers: [
      onHit({ all: [rage, { p: 'attack', kind: 'melee' }] }, [
        damage('radiant', sum(die('1d6'), { half: level('barbarian') })),
      ]),
    ],
  }),
  feature('warriorOfTheGods', { grants: { actions: ['zealotHeal'], resources: [resource('zealotDice')] } }),
  feature('fanaticalFocus', {
    grants: { reactions: ['fanaticalFocus'], resources: [resource('fanaticalFocus')] },
    triggers: [after('rage', { e: 'resource', res: 'fanaticalFocus', delta: 1 })],
  }),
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
  feature('inspiringMovement', {
    grants: { reactions: ['inspiringMovement'], actions: ['inspiringMovementStep'] },
  }),
  feature('tandemFootwork', {}),
  active('mantleOfInspiration'),
  feature('beguilingMagic', {
    grants: { actions: ['charmPerson', 'mirrorImage'], resources: [resource('beguilingMagic')] },
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: {
          all: [
            { p: 'action', spentSlot: true, isSpell: true },
            { p: 'isOwnTurn', who: 'self' },
            {
              any: [
                { p: 'action', spellSchool: 'enchantment' },
                { p: 'action', spellSchool: 'illusion' },
              ],
            },
          ],
        },
        do: [apply('beguilingReady', turn)],
      },
    ],
  }),
  feature('mantleOfMajesty', {
    grants: { actions: ['command', 'mantleOfMajesty'], resources: [resource('mantleOfMajesty')] },
  }),
  passive('martialTraining', { m: 'proficiency', in: ['medium', 'shield', 'martial'] }),
  feature('combatInspiration', { triggers: [after('bardicInspiration', apply('valorDie', { hours: 1 }, 'target'))] }),
  passive('valorExtraAttack', { m: 'resourceMax', res: 'attack', add: 1 }, { m: 'tag', tags: ['cantripExtraAttack'] }),
  feature('wardingFlare', { grants: { reactions: ['wardingFlare'], resources: [resource('wardingFlare')] } }),
  feature('improvedWardingFlare', {}),
  active('radianceOfTheDawn'),
  active('lightDomainSpells', 'burningHands', 'faerieFire', 'scorchingRay', 'seeInvisibility'),
  active('blessingOfTheTrickster'),
  active('invokeDuplicity'),
  active('trickstersTransposition'),
  active('trickeryDomainSpells', 'charmPerson', 'disguiseSelf', 'invisibility', 'passWithoutTrace'),
  feature('warPriest', { grants: { actions: ['warPriest'], resources: [resource('warPriest')] } }),
  react('guidedStrike', 'guidedStrike', 'guidedStrikeAlly'),
  active('warGodsBlessing', 'warBlessingShield', 'warBlessingWeapon'),
  active('warDomainSpells', 'guidingBolt', 'shieldOfFaith', 'magicWeapon', 'spiritualWeapon'),
  active('landsAid'),
  feature('naturalRecovery', {
    grants: { actions: ['naturalRecoveryCircle'], resources: [resource('naturalRecovery')] },
  }),
  active('circleOfTheLandSpells', 'burningHands', 'mistyStep', 'web'),
  active('wrathOfTheSea', 'wrathOfTheSea', 'seaPulse'),
  feature('aquaticAffinity', {
    modifiers: [speed(10)],
    grants: { actions: ['seaPulseWide'] },
  }),
  active('circleOfTheSeaSpells', 'fogCloud', 'thunderwave', 'gustOfWind', 'shatter'),
  feature('starMap', {
    grants: { actions: ['guidance', 'guidingBolt', 'starMapBolt'], resources: [resource('starMapBolts')] },
  }),
  active('starryForm', 'starryForm', 'archerBolt'),
  feature('cosmicOmen', {
    grants: {
      resources: [resource('cosmicOmen')],
      reactions: ['cosmicWeal', 'cosmicWealSelf', 'cosmicWoe', 'cosmicWoeCast'],
    },
  }),
  passive('improvedCritical', { m: 'critRange', min: 19, when: attack }),
  feature('remarkableAthlete', {
    modifiers: [advantage({ roll: 'initiative' }), advantage(check('athletics'))],
    triggers: [onHit({ p: 'outcome', is: 'crit' }, [grant('athleteShift')])],
  }),
  feature('additionalFightingStyle', {}),
  ...Object.entries(thirdCasters).map(([key, classLevel]) =>
    passive(
      `${key}Spellcasting`,
      {
        m: 'resourceMax',
        res: 'spellSlot',
        level: 1,
        add: { table: `${key}Slots1`, by: { classLevel } },
      },
      {
        m: 'resourceMax',
        res: 'spellSlot',
        level: 2,
        add: { table: `${key}Slots2`, by: { classLevel } },
      },
      { m: 'resourceMax', res: 'spellSlot', level: 3, add: { table: `${key}Slots3`, by: { classLevel } } },
      { m: 'resourceMax', res: 'spellSlot', level: 4, add: { table: `${key}Slots4`, by: { classLevel } } },
    ),
  ),
  passive(
    'warBond',
    { m: 'conditionImmunity', conditions: ['sapped'] },
    advantage({ roll: 'save', ability: 'str' }, { p: 'wielding', who: 'self', hand: 'main' }),
  ),
  passive('warMagic', { m: 'tag', tags: ['cantripExtraAttack'] }),
  feature('psionicPower', { grants: { resources: [resource('psionicDice')] } }),
  react('protectiveField', 'protectiveField', 'personalField'),
  optionalStrike('psionicStrike'),
  feature('telekineticAdept', {
    grants: { actions: ['psiPoweredLeap'], resources: [resource('psiLeapFree')] },
  }),
  active('handOfHealing'),
  optionalStrike('handOfHarm'),
  feature('physiciansTouch', {}),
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
  active('shadowStep'),
  active('elementalAttunement', 'elementalAttunement', 'elementalStrike'),
  active('environmentalBurst'),
  passive('flurryOfHealingAndHarm', { m: 'tag', tags: ['flurryOfHealingAndHarm'] }),
  passive('improvedShadowStep', { m: 'tag', tags: ['improvedShadowStep'] }),
  passive('strideOfTheElements', { m: 'tag', tags: ['flying', 'swimming'], when: stat('elementalStance') }),
  ...['inspiringSmite', 'naturesWrath', 'vowOfEnmity'].map((id) =>
    feature(id, { grants: { actions: [id], resources: [channel] } }),
  ),
  active('peerlessAthlete'),
  feature('auraOfAlacrity', {
    aura: {
      id: 'auraOfAlacrity',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      requiresConscious: true,
      modifiers: [speed(10)],
      onTurnStart: [apply('alacrityBoost', { until: 'endOfTurn', whose: 'target', which: 'current' }, 'target')],
    },
  }),
  feature('auraOfWarding', {
    aura: {
      id: 'auraOfWarding',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      requiresConscious: true,
      modifiers: [{ m: 'resistance', types: ['necrotic', 'psychic', 'radiant'], level: 'resist' }],
    },
  }),
  feature('relentlessAvenger', {
    triggers: [
      onHit({ all: [{ p: 'attack', kind: 'melee' }, { not: { p: 'isOwnTurn', who: 'self' } }] }, [
        apply('relentlessStop', { until: 'endOfTurn', whose: 'target', which: 'current' }, 'target'),
        grant('avengerShift', { until: 'endOfTurn', whose: 'self', which: 'next' }),
      ]),
    ],
  }),
  active('oathOfGlorySpells', 'guidingBolt', 'heroism'),
  active('oathOfAncientsSpells', 'ensnaringStrike'),
  active('oathOfVengeanceSpells', 'bane', 'huntersMark'),
  feature('primalCompanion', {
    grants: { resources: [resource('primalBond')] },
    modifiers: [
      {
        m: 'grant',
        actions: ['summonPrimalBeast'],
        when: { not: { p: 'hasFeature', who: 'self', feature: 'exceptionalTraining' } },
      },
    ],
  }),
  active('exceptionalTraining', 'summonTrainedBeast'),
  feature('dreadfulStrikes', { triggers: [onHit(attack, [damage('psychic', die('1d4'))])] }),
  passive('otherworldlyGlamour', { m: 'rollBonus', on: { roll: 'check', ability: 'cha' }, value: mod('wis') }),
  active('feyWandererSpells', 'charmPerson'),
  feature('beguilingTwist', {
    modifiers: [advantage({ roll: 'save' }, charmFearSource)],
    grants: { reactions: ['beguilingTwist', 'beguilingTwistSelf'] },
  }),
  feature('dreadAmbusher', {
    modifiers: [{ m: 'rollBonus', on: { roll: 'initiative' }, value: mod('wis') }, speed(10)],
    grants: { resources: [resource('dreadfulStrikes')], actions: ['dreadfulStrike'] },
  }),
  passive('umbralSight', darkvision(60), { ...darkvision(90), when: hasDarkvision }, advantage(check('stealth'))),
  active('gloomStalkerSpells', 'disguiseSelf'),
  passive('ironMind', { m: 'proficiency', in: ['save:wis'] }),
  passive('bestialFury', { m: 'tag', tags: ['bestialFury'] }),
  feature('feyReinforcements', {
    grants: { actions: ['summonFey'], resources: [resource('feyReinforcements')] },
  }),
  passive('stalkersFlurry', { m: 'tag', tags: ['stalkersFlurry'] }),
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
  active('psionicSorcery'),
  passive('psychicDefenses', psychicWard, advantage({ roll: 'save' }, charmFearSource)),
  feature('restoreBalance', { grants: { reactions: ['restoreBalance'], resources: [resource('restoreBalance')] } }),
  active('clockworkSpells', 'aid', 'protectionFromEvilAndGood', 'lesserRestoration'),
  active('bastionOfLaw'),
  feature('tidesOfChaos', { grants: { actions: ['tidesOfChaos'], resources: [resource('tidesOfChaos')] } }),
  feature('wildMagicSurge', {
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: leveled,
        do: [
          branch(
            { p: 'resource', who: 'self', res: 'tidesOfChaos', atLeast: 1 },
            [chance(25, surge)],
            [{ e: 'resource', res: 'tidesOfChaos', delta: 1 }, ...surge],
          ),
        ],
      },
    ],
  }),
  react('bendLuck', 'bendLuckBoon', 'bendLuckBane', 'bendLuckCast'),
  feature('stepsOfTheFey', { grants: { actions: ['feyStep'], resources: [resource('feySteps')] } }),
  active('archfeySpells', 'faerieFire', 'sleep', 'calmEmotions', 'mistyStep'),
  react('mistyEscape'),
  feature('healingLight', { grants: { actions: ['healingLight'], resources: [resource('healingLightDice')] } }),
  active('celestialSpells', 'sacredFlame', 'cureWounds', 'guidingBolt', 'aid', 'lesserRestoration'),
  passive('radiantSoul', { m: 'resistance', level: 'resist', types: ['radiant'] }, { m: 'tag', tags: ['radiantSoul'] }),
  passive('awakenedMind', psychicWard, advantage({ roll: 'save', ability: 'int' })),
  active('psychicSpells', 'dissonantWhispers', 'hideousLaughter', 'calmEmotions'),
  feature('clairvoyantCombatant', {
    grants: { actions: ['clairvoyantCombatant'], resources: [resource('clairvoyantCombatant')] },
  }),
  feature('arcaneWard', {
    grants: { reactions: ['arcaneWard'], resources: [resource('arcaneWard')] },
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: abjurations,
        do: [{ e: 'resource', res: 'arcaneWard', delta: { mul: [{ slotLevel: true }, 2] } }],
      },
    ],
  }),
  feature('abjurationSavant', { grants: { actions: ['mageArmor'], reactions: ['shield'] } }),
  react('abjurerCounterspell', 'counterspell'),
  react('projectedWard'),
  feature('portent', {
    grants: {
      resources: [resource('portentDice')],
    },
  }),
  active('divinationSavant', 'seeInvisibility'),
  feature('expertDivination', {
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: { p: 'action', isSpell: true, spellLevelMin: 2, spellSchool: 'divination' },
        do: [{ e: 'resource', res: 'spellSlot', delta: 1, level: 'belowSlot' }],
      },
    ],
  }),
  active('improvedIllusions', 'minorIllusion', 'swiftIllusion', 'phantomDecoy'),
  active('illusionSavant', 'disguiseSelf', 'mirrorImage', 'blur'),
  feature('phantasmalCreatures', {
    grants: {
      actions: ['summonBeast', 'summonFey', 'phantasmalBeast', 'phantasmalFey'],
      resources: [resource('phantasmalBeastFree'), resource('phantasmalFeyFree')],
    },
  }),
];

const landBeast = A.creature('primalBeastLand', {
  kind: 'monster',
  creatureType: 'beast',
  size: 'medium',
  tags: ['summon'],
  speed: { ft: 40 },
  abilities: abilities(14, 14, 15, 8, 14, 11),
  ac: { value: 13 },
  features: ['primalArmor'],
  cr: 0,
  hp: { max: 20 },
  proficiencies: { saves: [], skills: { perception: 1, athletics: 1, stealth: 1 }, weapons: [], armor: [] },
  senses: [{ sense: 'darkvision', range: { ft: 60 } }],
  actions: ['beastMaul', 'beastCharge', 'dash', 'disengage', 'help', 'escapeGrapple'],
  modelKey: 'wolf',
  portrait: 'wolf',
});
const trainedBeast = A.creature('primalBeastLandTrained', {
  kind: 'monster',
  creatureType: 'beast',
  size: 'medium',
  tags: ['summon'],
  speed: { ft: 40 },
  abilities: abilities(14, 14, 15, 8, 14, 11),
  ac: { value: 13 },
  features: ['primalArmor'],
  cr: 0,
  hp: { max: 40 },
  proficiencies: { saves: [], skills: { perception: 1, athletics: 1, stealth: 1 }, weapons: [], armor: [] },
  senses: [{ sense: 'darkvision', range: { ft: 60 } }],
  actions: [
    'beastMaulForce',
    'beastCharge',
    'beastBonusDash',
    'beastBonusDisengage',
    'beastBonusDodge',
    'beastBonusHelp',
    'dash',
    'disengage',
    'help',
    'escapeGrapple',
  ],
  modelKey: 'wolf',
  portrait: 'wolf',
});

// Summons accept a numeric template maximum, but their count can read the ranger's level.
// Keep the original action, localization and model keys; exactly one profile has count 1.
function companionProfiles(base: typeof landBeast, first: number, last: number) {
  const creatures = Array.from({ length: last - first + 1 }, (_, i) => {
    const rangerLevel = first + i;
    // The trained summon handler already adds four HP per level beyond seven.
    const kernelBonus = 4 * Math.max(0, rangerLevel - 7);
    return {
      ...base,
      id: i === 0 ? base.id : `${base.id}L${rangerLevel}`,
      modelKey: `proc:summon:${base.id}`,
      hp: { max: 5 + 5 * rangerLevel - kernelBonus },
    };
  });
  const once = creatures.map(({ id }, i): Effect => {
    const n = first + i;
    // max(0, 1 - abs(level - n)) for integer class levels.
    const count: ValueExpr = {
      max: [0, { min: [sum(1 - n, level('ranger')), sum(1 + n, { mul: [level('ranger'), -1] })] }],
    };
    return { e: 'summon', controlledBy: 'self', creature: id, count, duration: { hours: 8 } };
  });
  return { creatures, once };
}
const primal = companionProfiles(landBeast, 3, 6);
const trained = companionProfiles(trainedBeast, 7, 20);
export const subclassCreatures = [
  ...primal.creatures,
  ...trained.creatures,
  A.creature('phantasmalBeast', {
    kind: 'monster',
    creatureType: 'beast',
    size: 'small',
    tags: ['summon'],
    speed: { ft: 40 },
    abilities: abilities(18, 11, 16, 4, 14, 5),
    ac: { value: 13 },
    cr: 0,
    hp: { max: 15 },
    proficiencies: { saves: [], skills: { perception: 1 }, weapons: [], armor: [] },
    features: ['packTactics'],
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    summonScaling: {
      baseSlotLevel: 2,
      hpPerSlotAbove: 5,
      acPerSlotAbove: 1,
      multiattackHalfSlotLevel: true,
    },
    actions: ['phantasmalBeastStrike', 'dash', 'disengage', 'help', 'escapeGrapple'],
    modelKey: 'wolf',
    portrait: 'wolf',
  }),
  A.creature('phantasmalFey', {
    kind: 'monster',
    creatureType: 'fey',
    size: 'small',
    tags: ['summon'],
    speed: { ft: 40 },
    abilities: abilities(13, 16, 14, 14, 11, 16),
    ac: { value: 15 },
    cr: 0,
    hp: { max: 15 },
    proficiencies: { saves: [], skills: { perception: 1, stealth: 1 }, weapons: [], armor: [] },
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    summonScaling: {
      baseSlotLevel: 3,
      hpPerSlotAbove: 10,
      acPerSlotAbove: 1,
      multiattackHalfSlotLevel: true,
    },
    actions: ['phantasmalFeyStrike', 'phantasmalFeyStep', 'dash', 'disengage', 'help', 'escapeGrapple'],
    modelKey: 'wolf',
    portrait: 'wolf',
  }),
];

export const subclassStatuses: StatusDef[] = [
  A.status('zealousPresence', { modifiers: [advantage(by), advantage({ roll: 'save' })] }),
  A.status('thirdEye', { modifiers: [darkvision(120), { m: 'sense', sense: 'truesight', range: { ft: 30 } }] }),
  A.status('eldritchWeakness', {
    modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'disadvantage', when: { p: 'action', isSpell: true } }],
    endsOn: [{ event: 'saveRolled', if: { p: 'action', isSpell: true } }],
  }),
  A.status('wildBear', {
    modifiers: [
      {
        m: 'resistance',
        types: ['acid', 'bludgeoning', 'cold', 'fire', 'lightning', 'piercing', 'poison', 'slashing', 'thunder'],
        level: 'resist',
        when: rage,
      },
    ],
  }),
  A.status('wildEagle', { modifiers: [{ m: 'grant', actions: ['eagleFlight'], when: rage }] }),
  A.status('wildWolf', { modifiers: [{ m: 'grant', reactions: ['wolfPack'], when: rage }] }),
  A.status('aspectOwl', {
    modifiers: [
      darkvision(120),
      { m: 'proficiency', in: ['perception', 'survival'] },
      { m: 'expertise', in: ['perception', 'survival'] },
    ],
  }),
  A.status('aspectPanther', {
    modifiers: [speed(10), advantage(check('athletics')), advantage(check('acrobatics'))],
  }),
  A.status('aspectSalmon', {
    modifiers: [
      speed(5),
      { m: 'tag', tags: ['ignoreDifficultTerrain'] },
      advantage(check('athletics')),
      advantage(check('survival')),
    ],
  }),
  A.status('worldTreeRooted', {
    icon: 'restrained',
    modifiers: [
      { m: 'speed', set: 0 },
      { m: 'block', what: 'movement' },
    ],
  }),
  A.status('beguilingReady', {
    modifiers: [{ m: 'grant', actions: ['beguilingMagic'] }],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: { p: 'action', id: 'beguilingMagic' } }],
  }),
  ...(['charmed', 'frightened'] as const).map((condition) =>
    A.status(`beguiling_${condition}`, {
      groups: ['magical', condition === 'charmed' ? 'charm' : 'fear'],
      implies: [condition],
      endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' } }],
    }),
  ),
  A.status('mantleOfMajesty', {
    groups: ['magical'],
    modifiers: [{ m: 'grant', actions: ['majestyCommand'] }],
  }),
  A.status('packOpening', { modifiers: [advantage(by)], endsOn: [{ event: 'attackRolled', as: 'actor' }] }),
  A.status('valorDie', {
    stacking: { key: 'bardicInspiration', policy: 'replace' },
    groups: ['inspirationDie'],
    modifiers: [{ m: 'grant', reactions: ['bardicInspiration', 'valorDefense', 'valorDamage'] }],
  }),
  A.status('tricksterBlessing', { modifiers: [advantage(check('stealth'))] }),
  A.status('duplicity', {
    modifiers: [{ m: 'grant', actions: ['moveDuplicate'] }],
    triggers: [
      {
        on: 'statusRemoved',
        if: { p: 'hasFeature', who: 'self', feature: 'improvedDuplicity' },
        // A one-round grant would tick immediately when the illusion expires at turn start.
        do: [grant('duplicityHealing', turn)],
      },
    ],
  }),
  A.status('seaAura', {
    auras: [
      {
        id: 'seaAura',
        radius: { ft: 5 },
        affects: 'enemies',
        modifiers: [{ m: 'speed', add: { ft: -5 } }],
      },
    ],
    modifiers: [{ m: 'grant', actions: ['seaPulse'] }],
  }),
  A.status('seaAuraWide', {
    auras: [
      {
        id: 'seaAura',
        radius: { ft: 10 },
        affects: 'enemies',
        modifiers: [{ m: 'speed', add: { ft: -5 } }],
      },
    ],
    modifiers: [{ m: 'grant', actions: ['seaPulseWide'] }],
  }),
  A.status('undertow', { modifiers: [{ m: 'speed', add: { ft: -5 } }] }),
  A.status('starArcher', { modifiers: [{ m: 'grant', actions: ['archerBolt'] }] }),
  A.status('starChalice', {
    triggers: [
      {
        on: 'healed',
        as: 'actor',
        if: leveled,
        do: [heal(sum({ table: 'starDice', by: { classLevel: 'druid' } }, mod('wis')))],
        limit: once,
      },
    ],
  }),
  A.status('starDragon', {
    modifiers: [
      { m: 'minRoll', on: { roll: 'concentration' }, min: 10 },
      { m: 'minRoll', on: { roll: 'check', ability: 'int' }, min: 10 },
      { m: 'minRoll', on: { roll: 'check', ability: 'wis' }, min: 10 },
    ],
  }),
  A.status('psiPoweredLeap', {
    modifiers: [
      { m: 'speed', multiply: 2 },
      { m: 'tag', tags: ['flying', 'ignoreDifficultTerrain'] },
    ],
  }),
  A.status('shadowStep', {
    modifiers: [advantage({ ...by, attack: 'melee' })],
    endsOn: [{ event: 'attackRolled', as: 'actor', if: { p: 'attack', kind: 'melee' } }],
  }),
  A.status('elementalStance', { modifiers: [{ m: 'grant', actions: ['elementalStrike'] }] }),
  A.status('strideOfTheElements', {
    icon: 'stride-of-the-elements',
    modifiers: [{ m: 'tag', tags: ['flying', 'swimming'] }],
  }),
  A.status('stalkersFear', {
    icon: 'stalkers-flurry',
    groups: ['magical', 'fear'],
    implies: ['frightened'],
  }),
  A.status('peerlessAthlete', {
    modifiers: [speed(10), advantage(check('athletics')), advantage(check('acrobatics'))],
  }),
  A.status('alacrityBoost', {
    modifiers: [
      {
        m: 'speed',
        add: { ft: 10 },
        when: { p: 'distance', a: 'self', b: 'source', cmp: '>', d: { ft: 10 } },
      },
    ],
  }),
  A.status('relentlessStop', {
    icon: 'restrained',
    modifiers: [
      { m: 'speed', set: 0 },
      { m: 'block', what: 'movement' },
    ],
  }),
  A.status('enmityMark', {
    modifiers: [
      advantage({ roll: 'attack', side: 'against' }, { p: 'relation', a: 'source', b: 'attacker', is: 'self' }),
    ],
  }),
  A.status('beastMomentum', {
    modifiers: [speed(10)],
    endsOn: [
      { event: 'actionResolved', as: 'actor', if: action('beastMaul') },
      { event: 'actionResolved', as: 'actor', if: action('beastMaulForce') },
    ],
  }),
  A.status('psychicFollowUp', {
    modifiers: [{ m: 'grant', actions: ['psychicBladeOffhand'] }],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: action('psychicBladeOffhand') }],
  }),
  ...bastionLevels.map((n) =>
    A.status(`bastionWard${n}`, {
      groups: ['magical'],
      stacking: { key: 'bastionOfLaw', policy: 'replace' },
      modifiers: [{ m: 'grant', reactions: [`bastionShield${n}`] }],
    }),
  ),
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
  A.status('mistyEscapeVeil', {
    groups: ['magical'],
    implies: ['invisible'],
    endsOn: [
      { event: 'actionDeclared', as: 'actor', if: { p: 'action', tag: 'harmful' } },
      { event: 'attackRolled', as: 'actor' },
      { event: 'actionDeclared', as: 'actor', if: { p: 'action', isSpell: true } },
    ],
  }),
  A.status('clairvoyantLink', {
    groups: ['magical'],
    modifiers: [
      {
        m: 'rollMode',
        on: by,
        mode: 'disadvantage',
        when: { p: 'relation', a: 'target', b: 'source', is: 'self' },
      },
      advantage({ roll: 'attack', side: 'against' }, { p: 'relation', a: 'attacker', b: 'source', is: 'self' }),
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
function form(prefix: 'wild' | 'star' | 'aspect', choice: string): Effect[] {
  const forms =
    prefix === 'wild'
      ? ['Bear', 'Eagle', 'Wolf']
      : prefix === 'star'
        ? ['Archer', 'Chalice', 'Dragon']
        : ['Owl', 'Panther', 'Salmon'];
  const dur: DurationSpec = prefix === 'wild' ? minute : prefix === 'star' ? ten : { untilRest: 'long' };
  return [...forms.map((name) => remove(prefix + name)), apply(prefix + choice, dur)];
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
const targetEnd: DurationSpec = { until: 'endOfTurn', whose: 'target', which: 'next' };
const majestyEffect = (effects: Effect[]): Effect[] => [
  branch({ p: 'hasCondition', who: 'target', condition: 'charmed' }, effects, [
    { e: 'save', who: 'target', ability: 'wis', dc: { spellSave: 'self' }, onFail: effects },
  ]),
];
const mercyCleanse: Effect[] = [
  'blinded',
  'deafened',
  'paralyzed',
  'poisoned',
  'stunned',
  'spellBlind',
  'spellDeaf',
  'holdPerson',
  'stinkingCloudNausea',
].map((status) => ({ e: 'removeStatus', status }));
const burstDie: ValueExpr = { table: 'elementalBurstDie', by: { classLevel: 'monk' } };

export const subclassActions: ActionDef[] = [
  A.action('zealousPresence', {
    icon: 'zealous-presence',
    tags: [],
    economy: 'bonus',
    limits: { per: 'longRest', count: 1 },
    targeting: area(60, friendly),
    resolution: auto,
    outcomes: { always: [apply('zealousPresence', next, 'target')] },
  }),
  A.action('thirdEye', {
    icon: 'third-eye',
    tags: [],
    economy: 'bonus',
    limits: { per: 'shortRest', count: 1 },
    targeting: self,
    resolution: auto,
    outcomes: { always: [apply('thirdEye', { hours: 1 })] },
  }),
  A.action('psychicTeleportation', {
    icon: 'psychic-teleportation',
    tags: ['movement'],
    economy: 'bonus',
    costs: [cost('psionicDice')],
    targeting: point(40),
    resolution: auto,
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 40 } }] },
  }),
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
  ...modes(
    A.action('aspectOfTheWilds', {
      tags: [],
      economy: 'free',
      targeting: self,
      resolution: auto,
      limits: { per: 'longRest', count: 1 },
      outcomes: { always: form('aspect', 'Owl') },
    }),
    {
      owl: { outcomes: { always: form('aspect', 'Owl') } },
      panther: { outcomes: { always: form('aspect', 'Panther') } },
      salmon: { outcomes: { always: form('aspect', 'Salmon') } },
    },
  ),
  bonus('eagleFlight', self, [apply('dashing', turn), apply('disengaged', turn)], undefined, {
    all: [rage, stat('wildEagle')],
  }),
  bonus(
    'branchesOfTheTree',
    creature(10, ally),
    [temp({ table: 'treeVitalityDice', by: { classLevel: 'barbarian' } }, 'target')],
    undefined,
    rage,
  ),
  bonus('zealotHeal', self, [heal({ resourceDie: 'zealotDice' }, 'self')], 'zealotDice'),
  A.action('agileStrikes', {
    tags: ['attack', 'harmful'],
    economy: 'free',
    targeting: creature(5, enemy),
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: { onHit: [damage('bludgeoning', sum(inspiration, mod('dex')))] },
  }),
  shift('inspiringStep', 15),
  A.action('inspiringMovementStep', {
    tags: ['movement'],
    economy: 'bonus',
    costs: [cost('bardicInspiration')],
    targeting: creature(30, ally),
    resolution: auto,
    outcomes: {
      once: [grant('inspiringStep', turn)],
      always: [grant('inspiringStep', targetEnd, 'target')],
    },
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
  A.action('mantleOfMajesty', {
    tags: ['spell', 'harmful'],
    economy: 'bonus',
    costs: [cost('mantleOfMajesty')],
    targeting: creature(60, enemy),
    resolution: auto,
    spell: { level: 3, school: 'enchantment', components: ['V'], concentration: true, duration: minute },
    outcomes: {
      once: [apply('mantleOfMajesty', minute)],
      always: majestyEffect([apply('incapacitated', targetEnd, 'target')]),
    },
    variants: [
      A.variant('mantleOfMajesty', 'free', { costs: [cost('mantleOfMajesty')] }),
      A.variant('mantleOfMajesty', 'slot', { costs: [{ res: 'spellSlot', amount: 1, level: 3 }] }),
      A.variant('mantleOfMajesty', 'slot4', { costs: [{ res: 'spellSlot', amount: 1, level: 4 }] }),
    ],
  }),
  A.action('majestyCommand', {
    tags: ['harmful'],
    economy: 'bonus',
    requires: stat('mantleOfMajesty'),
    targeting: creature(60, enemy),
    resolution: auto,
    outcomes: { always: majestyEffect([apply('incapacitated', targetEnd, 'target')]) },
    variants: [
      A.variant('majestyCommand', 'halt', {
        outcomes: { always: majestyEffect([apply('incapacitated', targetEnd, 'target')]) },
      }),
      A.variant('majestyCommand', 'grovel', {
        outcomes: {
          always: majestyEffect([apply('prone', 'permanent', 'target'), apply('incapacitated', targetEnd, 'target')]),
        },
      }),
      A.variant('majestyCommand', 'flee', {
        outcomes: { always: majestyEffect([push(30), apply('incapacitated', targetEnd, 'target')]) },
      }),
    ],
  }),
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
  A.action('invokeDuplicity', {
    tags: [],
    economy: 'bonus',
    targeting: point(30),
    resolution: auto,
    costs: [cost('channelDivinity')],
    requires: { not: stat('duplicity') },
    outcomes: {
      once: [
        apply('duplicity', minute),
        { e: 'hazard', op: 'create', hazard: 'duplicate', at: 'point', radius: { m: 1.5 }, duration: { rounds: 11 } },
      ],
    },
  }),
  A.action('trickstersTransposition', {
    tags: ['movement'],
    economy: 'bonus',
    requires: stat('duplicity'),
    targeting: point(30),
    resolution: auto,
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }] },
  }),
  strike('warPriest', 'warPriest'),
  bonus('warBlessingShield', creature(60, friendly), [apply('shieldOfFaith', minute, 'target')], 'channelDivinity'),
  A.action('warBlessingWeapon', {
    tags: [],
    economy: 'bonus',
    costs: [cost('channelDivinity')],
    targeting: point(60),
    resolution: auto,
    outcomes: { once: [{ e: 'summon', creature: 'spiritualWeaponToken', duration: minute, controlledBy: 'self' }] },
  }),
  A.action('landsAid', {
    tags: ['harmful'],
    economy: 'action',
    costs: [cost('wildShape')],
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 60 }, size: { ft: 10 }, filter: enemy },
    resolution: save('con'),
    outcomes: {
      once: [grant('landsHealing')],
      onSaveFail: [damage('necrotic', { table: 'landsAidDice', by: { classLevel: 'druid' } })],
      onSaveSuccess: 'half',
    },
  }),
  A.action('landsHealing', {
    tags: [],
    economy: 'free',
    targeting: creature(60, friendly),
    resolution: auto,
    outcomes: { always: [heal({ table: 'landsAidDice', by: { classLevel: 'druid' } })] },
  }),
  A.action('beguilingMagic', {
    costs: [cost('beguilingMagic')],
    tags: ['harmful'],
    economy: 'free',
    targeting: creature(60, enemy),
    resolution: save('wis'),
    outcomes: { onSaveFail: [apply('beguiling_charmed', minute, 'target')] },
    variants: ['charmed', 'frightened'].map((condition) =>
      A.variant('beguilingMagic', condition, {
        outcomes: { onSaveFail: [apply(`beguiling_${condition}`, minute, 'target')] },
      }),
    ),
  }),
  A.action('naturalRecoveryCircle', {
    tags: ['spell', 'harmful'],
    spell: { level: 3, school: 'evocation', components: ['V', 'S', 'M'], duration: 'instant' },
    economy: 'action',
    limits: { per: 'longRest', count: 1 },
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 150 }, size: { ft: 20 } },
    resolution: save('dex'),
    outcomes: { onSaveFail: [damage('fire', die('8d6'))], onSaveSuccess: 'half' },
    variants: [
      A.variant('naturalRecoveryCircle', 'fire', {
        targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 150 }, size: { ft: 20 } },
        outcomes: { onSaveFail: [damage('fire', die('8d6'))], onSaveSuccess: 'half' },
      }),
      A.variant('naturalRecoveryCircle', 'lightning', {
        targeting: { type: 'area', shape: 'line', origin: 'self', size: { ft: 100 }, width: { ft: 5 } },
        outcomes: { onSaveFail: [damage('lightning', die('8d6'))], onSaveSuccess: 'half' },
      }),
      A.variant('naturalRecoveryCircle', 'ice', {
        requires: { p: 'hasTag', who: 'self', tag: 'druidLevel7' },
        spell: { level: 4, school: 'evocation', components: ['V', 'S', 'M'], duration: 'instant' },
        targeting: { type: 'area', shape: 'cylinder', origin: 'point', range: { ft: 300 }, size: { ft: 20 } },
        outcomes: {
          onSaveFail: [damage('bludgeoning', die('2d8')), damage('cold', die('4d6'))],
          onSaveSuccess: 'half',
        },
      }),
    ],
  }),
  bonus(
    'wrathOfTheSea',
    self,
    [
      branch(
        { p: 'hasFeature', who: 'self', feature: 'aquaticAffinity' },
        [apply('seaAuraWide', ten)],
        [apply('seaAura', ten)],
      ),
    ],
    'wildShape',
  ),
  A.action('seaPulse', {
    tags: ['harmful'],
    economy: 'bonus',
    requires: stat('seaAura'),
    targeting: creature(5, enemy),
    resolution: save('con'),
    outcomes: { onSaveFail: seaPulseEffects() },
  }),
  A.action('seaPulseWide', {
    tags: ['harmful'],
    economy: 'bonus',
    requires: stat('seaAuraWide'),
    targeting: creature(10, enemy),
    resolution: save('con'),
    outcomes: { onSaveFail: seaPulseEffects() },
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
    outcomes: { onHit: [damage('radiant', sum({ table: 'starDice', by: { classLevel: 'druid' } }, mod('wis')))] },
  }),
  shift('athleteShift', 15),
  A.action('psiPoweredLeap', {
    tags: ['movement'],
    economy: 'bonus',
    costs: [cost('psiLeapFree')],
    targeting: self,
    resolution: auto,
    outcomes: { always: [apply('psiPoweredLeap', turn)] },
    variants: [
      A.variant('psiPoweredLeap', 'free', { costs: [cost('psiLeapFree')] }),
      A.variant('psiPoweredLeap', 'die', { costs: [cost('psionicDice')] }),
    ],
  }),
  bonus(
    'handOfHealing',
    creature(5, friendly),
    [
      heal(sum(martial, mod('wis'))),
      branch({ p: 'hasFeature', who: 'self', feature: 'physiciansTouch' }, mercyCleanse),
    ],
    'focus',
  ),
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
  A.action('shadowStep', {
    icon: 'shadow-step',
    tags: ['movement'],
    economy: 'bonus',
    targeting: point(60),
    resolution: auto,
    outcomes: {
      once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 60 } }, apply('shadowStep', turn)],
    },
  }),
  bonus(
    'elementalAttunement',
    self,
    [
      apply('elementalStance', ten),
      branch({ p: 'hasFeature', who: 'self', feature: 'strideOfTheElements' }, [apply('strideOfTheElements', ten)]),
    ],
    'focus',
  ),
  A.action('improvedShadowStrike', {
    icon: 'improved-shadow-step',
    tags: ['attack', 'harmful'],
    economy: 'free',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: {
      onHit: [{ e: 'damage', type: 'bludgeoning', amount: sum(1, { abilityMod: 'attack' }) }],
    },
  }),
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
  A.action('environmentalBurst', {
    icon: 'environmental-burst',
    tags: ['harmful'],
    economy: 'action',
    costs: [cost('focus', 2)],
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 120 }, size: { ft: 20 } },
    resolution: { kind: 'save', ability: 'dex', dc: { formula: 'focus' } },
    outcomes: { onSaveFail: [damage('fire', burstDie)], onSaveSuccess: 'half' },
    variants: elements.map((type) =>
      A.variant('environmentalBurst', type, {
        outcomes: { onSaveFail: [damage(type, burstDie)], onSaveSuccess: 'half' },
      }),
    ),
  }),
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
  shift('avengerShift', 15),
  A.action('summonPrimalBeast', {
    tags: [],
    economy: 'action',
    costs: [cost('primalBond')],
    targeting: point(10),
    resolution: auto,
    outcomes: { once: primal.once },
  }),
  A.action('summonTrainedBeast', {
    tags: [],
    economy: 'action',
    costs: [cost('primalBond')],
    targeting: point(10),
    resolution: auto,
    outcomes: { once: trained.once },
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
  A.action('beastMaulForce', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: creature(5, enemy),
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        damage('force', sum(die('1d8'), 2, pb)),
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
    variants: [
      A.variant('beastMaulForce', 'force', {}),
      A.variant('beastMaulForce', 'slashing', {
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
    ],
  }),
  bonus('beastBonusDash', self, [apply('dashing', turn)]),
  bonus('beastBonusDisengage', self, [apply('disengaged', turn)]),
  bonus('beastBonusDodge', self, [apply('dodging', next)]),
  bonus('beastBonusHelp', creature(5, { any: [ally, enemy] }), [
    branch(ally, [apply('assisted', next, 'target')], [apply('distracted', next, 'target')]),
  ]),
  A.action('beguilingTwistStrike', {
    tags: ['harmful'],
    economy: 'free',
    targeting: creature(120, enemy),
    resolution: save('wis'),
    outcomes: { onSaveFail: [apply('irrationalFear', minute, 'target')] },
    variants: [
      A.variant('beguilingTwistStrike', 'frightened', {
        outcomes: { onSaveFail: [apply('irrationalFear', minute, 'target')] },
      }),
      A.variant('beguilingTwistStrike', 'charmed', {
        outcomes: { onSaveFail: [apply('charmed', minute, 'target')] },
      }),
    ],
  }),
  A.action('dreadfulStrike', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    costs: [cost('dreadfulStrikes')],
    limits: once,
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [damage('weapon', sum({ weaponDamage: 'main' }, { abilityMod: 'attack' })), damage('psychic', die('2d6'))],
    },
    variants: [
      A.variant('dreadfulStrike', 'melee', {}),
      A.variant('dreadfulStrike', 'ranged', {
        requires: { p: 'wielding', who: 'self', weapon: { range: 'ranged' } },
        targeting: { type: 'creature', range: { ft: 120 } },
        resolution: { kind: 'attack', attack: 'rangedWeapon' },
        outcomes: {
          onHit: [
            damage('weapon', sum({ weaponDamage: 'main' }, { abilityMod: 'attack' })),
            damage('psychic', die('2d6')),
          ],
        },
      }),
      A.variant('dreadfulStrike', 'meleeSudden', {
        requires: { p: 'hasFeature', who: 'self', feature: 'stalkersFlurry' },
        outcomes: {
          onHit: [
            damage('weapon', sum({ weaponDamage: 'main' }, { abilityMod: 'attack' })),
            damage('psychic', die('2d8')),
            { e: 'attack', with: 'main', target: 'chooseWithin', within: { ft: 5 } },
          ],
        },
      }),
      A.variant('dreadfulStrike', 'meleeFear', {
        requires: { p: 'hasFeature', who: 'self', feature: 'stalkersFlurry' },
        outcomes: {
          onHit: [
            damage('weapon', sum({ weaponDamage: 'main' }, { abilityMod: 'attack' })),
            damage('psychic', die('2d8')),
            {
              e: 'save',
              who: 'target',
              ability: 'wis',
              dc: { spellSave: 'self' },
              onFail: [apply('stalkersFear', next, 'target')],
            },
          ],
        },
      }),
      A.variant('dreadfulStrike', 'rangedSudden', {
        requires: {
          all: [
            { p: 'hasFeature', who: 'self', feature: 'stalkersFlurry' },
            { p: 'wielding', who: 'self', weapon: { range: 'ranged' } },
          ],
        },
        targeting: { type: 'creature', range: { ft: 120 } },
        resolution: { kind: 'attack', attack: 'rangedWeapon' },
        outcomes: {
          onHit: [
            damage('weapon', sum({ weaponDamage: 'main' }, { abilityMod: 'attack' })),
            damage('psychic', die('2d8')),
            { e: 'attack', with: 'rangedSudden', target: 'chooseWithin', within: { ft: 5 } },
          ],
        },
      }),
      A.variant('dreadfulStrike', 'rangedFear', {
        requires: {
          all: [
            { p: 'hasFeature', who: 'self', feature: 'stalkersFlurry' },
            { p: 'wielding', who: 'self', weapon: { range: 'ranged' } },
          ],
        },
        targeting: { type: 'creature', range: { ft: 120 } },
        resolution: { kind: 'attack', attack: 'rangedWeapon' },
        outcomes: {
          onHit: [
            damage('weapon', sum({ weaponDamage: 'main' }, { abilityMod: 'attack' })),
            damage('psychic', die('2d8')),
            {
              e: 'save',
              who: 'target',
              ability: 'wis',
              dc: { spellSave: 'self' },
              onFail: [apply('stalkersFear', next, 'target')],
            },
          ],
        },
      }),
    ],
  }),
  ...psychicBlade(false),
  ...psychicBlade(true),
  A.action('fastHandsPotion', {
    tags: [],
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
    tags: [],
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
  A.action('psionicSorcery', {
    tags: ['harmful'],
    economy: 'action',
    costs: [cost('sorceryPoints', 1)],
    targeting: creature(60, enemy),
    resolution: save('wis'),
    outcomes: { onSaveFail: [damage('psychic', die('3d6')), push(30)], onSaveSuccess: 'half' },
    variants: [
      A.variant('psionicSorcery', 'whispers', {
        costs: [cost('sorceryPoints', 1)],
        targeting: creature(60, enemy),
        resolution: save('wis'),
        outcomes: { onSaveFail: [damage('psychic', die('3d6')), push(30)], onSaveSuccess: 'half' },
      }),
      A.variant('psionicSorcery', 'calm', {
        costs: [cost('sorceryPoints', 2)],
        targeting: {
          type: 'area',
          shape: 'sphere',
          origin: 'point',
          range: { ft: 60 },
          size: { ft: 20 },
          filter: { p: 'creatureType', who: 'target', in: ['humanoid'] },
        },
        resolution: save('cha'),
        outcomes: {
          always: ['charmed', 'frightened', 'irrationalFear', 'hypnotized', 'turned'].map((status) => ({
            e: 'removeStatus',
            status,
          })),
          onSaveFail: [branch(enemy, [apply('charmed', minute, 'target')])],
        },
      }),
      A.variant('psionicSorcery', 'void', {
        costs: [cost('sorceryPoints', 3)],
        targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 150 }, size: { ft: 20 } },
        resolution: save('dex'),
        outcomes: {
          always: [damage('cold', die('2d6'))],
          onSaveFail: [damage('acid', die('2d6'))],
        },
      }),
      A.variant('psionicSorcery', 'lance', {
        requires: { p: 'hasTag', who: 'self', tag: 'sorcererLevel7' },
        costs: [cost('sorceryPoints', 4)],
        targeting: creature(120, enemy),
        resolution: save('int'),
        outcomes: {
          onSaveFail: [damage('psychic', die('7d6')), apply('incapacitated', next, 'target')],
          onSaveSuccess: 'half',
        },
      }),
    ],
  }),
  A.action('bastionOfLaw', {
    tags: [],
    economy: 'action',
    costs: [cost('sorceryPoints', 1)],
    targeting: creature(30, friendly),
    resolution: auto,
    outcomes: { always: [apply('bastionWard1', { untilRest: 'long' }, 'target')] },
    variants: bastionLevels.map((n) =>
      A.variant('bastionOfLaw', `sp${n}`, {
        costs: [cost('sorceryPoints', n)],
        outcomes: { always: [apply(`bastionWard${n}`, { untilRest: 'long' }, 'target')] },
      }),
    ),
  }),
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
  shift('mistyEscapeBlink', 30, 'teleport'),
  bonus('healingLight', creature(60, friendly), [heal({ resourceDie: 'healingLightDice' })], 'healingLightDice'),
  A.action('clairvoyantCombatant', {
    tags: ['harmful'],
    economy: 'bonus',
    costs: [cost('clairvoyantCombatant')],
    targeting: creature(60, enemy),
    resolution: save('wis'),
    outcomes: { onSaveFail: [apply('clairvoyantLink', minute, 'target')] },
  }),
  bonus('swiftIllusion', creature(30, enemy), [
    { e: 'useAction', action: 'minorIllusion', free: true, target: 'target' },
  ]),
  bonus('phantomDecoy', creature(60, enemy), [apply('distracted', next, 'target')]),
  A.action('phantasmalBeast', {
    tags: ['spell'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: point(60),
    resolution: auto,
    outcomes: { once: [{ e: 'summon', controlledBy: 'self', creature: 'phantasmalBeast', duration: { hours: 1 } }] },
    variants: [
      A.variant('phantasmalBeast', 'free', { costs: [cost('phantasmalBeastFree')] }),
      A.variant('phantasmalBeast', 'slot', { costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }] }),
    ],
    spell: {
      level: 2,
      school: 'illusion',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { hours: 1 },
    },
  }),
  A.action('phantasmalFey', {
    tags: ['spell'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: point(90),
    resolution: auto,
    outcomes: { once: [{ e: 'summon', controlledBy: 'self', creature: 'phantasmalFey', duration: { hours: 1 } }] },
    variants: [
      A.variant('phantasmalFey', 'free', { costs: [cost('phantasmalFeyFree')] }),
      A.variant('phantasmalFey', 'slot', { costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }] }),
    ],
    spell: {
      level: 3,
      school: 'illusion',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { hours: 1 },
    },
  }),
  A.action('phantasmalBeastStrike', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: creature(5, enemy),
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: { onHit: [damage('piercing', sum(die('1d8'), 4, { slotLevel: true }))] },
  }),
  A.action('phantasmalFeyStrike', {
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: creature(5, enemy),
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [damage('force', sum(die('2d6'), 3, { slotLevel: true }))],
    },
  }),
  A.action('phantasmalFeyStep', {
    tags: ['movement'],
    economy: 'bonus',
    targeting: point(30),
    resolution: auto,
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }] },
  }),
];

function seaPulseEffects(): Effect[] {
  return [
    damage('cold', { table: 'seaPulseDice', by: { abilityMod: 'wis' } }),
    branch({ p: 'size', who: 'target', cmp: '<=', size: 'large' }, [push(15)]),
  ];
}

const observer = (ft: number) => ({ observerWithin: { ft }, canSee: true });
const reaction = cost('reaction');
const attackDeclared: Condition = { p: 'action', tag: 'attack' };
const attackMiss: Condition = { p: 'outcome', is: 'miss' };
const hit: Condition = { p: 'outcome', is: 'hit' };
export const subclassActionPatches: Record<string, Partial<ActionDef>> = {
  summonFey: {
    variants: [
      A.variant('summonFey', 'standard', {}),
      A.variant('summonFey', 'free', {
        requires: { p: 'hasFeature', who: 'self', feature: 'feyReinforcements' },
        costs: [cost('feyReinforcements')],
      }),
      A.variant('summonFey', 'unfocused', {
        requires: { p: 'hasFeature', who: 'self', feature: 'feyReinforcements' },
        outcomes: { once: [{ e: 'summon', controlledBy: 'self', creature: 'feySpirit', duration: minute }] },
        spell: {
          level: 3,
          school: 'conjuration',
          components: ['V', 'S', 'M'],
          duration: minute,
          concentration: false,
        },
      }),
      A.variant('summonFey', 'freeUnfocused', {
        requires: { p: 'hasFeature', who: 'self', feature: 'feyReinforcements' },
        costs: [cost('feyReinforcements')],
        outcomes: { once: [{ e: 'summon', controlledBy: 'self', creature: 'feySpirit', duration: minute }] },
        spell: {
          level: 3,
          school: 'conjuration',
          components: ['V', 'S', 'M'],
          duration: minute,
          concentration: false,
        },
      }),
    ],
  },
  shadowStep: {
    variants: [
      A.variant('shadowStep', 'standard', {}),
      A.variant('shadowStep', 'improved', {
        requires: { p: 'hasFeature', who: 'self', feature: 'improvedShadowStep' },
        costs: [cost('focus')],
        outcomes: {
          once: [
            { e: 'move', who: 'self', kind: 'teleport', d: { ft: 60 } },
            apply('shadowStep', turn),
            grant('improvedShadowStrike', turn),
          ],
        },
      }),
    ],
  },
};

export const subclassReactions: ReactionDef[] = [
  A.reaction('heroicResolve', {
    if: { p: 'resource', who: 'self', res: 'heroicInspiration', atLeast: 1 },
    icon: 'indomitable',
    window: 'afterRoll',
    scope: 'self',
    prompt: 'ask',
    cost: [cost('heroicInspiration')],
    do: [{ e: 'adjustRoll', reroll: 'one', keep: 'new' }],
  }),
  A.reaction('illusorySelf', {
    icon: 'illusory-self',
    window: 'afterRoll',
    scope: 'self',
    if: { all: [relation('target', 'self'), { p: 'attack' }, { p: 'outcome', is: 'hit' }] },
    prompt: 'ask',
    cost: [reaction, cost('illusorySelf')],
    do: [{ e: 'adjustRoll', setD20: 1 }],
  }),
  A.reaction('branchesOfTheTree', {
    window: 'turnStart',
    scope: observer(30),
    if: { all: [rage, relation('attacker', 'enemy'), near('attacker', 30)] },
    cost: [reaction],
    prompt: 'ask',
    do: [
      {
        e: 'save',
        who: 'attacker',
        ability: 'str',
        dc: { formula: 'strength' },
        onFail: [
          {
            e: 'move',
            who: 'attacker',
            kind: 'teleport',
            d: { ft: 35 },
            from: 'self',
            onMove: [apply('worldTreeRooted', { until: 'endOfTurn', whose: 'attacker', which: 'current' }, 'attacker')],
          },
        ],
      },
    ],
  }),
  A.reaction('fanaticalFocus', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [rage, relation('target', 'self'), { p: 'outcome', is: 'saveFailed' }] },
    cost: [cost('fanaticalFocus')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [
      { e: 'adjustRoll', reroll: 'one', keep: 'new', add: { table: 'rageDamage', by: { classLevel: 'barbarian' } } },
    ],
  }),
  A.reaction('inspiringMovement', {
    window: 'afterRoll',
    scope: observer(5),
    if: { all: [hit, relation('attacker', 'enemy'), near('attacker', 5)] },
    cost: [reaction, cost('bardicInspiration')],
    prompt: 'ask',
    do: [
      apply('disengaged', { until: 'endOfTurn', whose: 'self', which: 'next' }),
      grant('inspiringStep', { until: 'endOfTurn', whose: 'self', which: 'next' }),
    ],
  }),
  A.reaction('valorDamage', {
    window: 'onHit',
    scope: 'self',
    if: { all: [relation('attacker', 'self'), stat('valorDie'), { p: 'attack', via: 'weapon' }] },
    cost: [],
    prompt: 'ask',
    do: [{ e: 'damage', to: 'target', type: 'weapon', amount: inspiration }, remove('valorDie')],
  }),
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
    do: [
      apply('sapped', { rounds: 1 }, 'attacker'),
      branch({ p: 'hasFeature', who: 'self', feature: 'improvedWardingFlare' }, [
        temp(sum(die('2d6'), mod('wis')), 'target'),
      ]),
    ],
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
  A.reaction('guidedStrikeAlly', {
    window: 'afterRoll',
    scope: observer(30),
    if: { all: [relation('attacker', 'ally'), near('attacker', 30), attackMiss] },
    cost: [reaction, cost('channelDivinity')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: 10 }],
  }),
  A.reaction('cosmicWeal', {
    window: 'afterRoll',
    scope: observer(30),
    if: {
      any: [
        { all: [relation('attacker', 'ally'), attackMiss] },
        { all: [relation('target', 'ally'), { p: 'outcome', is: 'saveFailed' }] },
      ],
    },
    cost: [reaction, cost('cosmicOmen')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: die('1d6') }],
  }),
  A.reaction('cosmicWealSelf', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      any: [
        { all: [relation('attacker', 'self'), attackMiss] },
        { all: [relation('target', 'self'), { p: 'outcome', is: 'saveFailed' }] },
      ],
    },
    cost: [reaction, cost('cosmicOmen')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: die('1d6') }],
  }),
  A.reaction('cosmicWoe', {
    window: 'afterRoll',
    scope: observer(30),
    if: {
      any: [
        { all: [relation('attacker', 'enemy'), hit] },
        { all: [relation('target', 'enemy'), { p: 'outcome', is: 'saveSucceeded' }] },
      ],
    },
    cost: [reaction, cost('cosmicOmen')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { mul: [die('1d6'), -1] } }],
  }),
  A.reaction('cosmicWoeCast', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        relation('attacker', 'self'),
        relation('target', 'enemy'),
        near('target', 30),
        { p: 'canSee', who: 'self', target: 'target' },
        { p: 'outcome', is: 'saveSucceeded' },
      ],
    },
    cost: [reaction, cost('cosmicOmen')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { mul: [die('1d6'), -1] } }],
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
  A.reaction('psionicStrike', {
    window: 'onHit',
    scope: 'self',
    if: { all: [relation('attacker', 'self'), attack, near('target', 30), { p: 'isOwnTurn', who: 'self' }] },
    cost: [cost('psionicDice')],
    limit: once,
    prompt: 'ask',
    do: [
      damage('force', psi),
      branch({ p: 'hasFeature', who: 'self', feature: 'telekineticAdept' }, [
        {
          e: 'save',
          who: 'target',
          ability: 'str',
          dc: { formula: 'psionic' },
          onFail: [apply('prone', 'permanent', 'target')],
        },
      ]),
    ],
  }),
  A.reaction('handOfHarm', {
    window: 'onHit',
    scope: 'self',
    if: { all: [relation('attacker', 'self'), { p: 'attack', via: 'unarmed' }] },
    cost: [cost('focus')],
    limit: once,
    prompt: 'ask',
    do: [
      damage('necrotic', sum(martial, mod('wis'))),
      branch({ p: 'hasFeature', who: 'self', feature: 'physiciansTouch' }, [
        apply('poisoned', { until: 'endOfTurn', whose: 'self', which: 'next' }, 'target'),
      ]),
    ],
  }),
  A.reaction('beguilingTwist', {
    window: 'afterRoll',
    scope: observer(120),
    if: { all: [{ p: 'outcome', is: 'saveSucceeded' }, charmFearSource] },
    cost: [reaction],
    prompt: 'ask',
    do: [grant('beguilingTwistStrike', { until: 'endOfTurn', whose: 'self', which: 'next' })],
  }),
  A.reaction('beguilingTwistSelf', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [{ p: 'outcome', is: 'saveSucceeded' }, charmFearSource] },
    cost: [reaction],
    prompt: 'ask',
    do: [grant('beguilingTwistStrike', { until: 'endOfTurn', whose: 'self', which: 'next' })],
  }),
  A.reaction('psiBolsteredKnack', {
    window: 'afterRoll',
    scope: 'self',
    if: relation('attacker', 'self'),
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
  ...bastionLevels.map((n) =>
    A.reaction(`bastionShield${n}`, {
      window: 'beforeDamage',
      scope: 'self',
      if: { all: [relation('target', 'self'), stat(`bastionWard${n}`)] },
      cost: [],
      prompt: 'ask',
      do: [{ e: 'modifyWindow', op: 'reduceDamage', amount: die(`${n}d8`) }, remove(`bastionWard${n}`)],
    }),
  ),
  A.reaction('bendLuckBoon', {
    window: 'afterRoll',
    scope: observer(120),
    if: {
      any: [
        { all: [relation('attacker', 'ally'), attackMiss] },
        { all: [relation('target', 'ally'), { p: 'outcome', is: 'saveFailed' }] },
      ],
    },
    cost: [reaction, cost('sorceryPoints')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: die('1d4') }],
  }),
  A.reaction('bendLuckBane', {
    window: 'afterRoll',
    scope: observer(120),
    if: {
      any: [
        { all: [relation('attacker', 'enemy'), hit] },
        { all: [relation('target', 'enemy'), { p: 'outcome', is: 'saveSucceeded' }] },
      ],
    },
    cost: [reaction, cost('sorceryPoints')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { mul: [die('1d4'), -1] } }],
  }),
  A.reaction('bendLuckCast', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        relation('attacker', 'self'),
        relation('target', 'enemy'),
        near('target', 120),
        { p: 'canSee', who: 'self', target: 'target' },
        { p: 'outcome', is: 'saveSucceeded' },
      ],
    },
    cost: [reaction, cost('sorceryPoints')],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { mul: [die('1d4'), -1] } }],
  }),
  A.reaction('mistyEscape', {
    window: 'afterDamage',
    scope: 'self',
    if: relation('target', 'self'),
    cost: [reaction],
    limit: { per: 'shortRest', count: 1 },
    prompt: 'ask',
    do: [
      apply('mistyEscapeVeil', next),
      grant('mistyEscapeBlink', { until: 'endOfTurn', whose: 'self', which: 'next' }),
    ],
  }),
  A.reaction('arcaneWard', {
    icon: 'projected-ward',
    window: 'beforeDamage',
    scope: 'self',
    if: { all: [relation('target', 'self'), { p: 'resource', who: 'self', res: 'arcaneWard', atLeast: 1 }] },
    cost: [],
    prompt: 'auto',
    do: [{ e: 'modifyWindow', op: 'reduceDamage', fromResource: 'arcaneWard' }],
  }),
  A.reaction('projectedWard', {
    icon: 'projected-ward',
    window: 'beforeDamage',
    scope: observer(30),
    if: { all: [ally, near('target', 30), { p: 'resource', who: 'self', res: 'arcaneWard', atLeast: 1 }] },
    cost: [reaction],
    prompt: 'ask',
    do: [{ e: 'modifyWindow', op: 'reduceDamage', fromResource: 'arcaneWard' }],
  }),
  // Metadata only; beforeRoll selects an actual stored face, even on checks and saves.
  A.reaction('portent', {
    window: 'beforeAttack',
    scope: 'self',
    if: relation('attacker', 'self'),
    cost: [cost('portentDice')],
    prompt: 'ask',
    do: [{ e: 'adjustRoll' }],
  }),
];
