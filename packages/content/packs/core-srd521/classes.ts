/**
 * Классы 1–18 уровней, виды и предыстории SRD 5.2.1.
 */
import type { BackgroundDef, ClassDef, ClassLevel, Grant, ListDef, SpeciesDef, SubclassDef } from '@luprodo/rules';
import type { WithProvenance } from '../../src/pack';
import { eighthList } from './eighth';
import { ninthList } from './ninth';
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

const featChoice = { c: 'feature', id: 'feat', from: 'levelFourFeats', count: 1 } as const;
const fourth: ClassLevel = { level: 4, choices: [featChoice] };
const eighth: ClassLevel = { level: 8, choices: [featChoice] };
const twelfth: ClassLevel = { level: 12, choices: [featChoice] };
const fourteenth: ClassLevel = { level: 14, choices: [featChoice] };
const sixteenth: ClassLevel = { level: 16, choices: [featChoice] };
const ninthChoice = (id: string) => ({
  c: 'spells' as const,
  from: `${id}Spells`,
  count: id === 'wizard' ? 2 : 1,
  maxLevel: 9,
  prepared: id !== 'wizard',
});
const extraAttack: ClassLevel = { level: 5, grants: [{ feature: 'extraAttack' }] };
function casterLevels(id: 'wizard' | 'cleric'): ClassLevel[] {
  const count = id === 'wizard' ? 2 : 1;
  const prepared = id === 'cleric';
  const cantripList = id === 'cleric' ? 'clericCoreCantrips' : `${id}Cantrips`;
  return [
    {
      level: 4,
      choices: [
        featChoice,
        { c: 'spells', from: cantripList, count: 1, maxLevel: 0 },
        { c: 'spells', from: `${id}Spells`, count, maxLevel: 2, prepared },
      ],
    },
    {
      level: 5,
      ...(id === 'cleric' ? { grants: [{ feature: 'searUndead' }] } : {}),
      choices: [{ c: 'spells', from: `${id}Spells`, count: 2, maxLevel: 3, prepared }],
    },
    { level: 6, choices: [{ c: 'spells', from: `${id}Spells`, count, maxLevel: 3, prepared }] },
    {
      level: 7,
      ...(id === 'cleric' ? { grants: [{ feature: 'blessedStrikes' }] } : {}),
      choices: [
        ...(id === 'cleric'
          ? [{ c: 'feature' as const, id: 'blessedStrikes', from: 'blessedStrikesOptions', count: 1 }]
          : []),
        { c: 'spells', from: `${id}Spells`, count, maxLevel: 4, prepared },
      ],
    },
    {
      level: 8,
      choices: [featChoice, { c: 'spells', from: `${id}Spells`, count, maxLevel: 4, prepared }],
    },
    { level: 9, choices: [{ c: 'spells', from: `${id}Spells`, count: 2, maxLevel: 5, prepared }] },
    {
      level: 10,
      grants: id === 'cleric' ? [{ feature: 'divineIntervention' }] : [],
      choices: [
        { c: 'spells', from: cantripList, count: 1, maxLevel: 0 },
        { c: 'spells', from: `${id}Spells`, count, maxLevel: 5, prepared },
      ],
    },
    { level: 11, choices: [{ c: 'spells', from: `${id}Spells`, count, maxLevel: 6, prepared }] },
    id === 'wizard'
      ? {
          level: 12,
          choices: [featChoice, { c: 'spells', from: 'wizardSpells', count: 2, maxLevel: 6, prepared: false }],
        }
      : twelfth,
    { level: 13, choices: [{ c: 'spells', from: `${id}Spells`, count, maxLevel: 7, prepared }] },
    id === 'cleric'
      ? { level: 14, grants: [{ feature: 'improvedBlessedStrikes' }] }
      : { level: 14, choices: [{ c: 'spells', from: 'wizardSpells', count: 2, maxLevel: 7, prepared: false }] },
    { level: 15, choices: [{ c: 'spells', from: `${id}Spells`, count, maxLevel: 8, prepared }] },
    id === 'wizard'
      ? {
          level: 16,
          choices: [featChoice, { c: 'spells', from: 'wizardSpells', count: 2, maxLevel: 8, prepared: false }],
        }
      : sixteenth,
    { level: 17, choices: [ninthChoice(id)] },
    id === 'wizard'
      ? {
          level: 18,
          grants: [{ feature: 'spellMastery' }],
          choices: [ninthChoice(id), { c: 'spellMastery', from: 'wizardSpells' }],
        }
      : { level: 18, choices: [ninthChoice(id)] },
  ];
}
function halfCaster(id: 'paladin' | 'ranger'): ClassLevel[] {
  const holy = id === 'paladin';
  const spells = (count: number, maxLevel = 1) => ({
    c: 'spells' as const,
    from: `${id}Spells`,
    count,
    maxLevel,
    prepared: true,
  });
  return [
    {
      level: 1,
      grants: [
        { feature: 'weaponMastery' },
        { feature: holy ? 'layOnHands' : 'favoredEnemy' },
        ...[1, 2, 3, 4, 5].map(
          (level): Grant => ({
            modifier: {
              m: 'resourceMax',
              res: 'spellSlot',
              level,
              add: { table: `halfCasterSlots${level}`, by: { classLevel: id } },
            },
          }),
        ),
      ],
      choices: [{ c: 'weaponMastery', count: 2, kinds: {}, swapOn: 'longRest' }, spells(2)],
    },
    {
      level: 2,
      grants: [{ feature: 'fightingStyle' }, ...(holy ? [{ feature: 'paladinsSmite' }] : [])],
      choices: [
        {
          c: 'feature',
          id: 'fightingStyle',
          from: holy ? 'fightingStyles' : 'rangerStyles',
          count: 1,
          replaceOn: 'levelUp',
        },
        spells(1),
      ],
    },
    { level: 3, choices: [{ c: 'subclass' }, spells(1)] },
    { level: 4, choices: [featChoice, spells(1)] },
    { ...extraAttack, choices: [spells(1, 2)] },
    { level: 6, grants: [{ feature: holy ? 'auraOfProtection' : 'roving' }] },
    { level: 7, choices: [spells(1, 2)] },
    { level: 8, choices: [featChoice, spells(1, 2)] },
    {
      level: 9,
      grants: holy ? [{ feature: 'abjureFoes' }] : [{ feature: 'expertiseRanger' }],
      choices: [spells(1, 3), ...(holy ? [] : [{ c: 'expertise' as const, from: 'rangerSkills', count: 2 }])],
    },
    { level: 10, grants: holy ? [{ feature: 'auraOfCourage' }] : [{ feature: 'tireless' }] },
    {
      level: 11,
      grants: holy ? [{ feature: 'radiantStrikes' }, { resource: 'channelDivinity', max: 3 }] : [],
      choices: [spells(1, 3)],
    },
    twelfth,
    { level: 13, grants: holy ? [] : [{ feature: 'relentlessHunter' }], choices: [spells(1, 4)] },
    { level: 14, grants: [{ feature: holy ? 'restoringTouch' : 'naturesVeil' }] },
    { level: 15, choices: [spells(1, 4)] },
    sixteenth,
    { level: 17, grants: holy ? [] : [{ feature: 'preciseHunter' }], choices: [spells(2, 5)] },
    { level: 18, grants: [{ feature: holy ? 'auraExpansion' : 'feralSenses' }] },
  ];
}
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
      { c: 'spells', from: 'clericCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'clericCoreCantrips', count: 2, maxLevel: 0 },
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

/** Только ячейки Договора; Мистические арканумы VI–IX расходуются отдельно. */
const pactCasterSlots = (classId: string): Grant[] =>
  [1, 2, 3, 4, 5].map((level) => ({
    modifier: {
      m: 'resourceMax',
      res: 'spellSlot',
      level,
      add: { table: `pactSlots${level}`, by: { classLevel: classId } },
    },
  }));

const barbarianLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [{ feature: 'rage' }, { feature: 'unarmoredDefenseBarbarian' }, { feature: 'weaponMastery' }],
    choices: [
      {
        c: 'weaponMastery',
        count: { table: 'weaponMasteryBarbarian', by: { classLevel: 'barbarian' } },
        kinds: {},
        swapOn: 'longRest',
      },
    ],
  },
  { level: 2, grants: [{ feature: 'dangerSense' }, { feature: 'recklessAttack' }] },
  { level: 3, choices: [{ c: 'subclass' }] },
  fourth,
  { level: 5, grants: [{ feature: 'extraAttack' }, { feature: 'fastMovement' }] },
  { level: 6 },
  { level: 7, grants: [{ feature: 'feralInstinct' }, { feature: 'instinctivePounce' }] },
  eighth,
  { level: 9, grants: [{ feature: 'brutalStrike' }] },
  { level: 10 },
  { level: 11, grants: [{ feature: 'relentlessRage' }] },
  twelfth,
  { level: 13, grants: [{ feature: 'improvedBrutalStrike' }] },
  { level: 14 },
  { level: 15, grants: [{ feature: 'persistentRage' }] },
  sixteenth,
  { level: 17, grants: [{ feature: 'brutalStrikeMastery' }] },
  { level: 18, grants: [{ feature: 'indomitableMight' }] },
];

const bardLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [...fullCasterSlots('bard'), { feature: 'bardicInspiration' }],
    choices: [
      { c: 'spells', from: 'bardCantrips', count: 2, maxLevel: 0 },
      { c: 'spells', from: 'bardSpells', count: 4, maxLevel: 1, prepared: true },
    ],
  },
  {
    level: 2,
    grants: [{ feature: 'expertise' }, { feature: 'jackOfAllTrades' }],
    choices: [
      { c: 'expertise', from: 'bardSkills', count: 2 },
      { c: 'spells', from: 'bardSpells', count: 1, maxLevel: 1, prepared: true },
    ],
  },
  {
    level: 3,
    choices: [{ c: 'subclass' }, { c: 'spells', from: 'bardSpells', count: 1, maxLevel: 2, prepared: true }],
  },
  {
    level: 4,
    choices: [
      featChoice,
      { c: 'spells', from: 'bardCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'bardSpells', count: 1, maxLevel: 2, prepared: true },
    ],
  },
  {
    level: 5,
    grants: [{ feature: 'fontOfInspiration' }],
    choices: [{ c: 'spells', from: 'bardSpells', count: 2, maxLevel: 3, prepared: true }],
  },
  { level: 6, choices: [{ c: 'spells', from: 'bardSpells', count: 1, maxLevel: 3, prepared: true }] },
  {
    level: 7,
    grants: [{ feature: 'countercharm' }],
    choices: [{ c: 'spells', from: 'bardSpells', count: 1, maxLevel: 4, prepared: true }],
  },
  {
    level: 8,
    choices: [featChoice, { c: 'spells', from: 'bardSpells', count: 1, maxLevel: 4, prepared: true }],
  },
  {
    level: 9,
    choices: [
      { c: 'expertise', from: 'bardSkills', count: 2 },
      { c: 'spells', from: 'bardSpells', count: 2, maxLevel: 5, prepared: true },
    ],
  },
  {
    level: 10,
    grants: [{ feature: 'magicalSecrets' }],
    choices: [
      { c: 'spells', from: 'bardCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'bardSpells', count: 1, maxLevel: 5, prepared: true },
    ],
  },
  { level: 11, choices: [{ c: 'spells', from: 'bardSpells', count: 1, maxLevel: 6, prepared: true }] },
  twelfth,
  { level: 13, choices: [{ c: 'spells', from: 'bardSpells', count: 1, maxLevel: 7, prepared: true }] },
  { level: 14 },
  { level: 15, choices: [{ c: 'spells', from: 'bardSpells', count: 1, maxLevel: 8, prepared: true }] },
  sixteenth,
  { level: 17, choices: [ninthChoice('bard')] },
  { level: 18, grants: [{ feature: 'superiorInspiration' }], choices: [ninthChoice('bard')] },
];

const druidLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [...fullCasterSlots('druid'), { feature: 'druidic' }],
    choices: [
      { c: 'spells', from: 'druidCantrips', count: 2, maxLevel: 0 },
      { c: 'spells', from: 'druidSpells', count: 4, maxLevel: 1, prepared: true },
    ],
  },
  {
    level: 2,
    grants: [{ feature: 'wildShape' }],
    choices: [{ c: 'spells', from: 'druidSpells', count: 1, maxLevel: 1, prepared: true }],
  },
  {
    level: 3,
    choices: [{ c: 'subclass' }, { c: 'spells', from: 'druidSpells', count: 1, maxLevel: 2, prepared: true }],
  },
  {
    level: 4,
    choices: [
      featChoice,
      { c: 'spells', from: 'druidCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'druidSpells', count: 1, maxLevel: 2, prepared: true },
    ],
  },
  {
    level: 5,
    choices: [{ c: 'spells', from: 'druidSpells', count: 2, maxLevel: 3, prepared: true }],
  },
  { level: 6, choices: [{ c: 'spells', from: 'druidSpells', count: 1, maxLevel: 3, prepared: true }] },
  {
    level: 7,
    grants: [{ feature: 'elementalFury' }],
    choices: [
      { c: 'feature', id: 'elementalFury', from: 'elementalFuryOptions', count: 1 },
      { c: 'spells', from: 'druidSpells', count: 1, maxLevel: 4, prepared: true },
    ],
  },
  {
    level: 8,
    choices: [featChoice, { c: 'spells', from: 'druidSpells', count: 1, maxLevel: 4, prepared: true }],
  },
  { level: 9, choices: [{ c: 'spells', from: 'druidSpells', count: 2, maxLevel: 5, prepared: true }] },
  {
    level: 10,
    grants: [],
    choices: [
      { c: 'spells', from: 'druidCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'druidSpells', count: 1, maxLevel: 5, prepared: true },
    ],
  },
  { level: 11, choices: [{ c: 'spells', from: 'druidSpells', count: 1, maxLevel: 6, prepared: true }] },
  twelfth,
  { level: 13, choices: [{ c: 'spells', from: 'druidSpells', count: 1, maxLevel: 7, prepared: true }] },
  { level: 14 },
  {
    level: 15,
    grants: [{ feature: 'improvedElementalFury' }],
    choices: [{ c: 'spells', from: 'druidSpells', count: 1, maxLevel: 8, prepared: true }],
  },
  sixteenth,
  { level: 17, choices: [ninthChoice('druid')] },
  { level: 18, grants: [{ feature: 'beastSpells' }], choices: [ninthChoice('druid')] },
];

const monkLevels: ClassLevel[] = [
  { level: 1, grants: [{ feature: 'martialArts' }, { feature: 'unarmoredDefenseMonk' }] },
  { level: 2, grants: [{ feature: 'monksFocus' }, { feature: 'unarmoredMovement' }, { feature: 'uncannyMetabolism' }] },
  { level: 3, grants: [{ feature: 'deflectAttacks' }], choices: [{ c: 'subclass' }] },
  fourth,
  { level: 5, grants: [{ feature: 'extraAttack' }, { feature: 'stunningStrike' }] },
  {
    level: 6,
    grants: [
      { feature: 'empoweredStrikes' },
      {
        modifier: {
          m: 'speed',
          add: { ft: 5 },
          when: {
            all: [
              { p: 'armor', who: 'self', is: 'none' },
              { p: 'wielding', who: 'self', shield: false },
            ],
          },
        },
      },
    ],
  },
  { level: 7, grants: [{ feature: 'evasion' }] },
  eighth,
  { level: 9, grants: [{ feature: 'acrobaticMovement' }] },
  { level: 10, grants: [{ feature: 'heightenedFocus' }, { feature: 'selfRestoration' }] },
  { level: 11 },
  twelfth,
  { level: 13, grants: [{ feature: 'deflectEnergy' }] },
  { level: 14, grants: [{ feature: 'disciplinedSurvivor' }] },
  { level: 15, grants: [{ feature: 'perfectFocus' }] },
  sixteenth,
  { level: 17 },
  { level: 18, grants: [{ feature: 'superiorDefense' }] },
];

const sorcererLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [...fullCasterSlots('sorcerer'), { feature: 'innateSorcery' }],
    choices: [
      { c: 'spells', from: 'sorcererCantrips', count: 4, maxLevel: 0 },
      { c: 'spells', from: 'sorcererSpells', count: 2, maxLevel: 1, prepared: true },
    ],
  },
  {
    level: 2,
    grants: [{ feature: 'fontOfMagic' }, { feature: 'metamagic' }],
    choices: [{ c: 'spells', from: 'sorcererSpells', count: 2, maxLevel: 1, prepared: true }],
  },
  {
    level: 3,
    choices: [{ c: 'subclass' }, { c: 'spells', from: 'sorcererSpells', count: 2, maxLevel: 2, prepared: true }],
  },
  {
    level: 4,
    choices: [
      featChoice,
      { c: 'spells', from: 'sorcererCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 2, prepared: true },
    ],
  },
  {
    level: 5,
    grants: [{ feature: 'sorcerousRestoration' }],
    choices: [{ c: 'spells', from: 'sorcererSpells', count: 2, maxLevel: 3, prepared: true }],
  },
  { level: 6, choices: [{ c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 3, prepared: true }] },
  {
    level: 7,
    grants: [{ feature: 'sorceryIncarnate' }],
    choices: [{ c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 4, prepared: true }],
  },
  {
    level: 8,
    choices: [featChoice, { c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 4, prepared: true }],
  },
  { level: 9, choices: [{ c: 'spells', from: 'sorcererSpells', count: 2, maxLevel: 5, prepared: true }] },
  {
    level: 10,
    grants: [{ feature: 'metamagicUpgrade' }],
    choices: [
      { c: 'spells', from: 'sorcererCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 5, prepared: true },
    ],
  },
  { level: 11, choices: [{ c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 6, prepared: true }] },
  twelfth,
  { level: 13, choices: [{ c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 7, prepared: true }] },
  { level: 14 },
  {
    level: 15,
    choices: [{ c: 'spells', from: 'sorcererSpells', count: 1, maxLevel: 8, prepared: true }],
  },
  sixteenth,
  {
    level: 17,
    choices: [
      ninthChoice('sorcerer'),
      { c: 'feature', id: 'metamagic', from: 'coreMetamagic', count: 2, replaceOn: 'levelUp' },
    ],
  },
  { level: 18, choices: [ninthChoice('sorcerer')] },
];

const coreInvocations = (count: number) => ({
  c: 'feature' as const,
  id: 'invocationsL7',
  from: 'coreWarlockInvocations',
  count,
  replaceOn: 'levelUp' as const,
});
const warlockLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [...pactCasterSlots('warlock'), { feature: 'pactMagic' }],
    choices: [
      coreInvocations(1),
      { c: 'spells', from: 'warlockCantrips', count: 2, maxLevel: 0 },
      { c: 'spells', from: 'warlockSpells', count: 2, maxLevel: 1, prepared: true },
    ],
  },
  {
    level: 2,
    grants: [
      { feature: 'eldritchInvocations' },
      { feature: 'magicalCunning' },
      { feature: 'agonizingBlast' },
      { feature: 'repellingBlast' },
    ],
    choices: [{ c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 1, prepared: true }],
  },
  {
    level: 3,
    choices: [{ c: 'subclass' }, { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 2, prepared: true }],
  },
  {
    level: 4,
    choices: [
      featChoice,
      { c: 'spells', from: 'warlockCantrips', count: 1, maxLevel: 0 },
      { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 2, prepared: true },
    ],
  },
  {
    level: 5,
    choices: [coreInvocations(2), { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 3, prepared: true }],
  },
  { level: 6, choices: [{ c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 3, prepared: true }] },
  {
    level: 7,
    choices: [coreInvocations(1), { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 4, prepared: true }],
  },
  {
    level: 8,
    choices: [featChoice, { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 4, prepared: true }],
  },
  {
    level: 9,
    grants: [{ feature: 'contactPatron' }],
    choices: [coreInvocations(1), { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 5, prepared: true }],
  },
  { level: 10, choices: [{ c: 'spells', from: 'warlockCantrips', count: 1, maxLevel: 0 }] },
  {
    level: 11,
    grants: [{ feature: 'mysticArcanum6' }],
    choices: [
      { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 5, prepared: true },
      { c: 'mysticArcanum', circle: 6, from: 'warlockSpells' },
    ],
  },
  { level: 12, choices: [featChoice, coreInvocations(1)] },
  {
    level: 13,
    grants: [{ feature: 'mysticArcanum7' }],
    choices: [
      { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 5, prepared: true },
      { c: 'mysticArcanum', circle: 7, from: 'warlockSpells' },
    ],
  },
  { level: 14 },
  {
    level: 15,
    grants: [{ feature: 'mysticArcanum8' }],
    choices: [
      coreInvocations(1),
      { c: 'mysticArcanum', circle: 8, from: 'warlockSpells' },
      { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 5, prepared: true },
    ],
  },
  sixteenth,
  {
    level: 17,
    grants: [{ feature: 'mysticArcanum9' }],
    choices: [
      { c: 'mysticArcanum', circle: 9, from: 'warlockSpells' },
      { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 5, prepared: true },
    ],
  },
  { level: 18, choices: [coreInvocations(1)] },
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
    levels: [
      ...fighterLevels,
      fourth,
      extraAttack,
      { level: 6, choices: [featChoice] },
      { level: 7 },
      eighth,
      { level: 9, grants: [{ feature: 'indomitable' }, { feature: 'tacticalMaster' }] },
      { level: 10 },
      { level: 11, grants: [{ feature: 'twoExtraAttacks' }] },
      twelfth,
      { level: 13, grants: [{ feature: 'studiedAttacks' }] },
      fourteenth,
      { level: 15 },
      sixteenth,
      { level: 17, grants: [{ resource: 'actionSurge', max: 2 }] },
      { level: 18 },
    ],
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
    levels: [
      ...rogueLevels,
      fourth,
      { level: 5, grants: [{ feature: 'uncannyDodge' }, { feature: 'cunningStrike' }] },
      { level: 6, choices: [{ c: 'expertise', from: 'rogueSkills', count: 2 }] },
      { level: 7, grants: [{ feature: 'evasion' }, { feature: 'reliableTalent' }] },
      eighth,
      { level: 9 },
      { level: 10, choices: [featChoice] },
      { level: 11, grants: [{ feature: 'improvedCunningStrike' }] },
      twelfth,
      { level: 13, grants: [{ feature: 'subtleStrikes' }] },
      { level: 14, grants: [{ feature: 'deviousStrikes' }] },
      { level: 15, grants: [{ feature: 'slipperyMind' }] },
      sixteenth,
      { level: 17 },
      { level: 18, grants: [{ feature: 'elusive' }] },
    ],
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
    levels: [...clericLevels, ...casterLevels('cleric')],
  }),
  A.cls('wizard', {
    hitDie: 6,
    primary: ['int'],
    saves: ['int', 'wis'],
    proficiencies: { armor: [], weapons: ['simple'], skills: { choose: 2, from: 'wizardSkills' } },
    spellcasting: { ability: 'int', progression: 'full', prepared: 'book' },
    subclassLevel: 3,
    levels: [...wizardLevels, ...casterLevels('wizard')],
  }),
  A.cls('paladin', {
    hitDie: 10,
    primary: ['str', 'cha'],
    saves: ['wis', 'cha'],
    proficiencies: {
      armor: ['light', 'medium', 'heavy', 'shield'],
      weapons: ['simple', 'martial'],
      skills: { choose: 2, from: 'paladinSkills' },
    },
    spellcasting: { ability: 'cha', progression: 'half', prepared: 'list' },
    subclassLevel: 3,
    levels: halfCaster('paladin'),
  }),
  A.cls('ranger', {
    hitDie: 10,
    primary: ['dex', 'wis'],
    saves: ['str', 'dex'],
    proficiencies: {
      armor: ['light', 'medium', 'shield'],
      weapons: ['simple', 'martial'],
      skills: { choose: 3, from: 'rangerSkills' },
    },
    spellcasting: { ability: 'wis', progression: 'half', prepared: 'list' },
    subclassLevel: 3,
    levels: halfCaster('ranger'),
  }),
  A.cls('barbarian', {
    hitDie: 12,
    primary: ['str'],
    saves: ['str', 'con'],
    proficiencies: {
      armor: ['light', 'medium', 'shield'],
      weapons: ['simple', 'martial'],
      skills: { choose: 2, from: 'barbarianSkills' },
    },
    subclassLevel: 3,
    levels: barbarianLevels,
  }),
  A.cls('bard', {
    hitDie: 8,
    primary: ['cha'],
    saves: ['dex', 'cha'],
    proficiencies: {
      armor: ['light'],
      weapons: ['simple'],
      skills: { choose: 3, from: 'bardSkills' },
    },
    spellcasting: { ability: 'cha', progression: 'full', prepared: 'list' },
    subclassLevel: 3,
    levels: bardLevels,
  }),
  A.cls('druid', {
    hitDie: 8,
    primary: ['wis'],
    saves: ['int', 'wis'],
    proficiencies: {
      armor: ['light', 'shield'],
      weapons: ['simple'],
      skills: { choose: 2, from: 'druidSkills' },
    },
    spellcasting: { ability: 'wis', progression: 'full', prepared: 'list' },
    subclassLevel: 3,
    levels: druidLevels,
  }),
  A.cls('monk', {
    hitDie: 8,
    primary: ['dex', 'wis'],
    saves: ['str', 'dex'],
    proficiencies: {
      armor: [],
      weapons: ['simple', 'shortsword', 'scimitar'],
      skills: { choose: 2, from: 'monkSkills' },
    },
    subclassLevel: 3,
    levels: monkLevels,
  }),
  A.cls('sorcerer', {
    hitDie: 6,
    primary: ['cha'],
    saves: ['con', 'cha'],
    proficiencies: {
      armor: [],
      weapons: ['simple'],
      skills: { choose: 2, from: 'sorcererSkills' },
    },
    spellcasting: { ability: 'cha', progression: 'full', prepared: 'list' },
    subclassLevel: 3,
    levels: sorcererLevels,
  }),
  A.cls('warlock', {
    hitDie: 8,
    primary: ['cha'],
    saves: ['wis', 'cha'],
    proficiencies: {
      armor: ['light'],
      weapons: ['simple'],
      skills: { choose: 2, from: 'warlockSkills' },
    },
    spellcasting: { ability: 'cha', progression: 'pact', prepared: 'list' },
    subclassLevel: 3,
    levels: warlockLevels,
  }),
];

