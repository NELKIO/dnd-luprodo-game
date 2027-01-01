/**
 * Пак `campaign-stage0` — срез «Испытание звена» (лицензия `project`): отряд 3-го уровня, экзаменатор, «отчисленные»,
 * добыча, объекты карты, диалоги, карта `trialCourtyard` (B0, как есть) и сценарий `stage0-trial`.
 * Зависит от всех паков этапа 0 (подкласс Мастера боевых искусств и Убийцы — из `extended-2024`).
 */
import type { CreatureTemplate, DialogueDef, ScenarioDef } from '@luprodo/rules';
import { abilities, authoring, type ContentPack, ORIGINAL, SRD } from '../../src/pack';
import {
  CARAVAN_CREATURES,
  CARAVAN_DIALOGUES,
  CARAVAN_ITEMS,
  CARAVAN_LOC_EN,
  CARAVAN_LOC_RU,
  CARAVAN_LOOT_TABLES,
  CARAVAN_SCENARIO,
  caravanAmbush,
  caravanOpening,
} from './caravanChapter';
import { ECHO_CREATURES, ECHO_DIALOGUES, ECHO_LOC_EN, ECHO_LOC_RU, ECHO_MAPS, ECHO_SCENARIOS } from './echoChapter';
import fieldEn from './field.en.json';
import fieldRu from './field.ru.json';
import { FIELD_ACTIONS, FIELD_PROPS } from './fieldContent';
import en from './loc.en.json';
import ru from './loc.ru.json';
import { academyHall } from './maps/academyHall';
import { provincialRoad } from './maps/provincialRoad';
import { throneHall } from './maps/throneHall';
import { trialCourtyard } from './maps/trialCourtyard';
import {
  giveInspiration,
  TOURNAMENT_CREATURES,
  TOURNAMENT_DIALOGUES,
  TOURNAMENT_ITEMS,
  TOURNAMENT_SCENARIO,
  TOURNAMENT_STATUSES,
  tournamentBridge,
} from './tournamentChapter';

const PACK = 'campaign-stage0';
const A = authoring(PACK, ORIGINAL);
/** Именованные NPC на стат-блоках SRD 5.2.1 (Bandit Captain, Scout): происхождение — SRD, CC-BY-4.0 (в титрах). */
const SRD_BLOCK = authoring(PACK, SRD);
const gp = (n: number) => n * 100;

/** Ячейки заклинателя 3-го уровня: 4 первого круга и 2 второго. */
const CASTER_SLOTS = { spellSlot: { current: 6, max: 6, byLevel: [4, 2] } };
const COMMON_ACTIONS = [
  'dash',
  'disengage',
  'dodge',
  'help',
  'hide',
  'search',
  'jump',
  'drinkPotion',
  'escapeGrapple',
  // Доступна только с лёгким оружием в обеих руках (requires), остальным не мешает.
  'offhandAttack',
];

