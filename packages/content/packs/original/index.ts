/**
 * Пак `original` — собственные записи проекта (лицензия `project`), публичный.
 * Служебная метка `notYetActed` и расширенный бестиарий тактического симулятора боёв:
 * гоблин-лучник, скелет-лучник, бандит-громила, боевой маг и ассасин с ядовитым ударом.
 */
import type { ActionDef, CreatureTemplate, Effect } from '@luprodo/rules';
import { abilities, authoring, type ContentPack, ORIGINAL } from '../../src/pack';
import en from './loc.en.json';
import ru from './loc.ru.json';

const A = authoring('original', ORIGINAL);

const WEAPON_DAMAGE: Effect = {
  e: 'damage',
  amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }] },
  type: 'weapon',
};

const actions: ActionDef[] = [
  A.action('poisonStrike', {
    icon: 'melee-attack',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [WEAPON_DAMAGE, { e: 'damage', amount: { dice: '2d6' }, type: 'poison' }],
    },
  }),
  A.action('resonantToll', {
    icon: 'thunderwave',
    tags: ['harmful'],
    economy: 'bonus',
    costs: [{ res: 'resonantToll', amount: 1 }],
    targeting: {
      type: 'creature',
      range: { ft: 60 },
      filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' },
    },
    resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [
        { e: 'damage', type: 'thunder', amount: { dice: '2d8' } },
        { e: 'move', who: 'target', kind: 'push', d: { ft: 10 }, from: 'self' },
      ],
      onSaveSuccess: 'half',
    },
  }),
];