// Extended replaces the common fallback choice in `classes` with its own pool.
// Standalone SRD has no external prerequisite registry for its local invocations.
const initialInvocations = ['corePactOfTheTome', 'coreEldritchMind', 'coreArmorOfShadows'];
const commonInvocations = [
  ...initialInvocations,
  'beguilingInfluence',
  'eldritchSight',
  'coreFiendishVigor',
  'coreDevilsSight',
];
export const standaloneClasses: ClassDef[] = classes.map((cls) => {
  if (cls.id !== 'warlock') return cls;
  return {
    ...cls,
    levels: cls.levels.map((row) => {
      if (!row.choices) return row;
      const from =
        row.level === 1
          ? 'coreInitialInvocations'
          : row.level < 15
            ? 'coreCommonInvocations'
            : 'coreWarlockInvocations';
      return {
        ...row,
        choices: row.choices.map((ch) =>
          ch.c === 'feature' && ch.from === 'coreWarlockInvocations' ? { ...ch, id: 'invocations', from } : ch,
        ),
      };
    }),
  };
});

export const subclasses: SubclassDef[] = [
  A.subclass('oathOfDevotion', {
    classId: 'paladin',
    levels: [
      { level: 3, grants: [{ feature: 'sacredWeapon' }, { action: 'shieldOfFaith' }] },
      { level: 7, grants: [{ feature: 'auraOfDevotion' }] },
      { level: 13, grants: [{ action: 'freedomOfMovement' }, { action: 'guardianOfFaith' }] },
      { level: 15, grants: [{ feature: 'smiteOfProtection' }] },
      { level: 17, grants: [{ action: 'flameStrike' }] },
    ],
  }),
  A.subclass('hunter', {
    classId: 'ranger',
    levels: [
      { level: 3, grants: [{ feature: 'colossusSlayer' }] },
      { level: 7, grants: [{ feature: 'defensiveTactics' }] },
      { level: 11, grants: [{ feature: 'superiorHuntersPrey' }] },
      { level: 15, grants: [{ feature: 'superiorHuntersDefense' }] },
    ],
  }),
  A.subclass('lifeDomain', {
    classId: 'cleric',
    levels: [
      {
        level: 3,
        grants: [{ feature: 'discipleOfLife' }, { feature: 'lifeDomainSpells' }, { feature: 'preserveLife' }],
      },
      { level: 6, grants: [{ feature: 'blessedHealer' }] },
      { level: 7, grants: [{ action: 'deathWard' }, { action: 'guardianOfFaith' }] },
      { level: 9, grants: [{ action: 'massCureWounds' }, { action: 'greaterRestoration' }] },
      { level: 17, grants: [{ feature: 'supremeHealing' }] },
    ],
  }),
  A.subclass('evoker', {
    classId: 'wizard',
    levels: [
      { level: 3, grants: [{ feature: 'evocationSavant' }, { feature: 'potentCantrip' }] },
      { level: 6, grants: [{ feature: 'sculptSpells' }] },
      { level: 10, grants: [{ feature: 'empoweredEvocation' }] },
      { level: 14, grants: [{ feature: 'overchannel' }] },
    ],
  }),
  A.subclass('berserker', {
    classId: 'barbarian',
    levels: [
      { level: 3, grants: [{ feature: 'frenzy' }] },
      { level: 6, grants: [{ feature: 'mindlessRage' }] },
      { level: 10, grants: [{ feature: 'retaliation' }] },
      { level: 14, grants: [{ feature: 'intimidatingPresence' }] },
    ],
  }),
  A.subclass('lore', {
    classId: 'bard',
    levels: [
      { level: 3, grants: [{ feature: 'cuttingWords' }, { feature: 'bonusProficienciesLore' }] },
      {
        level: 6,
        grants: [{ feature: 'magicalDiscoveries' }],
        choices: [{ c: 'spells', from: 'magicalDiscoveriesSpells', count: 2, maxLevel: 4, prepared: true }],
      },
      { level: 14, grants: [{ feature: 'peerlessSkill' }] },
    ],
  }),
  A.subclass('moon', {
    classId: 'druid',
    levels: [
      {
        level: 3,
        grants: [
          { feature: 'circleForms' },
          { action: 'cureWounds' },
          { action: 'moonbeam' },
          { action: 'starryWisp' },
        ],
      },
      { level: 6, grants: [{ feature: 'improvedCircleForms' }] },
      { level: 9, grants: [{ action: 'massCureWounds' }] },
      { level: 10, grants: [{ feature: 'moonlightStep' }] },
      { level: 14, grants: [{ feature: 'lunarForm' }] },
    ],
  }),
  A.subclass('openHand', {
    classId: 'monk',
    levels: [
      { level: 3, grants: [{ feature: 'openHandTechnique' }] },
      { level: 6, grants: [{ feature: 'wholenessOfBody' }] },
      { level: 11, grants: [{ feature: 'fleetStep' }] },
      { level: 17, grants: [{ feature: 'quiveringPalm' }] },
    ],
  }),
  A.subclass('draconic', {
    classId: 'sorcerer',
    levels: [
      { level: 3, grants: [{ feature: 'draconicResilience' }, { action: 'chromaticOrb' }] },
      { level: 6, choices: [{ c: 'feature', id: 'elementalAffinity', from: 'elementalAffinityOptions', count: 1 }] },
      { level: 7, grants: [{ action: 'arcaneEye' }] },
      { level: 9, grants: [{ action: 'summonDragon' }] },
      { level: 14, grants: [{ feature: 'dragonWings' }] },
      { level: 18, grants: [{ feature: 'dragonCompanion' }] },
    ],
  }),
  A.subclass('fiend', {
    classId: 'warlock',
    levels: [
      { level: 3, grants: [{ feature: 'darkOnesBlessing' }, { action: 'burningHands' }, { action: 'scorchingRay' }] },
      { level: 5, grants: [{ action: 'fireball' }] },
      { level: 6, grants: [{ feature: 'darkOnesOwnLuck' }] },
      { level: 7, grants: [{ action: 'fireShield' }, { action: 'wallOfFire' }] },
      { level: 9, grants: [{ action: 'flameStrike' }, { action: 'insectPlague' }] },
      { level: 10, grants: [{ feature: 'fiendishResilience' }] },
      { level: 14, grants: [{ feature: 'hurlThroughHell' }] },
    ],
  }),
];

