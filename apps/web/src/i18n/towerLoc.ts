import { SPIRE_BIOMES, type SpireBiome, type TowerBoonId, type TowerLaw } from '@luprodo/game';
import { MAX_CHARACTER_LEVEL } from '@luprodo/rules';
import type { Lang } from '../url';

const labels = {
  title: ['Башня Испытаний Лупродо', 'Luprodo Tower of Trials'],
  academy: ['Академия Лупродо', 'Luprodo Academy'],
  back: ['В главное меню', 'Main menu'],
  tower: ['Башня Испытаний', 'Tower of Trials'],
  close: ['Закрыть', 'Close'],
  guide: ['Правила восхождения', 'Ascent rules'],
  prepare: ['Сбор отряда', 'Party assembly'],
  heroes: ['Выбор героев', 'Choose heroes'],
  archetypes: ['Архетипы', 'Archetypes'],
  noHeroes: [
    'Создайте героя в главном меню, чтобы взять его в Башню.',
    'Create a hero in the main menu to bring them to the tower.',
  ],
  remove: ['Убрать из отряда', 'Remove from party'],
  full: ['Уберите героя, чтобы сменить состав', 'Remove a hero to change the party'],
  preview: ['Предпросмотр · Этаж 1', 'Preview · Floor 1'],
  missingSeed: ['Введите сид Башни', 'Enter a tower seed'],
  law: ['Закон этажа', 'Floor law'],
  noBoons: ['Первый дар ждёт вас после победы.', 'Win a battle to earn your first boon.'],
  again: ['Новое восхождение', 'New ascent'],
  boss: ['Босс', 'Boss'],
  hall: ['Зал рекордов', 'Hall of records'],
  return: ['К Башне', 'Return to the tower'],
  intro: [
    'Семь этажей, один отряд. На вершине вас ждёт трон. За ним — бесконечность.',
    'Seven floors, one party. A throne awaits at the summit. Beyond it lies eternity.',
  ],
  rules: [
    'Раны, потраченные ячейки, умения и запас зелий переходят в следующий бой. Между этажами выберите дар и одно действие в святилище.',
    'Wounds, spent slots, class resources and potions carry over. Between floors, choose one boon and one shrine action.',
  ],
  squad: ['Отряд', 'Party'],
  pick: ['Выберите от 1 до 4 героев', 'Choose 1–4 heroes'],
  roster: ['Мои герои', 'My heroes'],
  presets: ['Герои Академии', 'Academy heroes'],
  settings: ['Условия восхождения', 'Ascent settings'],
  difficulty: ['Сложность', 'Difficulty'],
  normal: ['Обычная', 'Normal'],
  trial: ['Испытание', 'Trial'],
  iron: ['Без права на ошибку', 'No mistakes'],
  normalHint: ['Выжившие поднимают павших с 1 ОЗ. Очки ×1.', 'Survivors revive fallen allies at 1 HP. Score ×1.'],
  trialHint: [
    'Враги сильнее. Павшие встают с 1 ОЗ. Очки ×1,35.',
    'Stronger enemies. Fallen allies rise at 1 HP. Score ×1.35.',
  ],
  ironHint: [
    'Больше врагов. Если к концу боя хоть один герой не на ногах, восхождение окончено. Очки ×1,75.',
    'More enemies. End a battle with even one hero out of action and the run ends. Score ×1.75.',
  ],
  level: ['Уровень', 'Level'],
  startLevel: ['Стартовый уровень', 'Starting level'],
  ascending: ['Авто · ур. 3 → 16', 'Auto · Lv. 3 → 16'],
  fixed: ['Без автопрокачки', 'No auto-levels'],
  levels: [
    'Уровни по этажам: 3 · 5 · 7 · 9 · 11 · 13 · 16. Дары могут ускорить рост.',
    'Levels by floor: 3 · 5 · 7 · 9 · 11 · 13 · 16. Boons can speed up your progress.',
  ],
  fixedHint: [
    'Уровень повышают только дары. Исходные герои не изменятся.',
    'Only boons raise your level. Your original heroes stay unchanged.',
  ],
  seed: ['Сид Башни', 'Tower seed'],
  roll: ['Новый сид', 'New seed'],
  begin: ['Начать восхождение', 'Begin ascent'],
  resume: ['Продолжить восхождение', 'Resume ascent'],
  enter: ['Войти в бой', 'Enter battle'],
  floor: ['Этаж', 'Floor'],
  redraw: ['Пересобрать Башню', 'Reroll tower'],
  redrawHint: [
    'Сменить сид, планировку и стражей до первого боя.',
    'Change seed, layout and guards before the first battle.',
  ],
  scout: ['Сначала разведать', 'Scout first'],
  scoutHint: [
    'Исследуйте боковые залы до боя. За пунктиром проснутся стражи. Алтарь и реликварий доступны и в бою.',
    'Explore the side chambers before combat. Cross the dashed line to wake the guards. The shrine and reliquary also work in battle.',
  ],
  plan: ['План этажа', 'Floor plan'],
  metre: ['м', 'm'],
  guards: ['Стражи', 'Guards'],
  raised: ['Возвышение', 'High ground'],
  chasm: ['Пропасть', 'Chasm'],
  petals: ['Лепестки', 'Petals'],
  water: ['Вода', 'Water'],
  exposed: ['Под открытым небом', 'Exposed'],
  light: ['Свет', 'Light'],
  relay: ['Портал', 'Relay'],
  drain: ['Шлюз', 'Sluice'],
  quench: ['Гаситель', 'Quench seal'],
  spireShrine: ['Алтарь', 'Shrine'],
  spireChest: ['Реликварий', 'Reliquary'],
  spireBrazier: ['Жаровня', 'Brazier'],
  spireObelisk: ['Обелиск', 'Obelisk'],
  spireCrystal: ['Кристалл', 'Crystal'],
  spireVat: ['Взрывоопасный чан', 'Explosive vat'],
  clear: ['Ясно', 'Clear'],
  eclipse: ['Затмение', 'Eclipse'],
  storm: ['Гроза', 'Storm'],
  rain: ['Дождь', 'Rain'],
  fog: ['Туман', 'Fog'],
  sakura: ['Цветение', 'Blossom'],
  ascent: ['Карта восхождения', 'Ascent map'],
  threat: ['Угроза', 'Threat'],
  passed: ['Пройдено', 'Cleared'],
  current: ['Вы здесь', 'You are here'],
  endless: ['Бесконечный Шпиль', 'Endless Spire'],
  summit: ['Шпиль покорён', 'Summit conquered'],
  triumph: [
    'Седьмая печать пала. Сохраните победу или рискните отрядом: за шпилем враги крепнут с каждым этажом.',
    'The seventh seal is broken. Claim your victory or risk the party: beyond the spire, enemies grow stronger on every floor.',
  ],
  retire: ['Завершить забег', 'End run'],
  confirm: ['Записать результат и распустить отряд?', 'Record the result and disband your party?'],
  cancel: ['Отмена', 'Cancel'],
  yes: ['Завершить', 'End run'],
  boons: ['Дары Академии', 'Academy boons'],
  pickOne: ['Выберите один из трёх даров для всего отряда', 'Choose one of three boons for the whole party'],
  spoils: ['Собранные дары', 'Collected boons'],
  common: ['Обычный', 'Common'],
  rare: ['Редкий', 'Rare'],
  legendary: ['Легендарный', 'Legendary'],
  shrine: ['Святилище передышки', 'Sanctuary of respite'],
  chooseRite: ['Выберите один обряд перед следующим боем', 'Choose one rite before the next battle'],
  rest: ['Короткий отдых', 'Short rest'],
  brew: ['Ковка зелий', 'Potion forge'],
  ritual: ['Ритуал восстановления', 'Restoration rite'],
  restHint: [
    'Потратить доступные Кости Хитов до исцеления и восстановить умения короткого отдыха.',
    'Spend available Hit Dice until healed and recharge short-rest abilities.',
  ],
  brewHint: [
    'Каждому по 2 зелья лечения. В сумке до 20 расходников.',
    'Gain 2 healing potions per hero. Each bag holds 20 consumables.',
  ],
  ritualHint: [
    'Вернуть до 2 ячеек каждому заклинателю, начиная с высшего круга.',
    'Restore up to 2 slots per caster, highest circle first.',
  ],
  hp: ['ОЗ', 'HP'],
  dice: ['Кости Хитов', 'Hit Dice'],
  potions: ['Зелья', 'Potions'],
  slots: ['Ячейки', 'Slots'],
  score: ['Очки стиля', 'Style points'],
  turns: ['Ходы', 'Turns'],
  date: ['Дата', 'Date'],
  scoreHint: [
    'Быстрые победы с высоким запасом ОЗ приносят больше очков.',
    'Win quickly and keep HP high to earn more points.',
  ],
  fallen: ['Отряд пал', 'Party fallen'],
  retired: ['Восхождение завершено', 'Run complete'],
  empty: [
    'Летопись пуста. Станьте первым покорителем Башни.',
    'The chronicle is empty. Be the first to conquer the tower.',
  ],
  saveError: [
    'Нет доступа к хранилищу. Прогресс останется только до закрытия страницы.',
    'Storage unavailable. Progress lasts only until this page is closed.',
  ],
  error: [
    'Не удалось подготовить восхождение. Проверьте отряд и попробуйте ещё раз.',
    'Could not prepare the ascent. Check your party and try again.',
  ],
} as const satisfies Record<string, readonly [string, string]>;
const trials = [
  ['Засада', 'Ambush'],
  ['Испытание стихий', 'Trial of elements'],
  ['Дуэль элиты', 'Elite duel'],
  ['Осада', 'Siege'],
  ['Магический вихрь', 'Arcane vortex'],
  ['Преддверие трона', 'Throne antechamber'],
  ['Владыка шпиля', 'Lord of the spire'],
] as const satisfies readonly (readonly [string, string])[];
const laws = {
  ambush: ['Засада: у врагов +2 к инициативе.', 'Ambushers gain +2 initiative.'],
  flame: ['Пламя: атаки оружием врагов наносят ещё 1 урон огнём.', 'Enemy weapon attacks deal 1 extra fire damage.'],
  frost: ['Стужа: атаки оружием врагов наносят ещё 1 урон холодом.', 'Enemy weapon attacks deal 1 extra cold damage.'],
  duel: ['Мастерство: у врагов +1 к броскам атаки.', 'Elite opponents gain +1 to attack rolls.'],
  siege: ['Укрепления: у врагов +1 к классу доспеха.', 'Fortifications grant enemies +1 Armour Class.'],
  vortex: ['Вихрь: заклинания врагов наносят ещё 2 урона.', 'Enemy spells deal 2 extra damage.'],
  throne: ['Верность трону: у врагов +2 к спасброскам.', 'Throne guards gain +2 to saving throws.'],
  sovereign: [
    'Воля владыки: босс получает преимущество на спасброски.',
    'The sovereign has advantage on saving throws.',
  ],
} satisfies Record<TowerLaw, [string, string]>;
const boons = {
  heart: [
    ['Сердце дуба', '+8 к текущим и максимальным ОЗ.'],
    ['Oak heart', '+8 current and maximum HP.'],
  ],
  ward: [
    ['Янтарная печать', '+6 временных ОЗ в начале каждого боя.'],
    ['Amber seal', 'Gain 6 temporary HP at the start of every battle.'],
  ],
  dawn: [
    ['Звон рассвета', '+4 к инициативе во всех боях.'],
    ['Dawn chime', '+4 initiative in every battle.'],
  ],
  panacea: [
    ['Эликсир феникса', 'Пополнить запас до одного зелья высшего лечения на героя.'],
    ['Phoenix elixir', 'Supply each hero with a potion of superior healing if missing.'],
  ],
  elixir: [
    ['Запас лекаря', 'Сразу получить по 3 зелья лечения, до 20 расходников.'],
    ['Healer’s cache', 'Gain 3 healing potions now, up to 20 consumables.'],
  ],
  boots: [
    ['Крылатые сапоги', '+3 м к скорости передвижения.'],
    ['Winged boots', '+3 m movement speed.'],
  ],
  blade: [
    ['Лунная заточка', '+2 к урону атак оружием.'],
    ['Moon edge', '+2 damage on weapon attacks.'],
  ],
  aegis: [
    ['Эгида ученика', '+1 к классу доспеха.'],
    ['Student’s aegis', '+1 Armour Class.'],
  ],
  ember: [
    ['Плащ саламандры', 'Сопротивление огню и молнии.'],
    ['Salamander cloak', 'Resistance to fire and lightning.'],
  ],
  winter: [
    ['Северное стекло', 'Сопротивление холоду и кислоте.'],
    ['Northern glass', 'Resistance to cold and acid.'],
  ],
  stars: [
    ['Звёздная призма', '+3 к урону атак заклинаниями.'],
    ['Star prism', '+3 damage on spell attacks.'],
  ],
  focus: [
    ['Тихая мысль', 'Преимущество на проверки концентрации.'],
    ['Still mind', 'Advantage on concentration checks.'],
  ],
  oath: [
    ['Клятва стража', '+2 ко всем спасброскам.'],
    ['Warden’s oath', '+2 to all saving throws.'],
  ],
  recovery: [
    ['Глубокий источник', 'Сразу восстановить все ячейки заклинаний.'],
    ['Deep well', 'Restore all spell slots now.'],
  ],
  valor: [
    ['Песнь доблести', 'Каждая следующая победа лечит 5 ОЗ.'],
    ['Song of valour', 'Heal 5 HP on every future victory.'],
  ],
  spring: [
    ['Живая руна', 'В начале боя вернуть одну ячейку наивысшего потраченного круга.'],
    ['Living rune', 'Restore one slot of the highest spent circle each battle.'],
  ],
  phoenix: [
    ['Перо феникса', 'Сразу восстановить все ОЗ и Кости Хитов.'],
    ['Phoenix plume', 'Restore all HP and Hit Dice now.'],
  ],
  wisdom: [
    ['Книга наставника', `Сразу повысить уровень на 1, до ${MAX_CHARACTER_LEVEL}.`],
    ['Mentor’s tome', `Gain 1 level now, up to level ${MAX_CHARACTER_LEVEL}.`],
  ],
  crown: [
    ['Венец ректора', `Сразу повысить уровень на 2, до ${MAX_CHARACTER_LEVEL}.`],
    ['Rector’s crown', `Gain 2 levels now, up to level ${MAX_CHARACTER_LEVEL}.`],
  ],
  blessing: [
    ['Благословение шпиля', '+1к4 к атакам и спасброскам на первые 3 раунда боя.'],
    ['Spire blessing', '+1d4 to attack rolls and saving throws for the first 3 rounds of every battle.'],
  ],
  bastion: [
    ['Бастион Академии', '+2 к классу доспеха.'],
    ['Academy bastion', '+2 Armour Class.'],
  ],
} satisfies Record<TowerBoonId, [[string, string], [string, string]]>;

