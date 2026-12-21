/**
 * Чистые операции над черновиком персонажа для редактора: каждая возвращает новый черновик, по возможности
 * валидный (`validateCharacterDraft`). Пределы выбора вычисляются по всему черновику.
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
  SKIN_TONES,
  STANDARD_ARRAY,
} from '@luprodo/game';
import type { Ability, ContentBundle, ItemDef, Skill } from '@luprodo/rules';
import { ABILITY_KEYS, appContent } from '../content';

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
  default: { dragonborn: 'spellbreaker-knight', goliath: 'iron-king', orc: 'arch-barbarian', aasimar: 'amy-crimson' },
  fighter: {
    dragonborn: 'royal-guard',
    goliath: 'arch-fighter',
    orc: 'rival-captain',
    aasimar: 'arch-paladin',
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
    dragonborn: 'arch-sorcerer',
    goliath: 'dark-archmage',
    orc: 'arch-warlock',
    aasimar: 'sienna-archmage',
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
    (speciesId
      ? (PORTRAIT_BY_CLASS_SPECIES[classId]?.[speciesId] ?? PORTRAIT_BY_CLASS_SPECIES.default?.[speciesId])
      : undefined) ??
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

export function levelOptions(content: ContentBundle, d: CharacterDraft) {
  const cls = content.classes[d.classId];
  return cls ? computeLevelOptions(content, cls, d.level, d) : undefined;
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

/** Canonical slot order: locked background, class picks, then Skillful (even for an in-class skill). */
export function normalizeSkills(
  content: ContentBundle,
  d: CharacterDraft,
  fill: boolean,
  opts = levelOptions(content, d),
): Skill[] {
  const bg = content.backgrounds[d.backgroundId];
  if (!bg || !opts) return d.skills;
  const required = bg.skills as Skill[];
  const all = catalogOf(content).skills;
  const current = unique(d.skills).filter((s) => all.includes(s) && !required.includes(s));
  // Resolve fixed proficiencies independently: a newly gained feat (e.g. Skilled)
  // can grant a skill already in a class or Skillful slot.
  const fixed = fill ? (levelOptions(content, { ...d, skills: [] })?.proficientSkills ?? []) : [];
  const available = (s: Skill) => !required.includes(s) && !fixed.includes(s);
  const candidates = current.filter((s) => opts.skills.includes(s));
  const picks = (
    fill
      ? unique([...candidates.filter(available), ...opts.skills.filter(available), ...candidates, ...opts.skills])
      : candidates
  )
    .filter((s) => !required.includes(s))
    .slice(0, opts.skillCount);
  if (!opts.extraSkillCount) return [...required, ...picks];
  const bonus = (fill ? unique([...current, ...opts.proficientSkills, ...all]) : current)
    .filter((s) => available(s) && !picks.includes(s))
    .slice(0, opts.extraSkillCount);
  return [...required, ...picks, ...bonus];
}

const speciesSkin: Record<string, number> = { tiefling: 6, dragonborn: 9, goliath: 12, orc: 13, aasimar: 14 };
const lineageSkin: Record<string, number> = {
  dragonbornFire: 9,
  dragonbornCold: 8,
  dragonbornAcid: 11,
  dragonbornPoison: 10,
  dragonbornLightning: 12,
  tieflingInfernal: 6,
  tieflingAbyssal: 7,
  tieflingChthonic: 8,
};
function suggestedSkin(species: string, lineage?: string) {
  return SKIN_TONES[lineageSkin[lineage ?? ''] ?? speciesSkin[species] ?? 1];
}

export function setSpecies(
  d: CharacterDraft,
  speciesId: string,
  opts?: { keepPortrait?: boolean; content?: ContentBundle },
): CharacterDraft {
  const content = opts?.content ?? appContent();
  if (!content.species[speciesId] || d.speciesId === speciesId) return d;
  const portraitId = opts?.keepPortrait ? d.appearance.portraitId : suggestedPortrait(d.classId, speciesId);
  const skinTone = suggestedSkin(speciesId) ?? d.appearance.skinTone;
  const hairStyle =
    speciesId === 'dragonborn'
      ? 'bald'
      : d.speciesId === 'dragonborn' && d.appearance.hairStyle === 'bald'
        ? 'short'
        : d.appearance.hairStyle;
  return reconcileTraining(content, {
    ...d,
    speciesId,
    appearance: { ...d.appearance, speciesId, portraitId, skinTone, hairStyle },
  });
}

