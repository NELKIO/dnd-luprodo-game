import type { LocTable } from '../../src/pack';

export const bestiaryLoc: Record<'en' | 'ru', LocTable> = { en: {}, ru: {} };
function text(kind: string, id: string, en: string, ru: string, enDesc: string, ruDesc: string) {
  const key = `content.original.${kind}.${id}`;
  bestiaryLoc.en[`${key}.name`] = en;
  bestiaryLoc.ru[`${key}.name`] = ru;
  bestiaryLoc.en[`${key}.desc`] = enDesc;
  bestiaryLoc.ru[`${key}.desc`] = ruDesc;
}
const creature = text.bind(null, 'creature');
creature(
  'orcBerserker',
  'Orc Berserker',
  'Орк-берсерк',
  'Rushes into axe range and survives one lethal blow.',
  'Рывком сближается для удара секирой и переживает один смертельный удар.',
);
creature(
  'cultistPyromancer',
  'Cult Pyromancer',
  'Пиромант культа',
  'Fans the sacred flame into a cone. Spread out before approaching.',
  'Раздувает священное пламя веером. Рассредоточьтесь перед атакой.',
);
creature(
  'minotaurCharger',
  'Minotaur Charger',
  'Минотавр-таран',
  'Drives intruders back down the passages of its maze.',
  'Ударами рогов отбрасывает незваных гостей в глубь лабиринта.',
);
creature(
  'wraithReaper',
  'Wraith Reaper',
  'Жнец теней',
  'Slips through shadows and feeds on the living.',
  'Скользит сквозь тени и питается жизненной силой.',
);
creature(
  'stoneGargoyle',
  'Stone Gargoyle',
  'Каменная горгулья',
  'A winged sentinel with a stone hide.',
  'Крылатый страж с каменной шкурой.',
);
creature(
  'manticoreHunter',
  'Manticore Hunter',
  'Мантикора-охотница',
  'Hunts from above with volleys of tail spikes.',
  'Охотится с высоты, выпуская залпы шипов из хвоста.',
);
creature(
  'flameElemental',
  'Flame Elemental',
  'Элементаль пламени',
  'Burns attackers on contact. Use cold against it.',
  'Обжигает при контакте. Атакуйте холодом.',
);
creature(
  'trollRegenerator',
  'Regenerating Troll',
  'Тролль-регенератор',
  'Fire or acid stops its wounds from closing.',
  'Огонь или кислота мешают ранам затянуться.',
);
creature(
  'boneGolem',
  'Bone Golem',
  'Костяной голем',
  'A walking ossuary that scatters razor-sharp bone.',
  'Ходячая костница, разбрасывающая острые осколки костей.',
);
creature(
  'abyssalHydra',
  'Abyssal Hydra',
  'Гидра Бездны',
  'Three sets of jaws, one burning weakness: fire stops regrowth.',
  'Три пасти и одна слабость: огонь останавливает регенерацию.',
);
creature(
  'deathKnightMarshal',
  'Death Knight Marshal',
  'Маршал рыцарей смерти',
  'Commands the dead with a runeblade and a single devastating orb.',
  'Ведёт мертвецов в бой с руническим клинком и одной разрушительной сферой.',
);
creature(
  'chronoArchon',
  'Chrono Archon',
  'Архонт времени',
  'Steals moments from enemies to undo its wounds.',
  'Крадёт мгновения у врагов, чтобы обратить вспять свои раны.',
);

