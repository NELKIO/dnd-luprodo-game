/** Пробная глава 1. Финал межфакультетского турнира Академии Лупродо. */
import type { CreatureTemplate, DialogueDef, MapDef, ScenarioDef } from '@luprodo/rules';
import { abilities, authoring, ORIGINAL } from '../../src/pack';
import { astralBridge } from './maps/astralBridge';

const A = authoring('campaign-stage0', ORIGINAL);
const captain = 'teamB_2';
const mage = 'teamB_3';
const cleric = 'teamB_4';
const archer = 'teamB_5';
const horven = 'arbiterHorven';
const rivals: Record<string, string> = {
  [captain]: 'rivalCaptain',
  [mage]: 'rivalMage',
  [cleric]: 'rivalCleric',
  [archer]: 'rivalArcher',
};
// Два свободных места арены — для возвращения с трибун. На награждении это уже мирные студенты.
const podium: Record<string, string> = { teamB_1: 'rivalCaptain', teamB_6: 'rivalArcher' };
const bounds = astralBridge.zones.find((z) => z.kind === 'cameraBounds');
if (!bounds) throw Error('Missing astralBridge camera bounds');

// Сохраняем id, геометрию и все десять позиций симулятора. В бандле шаблоны спаунов должны
// совпадать со сценарием; исходную арену и её экспорт для свободного боя не меняем.
export const tournamentBridge: MapDef = {
  ...astralBridge,
  spawns: [
    ...astralBridge.spawns.map((spawn) => {
      const guest = podium[spawn.id];
      if (guest) return { ...spawn, entityTemplate: guest, faction: 'neutral' as const, hidden: true };
      return { ...spawn, entityTemplate: rivals[spawn.id] ?? spawn.entityTemplate };
    }),
    {
      id: horven,
      entityTemplate: horven,
      pos: { x: 4.25, y: 0, z: 17.25 },
      facing: Math.PI / 2,
      faction: 'neutral',
    },
  ],
  zones: [...astralBridge.zones, { id: 'tournamentClear', kind: 'trigger', poly: bounds.poly }],
};

const student = {
  kind: 'npc',
  size: 'medium',
  creatureType: 'humanoid',
  speed: { ft: 30 },
  xp: 0, // Опыт за весь финал выдаёт Хорвен, не за выбывших студентов.
} as const;
const common = ['meleeAttack', 'dash', 'disengage', 'search', 'escapeGrapple'];
// После полуфинала у «Венца» остались только ячейки I круга. Без мультиатак и залпов II круга.
const slots = (n: number) => ({ spellSlot: { current: n, max: n, byLevel: [n] } });

