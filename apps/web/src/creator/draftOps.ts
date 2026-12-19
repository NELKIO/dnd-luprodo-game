/**
 * Чистые операции над черновиком персонажа для редактора: каждая возвращает новый черновик, по возможности
 * валидный (`validateCharacterDraft`). Пределы выбора — из `getCreatorCatalog(content).levelsByClass`.
 */
import {
  type AbilityMethod,
  type BackgroundBonusMode,
  type BattleArchetypeId,
  type CharacterDraft,
  createArchetypeDraft,
  createDefaultDraft,
  getCreatorCatalog,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  pointBuySpent,
  STANDARD_ARRAY,
} from '@luprodo/game';
import type { Ability, ContentBundle, ItemDef, Skill } from '@luprodo/rules';
import { ABILITY_KEYS } from '../content';

export type CreatorCatalog = ReturnType<typeof getCreatorCatalog>;
export type LevelOptions = NonNullable<CreatorCatalog['levelsByClass'][string]>[number];
export type EquipSlot = 'body' | 'mainHand' | 'offHand' | 'ranged';
export const EQUIP_SLOTS: readonly EquipSlot[] = ['body', 'mainHand', 'offHand', 'ranged'];
export const MAX_POTIONS = 5;
export const MAX_LEVEL = 5;

const catalogs = new WeakMap<ContentBundle, CreatorCatalog>();
export function catalogOf(content: ContentBundle): CreatorCatalog {
  let c = catalogs.get(content);
  if (!c) {
    c = getCreatorCatalog(content);
    catalogs.set(content, c);
  }
  return c;
}

const unique = <T>(list: readonly T[]) => [...new Set(list)];

export function levelOptions(content: ContentBundle, d: Pick<CharacterDraft, 'classId' | 'level'>) {
  return catalogOf(content).levelsByClass[d.classId]?.[d.level];
}

/** Уникальный slug для нового персонажа ростера. */
export function newDraftId(now = Date.now(), rnd = Math.random()): string {
  return `hero-${now.toString(36)}${Math.floor(rnd * 1296)
    .toString(36)
    .padStart(2, '0')}`.slice(0, 40);
}

export function newDraft(content: ContentBundle, name: string, classId?: string): CharacterDraft {
  const cls = classId ?? catalogOf(content).classes[0]?.id ?? 'fighter';
  return createDefaultDraft(cls, content, { id: newDraftId(), name, level: 3 });
}

export function archetypeDraft(id: BattleArchetypeId, content: ContentBundle, name?: string): CharacterDraft {
  const d = createArchetypeDraft(id, content);
  return name ? { ...d, name } : d;
}

// ——— Происхождение ———

export function bonusMode(d: CharacterDraft): BackgroundBonusMode {
  return Object.values(d.backgroundBonuses).some((n) => n === 2) ? '2-1' : '1-1-1';
}

/** Бонусы предыстории: +2/+1 ставит больший бонус на основную характеристику класса, если она есть в предыстории. */
export function defaultBonuses(
  content: ContentBundle,
  classId: string,
  backgroundId: string,
  mode: BackgroundBonusMode,
): CharacterDraft['backgroundBonuses'] {
  const bg = content.backgrounds[backgroundId];
  if (!bg) return {};
  if (mode === '1-1-1') return Object.fromEntries(bg.abilities.map((a) => [a, 1]));
  const primary = content.classes[classId]?.primary ?? [];
  const order = [...bg.abilities].sort((a, b) => rank(primary, a) - rank(primary, b));
  const [major, minor] = order;
  return major && minor ? { [major]: 2, [minor]: 1 } : {};
}
const rank = (primary: readonly Ability[], a: Ability) => {
  const i = primary.indexOf(a);
  return i < 0 ? 10 + ABILITY_KEYS.indexOf(a) : i;
};

export function setBonusMode(content: ContentBundle, d: CharacterDraft, mode: BackgroundBonusMode): CharacterDraft {
  if (bonusMode(d) === mode) return d;
  return { ...d, backgroundBonuses: defaultBonuses(content, d.classId, d.backgroundId, mode) };
}

/** +2 или +1 на характеристику в режиме +2/+1: при совпадении с другим бонусом бонусы меняются местами. */
export function setBonus(d: CharacterDraft, ability: Ability, amount: 1 | 2): CharacterDraft {
  const cur = d.backgroundBonuses;
  const holder = (n: number) => (Object.keys(cur) as Ability[]).find((a) => cur[a] === n);
  let major = holder(2);
  let minor = holder(1);
  if (amount === 2) {
    if (minor === ability) minor = major;
    major = ability;
  } else {
    if (major === ability) major = minor;
    minor = ability;
  }
  const next: CharacterDraft['backgroundBonuses'] = {};
  if (major) next[major] = 2;
  if (minor && minor !== major) next[minor] = 1;
  return { ...d, backgroundBonuses: next };
}

