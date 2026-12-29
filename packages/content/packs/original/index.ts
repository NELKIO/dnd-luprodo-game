/**
 * Пак `original` — собственные записи проекта (лицензия `project`), публичный.
 * Служебная метка `notYetActed` и расширенный бестиарий тактического симулятора боёв:
 * гоблин-лучник, скелет-лучник, бандит-громила, боевой маг и ассасин с ядовитым ударом.
 */
import type { ActionDef, CreatureTemplate, Effect } from '@luprodo/rules';
import { abilities, authoring, type ContentPack, ORIGINAL } from '../../src/pack';
import apexEn from './apex.en.json';
import apexRu from './apex.ru.json';
import en from './loc.en.json';
import ru from './loc.ru.json';

const A = authoring('original', ORIGINAL);

const WEAPON_DAMAGE: Effect = {
  e: 'damage',
  amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }] },
  type: 'weapon',
};

import { apexActions, apexCreatures, apexFeatures, apexStatuses } from './apex';
import {
  bestiaryActions,
  bestiaryCreatures,
  bestiaryFeatures,
  bestiaryReactions,
  bestiaryStatuses,
} from './bestiary12';
import { bestiaryLoc } from './bestiary12Loc';
import { bossActions, bosses, bossFeatures, bossStatuses } from './bosses';
import { eliteActions, elites } from './elites';
import { mythicActions, mythicCreatures, mythicFeatures } from './mythic18';
import { mythicLoc } from './mythic18Loc';