const lore = {
  spireVault: [
    'Первый обет ученики вырезали на камне. Среди обелисков ещё видны следы резца. Обойдите помост через боковые ниши.',
    'Apprentices carved their first oath in stone. Chisel marks still scar the obelisks. The alcoves offer a way around the dais.',
  ],
  spireCatwalks: [
    'Когда Шпиль вырос над облаками, винтовую лестницу разорвало. Ищите тайный балкон над пропастью и парные порталы.',
    'The spiral stair broke when the Spire rose above the clouds. Look for paired relays and a hidden balcony above the void.',
  ],
  spireCrucible: [
    'Алхимики ушли, но вода всё прибывает. Откройте шлюзы, чтобы осушить бассейны. Берегитесь огня рядом с чанами.',
    'The alchemists are gone, but the water keeps rising. Open the sluices to drain the pools. Keep fire away from the vats.',
  ],
  spirePrism: [
    'Здесь зеркальщики спрятали мастерскую. Кристаллы преграждают обзор. Разбейте их или войдите в боковой зал через портал.',
    'The mirror makers hid their workshop here. Crystals block sight. Shatter them or take a relay to the side chamber.',
  ],
  spirePinnacle: [
    'Четыре обелиска удерживают трон над бездной. Погасите печати, чтобы остановить удары с небес.',
    'Four obelisks hold the throne above the abyss. Quench the seals to stop strikes from the sky.',
  ],
} satisfies Record<SpireBiome, [string, string]>;

export function towerLoc(lang: Lang) {
  const i = lang === 'ru' ? 0 : 1;
  return {
    t: (key: keyof typeof labels) => labels[key][i],
    biome: (id: SpireBiome) => SPIRE_BIOMES[id][lang],
    lore: (id: SpireBiome) => lore[id][i],
    trial: (index: number) => trials[index]?.[i] ?? labels.endless[i],
    law: (id: TowerLaw) => laws[id][i],
    boon: (id: TowerBoonId) => boons[id][i],
  };
}
