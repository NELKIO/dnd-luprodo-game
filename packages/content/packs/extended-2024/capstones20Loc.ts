import { apexActions, apexFeatures, apexReactions, apexStatuses } from './capstones20';

const texts: Record<string, [string, string, string, string]> = {
  livingLegend: [
    'Живая легенда',
    'Living Legend',
    'На 10 минут получите преимущество на проверки Харизмы. Раз в свой ход превратите промах оружием в попадание. Реакцией перебросьте проваленный спасбросок.',
    'For 10 minutes, gain advantage on Charisma checks. Once on each of your turns, turn a weapon miss into a hit. Use a reaction to reroll a failed save.',
  ],
  unerringStrike: [
    'Безошибочный удар',
    'Unerring Strike',
    'Раз в свой ход превратите промах оружием в попадание.',
    'Once on each of your turns, turn a missed weapon attack into a hit.',
  ],
  legendaryResolve: [
    'Легендарная решимость',
    'Legendary Resolve',
    'Реакцией перебросьте проваленный спасбросок и используйте новый результат.',
    'Use your reaction to reroll a failed save. You must use the new roll.',
  ],
  elderChampion: [
    'Чемпион Древних',
    'Elder Champion',
    'На 1 минуту восстанавливайте 10 хитов в начале каждого своего хода и творите заклинания бонусным действием вместо действия. Враги в Ауре защиты (9 м) совершают с помехой спасброски против ваших заклинаний и Божественного канала.',
    'For 1 minute, regain 10 HP at the start of each of your turns and cast action spells as bonus actions. Enemies in your Aura of Protection (9 m) have disadvantage on saves against your spells and Channel Divinity.',
  ],
  elderWrath: [
    'Гнев Древних',
    'Wrath of the Ancients',
    'Враги в Ауре защиты (9 м) совершают спасброски с помехой.',
    'Enemies in your Aura of Protection (9 m) make saves with disadvantage.',
  ],
  elderMagic: [
    'Магия Древних',
    'Magic of the Ancients',
    'Выберите заклинание со временем накладывания «действие», чтобы сотворить его бонусным действием в этот ход.',
    'Choose a spell with a casting time of one action to cast as a bonus action this turn.',
  ],
  avengingAngel: [
    'Ангел мщения',
    'Avenging Angel',
    'На 10 минут получите скорость полёта 18 м и возможность парить. Враг, начавший ход в Ауре защиты (9 м), совершает спасбросок Мудрости. При провале он испуган на 1 минуту или до получения урона. Все атаки по нему совершаются с преимуществом.',
    'Fly at 18 m and hover for 10 minutes. An enemy starting its turn in your Aura of Protection (9 m) makes a Wisdom save. On a failure, it is frightened for 1 minute or until damaged. All attacks against it have advantage.',
  ],
  frightfulAura: [
    'Устрашающая аура',
    'Frightful Aura',
    'Вы испуганы на 1 минуту или до получения урона. Атаки по вам совершаются с преимуществом.',
    'You are frightened for 1 minute or until damaged. Attacks against you have advantage.',
  ],
  end_elderChampion: [
    'Завершить облик чемпиона',
    'End Elder Champion',
    'Завершите превращение без действия.',
    'End the transformation without using an action.',
  ],
  end_avengingAngel: [
    'Завершить облик ангела',
    'End Avenging Angel',
    'Завершите превращение без действия.',
    'End the transformation without using an action.',
  ],
  primalArmor: [
    'Природная броня',
    'Primal Armor',
    'КД зверя равен 13 + модификатор Мудрости следопыта.',
    'The beast’s AC equals 13 + the ranger’s Wisdom modifier.',
  ],
  legendLore: [
    'Знание легенд',
    'Legend Lore',
    'За 10 минут сожгите благовония на 250 зм. Назовите легендарную личность, место или предмет. Мастер откроет вам связанные с ними предания.',
    'Spend 10 minutes burning incense worth 250 GP. Name a legendary person, place or object. The DM reveals lore about the subject.',
  ],
  communeWithNature: [
    'Общение с природой',
    'Commune with Nature',
    'За 1 минуту узнайте у Мастера до трёх фактов о местности в пределах 4,8 км на природе или 90 м под землёй. Можно провести как ритуал.',
    'In 1 minute, ask the DM for up to three facts about the terrain within 4.8 km outdoors or 90 m underground. Can be cast as a ritual.',
  ],
  treeStride: [
    'Путь через деревья',
    'Tree Stride',
    'Концентрация до 1 минуты. Раз за ход с разрешения Мастера войдите в живое дерево и выйдите из другого дерева того же вида в пределах 150 м. На вход и выход потратьте по 1,5 м движения.',
    'Concentrate for up to 1 minute. Once per turn, with the DM confirming eligible trees, enter a living tree and emerge from another of the same kind within 150 m. Spend 1.5 m of movement each to enter and leave.',
  ],
  scrying: [
    'Наблюдение',
    'Scrying',
    'За 10 минут выберите существо или знакомое место на том же плане. Мастер разрешает спасбросок Мудрости существа и описывает видимое и слышимое через сенсор. Концентрация до 10 минут.',
    'Cast over 10 minutes, choosing a creature or a familiar place on the same plane. The DM resolves the creature’s Wisdom save and describes what the sensor sees and hears. Concentration up to 10 minutes.',
  ],
  yolandesRegalPresence: [
    'Царственное присутствие Иоланды',
    'Yolande’s Regal Presence',
    'Концентрация до 1 минуты. Враги в пределах 3 м при провале спасброска Мудрости получают 4к6 психического урона, падают ничком и отталкиваются на 3 м. При успехе — только половина урона.',
    'Concentrate for up to 1 minute. Enemies within 3 m take 4d6 psychic damage, fall prone and are pushed 3 m on a failed Wisdom save. On success they take only half damage.',
  ],
};
export function apexLoc(lang: 'ru' | 'en') {
  const loc: Record<string, string> = {};
  const ru = lang === 'ru';
  for (const record of [...apexActions, ...apexReactions, ...apexStatuses, ...apexFeatures]) {
    const t = texts[record.id];
    if (!t) throw new Error(`Missing apex text: ${record.id}`);
    loc[record.name] = ru ? t[0] : t[1];
    const usage =
      ('apex' in record && record.apex === 'paladinAvatar') || ('origin' in record && record.id !== 'primalArmor');
    if (record.description)
      loc[record.description] =
        (ru ? t[2] : t[3]) +
        (usage
          ? ru
            ? ' Бонусное действие, раз за долгий отдых. Повторно — за ячейку 5-го круга.'
            : ' Bonus action, once per long rest. Spend a level 5 slot to use again.'
          : '');
  }
  return loc;
}