const actions: ActionDef[] = [
  ...eliteActions,
  ...bossActions,
  ...apexActions,
  ...mythicActions,
  ...bestiaryActions,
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
  A.action('behemothRend', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '2d10' }, { abilityMod: 'str' }] }, type: 'piercing' },
        {
          e: 'if',
          cond: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов
          then: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
        },
      ],
    },
  }),
  A.action('behemothMultiattack', {
    icon: 'multiattack',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'attack', with: 'behemothRend', target: 'target' },
        { e: 'attack', with: 'behemothRend', target: 'target' },
      ],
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
  ...elites,
  ...bosses,
  ...apexCreatures,
  ...mythicCreatures,
  ...bestiaryCreatures,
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
  // Архимаг Бездны (ПО 7): КД 16, 118 хитов, заклинания до 4-го круга (Огненная стена, Град, Изгнание, Огненный шар).
  A.creature('abyssalArchmage', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(10, 16, 16, 20, 14, 14),
    speed: { ft: 30 },
    cr: 7,
    xp: 2900,
    ac: { value: 16 },
    hp: { max: 118, dice: '16d8+46' },
    spellcasting: { ability: 'int' },
    proficiencies: {
      saves: ['int', 'wis', 'con'],
      skills: { arcana: 2, history: 2, perception: 1 },
      weapons: ['simple'],
      armor: [],
    },
    resources: { spellSlot: { current: 13, max: 13, byLevel: [4, 3, 3, 3] } },
    equipment: { mainHand: 'quarterstaff' },
    inventory: ['spellbook'],
    actions: [
      'fireBolt',
      'rayOfFrost',
      'magicMissile',
      'mistyStep',
      'fireball',
      'lightningBolt',
      'wallOfFire',
      'iceStorm',
      'banishment',
      'meleeAttack',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
      'escapeRestraint',
    ],
    reactions: ['shield', 'counterspell', 'opportunityAttack'],
    modelKey: 'dark-archmage',
    portrait: 'dark-archmage',
  }),
  // Паладин Затмения (ПО 6): КД 19 (латы + Оборона), 132 хита, Аура защиты +3, Дополнительная атака, Кары, Туманный шаг.
  A.creature('eclipsePaladin', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(18, 12, 16, 11, 14, 16),
    speed: { ft: 30 },
    cr: 6,
    xp: 2300,
    ac: { value: 18 },
    hp: { max: 132, dice: '16d8+60' },
    spellcasting: { ability: 'cha' },
    proficiencies: {
      saves: ['wis', 'cha', 'con'],
      skills: { athletics: 2, intimidation: 2, perception: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light', 'medium', 'heavy', 'shield'],
    },
    features: ['defense', 'extraAttack', 'auraOfProtection', 'paladinsSmite'],
    resources: {
      spellSlot: { current: 10, max: 10, byLevel: [4, 3, 2, 1] },
      paladinsSmiteFree: { current: 1, max: 1 },
    },
    equipment: { body: 'plateArmor', mainHand: 'greatsword' },
    actions: [
      'meleeAttack',
      'divineSmite',
      'searingSmite',
      'mistyStep',
      'shieldOfFaith',
      'shove',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
      'escapeRestraint',
    ],
    reactions: ['opportunityAttack', 'parry'],
    modelKey: 'spellbreaker-knight',
    portrait: 'spellbreaker-knight',
  }),
  // Первобытный исполин (ПО 6, зверь): КД 15, 148 хитов, Огромный, Мультиатака 2×, Тактика стаи.
  A.creature('primordialBehemoth', {
    kind: 'monster',
    size: 'huge',
    creatureType: 'beast',
    abilities: abilities(22, 14, 20, 4, 14, 8),
    speed: { ft: 40 },
    cr: 6,
    xp: 2300,
    ac: { value: 15 },
    hp: { max: 148, dice: '14d12+57' },
    proficiencies: {
      saves: ['str', 'con'],
      skills: { athletics: 2, perception: 2 },
      weapons: [],
      armor: [],
    },
    features: ['packTactics'],
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    actions: ['behemothMultiattack', 'behemothRend', 'dash', 'search', 'escapeGrapple', 'escapeRestraint'],
    reactions: ['opportunityAttack'],
    modelKey: 'dire-wolf',
    portrait: 'wolf',
  }),
  // Мастер теневых клинков (ПО 6): КД 17 (клёпаная кожа + Лов +5), 112 хитов, Доп. атака, Увёртливость, Невероятное уклонение, яд.
  A.creature('shadowBladeMaster', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(12, 20, 14, 14, 14, 12),
    speed: { ft: 35 },
    cr: 6,
    xp: 2300,
    ac: { value: 17 },
    hp: { max: 112, dice: '16d8+40' },
    proficiencies: {
      saves: ['dex', 'int'],
      skills: { acrobatics: 2, perception: 2, stealth: 2 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    features: ['extraAttack', 'evasion', 'uncannyDodge'],
    equipment: { body: 'studdedLeather', mainHand: 'shortsword', offHand: 'dagger', ranged: 'shortbow' },
    inventory: ['arrows'],
    actions: [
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
      'escapeRestraint',
    ],
    reactions: ['opportunityAttack', 'uncannyDodge'],
    modelKey: 'assassin',
    portrait: 'arch-rogue',
  }),
  // Верховный инквизитор (ПО 7): КД 18 (кольчуга + щит), 138 хитов, Мультиатака, Контрзаклинание, Изгнание, Страж веры.
  A.creature('highInquisitor', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(18, 12, 16, 14, 18, 16),
    speed: { ft: 30 },
    cr: 7,
    xp: 2900,
    ac: { value: 18 },
    hp: { max: 138, dice: '18d8+57' },
    spellcasting: { ability: 'wis' },
    proficiencies: {
      saves: ['wis', 'cha', 'con'],
      skills: { insight: 2, intimidation: 2, perception: 1, religion: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light', 'medium', 'heavy', 'shield'],
    },
    resources: { spellSlot: { current: 12, max: 12, byLevel: [4, 3, 3, 2] } },
    equipment: { body: 'chainMail', mainHand: 'longsword', offHand: 'shield' },
    actions: [
      'multiattack',
      'meleeAttack',
      'sacredFlame',
      'healingWord',
      'holdPerson',
      'spiritGuardians',
      'banishment',
      'guardianOfFaith',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
      'escapeRestraint',
    ],
    reactions: ['counterspell', 'opportunityAttack', 'parry'],
    modelKey: 'iron-king',
    portrait: 'arch-cleric',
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
          { level: 9, grants: [{ action: 'destructiveWave' }] },
          { level: 10, grants: [{ feature: 'echoingSanctuary' }] },
          { level: 14, grants: [{ feature: 'grandCarillon' }] },
        ],
      }),
    ],
    lists: [A.list('bellWardenSpells', ['spiritGuardians'])],
    reactions: [
      ...bestiaryReactions,
      A.reaction('astralParry', {
        window: 'afterRoll',
        scope: 'self',
        if: {
          all: [
            { p: 'relation', a: 'self', b: 'target', is: 'self' },
            { p: 'attack', kind: 'melee' },
            { p: 'outcome', is: 'hit' },
          ],
        },
        cost: [{ res: 'reaction', amount: 1 }],
        prompt: 'auto',
        usefulness: 'changesOutcome',
        do: [{ e: 'adjustRoll', add: -4 }],
      }),
    ],
    resources: [
      A.resource('legendaryActions', { max: 2, recharge: 'turn', ui: { panel: true } }),
      A.resource('resonantToll', {
        max: { pb: 'self' },
        recharge: 'longRest',
        ui: { panel: true },
      }),
    ],
    features: [
      ...bossFeatures,
      ...apexFeatures,
      ...mythicFeatures,
      ...bestiaryFeatures,
      A.feature('echoingSanctuary', {
        origin: 'subclass',
        aura: {
          id: 'echoingSanctuary',
          radius: { ft: 10 },
          affects: 'allies',
          includeSelf: true,
          when: {
            p: 'isConcentrating',
            who: 'source',
            schools: ['abjuration', 'evocation'],
            actions: ['spiritGuardians'],
          },
          modifiers: [
            { m: 'resistance', types: ['thunder'], level: 'resist' },
            { m: 'rollBonus', on: { roll: 'concentration' }, value: { abilityMod: 'int', of: 'source' } },
          ],
        },
      }),
      A.feature('eclipseWard', {
        origin: 'monster',
        modifiers: [{ m: 'resistance', types: ['fire', 'necrotic'], level: 'resist' }],
      }),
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
            do: [
              {
                e: 'tempHp',
                to: 'self',
                amount: {
                  max: [1, { sum: [{ abilityMod: 'int' }, { max: [3, { half: { level: { class: 'wizard' } } }] }] }],
                },
              },
            ],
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
      ...bossStatuses,
      ...apexStatuses,
      ...bestiaryStatuses,
      A.status('echoingToll', {
        implies: ['deafened'],
        modifiers: [{ m: 'rollMode', on: { roll: 'concentration' }, mode: 'disadvantage' }],
        endsOn: [{ event: 'saveRolled' }],
      }),
      A.status('notYetActed', {
        icon: 'hourglass',
        endsOn: [{ event: 'turnStart' }],
        visibility: { portrait: false, log: false, overhead: false },
      }),
    ],
    creatures,
  },
  loc: {
    ru: { ...ru, ...apexRu, ...mythicLoc.ru, ...bestiaryLoc.ru },
    en: { ...en, ...apexEn, ...mythicLoc.en, ...bestiaryLoc.en },
  },
};
