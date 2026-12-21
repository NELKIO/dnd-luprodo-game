/** Пробная глава 2. Провинциальный тракт, последняя пара выездной практики. */
import type {
  CreatureTemplate,
  DialogueDef,
  ItemDef,
  ListDef,
  MapDef,
  MapProp,
  ScenarioDef,
  Vec3,
} from '@luprodo/rules';
import { abilities, authoring, ORIGINAL, SRD, type WithProvenance } from '../../src/pack';
import { provincialRoad } from './maps/provincialRoad';

const A = authoring('campaign-stage0', ORIGINAL);
const veteran = authoring('campaign-stage0', SRD);
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const east = Math.PI / 2;
const north = 3.5;
const south = 2.5;
const wagon = { min: v(-1.25, 0, -0.75), max: v(1.25, 1.8, 0.75) };
const crate = { min: v(-0.5, 0, -0.5), max: v(0.5, 0.9, 0.5) };
const rock = { min: v(-0.75, 0, -0.75), max: v(0.75, 1.4, 0.75) };
const oil = (id: string, x: number, z: number): MapProp => ({
  id,
  kind: 'barrel_oil',
  pos: v(x, 0, z),
  rotY: 0,
  blocks: { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) },
  hazardOnBreak: 'fire',
});

// Сохраняем обе гряды, четыре пандуса и обочины. В scene3d «road» — маска раскраски плит
// единого пола по XZ. Утапливаем её верх, чтобы и в геометрии не было двух плоскостей на y=0.
const road = structuredClone(provincialRoad);
const bounds = road.zones.find((z) => z.kind === 'cameraBounds');
if (!bounds) throw new Error('provincialRoad: missing cameraBounds for caravanClear');
export const caravanAmbush: MapDef = {
  id: 'caravanAmbush',
  name: A.key('map', 'caravanAmbush', 'name'),
  size: road.size,
  cell: road.cell,
  brushes: road.brushes
    .filter((b) => b.id !== 'road_cross')
    .map((b) => (b.id === 'road_main' ? { ...b, min: v(0, -0.2, 14), max: v(44, -0.02, 22) } : b)),
  props: [
    ...road.props.filter((p) => p.kind === 'tree' || p.kind === 'boulder'),
    { id: 'wagon_lead', kind: 'wagon', pos: v(18.25, 0, 18.25), rotY: Math.PI, blocks: wagon },
    { id: 'wagon_rear', kind: 'wagon', pos: v(25.75, 0, 18.25), rotY: Math.PI, blocks: wagon },
    // Сундук сдвинут к южной колее: через середину можно пробежать и дотянуться до крышки.
    {
      id: 'chest_caravan',
      kind: 'chest',
      pos: v(22, 0, 16.5),
      rotY: 0,
      blocks: { min: v(-0.5, 0, -0.5), max: v(0.5, 0.7, 0.5) },
      interact: ['open', 'loot'],
      state: { locked: false, open: false },
      lootTable: 'caravanChest',
    },
    { id: 'crate_w', kind: 'crate', pos: v(14.5, 0, 16.5), rotY: 0, blocks: crate },
    { id: 'crate_e', kind: 'crate', pos: v(29.5, 0, 19.5), rotY: east, blocks: crate },
    { id: 'crate_lead', kind: 'crate', pos: v(18, 0, 14.5), rotY: east, blocks: crate },
    { id: 'crate_rear', kind: 'crate', pos: v(26, 0, 21.5), rotY: 0, blocks: crate },
    // Три независимых радиуса по 3 м: западное звено, командование, восточное звено.
    oil('barrel_oil_w', 15.25, 19.75),
    oil('barrel_oil_c', 22.25, 21.25),
    oil('barrel_oil_e', 29.25, 16.25),
    { id: 'boulder_n', kind: 'boulder', pos: v(19.25, north, 26.75), rotY: 0, blocks: rock },
    { id: 'boulder_s', kind: 'boulder', pos: v(24.75, south, 9.25), rotY: Math.PI, blocks: rock },
    { id: 'ladder_n', kind: 'ladder', pos: v(22.25, 0, 25.9), rotY: Math.PI, interact: ['climb'] },
    { id: 'ladder_s', kind: 'ladder', pos: v(21.75, 0, 10.1), rotY: 0, interact: ['climb'] },
  ],
  climbLinks: [
    { from: v(22.25, 0, 25.25), to: v(22.25, north, 26.75), kind: 'ladder' },
    { from: v(21.75, 0, 10.75), to: v(21.75, south, 9.25), kind: 'ladder' },
  ],
  spawns: [
    { id: 'kairen', entityTemplate: 'kairen', pos: v(12.25, 0, 18.25), facing: east, faction: 'party' },
    { id: 'ilvera', entityTemplate: 'ilvera', pos: v(20.75, north, 27.25), facing: Math.PI, faction: 'party' },
    { id: 'tamir', entityTemplate: 'tamir', pos: v(31.75, 0, 17.75), facing: -east, faction: 'party' },
    { id: 'pim', entityTemplate: 'pim', pos: v(23.25, south, 8.75), facing: 0, faction: 'party' },
    {
      id: 'caravanCaptain',
      entityTemplate: 'caravanCaptain',
      pos: v(21.25, 0, 19.75),
      facing: -east,
      faction: 'hostile',
    },
    { id: 'caravanMage', entityTemplate: 'caravanMage', pos: v(23.25, 0, 20.75), facing: Math.PI, faction: 'hostile' },
    { id: 'caravanGuard1', entityTemplate: 'caravanGuard', pos: v(16.25, 0, 18.25), facing: -east, faction: 'hostile' },
    { id: 'caravanGuard2', entityTemplate: 'caravanGuard', pos: v(27.75, 0, 17.75), facing: east, faction: 'hostile' },
    { id: 'caravanScout1', entityTemplate: 'caravanScout', pos: v(19.25, 0, 20.75), facing: 0, faction: 'hostile' },
    {
      id: 'caravanScout2',
      entityTemplate: 'caravanScout',
      pos: v(24.75, 0, 15.25),
      facing: Math.PI,
      faction: 'hostile',
    },
    // До конца схватки кучер под днищем: взрыв масла не должен лишить звено финала.
    {
      id: 'caravanDriver',
      entityTemplate: 'caravanDriver',
      pos: v(23.25, 0, 19.75),
      facing: -east,
      faction: 'neutral',
      hidden: true,
    },
  ],
  zones: [...road.zones, { id: 'caravanClear', kind: 'trigger', poly: bounds.poly }],
  lighting: { ...road.lighting, timeOfDay: 'dusk' },
};

