import { capActions, capFeatures, capReactions, capResources, capStatuses } from './capstones18';
import { polyActions, polyCreatures, polyVariants } from './polymorph18';

type Pair = [string, string];
type Text = [...Pair, ...Pair];
const text: Record<string, Text> = {
  coronaOfLight: [
    'Венец света',
    'Corona of Light',
    'На 1 минуту враги в пределах 18 м получают помеху на спасброски против огненных и лучистых заклинаний и «Сияния рассвета».',
    'For 1 minute, enemies within 18 m have disadvantage on saves against fire and radiant spells and Radiance of the Dawn.',
  ],
  improvedDuplicity: [
    'Улучшенная двойственность',
    'Improved Duplicity',
    'Пока действует двойник, союзники в пределах 1,5 м атакуют с преимуществом. Когда он исчезает, исцелите одно существо рядом.',
    'While the duplicate is active, allies within 1.5 m attack with advantage. When it vanishes, heal one nearby creature.',
  ],
  dismissDuplicity: [
    'Отпустить двойника',
    'Dismiss Duplicate',
    'Развейте двойника и выберите, кого исцелить.',
    'Dismiss your duplicate and choose whom to heal.',
  ],
  duplicityHealing: [
    'Прощальный дар двойника',
    'Parting Gift',
    'Восстановите себе или союзнику в пределах 1,5 м хиты в количестве, равном вашему уровню жреца.',
    'Restore HP equal to your cleric level to yourself or an ally within 1.5 m.',
  ],
  avatarOfBattle: [
    'Воплощение битвы',
    'Avatar of Battle',
    'Вы получаете сопротивление дробящему, колющему и рубящему урону.',
    'You resist bludgeoning, piercing and slashing damage.',
  ],
  improvedCombatSuperiority: [
    'Улучшенное боевое превосходство',
    'Improved Combat Superiority',
    'Все шесть костей превосходства теперь к12.',
    'All six superiority dice are now d12s.',
  ],
  survivor: [
    'Неистребимый',
    'Survivor',
    'Спасброски от смерти совершаются с преимуществом. В начале хода, если у вас от 1 до половины максимума хитов, восстановите 5 + модификатор Телосложения хитов.',
    'You have advantage on death saves. If you start a turn with at least 1 HP and no more than half your maximum, regain 5 + your Constitution modifier HP.',
  ],
  improvedWarMagic: [
    'Улучшенная боевая магия',
    'Improved War Magic',
    'Потратив действие и ячейку 1-го или 2-го круга на заклинание, в этот же ход совершите одну атаку оружием без затраты действия.',
    'After spending an action and a level 1 or 2 slot on a spell, make one weapon attack at no action cost this turn.',
  ],
  warMagicStrike: [
    'Удар боевой магии',
    'War Magic Strike',
    'Атакуйте оружием в ближнем бою после заклинания.',
    'Make a melee weapon attack after your spell.',
  ],
  telekineticMaster: [
    'Мастер телекинеза',
    'Telekinetic Master',
    'Сконцентрируйтесь на телекинезе на 10 минут. Притяните врага в пределах 18 м и сковывайте его при провале спасброска Силы. Во время концентрации можно атаковать бонусным действием. Повторно — за кость псионики.',
    'Concentrate on telekinesis for 10 minutes. Pull and restrain a foe within 18 m on a failed Strength save. Attack as a bonus action while concentrating. Spend a psionic die to cast again.',
  ],
  masterPull: [
    'Телекинетический рывок',
    'Telekinetic Draw',
    'При провале спасброска Силы притяните цель на 9 м и скуйте до конца вашего следующего хода.',
    'On a failed Strength save, pull the target 9 m and restrain it until the end of your next turn.',
  ],
  masterStrike: [
    'Удар мастера телекинеза',
    'Telekinetic Master Strike',
    'Пока вы концентрируетесь на телекинезе, атакуйте оружием бонусным действием.',
    'Make a bonus action weapon attack while concentrating on telekinesis.',
  ],
  handOfUltimateMercy: [
    'Длань высшего милосердия',
    'Hand of Ultimate Mercy',
    'Раз за долгий отдых потратьте 5 очков фокуса. Касанием восстановите павшему союзнику с 0 хитов 4к12 + модификатор Мудрости хитов, снимите слепоту, глухоту, паралич, отравление и ошеломление.',
    'Once per long rest, spend 5 Focus to restore 4d12 + your Wisdom modifier HP to a downed ally at 0 HP by touch. End blindness, deafness, paralysis, poisoning and stun.',
  ],
  cloakOfShadows: [
    'Плащ теней',
    'Cloak of Shadows',
    'В тусклом свете или тьме потратьте 3 очка фокуса, чтобы на 1 минуту стать невидимым и применять шквал ударов без затрат фокуса.',
    'Spend 3 Focus in dim light or darkness to become invisible and use Flurry of Blows without spending Focus for 1 minute.',
  ],
  shadowFlurry: [
    'Шквал из тени',
    'Shadow Flurry',
    'Бонусным действием нанесите три безоружных удара без затрат фокуса.',
    'Make three unarmed strikes as a bonus action without spending Focus.',
  ],
  elementalEpitome: [
    'Вершина стихий',
    'Elemental Epitome',
    'Во время настройки на стихии выберите сопротивление раз в ход. Первый безоружный или стихийный удар за ход наносит ещё 1к12 урона выбранной стихией. «Поступь ветра» открывает стихийный шаг.',
    'While attuned, choose one resistance each turn. Your first unarmed or elemental hit each turn deals an extra 1d12 damage of the chosen type. Step of the Wind grants Elemental Stride.',
  ],
  elementalStride: [
    'Стихийный шаг',
    'Elemental Stride',
    'После «Поступи ветра» нанесите 1к12 урона выбранной стихией врагу в пределах 1,5 м.',
    'After Step of the Wind, deal 1d12 damage of the chosen type to an enemy within 1.5 m.',
  ],
  spellThief: [
    'Похититель заклинаний',
    'Spell Thief',
    'Раз за долгий отдых реакцией прервите направленное на вас заклинание, если враг провалит спасбросок Интеллекта. Заклинание не выше 3-го круга можно творить 8 часов за свои ячейки.',
    'Once per long rest, react to interrupt a spell targeting you on a failed Intelligence save by its caster. Learn spells up to level 3 for 8 hours, using your own slots.',
  ],
  deathStrike: [
    'Смертельный удар',
    'Death Strike',
    'Если цель ещё не ходила в бою и провалила спасбросок Телосложения, удвойте урон попадания со Скрытой атакой.',
    'If a foe has not yet acted and fails a Constitution save, double the damage of your Sneak Attack hit.',
  ],
  rendMind: [
    'Разрыв разума',
    'Rend Mind',
    'При Скрытой атаке психическим клинком ошеломите врага на 1 минуту. Спасбросок Мудрости при попадании и в конце каждого хода цели. Повторно — за 3 кости псионики.',
    'A Psychic Blade Sneak Attack can stun for 1 minute. The target makes a Wisdom save on the hit and at each turn end. Spend 3 psionic dice to use again.',
  ],
  thiefsReflexes: [
    'Рефлексы вора',
    'Thief’s Reflexes',
    'В конце своего первого хода в бою сразу получите ещё один ход.',
    'Take an additional turn immediately after your first turn in combat.',
  ],
  warpingImplosion: [
    'Искажающий взрыв',
    'Warping Implosion',
    'Враги в пределах 9 м получают 3к10 силового урона и притягиваются к вам. Успешный спасбросок Силы вдвое уменьшает урон и отменяет притяжение. Затем телепортируйтесь на 36 м. Повторно — за 5 очков чародейства.',
    'Foes within 9 m take 3d10 force damage and are pulled toward you. A Strength save halves damage and prevents the pull. Then teleport up to 36 m. Spend 5 Sorcery Points to repeat.',
  ],
  implosionTeleport: [
    'Скачок после взрыва',
    'Implosion Jump',
    'До конца хода телепортируйтесь на расстояние до 36 м.',
    'Teleport up to 36 m before your turn ends.',
  ],
  clockworkCavalcade: [
    'Механическая кавалькада',
    'Clockwork Cavalcade',
    'Распределите 100 хитов между собой и союзниками в пределах 9 м. Снимите очарование, испуг, паралич, отравление, ошеломление и ряд вредоносных заклинаний. Повторно — за 7 очков чародейства.',
    'Split 100 HP among yourself and allies within 9 m. End charm, fear, paralysis, poisoning, stun and certain harmful spells. Spend 7 Sorcery Points to repeat.',
  ],
  tamedSurge: [
    'Укрощённый всплеск',
    'Tamed Surge',
    'Раз за долгий отдых после заклинания с затратой ячейки выберите всплеск дикой магии: лечение, защиту, волну или скачок.',
    'Once per long rest after casting with a slot, choose a Wild Magic Surge: healing, protection, a wave or a blink.',
  ],
  seeming: [
    'Подобие',
    'Seeming',
    'На 8 часов измените облик союзников в пределах 9 м, дав им преимущество на проверки Обмана.',
    'Disguise allies within 9 m for 8 hours, giving advantage on Deception checks.',
  ],
  goldDragonRend: [
    'Когти золотого дракона',
    'Gold Dragon Rend',
    'Нанесите 2к10 + модификатор Силы рубящего и 2к6 огненного урона.',
    'Deal 2d10 + your Strength modifier slashing damage and 2d6 fire damage.',
  ],
  ironGolemSlam: [
    'Удар железного голема',
    'Iron Golem Slam',
    'Нанесите 3к10 + модификатор Силы дробящего урона.',
    'Deal 3d10 + your Strength modifier bludgeoning damage.',
  ],
  polyAdultGoldDragon: [
    'Взрослый золотой дракон',
    'Adult Gold Dragon',
    'Облик опасности 17: КД 19, 256 временных хитов и три атаки.',
    'CR 17 form: AC 19, 256 temporary HP and three attacks.',
  ],
  polyIronGolem: [
    'Железный голем',
    'Iron Golem',
    'Облик опасности 16: КД 20, 210 временных хитов и две атаки.',
    'CR 16 form: AC 20, 210 temporary HP and two attacks.',
  ],
  polyStormGiant: [
    'Штормовой великан',
    'Storm Giant',
    'Облик опасности 13: КД 16, 230 временных хитов и две атаки.',
    'CR 13 form: AC 16, 230 temporary HP and two attacks.',
  ],
};
const labels: Record<string, Pair> = {
  daily: ['Бесплатное применение', 'Free use'],
  repeat: ['Потратить ресурс', 'Spend resource'],
  recover: ['Восстановить 2к6 хитов', 'Regain 2d6 HP'],
  guard: ['Получить 10 временных хитов', 'Gain 10 temporary HP'],
  wave: ['Силовая волна', 'Force Wave'],
  blink: ['Скачок', 'Blink'],
  acid: ['Кислота', 'Acid'],
  cold: ['Холод', 'Cold'],
  fire: ['Огонь', 'Fire'],
  lightning: ['Молния', 'Lightning'],
  thunder: ['Звук', 'Thunder'],
};
for (const type of ['acid', 'cold', 'fire', 'lightning', 'thunder']) {
  const label = labels[type];
  if (label)
    text[`epitome_${type}`] = [
      ...label,
      `Сопротивление урону стихии «${label[0]}» во время настройки.`,
      `Resist ${label[1].toLowerCase()} damage while attuned.`,
    ];
}
export function capLoc(lang: 'ru' | 'en') {
  const index = lang === 'ru' ? 0 : 1;
  const loc: Record<string, string> = {};
  for (const record of [
    ...capFeatures,
    ...capActions,
    ...capReactions,
    ...capResources,
    ...capStatuses,
    ...polyActions,
    ...polyCreatures,
  ]) {
    const t = text[record.id];
    if (!t) throw new Error(`Missing capstone text: ${record.id}`);
    loc[record.name] = t[index];
    if (record.description) loc[record.description] = index ? t[3] : t[2];
  }
  for (const v of [...capActions.flatMap((a) => a.variants ?? []), ...polyVariants]) {
    if (!v.name.startsWith('content.extended-2024.')) continue;
    const t = labels[v.id] ?? text[`poly${v.id[0]?.toUpperCase()}${v.id.slice(1)}`];
    if (!t) throw new Error(`Missing variant: ${v.id}`);
    loc[v.name] = t[index];
  }
  return loc;
}
