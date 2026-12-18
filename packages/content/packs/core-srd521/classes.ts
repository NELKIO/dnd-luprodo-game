/**
 * Классы 1–3 уровней (Fighter, Rogue, Cleric — домен Жизни, Wizard — Evoker), виды и предыстории SRD 5.2.1.
 */
import type { BackgroundDef, ClassDef, ClassLevel, Grant, ListDef, SpeciesDef, SubclassDef } from '@luprodo/rules';
import type { WithProvenance } from '../../src/pack';
import { A, ROGUE_MARTIAL_WEAPONS } from './shared';

/** Ячейки полного заклинателя: максимум каждого круга по таблице `fullCasterSlotsN` и уровню класса. */
const fullCasterSlots = (classId: string): Grant[] =>
  [1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) => ({
    modifier: {
      m: 'resourceMax',
      res: 'spellSlot',
      level,
      add: { table: `fullCasterSlots${level}`, by: { classLevel: classId } },
    },
  }));

const fighterLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [
      { feature: 'fightingStyle' },
      { feature: 'weaponMastery' },
      { resource: 'secondWind', max: { table: 'secondWindUses', by: { classLevel: 'fighter' } } },
      { action: 'secondWind' },
    ],
    choices: [
      { c: 'feature', from: 'fightingStyles', count: 1, id: 'fightingStyle', replaceOn: 'levelUp' },
      {
        c: 'weaponMastery',
        count: { table: 'weaponMasteryFighter', by: { classLevel: 'fighter' } },
        kinds: {},
        swapOn: 'longRest',
      },
    ],
  },
  {
    level: 2,
    grants: [{ action: 'actionSurge' }, { resource: 'actionSurge', max: 1 }, { feature: 'tacticalMind' }],
  },
  { level: 3, choices: [{ c: 'subclass' }] },
];

const rogueLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [
      { feature: 'expertise' },
      { feature: 'sneakAttack' },
      { feature: 'thievesCant' },
      { feature: 'weaponMastery' },
    ],
    choices: [
      { c: 'expertise', from: 'rogueSkills', count: 2 },
      { c: 'weaponMastery', count: 2, kinds: {}, swapOn: 'longRest' },
    ],
  },
  { level: 2, grants: [{ feature: 'cunningAction' }] },
  { level: 3, grants: [{ action: 'steadyAim' }], choices: [{ c: 'subclass' }] },
];

const clericLevels: ClassLevel[] = [
  {
    level: 1,
    grants: fullCasterSlots('cleric'),
    choices: [
      { c: 'feature', from: 'divineOrders', count: 1, id: 'divineOrder' },
      { c: 'spells', from: 'clericCantrips', count: 3, maxLevel: 0 },
      { c: 'spells', from: 'clericSpells', count: 4, maxLevel: 1, prepared: true },
    ],
  },
  {
    level: 2,
    grants: [{ feature: 'channelDivinity' }],
    choices: [{ c: 'spells', from: 'clericSpells', count: 1, maxLevel: 1, prepared: true }],
  },
  {
    level: 3,
    choices: [{ c: 'subclass' }, { c: 'spells', from: 'clericSpells', count: 1, maxLevel: 2, prepared: true }],
  },
];

const wizardLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [...fullCasterSlots('wizard'), { feature: 'ritualAdept' }, { feature: 'arcaneRecovery' }],
    choices: [
      { c: 'spells', from: 'wizardCantrips', count: 3, maxLevel: 0 },
      { c: 'spells', from: 'wizardSpells', count: 6, maxLevel: 1 },
    ],
  },
  {
    level: 2,
    grants: [{ feature: 'scholar' }],
    choices: [
      { c: 'expertise', from: 'scholarSkills', count: 1 },
      { c: 'spells', from: 'wizardSpells', count: 2, maxLevel: 1 },
    ],
  },
  { level: 3, choices: [{ c: 'subclass' }, { c: 'spells', from: 'wizardSpells', count: 2, maxLevel: 2 }] },
];

