import type { Ability, ActionId, ContentBundle, Skill } from '@luprodo/rules';
import type { CharacterDraft } from './builder';
import { spellLevel, unique } from './catalog';

interface Profile {
  subclass: string;
  background: string;
  base: Record<Ability, number>;
  bonuses: Partial<Record<Ability, number>>;
  skills: Skill[];
  expertise?: Skill[];
  origin?: string;
  lineage?: string;
  style?: string;
  // Unlisted slots increase the primary score, then the secondary score.
  feats: Partial<Record<number, [string, Ability?]>>;
  secondary: Ability;
  cantrips?: ActionId[];
  spells?: ActionId[][];
}

const scores = (str: number, dex: number, con: number, int: number, wis: number, cha: number) => ({
  str,
  dex,
  con,
  int,
  wis,
  cha,
});

// Each row is a priority queue within one circle, not an unconditional grant.
const arcane = [
  ['shield', 'magicMissile', 'mageArmor', 'chromaticOrb', 'grease', 'thunderwave', 'iceKnife', 'sleep'],
  ['mistyStep', 'web', 'scorchingRay', 'mirrorImage', 'invisibility', 'holdPerson'],
  ['fireball', 'counterspell', 'lightningBolt', 'haste', 'hypnoticPattern', 'fly'],
  ['wallOfFire', 'iceStorm', 'banishment', 'summonElemental', 'polymorph', 'dimensionDoor'],
  ['wallOfForce', 'coneOfCold', 'synapticStatic', 'holdMonster', 'wallOfStone'],
  ['chainLightning', 'disintegrate', 'globeOfInvulnerability', 'sunbeam', 'massSuggestion'],
  ['forcecage', 'fingerOfDeath', 'delayedBlastFireball', 'reverseGravity', 'prismaticSpray'],
  ['powerWordStun', 'maze', 'sunburst', 'mindBlank', 'dominateMonster'],
  ['meteorSwarm', 'timeStop', 'bladeOfDisaster', 'powerWordKill'],
];
const wards = [
  ['shield', 'mageArmor', 'magicMissile', 'grease', 'protectionFromEvilAndGood', 'sleep'],
  ['web', 'mistyStep', 'mirrorImage', 'invisibility', 'holdPerson'],
  ['counterspell', 'hypnoticPattern', 'fireball', 'dispelMagic', 'slow'],
  ['banishment', 'polymorph', 'resilientSphere', 'dimensionDoor', 'greaterInvisibility'],
  ['wallOfForce', 'synapticStatic', 'holdMonster', 'wallOfStone'],
  ['globeOfInvulnerability', 'massSuggestion', 'disintegrate', 'scatter'],
  ['forcecage', 'reverseGravity', 'whirlwind', 'fingerOfDeath'],
  ['mindBlank', 'maze', 'powerWordStun', 'antimagicField'],
  ['foresight', 'timeStop', 'psychicScream'],
];

export const iconicBoons: Record<string, [string, Ability]> = {
  fighter: ['boonOfCombatProwess', 'str'],
  barbarian: ['boonOfIrresistibleOffense', 'str'],
  paladin: ['boonOfFortitude', 'cha'],
  ranger: ['boonOfTruesight', 'dex'],
  rogue: ['boonOfTheNightSpirit', 'dex'],
  monk: ['boonOfSpeed', 'dex'],
  wizard: ['boonOfSpellRecall', 'int'],
  cleric: ['boonOfRecovery', 'wis'],
  druid: ['boonOfFortitude', 'wis'],
  bard: ['boonOfFate', 'cha'],
  sorcerer: ['boonOfDimensionalTravel', 'cha'],
  warlock: ['boonOfTheNightSpirit', 'cha'],
};

