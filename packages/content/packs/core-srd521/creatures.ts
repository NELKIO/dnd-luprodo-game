/**
 * Монстры 2024 (SRD 5.2.1): Bandit, Bandit Captain, Scout, Skeleton, Wolf, Goblin (Warrior), Dire Wolf — и поверхность Grease.
 * КД существ с доспехом считает ядро (доспех + Ловкость); `ac.value` повторяет стат-блок для проверки и показа.
 */
import type { CreatureTemplate, HazardDef } from '@luprodo/rules';
import { abilities } from '../../src/pack';
import { A } from './shared';

const HUMANOID_GEAR = { weapons: ['simple', 'martial'], armor: ['light'] };

export const creatures: CreatureTemplate[] = [
  // КД 12 (кожаный доспех), 11 хитов (2d8 + 2), ПО 1/8.
  A.creature('bandit', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(11, 12, 12, 10, 10, 10),
    speed: { ft: 30 },
    cr: 0.125,
    xp: 25,
    ac: { value: 12 },
    hp: { max: 11, dice: '2d8+2' },
    proficiencies: { saves: [], skills: {}, ...HUMANOID_GEAR },
    actions: ['meleeAttack', 'rangedAttack', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'scimitar', ranged: 'lightCrossbow' },
    inventory: ['bolts'],
    modelKey: 'bandit',
    portrait: 'bandit',
  }),
  // КД 15 (клёпаная кожа), 52 хита (8d8 + 16), ПО 2. Пистоля в сеттинге нет: две атаки скимитаром.
  A.creature('banditCaptain', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(15, 16, 14, 14, 11, 14),
    speed: { ft: 30 },
    cr: 2,
    xp: 450,
    ac: { value: 15 },
    hp: { max: 52, dice: '8d8+16' },
    proficiencies: { saves: ['str', 'dex', 'wis'], skills: { athletics: 1, deception: 1 }, ...HUMANOID_GEAR },
    actions: ['multiattack', 'meleeAttack', 'throw', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack', 'parry'],
    // Кинжал — в слоте дальнего боя: его можно метнуть действием «Бросок».
    equipment: { body: 'studdedLeather', mainHand: 'scimitar', ranged: 'dagger' },
    modelKey: 'bandit-captain',
    portrait: 'corvin-gast',
  }),
  // КД 13 (кожаный доспех), 16 хитов (3d8 + 3), ПО 1/2.
  A.creature('scout', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(11, 14, 12, 11, 13, 11),
    speed: { ft: 30 },
    cr: 0.5,
    xp: 100,
    ac: { value: 13 },
    hp: { max: 16, dice: '3d8+3' },
    proficiencies: { saves: [], skills: { nature: 2, perception: 2, stealth: 2, survival: 2 }, ...HUMANOID_GEAR },
    actions: ['multiattackRanged', 'rangedAttack', 'meleeAttack', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'shortsword', ranged: 'longbow' },
    inventory: ['arrows'],
    modelKey: 'scout',
    portrait: 'lissa-magpie',
  }),
  // КД 14 (обрывки доспеха), 13 хитов (2d8 + 4), ПО 1/4.
  A.creature('skeleton', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'undead',
    abilities: abilities(10, 16, 15, 6, 8, 5),
    speed: { ft: 30 },
    cr: 0.25,
    xp: 50,
    ac: { value: 14 },
    hp: { max: 13, dice: '2d8+4' },
    proficiencies: { saves: [], skills: {}, weapons: ['simple', 'martial'], armor: [] },
    features: ['undeadNature'],
    actions: ['meleeAttack', 'rangedAttack', 'dash', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { mainHand: 'shortsword', ranged: 'shortbow' },
    modelKey: 'skeleton',
    portrait: 'skeleton',
  }),
  // КД 12, 11 хитов (2d8 + 2), скорость 12 м, ПО 1/4.
  A.creature('wolf', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'beast',
    abilities: abilities(14, 15, 12, 3, 12, 6),
    speed: { ft: 40 },
    cr: 0.25,
    xp: 50,
    ac: { value: 12 },
    hp: { max: 11, dice: '2d8+2' },
    proficiencies: { saves: [], skills: { perception: 2, stealth: 1 }, weapons: [], armor: [] },
    features: ['packTactics'],
    actions: ['bite', 'dash', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    modelKey: 'wolf',
    portrait: 'wolf',
  }),
  // КД 15 (кожаный доспех + щит), 10 хитов (3d6), ПО 1/4 — Goblin Warrior (SRD 5.2.1): фея со скимитаром и луком.
  A.creature('goblin', {
    kind: 'monster',
    size: 'small',
    creatureType: 'fey',
    abilities: abilities(8, 15, 10, 10, 8, 8),
    speed: { ft: 30 },
    cr: 0.25,
    xp: 50,
    ac: { value: 15 },
    hp: { max: 10, dice: '3d6' },
    proficiencies: { saves: [], skills: { stealth: 2 }, weapons: ['simple', 'martial'], armor: ['light', 'shield'] },
    actions: [
      'meleeAttack',
      'rangedAttack',
      'cunningDisengage',
      'cunningHide',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
    ],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'scimitar', offHand: 'shield', ranged: 'shortbow' },
    inventory: ['arrows'],
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    modelKey: 'goblin',
    portrait: 'bandit',
  }),
  // КД 14, 22 хита (3d10 + 6), скорость 15 м, ПО 1 — крупный стайный хищник с мощным укусом (SRD 5.2.1).
  A.creature('direWolf', {
    kind: 'monster',
    size: 'large',
    creatureType: 'beast',
    abilities: abilities(17, 15, 15, 3, 12, 7),
    speed: { ft: 50 },
    cr: 1,
    xp: 200,
    ac: { value: 14 },
    hp: { max: 22, dice: '3d10+6' },
    proficiencies: { saves: [], skills: { perception: 2, stealth: 1 }, weapons: [], armor: [] },
    features: ['packTactics'],
    actions: ['direBite', 'dash', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    senses: [{ sense: 'darkvision', range: { ft: 60 } }],
    modelKey: 'dire-wolf',
    portrait: 'wolf',
  }),
];

