import type { ContentBundle } from '@luprodo/rules';

/** Дополнительные строки локализации ViewModels и превью ввода (поверх базовых паков контента). */
export const GAME_CLIENT_LOC: Record<'ru' | 'en', Record<string, string>> = {
  ru: {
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