export const profiles: Record<string, Profile> = {
  fighter: {
    subclass: 'battleMaster',
    background: 'soldier',
    origin: 'tough',
    style: 'dueling',
    base: scores(15, 12, 15, 8, 13, 8),
    bonuses: { str: 2, con: 1 },
    secondary: 'con',
    skills: ['perception', 'insight', 'survival'],
    feats: { 4: ['sentinel', 'str'], 8: ['heavyArmorMaster', 'con'], 12: ['speedy', 'con'], 14: ['resilient', 'wis'] },
  },
  barbarian: {
    subclass: 'berserker',
    background: 'soldier',
    base: scores(15, 14, 15, 8, 10, 8),
    bonuses: { str: 2, con: 1 },
    secondary: 'con',
    skills: ['perception', 'survival'],
    feats: { 4: ['greatWeaponMaster', 'str'], 12: ['tough'] },
  },
  paladin: {
    subclass: 'oathOfDevotion',
    background: 'soldier',
    origin: 'tough',
    style: 'defense',
    base: scores(15, 8, 15, 8, 8, 15),
    bonuses: { str: 2, con: 1 },
    secondary: 'cha',
    skills: ['persuasion', 'insight', 'religion'],
    feats: { 4: ['greatWeaponMaster', 'str'], 12: ['warCaster', 'cha'] },
    spells: [
      ['divineSmite', 'bless', 'shieldOfFaith', 'cureWounds', 'searingSmite', 'command', 'wrathfulSmite'],
      ['aid', 'shiningSmite', 'lesserRestoration', 'magicWeapon', 'prayerOfHealing'],
      ['auraOfVitality', 'crusadersMantle', 'revivify', 'dispelMagic'],
      ['staggeringSmite', 'deathWard', 'auraOfPurity', 'auraOfLife', 'banishment'],
    ],
  },
  ranger: {
    subclass: 'hunter',
    background: 'guide',
    origin: 'alert',
    lineage: 'elfWood',
    style: 'archery',
    base: scores(8, 15, 14, 10, 14, 10),
    bonuses: { dex: 2, con: 1 },
    secondary: 'wis',
    skills: ['perception', 'insight', 'investigation', 'nature'],
    expertise: ['stealth', 'perception'],
    feats: { 4: ['sharpshooter', 'dex'], 12: ['resilient', 'con'] },
    spells: [
      ['huntersMark', 'goodberry', 'cureWounds', 'entangle', 'hailOfThorns', 'ensnaringStrike'],
      ['spikeGrowth', 'passWithoutTrace', 'aid', 'summonBeast', 'lesserRestoration'],
      ['conjureAnimals', 'summonFey', 'lightningArrow', 'revivify'],
      ['freedomOfMovement', 'conjureWoodlandBeings', 'summonElemental', 'graspingVine'],
    ],
  },
  rogue: {
    subclass: 'assassin',
    background: 'criminal',
    origin: 'tough',
    base: scores(8, 15, 14, 10, 14, 10),
    bonuses: { dex: 2, con: 1 },
    secondary: 'con',
    skills: ['perception', 'acrobatics', 'deception', 'investigation', 'insight'],
    expertise: ['stealth', 'perception', 'acrobatics', 'sleightOfHand'],
    feats: { 4: ['defensiveDuelist', 'dex'], 10: ['speedy', 'con'], 12: ['tough'] },
  },
  monk: {
    subclass: 'openHand',
    background: 'guide',
    origin: 'tough',
    base: scores(8, 15, 15, 8, 15, 8),
    bonuses: { dex: 1, con: 1, wis: 1 },
    secondary: 'wis',
    skills: ['acrobatics', 'insight', 'perception'],
    feats: {},
  },
  wizard: {
    subclass: 'evoker',
    background: 'sage',
    origin: 'alert',
    lineage: 'elfHigh',
    base: scores(8, 14, 14, 15, 12, 8),
    bonuses: { int: 2, con: 1 },
    secondary: 'con',
    skills: ['investigation', 'insight', 'perception'],
    expertise: ['arcana', 'investigation'],
    feats: { 4: ['warCaster', 'int'], 12: ['resilient', 'con'] },
    cantrips: ['fireBolt', 'mindSliver', 'rayOfFrost', 'shockingGrasp', 'tollTheDead', 'acidSplash', 'bladeWard'],
    spells: arcane,
  },
  cleric: {
    subclass: 'lifeDomain',
    background: 'acolyte',
    origin: 'tough',
    base: scores(15, 8, 15, 8, 15, 8),
    bonuses: { wis: 2, cha: 1 },
    secondary: 'con',
    skills: ['medicine', 'persuasion', 'perception'],
    feats: { 4: ['warCaster', 'wis'], 12: ['resilient', 'con'] },
    cantrips: ['sacredFlame', 'guidance', 'tollTheDead', 'wordOfRadiance', 'resistance', 'spareTheDying', 'bladeWard'],
    spells: [
      ['bless', 'healingWord', 'guidingBolt', 'shieldOfFaith', 'sanctuary', 'cureWounds', 'command'],
      ['aid', 'spiritualWeapon', 'holdPerson', 'lesserRestoration', 'blindnessDeafness'],
      ['spiritGuardians', 'massHealingWord', 'dispelMagic', 'auraOfVitality', 'revivify'],
      ['banishment', 'deathWard', 'guardianOfFaith', 'freedomOfMovement', 'auraOfPurity'],
      ['massCureWounds', 'flameStrike', 'holyWeapon', 'summonCelestial'],
      ['heal', 'harm', 'bladeBarrier'],
      ['conjureCelestial', 'fireStorm', 'divineWord'],
      ['holyAura', 'sunburst'],
      ['massHeal', 'powerWordHeal'],
    ],
  },
  druid: {
    subclass: 'moon',
    background: 'hermit',
    lineage: 'elfWood',
    base: scores(8, 14, 15, 10, 15, 8),
    bonuses: { wis: 2, con: 1 },
    secondary: 'con',
    skills: ['perception', 'survival', 'nature'],
    feats: { 4: ['warCaster', 'wis'], 12: ['tough'] },
    cantrips: ['shillelagh', 'starryWisp', 'produceFlame', 'thornWhip', 'guidance'],
    spells: [
      ['entangle', 'healingWord', 'faerieFire', 'goodberry', 'cureWounds', 'thunderwave'],
      ['moonbeam', 'spikeGrowth', 'passWithoutTrace', 'heatMetal', 'summonBeast'],
      ['callLightning', 'conjureAnimals', 'dispelMagic', 'summonFey', 'revivify'],
      ['polymorph', 'fountOfMoonlight', 'wallOfFire', 'conjureWoodlandBeings'],
      ['wallOfStone', 'coneOfCold', 'massCureWounds'],
      ['heal', 'conjureFey', 'sunbeam'],
      ['fireStorm', 'reverseGravity', 'whirlwind'],
      ['sunburst', 'befuddlement'],
      ['foresight', 'stormOfVengeance'],
    ],
  },
  bard: {
    subclass: 'lore',
    background: 'merchant',
    lineage: 'elfHigh',
    base: scores(8, 14, 14, 8, 12, 15),
    bonuses: { cha: 2, con: 1 },
    secondary: 'dex',
    skills: ['perception', 'performance', 'stealth', 'deception'],
    expertise: ['persuasion', 'perception', 'insight', 'performance'],
    feats: { 4: ['warCaster', 'cha'], 12: ['resilient', 'con'] },
    cantrips: ['viciousMockery', 'mindSliver', 'starryWisp', 'minorIllusion'],
    spells: [
      ['healingWord', 'faerieFire', 'shield', 'dissonantWhispers', 'thunderwave', 'cureWounds'],
      ['shatter', 'holdPerson', 'invisibility', 'heatMetal'],
      ['hypnoticPattern', 'massHealingWord', 'slow', 'dispelMagic'],
      ['polymorph', 'dimensionDoor', 'greaterInvisibility'],
      ['synapticStatic', 'wallOfForce', 'holdMonster'],
      ['massSuggestion', 'ottoIrresistibleDance', 'heal'],
      ['forcecage', 'powerWordFortify', 'prismaticSpray'],
      ['powerWordStun', 'dominateMonster'],
      ['powerWordHeal', 'psychicScream', 'foresight'],
    ],
  },
  sorcerer: {
    subclass: 'draconic',
    background: 'merchant',
    lineage: 'tieflingInfernal',
    base: scores(8, 14, 13, 9, 13, 15),
    bonuses: { cha: 2, con: 1 },
    secondary: 'dex',
    skills: ['arcana', 'deception'],
    feats: { 4: ['elementalAdept', 'cha'], 12: ['resilient', 'wis'] },
    cantrips: [
      'fireBolt',
      'sorcerousBurst',
      'mindSliver',
      'rayOfFrost',
      'shockingGrasp',
      'acidSplash',
      'minorIllusion',
    ],
    spells: [
      ['shield', 'chromaticOrb', 'magicMissile', 'burningHands', 'mageArmor'],
      ['mistyStep', 'scorchingRay', 'web', 'mirrorImage'],
      ['fireball', 'counterspell', 'haste', 'lightningBolt'],
      ['wallOfFire', 'banishment', 'polymorph', 'dimensionDoor'],
      ['synapticStatic', 'coneOfCold', 'holdMonster'],
      ['chainLightning', 'disintegrate', 'globeOfInvulnerability'],
      ['delayedBlastFireball', 'fireStorm', 'fingerOfDeath'],
      ['sunburst', 'powerWordStun', 'incendiaryCloud'],
      ['psychicScream', 'meteorSwarm', 'powerWordKill'],
    ],
  },
  warlock: {
    subclass: 'fiend',
    background: 'merchant',
    lineage: 'tieflingInfernal',
    base: scores(8, 14, 15, 8, 10, 15),
    bonuses: { cha: 2, con: 1 },
    secondary: 'dex',
    skills: ['intimidation', 'arcana'],
    feats: { 4: ['spellSniper', 'cha'], 12: ['tough'] },
    cantrips: ['eldritchBlast', 'mindSliver', 'chillTouch', 'tollTheDead'],
    spells: [
      ['hex', 'armorOfAgathys', 'hellishRebuke', 'hideousLaughter'],
      ['mistyStep', 'mirrorImage', 'invisibility'],
      ['counterspell', 'hungerOfHadar', 'hypnoticPattern', 'fly'],
      ['shadowOfMoil', 'dimensionDoor', 'banishment'],
      ['synapticStatic', 'holdMonster'],
    ],
  },
};