export const CARAVAN_ITEMS: ItemDef[] = [
  A.item('caravanManifest', { icon: 'scroll', kind: 'treasure', weightLb: 0 }),
  A.item('caravanSignet', {
    icon: 'ring',
    kind: 'wondrous',
    slots: ['ring1', 'ring2'],
    rarity: 'uncommon',
    costCp: 15000,
    modifiers: [{ m: 'rollBonus', on: { roll: 'initiative' }, value: 1 }],
  }),
];

export const CARAVAN_LOOT_TABLES: WithProvenance<ListDef>[] = [
  A.list('caravanChest', ['caravanManifest', 'caravanSignet', 'potionOfHealing', 'potionOfHealing', 'coinPouch']),
];

const humanoid = { size: 'medium', creatureType: 'humanoid', speed: { ft: 30 } } as const;
export const CARAVAN_CREATURES: CreatureTemplate[] = [
  // Ветеран на основе Bandit Captain: сохраняет парирование и два удара, но только 6 КЗ вместо 8.
  veteran.creature('caravanCaptain', {
    ...humanoid,
    kind: 'monster',
    abilities: abilities(15, 16, 14, 14, 11, 14),
    cr: 2,
    xp: 450,
    ac: { value: 15 },
    hp: { max: 39, dice: '6d8+12' },
    proficiencies: {
      saves: ['str', 'dex', 'wis'],
      skills: { athletics: 1, deception: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    actions: ['multiattack', 'meleeAttack', 'throw', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack', 'parry'],
    equipment: { body: 'studdedLeather', mainHand: 'scimitar', ranged: 'dagger' },
    modelKey: 'caravan-captain',
    portrait: 'caravan-captain',
  }),
  // Только I круг. На Щит уходит та же ячейка, что и на контроль узкого прохода.
  A.creature('caravanMage', {
    ...humanoid,
    kind: 'monster',
    abilities: abilities(9, 14, 12, 15, 12, 11),
    cr: 1,
    xp: 200,
    ac: { value: 12 },
    hp: { max: 16, dice: '3d8+3' },
    proficiencies: { saves: ['int'], skills: { arcana: 1 }, weapons: ['simple'], armor: [] },
    spellcasting: { ability: 'int' },
    actions: [
      'fireBolt',
      'rayOfFrost',
      'grease',
      'burningHands',
      'meleeAttack',
      'dash',
      'disengage',
      'search',
      'escapeGrapple',
    ],
    reactions: ['shield', 'opportunityAttack'],
    resources: { spellSlot: { current: 2, max: 2, byLevel: [2] } },
    equipment: { mainHand: 'quarterstaff' },
    modelKey: 'caravan-mage',
    portrait: 'caravan-mage',
  }),
  A.creature('caravanGuard', {
    ...humanoid,
    kind: 'monster',
    abilities: abilities(14, 12, 12, 10, 10, 9),
    cr: 0.25,
    xp: 50,
    ac: { value: 14 },
    hp: { max: 11, dice: '2d8+2' },
    proficiencies: { saves: [], skills: { athletics: 1 }, weapons: ['simple', 'martial'], armor: ['medium'] },
    actions: ['meleeAttack', 'shove', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'chainShirt', mainHand: 'shortsword' },
    modelKey: 'caravan-guard',
    portrait: 'caravan-guard',
  }),
  A.creature('caravanScout', {
    ...humanoid,
    kind: 'monster',
    abilities: abilities(10, 14, 10, 10, 13, 10),
    cr: 0.25,
    xp: 50,
    ac: { value: 13 },
    hp: { max: 9, dice: '2d8' },
    proficiencies: { saves: [], skills: { perception: 1 }, weapons: ['simple', 'martial'], armor: ['light'] },
    actions: ['rangedAttack', 'meleeAttack', 'dash', 'disengage', 'search', 'escapeGrapple'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'dagger', ranged: 'shortbow' },
    inventory: ['arrows'],
    modelKey: 'lissa-magpie',
    portrait: 'lissa-magpie',
  }),
  A.creature('caravanDriver', {
    ...humanoid,
    kind: 'npc',
    abilities: abilities(12, 10, 12, 10, 14, 11),
    cr: 0,
    ac: { value: 10 },
    hp: { max: 11, dice: '2d8+2' },
    proficiencies: { saves: [], skills: { animalHandling: 1 }, weapons: [], armor: [] },
    modelKey: 'caravan-driver',
    portrait: 'caravan-driver',
  }),
];

// Инициатива — проверка Ловкости: checkRolled снимает преимущество сразу после броска.
export const caravanOpening = A.status('caravanOpening', {
  icon: 'bless',
  modifiers: [{ m: 'rollMode', on: { roll: 'initiative' }, mode: 'advantage' }],
  endsOn: [{ event: 'checkRolled', as: 'actor' }, { event: 'combatEnd' }],
});

const intro = 'caravan_ambush_intro';
const call = 'caravan_clear';
const hint = 'caravan_driver';
const victory = 'caravan_victory';
const line = (dialogue: string, node: string) => `story.${dialogue}.${node}`;
const guards = ['caravanGuard1', 'caravanGuard2'];
const escort = ['caravanCaptain', 'caravanMage', 'caravanScout1', 'caravanScout2'];

export const CARAVAN_DIALOGUES: DialogueDef[] = [
  {
    id: intro,
    ...ORIGINAL,
    start: 'dusk',
    nodes: {
      dusk: { kind: 'line', speaker: 'narrator', text: line(intro, 'dusk'), next: 'cargo' },
      cargo: { kind: 'line', speaker: 'ilvera', text: line(intro, 'cargo'), next: 'oil' },
      oil: { kind: 'line', speaker: 'pim', text: line(intro, 'oil'), next: 'order' },
      order: { kind: 'line', speaker: 'tamir', text: line(intro, 'order'), next: 'toll' },
      toll: { kind: 'line', speaker: 'caravanCaptain', text: line(intro, 'toll'), next: 'choice' },
      choice: {
        kind: 'choice',
        speaker: 'caravanCaptain',
        options: [
          { id: 'persuade', text: line(intro, 'opt.persuade'), next: 'persuade' },
          { id: 'deceive', text: line(intro, 'opt.deceive'), next: 'deceive' },
          { id: 'intimidate', text: line(intro, 'opt.intimidate'), next: 'intimidate' },
          { id: 'fight', text: line(intro, 'opt.fight'), next: 'full' },
        ],
      },
      persuade: { kind: 'check', ability: 'cha', skill: 'persuasion', dc: 14, onSuccess: 'yield', onFail: 'refuse' },
      deceive: { kind: 'check', ability: 'cha', skill: 'deception', dc: 13, onSuccess: 'distract', onFail: 'refuse' },
      intimidate: { kind: 'check', ability: 'cha', skill: 'intimidation', dc: 14, onSuccess: 'flee', onFail: 'refuse' },
      yield: { kind: 'line', speaker: 'caravanGuard1', text: line(intro, 'yield'), next: 'light' },
      distract: {
        kind: 'effect',
        effects: [
          { e: 'setFlag', flag: 'caravanSurprised', value: true },
          { e: 'applyStatus', status: 'caravanOpening', to: 'actor' },
        ],
        next: 'papers',
      },
      papers: { kind: 'line', speaker: 'caravanCaptain', text: line(intro, 'papers'), next: 'light' },
      flee: { kind: 'line', speaker: 'ilvera', text: line(intro, 'flee'), next: 'light' },
      refuse: { kind: 'line', speaker: 'caravanCaptain', text: line(intro, 'refuse'), next: 'full' },
      light: {
        kind: 'end',
        effects: [
          ...guards.map((entity) => ({ e: 'removeEntity' as const, entity })),
          { e: 'startCombat', encounter: 'light' },
        ],
      },
      full: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'full' }] },
    },
  },
  {
    id: victory,
    ...ORIGINAL,
    requiresPartyItem: 'caravanManifest',
    start: 'witness',
    nodes: {
      witness: { kind: 'line', speaker: 'caravanDriver', text: line(victory, 'witness'), next: 'receipt' },
      receipt: { kind: 'line', speaker: 'kairen', text: line(victory, 'receipt'), next: 'bell' },
      bell: { kind: 'line', speaker: 'narrator', text: line(victory, 'bell'), next: 'end' },
      end: {
        kind: 'end',
        effects: [
          { e: 'xp', amount: 100 },
          { e: 'endScene', outcome: 'victory' },
        ],
      },
    },
  },
  {
    id: call,
    ...ORIGINAL,
    start: 'call',
    nodes: {
      call: { kind: 'line', speaker: 'caravanDriver', text: line(call, 'call'), next: 'end' },
      end: { kind: 'end' },
    },
  },
  {
    id: hint,
    ...ORIGINAL,
    start: 'chest',
    nodes: {
      chest: { kind: 'line', speaker: 'caravanDriver', text: line(hint, 'chest'), next: 'end' },
      end: { kind: 'end' },
    },
  },
];