/**
 * Поверхности. В эффектах поверхности `target` — существо в ней, `self` — владелец (наложивший заклинание).
 */
const webSave: NonNullable<HazardDef['onEnter']> = [
  {
    e: 'if',
    cond: { not: { p: 'hasStatus', who: 'target', status: 'restrained', from: 'self' } },
    // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
    then: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'applyStatus', status: 'restrained', duration: 'concentration' }],
      },
    ],
  },
];
export const hazards: HazardDef[] = [
  A.hazard('web', {
    layer: 'ground',
    difficultTerrain: true,
    onEnter: webSave,
    onTurnStart: webSave,
    transforms: { ignite: null },
    duration: { hours: 1 },
  }),
  A.hazard('vines', { layer: 'ground', difficultTerrain: true, duration: { minutes: 1 } }),
  A.hazard('fog', { layer: 'cloud', blocksSight: true, duration: { hours: 1 } }),
  A.hazard('grease', {
    layer: 'ground',
    difficultTerrain: true,
    onEnter: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
      },
    ],
    onTurnEnd: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
      },
    ],
    duration: { minutes: 1 },
  }),
  A.hazard('moonbeam', {
    layer: 'ground',
    onEnter: [
      {
        e: 'save',
        who: 'target',
        ability: 'con',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'damage', type: 'radiant', amount: { dice: '2d10' } }],
        onSuccess: [{ e: 'damage', type: 'radiant', amount: { half: { dice: '2d10' } } }],
      },
    ],
    onTurnStart: [
      {
        e: 'save',
        who: 'target',
        ability: 'con',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'damage', type: 'radiant', amount: { dice: '2d10' } }],
        onSuccess: [{ e: 'damage', type: 'radiant', amount: { half: { dice: '2d10' } } }],
      },
    ],
    duration: { minutes: 1 },
  }),
  A.hazard('voidHunger', {
    layer: 'cloud',
    blocksSight: true,
    difficultTerrain: true,
    onTurnStart: [{ e: 'damage', type: 'cold', amount: { dice: '2d6' } }],
    onTurnEnd: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'damage', type: 'acid', amount: { dice: '2d6' } }],
      },
    ],
    duration: { minutes: 1 },
  }),
];
