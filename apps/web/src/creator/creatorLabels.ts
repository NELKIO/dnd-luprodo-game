import { healingFormula, type MagicItem } from '@luprodo/game';
import type { Translate } from '@luprodo/ui';
import { appContent } from '../content';
import { featKey } from './draftOps';

export function featureName(t: Translate, id: string) {
  const styleKey = `ui.creator.style.${id}`;
  const content = appContent();
  const key = content.features[featKey(id) ?? id]?.name ?? content.actions[id]?.name ?? content.reactions[id]?.name;
  return t.has(styleKey) ? t(styleKey) : key ? t(key) : id;
}
export function spellName(t: Translate, id: string) {
  const content = appContent();
  const key = content.actions[id]?.name ?? content.reactions[id]?.name;
  return key ? t(key) : id;
}
export function itemName(t: Translate, id: string | undefined) {
  if (!id) return '';
  const it = appContent().items[id];
  return it ? t(it.name) : id;
}

const labels = {
  studio: ['Создание героя', 'Create hero'],
  menu: ['В главное меню', 'Main menu'],
  heroes: ['Герои', 'Heroes'],
  origin: ['Истоки', 'Origins'],
  class: ['Класс и путь', 'Class & path'],
  abilities: ['Характеристики', 'Abilities'],
  skills: ['Магия и черты', 'Magic & feats'],
  equipment: ['Снаряжение и реликвии', 'Gear & relics'],
  appearance: ['Внешность', 'Appearance'],
  tabletop: ['Настольный лист', 'Tabletop sheet'],
  advisor: ['Советник', 'Advisor'],
  tools: ['Обмен', 'Share'],
  level: ['Повысить', 'Level up'],
  dc: ['СЛ магии', 'Spell DC'],
  left: ['Повернуть влево', 'Rotate left'],
  right: ['Повернуть вправо', 'Rotate right'],
  selected: ['Надето', 'Equipped'],
  seek: ['Найти реликвию', 'Find a relic'],
  lockedFeats: ['Первая черта откроется на 4-м уровне.', 'Your first feat unlocks at level 4.'],
  noResults: ['Нет подходящих реликвий', 'No matching relics'],
  forge: ['Кузница реликвий', 'Relic forge'],
  attuned: ['Настроенные реликвии', 'Attuned relics'],
  attunement: ['Настройка', 'Attunement'],
  attunementLimit: [
    'Заняты все три слота настройки. Снимите одну реликвию.',
    'All three attunement slots are full. Remove one relic.',
  ],
  conflict: ['Выберите одно усиление каждого типа.', 'Choose one enhancement per type.'],
  invalid: ['Неизвестная реликвия', 'Unknown relic'],
  dormant: ['Неактивно: проверьте снаряжение', 'Inactive: check your equipment'],
  use: ['Использовать заряд', 'Use charge'],
  refill: ['Вернуть заряд', 'Restore charge'],
  charges: ['Заряды', 'Charges'],
  empty: ['Добавьте реликвии в разделе «Снаряжение».', 'Add relics under Equipment.'],
  common: ['Обычный', 'Common'],
  uncommon: ['Необычный', 'Uncommon'],
  rare: ['Редкий', 'Rare'],
  veryRare: ['Очень редкий', 'Very rare'],
  legendary: ['Легендарный', 'Legendary'],
  share: ['Поделиться кодом билда', 'Share build code'],
  link: ['Скопировать ссылку', 'Copy link'],
  copied: ['Скопировано в буфер обмена', 'Copied to clipboard'],
  importCode: ['Импортировать по коду', 'Import by code'],
  imported: ['Герой импортирован', 'Hero imported'],
  paste: [
    'Вставьте код LUPRODO1: или ссылку. Герой откроется как новая копия.',
    'Paste a LUPRODO1: code or link. The hero opens as a new copy.',
  ],
  copyManually: ['Скопируйте выделенный текст', 'Copy the selected text'],
  invalidCode: [
    'Код повреждён или содержит недопустимый билд. Скопируйте его целиком.',
    'Damaged code or invalid build. Copy the complete code.',
  ],
  version: ['Эта версия кода не поддерживается.', 'Unsupported build code version.'],
  publicNotes: ['Заметки к билду · входят в код', 'Build notes · included in code'],
  privateNotes: [
    'Заметки сессии, кошелёк и инвентарь не входят в код.',
    'Session notes, coins and inventory stay private.',
  ],
  silver: ['СМ', 'SP'],
  copper: ['ММ', 'CP'],
  spellMastery: ['Мастерство заклинаний', 'Spell Mastery'],
  missingNinth: [
    'Есть ячейка IX круга, но нет подготовленного заклинания этого круга.',
    'You have a circle IX slot but no prepared spell of that circle.',
  ],
  masteryHint: [
    'Выберите из книги по одному заклинанию I и II круга со временем накладывания «Действие». Они всегда подготовлены и не требуют ячейки на базовом круге.',
    'Choose one action spell each of circles I and II from your book. Both are always prepared and cost no slot at their base circle.',
  ],
  prepare: ['Подготовка после долгого отдыха', 'Long rest preparation'],
  done: ['Завершить подготовку', 'Finish preparation'],
  swapHint: [
    'Снимите отметку, чтобы освободить место. Постоянные заклинания сохранятся.',
    'Uncheck a spell to free a pick. Always-prepared spells stay available.',
  ],
  cancel: ['Отмена', 'Cancel'],
  weapon: ['Оружие', 'Weapon'],
  armor: ['Доспех', 'Armor'],
  shield: ['Щит', 'Shield'],
  wand: ['Жезл боевого мага', 'Wand of the War Mage'],
  melee: ['Атаки и урон оружием в ближнем бою', 'Melee weapon attacks and damage'],
  protect: ['+1 КД и ко всем спасброскам', '+1 AC and all saving throws'],
  healing: ['ОЗ', 'HP'],
  missile: ['Волшебная стрела · 3 × (1d4 + 1)', 'Magic Missile · 3 × (1d4 + 1)'],
} as const;
export const creatorLabel = (t: Translate, key: keyof typeof labels) => labels[key][t.lang === 'ru' ? 0 : 1];