export const CARAVAN_SCENARIO: ScenarioDef = {
  id: 'stage0-caravan',
  mapId: caravanAmbush.id,
  party: caravanAmbush.spawns
    .filter((s) => s.faction === 'party')
    .map((s) => ({ templateId: s.entityTemplate, spawnId: s.id, controller: 'p1' })),
  npcs: caravanAmbush.spawns
    .filter((s) => s.faction !== 'party')
    .map((s) => ({ templateId: s.entityTemplate, spawnId: s.id, faction: s.faction })),
  encounters: { full: { spawnIds: [...escort, ...guards] }, light: { spawnIds: escort } },
  // talk выбирает первый подходящий диалог кучера: с накладной — финал, без неё — подсказка.
  dialogues: [intro, victory, hint, call],
  startDialogue: intro,
  // Триггер безусловный: Яс зовёт к себе, не предполагая, что сундук ещё полон.
  // При разговоре с ним requiresPartyItem проверяет накладную у всего звена.
  zoneTriggers: [
    { zone: 'caravanClear', once: true, effects: [{ e: 'spawn', entity: 'caravanDriver' }], dialogue: call },
  ],
};

export const CARAVAN_LOC_RU: Record<string, string> = {
  'content.campaign-stage0.map.caravanAmbush.name': 'Засада на караван',
  'content.campaign-stage0.status.caravanOpening.name': 'Пока капитан отвлёкся',
  'content.campaign-stage0.status.caravanOpening.desc':
    'Успешный обман даёт говорящему преимущество на бросок инициативы.',
  'content.campaign-stage0.creature.caravanCaptain.name': 'Капитан Гаральд Вейн',
  'content.campaign-stage0.creature.caravanCaptain.desc':
    'За двадцать лет на тракте Вейн потерял ухо, две роты и ни одной посылки. Парирует первый удар, отвечает двумя.',
  'content.campaign-stage0.creature.caravanMage.name': 'Маг-сопровождающий',
  'content.campaign-stage0.creature.caravanMage.desc':
    'Смазывает оси по договору, дорогу под вашими ногами — по собственной инициативе. Берегитесь огня.',
  'content.campaign-stage0.creature.caravanGuard.name': 'Стражник обоза',
  'content.campaign-stage0.creature.caravanGuard.desc':
    'За серебряный в день держит строй у колеса. За второй согласен не заглядывать под тент.',
  'content.campaign-stage0.creature.caravanScout.name': 'Лучница обоза',
  'content.campaign-stage0.creature.caravanScout.desc':
    'По свистку Вейна ныряет под борт. По второму бьёт из короткого лука по тем, кто высунулся.',
  'content.campaign-stage0.creature.caravanDriver.name': 'Кучер Яс',
  'content.campaign-stage0.creature.caravanDriver.desc':
    'Развозит припасы по дворам Академии. Узнаёт в лицо всех, кто хоть раз помог ему разгрузить телегу.',
  'content.campaign-stage0.item.caravanManifest.name': 'Накладная контрабандистов',
  'content.campaign-stage0.item.caravanManifest.desc':
    '«Язык говяжий, солёный. Одна штука, вес — девять пудов». Внизу печать Верхнего двора. Покажите накладную кучеру Ясу.',
  'content.campaign-stage0.item.caravanSignet.name': 'Перстень гильдии',
  'content.campaign-stage0.item.caravanSignet.desc':
    'Крошечное колесо на печатке поворачивается за миг до опасности. +1 к инициативе.',
  'story.caravan_ambush_intro.dusk':
    'Сумерки на Провинциальном тракте. Поперёк дороги — ваш учебный шлагбаум. Обе повозки Верхнего двора встали. Из-под тента донёсся низкий звон.',
  'story.caravan_ambush_intro.cargo':
    'Нашла пропажу, Эйрен. У нашего Колокола с утра нет языка, а у их солонины вдруг появился слух.',
  'story.caravan_ambush_intro.oil':
    'С южной гряды вижу три бочки масла. У средней — Вейн и его маг. Скажи одно тёплое слово.',
  'story.caravan_ambush_intro.order':
    'Восток перекрыл. Рия держит север. Помните, что сказал магистр? «Сундук между повозками. Накладную принести читаемой».',
  'story.caravan_ambush_intro.toll':
    'Сынок, я за проход уже заплатил. Академии Лупродо. Хочешь знать, кто у вас берёт деньги? Подойди поближе.',
  'story.caravan_ambush_intro.opt.persuade':
    '[Убеждение, Сл 14] Стража, сложите мечи и сдайте груз. Даю слово Лупродо: уйдёте целыми.',
  'story.caravan_ambush_intro.opt.deceive':
    '[Обман, Сл 13] Ревизия Магического Надзора. Капитан, где справка о том, что мясо не поёт?',
  'story.caravan_ambush_intro.opt.intimidate':
    '[Запугивание, Сл 14] Повозки в кольце. Обе лучницы на мушке. Кто хочет жить — в канаву!',
  'story.caravan_ambush_intro.opt.fight': 'Огонь по команде! Команда — огонь! (Начать бой немедленно.)',
  'story.caravan_ambush_intro.yield': 'Слышал, брат? Сам Лупродо поручился. Мечи на землю. Капитан, дальше вы сами.',
  'story.caravan_ambush_intro.papers':
    'Как не поёт? Мне же выдали… Вы двое, бегом на заставу за справкой! Стойте. Да это ж студенты! К оружию!',
  'story.caravan_ambush_intro.flee': 'Оба мечника уже в канаве. Лучницы на месте. Ну, обещание есть обещание.',
  'story.caravan_ambush_intro.refuse': 'Пока ты говорил, мои девочки натянули тетивы. По грядам!',
  'story.caravan_clear.call': 'Эй, звено! Это Яс, кучер, у задней повозки! У кого накладная — подходите, я распишусь!',
  'story.caravan_driver.chest': 'В сундуке между телегами найдёте накладную. Принесите мне — я за груз распишусь.',
  'story.caravan_victory.witness':
    'Вот она, печать Верхнего двора. Я им сказал: язык Колокола через заставу не провезёшь. А они: «Везёшь солонину, Яс». Куда ставить крестик?',
  'story.caravan_victory.receipt':
    'Под строкой «Возвращено Академии Лупродо». А здесь, где «Причина возврата»… Пиши: «Подало голос».',
  'story.caravan_victory.bell':
    'Яс ставит крестик. Под тентом гудит бронза. Впервые за весь день из Академии отвечает Колокол.',
};

