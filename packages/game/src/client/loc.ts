import type { ContentBundle } from '@luprodo/rules';

/** Дополнительные строки локализации ViewModels и превью ввода (поверх базовых паков контента). */
export const GAME_CLIENT_LOC: Record<'ru' | 'en', Record<string, string>> = {
  ru: {
    'ui.field.weather.clear': 'Ясно',
    'ui.field.weather.rain': 'Дождь',
    'ui.field.weather.storm': 'Гроза',
    'ui.field.weather.fog': 'Туман',
    'ui.field.weather.sakura': 'Сакура',
    'ui.field.weather.eclipse': 'Затмение',
    'ui.field.rule.clear': 'Без осадков. Вода остаётся мокрой до осушения.',
    'ui.field.rule.rain': 'В воде и под дождём на земле: огонь ×½, молния ×2. В начале раунда обычный огонь гаснет.',
    'ui.field.rule.storm':
      'На мокрой земле: огонь ×½, молния ×2. На 20 нечётного раунда — метка, чётного — разряд в радиусе 1,5 м.',
    'ui.field.rule.fog':
      'Дальше 9 м — помеха дальним атакам и нельзя обнаружить скрытого. Слепое зрение снимает ограничение в своём радиусе.',
    'ui.field.rule.sakura': 'На 20 живые на цветущей поляне получают до 3 временных ОЗ. Поляны чередуются.',
    'ui.field.rule.eclipse':
      'В тени — некротический урон ×½. В столбе света вместо этого — излучение ×2, даже в полёте.',
    'ui.field.due': 'Р{round} · 20 после ничьих',
    'ui.field.warning': 'Р{round} · 20 после ничьих · {ability} Сл {dc} · {dice} · {type}{half}',
    'ui.field.leave': 'Выйдите за кольцо',
    'ui.field.leaveOrQuench': 'Выйдите за кольцо или охладите печь',
    'ui.field.drain':
      'Бонусное действие: осушить полосу до конца эпизода. Исчезнут сопротивление огню и уязвимость к молнии от воды.',
    'ui.field.relay': 'Бонусное действие: телепорт на отмеченную площадку. Оба входа закроются до следующего раунда.',
    'ui.field.quench': 'Бонусное действие: погасить печь и снять её метку до конца эпизода.',
    'ui.field.hazard': 'Опасность',
    'ui.field.resolved': 'Срабатывает метка «{action}»',
    'ui.field.cancelled': 'Метка «{action}» снята',
    'ui.field.damage': '{base} · {cause} {both}',
    'ui.field.wet': 'Мокрая земля: огонь ×½, молния ×2',
    'ui.field.light': 'Столб света: излучение ×2',
    'ui.field.shadow': 'Тень: некротический урон ×½',
    'ui.field.both': 'Сопротивление и уязвимость: сначала ½ вниз, затем ×2',
    'ui.mod.fog': 'Туман: дальше 9 м',
    'ui.fact.targets': 'Целей',
    'ui.fact.weapon': 'Оружие',
    'ui.log.despawned': '{who} исчезает',
    'ui.log.spawned': '{who} появляется',
    'ui.mod.heavy': 'Тяжёлое оружие',
    'ui.mod.pinned': 'Враг рядом',
    'ui.self.actionSurge': 'Ещё одно действие в этот ход',
    'ui.self.dash': 'Перемещение: {from} м → {to} м',
    'ui.self.dashExplore': '+{m} м к перемещению',
    'ui.self.disengage': 'Без атак по возможности до конца хода',
    'ui.self.dodge': 'Помеха атакам по вам и преимущество спасброскам Лов',
    'ui.self.escapeRestraint': 'Проверка Силы (Атлетика), чтобы освободиться',
    'ui.self.goodberry': 'Создать 10 чудо-ягод',
    'ui.self.hide': 'Скрытность (Сл 15 · {pct}%)',
    'ui.self.sacredWeapon': '+{bonus} к атакам оружием на 10 раундов',
    'ui.self.spiritGuardians': 'Аура 4,5 м · врагов в зоне: {count}',
    'ui.self.steadyAim': 'Преимущество на следующую атаку (скорость 0)',
    'ui.self.turnUndead': 'Эманация 9 м · целей в зоне: {count}',
    'ui.upcast.targets': '+{n} цел.',
    'ui.variant.hp5': '5 хитов',
    'ui.warning.breaksConcentration': 'Прервёт концентрацию: {action}',
  },
  en: {
    'ui.field.weather.clear': 'Clear',
    'ui.field.weather.rain': 'Rain',
    'ui.field.weather.storm': 'Storm',
    'ui.field.weather.fog': 'Fog',
    'ui.field.weather.sakura': 'Blossoms',
    'ui.field.weather.eclipse': 'Eclipse',
    'ui.field.rule.clear': 'No rain. Water stays wet until drained.',
    'ui.field.rule.rain':
      'Grounded in water or rain: fire ×½, lightning ×2. Ordinary fires go out at the start of the round.',
    'ui.field.rule.storm':
      'Wet ground: fire ×½, lightning ×2. At 20, odd rounds mark a strike and even rounds discharge it in a 1.5 m radius.',
    'ui.field.rule.fog':
      'Beyond 9 m, ranged attacks have disadvantage and hidden creatures evade detection. Blindsight negates this within its range.',
    'ui.field.rule.sakura':
      'At 20, living creatures on the blooming ground gain up to 3 temporary HP. Groves alternate.',
    'ui.field.rule.eclipse': 'In shadow: necrotic ×½. In a shaft of light instead: radiant ×2, even in flight.',
    'ui.field.due': 'R{round} · 20 after ties',
    'ui.field.warning': 'R{round} · 20 after ties · {ability} DC {dc} · {dice} · {type}{half}',
    'ui.field.leave': 'Leave the ring',
    'ui.field.leaveOrQuench': 'Leave the ring or quench the furnace',
    'ui.field.drain':
      'Bonus action: drain this lane for the episode. Removes fire resistance and lightning vulnerability from water.',
    'ui.field.relay': 'Bonus action: teleport to the marked pad. Both entrances close until next round.',
    'ui.field.quench': 'Bonus action: shut down the furnace and cancel its mark for the episode.',
    'ui.field.hazard': 'Hazard',
    'ui.field.resolved': '{action} strikes',
    'ui.field.cancelled': '{action} cancelled',
    'ui.field.damage': '{base} · {cause} {both}',
    'ui.field.wet': 'Wet ground: fire ×½, lightning ×2',
    'ui.field.light': 'Shaft of light: radiant ×2',
    'ui.field.shadow': 'Shadow: necrotic ×½',
    'ui.field.both': 'Resistance and vulnerability: halve and round down, then double',
    'ui.mod.fog': 'Fog: beyond 9 m',
    'ui.fact.targets': 'Targets',
    'ui.fact.weapon': 'Weapon',
    'ui.log.despawned': '{who} disappears',
    'ui.log.spawned': '{who} appears',
    'ui.mod.heavy': 'Heavy weapon',
    'ui.mod.pinned': 'Enemy nearby',
    'ui.self.actionSurge': 'Gain one extra action this turn',
    'ui.self.dash': 'Movement: {from} m → {to} m',
    'ui.self.dashExplore': '+{m} m movement',
    'ui.self.disengage': 'No opportunity attacks until end of turn',
    'ui.self.dodge': 'Attacks against you have disadvantage; advantage on DEX saves',
    'ui.self.escapeRestraint': 'Strength (Athletics) check to break free',
    'ui.self.goodberry': 'Create 10 healing berries',
    'ui.self.hide': 'Stealth check (DC 15 · {pct}%)',
    'ui.self.sacredWeapon': '+{bonus} to weapon attacks for 10 rounds',
    'ui.self.spiritGuardians': '4.5 m aura · enemies in range: {count}',
    'ui.self.steadyAim': 'Advantage on next attack (speed becomes 0)',
    'ui.self.turnUndead': '9 m emanation · targets in range: {count}',
    'ui.upcast.targets': '+{n} tgt',
    'ui.variant.hp5': '5 HP',
    'ui.warning.breaksConcentration': 'Breaks concentration: {action}',
  },
};

const augmented = new WeakMap<ContentBundle, ContentBundle>();

/** Чисто дополняет `bundle.loc` клиентскими строками, не мутируя исходный пакет контента. */
export function withGameClientLoc(bundle: ContentBundle): ContentBundle {
  const cached = augmented.get(bundle);
  if (cached) return cached;
  const next: ContentBundle = {
    ...bundle,
    loc: {
      ru: { ...GAME_CLIENT_LOC.ru, ...bundle.loc.ru },
      en: { ...GAME_CLIENT_LOC.en, ...bundle.loc.en },
    },
  };
  augmented.set(bundle, next);
  return next;
}
