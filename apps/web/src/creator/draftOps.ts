/**
 * Чистые операции над черновиком персонажа для редактора: каждая возвращает новый черновик, по возможности
 * валидный (`validateCharacterDraft`). Пределы выбора — из `getCreatorCatalog(content).levelsByClass`.
 */
import {
  type AbilityMethod,
  type BackgroundBonusMode,
  type BattleArchetypeId,
  type CharacterDraft,
  levelOptions as computeLevelOptions,
  createArchetypeDraft,
  createDefaultDraft,
  getCreatorCatalog,
  inferOutfitStyle,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  pointBuySpent,
  STANDARD_ARRAY,
} from '@luprodo/game';
import type { Ability, ContentBundle, ItemDef, Skill } from '@luprodo/rules';
import { ABILITY_KEYS } from '../content';

const CLASS_PORTRAIT_DEFAULT: Record<string, string> = {
  fighter: 'arch-fighter',
  paladin: 'arch-paladin',
  wizard: 'arch-wizard',
  rogue: 'arch-rogue',
  cleric: 'arch-cleric',
  ranger: 'arch-ranger',
  barbarian: 'arch-barbarian',
  bard: 'arch-bard',
  druid: 'arch-druid',
  monk: 'arch-monk',
  sorcerer: 'arch-sorcerer',
  warlock: 'arch-warlock',
};

const PORTRAIT_BY_CLASS_SPECIES: Record<string, Partial<Record<string, string>>> = {
  fighter: {
    human: 'kairen-irsan',
    elf: 'siren-infinite',
    dwarf: 'corvin-gast',
    halfling: 'tamir-vale',
    tiefling: 'ilvera-tess',
    gnome: 'pim-okar',
  },
  paladin: {
    human: 'amy-crimson',
    elf: 'kairen-irsan',
    dwarf: 'horven-dol',
    halfling: 'tamir-vale',
    tiefling: 'ilvera-tess',
    gnome: 'pim-okar',
  },
  wizard: {
    human: 'siren-infinite',
    elf: 'sienna-archmage',
    dwarf: 'horven-dol',
    halfling: 'lissa-magpie',
    tiefling: 'corvin-gast',
    gnome: 'pim-okar',
  },
  rogue: {
    human: 'ilvera-tess',
    elf: 'lissa-magpie',
    dwarf: 'corvin-gast',
    halfling: 'pim-okar',
    tiefling: 'ilvera-tess',
    gnome: 'tamir-vale',
  },
  cleric: {
    human: 'tamir-vale',
    elf: 'sienna-archmage',
    dwarf: 'horven-dol',
    halfling: 'pim-okar',
    tiefling: 'amy-crimson',
    gnome: 'lissa-magpie',
  },
  ranger: {
    human: 'eugene-reincarnated',
    elf: 'lissa-magpie',
    dwarf: 'corvin-gast',
    halfling: 'tamir-vale',
    tiefling: 'ilvera-tess',
    gnome: 'pim-okar',
  },
  barbarian: {
    human: 'horven-dol',
    elf: 'eugene-reincarnated',
    dwarf: 'horven-dol',
    halfling: 'corvin-gast',
    tiefling: 'ilvera-tess',
    gnome: 'pim-okar',
  },
  bard: {
    human: 'lissa-magpie',
    elf: 'lissa-magpie',
    dwarf: 'tamir-vale',
    halfling: 'pim-okar',
    tiefling: 'amy-crimson',
    gnome: 'pim-okar',
  },
  druid: {
    human: 'eugene-reincarnated',
    elf: 'sienna-archmage',
    dwarf: 'horven-dol',
    halfling: 'tamir-vale',
    tiefling: 'sienna-archmage',
    gnome: 'pim-okar',
  },
  monk: {
    human: 'corvin-gast',
    elf: 'eugene-reincarnated',
    dwarf: 'corvin-gast',
    halfling: 'tamir-vale',
    tiefling: 'ilvera-tess',
    gnome: 'pim-okar',
  },
  sorcerer: {
    human: 'siren-infinite',
    elf: 'sienna-archmage',
    dwarf: 'horven-dol',
    halfling: 'lissa-magpie',
    tiefling: 'siren-infinite',
    gnome: 'pim-okar',
  },
  warlock: {
    human: 'sienna-archmage',
    elf: 'sienna-archmage',
    dwarf: 'corvin-gast',
    halfling: 'lissa-magpie',
    tiefling: 'ilvera-tess',
    gnome: 'pim-okar',
  },
};

/** Подбирает портрет под пару (класс, вид) из реальных рисованных ключей `PORTRAIT_IDS`. */
export function suggestedPortrait(classId: string, speciesId?: string): string {
  return (
    (speciesId ? PORTRAIT_BY_CLASS_SPECIES[classId]?.[speciesId] : undefined) ??
    CLASS_PORTRAIT_DEFAULT[classId] ??
    'kairen-irsan'
  );
}