export const CARAVAN_LOC_EN: Record<string, string> = {
  'content.campaign-stage0.map.caravanAmbush.name': 'Caravan Ambush',
  'content.campaign-stage0.status.caravanOpening.name': 'Distracted Captain',
  'content.campaign-stage0.status.caravanOpening.desc':
    'The speaker rolls initiative with advantage after a successful deception.',
  'content.campaign-stage0.creature.caravanCaptain.name': 'Captain Harald Vane',
  'content.campaign-stage0.creature.caravanCaptain.desc':
    'In twenty years on the road, Vane has lost an ear, two companies and not a single parcel. He parries once and strikes twice.',
  'content.campaign-stage0.creature.caravanMage.name': 'Escort Mage',
  'content.campaign-stage0.creature.caravanMage.desc':
    'Greasing the axles is in his contract. Greasing the road under your feet is a personal touch. Watch out for fire.',
  'content.campaign-stage0.creature.caravanGuard.name': 'Caravan Guard',
  'content.campaign-stage0.creature.caravanGuard.desc':
    'One silver a day to hold the line by the wheels. Another to keep his nose out of the cargo.',
  'content.campaign-stage0.creature.caravanScout.name': 'Caravan Archer',
  'content.campaign-stage0.creature.caravanScout.desc':
    'At Vane’s first whistle she ducks behind the wagon. At the second she puts a shortbow arrow through the first head to pop up.',
  'content.campaign-stage0.creature.caravanDriver.name': 'Yas the Driver',
  'content.campaign-stage0.creature.caravanDriver.desc':
    'Delivers supplies to the Academy courts. Remembers the face of every student who ever helped him unload.',
  'content.campaign-stage0.item.caravanManifest.name': 'Smugglers’ Manifest',
  'content.campaign-stage0.item.caravanManifest.desc':
    '“Salted ox tongue. One piece, weight: three hundred pounds.” The Upper Court seal is at the bottom. Show it to Yas the driver.',
  'content.campaign-stage0.item.caravanSignet.name': 'Guild Signet',
  'content.campaign-stage0.item.caravanSignet.desc':
    'The tiny wheel on the seal turns a heartbeat before danger strikes. +1 to initiative.',
  'story.caravan_ambush_intro.dusk':
    'Dusk on the Provincial Road. Your practice tollgate has stopped both Upper Court wagons. A low chime sounds beneath the canvas.',
  'story.caravan_ambush_intro.cargo':
    'Found it, Airen. Our Bell lost its tongue this morning, and their salted beef just developed an ear for music.',
  'story.caravan_ambush_intro.oil':
    'I can see three oil barrels from the south ridge. Vane and his mage are by the middle one. Just say something warm.',
  'story.caravan_ambush_intro.order':
    'East is sealed. Riya has the north. Remember the Master’s words? “Chest between the wagons. Bring the manifest back legible.”',
  'story.caravan_ambush_intro.toll':
    'Son, I’ve already paid my toll. To Luprodo Academy. Want to know who takes the money at your school? Come a little closer.',
  'story.caravan_ambush_intro.opt.persuade':
    '[Persuasion, DC 14] Guards, lay down your swords and hand over the cargo. You’ll walk away unharmed. You have my word as a Luprodo.',
  'story.caravan_ambush_intro.opt.deceive':
    '[Deception, DC 13] Magic Inspectorate. Captain, where’s your certificate of non-singing meat?',
  'story.caravan_ambush_intro.opt.intimidate':
    '[Intimidation, DC 14] Wagons surrounded. Both archers in our sights. Into the ditch if you want to live!',
  'story.caravan_ambush_intro.opt.fight': 'Fire on my command! Fire! (Start combat immediately.)',
  'story.caravan_ambush_intro.yield':
    'Hear that, brother? A Luprodo gave his word. Swords down. You’re on your own, Captain.',
  'story.caravan_ambush_intro.papers':
    'Non-singing? But they gave me… You two, back to the tollhouse for the papers! Wait. They’re students! To arms!',
  'story.caravan_ambush_intro.flee':
    'Both swordsmen hit the ditch. Archers haven’t moved. Well, a promise is a promise.',
  'story.caravan_ambush_intro.refuse': 'While you were talking, my girls drew their bows. Sweep the ridges!',
  'story.caravan_clear.call':
    'Squad! It’s Yas, by the rear wagon! Whoever has the manifest, come over and I’ll sign it!',
  'story.caravan_driver.chest':
    'Check the chest between the carts for the manifest. Bring it here and I’ll sign for the cargo.',
  'story.caravan_victory.witness':
    'There’s the Upper Court seal. I told them, you’ll never get the Bell’s tongue past the gate. “It’s salted beef, Yas,” they said. Where do I put my mark?',
  'story.caravan_victory.receipt':
    'Under “Returned to Luprodo Academy”. And here, under “Reason for return”… Put “It spoke up.”',
  'story.caravan_victory.bell':
    'Yas makes his mark. Bronze hums beneath the canvas. For the first time all day, the Bell answers from the Academy.',
};