const action = text.bind(null, 'action');
action('orcGreataxe', 'Greataxe', 'Секира', 'Deal 1d12+3 slashing damage.', 'Наносит 1к12+3 рубящего урона.');
action('orcAggressive', 'Aggressive Rush', 'Яростный натиск', 'Dash as a bonus action.', 'Рывок бонусным действием.');
action(
  'cultistFireWave',
  'Cinder Fan',
  'Веер углей',
  '3 m cone, 3d6 fire. DC 12 Dexterity halves damage. Twice per battle.',
  'Конус 3 м, 3к6 огнём. Ловкость Сл 12: половина урона. Дважды за бой.',
);
action(
  'minotaurGreataxe',
  'Labyrinth Axe',
  'Секира лабиринта',
  'Deal 2d12+4 slashing damage.',
  'Наносит 2к12+4 рубящего урона.',
);
action(
  'minotaurGore',
  'Gore',
  'Удар рогами',
  '2d8+4 piercing. Fail a DC 14 Strength save: pushed 3 m and knocked prone.',
  '2к8+4 колющего урона. Провал спасброска Силы Сл 14: цель отброшена на 3 м и сбита с ног.',
);
action(
  'wraithLifeDrain',
  'Life Drain',
  'Похищение жизни',
  '3d8+3 necrotic. If the victim fails a DC 13 Constitution save, regain 2d6 HP.',
  '3к8+3 некротического урона. При провале спасброска Телосложения Сл 13 жнец восстанавливает 2к6 ОЗ.',
);
action(
  'wraithShadowStep',
  'Shadow Step',
  'Шаг сквозь тени',
  'Teleport up to 9 m as a bonus action.',
  'Бонусным действием телепортируется на расстояние до 9 м.',
);
action('gargoyleClaw', 'Stone Claw', 'Каменный коготь', 'Deal 2d6+4 slashing damage.', 'Наносит 2к6+4 рубящего урона.');
action(
  'gargoyleClaws',
  'Raking Claws',
  'Взмах когтей',
  'Strike twice with stone claws.',
  'Два удара каменными когтями.',
);
action(
  'gargoyleSwoop',
  'Swoop',
  'Пикирование',
  'Dive up to 12 m. DC 14 Strength or take 2d6+4 bludgeoning and fall prone.',
  'Пикирует на расстояние до 12 м. Сила Сл 14, иначе цель получает 2к6+4 дробящего урона и падает ничком.',
);
action(
  'manticoreSpike',
  'Tail Spike',
  'Шип хвоста',
  'Deal 1d8+3 piercing damage at up to 30 m.',
  'Наносит 1к8+3 колющего урона на расстоянии до 30 м.',
);
action(
  'manticoreTailSpikes',
  'Spike Barrage',
  'Залп шипов',
  'Fire three tail spikes at one enemy within 30 m.',
  'Выпускает три шипа в одного врага в пределах 30 м.',
);
action(
  'manticoreBite',
  'Crushing Bite',
  'Сокрушительный укус',
  'Deal 2d8+4 piercing damage.',
  'Наносит 2к8+4 колющего урона.',
);
action(
  'flameTouch',
  'Searing Touch',
  'Обжигающее касание',
  'Deal 2d6+3 fire damage and ignite the target.',
  'Наносит 2к6+3 урона огнём и поджигает цель.',
);
action('flameElementalTouch', 'Twin Flames', 'Двойное пламя', 'Make two searing touches.', 'Два обжигающих касания.');
action(
  'flameElementalFlare',
  'Flare',
  'Вспышка',
  '4d6 fire within 3 m. DC 14 Dexterity halves damage. Recharge 5–6.',
  '4к6 огнём в радиусе 3 м. Ловкость Сл 14: половина урона. Перезарядка 5–6.',
);
action('trollBite', 'Troll Bite', 'Укус тролля', 'Deal 1d6+4 piercing damage.', 'Наносит 1к6+4 колющего урона.');
action('trollClaws', 'Troll Claws', 'Когти тролля', 'Deal 2d6+4 slashing damage.', 'Наносит 2к6+4 рубящего урона.');
action('trollMultiattack', 'Maul', 'Терзание', 'Bite once and rake twice.', 'Один укус и два удара когтями.');
action('boneFist', 'Bone Fist', 'Костяной кулак', 'Deal 3d8+6 bludgeoning damage.', 'Наносит 3к8+6 дробящего урона.');
action(
  'boneHammer',
  'Bone Hammer',
  'Костяной молот',
  'Deal 3d8+6 bludgeoning damage and push 3 m.',
  'Наносит 3к8+6 дробящего урона и отбрасывает на 3 м.',
);
action(
  'boneColossusSlam',
  'Colossus Slam',
  'Удары колосса',
  'Strike twice, pushing 3 m on the second hit.',
  'Два удара, второй отбрасывает на 3 м.',
);
action(
  'boneShardsVolley',
  'Bone Shrapnel',
  'Костяная шрапнель',
  '6d6 piercing within 6 m. DC 16 Dexterity halves damage. Recharge 5–6.',
  '6к6 колющего урона в радиусе 6 м. Ловкость Сл 16: половина урона. Перезарядка 5–6.',
);
action(
  'hydraBite',
  'Caustic Bite',
  'Едкий укус',
  'Deal 2d8+5 piercing plus 1d6 acid damage.',
  'Наносит 2к8+5 колющего урона и 1к6 кислотой.',
);
action('hydraMultiBite', 'Three Hungry Heads', 'Три голодные головы', 'Make three caustic bites.', 'Три едких укуса.');
action(
  'hydraAcidBreath',
  'Acid Breath',
  'Кислотное дыхание',
  '9 m cone, 8d6 acid. DC 16 Dexterity halves damage. Recharge 5–6.',
  'Конус 9 м, 8к6 кислотой. Ловкость Сл 16: половина урона. Перезарядка 5–6.',
);
action(
  'deathKnightRuneblade',
  'Runeblade',
  'Рунический клинок',
  'Deal 1d10+5 slashing plus 3d8 necrotic damage.',
  'Наносит 1к10+5 рубящего и 3к8 некротического урона.',
);
action(
  'deathKnightMultiattack',
  'March of Ruin',
  'Марш погибели',
  'Make three runeblade attacks.',
  'Три удара руническим клинком.',
);
action(
  'deathKnightHellfireOrb',
  'Hellfire Orb',
  'Сфера адского пламени',
  'Once per battle, a 6 m sphere deals 10d6 fire and 10d6 necrotic. DC 18 Dexterity halves damage.',
  'Раз за бой сфера радиусом 6 м наносит 10к6 огнём и 10к6 некротического урона. Ловкость Сл 18: половина урона.',
);
action(
  'chronoRay',
  'Hour Ray',
  'Часовой луч',
  'Deal 3d8 force plus 2d6 radiant damage.',
  'Наносит 3к8 силовым полем и 2к6 излучением.',
);
action(
  'chronoTimeBolt',
  'Time Bolt',
  'Стрела времени',
  'Fire three hour rays at one enemy.',
  'Выпускает три часовых луча в одного врага.',
);
action(
  'chronoTemporalStasis',
  'Temporal Stasis',
  'Остановка мгновения',
  '6d10 force and stunned until the end of the next turn. DC 19 Constitution halves damage and prevents stun. Recharge 5–6.',
  '6к10 силовым полем и ошеломление до конца следующего хода. Телосложение Сл 19: половина урона без ошеломления. Перезарядка 5–6.',
);
action(
  'chronoRewind',
  'Rewind',
  'Обратный ход',
  'Teleport beside an enemy within 9 m, regain 25 HP and clear blindness, fear, poison, grapple, restraint and prone.',
  'Телепортация к врагу в пределах 9 м, восстановление 25 ОЗ и снятие слепоты, испуга, отравления, захвата, опутывания и состояния «ничком».',
);

