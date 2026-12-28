import { ninthActions, ninthCreatures, ninthHazards, ninthReactions, ninthSpells, ninthStatuses } from './ninth';
import { A } from './shared';

type Text = [string, string, string, string];
const texts: Record<string, Text> = {
  meteorSwarm: [
    'Метеоритный дождь',
    'Meteor Swarm',
    'В этом режиме выберите от одной до четырёх разных видимых точек в пределах 1600 м. В каждой сфере радиусом 12 м — 20d6 урона огнём и 20d6 дробящего урона. Ловкость: половина. В пересечении сфер цель получает урон только один раз.',
    'In this mode choose one to four distinct visible points within 1600 m. Each 12 m radius sphere deals 20d6 fire and 20d6 bludgeoning damage. DEX for half. Overlapping spheres hit a creature only once.',
  ],
  powerWordKill: [
    'Слово силы: смерть',
    'Power Word Kill',
    'Цель в пределах 18 м с 100 ОЗ или меньше умирает, если её не спасает Защита от смерти. При большем числе ОЗ она получает 12d12 психического урона. Без спасброска.',
    'A target within 18 m with 100 HP or fewer dies unless protected by Death Ward. Above 100 HP it takes 12d12 psychic damage instead. No save.',
  ],
  powerWordHeal: [
    'Слово силы: исцеление',
    'Power Word Heal',
    'Восстановите все ОЗ цели в пределах 18 м. Снимите очарование, испуг, паралич, отравление и оглушение. Лежащая цель может встать реакцией.',
    'Restore all HP to a target within 18 m and end charm, fear, paralysis, poisoning and stun. A prone target can use its reaction to stand.',
  ],
  powerWordHealStand: [
    'Подняться на ноги',
    'Stand up',
    'Потратьте реакцию, чтобы встать без затрат движения.',
    'Use your reaction to stand without spending movement.',
  ],
  massHeal: [
    'Массовое исцеление',
    'Mass Heal',
    'Распределите 700 ОЗ между собой и союзниками в пределах 18 м. Исцелённые избавляются от слепоты, глухоты и отравления.',
    'Divide 700 HP among yourself and allies within 18 m. Healing also ends blindness, deafness and poisoning.',
  ],
  timeStop: [
    'Остановка времени',
    'Time Stop',
    'Сделайте 1d4 + 1 дополнительных ходов подряд. Время возобновится, если вы повлияете на другое существо или удалитесь от исходной точки более чем на 300 м.',
    'Take 1d4 + 1 consecutive extra turns. Time resumes if you affect another creature or travel more than 300 m from the casting point.',
  ],
  wish: [
    'Исполнение желания',
    'Wish',
    'Выберите заклинание до VIII круга из списка для копирования без второй ячейки. Вместо этого можно полностью исцелить отряд и снять состояния или дать сопротивление выбранной стихии до конца боя. Радиус помощи отряду — 18 м. Без копирования вы рискуете навсегда утратить заклинание (33%): Сила падает до 3 на 2d4 дня, а до долгого отдыха каждое заклинание I круга и выше наносит вам 1d10 некротического урона за круг.',
    'Duplicate a listed spell of level 8 or lower without spending another slot. Alternatively, fully heal the party and clear conditions, or grant elemental resistance until combat ends. Party effects reach 18 m. Without duplication, risk losing Wish forever (33%), drop to Strength 3 for 2d4 days and take 1d10 necrotic damage per spell level when casting until a Long Rest.',
  ],
  foresight: [
    'Предвидение',
    'Foresight',
    'Касание. На 8 часов без концентрации цель получает преимущество на атаки, проверки (в том числе инициативу) и спасброски. Внезапность даёт обычную помеху на инициативу. Атаки по цели идут с помехой. Повторное сотворение прекращает ваше прежнее Предвидение.',
    'Touch. For 8 hours without concentration, gain advantage on attacks, checks (including Initiative) and saves. Surprise still imposes disadvantage on Initiative. Attacks against the target have disadvantage. Casting again ends your previous Foresight.',
  ],
  foresightLink: [
    'Связь предвидения',
    'Foresight Link',
    'Повторное сотворение снимает ваше Предвидение с прежней цели.',
    'Casting again removes your Foresight from its previous target.',
  ],
  psychicScream: [
    'Психический крик',
    'Psychic Scream',
    'До 10 врагов в пределах 27 м получают 14d6 психического урона и оглушены. Интеллект: половина урона без оглушения. Повторите спасбросок в конце каждого хода. Не действует при Интеллекте 2 или ниже.',
    'Up to 10 enemies within 27 m take 14d6 psychic damage and are stunned. INT for half damage and no stun. Repeat the save at each turn end. Intelligence 2 or lower grants immunity.',
  ],
  weird: [
    'Жуткий образ',
    'Weird',
    'Кошмар в сфере радиусом 9 м: 10d10 психического урона и испуг. Мудрость: половина без испуга. В конце каждого хода цели новый спасбросок: успех прекращает эффект, провал наносит ещё 5d10.',
    'Nightmares in a 9 m radius sphere deal 10d10 psychic damage and frighten enemies. WIS for half and no fear. At each turn end, save again to end the effect or take another 5d10.',
  ],
  stormOfVengeance: [
    'Гроза возмездия',
    'Storm of Vengeance',
    'Радиус 90 м, концентрация до минуты. При провале спасброска Телосложения — 2d6 урона громом и глухота. В начале ваших следующих ходов: кислота 4d6, молния 10d6 (Ловкость: половина), град 2d6 дробящего урона, затем холод 1d6 каждый ход.',
    'Radius 90 m, concentration up to 1 minute. A failed CON save deals 2d6 thunder damage and deafens. Your subsequent turns bring 4d6 acid, 10d6 lightning (DEX for half), 2d6 bludgeoning hail, then 1d6 cold each turn.',
  ],
  truePolymorph: [
    'Истинное превращение',
    'True Polymorph',
    'Превратите врага в овцу при провале спасброска Мудрости или дайте союзнику боевой облик с ПО не выше его уровня. Дальность 9 м. После полного часа концентрации облик сохраняется.',
    'Turn an enemy into a sheep on a failed WIS save, or grant an ally a combat form with CR no higher than its level. Range 9 m. The form persists after a full hour of concentration.',
  ],
  flameSword: [
    'Пламенный меч',
    'Flame Sword',
    'Удар огненного великана: 4d6 + Сила рубящего урона и 3d6 огнём.',
    'Fire giant strike: 4d6 + STR slashing and 3d6 fire damage.',
  ],
  stormSword: [
    'Грозовой меч',
    'Storm Sword',
    'Удар штормового великана: 4d6 + Сила рубящего урона и 3d8 молнией.',
    'Storm giant strike: 4d6 + STR slashing and 3d8 lightning damage.',
  ],
  dragonRend: [
    'Растерзание',
    'Rend',
    'Когти дракона: 1d10 + Сила рубящего урона и 2d4 огнём.',
    'Dragon claws: 1d10 + STR slashing and 2d4 fire damage.',
  ],
  bladeOfDisaster: [
    'Клинок катастрофы',
    'Blade of Disaster',
    'Бонусным действием создайте клинок в пределах 18 м и сразу совершите до двух рукопашных атак заклинанием по целям в 1,5 м от клинка. Попадание: 4d12 силового урона, крит на 18–20: 12d12. Концентрация до минуты. На следующих ходах бонусным действием сдвиньте клинок на расстояние до 9 м и повторите атаки.',
    'As a Bonus Action, create a blade within 18 m and immediately make up to two melee spell attacks against targets within 1.5 m of it. Hits deal 4d12 force, or 12d12 on a critical hit (18–20). Concentrate for up to 1 minute. On later turns, use a Bonus Action to move it up to 9 m and repeat the attacks.',
  ],
  commandBladeOfDisaster: [
    'Направить клинок',
    'Command Blade of Disaster',
    'Бонусным действием сдвиньте клинок на расстояние до 9 м и совершите до двух атак по целям в 1,5 м от него.',
    'As a Bonus Action, move the blade up to 9 m and make up to two attacks within 1.5 m of it.',
  ],
  bladePairSpent: [
    'Удары нанесены',
    'Blade Strikes Used',
    'Оба удара клинка уже нанесены в этом ходу.',
    'Both blade strikes have been made this turn.',
  ],
  bladeOfDisasterStrike: [
    'Удар клинка катастрофы',
    'Disaster Blade Strike',
    '4d12 силового урона. При броске 18–20 — 12d12.',
    'Deal 4d12 force damage, or 12d12 on a roll of 18–20.',
  ],
  bladeOfDisasterToken: [
    'Клинок катастрофы',
    'Blade of Disaster',
    'Метка положения магического клинка.',
    'A marker for the magical blade’s position.',
  ],
};
const variants: Record<string, [string, string]> = {
  pair: ['Дважды по первому врагу', 'Strike the first enemy twice'],
  aim: ['Выбрать цели отдельно', 'Aim strikes individually'],
  restore: ['Полное восстановление отряда', 'Restore the party'],
  sheep: ['Враг: овца', 'Enemy: Sheep'],
  fireGiant: ['Союзник: огненный великан (ПО 9)', 'Ally: Fire Giant (CR 9)'],
  stormGiant: ['Союзник: штормовой великан (ПО 13)', 'Ally: Storm Giant (CR 13)'],
  adultRedDragon: ['Союзник: взрослый красный дракон (ПО 17)', 'Ally: Adult Red Dragon (CR 17)'],
};
for (const [type, ru, en] of [
  ['acid', 'кислоте', 'Acid'],
  ['cold', 'холоду', 'Cold'],
  ['fire', 'огню', 'Fire'],
  ['lightning', 'молнии', 'Lightning'],
  ['thunder', 'грому', 'Thunder'],
] as const) {
  const id = `wishResist_${type}`;
  variants[id] = [`Сопротивление ${ru}`, `${en} Resistance`];
  texts[id] = [
    ...variants[id],
    `До конца боя вы получаете сопротивление ${ru}.`,
    `Resist ${en.toLowerCase()} damage until combat ends.`,
  ];
}
export function ninthLoc(lang: 'ru' | 'en') {
  const result: Record<string, string> = {};
  const i = lang === 'ru' ? 0 : 1;
  for (const [kind, records] of Object.entries({
    action: [...ninthSpells, ...ninthActions],
    status: ninthStatuses,
    creature: ninthCreatures,
    hazard: ninthHazards,
    reaction: ninthReactions,
  })) {
    for (const { id } of records) {
      const text = texts[id];
      if (!text) throw new Error(`Missing IX localization: ${id}`);
      result[A.key(kind, id, 'name')] = text[i];
      result[A.key(kind, id, 'desc')] = lang === 'ru' ? text[2] : text[3];
    }
  }
  for (const spell of [...ninthSpells, ...ninthActions])
    for (const { id, name } of spell.variants ?? []) {
      const labels = variants[id];
      if (labels) result[name] = labels[i]; // Duplicates reuse the original spell's name key.
    }
  return result;
}
