import type { ContentPack } from '../../src/pack';

// Keep the two languages together, including the lobby's unsuffixed title keys.
export const mythicLoc: ContentPack['loc'] = { ru: {}, en: {} };
function text(
  kind: 'creature' | 'feature' | 'action' | 'enc',
  id: string,
  ru: string,
  en: string,
  ruDesc: string,
  enDesc: string,
) {
  const base = kind === 'enc' ? `ui.lobby.enc.${id}` : `content.original.${kind}.${id}`;
  const name = kind === 'enc' ? base : `${base}.name`;
  mythicLoc.ru[name] = ru;
  mythicLoc.en[name] = en;
  mythicLoc.ru[`${base}.desc`] = ruDesc;
  mythicLoc.en[`${base}.desc`] = enDesc;
}

text(
  'creature',
  'astralStarTitan',
  'Звёздный Астральный Титан',
  'Astral Star Titan',
  'За каждое пробитое сердце на его доспехе загорается звезда. Не стойте рядом: вспышка ослепляет целый строй.',
  'A star lights up on his armour for every heart he pierces. Break ranks before his flash blinds the entire line.',
);
text(
  'creature',
  'pitFiendSovereign',
  'Повелитель Бездонной Бездны',
  'Pit Fiend Sovereign',
  'У трона нет ступеней. К тем, кто не преклонил колени, владыка выходит прямо из огня. Последним ударом хвоста он разрывает строй.',
  'His throne has no stairs. He steps out of the flames to meet those who will not kneel. The last stroke of his tail splits the line.',
);
text(
  'creature',
  'eclipseArchlich',
  'Архилич Затмения',
  'Eclipse Archlich',
  'Когда чёрный диск замкнётся, мёртвый голос произнесёт слово смерти или исторгнет крик. До конца первого хода лича IX круг запечатан.',
  'When the black disc closes, the dead voice will utter a killing word or a scream. The ninth circle stays sealed until the end of the lich’s first turn.',
);
text(
  'creature',
  'ancientMagmaWyrm',
  'Древний Багровый Владыка',
  'Ancient Crimson Wyrm',
  'Остывшая лава на его груди хранит отпечатки сгоревшего города. Обходите дракона с флангов и держитесь подальше от крыльев.',
  'The streets of a lost city are still etched in the lava on his breast. Flank the dragon and stay clear of his wings.',
);

text(
  'feature',
  'stellarMantle',
  'Звёздная мантия',
  'Stellar Mantle',
  'Сопротивление излучению и силовому полю. В конце хода врага в пределах 12 м титан телепортируется к нему, наносит один удар копьём или тратит 2 легендарных действия на вспышку.',
  'Resists radiant and force damage. At the end of an enemy’s turn within 12 m, teleport to them, thrust once or spend 2 legendary actions on a flash.',
);
text(
  'feature',
  'infernalDecree',
  'Указ владыки',
  'Infernal Decree',
  'В конце хода врага в пределах 18 м потратьте легендарное действие: ударьте булавой вблизи, шагните к цели в пределах 12 м или устрашите её издали.',
  'At the end of an enemy’s turn within 18 m, spend a legendary action to strike with the mace up close, step to a foe within 12 m or terrify them at range.',
);
text(
  'feature',
  'eclipsePhylactery',
  'Филактерия затмения',
  'Eclipse Phylactery',
  'В конце первого хода открывается одна общая ячейка IX круга. Иссушение лечит лича, только если нанесло урон. В конце хода врага в пределах 36 м лич применяет заговор за 1 легендарное действие, касание или Разрушение жизни за 2.',
  'One shared level 9 slot opens at the end of the first turn. Drain heals only if it deals damage. At the end of an enemy’s turn within 36 m, cast a cantrip for 1 legendary action or use Paralyzing Touch or Disrupt Life for 2.',
);
text(
  'feature',
  'calderaWings',
  'Крылья кальдеры',
  'Wings of the Caldera',
  'В конце хода врага дракон тратит 1 легендарное действие на удар хвостом в пределах 6 м или 2 на взмах крыльев вблизи. Если враг дальше 6 м, но в пределах 18 м, дракон бросает лавовую бомбу за 2 легендарных действия.',
  'At the end of an enemy’s turn, the wyrm spends 1 legendary action on a tail sweep within 6 m or 2 on a close-range wing tempest. Beyond 6 m and up to 18 m, it hurls a magma bomb for 2 legendary actions.',
);