/** Навыки: обязательные навыки предыстории + выбор класса; `fill` добирает недостающие по списку класса. */
export function normalizeSkills(content: ContentBundle, d: CharacterDraft, fill: boolean): Skill[] {
  const bg = content.backgrounds[d.backgroundId];
  const opts = levelOptions(content, d);
  if (!bg || !opts) return d.skills;
  const required = bg.skills as Skill[];
  const chosen = unique(d.skills.filter((s) => !required.includes(s) && opts.skills.includes(s))).slice(
    0,
    opts.skillCount,
  );
  if (fill)
    for (const s of opts.skills) {
      if (chosen.length >= opts.skillCount) break;
      if (!required.includes(s) && !chosen.includes(s)) chosen.push(s);
    }
  return [...required, ...chosen];
}

export function setSpecies(d: CharacterDraft, speciesId: string): CharacterDraft {
  return { ...d, speciesId };
}

export function setBackground(content: ContentBundle, d: CharacterDraft, backgroundId: string): CharacterDraft {
  if (!content.backgrounds[backgroundId] || d.backgroundId === backgroundId) return d;
  const next = {
    ...d,
    backgroundId,
    backgroundBonuses: defaultBonuses(content, d.classId, backgroundId, bonusMode(d)),
  };
  return { ...next, skills: normalizeSkills(content, next, true) };
}

// ——— Класс и уровень ———

/** Новый класс: стартовый набор класса (снаряжение, заклинания, приёмы), но имя, id, происхождение и внешность — свои. */
export function setClass(content: ContentBundle, d: CharacterDraft, classId: string): CharacterDraft {
  if (d.classId === classId || !content.classes[classId]) return d;
  const base = createDefaultDraft(classId, content, { id: d.id, name: d.name || 'Hero', level: d.level });
  const next: CharacterDraft = {
    ...base,
    id: d.id,
    name: d.name,
    speciesId: d.speciesId,
    backgroundId: d.backgroundId,
    backgroundBonuses: defaultBonuses(content, classId, d.backgroundId, bonusMode(d)),
    appearance: { ...d.appearance },
    consumables: [...d.consumables],
  };
  return { ...next, skills: normalizeSkills(content, next, true) };
}

export function setLevel(content: ContentBundle, d: CharacterDraft, level: number): CharacterDraft {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.trunc(level)));
  const cls = content.classes[d.classId];
  if (!cls || lv === d.level) return d;
  const subs = catalogOf(content).subclassesByClass[d.classId] ?? [];
  let subclassId: string | undefined;
  if (lv >= cls.subclassLevel) subclassId = subs.some((s) => s.id === d.subclassId) ? d.subclassId : subs[0]?.id;
  const { subclassId: _drop, ...rest } = d;
  void _drop;
  const next: CharacterDraft = { ...rest, level: lv, ...(subclassId ? { subclassId } : {}) };
  const opts = levelOptions(content, next);
  if (!opts) return next;
  return {
    ...next,
    skills: normalizeSkills(content, next, true),
    weaponMasteries: d.weaponMasteries.filter((m) => opts.masteries.includes(m)).slice(0, opts.masteryLimit),
    cantrips: d.cantrips.filter((c) => opts.cantrips.includes(c)).slice(0, opts.cantripLimit),
    spells: d.spells.filter((s) => opts.spells.includes(s)).slice(0, opts.spellLimit),
  };
}

export function setSubclass(content: ContentBundle, d: CharacterDraft, subclassId: string): CharacterDraft {
  const sub = content.subclasses[subclassId];
  const cls = content.classes[d.classId];
  if (!sub || !cls || sub.classId !== d.classId || d.level < cls.subclassLevel) return d;
  return { ...d, subclassId };
}

// ——— Характеристики ———

export function setAbilityMethod(d: CharacterDraft, method: AbilityMethod): CharacterDraft {
  if (d.abilityMethod === method) return d;
  if (method === 'pointBuy') {
    // Стандартный набор стоит ровно 27 очков — значения переносятся как есть.
    const base = pointBuySpent(d.baseAbilities).valid ? { ...d.baseAbilities } : allEights();
    return { ...d, abilityMethod: method, baseAbilities: base };
  }
  // Стандартный набор: значения раздаются в порядке текущих оценок.
  const order = [...ABILITY_KEYS].sort((a, b) => d.baseAbilities[b] - d.baseAbilities[a]);
  const base = { ...d.baseAbilities };
  order.forEach((a, i) => {
    base[a] = STANDARD_ARRAY[i] ?? 8;
  });
  return { ...d, abilityMethod: method, baseAbilities: base };
}

const allEights = (): Record<Ability, number> => ({ str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 });

