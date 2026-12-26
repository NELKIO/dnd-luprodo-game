/**
 * Классы 1–8 уровней, виды и предыстории SRD 5.2.1.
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

const featChoice = { c: 'feature', id: 'feat', from: 'levelFourFeats', count: 1 } as const;
const fourth: ClassLevel = { level: 4, choices: [featChoice] };
const eighth: ClassLevel = { level: 8, choices: [featChoice] };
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
    { level: 5, choices: [{ c: 'spells', from: `${id}Spells`, count: 2, maxLevel: 3, prepared }] },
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
        ...[1, 2].map(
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
    eighth,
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

/** Ячейки Магии договора колдуна (1–8 ур.): 1→1×1, 2→2×1, 3–4→2×2, 5–6→2×3, 7–8→2×4. */
const pactCasterSlots = (classId: string): Grant[] =>
  [1, 2, 3, 4].map((level) => ({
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
];

const monkLevels: ClassLevel[] = [
  { level: 1, grants: [{ feature: 'martialArts' }, { feature: 'unarmoredDefenseMonk' }] },
  { level: 2, grants: [{ feature: 'monksFocus' }, { feature: 'unarmoredMovement' }] },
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
];

const warlockLevels: ClassLevel[] = [
  {
    level: 1,
    grants: [...pactCasterSlots('warlock'), { feature: 'pactMagic' }],
    choices: [
      { c: 'spells', from: 'warlockCantrips', count: 2, maxLevel: 0 },
      { c: 'spells', from: 'warlockSpells', count: 2, maxLevel: 1, prepared: true },
    ],
  },
  {
    level: 2,
    grants: [{ feature: 'eldritchInvocations' }, { feature: 'agonizingBlast' }, { feature: 'repellingBlast' }],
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
    choices: [{ c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 3, prepared: true }],
  },
  { level: 6, choices: [{ c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 3, prepared: true }] },
  {
    level: 7,
    choices: [
      { c: 'feature', id: 'invocationsL7', from: 'coreWarlockInvocations', count: 1, replaceOn: 'levelUp' },
      { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 4, prepared: true },
    ],
  },
  {
    level: 8,
    choices: [featChoice, { c: 'spells', from: 'warlockSpells', count: 1, maxLevel: 4, prepared: true }],
  },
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
    levels: [...fighterLevels, fourth, extraAttack, { level: 6, choices: [featChoice] }, { level: 7 }, eighth],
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

export const subclasses: SubclassDef[] = [
  A.subclass('oathOfDevotion', {
    classId: 'paladin',
    levels: [
      { level: 3, grants: [{ feature: 'sacredWeapon' }, { action: 'shieldOfFaith' }] },
      { level: 7, grants: [{ feature: 'auraOfDevotion' }] },
    ],
  }),
  A.subclass('hunter', {
    classId: 'ranger',
    levels: [
      { level: 3, grants: [{ feature: 'colossusSlayer' }] },
      { level: 7, grants: [{ feature: 'defensiveTactics' }] },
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
    ],
  }),
  A.subclass('evoker', {
    classId: 'wizard',
    levels: [
      { level: 3, grants: [{ feature: 'evocationSavant' }, { feature: 'potentCantrip' }] },
      { level: 6, grants: [{ feature: 'sculptSpells' }] },
    ],
  }),
  A.subclass('berserker', {
    classId: 'barbarian',
    levels: [
      { level: 3, grants: [{ feature: 'frenzy' }] },
      { level: 6, grants: [{ feature: 'mindlessRage' }] },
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
    ],
  }),
  A.subclass('openHand', {
    classId: 'monk',
    levels: [
      { level: 3, grants: [{ feature: 'openHandTechnique' }] },
      { level: 6, grants: [{ feature: 'wholenessOfBody' }] },
    ],
  }),
  A.subclass('draconic', {
    classId: 'sorcerer',
    levels: [
      { level: 3, grants: [{ feature: 'draconicResilience' }, { action: 'chromaticOrb' }] },
      { level: 6, choices: [{ c: 'feature', id: 'elementalAffinity', from: 'elementalAffinityOptions', count: 1 }] },
      { level: 7, grants: [{ action: 'arcaneEye' }] },
    ],
  }),
  A.subclass('fiend', {
    classId: 'warlock',
    levels: [
      { level: 3, grants: [{ feature: 'darkOnesBlessing' }, { action: 'burningHands' }, { action: 'scorchingRay' }] },
      { level: 5, grants: [{ action: 'fireball' }] },
      { level: 6, grants: [{ feature: 'darkOnesOwnLuck' }] },
      { level: 7, grants: [{ action: 'fireShield' }, { action: 'wallOfFire' }] },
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
  A.list('coreWarlockInvocations', ['agonizingBlast', 'repellingBlast', 'beguilingInfluence', 'eldritchSight']),
  A.list('clericCantrips', ['sacredFlame', 'wordOfRadiance', 'guidance', 'resistance', 'bladeWard']),
  A.list('clericCoreCantrips', ['sacredFlame', 'wordOfRadiance', 'guidance', 'resistance', 'bladeWard']),
  A.list('clericSpells', [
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
