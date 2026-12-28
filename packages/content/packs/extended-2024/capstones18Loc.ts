import { capActions, capFeatures, capHazards, capReactions, capResources, capStatuses } from './capstones18';
import { polyActions, polyCreatures, polyVariants } from './polymorph18';

type Pair = [string, string];
type Text = [...Pair, ...Pair];
const text: Record<string, Text> = {
  coronaOfLight: [
    'Венец света',
    'Corona of Light',
    'На 1 минуту излучайте яркий свет на 18 м и тусклый ещё на 9 м. На ярком свету враги совершают с помехой спасброски против огненных и лучистых заклинаний и «Сияния рассвета». Число применений за долгий отдых равно модификатору Мудрости (минимум 1).',
    'For 1 minute, shed bright light for 18 m and dim light for another 9 m. Enemies in the bright light have disadvantage on saves against fire and radiant spells and Radiance of the Dawn. Uses per long rest equal your Wisdom modifier (minimum 1).',
  ],
  dismissCorona: [
    'Погасить венец',
    'Dismiss Corona',
    'Погасите свет без затраты действия.',
    'End the light without spending an action.',
  ],
  duplicate: [
    'Двойник',
    'Duplicate',
    'Иллюзия отвлекает существ в пределах 1,5 м.',
    'The illusion distracts creatures within 1.5 m.',
  ],
  moveDuplicate: [
    'Переместить двойника',
    'Move Duplicate',
    'Бонусным действием переместите двойника на 9 м в пределах 36 м от себя.',
    'As a bonus action, move the duplicate up to 9 m, keeping it within 36 m of you.',
  ],
  improvedDuplicity: [
    'Улучшенная двойственность',
    'Improved Duplicity',
    'Вы и союзники атакуете с преимуществом цели в пределах 1,5 м от двойника. Когда он исчезает, исцелите одно существо рядом с ним.',
    'You and allies have advantage on attacks against targets within 1.5 m of the duplicate. When it vanishes, heal one creature near it.',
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
    'Восстановите себе или союзнику в пределах 1,5 м от исчезнувшего двойника хиты в количестве, равном вашему уровню жреца.',
    'Restore HP equal to your cleric level to yourself or an ally within 1.5 m of the vanished duplicate.',
  ],
  avatarOfBattle: [
    'Воплощение битвы',
    'Avatar of Battle',
    'Вы получаете сопротивление дробящему, колющему и рубящему урону.',
    'You resist bludgeoning, piercing and slashing damage.',
  ],
  improvedCombatSuperiority10: [
    'Улучшенное боевое превосходство',
    'Improved Combat Superiority',
    'Ваши кости превосходства становятся к10.',
    'Your Superiority Dice become d10s.',
  ],
  improvedCombatSuperiority: [
    'Абсолютное боевое превосходство',
    'Ultimate Combat Superiority',
    'Все шесть костей превосходства теперь к12.',
    'All six superiority dice are now d12s.',
  ],
  survivor: [
    'Неистребимый',
    'Survivor',
    'Спасброски от смерти совершаются с преимуществом. При результате 18–20 на к20 восстановите 1 хит. В начале хода, если у вас от 1 до половины максимума хитов, восстановите 5 + модификатор Телосложения хитов.',
    'You have advantage on death saves and regain 1 HP on a natural 18–20. If you start a turn with at least 1 HP and no more than half your maximum, regain 5 + your Constitution modifier HP.',
  ],
  improvedWarMagic: [
    'Улучшенная боевая магия',
    'Improved War Magic',
    'В свой ход замените две атаки действия «Атака» заклинанием волшебника 1-го или 2-го круга со временем накладывания «действие».',
    'On your turn, replace two attacks of your Attack action with a level 1 or 2 Wizard spell that takes an action to cast.',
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
    'Раз за долгий отдых потратьте 5 очков фокуса. Касанием воскресите союзника, умершего не более 24 часов назад. Восстановите ему 4к10 + модификатор Мудрости хитов и снимите слепоту, глухоту, паралич, отравление и ошеломление.',
    'Once per long rest, spend 5 Focus to revive an ally who died within 24 hours. Touch restores 4d10 + your Wisdom modifier HP. End blindness, deafness, paralysis, poisoning and stun.',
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
    'Во время настройки выберите сопротивление раз в ход. Поступь стихий увеличивает скорость на 6 м. Первое попадание безоружным ударом в свой ход наносит ещё 1к12 урона того же типа, что и удар.',
    'While attuned, choose a resistance each turn. Stride of the Elements increases speed by 6 m. The first unarmed hit on your turn deals an extra 1d12 damage of the strike’s type.',
  ],
  epitomeSpent: [
    'Стихийный удар нанесён',
    'Elemental Hit Spent',
    'Дополнительный урон уже нанесён в этот ход.',
    'The extra damage has already been dealt this turn.',
  ],
  elementalStride: [
    'Стихийный шаг',
    'Elemental Stride',
    'После «Поступи ветра» выберите стихию. До конца хода, приближаясь к врагам на 1,5 м, наносите каждому 1к12 урона один раз.',
    'After Step of the Wind, choose an element. Until the end of your turn, deal 1d12 damage to each enemy you move within 1.5 m of, once per enemy.',
  ],
  atFourthCircle: [
    'Четвёртый круг',
    'Fourth Circle',
    'Теперь вы можете похищать заклинания 4-го круга.',
    'You can now steal level 4 spells.',
  ],
  spellThief: [
    'Похититель заклинаний',
    'Spell Thief',
    'Раз за долгий отдых реакцией прервите направленное на вас заклинание, если враг провалит спасбросок Интеллекта. Заклинание с 1-го по 3-й круг (с 19-го уровня — по 4-й) можно творить 8 часов за свои ячейки.',
    'Once per long rest, react to interrupt a spell targeting you on a failed Intelligence save by its caster. Learn level 1–3 spells (up to level 4 from rogue level 19) for 8 hours, using your own slots.',
  ],
  deathStrike: [
    'Смертельный удар',
    'Death Strike',
    'В первом раунде боя удвойте урон попадания со Скрытой атакой, если цель провалила спасбросок Телосложения, даже если она уже ходила.',
    'In round 1, double the damage of your Sneak Attack hit on a failed Constitution save, even if the target has acted.',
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
    'В первом раунде боя получите второй ход с инициативой на 10 ниже вашей.',
    'In round 1, take a second turn at your initiative minus 10.',
  ],
  warpingImplosion: [
    'Искажающий взрыв',
    'Warping Implosion',
    'Выберите точку телепортации в пределах 36 м. Все остальные существа в пределах 9 м от исходной точки получают 3к10 силового урона и притягиваются к ней. Успешный спасбросок Силы вдвое уменьшает урон и отменяет притяжение. Повторно — за 5 очков чародейства.',
    'Choose a teleport destination within 36 m. All other creatures within 9 m of your starting point take 3d10 force damage and are pulled toward it. A Strength save halves damage and prevents the pull. Spend 5 Sorcery Points to repeat.',
  ],
  implosionBurst: [
    'Схлопывание пространства',
    'Spatial Collapse',
    'Взрыв притягивает существ к исходной точке телепортации.',
    'The implosion draws creatures toward the starting point of the teleport.',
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
    text[`stride_${type}`] = [
      ...label,
      `Стихийный шаг наносит урон стихии «${label[0]}».`,
      `Elemental Stride deals ${label[1].toLowerCase()} damage.`,
    ];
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
    ...capHazards,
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