// Both languages live here rather than in the global game dictionary.
const names: Record<string, [string, string, string, string]> = {
  flameTongue: ['Огненный клинок', 'Flame Tongue', '+2d6 огнём в ближнем бою', '+2d6 fire on melee weapon hits'],
  frostBrand: [
    'Морозная клеймора',
    'Frost Brand',
    '+1d6 холодом в ближнем бою · сопротивление огню',
    '+1d6 cold on melee weapon hits · fire resistance',
  ],
  starArcBow: [
    'Лук Звёздной Дуги',
    'Star Arc Bow',
    'Лук: +2 к атакам и урону, +1d8 излучением',
    'Bow: +2 to attacks and damage, +1d8 radiant',
  ],
  cloakOfProtection: ['Плащ защиты', 'Cloak of Protection', '', ''],
  ringOfProtection: ['Кольцо защиты', 'Ring of Protection', '', ''],
  amuletOfHealth: ['Амулет здоровья', 'Amulet of Health', 'ТЕЛ не ниже 19', 'CON at least 19'],
  bracersOfDefense: [
    'Наручи защиты',
    'Bracers of Defense',
    '+2 КД без доспеха и щита',
    '+2 AC without armor or shield',
  ],
  bootsOfSpeed: ['Сапоги скорости', 'Boots of Speed', 'Скорость ×2 · активны в бою', 'Speed ×2 · active in combat'],
  wingedBoots: ['Крылатые сапоги', 'Winged Boots', 'Полёт со скоростью ходьбы', 'Fly at walking speed'],
  beltOfHillGiantStrength: [
    'Пояс силы холмового великана',
    'Belt of Hill Giant Strength',
    'СИЛ не ниже 21',
    'STR at least 21',
  ],
  academyGrimoire: [
    'Гримуар Академии',
    'Academy Grimoire',
    '+1 к СЛ и атакам заклинаниями',
    '+1 to spell save DC and spell attacks',
  ],
  wandOfMagicMissiles: ['Жезл магических стрел', 'Wand of Magic Missiles', '', ''],
  ringOfSpellStoring: [
    'Кольцо хранения заклинаний',
    'Ring of Spell Storing',
    'В бою: 5 × Волшебная стрела · пополнение вручную',
    'Battle: 5 × Magic Missile · refill manually',
  ],
  pearlOfPower: [
    'Жемчужина силы',
    'Pearl of Power',
    'Вернуть старшую потраченную ячейку до III круга',
    'Recover highest spent slot up to circle III',
  ],
  potionOfHealing: ['Зелье лечения', 'Potion of Healing', '', ''],
  potionOfGreaterHealing: ['Большое зелье лечения', 'Potion of Greater Healing', '', ''],
  potionOfSuperiorHealing: ['Превосходное зелье лечения', 'Potion of Superior Healing', '', ''],
  potionOfSupremeHealing: ['Высшее зелье лечения', 'Potion of Supreme Healing', '', ''],
  spellScroll: ['Свиток заклинания', 'Spell Scroll', '', ''],
};
export function relicLabel(t: Translate, item: MagicItem) {
  const { family, armor, spellAttack, strike, healing, protection } = item;
  if ((family === 'shield' || family === 'armor') && armor)
    return { name: `${creatorLabel(t, family)} +${armor}`, effect: `+${armor} ${t('ui.creator.stat.ac')}` };
  if (family === 'wand')
    return {
      name: `${creatorLabel(t, family)} +${spellAttack}`,
      effect: `+${spellAttack} ${t('ui.creator.spellAttack')}`,
    };
  if (family === 'weapon' && strike?.bonus)
    return {
      name: `${creatorLabel(t, family)} +${strike.bonus}`,
      effect: `+${strike.bonus} · ${creatorLabel(t, 'melee')}`,
    };
  const entry = names[item.id];
  const ru = t.lang === 'ru';
  const effect = healing
    ? `${healingFormula(healing)} ${creatorLabel(t, 'healing')}`
    : protection
      ? creatorLabel(t, 'protect')
      : entry?.[ru ? 2 : 3] || creatorLabel(t, 'missile');
  return { name: entry?.[ru ? 0 : 1] ?? item.id, effect };
}
