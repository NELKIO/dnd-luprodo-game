import { eighthHazards, eighthSpells, eighthStatuses } from './eighth';
import { A } from './shared';

const texts: Record<string, [string, string, string, string]> = {
  antimagicField: [
    'Поле антимагии',
    'Antimagic Field',
    'В радиусе 3 м нельзя творить заклинания. Магические эффекты, ауры, зоны и призванные существа временно подавлены.',
    'No spellcasting within 3 m. Magical effects, auras, zones and summons are suppressed there.',
  ],
  holyAura: [
    'Святая аура',
    'Holy Aura',
    'В радиусе 9 м союзники совершают спасброски с преимуществом, а атаки по ним идут с помехой. Исчадия и нежить при попадании вблизи рискуют ослепнуть (Телосложение).',
    'Allies within 9 m have advantage on saves; attacks against them have disadvantage. A fiend or undead that hits in melee must save (CON) or be blinded.',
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
    'Дальность 45 м. Сфера 18 м рассеивает тьму. 12d6 урона излучением и ослепление на минуту. Телосложение: половина урона без ослепления, повтор в конце хода.',
    'Range 45 m. Dispel darkness in an 18 m sphere. 12d6 radiant and blindness for 1 minute. CON: half, no blindness. Repeat at turn end.',
  ],
  befuddlement: [
    'Помрачение разума',
    'Befuddlement',
    '10d12 психического урона и запрет на заклинания до конца боя, исцеления или высшего восстановления. Интеллект: половина урона без запрета.',
    '10d12 psychic damage and no spellcasting until combat ends, Heal, or Greater Restoration. INT: half damage only.',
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
    'Дальность 45 м. Непрозрачное облако радиусом 6 м дрейфует на 3 м за ход. При появлении, входе или в конце хода: 10d8 огня, Ловкость — половина.',
    'Range 45 m. Opaque 6 m sphere drifts 3 m per turn. On creation, entry or turn end: 10d8 fire, DEX for half.',
  ],
  earthquake: [
    'Землетрясение',
    'Earthquake',
    'Вариант для арены: дальность 45 м. Труднопроходимая местность в радиусе 12 м. При создании области и в начале каждого хода заклинателя толчки сбивают с ног (спасбросок Ловкости) и могут сорвать концентрацию (спасбросок Телосложения).',
    'Arena variant: range 45 m. Difficult terrain in a 12 m radius. On creation and at the start of each of the caster’s turns, tremors can knock creatures prone (DEX save) and break concentration (CON save).',
  ],
  maddeningDarkness: [
    'Сводящая с ума тьма',
    'Maddening Darkness',
    'Непроницаемая тьма радиусом 18 м. В начале хода: 8d8 психического урона, Мудрость — половина.',
    'Impenetrable darkness in an 18 m sphere. Start of turn: 8d8 psychic damage, WIS for half.',
  ],
  horridWilting: [
    'Ужасное иссушение',
    'Horrid Wilting',
    'В кубе со стороной 9 м живые существа получают 12d8 некротического урона, Телосложение — половина. Не действует на нежить и конструктов.',
    'Creatures in a 9 m cube take 12d8 necrotic damage, CON for half. Undead and constructs are unaffected.',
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