text(
  'action',
  'starThrust',
  'Звёздный выпад',
  'Star Thrust',
  'Досягаемость 4,5 м. 2к10+8 колющего урона и 2к8 урона излучением.',
  'Reach 4.5 m. Deals 2d10+8 piercing and 2d8 radiant damage.',
);
text(
  'action',
  'starLance',
  'Копьё двойной звезды',
  'Binary Star Lance',
  'Два звёздных выпада по одной цели в пределах 4,5 м.',
  'Make two Star Thrusts against one target within 4.5 m.',
);
text(
  'action',
  'constellationNova',
  'Взрыв созвездия',
  'Constellation Nova',
  'Сфера радиусом 6 м в пределах 36 м. 6к8 урона излучением и 4к8 силовым полем. Спасбросок Телосложения Сл 19 вдвое уменьшает урон. Перезарядка 5–6.',
  'A 6 m radius sphere within 36 m deals 6d8 radiant and 4d8 force damage. DC 19 Constitution save for half. Recharge 5–6.',
);
text(
  'action',
  'astralStep',
  'Астральный шаг',
  'Astral Step',
  'Телепортируйтесь к врагу в пределах 12 м в свободное место рядом с ним.',
  'Teleport to an unoccupied space beside an enemy within 12 m.',
);
text(
  'action',
  'blindingFlash',
  'Ослепляющая вспышка',
  'Blinding Flash',
  'Враги в пределах 4,5 м совершают спасбросок Телосложения Сл 18. При провале получают 3к6 урона излучением и слепнут до конца своего следующего хода.',
  'Enemies within 4.5 m must make a DC 18 Constitution save or take 3d6 radiant damage and be blinded until the end of their next turn.',
);

text(
  'action',
  'hellfireMace',
  'Булава адского пламени',
  'Hellfire Mace',
  'Досягаемость 3 м. 2к8+8 дробящего урона и 2к6 урона огнём.',
  'Reach 3 m. Deals 2d8+8 bludgeoning and 2d6 fire damage.',
);
text(
  'action',
  'infernalClaw',
  'Инфернальный коготь',
  'Infernal Claw',
  'Досягаемость 3 м. 2к8+8 рубящего урона и 3к6 урона ядом.',
  'Reach 3 m. Deals 2d8+8 slashing and 3d6 poison damage.',
);
text(
  'action',
  'whipTail',
  'Хвост-плеть',
  'Whip Tail',
  'Досягаемость 4,5 м. 2к10+8 колющего урона. Отталкивает цель на 3 м.',
  'Reach 4.5 m. Deals 2d10+8 piercing damage and pushes the target 3 m away.',
);
text(
  'action',
  'sovereignMultiattack',
  'Тройной приговор',
  'Threefold Sentence',
  'Ударьте цель в пределах 3 м булавой, затем когтем и в конце отбросьте хвостом.',
  'Strike one foe within 3 m with mace and claw, then knock them back with the tail.',
);
text(
  'action',
  'abyssalFirestorm',
  'Огненный шторм Бездны',
  'Abyssal Firestorm',
  'Сфера радиусом 6 м в пределах 36 м. 14к6 урона огнём. Спасбросок Ловкости Сл 20 вдвое уменьшает урон. Перезарядка 5–6.',
  'A 6 m radius sphere within 36 m deals 14d6 fire damage. DC 20 Dexterity save for half. Recharge 5–6.',
);
text(
  'action',
  'infernalStep',
  'Инфернальный шаг',
  'Infernal Step',
  'Выйдите из пламени на свободное место рядом с врагом в пределах 12 м.',
  'Step through flame to an unoccupied space beside an enemy within 12 m.',
);
text(
  'action',
  'commandFear',
  'Приказ: трепещи',
  'Command: Tremble',
  'Враг в пределах 18 м совершает спасбросок Мудрости Сл 19. При провале он испуган до конца своего следующего хода.',
  'One enemy within 18 m must make a DC 19 Wisdom save or be frightened until the end of their next turn.',
);

text(
  'action',
  'phylacteryDrain',
  'Иссушение филактерии',
  'Phylactery Drain',
  'Дальнобойная атака заклинанием, 36 м. Луч наносит 8к8 некротического урона. Если цель получает урон, лич восстанавливает 18 ОЗ.',
  'Ranged spell attack, 36 m. The ray deals 8d8 necrotic damage. If the target takes damage, the lich regains 18 HP.',
);
text(
  'action',
  'eclipseCantrip',
  'Заговор: чёрный иней',
  'Cantrip: Black Rime',
  'Дальнобойная атака заклинанием, 36 м. Осколок чёрного льда наносит 3к8 урона холодом.',
  'Ranged spell attack, 36 m. A shard of black ice deals 3d8 cold damage.',
);
text(
  'action',
  'paralyzingTouch',
  'Парализующее касание',
  'Paralyzing Touch',
  'Досягаемость 1,5 м. 3к6 урона холодом. При провале спасброска Телосложения Сл 18 цель парализована до конца своего следующего хода.',
  'Reach 1.5 m. Deals 3d6 cold damage. On a failed DC 18 Constitution save, the target is paralyzed until the end of its next turn.',
);