export const maneuvers = [
  'maneuverMenacingAttack',
  'maneuverPrecisionAttack',
  'maneuverTripAttack',
  'maneuverRiposte',
  'maneuverPushingAttack',
  'maneuverLungingAttack',
  'maneuverEvasiveFootwork',
  'maneuverDisarmingAttack',
  'maneuverGoadingAttack',
];
export const invocations = [
  'pactOfTheBlade',
  'agonizingBlast',
  'repellingBlast',
  'thirstingBlade',
  'eldritchMind',
  'eldritchSmite',
  'lifedrinker',
  'devouringBlade',
  'witchSight',
];
export const metamagic = ['metamagicQuickened', 'metamagicEmpowered', 'metamagicHeightened', 'metamagicCareful'];
export const arcanum = { 6: 'circleOfDeath', 7: 'fingerOfDeath', 8: 'powerWordStun', 9: 'powerWordKill' } as const;
export const discoveries = ['counterspell', 'fireball', 'spiritGuardians', 'wallOfForce', 'shield'];

/** Retain legal player picks first, even if a later level also grants one for free. */
export function select<T extends string>(
  pool: T[],
  limit: number,
  kept: T[] = [],
  preferred: T[] = [],
  fill = true,
): T[] {
  const allowed = new Set(pool);
  return unique(fill ? [...kept, ...preferred, ...pool] : kept)
    .filter((id) => allowed.has(id))
    .slice(0, limit);
}