const creatures: CreatureTemplate[] = [
  // Гоблин-лучник (ПО 1/4): КД 14 (кожаный доспех + Лов +3), 10 хитов (3d6), проворный отход.
  A.creature('goblinArcher', {
    kind: 'monster',
    size: 'small',
    creatureType: 'humanoid',
    abilities: abilities(8, 16, 10, 10, 10, 8),
    speed: { ft: 30 },
    cr: 0.25,
    xp: 50,
    ac: { value: 14 },
    hp: { max: 10, dice: '3d6' },
    proficiencies: {
      saves: [],
      skills: { perception: 1, stealth: 2 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    actions: [
      'rangedAttack',
      'meleeAttack',
      'cunningDisengage',
      'cunningHide',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
    ],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'dagger', ranged: 'shortbow' },
    inventory: ['arrows'],
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    modelKey: 'goblin-archer',
    portrait: 'bandit',
  }),
  // Скелет-лучник (ПО 1/4): КД 13, 13 хитов (2d8 + 4), природа нежити, короткий лук + короткий меч.
  A.creature('skeletonArcher', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'undead',
    abilities: abilities(10, 16, 15, 6, 10, 5),
    speed: { ft: 30 },
    cr: 0.25,
    xp: 50,
    ac: { value: 13 },
    hp: { max: 13, dice: '2d8+4' },
    proficiencies: { saves: [], skills: { perception: 1 }, weapons: ['simple', 'martial'], armor: [] },
    features: ['undeadNature'],
    actions: ['rangedAttack', 'meleeAttack', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { mainHand: 'shortsword', ranged: 'shortbow' },
    inventory: ['arrows'],
    modelKey: 'skeleton-archer',
    portrait: 'skeleton',
  }),
  // Бандит-громила (ПО 1): КД 14 (кольчужная рубаха 13 + Лов +1), 32 хита (5d8 + 10), секира + толчок.
  A.creature('banditBruiser', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(16, 12, 14, 9, 10, 10),
    speed: { ft: 30 },
    cr: 1,
    xp: 200,
    ac: { value: 14 },
    hp: { max: 32, dice: '5d8+10' },
    proficiencies: {
      saves: ['str', 'con'],
      skills: { athletics: 2, intimidation: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light', 'medium', 'shield'],
    },
    weaponMasteries: ['greataxe'],
    actions: ['meleeAttack', 'shove', 'grapple', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'chainShirt', mainHand: 'greataxe' },
    modelKey: 'bandit-bruiser',
    portrait: 'bandit',
  }),
  // Боевой маг (ПО 2): КД 12, 33 хита (6d8 + 6), огненный снаряд, волшебная стрела, огненные ладони, туманный шаг, Щит.
  A.creature('battleMage', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(9, 14, 12, 16, 12, 11),
    speed: { ft: 30 },
    cr: 2,
    xp: 450,
    ac: { value: 12 },
    hp: { max: 33, dice: '6d8+6' },
    spellcasting: { ability: 'int' },
    proficiencies: { saves: ['int', 'wis'], skills: { arcana: 2, insight: 1 }, weapons: ['simple'], armor: [] },
    actions: [
      'fireBolt',
      'magicMissile',
      'burningHands',
      'mistyStep',
      'meleeAttack',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
    ],
    reactions: ['opportunityAttack', 'shield'],
    resources: { spellSlot: { current: 6, max: 6, byLevel: [4, 2] } },
    equipment: { mainHand: 'quarterstaff' },
    inventory: ['spellbook'],
    modelKey: 'battle-mage',
    portrait: 'horven-dol',
  }),
  // Ассасин (ПО 2, оригинальный стат-блок): КД 16 (клёпаная кожа), 39 хитов (6d8 + 12), отравленные клинки и лук.
  A.creature('assassin', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(11, 18, 14, 13, 12, 10),
    speed: { ft: 30 },
    cr: 2,
    xp: 450,
    ac: { value: 16 },
    hp: { max: 39, dice: '6d8+12' },
    proficiencies: {
      saves: ['dex', 'int'],
      skills: { acrobatics: 2, perception: 1, stealth: 2 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    actions: [
      'multiattack',
      'meleeAttack',
      'offhandAttack',
      'poisonStrike',
      'rangedAttack',
      'cunningDash',
      'cunningDisengage',
      'cunningHide',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
    ],
    reactions: ['opportunityAttack'],
    equipment: { body: 'studdedLeather', mainHand: 'shortsword', offHand: 'dagger', ranged: 'shortbow' },
    inventory: ['arrows'],
    modelKey: 'assassin',
    portrait: 'lissa-magpie',
  }),
];

export const original: ContentPack = {
  id: 'original',
  patches: {
    lists: { levelFourFeats: { items: ['asi', 'tough', 'alert', 'warCaster', 'greatWeaponMaster', 'sharpshooter'] } },
  },
  records: {
    subclasses: [
      A.subclass('bellWarden', {
        classId: 'wizard',
        levels: [
          { level: 3, grants: [{ feature: 'potentCantrip' }] },
          {
            level: 5,
            grants: [{ action: 'spiritGuardians' }],
            choices: [{ c: 'spells', from: 'bellWardenSpells', count: 1, maxLevel: 3 }],
          },
          { level: 6, grants: [{ feature: 'resonantChime' }] },
        ],
      }),
    ],
    lists: [A.list('bellWardenSpells', ['spiritGuardians'])],
    resources: [
      A.resource('resonantToll', {
        max: { pb: 'self' },
        recharge: 'longRest',
        ui: { panel: true },
      }),
    ],
    features: [
      A.feature('resonantChime', {
        origin: 'subclass',
        grants: {
          actions: ['resonantToll'],
          resources: [{ res: 'resonantToll', max: { pb: 'self' } }],
        },
        triggers: [
          {
            on: 'actionResolved',
            as: 'actor',
            if: {
              any: [
                { p: 'action', isSpell: true, spellLevelMin: 1, spellSchool: 'abjuration' },
                { p: 'action', isSpell: true, spellLevelMin: 1, spellSchool: 'evocation' },
                { p: 'action', id: 'spiritGuardians' },
              ],
            },
            do: [{ e: 'tempHp', to: 'self', amount: { max: [1, { sum: [{ abilityMod: 'int' }, 3] }] } }],
          },
        ],
      }),
      A.feature('warCaster', {
        origin: 'feat',
        modifiers: [{ m: 'rollMode', on: { roll: 'concentration' }, mode: 'advantage' }],
      }),
      A.feature('greatWeaponMaster', {
        origin: 'feat',
        modifiers: [
          {
            m: 'damageBonus',
            on: { attack: 'melee' },
            value: { pb: 'self' },
            when: {
              all: [
                { p: 'attack', via: 'weapon' },
                { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['heavy'], range: 'melee' } },
              ],
            },
          },
        ],
      }),
      A.feature('sharpshooter', { origin: 'feat' }),
    ],
    actions,
    statuses: [
      A.status('notYetActed', {
        icon: 'hourglass',
        endsOn: [{ event: 'turnStart' }],
        visibility: { portrait: false, log: false, overhead: false },
      }),
    ],
    creatures,
  },
  loc: { ru, en },
};