text(
  'action',
  'wyrmBite',
  'Пасть вулкана',
  'Volcanic Maw',
  'Досягаемость 4,5 м. 2к12+10 колющего урона и 3к6 урона огнём.',
  'Reach 4.5 m. Deals 2d12+10 piercing and 3d6 fire damage.',
);
text(
  'action',
  'wyrmClaw',
  'Обсидиановый коготь',
  'Obsidian Claw',
  'Досягаемость 4,5 м. 2к8+10 рубящего урона.',
  'Reach 4.5 m. Deals 2d8+10 slashing damage.',
);
text(
  'action',
  'wyrmMultiattack',
  'Багровая ярость',
  'Crimson Fury',
  'Укусите цель в пределах 4,5 м и дважды ударьте её когтями.',
  'Bite one target within 4.5 m, then rake it twice with your claws.',
);
text(
  'action',
  'cataclysmBreath',
  'Дыхание катаклизма',
  'Cataclysm Breath',
  'Конус длиной 18 м. 16к6 урона огнём. Спасбросок Ловкости Сл 21 вдвое уменьшает урон. Перезарядка 5–6.',
  'An 18 m cone deals 16d6 fire damage. DC 21 Dexterity save for half. Recharge 5–6.',
);
text(
  'action',
  'magmaBomb',
  'Лавовая бомба',
  'Magma Bomb',
  'Цель в пределах 36 м получает 4к8 дробящего урона и 4к6 урона огнём. Спасбросок Ловкости Сл 19 вдвое уменьшает урон.',
  'One target within 36 m takes 4d8 bludgeoning and 4d6 fire damage. DC 19 Dexterity save for half.',
);
text(
  'action',
  'wingTempest',
  'Ураганный взмах',
  'Wing Tempest',
  '2 легендарных действия. Враги в пределах 4,5 м совершают спасбросок Ловкости Сл 20. При провале получают 2к6+10 дробящего урона, отлетают на 3 м и падают ничком.',
  'Costs 2 legendary actions. Enemies within 4.5 m must make a DC 20 Dexterity save or take 2d6+10 bludgeoning damage, be pushed 3 m away and fall prone.',
);
text(
  'action',
  'tailSweep',
  'Размашистый удар хвостом',
  'Tail Sweep',
  '1 легендарное действие. Досягаемость 6 м. 2к8+10 дробящего урона.',
  'Costs 1 legendary action. Reach 6 m. Deals 2d8+10 bludgeoning damage.',
);

text(
  'enc',
  'astralTitanSanctum',
  'Святилище звёздного титана',
  'Sanctum of the Star Titan',
  'Рыцарь держит проход, пока колдун теснит отряд к центру взрыва. Разведите их по флангам.',
  'The knight holds the pass while the warlock drives you into the nova. Draw them to opposite flanks.',
);
text(
  'enc',
  'infernalSovereignCourt',
  'Двор владыки Бездны',
  'Court of the Infernal Sovereign',
  'Не дайте архимагу отрезать вам путь стеной огня. Защитите тыл от мастера клинков.',
  'Do not let the archmage trap you behind a wall of fire. Guard your rear against the blade master.',
);
text(
  'enc',
  'archlichEclipseSpire',
  'Шпиль затмения',
  'Spire of the Eclipse',
  'До конца первого хода архилича приготовьте контрзаклинание. Держите раненых с 100 ОЗ или меньше за пределами 18 м.',
  'Ready a counterspell before the archlich ends its first turn. Keep anyone with 100 HP or less more than 18 m away.',
);
text(
  'enc',
  'ancientWyrmCataclysm',
  'Катаклизм Багрового Владыки',
  'Cataclysm of the Ancient Wyrm',
  'Один дракон против четверых. Зайдите с разных сторон и сближайтесь сразу после огненного выдоха.',
  'One dragon against four heroes. Approach from different sides and close in just as the flames die down.',
);
text(
  'enc',
  'eclipsePantheonApex',
  'Пантеон затмения',
  'Pantheon of the Eclipse',
  'Два рыцаря держат проход к архиличу. Разведите колдунов по разным флангам, чтобы они не могли прикрывать друг друга контрзаклинаниями.',
  'Two knights guard the way to the archlich. Draw the warlocks to opposite flanks so they cannot cover each other with Counterspell.',
);
text(
  'enc',
  'wyrmSovereignCataclysm',
  'Последний суд Багрового Владыки',
  'Judgment of the Wyrm Sovereign',
  'Ледяные великаны сбивают героев с ног, пока три колдуна готовят ловушку. Выманите великанов под огненный выдох дракона.',
  'Frost giants knock heroes down while three warlocks set their trap. Lure the giants into the wyrm’s fiery breath.',
);