export function setSpeciesLineage(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  if (!levelOptions(content, d)?.speciesLineages.includes(id)) return d;
  const appearance = { ...d.appearance };
  if (appearance.skinTone === suggestedSkin(d.speciesId, d.speciesLineageId)) {
    appearance.skinTone = suggestedSkin(d.speciesId, id) ?? appearance.skinTone;
  }
  return reconcileTraining(content, { ...d, appearance, speciesLineageId: id });
}

export function setOriginFeat(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  if (!levelOptions(content, d)?.originFeats.includes(id)) return d;
  return reconcileTraining(content, { ...d, originFeatId: id });
}

export function setBackground(content: ContentBundle, d: CharacterDraft, backgroundId: string): CharacterDraft {
  if (!content.backgrounds[backgroundId] || d.backgroundId === backgroundId) return d;
  const next = {
    ...d,
    backgroundId,
    backgroundBonuses: defaultBonuses(content, d.classId, backgroundId, bonusMode(d)),
  };
  const previous = content.backgrounds[d.backgroundId];
  next.skills = d.skills.filter((s) => !previous?.skills.includes(s));
  return reconcileTraining(content, next);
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

function assignAsi(content: ContentBundle, d: CharacterDraft): CharacterDraft {
  const next = { ...d };
  const [first, second] = asiTargets(content, d);
  if (first) {
    const chosen = setAsi(next, first, second);
    if (chosen !== next) return chosen;
  }
  delete next.asiBonuses;
  const order = unique([...(content.classes[d.classId]?.primary ?? []), ...ABILITY_KEYS]);
  const major = order.find((a) => canBoost(d, a, 2));
  if (major) return setAsi(next, major);
  const [a, b] = order.filter((key) => canBoost(d, key, 1));
  return a && b ? setAsi(next, a, b) : next;
}

export const featKey = (id?: string) => (id === 'magicInitiate' ? 'magicInitiateWizard' : id);

function complete<T extends string>(selected: T[], pool: T[], limit: number) {
  return unique([...selected, ...pool])
    .filter((id) => pool.includes(id))
    .slice(0, limit);
}

/** Resolve exact picks first, then re-query grants with the final skills and features. */
export function reconcileTraining(content: ContentBundle, d: CharacterDraft): CharacterDraft {
  const initial = levelOptions(content, d);
  if (!initial) return d;
  let next = { ...d };
  const granted = content.backgrounds[d.backgroundId]?.originFeat;
  if (!d.featId || !initial.feats.includes(d.featId) || featKey(granted) === featKey(d.featId)) {
    delete next.featId;
    if (initial.feats.includes('asi')) next.featId = 'asi';
  }
  if (next.featId === 'asi') next = assignAsi(content, next);
  else delete next.asiBonuses;
  const target =
    next.featId === d.featId && initial.featAbility
      ? [initial.featAbility, ...initial.featAbilities].find((a) => canBoost(d, a, 1))
      : undefined;
  if (target) next.featAbility = target;
  else delete next.featAbility;
  const choices = next.featId === d.featId ? initial : (levelOptions(content, next) ?? initial);
  for (const field of [
    'fightingStyleId',
    'divineOrderId',
    'primalOrderId',
    'speciesLineageId',
    'originFeatId',
  ] as const) {
    const value = choices[field];
    if (value) next[field] = value;
    else delete next[field];
  }
  const {
    maneuverIds,
    maneuvers,
    maneuverLimit,
    invocationIds,
    invocations,
    invocationLimit,
    metamagicIds,
    metamagic,
    metamagicLimit,
  } = choices;
  if (maneuverLimit) next.maneuverIds = complete(maneuverIds, maneuvers, maneuverLimit);
  else delete next.maneuverIds;
  if (invocationLimit) {
    const eligible = invocationIds.includes('pactOfTheBlade')
      ? invocations
      : invocations.filter((id) => id !== 'thirstingBlade');
    next.invocationIds = complete(invocationIds, eligible, invocationLimit);
  } else delete next.invocationIds;
  if (metamagicLimit) next.metamagicIds = complete(metamagicIds, metamagic, metamagicLimit);
  else delete next.metamagicIds;
  next.skills = normalizeSkills(content, next, true, choices);
  const opts = levelOptions(content, next) ?? choices;
  if (opts.expertiseLimit)
    next.expertiseSkills = complete(opts.expertiseSkills, opts.expertiseOptions, opts.expertiseLimit);
  else delete next.expertiseSkills;
  next.weaponMasteries = d.weaponMasteries.filter((id) => opts.masteries.includes(id)).slice(0, opts.masteryLimit);
  const electives = (selected: string[], pool: string[], cap: number) =>
    selected.filter((id) => pool.includes(id) && !opts.alwaysPreparedSpells.includes(id)).slice(0, cap);
  next.cantrips = electives(d.cantrips, opts.cantrips, opts.cantripLimit);
  next.spells = electives(d.spells, opts.spells, opts.spellLimit);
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
  // Preserve the equipment reference when nothing changed: the 3D stage listens to it.
  if (EQUIP_SLOTS.some((slot) => equipment[slot] !== d.equipment[slot])) next.equipment = equipment;
  next.appearance = previewAppearance(next, content);
  return next;
}

export function setFightingStyle(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.fightingStyles.includes(id)
    ? reconcileTraining(content, { ...d, fightingStyleId: id })
    : d;
}

function changeOrder(content: ContentBundle, d: CharacterDraft) {
  const next = reconcileTraining(content, d);
  const opts = levelOptions(content, next);
  if (!opts) return next;
  const pool = opts.cantrips.filter((id) => !opts.alwaysPreparedSpells.includes(id));
  return { ...next, cantrips: complete(next.cantrips, pool, opts.cantripLimit) };
}

export function setDivineOrder(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.divineOrders.includes(id) ? changeOrder(content, { ...d, divineOrderId: id }) : d;
}

export function setPrimalOrder(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.primalOrders.includes(id) ? changeOrder(content, { ...d, primalOrderId: id }) : d;
}

export function setFeat(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  if (d.level < 4 || !levelOptions(content, d)?.feats.includes(id)) return d;
  if (featKey(content.backgrounds[d.backgroundId]?.originFeat) === featKey(id)) return d;
  const next = { ...d, featId: id };
  if (id !== d.featId) delete next.featAbility;
  return reconcileTraining(content, next);
}

export function setFeatAbility(content: ContentBundle, d: CharacterDraft, ability: Ability): CharacterDraft {
  if (!canBoost(d, ability, 1) || !levelOptions(content, d)?.featAbilities.includes(ability)) return d;
  return { ...d, featAbility: ability };
}

/** Новый класс: стартовый набор класса (снаряжение, заклинания, приёмы), но имя, id, происхождение и внешность — свои. */
export function setClass(
  content: ContentBundle,
  d: CharacterDraft,
  classId: string,
  opts?: { keepPortrait?: boolean },
): CharacterDraft {
  if (d.classId === classId || !content.classes[classId]) return d;
  const base = createDefaultDraft(classId, content, {
    id: d.id,
    name: d.name || 'Hero',
    level: d.level,
    speciesId: d.speciesId,
    backgroundId: d.backgroundId,
  });
  const portraitId = opts?.keepPortrait ? d.appearance.portraitId : suggestedPortrait(classId, d.speciesId);
  const next: CharacterDraft = {
    ...base,
    id: d.id,
    name: d.name,
    speciesId: d.speciesId,
    backgroundId: d.backgroundId,
    backgroundBonuses: defaultBonuses(content, classId, d.backgroundId, bonusMode(d)),
    ...(d.featId ? { featId: d.featId } : {}),
    ...(d.featAbility ? { featAbility: d.featAbility } : {}),
    ...(d.speciesLineageId ? { speciesLineageId: d.speciesLineageId } : {}),
    ...(d.originFeatId ? { originFeatId: d.originFeatId } : {}),
    appearance: previewAppearance(
      { ...base, speciesId: d.speciesId, appearance: { ...d.appearance, portraitId } },
      content,
    ),
    consumables: [...d.consumables],
  };
  const bonus = skillSlots(content, d).bonus;
  if (bonus && !base.skills.includes(bonus)) next.skills = [...base.skills, bonus];
  return reconcileTraining(content, next);
}

export function setLevel(content: ContentBundle, d: CharacterDraft, level: number): CharacterDraft {
  if (!Number.isFinite(level)) return d;
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.trunc(level)));
  const cls = content.classes[d.classId];
  if (!cls || lv === d.level) return d;
  const subs = catalogOf(content).subclassesByClass[d.classId] ?? [];
  let subclassId: string | undefined;
  if (lv >= cls.subclassLevel) subclassId = subs.some((s) => s.id === d.subclassId) ? d.subclassId : subs[0]?.id;
  const next = { ...d, level: lv };
  if (subclassId) next.subclassId = subclassId;
  else delete next.subclassId;
  return reconcileTraining(content, next);
}