export function previewAppearance(
  draft: Pick<CharacterDraft, 'appearance' | 'speciesId' | 'classId'> & {
    equipment: Pick<CharacterDraft['equipment'], 'body'>;
  },
  content: ContentBundle,
): CharacterDraft['appearance'] {
  return {
    ...draft.appearance,
    speciesId: draft.speciesId,
    outfitStyle: inferOutfitStyle({
      bodyItemId: draft.equipment.body,
      classId: draft.classId,
      content,
    }),
  };
}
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

export function levelOptions(
  content: ContentBundle,
  d: Pick<CharacterDraft, 'classId' | 'level' | 'subclassId' | 'divineOrderId'>,
) {
  if (d.divineOrderId) {
    const cls = content.classes[d.classId];
    if (cls) return computeLevelOptions(content, cls, d.level, d.subclassId, d.divineOrderId);
  }
  const cat = catalogOf(content);
  if (d.subclassId && content.subclasses[d.subclassId]?.classId === d.classId) {
    const subOpts = cat.levelsBySubclass[d.subclassId]?.[d.level];
    if (subOpts) return subOpts;
  }
  return cat.levelsByClass[d.classId]?.[d.level];
}

/** Уникальный slug для нового персонажа ростера. */
export function newDraftId(now = Date.now(), rnd = Math.random()): string {
  return `hero-${now.toString(36)}${Math.floor(rnd * 1296)
    .toString(36)
    .padStart(2, '0')}`.slice(0, 40);
}

export function newDraft(content: ContentBundle, name: string, classId?: string): CharacterDraft {
  const cls = classId ?? catalogOf(content).classes[0]?.id ?? 'fighter';
  const d = reconcileTraining(content, createDefaultDraft(cls, content, { id: newDraftId(), name, level: 3 }));
  return { ...d, appearance: { ...d.appearance, portraitId: suggestedPortrait(d.classId, d.speciesId) } };
}