const party: CreatureTemplate[] = [
  // Кайрен Ирсан: человек, Благородный (+2 Сил, +1 Хар); стандартный массив 15/14/13/12/10/8.
  // КД 19: кольчуга 16 + щит 2 + боевой стиль «Оборона» 1. Хиты 28: 10 + 2 + 2 × (6 + 2).
  A.creature('kairen', {
    kind: 'character',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(17, 10, 14, 12, 13, 9),
    speed: { ft: 30 },
    classes: [{ classId: 'fighter', subclassId: 'battleMaster', level: 3 }],
    species: 'human',
    background: 'noble',
    weaponMasteries: ['longsword', 'javelin', 'shortsword'],
    hp: { max: 28 },
    proficiencies: {
      saves: ['str', 'con'],
      skills: {
        athletics: 1,
        perception: 1,
        history: 1,
        persuasion: 1,
        intimidation: 1,
        insight: 1,
        survival: 1,
        acrobatics: 1,
      },
      weapons: ['simple', 'martial'],
      armor: ['light', 'medium', 'heavy', 'shield'],
    },
    features: [
      'defense',
      'weaponMastery',
      'tacticalMind',
      'combatSuperiority',
      'studentOfWar',
      'maneuverTripAttack',
      'maneuverPrecisionAttack',
      'maneuverRiposte',
      'resourceful',
      'skillful',
      'versatile',
      'skilled',
    ],
    actions: ['meleeAttack', 'tripAttack', 'secondWind', 'actionSurge', 'throw', 'shove', 'grapple', ...COMMON_ACTIONS],
    reactions: ['opportunityAttack', 'riposte', 'precisionAttack'],
    resources: {
      secondWind: { current: 2, max: 2 },
      actionSurge: { current: 1, max: 1 },
      superiorityDice: { current: 4, max: 4 },
      heroicInspiration: { current: 1, max: 1 },
    },
    // Метательное копьё — в слоте дальнего боя (для «Броска»), второе — в сумке.
    equipment: { body: 'chainMail', mainHand: 'longsword', offHand: 'shield', ranged: 'javelin' },
    inventory: ['potionOfHealing', 'javelin'],
    modelKey: 'kairen-irsan',
    portrait: 'kairen-irsan',
  }),
  // Ильвера Тесс: тифлинг (наследие Преисподней), Преступница (+2 Лов, +1 Тел). КД 14, хиты 24: 8 + 2 + 2 × (5 + 2).
  A.creature('ilvera', {
    kind: 'character',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(8, 17, 14, 10, 12, 14),
    speed: { ft: 30 },
    classes: [{ classId: 'rogue', subclassId: 'assassin', level: 3 }],
    species: 'tiefling',
    background: 'criminal',
    // Короткий меч (Vex) и кинжал (Nick): вторая атака кинжалом — частью действия «Атака», бонус — на Хитрое действие.
    weaponMasteries: ['shortsword', 'dagger'],
    hp: { max: 24 },
    proficiencies: {
      saves: ['dex', 'int'],
      skills: { stealth: 2, sleightOfHand: 2, acrobatics: 1, deception: 1, perception: 1, insight: 1 },
      weapons: ['simple', 'rapier', 'scimitar', 'shortsword', 'whip', 'handCrossbow'],
      armor: ['light'],
    },
    spellcasting: { ability: 'cha' },
    features: [
      'expertise',
      'sneakAttack',
      'thievesCant',
      'weaponMastery',
      'cunningAction',
      'assassinate',
      'assassinsTools',
      'darkvision',
      'infernalLegacy',
      'otherworldlyPresence',
      'alert',
    ],
    actions: [
      'meleeAttack',
      'rangedAttack',
      'fireBolt',
      'steadyAim',
      'cunningDash',
      'cunningDisengage',
      'cunningHide',
      'shove',
      ...COMMON_ACTIONS,
    ],
    reactions: ['opportunityAttack', 'hellishRebuke'],
    resources: { hellishRebuke: { current: 1, max: 1 } },
    equipment: { body: 'leatherArmor', mainHand: 'shortsword', offHand: 'dagger', ranged: 'shortbow' },
    inventory: ['thievesTools', 'arrows', 'dagger', 'poisonersKit'],
    modelKey: 'ilvera-tess',
    portrait: 'ilvera-tess',
  }),
  // Тамир Вейл: человек, Моряк (+2 Мдр, +1 Сил). КД 15 (кольчужная рубаха 13 + щит 2), хиты 21: 8 + 1 + 2 × (5 + 1).
  A.creature('tamir', {
    kind: 'character',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(15, 10, 13, 8, 17, 12),
    speed: { ft: 30 },
    classes: [{ classId: 'cleric', subclassId: 'lifeDomain', level: 3 }],
    species: 'human',
    background: 'sailor',
    hp: { max: 21 },
    proficiencies: {
      saves: ['wis', 'cha'],
      skills: { acrobatics: 1, perception: 1, medicine: 1, insight: 1, religion: 1 },
      weapons: ['simple'],
      armor: ['light', 'medium', 'shield'],
    },
    features: [
      'divineOrderThaumaturge',
      'channelDivinity',
      'discipleOfLife',
      'lifeDomainSpells',
      'preserveLife',
      'resourceful',
      'skillful',
      'versatile',
      'tavernBrawler',
    ],
    actions: [
      'meleeAttack',
      'sacredFlame',
      'tollTheDead',
      'guidingBolt',
      'healingWord',
      'cureWounds',
      'bless',
      'spiritualWeapon',
      'holdPerson',
      'turnUndead',
      'divineSpark',
      'preserveLife',
      'shove',
      ...COMMON_ACTIONS,
    ],
    reactions: ['opportunityAttack'],
    resources: { ...CASTER_SLOTS, channelDivinity: { current: 2, max: 2 }, heroicInspiration: { current: 1, max: 1 } },
    equipment: { body: 'chainShirt', mainHand: 'mace', offHand: 'shield', neck: 'holySymbol' },
    modelKey: 'tamir-vale',
    portrait: 'tamir-vale',
  }),
  // Пим Окарь: гном, Мудрец (+2 Инт, +1 Тел). КД 11, хиты 20: 6 + 2 + 2 × (4 + 2).
  A.creature('pim', {
    kind: 'character',
    size: 'small',
    creatureType: 'humanoid',
    abilities: abilities(8, 13, 15, 17, 12, 10),
    speed: { ft: 30 },
    classes: [{ classId: 'wizard', subclassId: 'evoker', level: 3 }],
    species: 'gnome',
    background: 'sage',
    hp: { max: 20 },
    proficiencies: {
      saves: ['int', 'wis'],
      skills: { arcana: 2, history: 1, investigation: 1, insight: 1 },
      weapons: ['simple'],
      armor: [],
    },
    features: [
      'ritualAdept',
      'arcaneRecovery',
      'scholar',
      'evocationSavant',
      'potentCantrip',
      'darkvision',
      'gnomishCunning',
      'magicInitiate',
    ],
    actions: [
      'fireBolt',
      'rayOfFrost',
      'magicMissile',
      'burningHands',
      'grease',
      'scorchingRay',
      'mistyStep',
      'meleeAttack',
      ...COMMON_ACTIONS,
    ],
    reactions: ['opportunityAttack', 'shield'],
    resources: { ...CASTER_SLOTS, arcaneRecovery: { current: 1, max: 1 } },
    equipment: { mainHand: 'quarterstaff' },
    inventory: ['spellbook'],
    modelKey: 'pim-okar',
    portrait: 'pim-okar',
  }),
];

