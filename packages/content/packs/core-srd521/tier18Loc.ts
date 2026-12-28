import { A } from './shared';
import { brutalPairs } from './tier18';

const entries: [string, string, string, string, string, string][] = [
  [
    'feature',
    'brutalStrikeMastery',
    'Улучшенный жестокий удар',
    'Improved Brutal Strike',
    'Жестокий удар наносит 2d10 дополнительного урона. Можно совместить два разных эффекта.',
    'Brutal Strike deals 2d10 extra damage and can combine two different effects.',
  ],
  [
    'feature',
    'indomitableMight',
    'Несокрушимая мощь',
    'Indomitable Might',
    'Если итог проверки или спасброска Силы ниже значения Силы, используйте значение Силы вместо итога. Сама кость не меняется.',
    'If a Strength check or saving throw totals less than your Strength score, use that score as the total. The die itself is unchanged.',
  ],
  [
    'feature',
    'superiorInspiration',
    'Превосходное вдохновение',
    'Superior Inspiration',
    'При броске инициативы восполните Вдохновение барда до двух применений, если осталось меньше двух.',
    'When you roll Initiative, restore Bardic Inspiration to two uses if you have fewer.',
  ],
  [
    'feature',
    'searUndead',
    'Испепеление нежити',
    'Sear Undead',
    'При Изгнании нежити бросьте по 1d8 за единицу модификатора Мудрости (минимум 1d8). Вся нежить, провалившая спасбросок, получает выпавший урон излучением до изгнания.',
    'For Turn Undead, roll one d8 per point of your Wisdom modifier (minimum 1d8). Each undead that fails takes that much radiant damage before being turned.',
  ],
  [
    'feature',
    'supremeHealing',
    'Высшее исцеление',
    'Supreme Healing',
    'При лечении заклинанием или Божественным каналом используйте максимальные значения костей лечения.',
    'Use the highest value of each healing die when restoring HP with a spell or Channel Divinity.',
  ],
  [
    'feature',
    'beastSpells',
    'Заклинания зверя',
    'Beast Spells',
    'В Диком облике можно творить заклинания, если они не расходуют материальный компонент и у него нет указанной стоимости.',
    'In Wild Shape you can cast spells unless a material component is consumed or has a specified cost.',
  ],
  [
    'feature reaction status',
    'superiorDefense',
    'Превосходная защита',
    'Superior Defense',
    'В начале своего хода потратьте 3 очка фокуса. На минуту вы получаете сопротивление всему урону, кроме силового. Недееспособность прекращает эффект.',
    'Spend 3 Focus Points at the start of your turn to resist all damage except force for 1 minute or until incapacitated.',
  ],
  [
    'feature reaction status',
    'quiveringPalm',
    'Дрожащая ладонь',
    'Quivering Palm',
    'При попадании безоружным ударом потратьте 4 очка фокуса. Вибрации действуют на одну цель столько дней, сколько у вас уровней монаха. Завершите их действием или вместо одной атаки.',
    'On an Unarmed Strike hit, spend 4 Focus Points. The vibrations last on one target for a number of days equal to your Monk level. End them as an action or in place of one attack.',
  ],
  [
    'status',
    'quiveringPalmLink',
    'Связь дрожащей ладони',
    'Quivering Palm Link',
    'Прежде чем отмечать другую цель, завершите вибрации на текущей.',
    'End the vibrations on your current target before marking another.',
  ],
  [
    'action',
    'endQuiveringPalm',
    'Завершить вибрации',
    'End Vibrations',
    'Отмеченная вами цель получает 10d12 силового урона. Телосложение: половина. Можно бесплатно снять метку без урона.',
    'Your marked target takes 10d12 force damage. CON for half. You can instead dismiss the mark harmlessly at no cost.',
  ],
  [
    'feature',
    'auraExpansion',
    'Расширение ауры',
    'Aura Expansion',
    'Радиус аур паладина увеличен до 9 м.',
    'The radius of your Paladin auras increases to 9 m.',
  ],
  [
    'feature',
    'feralSenses',
    'Звериные чувства',
    'Feral Senses',
    'Вы получаете слепое зрение в радиусе 9 м.',
    'You gain Blindsight out to 9 m.',
  ],
  [
    'feature',
    'elusive',
    'Неуловимый',
    'Elusive',
    'Если вы дееспособны, атаки по вам не получают преимущества.',
    'Attack rolls against you cannot have advantage unless you are incapacitated.',
  ],
  [
    'feature action resource',
    'dragonCompanion',
    'Дракон-спутник',
    'Dragon Companion',
    'Раз за долгий отдых призовите дракона без ячейки. Выберите час с концентрацией или минуту без неё. Краткий призыв доступен также за ячейку.',
    'Once per Long Rest, summon a dragon without a slot. Choose 1 hour with concentration or 1 minute without it. You may also spend a slot for the shorter version.',
  ],
  [
    'feature resource',
    'mysticArcanum9',
    'Мистический арканум IX',
    'Mystic Arcanum IX',
    'Выберите заклинание колдуна IX круга. Раз за долгий отдых примените его без ячейки Договора.',
    'Choose a level 9 Warlock spell. Cast it once per Long Rest without spending a Pact Magic slot.',
  ],
  [
    'feature',
    'spellMastery',
    'Мастерство заклинателя',
    'Spell Mastery',
    'Выберите из книги по одному заклинанию I и II кругов со временем накладывания в одно действие. Применяйте их на базовом круге без ячейки.',
    'Choose one level 1 and one level 2 spell from your book with a casting time of one action. Cast them at their base level without spending slots.',
  ],
  [
    'action',
    'conjureVolley',
    'Призыв залпа',
    'Conjure Volley',
    'Дальность 45 м. Видимые враги в цилиндре радиусом 12 м и высотой 6 м получают 8d8 силового урона. Ловкость: половина.',
    'Range 45 m. Visible enemies in a cylinder of radius 12 m and height 6 m take 8d8 force damage. DEX for half.',
  ],
  [
    'action status',
    'swiftQuiver',
    'Стремительный колчан',
    'Swift Quiver',
    'Бонусным действием совершите до двух атак из лука или арбалета при сотворении. Выберите цель для каждого выстрела. Концентрация до минуты: на следующих ходах повторяйте выстрелы бонусным действием.',
    'As a Bonus Action, make up to two bow or crossbow attacks on casting. Choose a target for each shot. Concentrate for up to 1 minute to repeat the shots as a Bonus Action on later turns.',
  ],
  [
    'action',
    'swiftQuiverShots',
    'Двойной выстрел',
    'Double Shot',
    'Бонусным действием совершите до двух атак из лука или арбалета по одной или разным целям.',
    'As a Bonus Action, make up to two bow or crossbow attacks against the same or different targets.',
  ],
  [
    'feature',
    'corePactOfTheTome',
    'Договор гримуара',
    'Pact of the Tome',
    'Вы изучаете Наставление, Священное пламя и Злую насмешку.',
    'Learn Guidance, Sacred Flame and Vicious Mockery.',
  ],
  [
    'feature',
    'coreEldritchMind',
    'Мистический разум',
    'Eldritch Mind',
    'Спасброски для поддержания концентрации совершаются с преимуществом.',
    'You have advantage on saves to maintain concentration.',
  ],
  [
    'feature action',
    'coreFiendishVigor',
    'Дьявольская бодрость',
    'Fiendish Vigor',
    'Получите 12 временных ОЗ без затрат ячейки.',
    'Gain 12 temporary HP without spending a slot.',
  ],
  [
    'feature action status',
    'coreArmorOfShadows',
    'Доспех теней',
    'Armor of Shadows',
    'На 8 часов ваша базовая КД равна 13 + модификатор Ловкости.',
    'For 8 hours, your base AC is 13 plus your Dexterity modifier.',
  ],
  [
    'feature',
    'coreDevilsSight',
    'Дьявольское зрение',
    'Devil’s Sight',
    'Вы видите в темноте, в том числе магической, на 36 м.',
    'See through darkness, including magical darkness, out to 36 m.',
  ],
  [
    'feature',
    'coreWitchSight',
    'Ведьмовское зрение',
    'Witch Sight',
    'Вы получаете истинное зрение в радиусе 9 м.',
    'You gain Truesight out to 9 m.',
  ],
  [
    'feature action status',
    'coreHeightenedSpell',
    'Усиленное заклинание',
    'Heightened Spell',
    'За 2 очка чародейства наложите помеху на следующий спасбросок врага от заклинания в этом ходу.',
    'Spend 2 Sorcery Points to give an enemy disadvantage on its next save against a spell this turn.',
  ],
  [
    'feature action status',
    'coreCarefulSpell',
    'Осторожное заклинание',
    'Careful Spell',
    'За 1 очко чародейства защитите союзников от заклинаний до конца хода. Они успешно проходят спасброски и не получают урона от заклинаний.',
    'Spend 1 Sorcery Point to shield allies until turn end. They succeed on saves against spells and take no spell damage.',
  ],
];
const blows: Record<string, [string, string]> = {
  hamstring: ['Подсечка', 'Hamstring'],
  forceful: ['Толчок', 'Forceful'],
  sundering: ['Раскол', 'Sundering'],
  staggering: ['Ошеломление', 'Staggering'],
};
const variants = [
  ['swiftQuiver', 'shoot', 'Стрелять сразу', 'Shoot immediately'],
  ['swiftQuiver', 'hold', 'Без выстрелов', 'Hold fire'],
  ['endQuiveringPalm', 'strike', 'Нанести урон', 'Deal damage'],
  ['endQuiveringPalm', 'release', 'Снять без урона', 'Dismiss harmlessly'],
  ['dragonCompanion', 'brief', 'Без ячейки: 1 минута', 'Free: 1 minute'],
  ['dragonCompanion', 'sustained', 'Без ячейки: 1 час', 'Free: 1 hour'],
  ['dragonCompanion', 'slot', 'За ячейку: 1 минута', 'Spend slot: 1 minute'],
] as const;
export function tier18Loc(lang: 'ru' | 'en') {
  const loc: Record<string, string> = {};
  const ru = lang === 'ru';
  for (const [kinds, id, title, name, text, description] of entries)
    for (const kind of kinds.split(' ')) {
      loc[A.key(kind, id, 'name')] = ru ? title : name;
      loc[A.key(kind, id, 'desc')] = ru ? text : description;
    }
  for (const [id, variant, title, name] of variants) loc[A.variant(id, variant, {}).name] = ru ? title : name;
  const blow = (id: string) => blows[id]?.[ru ? 0 : 1];
  for (const { id, first, second } of brutalPairs) {
    loc[A.variant('brutalStrike', id, {}).name] = `${blow(first)} + ${blow(second)}`;
    loc[A.key('status', `second_${second}`, 'name')] = ru
      ? `Второй эффект: ${blow(second)}`
      : `Second effect: ${blow(second)}`;
    loc[A.key('status', `second_${second}`, 'desc')] = ru
      ? 'Дополнительный эффект следующего Жестокого удара.'
      : 'Additional effect for the next Brutal Strike.';
  }
  return loc;
}