const feature = text.bind(null, 'feature');
feature(
  'wraithForm',
  'Incorporeal Form',
  'Бестелесность',
  'Resists physical, cold and lightning damage.',
  'Сопротивление физическому урону, холоду и электричеству.',
);
feature(
  'stoneHide',
  'Stone Hide',
  'Каменная шкура',
  'Resists bludgeoning, piercing and slashing damage.',
  'Сопротивление дробящему, колющему и рубящему урону.',
);
feature(
  'flameBody',
  'Living Fire',
  'Живой огонь',
  'Vulnerable to cold. Melee attackers take 1d6 fire damage.',
  'Уязвимость к холоду. Атакующие в ближнем бою получают 1к6 урона огнём.',
);
feature(
  'trollRegeneration',
  'Troll Regeneration',
  'Регенерация тролля',
  'Regain 10 HP at turn start unless damaged by acid or fire since the last turn.',
  'В начале хода восстанавливает 10 ОЗ, если после прошлого хода не получал урон огнём или кислотой.',
);
feature(
  'hydraRegrowth',
  'Hydra Regrowth',
  'Регенерация гидры',
  'Regain 15 HP at turn start unless burned since the last turn.',
  'В начале хода восстанавливает 15 ОЗ, если после прошлого хода не получала урон огнём.',
);
feature('acidScales', 'Acid Scales', 'Кислотная чешуя', 'Resists acid damage.', 'Сопротивление урону кислотой.');
feature(
  'chronoDominion',
  'Master of Hours',
  'Властитель часов',
  'Resists radiant and force damage. At the end of an enemy turn, fire a ray (1 legendary action) or rewind (2).',
  'Сопротивление излучению и силовому полю. В конце хода врага выпускает луч (1 легендарное действие) или обращает время вспять (2).',
);
text(
  'reaction',
  'deathKnightParry',
  'Marshal’s Parry',
  'Парирование маршала',
  'Gain +6 AC against one melee attack.',
  '+6 к КД против одной рукопашной атаки.',
);
for (const [kind, id] of [
  ['reaction', 'orcRelentlessEndurance'],
  ['status', 'orcEndurance'],
] as const)
  text(
    kind,
    id,
    'Relentless Endurance',
    'Непоколебимая стойкость',
    'Once per battle, stay at 1 HP instead of dropping to 0.',
    'Раз за бой вместо падения до 0 ОЗ остаётся 1 ОЗ.',
  );
text(
  'status',
  'ignited',
  'Ignited',
  'Горение',
  'Take 1d6 fire damage at turn start.',
  'В начале хода получает 1к6 урона огнём.',
);
text(
  'status',
  'cauterized',
  'Cauterized',
  'Прижигание',
  'Skip the next regeneration.',
  'Следующее восстановление ОЗ от регенерации пропускается.',
);
for (const [id, en, ru] of [
  ['labyrinthRaiders', 'Raiders of the Labyrinth', 'Налётчики лабиринта'],
  ['cinderAndSwamp', 'Cinders in the Mire', 'Угли в трясине'],
  ['ossuaryHydraLair', 'Hydra of the Ossuary', 'Гидра из костницы'],
  ['chronoMarshalVanguard', 'Vanguard of the Last Hour', 'Авангард последнего часа'],
] as const) {
  bestiaryLoc.en[`content.original.enc.${id}`] = en;
  bestiaryLoc.ru[`content.original.enc.${id}`] = ru;
}
