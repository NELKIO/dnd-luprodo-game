import { A } from './shared';

// A spell, its ongoing status and its zone share terminology in both locales.
const entries: Record<string, [string, string, string, string]> = {
  forcecage: [
    'Силовая клетка',
    'Forcecage',
    'На час создаёт клетку со стороной 20 фт или сплошной куб со стороной 10 фт. Прутья пропускают атаки и заклинания. Для телепортации наружу нужен спасбросок Харизмы.',
    'For one hour, form a 20-foot barred cage or a 10-foot solid box. Attacks and spells pass through bars. Teleporting out requires a Charisma save.',
  ],
  forcecageBox: [
    'Силовой куб',
    'Force Box',
    'Невидимая оболочка преграждает движение, атаки и заклинания. Для телепортации наружу нужен спасбросок Харизмы.',
    'The invisible shell blocks movement, attacks and spells. Teleporting out requires a Charisma save.',
  ],
  fireStorm: [
    'Огненная буря',
    'Fire Storm',
    'Сфера радиусом 30 фт наносит 7к10 урона огнём. Спасбросок Ловкости вдвое уменьшает урон.',
    'Flames fill a 30-foot-radius sphere, dealing 7d10 fire damage, halved on a successful Dexterity save.',
  ],
  fingerOfDeath: [
    'Перст смерти',
    'Finger of Death',
    'Наносит 7к8 + 30 некротического урона, вдвое меньше при успешном спасброске Телосложения. Убитый гуманоид восстаёт зомби на вашей стороне.',
    'Deal 7d8 + 30 necrotic damage, halved on a successful Constitution save. A humanoid killed by this spell rises as your allied zombie.',
  ],
  prismaticSpray: [
    'Радужные брызги',
    'Prismatic Spray',
    'Каждую цель в конусе 60 фт поражает случайный луч (на 8 — два). Спасбросок Ловкости вдвое уменьшает 12к6 урона огнём, кислотой, электричеством, ядом или холодом либо отменяет оковы индиго или фиолетовую слепоту.',
    'Each creature in a 60-foot cone faces a random ray (two on an 8). A Dexterity save halves 12d6 fire, acid, lightning, poison or cold damage or negates indigo restraint or violet blindness.',
  ],
  indigoRay: [
    'Луч индиго',
    'Indigo Ray',
    'Существо опутано. В конце хода провал спасброска Телосложения обращает его в камень, успех снимает оковы.',
    'Restrained. At the end of your turn, make a Constitution save to break free or become petrified.',
  ],
  violetRay: [
    'Фиолетовый луч',
    'Violet Ray',
    'Существо ослеплено. В конце хода провал спасброска Мудрости изгоняет его на минуту, успех возвращает зрение.',
    'Blinded. At the end of your turn, make a Wisdom save to regain sight or be banished for one minute.',
  ],
  delayedBlastFireball: [
    'Огненный шар замедленного действия',
    'Delayed Blast Fireball',
    'При завершении концентрации взрыв радиусом 20 фт наносит 12к6 урона огнём + 1к6 за раунд и за каждый круг выше VII. Спасбросок Ловкости вдвое уменьшает урон.',
    'When concentration ends, a 20-foot-radius blast deals 12d6 fire damage plus 1d6 per round and per slot level above 7. A Dexterity save halves the damage.',
  ],
  detonateFireball: [
    'Взорвать шар',
    'Detonate Fireball',
    'Свободным действием завершите концентрацию и взорвите накопленный заряд.',
    'End concentration as a free action to release the accumulated fire damage.',
  ],
  reverseGravity: [
    'Обратная гравитация',
    'Reverse Gravity',
    'Враги в радиусе 30 фт, не умеющие летать, совершают спасбросок Ловкости. При провале они опутаны на высоте 50 фт. В конце эффекта падают ничком и получают 5к6 дробящего урона.',
    'Nonflying enemies within 30 feet must make a Dexterity save or be restrained 50 feet above ground. When released they fall prone and take 5d6 bludgeoning damage.',
  ],
  gravitySuspended: [
    'Во власти гравитации',
    'Gravity Suspended',
    'Опутан на высоте 50 фт. При падении — 5к6 дробящего урона и падение ничком.',
    'Restrained 50 feet above ground. On release, fall prone and take 5d6 bludgeoning damage.',
  ],
  mordenkainenSword: [
    'Магический меч',
    'Arcane Sword',
    'При сотворении и бонусным действием меч атакует в ближнем бою на 4к12 + модификатор заклинателя силового урона. Между ударами меч перемещается на 30 фт.',
    'Make a melee spell attack on casting and as a bonus action for 4d12 + spellcasting modifier force damage. The sword can travel 30 feet between attacks.',
  ],
  strikeMordenkainenSword: [
    'Удар магическим мечом',
    'Arcane Sword Strike',
    'Переместите меч на 30 фт и атакуйте: 4к12 + модификатор заклинателя силового урона.',
    'Move the sword up to 30 feet and attack for 4d12 + spellcasting modifier force damage.',
  ],
  crownOfStars: [
    'Корона звёзд',
    'Crown of Stars',
    'На час создаёт семь звёзд, ещё по две за каждый круг выше VII. Бонусным действием выпустите звезду: дальнобойная атака заклинанием, 4к12 урона излучением.',
    'Seven stars orbit you for an hour, plus two per slot level above 7. Launch one as a bonus action: a ranged spell attack for 4d12 radiant damage.',
  ],
  launchStar: [
    'Выпустить звезду',
    'Launch Star',
    'Потратьте звезду на дальнобойную атаку заклинанием. При попадании — 4к12 урона излучением.',
    'Spend a star to make a ranged spell attack. A hit deals 4d12 radiant damage.',
  ],
  powerWordFortify: [
    'Слово силы: стойкость',
    'Power Word Fortify',
    'Разделите 120 временных хитов поровну между выбранными союзниками (до шести, включая себя).',
    'Divide 120 temporary Hit Points equally among up to six chosen allies, including yourself.',
  ],
  conjureCelestial: [
    'Призыв небожителя',
    'Conjure Celestial',
    'В столбе света радиусом 10 фт при входе или в конце хода союзники восстанавливают 4к12 + модификатор хитов, враги получают 6к12 урона излучением (Ловкость уменьшает вдвое). +1к12 за круг выше VII.',
    'On entering the 10-foot-radius light or ending a turn there, allies regain 4d12 + spellcasting modifier HP and enemies take 6d12 radiant damage (Dexterity save for half). Add 1d12 per slot level above 7.',
  ],
  moveCelestial: [
    'Переместить столб света',
    'Move Celestial Light',
    'Бонусным действием переместите свет на расстояние до 30 фт.',
    'Move the light up to 30 feet as a bonus action.',
  ],
  regenerate: [
    'Регенерация',
    'Regenerate',
    'Касание восстанавливает 4к8 + 15 хитов и ещё по 1 хиту в начале каждого хода в течение часа, даже при 0 хитов.',
    'Touch restores 4d8 + 15 HP, then 1 HP at the start of each turn for one hour, even at 0 HP.',
  ],
  divineWord: [
    'Божественное слово',
    'Divine Word',
    'Слышащие враги в пределах 30 фт совершают спасбросок Харизмы. При провале: до 50 хитов — глухота, до 40 — также слепота, до 30 — также ошеломление, до 20 — смерть.',
    'Hearing enemies within 30 feet make a Charisma save. On failure: at 50 HP or fewer, deafened; 40, also blinded; 30, also stunned; 20, instant death.',
  ],
  whirlwind: [
    'Смерч',
    'Whirlwind',
    'В радиусе 10 фт при входе и в начале хода: 10к6 дробящего урона (Ловкость уменьшает вдвое). Существа не крупнее Большого при провале спасброска Силы опутаны и подняты на 10 фт.',
    'On entry or at turn start within 10 feet, take 10d6 bludgeoning damage (Dexterity save for half). Large or smaller creatures failing a Strength save are restrained and lifted 10 feet.',
  ],
  whirlwindCaught: [
    'Захвачен смерчем',
    'Caught in a Whirlwind',
    'Опутан и перемещается вместе со смерчем. Проверка Атлетики позволяет вырваться.',
    'Restrained and carried by the whirlwind. An Athletics check can free you.',
  ],
  moveWhirlwind: [
    'Направить смерч',
    'Move Whirlwind',
    'Действием переместите смерч и его пленников на расстояние до 30 фт.',
    'Use your action to move the whirlwind and its captives up to 30 feet.',
  ],
  escapeWhirlwind: [
    'Вырваться из смерча',
    'Escape Whirlwind',
    'Проверка Силы (Атлетика) против Сл заклинателя. При успехе вы освобождаетесь и падаете.',
    'Make a Strength (Athletics) check against the spell save DC. On success you break free and fall.',
  ],
  zombie: [
    'Зомби',
    'Zombie',
    'Поднятая Перстом смерти нежить подчиняется заклинателю и сражается на его стороне.',
    'An undead servant raised by Finger of Death fights under the caster’s control.',
  ],
  zombieSlam: [
    'Удар зомби',
    'Zombie Slam',
    'Рукопашная атака: 1к6 + 1 дробящего урона.',
    'Melee attack: 1d6 + 1 bludgeoning damage.',
  ],
};
export function seventhLoc(locale: 'ru' | 'en', records: Record<string, { id: string }[]>) {
  const table: Record<string, string> = {};
  for (const [kind, defs] of Object.entries(records))
    for (const { id } of defs) {
      const text = entries[id];
      if (!text) throw new Error(`Missing VII localization: ${id}`);
      table[A.key(kind, id, 'name')] = locale === 'ru' ? text[0] : text[1];
      table[A.key(kind, id, 'desc')] = locale === 'ru' ? text[2] : text[3];
    }
  table[A.key('action', 'forcecage', 'variant.bars.name')] = locale === 'ru' ? 'Прутья (20 фт)' : 'Bars (20 ft)';
  table[A.key('action', 'forcecage', 'variant.box.name')] =
    locale === 'ru' ? 'Сплошной куб (10 фт)' : 'Solid box (10 ft)';
  return table;
}