const npcs: CreatureTemplate[] = [
  // Магистр Хорвен Дол — экзаменатор, в бою не участвует.
  A.creature('horvenDol', {
    kind: 'npc',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(14, 12, 14, 13, 16, 12),
    speed: { ft: 30 },
    cr: 0,
    ac: { value: 12 },
    hp: { max: 33 },
    proficiencies: { saves: [], skills: { insight: 1, perception: 1 }, weapons: ['simple', 'martial'], armor: [] },
    modelKey: 'horven-dol',
    portrait: 'horven-dol',
  }),
  // Корвин Гаст — главарь «отчисленных» по стат-блоку Bandit Captain; у него ключ от сундука испытания.
  SRD_BLOCK.creature('corvinGast', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(15, 16, 14, 14, 11, 14),
    speed: { ft: 30 },
    cr: 2,
    xp: 450,
    ac: { value: 15 },
    hp: { max: 52, dice: '8d8+16' },
    proficiencies: {
      saves: ['str', 'dex', 'wis'],
      skills: { athletics: 1, deception: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    actions: ['multiattack', 'meleeAttack', 'throw', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack', 'parry'],
    equipment: { body: 'studdedLeather', mainHand: 'scimitar', ranged: 'dagger' },
    inventory: ['chestKey'],
    modelKey: 'corvin-gast',
    portrait: 'corvin-gast',
  }),
  // Лисса «Сорока» — разведчица по стат-блоку Scout, на галерее с длинным луком.
  SRD_BLOCK.creature('lissaMagpie', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abilities(11, 14, 12, 11, 13, 11),
    speed: { ft: 30 },
    cr: 0.5,
    xp: 100,
    ac: { value: 13 },
    hp: { max: 16, dice: '3d8+3' },
    proficiencies: {
      saves: [],
      skills: { nature: 2, perception: 2, stealth: 2, survival: 2 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    actions: ['multiattackRanged', 'rangedAttack', 'meleeAttack', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'shortsword', ranged: 'longbow' },
    inventory: ['arrows'],
    modelKey: 'lissa-magpie',
    portrait: 'lissa-magpie',
  }),
];

const story = (dialogue: string, node: string) => `story.${dialogue}.${node}`;

const receiptDetails = ['standard', 'flourRuse'] as const;

// Dialogue edges are local to a definition. Reuse the ordinary introduction verbatim
// after the choice, and keep it first for subsequent conversations with Horven.
function proctorIntroductions(intro: DialogueDef): DialogueDef[] {
  return [
    intro,
    ...receiptDetails.map(
      (detail): DialogueDef => ({
        ...intro,
        id: `proctor_yas_${detail}`,
        start: 'receipt',
        nodes: {
          ...intro.nodes,
          receipt: { kind: 'line', speaker: 'horven', text: story('yas', detail), next: 'question' },
          question: { kind: 'line', speaker: 'horven', text: story('yas', 'question'), next: 'answer' },
          answer: {
            kind: 'choice',
            options: [
              { id: 'show', text: story('yas', 'show'), next: 'shown' },
              { id: 'silent', text: story('yas', 'silent'), next: 'kept' },
            ],
          },
          shown: { kind: 'effect', effects: [{ e: 'setFlag', flag: 'yasReceiptShown', value: true }], next: 'ink' },
          ink: { kind: 'line', speaker: 'horven', text: story('yas', 'ink'), next: 'cover' },
          cover: { kind: 'line', speaker: 'horven', text: story('yas', 'cover'), next: intro.start },
          kept: { kind: 'effect', effects: [{ e: 'setFlag', flag: 'yasReceiptKept', value: true }], next: intro.start },
        },
      }),
    ),
  ];
}

function trialScenarios(trial: ScenarioDef) {
  return [
    trial,
    ...receiptDetails.map((detail) => {
      const startDialogue = `proctor_yas_${detail}`;
      return { ...trial, id: `${trial.id}-${detail}`, startDialogue, dialogues: [...trial.dialogues, startDialogue] };
    }),
  ].map((scenario) => ({ ...scenario, ...ORIGINAL }));
}

const dialogues: DialogueDef[] = [
  {
    id: 'proctor_complete',
    ...ORIGINAL,
    requiresPartyItem: 'trialSeal',
    start: 'seal',
    nodes: {
      seal: { kind: 'line', speaker: 'horven', text: story('proctor_complete', 'seal'), next: 'bell' },
      bell: { kind: 'line', speaker: 'horven', text: story('proctor_complete', 'bell'), next: 'end' },
      end: {
        kind: 'end',
        effects: [
          { e: 'setFlag', flag: 'trialPassed', value: true },
          { e: 'xp', amount: 50 },
          { e: 'endScene', outcome: 'victory' },
        ],
      },
    },
  },
  ...proctorIntroductions({
    id: 'proctor_intro',
    ...ORIGINAL,
    start: 'greet',
    nodes: {
      greet: { kind: 'line', speaker: 'horven', text: story('proctor_intro', 'greet'), next: 'task' },
      task: { kind: 'line', speaker: 'horven', text: story('proctor_intro', 'task'), next: 'ask' },
      ask: {
        kind: 'choice',
        options: [
          { id: 'read', text: story('proctor_intro', 'opt.read'), next: 'insight' },
          { id: 'go', text: story('proctor_intro', 'opt.go'), next: 'end' },
        ],
      },
      insight: {
        kind: 'check',
        who: 'bestParty',
        ability: 'wis',
        skill: 'insight',
        dc: 12,
        onSuccess: 'hint',
        onFail: 'end',
      },
      hint: { kind: 'effect', effects: [{ e: 'setFlag', flag: 'ambushHint', value: true }], next: 'hintLine' },
      hintLine: { kind: 'line', speaker: 'horven', text: story('proctor_intro', 'hint'), next: 'end' },
      end: { kind: 'end' },
    },
  }),
  {
    id: 'deserter_leader',
    ...ORIGINAL,
    start: 'greet',
    nodes: {
      greet: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'greet'), next: 'offer' },
      offer: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'offer'), next: 'choice' },
      choice: {
        kind: 'choice',
        speaker: 'corvin',
        options: [
          { id: 'persuade', text: story('deserter_leader', 'opt.persuade'), next: 'chkPersuade' },
          { id: 'intimidate', text: story('deserter_leader', 'opt.intimidate'), next: 'chkIntimidate' },
          { id: 'deceive', text: story('deserter_leader', 'opt.deceive'), next: 'chkDeceive' },
          { id: 'fight', text: story('deserter_leader', 'opt.fight'), next: 'fight' },
        ],
      },
      chkPersuade: {
        kind: 'check',
        who: 'bestParty',
        ability: 'cha',
        skill: 'persuasion',
        dc: 15,
        onSuccess: 'win',
        onFail: 'lose',
      },
      chkIntimidate: {
        kind: 'check',
        who: 'bestParty',
        ability: 'cha',
        skill: 'intimidation',
        dc: 14,
        onSuccess: 'win',
        onFail: 'lose',
      },
      chkDeceive: {
        kind: 'check',
        who: 'bestParty',
        ability: 'cha',
        skill: 'deception',
        dc: 13,
        onSuccess: 'win',
        onFail: 'lose',
      },
      // Успех: половина банды (оба бандита) уходит, бой — в облегчённом составе.
      win: {
        kind: 'effect',
        effects: [
          { e: 'setFlag', flag: 'banditsLeft', value: true },
          { e: 'removeEntity', entity: 'bandit1' },
          { e: 'removeEntity', entity: 'bandit2' },
        ],
        next: 'winLine',
      },
      winLine: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'win'), next: 'fightLight' },
      fightLight: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'light' }] },
      lose: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'lose'), next: 'ambush' },
      ambush: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'full', ambush: true }] },
      fight: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'full' }] },
    },
  },
];