export function archetypeDraft(id: BattleArchetypeId, content: ContentBundle, name?: string): CharacterDraft {
  const d = reconcileTraining(content, createArchetypeDraft(id, content));
  const portraitId = d.appearance.portraitId || suggestedPortrait(d.classId, d.speciesId);
  return { ...d, ...(name ? { name } : {}), appearance: { ...d.appearance, portraitId } };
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

export function setSpecies(d: CharacterDraft, speciesId: string, opts?: { keepPortrait?: boolean }): CharacterDraft {
  const portraitId = opts?.keepPortrait ? d.appearance.portraitId : suggestedPortrait(d.classId, speciesId);
  return { ...d, speciesId, appearance: { ...d.appearance, speciesId, portraitId } };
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

export function canBoost(d: CharacterDraft, a: Ability, amount: 1 | 2) {
  return d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0) + amount <= 20;
}

/** Older drafts may rely on the builder's implicit +2 to the primary ability. */
export function asiTargets(content: ContentBundle, d: CharacterDraft): Ability[] {
  if (d.featId !== 'asi') return [];
  const chosen = Object.keys(d.asiBonuses ?? {}) as Ability[];
  if (chosen.length) return chosen;
  return [content.classes[d.classId]?.primary[0] ?? 'str'];
}

export function setAsi(d: CharacterDraft, first: Ability, second?: Ability): CharacterDraft {
  if (d.level < 4 || d.featId !== 'asi' || !canBoost(d, first, second ? 1 : 2)) return d;
  if (second && (first === second || !canBoost(d, second, 1))) return d;
  return { ...d, asiBonuses: second ? { [first]: 1, [second]: 1 } : { [first]: 2 } };
}

/** Preserve unlocked choices on level changes; never carry a stale optional field into a save. */
function reconcileTraining(content: ContentBundle, d: CharacterDraft): CharacterDraft {
  const opts = levelOptions(content, d);
  if (!opts) return d;
  const next = { ...d };
  delete next.fightingStyleId;
  delete next.divineOrderId;
  delete next.featId;
  delete next.asiBonuses;
  const style =
    d.fightingStyleId && opts.fightingStyles.includes(d.fightingStyleId) ? d.fightingStyleId : opts.fightingStyles[0];
  if (style) next.fightingStyleId = style;
  const divineOrder =
    d.divineOrderId && opts.divineOrders.includes(d.divineOrderId) ? d.divineOrderId : opts.divineOrders[0];
  if (divineOrder) next.divineOrderId = divineOrder;
  const feat = d.featId && opts.feats.includes(d.featId) ? d.featId : opts.feats[0];
  if (d.level < 4 || !feat) return next;
  next.featId = feat;
  if (feat !== 'asi') return next;
  const [first, second] = asiTargets(content, d);
  if (first) {
    const chosen = setAsi(next, first, second);
    if (chosen.asiBonuses) return chosen;
  }
  const order = unique([...(content.classes[d.classId]?.primary ?? []), ...ABILITY_KEYS]);
  const major = order.find((a) => canBoost(d, a, 2));
  if (major) return setAsi(next, major);
  const [a, b] = order.filter((key) => canBoost(d, key, 1));
  return a && b ? setAsi(next, a, b) : next;
}

export function setFightingStyle(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.fightingStyles.includes(id) ? { ...d, fightingStyleId: id } : d;
}

export function setDivineOrder(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  if (!levelOptions(content, d)?.divineOrders.includes(id)) return d;
  const next: CharacterDraft = { ...d, divineOrderId: id };
  const opts = levelOptions(content, next);
  if (!opts) return next;
  const equipment = { ...next.equipment };
  for (const slot of EQUIP_SLOTS) {
    const itemId = equipment[slot];
    const item = itemId ? content.items[itemId] : undefined;
    if (itemId && (!item || !equipmentAllowed(slot, item, opts))) {
      delete equipment[slot];
      if (slot === 'body') {
        const fallbackBody = Object.values(content.items)
          .filter((i) => equipmentAllowed('body', i, opts))
          .sort((a, b) => (b.armor?.base ?? 0) - (a.armor?.base ?? 0) || a.id.localeCompare(b.id))[0];
        if (fallbackBody) equipment.body = fallbackBody.id;
      }
    }
  }
  const cantrips = next.cantrips.filter((c) => opts.cantrips.includes(c)).slice(0, opts.cantripLimit);
  for (const c of opts.cantrips) {
    if (cantrips.length >= opts.cantripLimit) break;
    if (!cantrips.includes(c)) cantrips.push(c);
  }
  return {
    ...next,
    equipment,
    cantrips,
    appearance: previewAppearance({ ...next, equipment }, content),
  };
}

export function setFeat(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  if (d.level < 4 || !levelOptions(content, d)?.feats.includes(id)) return d;
  return reconcileTraining(content, { ...d, featId: id });
}

/** Новый класс: стартовый набор класса (снаряжение, заклинания, приёмы), но имя, id, происхождение и внешность — свои. */
export function setClass(
  content: ContentBundle,
  d: CharacterDraft,
  classId: string,
  opts?: { keepPortrait?: boolean },
): CharacterDraft {
  if (d.classId === classId || !content.classes[classId]) return d;
  const base = createDefaultDraft(classId, content, { id: d.id, name: d.name || 'Hero', level: d.level });
  const portraitId = opts?.keepPortrait ? d.appearance.portraitId : suggestedPortrait(classId, d.speciesId);
  const next: CharacterDraft = {
    ...base,
    id: d.id,
    name: d.name,
    speciesId: d.speciesId,
    backgroundId: d.backgroundId,
    backgroundBonuses: defaultBonuses(content, classId, d.backgroundId, bonusMode(d)),
    ...(d.featId ? { featId: d.featId } : {}),
    appearance: previewAppearance(
      { ...base, speciesId: d.speciesId, appearance: { ...d.appearance, portraitId } },
      content,
    ),
    consumables: [...d.consumables],
  };
  return reconcileTraining(content, { ...next, skills: normalizeSkills(content, next, true) });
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
  return reconcileTraining(content, {
    ...next,
    skills: normalizeSkills(content, next, true),
    weaponMasteries: d.weaponMasteries.filter((m) => opts.masteries.includes(m)).slice(0, opts.masteryLimit),
    cantrips: d.cantrips.filter((c) => opts.cantrips.includes(c)).slice(0, opts.cantripLimit),
    spells: d.spells.filter((s) => opts.spells.includes(s)).slice(0, opts.spellLimit),
  });
}

export function setSubclass(content: ContentBundle, d: CharacterDraft, subclassId: string): CharacterDraft {
  const sub = content.subclasses[subclassId];
  const cls = content.classes[d.classId];
  if (!sub || !cls || sub.classId !== d.classId || d.level < cls.subclassLevel) return d;
  const next: CharacterDraft = { ...d, subclassId };
  const opts = levelOptions(content, next);
  if (!opts) return next;
  return reconcileTraining(content, {
    ...next,
    skills: normalizeSkills(content, next, true),
    weaponMasteries: d.weaponMasteries.filter((m) => opts.masteries.includes(m)).slice(0, opts.masteryLimit),
    cantrips: d.cantrips.filter((c) => opts.cantrips.includes(c)).slice(0, opts.cantripLimit),
    spells: d.spells.filter((s) => opts.spells.includes(s)).slice(0, opts.spellLimit),
  });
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
  const appearance = slot === 'body' ? previewAppearance({ ...d, equipment }, content) : d.appearance;
  return { ...d, equipment, appearance };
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