export const species: SpeciesDef[] = [
  A.species('human', {
    size: ['medium', 'small'],
    speed: { ft: 30 },
    traits: ['resourceful', 'skillful', 'versatile'],
  }),
  A.species('elf', {
    size: ['medium'],
    speed: { ft: 30 },
    traits: ['darkvision', 'feyAncestry', 'keenSenses', 'trance'],
  }),
  A.species('dwarf', {
    size: ['medium'],
    speed: { ft: 30 },
    traits: ['darkvisionSuperior', 'dwarvenResilience', 'dwarvenToughness', 'stonecunning'],
  }),
  A.species('halfling', {
    size: ['small'],
    speed: { ft: 30 },
    traits: ['brave', 'halflingNimbleness', 'luck', 'naturallyStealthy'],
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
  A.list('fightingStyles', ['defense', 'archery', 'twoWeaponFighting']),
  A.list('rangerStyles', ['archery', 'twoWeaponFighting', 'defense']),
  A.list('levelFourFeats', ['asi', 'tough', 'alert']),
  A.list('paladinSkills', ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion']),
  A.list('rangerSkills', [
    'perception',
    'survival',
    'animalHandling',
    'athletics',
    'insight',
    'investigation',
    'nature',
    'stealth',
  ]),
  A.list('rangerSpells', [
    'greaterRestoration',
    'steelWindStrike',
    'conjureVolley',
    'swiftQuiver',
    'cureWounds',
    'entangle',
    'fogCloud',
    'goodberry',
    'hailOfThorns',
    'conjureWoodlandBeings',
    'dominateBeast',
    'freedomOfMovement',
    'locateCreature',
    'stoneskin',
  ]),
  A.list('paladinSpells', [
    'freedomOfMovement',
    'guardianOfFaith',
    'destructiveWave',
    'greaterRestoration',
    'banishingSmite',
    'holyWeapon',
    'circleOfPower',
    'summonCelestial',
    'cureWounds',
    'bless',
    'shieldOfFaith',
    'searingSmite',
    'banishment',
    'deathWard',
    'locateCreature',
  ]),
  A.list('divineOrders', ['divineOrderProtector', 'divineOrderThaumaturge']),
  A.list('blessedStrikesOptions', ['divineStrike', 'potentSpellcastingCleric']),
  A.list('elementalFuryOptions', ['primalStrike', 'potentSpellcastingDruid']),
  A.list('elementalAffinityOptions', [
    'elementalAffinity',
    'affinityCold',
    'affinityAcid',
    'affinityLightning',
    'affinityPoison',
  ]),
  // Agonizing and Repelling Blast are already granted at level 2 in this pack.
  A.list('coreInitialInvocations', initialInvocations),
  A.list('coreCommonInvocations', commonInvocations),
  A.list('coreWarlockInvocations', [...commonInvocations, 'coreWitchSight']),
  A.list('coreMetamagic', ['coreHeightenedSpell', 'coreCarefulSpell']),
  A.list('clericCantrips', ['sacredFlame', 'wordOfRadiance', 'guidance', 'resistance', 'bladeWard']),
  A.list('clericCoreCantrips', ['sacredFlame', 'wordOfRadiance', 'guidance', 'resistance', 'bladeWard']),
  A.list('clericSpells', [
    ...ninthList('cleric'),
    ...eighthList('cleric'),
    'fireStorm',
    'powerWordFortify',
    'conjureCelestial',
    'regenerate',
    'divineWord',
    'heal',
    'harm',
    'bladeBarrier',
    'heroesFeast',
    'trueSeeing',
    'sunbeam',
    'holyWeapon',
    'summonCelestial',
    'dawn',
    'bless',
    'cureWounds',
    'guidingBolt',
    'healingWord',
    'holdPerson',
    'spiritualWeapon',
    'spiritGuardians',
    'shieldOfFaith',
    'banishment',
    'controlWater',
    'deathWard',
    'divination',
    'freedomOfMovement',
    'guardianOfFaith',
    'locateCreature',
    'massCureWounds',
    'greaterRestoration',
    'flameStrike',
    'insectPlague',
    'circleOfPower',
  ]),
  A.list('wizardCantrips', [
    'fireBolt',
    'rayOfFrost',
    'chillTouch',
    'acidSplash',
    'mindSliver',
    'poisonSpray',
    'trueStrike',
    'bladeWard',
    'thunderclap',
  ]),
  A.list('wizardSpells', [
    ...ninthList('wizard'),
    ...eighthList('wizard'),
    'forcecage',
    'fingerOfDeath',
    'prismaticSpray',
    'delayedBlastFireball',
    'reverseGravity',
    'mordenkainenSword',
    'crownOfStars',
    'whirlwind',
    'chainLightning',
    'disintegrate',
    'globeOfInvulnerability',
    'sunbeam',
    'circleOfDeath',
    'eyebite',
    'fleshToStone',
    'massSuggestion',
    'ottoIrresistibleDance',
    'trueSeeing',
    'wallOfIce',
    'summonFiend',
    'tashaBubblingCauldron',
    'arcaneGate',
    'mentalPrison',
    'scatter',
    'steelWindStrike',
    'synapticStatic',
    'summonDragon',
    'dawn',
    'burningHands',
    'grease',
    'magicMissile',
    'shield',
    'holdPerson',
    'mistyStep',
    'scorchingRay',
    'shatter',
    'web',
    'fireball',
    'lightningBolt',
    'haste',
    'counterspell',
    'arcaneEye',
    'banishment',
    'blackTentacles',
    'blight',
    'confusion',
    'conjureMinorElementals',
    'controlWater',
    'dimensionDoor',
    'divination',
    'faithfulHound',
    'fireShield',
    'greaterInvisibility',
    'hallucinatoryTerrain',
    'iceStorm',
    'locateCreature',
    'phantasmalKiller',
    'polymorph',
    'resilientSphere',
    'stoneskin',
    'wallOfFire',
    'coneOfCold',
    'holdMonster',
    'wallOfStone',
    'wallOfForce',
    'cloudkill',
    'dominatePerson',
    'telekinesis',
    'conjureElemental',
    'animateObjects',
    'mislead',
    'bigbysHand',
  ]),
  A.list('criminalKit', ['dagger', 'dagger', 'thievesTools']),
  A.list('sageKit', ['quarterstaff', 'spellbook']),
  A.list('barbarianSkills', ['animalHandling', 'athletics', 'intimidation', 'nature', 'perception', 'survival']),
  A.list('bardSkills', [
    'acrobatics',
    'animalHandling',
    'arcana',
    'athletics',
    'deception',
    'history',
    'insight',
    'intimidation',
    'investigation',
    'medicine',
    'nature',
    'perception',
    'performance',
    'persuasion',
    'religion',
    'sleightOfHand',
    'stealth',
    'survival',
  ]),
  A.list('druidSkills', [
    'arcana',
    'animalHandling',
    'insight',
    'medicine',
    'nature',
    'perception',
    'religion',
    'survival',
  ]),
  A.list('monkSkills', ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth']),
  A.list('sorcererSkills', ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion']),
  A.list('warlockSkills', ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion']),
  A.list('bardCantrips', ['viciousMockery', 'starryWisp', 'trueStrike', 'mindSliver', 'bladeWard', 'thunderclap']),
  A.list('bardSpells', [
    ...ninthList('bard'),
    ...eighthList('bard'),
    'forcecage',
    'prismaticSpray',
    'mordenkainenSword',
    'powerWordFortify',
    'regenerate',
    'ottoIrresistibleDance',
    'eyebite',
    'massSuggestion',
    'trueSeeing',
    'heroesFeast',
    'synapticStatic',
    'faerieFire',
    'thunderwave',
    'healingWord',
    'cureWounds',
    'shatter',
    'holdPerson',
    'hypnoticPattern',
    'compulsion',
    'confusion',
    'dimensionDoor',
    'freedomOfMovement',
    'greaterInvisibility',
    'hallucinatoryTerrain',
    'locateCreature',
    'phantasmalKiller',
    'polymorph',
    'holdMonster',
    'massCureWounds',
    'greaterRestoration',
    'dominatePerson',
    'animateObjects',
    'mislead',
  ]),
  A.list('druidCantrips', [
    'produceFlame',
    'shillelagh',
    'thornWhip',
    'starryWisp',
    'poisonSpray',
    'guidance',
    'resistance',
    'thunderclap',
  ]),
  A.list('druidSpells', [
    ...ninthList('druid'),
    ...eighthList('druid'),
    'fireStorm',
    'reverseGravity',
    'regenerate',
    'whirlwind',
    'heal',
    'sunbeam',
    'heroesFeast',
    'conjureFey',
    'bonesOfTheEarth',
    'fleshToStone',
    'entangle',
    'healingWord',
    'cureWounds',
    'faerieFire',
    'fogCloud',
    'goodberry',
    'moonbeam',
    'holdPerson',
    'callLightning',
    'blight',
    'confusion',
    'conjureMinorElementals',
    'conjureWoodlandBeings',
    'controlWater',
    'divination',
    'dominateBeast',
    'fireShield',
    'freedomOfMovement',
    'giantInsect',
    'hallucinatoryTerrain',
    'iceStorm',
    'locateCreature',
    'polymorph',
    'stoneskin',
    'wallOfFire',
    'coneOfCold',
    'massCureWounds',
    'greaterRestoration',
    'insectPlague',
    'conjureElemental',
    'wallOfStone',
  ]),
  A.list('sorcererCantrips', [
    'fireBolt',
    'rayOfFrost',
    'mindSliver',
    'acidSplash',
    'chillTouch',
    'poisonSpray',
    'trueStrike',
    'bladeWard',
    'thunderclap',
  ]),
  A.list('sorcererSpells', [
    ...ninthList('sorcerer'),
    ...eighthList('sorcerer'),
    'fireStorm',
    'fingerOfDeath',
    'prismaticSpray',
    'delayedBlastFireball',
    'reverseGravity',
    'crownOfStars',
    'whirlwind',
    'chainLightning',
    'disintegrate',
    'globeOfInvulnerability',
    'sunbeam',
    'circleOfDeath',
    'eyebite',
    'fleshToStone',
    'massSuggestion',
    'trueSeeing',
    'arcaneGate',
    'mentalPrison',
    'scatter',
    'synapticStatic',
    'chromaticOrb',
    'magicMissile',
    'shield',
    'burningHands',
    'mistyStep',
    'scorchingRay',
    'shatter',
    'fireball',
    'lightningBolt',
    'haste',
    'counterspell',
    'banishment',
    'blight',
    'confusion',
    'dimensionDoor',
    'dominateBeast',
    'fireShield',
    'greaterInvisibility',
    'iceStorm',
    'polymorph',
    'stoneskin',
    'wallOfFire',
    'coneOfCold',
    'holdMonster',
    'wallOfStone',
    'cloudkill',
    'dominatePerson',
    'insectPlague',
    'telekinesis',
    'animateObjects',
    'bigbysHand',
  ]),
  A.list('warlockCantrips', [
    'eldritchBlast',
    'mindSliver',
    'chillTouch',
    'poisonSpray',
    'trueStrike',
    'bladeWard',
    'thunderclap',
  ]),
  A.list('warlockSpells', [
    ...ninthList('warlock'),
    ...eighthList('warlock'),
    'forcecage',
    'fingerOfDeath',
    'crownOfStars',
    'summonFiend',
    'circleOfDeath',
    'massSuggestion',
    'eyebite',
    'fleshToStone',
    'trueSeeing',
    'arcaneGate',
    'mentalPrison',
    'scatter',
    'tashaBubblingCauldron',
    'synapticStatic',
    'hex',
    'armorOfAgathys',
    'hellishRebuke',
    'mistyStep',
    'holdPerson',
    'hungerOfHadar',
    'counterspell',
    'banishment',
    'blight',
    'dimensionDoor',
    'hallucinatoryTerrain',
    'holdMonster',
    'mislead',
  ]),
  A.list('magicalDiscoveriesSpells', [
    'bless',
    'cureWounds',
    'guidingBolt',
    'healingWord',
    'holdPerson',
    'spiritualWeapon',
    'spiritGuardians',
    'shieldOfFaith',
    'entangle',
    'faerieFire',
    'fogCloud',
    'goodberry',
    'moonbeam',
    'callLightning',
    'burningHands',
    'grease',
    'magicMissile',
    'shield',
    'mistyStep',
    'scorchingRay',
    'shatter',
    'web',
    'fireball',
    'lightningBolt',
    'haste',
    'counterspell',
    'arcaneEye',
    'banishment',
    'blackTentacles',
    'blight',
    'confusion',
    'conjureMinorElementals',
    'conjureWoodlandBeings',
    'controlWater',
    'deathWard',
    'dimensionDoor',
    'divination',
    'dominateBeast',
    'faithfulHound',
    'fireShield',
    'freedomOfMovement',
    'giantInsect',
    'greaterInvisibility',
    'guardianOfFaith',
    'hallucinatoryTerrain',
    'iceStorm',
    'locateCreature',
    'phantasmalKiller',
    'polymorph',
    'resilientSphere',
    'stoneskin',
    'wallOfFire',
  ]),
];
