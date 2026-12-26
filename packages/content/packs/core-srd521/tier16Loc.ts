const entries: [string, string, string, string, string, string][] = [
  [
    'feature resource',
    'mysticArcanum8',
    'Mystic Arcanum VIII',
    'Мистический арканум VIII',
    'Choose a level 8 spell to cast once per Long Rest without a slot.',
    'Выберите заклинание VIII круга. Раз за долгий отдых сотворите его без ячейки.',
  ],
  [
    'feature',
    'preciseHunter',
    'Precise Hunter',
    'Меткий охотник',
    'Attack your Hunter’s Mark target with Advantage.',
    'Вы атакуете цель своей Метки охотника с преимуществом.',
  ],
  [
    'feature',
    'sorcerousRestoration',
    'Sorcerous Restoration',
    'Чародейское восстановление',
    'Once per Long Rest, recover half your Sorcerer level in Sorcery Points (rounded down) on a Short Rest.',
    'Раз за долгий отдых при коротком отдыхе восстановите очки чародейства в количестве половины уровня чародея (вниз).',
  ],
  [
    'feature',
    'improvedElementalFury',
    'Improved Elemental Fury',
    'Улучшенная ярость стихий',
    'Primal Strike deals 2d8, or Potent Spellcasting doubles the range of Druid cantrips with a range of at least 10 feet.',
    'Первородный удар наносит 2к8, а Могущественное колдовство удваивает дальность заговоров друида с дальностью от 10 футов.',
  ],
  [
    'feature',
    'relentless',
    'Relentless',
    'Неутомимость',
    'Once per turn, use a maneuver with a free d8 instead of a Superiority Die.',
    'Раз за ход используйте приём с бесплатной к8 вместо кости превосходства.',
  ],
  [
    'feature',
    'superiorCritical',
    'Superior Critical',
    'Превосходный критический удар',
    'Weapon attacks score a critical hit on 18–20.',
    'Атаки оружием становятся критическими на 18–20.',
  ],
  [
    'feature action',
    'arcaneCharge',
    'Arcane Charge',
    'Магический рывок',
    'After Action Surge, teleport up to 30 feet for free this turn.',
    'После Всплеска действий бесплатно телепортируйтесь на 30 футов в этот ход.',
  ],
  [
    'feature action resource status',
    'bulwarkOfForce',
    'Bulwark of Force',
    'Силовой оплот',
    'As a Bonus Action give up to your Intelligence modifier (minimum one) allies within 30 feet +2 AC and Dexterity saves for 1 minute. Once per Long Rest, then spend a Psionic Die.',
    'Бонусным действием дайте союзникам в 30 футах (до модификатора Интеллекта, минимум одному) +2 к КД и спасброскам Ловкости на минуту. Раз за долгий отдых, затем за псионическую кость.',
  ],
  [
    'feature status',
    'smiteOfProtection',
    'Smite of Protection',
    'Защитная кара',
    'Divine Smite gives allies in your aura +2 AC and Dexterity saves until your next turn.',
    'Божественная кара даёт союзникам в ауре +2 к КД и спасброскам Ловкости до начала вашего следующего хода.',
  ],
  [
    'feature reaction resource',
    'gloriousDefense',
    'Glorious Defense',
    'Славная защита',
    'React to a hit by an enemy within 10 feet. Add your Charisma modifier to your or an ally’s AC against it and counterattack on a miss. Uses per Long Rest equal your Charisma modifier (minimum one).',
    'Реакцией на попадание врага в 10 футах добавьте модификатор Харизмы к КД себе или союзнику против этой атаки. При промахе контратакуйте. Применений за долгий отдых — модификатор Харизмы (минимум одно).',
  ],
  [
    'feature',
    'undyingSentinel',
    'Undying Sentinel',
    'Бессмертный страж',
    'Once per Long Rest, dropping to 0 HP without dying restores HP equal to three times your Paladin level.',
    'Раз за долгий отдых при падении до 0 ОЗ без мгновенной смерти восстановите ОЗ в размере утроенного уровня паладина.',
  ],
  [
    'feature reaction',
    'soulOfVengeance',
    'Soul of Vengeance',
    'Душа мести',
    'When the target of your Vow of Enmity attacks within reach, react with a melee attack.',
    'Когда цель вашего Обета вражды атакует в пределах досягаемости, реакцией атакуйте её в ближнем бою.',
  ],
  [
    'feature reaction status',
    'superiorHuntersDefense',
    'Superior Hunter’s Defense',
    'Улучшенная защита охотника',
    'React to damage to resist its type until the end of this turn.',
    'Реакцией на урон получите сопротивление этому типу урона до конца текущего хода.',
  ],
  [
    'feature',
    'shareSpells',
    'Share Spells',
    'Общие заклинания',
    'Self spells also affect your Primal Companion within 30 feet.',
    'Заклинания на себя также действуют на вашего зверя в пределах 30 футов.',
  ],
  [
    'feature resource',
    'mistyWanderer',
    'Misty Wanderer',
    'Туманный странник',
    'Cast Misty Step for free a number of times per Long Rest equal to your Wisdom modifier (minimum one). You can bring one ally within 5 feet.',
    'Бесплатно творите Туманный шаг за долгий отдых число раз, равное модификатору Мудрости (минимум раз). Можно взять одного союзника в 5 футах.',
  ],
  [
    'feature reaction',
    'shadowyDodge',
    'Shadowy Dodge',
    'Теневое уклонение',
    'Before an attack against you is rolled, react to impose Disadvantage.',
    'До броска атаки по вам реакцией наложите на него помеху.',
  ],
];
function loc(ru: boolean) {
  const dict: Record<string, string> = {};
  for (const [kinds, id, name, title, desc, text] of entries)
    for (const kind of kinds.split(' ')) {
      const key = `content.core-srd521.${kind}.${id}`;
      dict[`${key}.name`] = ru ? title : name;
      dict[`${key}.desc`] = ru ? text : desc;
    }
  return dict;
}
export const highEn = loc(false),
  highRu = loc(true);
