import { eighthHazards, eighthSpells, eighthStatuses } from './eighth';
import { A } from './shared';

const texts: Record<string, [string, string, string, string]> = {
  antimagicField: [
    'Поле антимагии',
    'Antimagic Field',
    'В радиусе 10 фт нельзя творить заклинания. Магические эффекты, ауры, зоны и призванные существа временно подавлены.',
    'No spellcasting within 10 ft. Magical effects, auras, zones and summons are suppressed there.',
  ],
  holyAura: [
    'Святая аура',
    'Holy Aura',
    'В радиусе 30 фт союзники совершают спасброски с преимуществом, а атаки по ним идут с помехой. Исчадия и нежить при попадании вблизи рискуют ослепнуть (Телосложение).',
    'Allies within 30 ft have advantage on saves; attacks against them have disadvantage. A fiend or undead that hits in melee must save (CON) or be blinded.',
  ],
  mindBlank: [
    'Сокрытие разума',
    'Mind Blank',
    'Касание на 24 часа: иммунитет к психическому урону, очарованию и враждебному прорицанию.',
    'Touch: immunity to psychic damage, charm and hostile divination for 24 hours.',
  ],
  powerWordStun: [
    'Слово силы: оглушение',
    'Power Word Stun',
    'До 150 ОЗ включительно — оглушение без спасброска. Спасбросок Телосложения в конце каждого хода. Выше 150 ОЗ — скорость 0 до начала следующего хода заклинателя.',
    'At 150 HP or less: stunned without an initial save. Repeat a CON save at each turn end. Above 150 HP: speed 0 until the caster’s next turn.',
  ],
  wordHalt: [
    'Слово силы: остановка',
    'Word of Arrest',
    'Скорость равна 0 до начала следующего хода заклинателя.',
    'Speed 0 until the start of the caster’s next turn.',
  ],
  dominateMonster: [
    'Подчинение чудовища',
    'Dominate Monster',
    'При провале спасброска Мудрости существо переходит на вашу сторону. Получив урон, повторяет спасбросок.',
    'On a failed WIS save the creature fights for you. It repeats the save on taking damage.',
  ],
  sunburst: [
    'Солнечный взрыв',
    'Sunburst',
    'Сфера 60 фт рассеивает тьму. 12d6 урона излучением и ослепление на минуту. Телосложение: половина урона без ослепления, повтор в конце хода.',
    'Dispel darkness in a 60 ft sphere. 12d6 radiant and blindness for 1 minute. CON: half, no blindness. Repeat at turn end.',
  ],
  befuddlement: [
    'Помрачение разума',
    'Befuddlement',
    '10d12 психического урона и запрет на заклинания до исцеления или высшего восстановления. Интеллект: половина урона без запрета.',
    '10d12 psychic damage and no spellcasting until Heal or Greater Restoration. INT: half damage only.',
  ],
  maze: [
    'Лабиринт',
    'Maze',
    'Без спасброска изгоняет в лабиринт. Каждый ход цель тратит действие на проверку Интеллекта со Сл 20, чтобы вернуться.',
    'Banish without a save. Each turn the victim spends an action on a DC 20 Intelligence check to return.',
  ],
  incendiaryCloud: [
    'Зажигательное облако',
    'Incendiary Cloud',
    'Непрозрачное облако радиусом 20 фт дрейфует на 10 фт за ход. При появлении, входе или в конце хода: 10d8 огня, Ловкость — половина.',
    'Opaque 20 ft sphere drifts 10 ft per turn. On creation, entry or turn end: 10d8 fire, DEX for half.',
  ],
  earthquake: [
    'Землетрясение',
    'Earthquake',
    'Труднопроходимая местность в радиусе 40 фт. Толчки сбивают с ног и наносят 4d6 дробящего урона (Ловкость), враги рискуют потерять концентрацию (Телосложение).',
    '40 ft of difficult terrain. Tremors knock creatures prone and deal 4d6 bludgeoning (DEX); enemies risk losing concentration (CON).',
  ],
  maddeningDarkness: [
    'Сводящая с ума тьма',
    'Maddening Darkness',
    'Непроницаемая тьма радиусом 60 фт. В начале хода: 8d8 психического урона, Мудрость — половина.',
    'Impenetrable darkness in a 60 ft sphere. Start of turn: 8d8 psychic damage, WIS for half.',
  ],
  horridWilting: [
    'Ужасное иссушение',
    'Horrid Wilting',
    'В кубе со стороной 30 фт живые существа получают 12d8 некротического урона, Телосложение — половина. Не действует на нежить и конструктов.',
    'Creatures in a 30 ft cube take 12d8 necrotic damage, CON for half. Undead and constructs are unaffected.',
  ],
};
export function eighthLoc(lang: 'ru' | 'en') {
  const table: Record<string, string> = {};
  for (const [kind, records] of Object.entries({ action: eighthSpells, status: eighthStatuses, hazard: eighthHazards }))
    for (const { id } of records) {
      const text = texts[id];
      if (!text) throw new Error(`Missing VIII localization: ${id}`);
      table[A.key(kind, id, 'name')] = lang === 'ru' ? text[0] : text[1];
      table[A.key(kind, id, 'desc')] = lang === 'ru' ? text[2] : text[3];
    }
  return table;
}
