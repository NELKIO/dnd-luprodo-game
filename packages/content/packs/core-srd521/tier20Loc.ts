import { A } from './shared';
import { epicBoons } from './tier20';

type Text = [string, string, string, string];
const entries: Record<string, Text> = {
  boonOfCombatProwess: [
    'Дар боевого мастерства',
    'Boon of Combat Prowess',
    'Раз за ход можно превратить промах при броске атаки в попадание.',
    'Once per turn, you can turn a missed attack roll into a hit.',
  ],
  boonOfDimensionalTravel: [
    'Дар пространственного перемещения',
    'Boon of Dimensional Travel',
    'Сразу после действия Атака или Магия можно телепортироваться на расстояние до 9 м в видимое свободное место.',
    'Immediately after the Attack or Magic action, you can teleport up to 9 m to an unoccupied space you can see.',
  ],
  boonOfEnergyResistance: [
    'Дар сопротивления энергии',
    'Boon of Energy Resistance',
    'Выберите два сопротивления: кислота, холод, огонь, молния, некротический урон, яд, психический урон, излучение или гром. Выбор можно сменить после долгого отдыха. Получив такой урон, реакцией выберите видимое существо в пределах 18 м. При провале спасброска Ловкости (Сл 8 + бонус мастерства + мод. Телосложения) оно получает 2d12 + мод. Телосложения урона того же вида.',
    'Resist two types: acid, cold, fire, lightning, necrotic, poison, psychic, radiant or thunder. You can change them after a Long Rest. When you take that damage, use a Reaction to choose a visible creature within 18 m. On a failed DEX save (DC 8 + proficiency bonus + CON modifier), it takes 2d12 + CON modifier damage of that type.',
  ],
  boonOfFate: [
    'Дар судьбы',
    'Boon of Fate',
    'После успеха или провала теста d20 у вас или другого существа в пределах 18 м прибавьте к итогу 2d4 или вычтите их. Применение возвращается при броске инициативы или после короткого либо долгого отдыха.',
    'When you or another creature within 18 m succeed or fail a D20 Test, add or subtract 2d4. Regain the use when you roll Initiative or finish a Short or Long Rest.',
  ],
  boonOfFortitude: [
    'Дар стойкости',
    'Boon of Fortitude',
    'Максимум ОЗ увеличивается на 40. К каждому броску на восстановление ОЗ, в том числе к каждой Кости Хитов на коротком отдыхе, добавьте модификатор Телосложения (минимум 0).',
    'Gain 40 maximum HP. Add your CON modifier (minimum 0) to each healing roll, including each Hit Die rolled during a Short Rest.',
  ],
  boonOfIrresistibleOffense: [
    'Дар неудержимого натиска',
    'Boon of Irresistible Offense',
    'Игнорируйте сопротивление дробящему, колющему и рубящему урону. При натуральной 20 на броске атаки добавьте к урону значение выбранной Силы или Ловкости.',
    'Ignore resistance to bludgeoning, piercing and slashing damage. On a natural 20 on an attack roll, add your chosen Strength or Dexterity score to the damage.',
  ],
  boonOfRecovery: [
    'Дар восстановления',
    'Boon of Recovery',
    'Последний рубеж: раз за долгий отдых при падении до 0 ОЗ без мгновенной смерти останьтесь с 1 ОЗ и восстановите половину максимума ОЗ (округление вниз). Восстановление сил: бонусным действием потратьте любое число оставшихся костей из запаса 10d10 и восстановите выпавшие ОЗ. Долгий отдых восполняет запас.',
    'Last Stand: once per Long Rest, when reduced to 0 HP but not killed outright, stay at 1 HP and regain half your maximum HP (round down). Recover Vitality: as a Bonus Action, spend any number of remaining dice from a 10d10 pool and regain the HP rolled. A Long Rest refills the pool.',
  ],
  boonOfSkill: [
    'Дар умения',
    'Boon of Skill',
    'Получите владение всеми 18 навыками и компетентность в одном навыке на выбор.',
    'Gain proficiency in all 18 skills and Expertise in one skill of your choice.',
  ],
  boonOfSpeed: [
    'Дар скорости',
    'Boon of Speed',
    'Скорость увеличивается на 9 м. Мастер побега: бонусным действием совершите Отход и автоматически освободитесь от захвата.',
    'Increase your Speed by 9 m. Escape Artist: as a Bonus Action, Disengage and automatically end Grappled on yourself.',
  ],
  boonOfSpellRecall: [
    'Дар сохранения заклинаний',
    'Boon of Spell Recall',
    'Требуется классовое умение «Использование заклинаний». Одной Магии договора недостаточно. При использовании ячейки I–IV круга бросьте 1d4. Если выпал круг ячейки, она не расходуется.',
    'Requires the Spellcasting feature. Pact Magic alone does not qualify. When casting with a level 1–4 slot, roll 1d4. If the result matches the slot level, keep the slot.',
  ],
  boonOfTheNightSpirit: [
    'Дар духа ночи',
    'Boon of the Night Spirit',
    'В сумерках или во тьме вы сопротивляетесь всему урону, кроме психического и излучения. В таком освещении бонусным действием можно стать невидимым до следующего действия, бонусного действия или реакции.',
    'In Dim Light or Darkness, resist all damage except psychic and radiant. In those conditions, use a Bonus Action to become Invisible until you next take an action, Bonus Action or Reaction.',
  ],
  boonOfTruesight: [
    'Дар истинного зрения',
    'Boon of Truesight',
    'Вы получаете истинное зрение в радиусе 18 м.',
    'Gain Truesight out to 18 m.',
  ],
  primalChampion: [
    'Первобытный чемпион',
    'Primal Champion',
    'Сила и Телосложение увеличиваются на 4 каждое, максимум до 25.',
    'Increase Strength and Constitution by 4 each, up to 25.',
  ],
  wordsOfCreation: [
    'Слова творения',
    'Words of Creation',
    'Слово силы: исцеление и Слово силы: смерть всегда подготовлены. Каждым можно выбрать вторую цель в пределах 3 м от первой.',
    'Power Word Heal and Power Word Kill are always prepared. Either can target a second creature within 3 m of the first.',
  ],
  greaterDivineIntervention: [
    'Высшее божественное вмешательство',
    'Greater Divine Intervention',
    'Потратьте Божественное вмешательство на Исполнение желания без ячейки. До следующего Божественного вмешательства нужно завершить 2d4 долгих отдыха.',
    'Spend Divine Intervention to cast Wish without a slot. You must finish 2d4 Long Rests before using Divine Intervention again.',
  ],
  archdruid: [
    'Архидруид',
    'Archdruid',
    'Если применений Дикого облика нет, при броске инициативы восстановите одно. Раз за долгий отдых обменяйте от 1 до 4 применений на ячейку II, IV, VI или VIII круга соответственно. За 10 лет вы стареете на год.',
    'Evergreen Wild Shape: if out of uses, regain one on rolling Initiative. Nature Magician: once per Long Rest, trade 1–4 uses for a level 2, 4, 6 or 8 slot respectively. Longevity: age only one year per decade.',
  ],
  threeExtraAttacks: [
    'Три дополнительные атаки',
    'Three Extra Attacks',
    'Действие Атака позволяет атаковать четыре раза.',
    'Make four attacks with each Attack action.',
  ],
  bodyAndMind: [
    'Тело и разум',
    'Body and Mind',
    'Ловкость и Мудрость увеличиваются на 4 каждая, максимум до 25.',
    'Increase Dexterity and Wisdom by 4 each, up to 25.',
  ],
  holyNimbus: [
    'Священный нимб',
    'Holy Nimbus',
    'Бонусным действием на 10 минут наполните Ауру защиты ярким солнечным светом (радиус 9 м). Вы можете погасить нимб раньше без действия. Враг, начинающий ход в ауре, получает урон излучением, равный сумме вашего модификатора Харизмы и бонуса мастерства. Вы совершаете с преимуществом все спасброски, к которым вас принуждают исчадия или нежить. Раз за долгий отдых, затем за ячейку V круга.',
    'As a Bonus Action, fill your Aura of Protection (9 m radius) with bright sunlight for 10 minutes. You can dismiss it early without an action. An enemy starting its turn in the aura takes Radiant damage equal to your Charisma modifier plus your Proficiency Bonus. You have Advantage on all saving throws forced by Fiends or Undead. Once per Long Rest, then spend a level 5 slot to reuse.',
  ],
  foeSlayer: [
    'Убийца врагов',
    'Foe Slayer',
    'Кость урона Метки охотника увеличивается с 1d6 до 1d10.',
    'Hunter’s Mark deals 1d10 instead of 1d6 extra damage.',
  ],
  strokeOfLuck: [
    'Удача плута',
    'Stroke of Luck',
    'Раз за короткий или долгий отдых замените бросок проваленного теста d20 на натуральную 20.',
    'Once per Short or Long Rest, turn the die of a failed D20 Test into a natural 20.',
  ],
  arcaneApotheosis: [
    'Магический апофеоз',
    'Arcane Apotheosis',
    'Пока действует Врождённое чародейство, раз за ход примените один вариант Метамагии без очков чародейства.',
    'While Innate Sorcery is active, use one Metamagic option per turn for 0 Sorcery Points.',
  ],
  eldritchMaster: [
    'Мастер мистицизма',
    'Eldritch Master',
    'Раз за долгий отдых минутный ритуал Магической хитрости восстанавливает все потраченные ячейки Магии договора.',
    'Once per Long Rest, the one-minute Magical Cunning rite restores all expended Pact Magic slots.',
  ],
  signatureSpells: [
    'Фирменные заклинания',
    'Signature Spells',
    'Выберите из книги два заклинания III круга. Они всегда подготовлены. Каждое можно применить на III круге без ячейки раз за короткий или долгий отдых.',
    'Choose two level 3 spells from your spellbook. Both are always prepared. Cast each at level 3 without a slot once per Short or Long Rest.',
  ],
};
const powers: Record<string, Text> = {
  boonDimensionalStep: [
    'Пространственный шаг',
    'Blink Steps',
    'После Атаки или Магии телепортируйтесь на 9 м в видимое свободное место.',
    'After Attack or Magic, teleport up to 9 m to a visible unoccupied space.',
  ],
  boonEscapeArtist: [
    'Мастер побега',
    'Escape Artist',
    'Бонусным действием совершите Отход и прекратите захват.',
    'Disengage and end Grappled as a Bonus Action.',
  ],
  boonRecoverVitality: [
    'Восстановление сил',
    'Recover Vitality',
    'Бонусным действием потратьте оставшиеся кости на лечение: до 10d10 за долгий отдых.',
    'Spend remaining dice as a Bonus Action to heal, up to 10d10 per Long Rest.',
  ],
  boonNightSpiritVeil: [
    'Покров ночи',
    'Night Veil',
    'В сумерках или во тьме станьте невидимым до следующего действия, бонусного действия или реакции.',
    'In Dim Light or Darkness, become Invisible until your next action, Bonus Action or Reaction.',
  ],
  natureMagician: [
    'Маг природы',
    'Nature Magician',
    'Раз за долгий отдых создайте ячейку II, IV, VI или VIII круга за 1, 2, 3 или 4 применения Дикого облика.',
    'Once per Long Rest, create a level 2, 4, 6 or 8 slot for 1, 2, 3 or 4 Wild Shape uses.',
  ],
  restoreWildShape: [
    'Восстановить Дикий облик',
    'Restore Wild Shape',
    'Когда применений не осталось, потратьте ячейку, чтобы восстановить одно.',
    'When out of Wild Shape uses, spend a spell slot to regain one.',
  ],
  commune: [
    'Общение',
    'Commune',
    'Вне боя обратитесь к божеству. За минуту задайте до трёх вопросов с ответом «да» или «нет». Ответы даёт Мастер.',
    'Outside combat, consult your deity. Ask up to three yes-or-no questions in one minute. The DM provides the answers.',
  ],
  dismissHolyNimbus: [
    'Погасить священный нимб',
    'Dismiss Holy Nimbus',
    'Завершите действие Священного нимба досрочно, не тратя действие.',
    'End Holy Nimbus early without spending an action.',
  ],
};
export function tier20Loc(lang: 'ru' | 'en') {
  const loc: Record<string, string> = {};
  const ru = lang === 'ru';
  function put(kind: string, id: string, text: Text, prefix = '') {
    loc[A.key(kind, id, 'name')] = text[ru ? 0 : 1];
    loc[A.key(kind, id, 'desc')] = prefix + text[ru ? 2 : 3];
  }
  for (const [id, text] of Object.entries(entries)) {
    const boon = epicBoons.find((b) => b.id === id);
    const ability =
      id === 'boonOfIrresistibleOffense'
        ? ru
          ? 'Сила или Ловкость'
          : 'Strength or Dexterity'
        : id === 'boonOfSpellRecall'
          ? ru
            ? 'Интеллект, Мудрость или Харизма'
            : 'Intelligence, Wisdom or Charisma'
          : ru
            ? 'характеристика на выбор'
            : 'one ability of your choice';
    const prefix = ru ? `Уровень 19+. +1 (${ability}), максимум 30. ` : `Level 19+. +1 to ${ability}, up to 30. `;
    put('feature', id, text, boon ? prefix : '');
    if (id === 'greaterDivineIntervention' || id === 'holyNimbus') put('action', id, text);
    if (id === 'holyNimbus') put('status', id, text);
    if (id === 'boonOfCombatProwess' || id === 'boonOfFate' || id === 'strokeOfLuck') put('reaction', id, text);
    if (id === 'boonOfEnergyResistance')
      put('reaction', 'energyRedirection', ['Перенаправление энергии', 'Energy Redirection', text[2], text[3]]);
    if (id === 'boonOfRecovery') put('reaction', id, ['Последний рубеж', 'Last Stand', text[2], text[3]]);
  }
  for (const [id, text] of Object.entries(powers)) {
    put('action', id, text);
    if (id === 'commune') put('status', id, text);
  }
  for (let n = 1; n <= 10; n++)
    loc[A.variant('boonRecoverVitality', String(n), {}).name] = ru ? `Лечение: ${n}d10` : `Heal ${n}d10`;
  return loc;
}