export function setSubclass(content: ContentBundle, d: CharacterDraft, subclassId: string): CharacterDraft {
  const sub = content.subclasses[subclassId];
  const cls = content.classes[d.classId];
  if (!sub || !cls || sub.classId !== d.classId || d.level < cls.subclassLevel) return d;
  return reconcileTraining(content, { ...d, subclassId });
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

/** Exact-count choices are atomic swaps. Never serialize a half-finished selection. */
function swap<T extends string>(current: T[], pool: T[], id: T, replace?: T) {
  if (!pool.includes(id) || current.includes(id)) return current;
  const target = replace && current.includes(replace) ? replace : current[0];
  return current.map((v) => (v === target ? id : v));
}

export function toggleManeuver(content: ContentBundle, d: CharacterDraft, id: string, replace?: string) {
  const o = levelOptions(content, d);
  if (!o?.maneuverLimit || !o.maneuvers.includes(id)) return d;
  return reconcileTraining(content, { ...d, maneuverIds: swap(o.maneuverIds, o.maneuvers, id, replace) });
}

export function toggleInvocation(content: ContentBundle, d: CharacterDraft, id: string, replace?: string) {
  const o = levelOptions(content, d);
  if (!o?.invocationLimit || !o.invocations.includes(id)) return d;
  const target =
    replace ??
    o.invocationIds.find(
      (v) => v !== 'pactOfTheBlade' || (id !== 'thirstingBlade' && !o.invocationIds.includes('thirstingBlade')),
    );
  const invocationIds = swap(o.invocationIds, o.invocations, id, target);
  if (invocationIds.includes('thirstingBlade') && !invocationIds.includes('pactOfTheBlade')) return d;
  return reconcileTraining(content, { ...d, invocationIds });
}

export function toggleMetamagic(content: ContentBundle, d: CharacterDraft, id: string, replace?: string) {
  const o = levelOptions(content, d);
  if (!o?.metamagicLimit || !o.metamagic.includes(id)) return d;
  return reconcileTraining(content, { ...d, metamagicIds: swap(o.metamagicIds, o.metamagic, id, replace) });
}

export function toggleExpertise(content: ContentBundle, d: CharacterDraft, id: Skill, replace?: Skill) {
  const o = levelOptions(content, d);
  if (!o?.expertiseLimit || !o.expertiseOptions.includes(id)) return d;
  return { ...d, expertiseSkills: swap(o.expertiseSkills, o.expertiseOptions, id, replace) };
}

export function skillSlots(content: ContentBundle, d: CharacterDraft, opts = levelOptions(content, d)) {
  const required = (content.backgrounds[d.backgroundId]?.skills ?? []) as Skill[];
  const picks = normalizeSkills(content, d, skillsRemaining(content, d, opts) > 0, opts).slice(required.length);
  return { required, picks, bonus: opts?.extraSkillCount ? picks[opts.skillCount] : undefined };
}

export function toggleSkill(content: ContentBundle, d: CharacterDraft, s: Skill, replace?: Skill): CharacterDraft {
  const opts = levelOptions(content, d);
  if (!opts) return d;
  const { required, picks, bonus } = skillSlots(content, d, opts);
  if (required.includes(s) || picks.includes(s) || !catalogOf(content).skills.includes(s)) return d;
  const target = opts.skills.includes(s) ? (replace ?? picks[0]) : bonus;
  if (!target || !picks.includes(target)) return d;
  const skills = [...required, ...picks.map((v) => (v === target ? s : v))];
  return reconcileTraining(content, { ...d, skills });
}

export function skillsRemaining(content: ContentBundle, d: CharacterDraft, opts = levelOptions(content, d)): number {
  if (!opts) return 0;
  const required = content.backgrounds[d.backgroundId]?.skills.length ?? 0;
  return required + opts.skillCount + opts.extraSkillCount - normalizeSkills(content, d, false, opts).length;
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