export const classes: ClassDef[] = [
  A.cls('fighter', {
    hitDie: 10,
    primary: ['str', 'dex'],
    saves: ['str', 'con'],
    proficiencies: {
      armor: ['light', 'medium', 'heavy', 'shield'],
      weapons: ['simple', 'martial'],
      skills: { choose: 2, from: 'fighterSkills' },
    },
    subclassLevel: 3,
    levels: fighterLevels,
  }),
  A.cls('rogue', {
    hitDie: 8,
    primary: ['dex'],
    saves: ['dex', 'int'],
    proficiencies: {
      armor: ['light'],
      // 2024: простое оружие и воинское со свойством «фехтовальное» или «лёгкое». Владение сверяется по категории,
      // виду или id оружия — поэтому воинские виды перечислены поимённо.
      weapons: ['simple', ...ROGUE_MARTIAL_WEAPONS],
      tools: ['thievesTools'],
      skills: { choose: 4, from: 'rogueSkills' },
    },
    subclassLevel: 3,
    levels: rogueLevels,
  }),
  A.cls('cleric', {
    hitDie: 8,
    primary: ['wis'],
    saves: ['wis', 'cha'],
    proficiencies: {
      armor: ['light', 'medium', 'shield'],
      weapons: ['simple'],
      skills: { choose: 2, from: 'clericSkills' },
    },
    spellcasting: { ability: 'wis', progression: 'full', prepared: 'list' },
    subclassLevel: 3,
    levels: clericLevels,
  }),
  A.cls('wizard', {
    hitDie: 6,
    primary: ['int'],
    saves: ['int', 'wis'],
    proficiencies: { armor: [], weapons: ['simple'], skills: { choose: 2, from: 'wizardSkills' } },
    spellcasting: { ability: 'int', progression: 'full', prepared: 'book' },
    subclassLevel: 3,
    levels: wizardLevels,
  }),
];

export const subclasses: SubclassDef[] = [
  A.subclass('lifeDomain', {
    classId: 'cleric',
    levels: [
      {
        level: 3,
        grants: [{ feature: 'discipleOfLife' }, { feature: 'lifeDomainSpells' }, { feature: 'preserveLife' }],
      },
    ],
  }),
  A.subclass('evoker', {
    classId: 'wizard',
    levels: [{ level: 3, grants: [{ feature: 'evocationSavant' }, { feature: 'potentCantrip' }] }],
  }),
];

export const species: SpeciesDef[] = [
  A.species('human', {
    size: ['medium', 'small'],
    speed: { ft: 30 },
    traits: ['resourceful', 'skillful', 'versatile'],
  }),
  A.species('tiefling', {
    size: ['medium', 'small'],
    speed: { ft: 30 },
    traits: ['darkvision', 'infernalLegacy', 'otherworldlyPresence'],
  }),
  A.species('gnome', { size: ['small'], speed: { ft: 30 }, traits: ['darkvision', 'gnomishCunning'] }),
];

export const backgrounds: BackgroundDef[] = [
  A.background('criminal', {
    abilities: ['dex', 'con', 'int'],
    originFeat: 'alert',
    skills: ['sleightOfHand', 'stealth'],
    tool: 'thievesTools',
    equipment: { packages: ['criminalKit'], orGold: 50 },
  }),
  A.background('sage', {
    abilities: ['con', 'int', 'wis'],
    originFeat: 'magicInitiate',
    skills: ['arcana', 'history'],
    tool: 'calligrapherSupplies',
    equipment: { packages: ['sageKit'], orGold: 50 },
  }),
];

export const lists: WithProvenance<ListDef>[] = [
  A.list('fighterSkills', [
    'acrobatics',
    'animalHandling',
    'athletics',
    'history',
    'insight',
    'intimidation',
    'perception',
    'persuasion',
    'survival',
  ]),
  A.list('rogueSkills', [
    'acrobatics',
    'athletics',
    'deception',
    'insight',
    'intimidation',
    'investigation',
    'perception',
    'persuasion',
    'sleightOfHand',
    'stealth',
  ]),
  A.list('clericSkills', ['history', 'insight', 'medicine', 'persuasion', 'religion']),
  A.list('wizardSkills', ['arcana', 'history', 'insight', 'investigation', 'medicine', 'nature', 'religion']),
  A.list('scholarSkills', ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion']),
  A.list('fightingStyles', ['defense']),
  A.list('divineOrders', ['divineOrderProtector', 'divineOrderThaumaturge']),
  A.list('clericCantrips', ['sacredFlame']),
  A.list('clericSpells', ['bless', 'cureWounds', 'guidingBolt', 'healingWord', 'holdPerson', 'spiritualWeapon']),
  A.list('wizardCantrips', ['fireBolt', 'rayOfFrost']),
  A.list('wizardSpells', [
    'burningHands',
    'grease',
    'magicMissile',
    'shield',
    'holdPerson',
    'mistyStep',
    'scorchingRay',
  ]),
  A.list('criminalKit', ['dagger', 'dagger', 'thievesTools']),
  A.list('sageKit', ['quarterstaff', 'spellbook']),
];