/** One signature per available circle before seconds. A full book and daily preparations use the same priorities. */
export function chooseSpells(
  content: ContentBundle,
  d: Pick<CharacterDraft, 'classId' | 'subclassId' | 'id'>,
  pool: ActionId[],
  limit: number,
  pinned: ActionId[],
  kept: ActionId[] = [],
  fill = true,
) {
  if (!limit || !fill) return select(pool, limit, kept, [], false);
  const warden = d.subclassId === 'bellWarden';
  const priorities = warden ? wards : (profiles[d.classId]?.spells ?? arcane);
  const allowed = new Set(pool.filter((id) => !pinned.includes(id) && !(warden && id === 'spiritGuardians')));
  const rows = priorities.map((row) => row.filter((id) => allowed.has(id))).reverse();
  const signature =
    d.classId !== 'wizard'
      ? []
      : warden
        ? ['counterspell', 'web', 'fireball']
        : d.id === 'duelist'
          ? ['fireball', 'lightningBolt', 'haste', 'counterspell']
          : [
              'fireball',
              'counterspell',
              'lightningBolt',
              'mageArmor',
              'wallOfFire',
              'iceStorm',
              'banishment',
              'summonElemental',
            ];
  const ranked: string[] = [];
  const depth = Math.max(...rows.map((row) => row.length));
  for (let i = 0; i < depth; i++) {
    for (const row of rows) {
      const id = row[i];
      if (id) ranked.push(id);
    }
    if (!i) ranked.push(...signature.filter((id) => allowed.has(id)));
  }
  // A grant can change the best pick in a row. Never spend the last new slot on a circle already covered.
  const covered = new Set(kept.map((id) => spellLevel(content, id)));
  const missing = rows.flatMap(([id]) => (id && !covered.has(spellLevel(content, id)) ? [id] : []));
  return select([...allowed, ...kept.filter((id) => pool.includes(id))], limit, kept, [...missing, ...ranked]);
}