/** Можно ли сдвинуть базовое значение на `delta` (покупка очками — бюджет и диапазон 8–15; набор — обмен). */
export function canStepAbility(d: CharacterDraft, a: Ability, delta: 1 | -1): boolean {
  const v = d.baseAbilities[a];
  if (d.abilityMethod === 'standardArray') {
    const i = STANDARD_ARRAY.indexOf(v as (typeof STANDARD_ARRAY)[number]);
    return i >= 0 && i - delta >= 0 && i - delta < STANDARD_ARRAY.length;
  }
  const n = v + delta;
  if (n < 8 || n > 15) return false;
  const spent = pointBuySpent(d.baseAbilities).spent - (POINT_BUY_COSTS[v] ?? 0) + (POINT_BUY_COSTS[n] ?? 0);
  return spent <= POINT_BUY_BUDGET;
}

export function stepAbility(d: CharacterDraft, a: Ability, delta: 1 | -1): CharacterDraft {
  if (!canStepAbility(d, a, delta)) return d;
  const base = { ...d.baseAbilities };
  const v = base[a];
  if (d.abilityMethod === 'standardArray') {
    const i = STANDARD_ARRAY.indexOf(v as (typeof STANDARD_ARRAY)[number]);
    const target = STANDARD_ARRAY[i - delta];
    if (target === undefined) return d;
    const holder = ABILITY_KEYS.find((k) => k !== a && base[k] === target);
    if (holder) base[holder] = v;
    base[a] = target;
  } else base[a] = v + delta;
  return { ...d, baseAbilities: base };
}

// ——— Навыки и магия ———

/** Добавить или убрать значение из списка с лимитом; при полном списке добавление не происходит. */
export function toggleLimited<T>(list: readonly T[], value: T, limit: number): T[] {
  if (list.includes(value)) return list.filter((v) => v !== value);
  return list.length >= limit ? [...list] : [...list, value];
}

export function toggleSkill(content: ContentBundle, d: CharacterDraft, s: Skill): CharacterDraft {
  const bg = content.backgrounds[d.backgroundId];
  const opts = levelOptions(content, d);
  if (!bg || !opts || (bg.skills as string[]).includes(s) || !opts.skills.includes(s)) return d;
  const chosen = d.skills.filter((x) => !(bg.skills as string[]).includes(x));
  const next = toggleLimited(chosen, s, opts.skillCount);
  return { ...d, skills: [...(bg.skills as Skill[]), ...next] };
}

export function skillsRemaining(content: ContentBundle, d: CharacterDraft): number {
  const bg = content.backgrounds[d.backgroundId];
  const opts = levelOptions(content, d);
  if (!bg || !opts) return 0;
  const chosen = d.skills.filter((x) => !(bg.skills as string[]).includes(x)).length;
  return opts.skillCount - chosen;
}

// ——— Снаряжение ———

/** То же правило, что у валидатора: слот предмета, доспехи и щит — по владению, оружие — по категории/виду/id. */
export function equipmentAllowed(slot: EquipSlot, item: ItemDef, opts: LevelOptions): boolean {
  if (!item.slots?.includes(slot)) return false;
  if (slot === 'body') return !!item.armor && opts.armor.includes(item.armor.category);
  if (slot === 'offHand' && item.shield) return opts.armor.includes('shield');
  const w = item.weapon;
  return !!w && [w.category, w.kind, item.id].some((p) => opts.weapons.includes(p));
}

export function equipmentOptions(content: ContentBundle, d: CharacterDraft, slot: EquipSlot): ItemDef[] {
  const opts = levelOptions(content, d);
  if (!opts) return [];
  return Object.values(content.items).filter((i) => equipmentAllowed(slot, i, opts));
}

export const isTwoHanded = (content: ContentBundle, id: string | undefined) =>
  !!id && !!content.items[id]?.weapon?.properties.includes('twoHanded');

export function setEquipment(
  content: ContentBundle,
  d: CharacterDraft,
  slot: EquipSlot,
  id: string | undefined,
): CharacterDraft {
  const equipment = { ...d.equipment };
  if (id) equipment[slot] = id;
  else delete equipment[slot];
  if (slot === 'mainHand' && isTwoHanded(content, id)) delete equipment.offHand;
  return { ...d, equipment };
}

export function potionId(content: ContentBundle): string | undefined {
  return catalogOf(content).consumables[0]?.id;
}

export function potionCount(content: ContentBundle, d: CharacterDraft): number {
  const id = potionId(content);
  return d.consumables.filter((c) => c === id).length;
}

export function setPotions(content: ContentBundle, d: CharacterDraft, n: number): CharacterDraft {
  const id = potionId(content);
  if (!id) return d;
  const count = Math.max(0, Math.min(MAX_POTIONS, Math.trunc(n)));
  return { ...d, consumables: [...d.consumables.filter((c) => c !== id), ...Array<string>(count).fill(id)] };
}