export const TOURNAMENT_CREATURES: CreatureTemplate[] = [
  A.creature('rivalCaptain', {
    ...student,
    classes: [{ classId: 'paladin', subclassId: 'oathOfDevotion', level: 3 }],
    abilities: abilities(16, 10, 14, 8, 12, 15),
    hp: { max: 28 },
    proficiencies: {
      saves: ['wis', 'cha'],
      skills: { athletics: 1, persuasion: 1, insight: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light', 'medium', 'heavy', 'shield'],
    },
    actions: ['sacredWeapon', 'shove', ...common],
    reactions: ['opportunityAttack', 'parry'],
    resources: { channelDivinity: { current: 1, max: 1 } },
    equipment: { body: 'chainMail', mainHand: 'longsword' },
    modelKey: 'rival-captain',
    portrait: 'rival-captain',
  }),
  A.creature('rivalMage', {
    ...student,
    classes: [{ classId: 'wizard', subclassId: 'evoker', level: 3 }],
    abilities: abilities(8, 14, 13, 16, 10, 14),
    hp: { max: 17 },
    proficiencies: { saves: ['int', 'wis'], skills: { arcana: 2, history: 1 }, weapons: ['simple'], armor: [] },
    actions: ['fireBolt', 'rayOfFrost', 'grease', 'magicMissile', ...common],
    reactions: ['shield', 'opportunityAttack'],
    resources: slots(3),
    equipment: { mainHand: 'quarterstaff' },
    modelKey: 'rival-mage',
    portrait: 'rival-mage',
  }),
  A.creature('rivalArcher', {
    ...student,
    classes: [{ classId: 'ranger', level: 3 }],
    abilities: abilities(10, 16, 12, 8, 15, 14),
    hp: { max: 25 },
    proficiencies: {
      saves: ['str', 'dex'],
      skills: { perception: 2, stealth: 1, acrobatics: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light', 'medium', 'shield'],
    },
    features: ['archery'],
    actions: ['rangedAttack', 'hide', ...common],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'shortsword', ranged: 'longbow' },
    inventory: ['arrows'],
    modelKey: 'rival-archer',
    portrait: 'rival-archer',
  }),
  A.creature('rivalCleric', {
    ...student,
    classes: [{ classId: 'cleric', level: 3 }],
    abilities: abilities(14, 10, 13, 12, 16, 9),
    hp: { max: 21 },
    proficiencies: {
      saves: ['wis', 'cha'],
      skills: { medicine: 1, religion: 1 },
      weapons: ['simple'],
      armor: ['light', 'medium', 'shield'],
    },
    actions: ['bless', 'healingWord', 'sacredFlame', ...common],
    reactions: ['opportunityAttack'],
    resources: slots(2),
    equipment: { body: 'chainShirt', mainHand: 'mace', offHand: 'shield', neck: 'holySymbol' },
    modelKey: 'rival-cleric',
    portrait: 'rival-cleric',
  }),
  A.creature(horven, {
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
];

export const TOURNAMENT_ITEMS = [
  A.item('tournamentTrophy', { kind: 'treasure', rarity: 'rare', weightLb: 2 }),
  A.item('tournamentPurse', { icon: 'pouch', kind: 'treasure', currencyCp: 12000 }),
];

// У StoryEffect нет выдачи ресурса всей группе. Инициатива лидера вызывает checkRolled до
// combatStarted: один раз распространяем вдохновение на союзников (эманация исключает самого лидера).
export const giveInspiration = A.action('giveInspiration', {
  tags: [],
  economy: 'free',
  targeting: {
    type: 'area',
    shape: 'emanation',
    origin: 'self',
    size: { ft: 15 },
    filter: { p: 'relation', a: 'self', b: 'target', is: 'ally' },
  },
  resolution: { kind: 'auto' },
  outcomes: {
    once: [{ e: 'applyStatus', to: 'self', status: 'tournamentInspiration' }],
    always: [{ e: 'applyStatus', to: 'target', status: 'tournamentInspiration' }],
  },
});
export const TOURNAMENT_STATUSES = [
  A.status('tournamentCheer', {
    triggers: [
      {
        on: 'checkRolled',
        do: [
          { e: 'removeStatus', from: 'self', status: 'tournamentCheer' },
          { e: 'useAction', action: giveInspiration.id, free: true },
        ],
      },
    ],
  }),
  A.status('tournamentInspiration', {
    icon: 'bless',
    // Восполняем потраченный на переброс заряд. У героев без такого ресурса тоже есть боевой бонус.
    triggers: [{ on: 'statusApplied', do: [{ e: 'resource', who: 'self', res: 'heroicInspiration', delta: 1 }] }],
    modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'advantage' }],
    endsOn: [{ event: 'attackRolled', as: 'actor' }, { event: 'combatEnd' }],
  }),
];

const intro = 'tournament_intro';
const victory = 'tournament_victory';
const option = (id: string) => ({ id, text: `story.${intro}.opt.${id}`, next: id });
const line = (speaker: string, node: string, next: string, dialogue = intro) => ({
  kind: 'line' as const,
  speaker,
  text: `story.${dialogue}.${node}`,
  next,
});

export const TOURNAMENT_DIALOGUES: DialogueDef[] = [
  {
    id: intro,
    ...ORIGINAL,
    start: 'sky',
    nodes: {
      sky: line('narrator', 'sky', 'rules'),
      rules: line(horven, 'rules', 'challenge'),
      challenge: line(captain, 'challenge', 'dawn'),
      dawn: line('teamA_1', 'dawn', 'stars'),
      stars: line(mage, 'stars', 'proof'),
      proof: line('teamA_4', 'proof', 'aim'),
      aim: line(archer, 'aim', 'retort'),
      retort: line('teamA_2', 'retort', 'formation'),
      formation: line(cleric, 'formation', 'chalk'),
      chalk: line('teamA_3', 'chalk', 'choice'),
      choice: {
        kind: 'choice',
        speaker: captain,
        text: `story.${intro}.choice`,
        options: [option('insight'), option('honor'), option('fight')],
      },
      // Один check — один навык. Уточняем подход, чтобы игрок видел свой бонус до броска.
      insight: {
        kind: 'choice',
        speaker: 'teamA_1',
        text: `story.${intro}.insight`,
        options: [option('observe'), option('arcana')],
      },
      observe: {
        kind: 'check',
        who: 'bestParty',
        ability: 'wis',
        skill: 'insight',
        dc: 12,
        onSuccess: 'read',
        onFail: 'feint',
      },
      arcana: {
        kind: 'check',
        who: 'bestParty',
        ability: 'int',
        skill: 'arcana',
        dc: 12,
        onSuccess: 'read',
        onFail: 'feint',
      },
      read: {
        kind: 'effect',
        effects: [{ e: 'setFlag', flag: 'tournamentInsight', value: true }],
        next: 'hint',
      },
      hint: line('teamA_1', 'hint', 'inspired'),
      feint: line(mage, 'feint', 'fight'),
      honor: {
        kind: 'choice',
        speaker: 'teamA_1',
        text: `story.${intro}.honor`,
        options: [option('persuade'), option('intimidate')],
      },
      persuade: {
        kind: 'check',
        who: 'bestParty',
        ability: 'cha',
        skill: 'persuasion',
        dc: 13,
        onSuccess: 'pledge',
        onFail: 'quip',
      },
      intimidate: {
        kind: 'check',
        who: 'bestParty',
        ability: 'cha',
        skill: 'intimidation',
        dc: 13,
        onSuccess: 'pledge',
        onFail: 'quip',
      },
      pledge: {
        kind: 'effect',
        effects: [{ e: 'setFlag', flag: 'tournamentHonor', value: true }],
        next: 'blush',
      },
      blush: line(captain, 'blush', 'inspired'),
      quip: line(captain, 'quip', 'fight'),
      inspired: {
        kind: 'end',
        effects: [
          { e: 'applyStatus', status: 'tournamentCheer', to: 'leader' },
          { e: 'startCombat', encounter: 'final' },
        ],
      },
      fight: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'final' }] },
    },
  },
  {
    id: victory,
    ...ORIGINAL,
    start: 'whistle',
    nodes: {
      whistle: line(horven, 'whistle', 'return', victory),
      return: {
        kind: 'effect',
        effects: [
          ...Object.keys(rivals).map((entity) => ({ e: 'despawn' as const, entity })),
          ...Object.keys(podium).map((entity) => ({ e: 'spawn' as const, entity })),
        ],
        next: 'tower',
      },
      tower: line('teamB_6', 'tower', 'bow', victory),
      bow: line('teamB_1', 'bow', 'key', victory),
      key: line('teamA_1', 'key', 'cup', victory),
      cup: line(horven, 'cup', 'stars', victory),
      stars: line('narrator', 'stars', 'end', victory),
      end: {
        kind: 'end',
        effects: [
          { e: 'setFlag', flag: 'tournamentChampion', value: true },
          { e: 'giveItem', item: 'tournamentTrophy', to: 'leader' },
          { e: 'giveItem', item: 'tournamentPurse' },
          { e: 'xp', amount: 150 },
          { e: 'endScene', outcome: 'victory' },
        ],
      },
    },
  },
];

export const TOURNAMENT_SCENARIO: ScenarioDef = {
  id: 'stage0-tournament',
  mapId: tournamentBridge.id,
  party: tournamentBridge.spawns
    .filter((s) => s.faction === 'party')
    .map((s) => ({ templateId: s.entityTemplate, spawnId: s.id, controller: 'p1' })),
  npcs: tournamentBridge.spawns
    .filter((s) => s.faction !== 'party')
    .map((s) => ({ templateId: s.entityTemplate, spawnId: s.id, faction: s.faction })),
  encounters: { final: { spawnIds: Object.keys(rivals) } },
  dialogues: [intro, victory],
  startDialogue: intro,
  // Первый тик исследования возможен только после победы. Разговор с Хорвеном ведёт туда же.
  zoneTriggers: [{ zone: 'tournamentClear', dialogue: victory, once: true }],
};