export const campaignStage0: ContentPack = {
  id: PACK,
  records: {
    creatures: [...party, ...npcs, ...CARAVAN_CREATURES, ...TOURNAMENT_CREATURES, ...ECHO_CREATURES],
    items: [
      // «Щит наставника» (необычный): щит +2 и ещё +1 к КД.
      A.item('mentorShield', {
        icon: 'mentor-shield',
        kind: 'shield',
        slots: ['offHand'],
        rarity: 'uncommon',
        weightLb: 6,
        costCp: gp(200),
        shield: { bonus: 2 },
        modifiers: [{ m: 'ac', add: 1 }],
      }),
      // «Кольцо стойкости» (необычное): +1 ко всем спасброскам.
      A.item('ringOfResolve', {
        icon: 'ring',
        kind: 'wondrous',
        slots: ['ring1', 'ring2'],
        rarity: 'uncommon',
        costCp: gp(250),
        modifiers: [{ m: 'rollBonus', on: { roll: 'save', ability: 'all' }, value: 1 }],
      }),
      A.item('coinPouch', { icon: 'coin-pouch', kind: 'treasure', weightLb: 1, costCp: gp(45), currencyCp: gp(45) }),
      A.item('trialSeal', { kind: 'treasure', rarity: 'common', weightLb: 0.5 }),
      A.item('chestKey', { icon: 'key', kind: 'key', weightLb: 0, key: { props: ['chest_trial'] } }),
      ...CARAVAN_ITEMS,
      ...TOURNAMENT_ITEMS,
    ],
    statuses: [...TOURNAMENT_STATUSES, caravanOpening],
    actions: [
      giveInspiration,
      ...FIELD_ACTIONS,
      // Взрыв бочки с маслом: шар 3 м в точке бочки, спасбросок Ловкости Сл 13, 3d6 огнём, половина при успехе.
      A.action('oilBarrelBurst', {
        icon: 'explosion',
        tags: ['harmful'],
        economy: 'free',
        targeting: { type: 'area', shape: 'sphere', size: { ft: 10 }, origin: 'point', range: { ft: 0 } },
        resolution: { kind: 'save', ability: 'dex', dc: 13 },
        outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '3d6' }, type: 'fire' }], onSaveSuccess: 'half' },
      }),
    ],
    props: [
      ...FIELD_PROPS,
      A.prop('gate', { passableWhenOpen: true }),
      A.prop('arch'),
      A.prop('barrel_oil', {
        cover: 'half',
        breakable: { ac: 10, hp: 5, breakOn: { damageTypes: ['fire'] }, burst: 'oilBarrelBurst' },
      }),
      A.prop('torch'),
      A.prop('chest', { cover: 'half' }),
      A.prop('ladder'),
      A.prop('crate', { cover: 'half', breakable: { ac: 12, hp: 10 } }),
      A.prop('banner'),
      A.prop('banner_royal'),
      A.prop('debris', { cover: 'half' }),
      A.prop('brazier', { cover: 'half' }),
      A.prop('desk', { cover: 'half', breakable: { ac: 11, hp: 8 } }),
      A.prop('bookshelf', { cover: 'threeQuarters', breakable: { ac: 12, hp: 14 } }),
      A.prop('wagon', { cover: 'threeQuarters' }),
      A.prop('throne', { cover: 'half' }),
      A.prop('boulder', { cover: 'threeQuarters' }),
      A.prop('tree', { cover: 'half' }),
    ],
    lists: [
      // Сундук испытания: щит наставника, кольцо, 2 зелья лечения, печать испытания и 45 зм.
      A.list('trialChest', [
        'mentorShield',
        'ringOfResolve',
        'potionOfHealing',
        'potionOfHealing',
        'trialSeal',
        'coinPouch',
      ]),
      ...CARAVAN_LOOT_TABLES,
    ],
    dialogues: [...dialogues, ...CARAVAN_DIALOGUES, ...TOURNAMENT_DIALOGUES, ...ECHO_DIALOGUES],
    maps: [
      { ...trialCourtyard, ...ORIGINAL },
      { ...academyHall, ...ORIGINAL },
      { ...provincialRoad, ...ORIGINAL },
      { ...throneHall, ...ORIGINAL },
      { ...tournamentBridge, ...ORIGINAL },
      { ...caravanAmbush, ...ORIGINAL },
      ...ECHO_MAPS,
    ],
    scenarios: [
      ...trialScenarios({
        id: 'stage0-trial',
        mapId: 'trialCourtyard',
        party: [
          { templateId: 'kairen', spawnId: 'kairen', controller: 'p1' },
          { templateId: 'ilvera', spawnId: 'ilvera', controller: 'p1' },
          { templateId: 'tamir', spawnId: 'tamir', controller: 'p1' },
          { templateId: 'pim', spawnId: 'pim', controller: 'p1' },
        ],
        npcs: [
          { templateId: 'horvenDol', spawnId: 'horven', faction: 'neutral' },
          { templateId: 'corvinGast', spawnId: 'corvin', faction: 'hostile' },
          { templateId: 'bandit', spawnId: 'bandit1', faction: 'hostile' },
          { templateId: 'bandit', spawnId: 'bandit2', faction: 'hostile' },
          { templateId: 'wolf', spawnId: 'wolf', faction: 'hostile' },
          { templateId: 'lissaMagpie', spawnId: 'lissa', faction: 'hostile' },
          { templateId: 'skeleton', spawnId: 'skeleton1', faction: 'hostile' },
          { templateId: 'skeleton', spawnId: 'skeleton2', faction: 'hostile' },
        ],
        encounters: {
          full: {
            spawnIds: ['corvin', 'bandit1', 'bandit2', 'wolf', 'lissa'],
            ambushSpawnIds: ['skeleton1', 'skeleton2'],
          },
          light: { spawnIds: ['corvin', 'wolf', 'lissa'] },
        },
        dialogues: ['proctor_complete', 'proctor_intro', 'deserter_leader'],
        startDialogue: 'proctor_intro',
        zoneTriggers: [{ zone: 'leaderConfrontation', dialogue: 'deserter_leader', once: true }],
      }),
      { ...CARAVAN_SCENARIO, ...ORIGINAL },
      { ...TOURNAMENT_SCENARIO, ...ORIGINAL },
      ...ECHO_SCENARIOS,
    ],
  },
  // Безымянные противники среза — «отчисленные» и стражи оссуария: описания кампании вместо общих из SRD.
  // Правится только поле `description`; запись остаётся стат-блоком SRD (SRD5.2.1 / CC-BY-4.0).
  patches: {
    creatures: {
      bandit: { description: 'content.campaign-stage0.creature.bandit.desc' },
      wolf: { description: 'content.campaign-stage0.creature.wolf.desc' },
      skeleton: { description: 'content.campaign-stage0.creature.skeleton.desc' },
    },
  },
  loc: {
    ru: { ...ru, ...CARAVAN_LOC_RU, ...fieldRu, ...ECHO_LOC_RU },
    en: { ...en, ...CARAVAN_LOC_EN, ...fieldEn, ...ECHO_LOC_EN },
  },
};
