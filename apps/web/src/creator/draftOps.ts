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
  type FeatSlotSelection,
  finalAsi,
  getCreatorCatalog,
  inferOutfitStyle,
  MAX_PLAYABLE_LEVEL,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  pointBuySpent,
  SKIN_TONES,
  STANDARD_ARRAY,
} from '@luprodo/game';
import {
  type Ability,
  type ContentBundle,
  checkFeatPrerequisite,
  INVOCATION_PREREQUISITE,
  type ItemDef,
  type Skill,
  signatureSpellOptions,
  spellMasteryOptions,
} from '@luprodo/rules';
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
export const MAX_LEVEL = MAX_PLAYABLE_LEVEL;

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

export function archetypeDraft(
  id: BattleArchetypeId,
  content: ContentBundle,
  name?: string,
  level?: number,
): CharacterDraft {
  const d = reconcileTraining(content, createArchetypeDraft(id, content, level !== undefined ? { level } : undefined));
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
  return reconcileTraining(content, {
    ...d,
    backgroundBonuses: defaultBonuses(content, d.classId, d.backgroundId, mode),
  });
}

/** +2 или +1 на характеристику в режиме +2/+1: при совпадении с другим бонусом бонусы меняются местами. */
export function setBonus(d: CharacterDraft, ability: Ability, amount: 1 | 2, content?: ContentBundle): CharacterDraft {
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
  const updated = { ...d, backgroundBonuses: next };
  return content ? reconcileTraining(content, updated) : updated;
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
  const fixed = fill ? opts.fixedSkills : [];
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

function hasInvocationPrereq(id: string, selected: readonly string[]): boolean {
  const seen = new Set<string>();
  let req = INVOCATION_PREREQUISITE[id];
  while (req && !seen.has(req)) {
    seen.add(req);
    if (!selected.includes(req)) return false;
    req = INVOCATION_PREREQUISITE[req];
  }
  return true;
}

function isInvocationRequired(id: string, selected: readonly string[]): boolean {
  return selected.some((other) => {
    if (other === id) return false;
    const seen = new Set<string>();
    let req = INVOCATION_PREREQUISITE[other];
    while (req && !seen.has(req)) {
      seen.add(req);
      if (req === id) return true;
      req = INVOCATION_PREREQUISITE[req];
    }
    return false;
  });
}

export function getFeatSlot(d: CharacterDraft, slotLevel: number): FeatSlotSelection {
  if (slotLevel === 4) {
    return {
      ...(d.featId !== undefined ? { featId: d.featId } : {}),
      ...(d.featAbility !== undefined ? { featAbility: d.featAbility } : {}),
      ...(d.asiBonuses !== undefined ? { asiBonuses: d.asiBonuses } : {}),
    };
  }
  return d.extraFeats?.[slotLevel] ?? {};
}

function writeFeatSlot(d: CharacterDraft, slotLevel: number, slot: FeatSlotSelection | undefined): CharacterDraft {
  if (slotLevel === 4) {
    const next = { ...d };
    if (slot?.featId) next.featId = slot.featId;
    else delete next.featId;
    if (slot?.featAbility) next.featAbility = slot.featAbility;
    else delete next.featAbility;
    if (slot?.asiBonuses) next.asiBonuses = slot.asiBonuses;
    else delete next.asiBonuses;
    return next;
  }
  const extraFeats = { ...(d.extraFeats ?? {}) };
  if (slot?.featId) {
    extraFeats[slotLevel] = {
      featId: slot.featId,
      ...(slot.featAbility ? { featAbility: slot.featAbility } : {}),
      ...(slot.asiBonuses ? { asiBonuses: slot.asiBonuses } : {}),
    };
  } else {
    delete extraFeats[slotLevel];
  }
  const next = { ...d };
  if (Object.keys(extraFeats).length > 0) next.extraFeats = extraFeats;
  else delete next.extraFeats;
  return next;
}

function otherSlotBonuses(d: CharacterDraft, a: Ability, excludeLevel: number, primary?: Ability): number {
  let add = 0;
  if (excludeLevel !== 4 && d.level >= 4 && d.featId) {
    if (d.featId === 'asi') {
      add += d.asiBonuses ? (d.asiBonuses[a] ?? 0) : primary === a ? 2 : 0;
    } else if (d.featAbility === a) {
      add += 1;
    }
  }
  for (const [k, slot] of Object.entries(d.extraFeats ?? {})) {
    const lvl = Number(k);
    if (lvl === excludeLevel || lvl > d.level || !slot?.featId) continue;
    if (slot.featId === 'asi') add += slot.asiBonuses?.[a] ?? 0;
    else if (slot.featAbility === a) add += 1;
  }
  return add;
}

export function abilityScoreExcludingSlot(
  content: ContentBundle,
  d: CharacterDraft,
  a: Ability,
  excludeLevel: number,
): number {
  const primary = content.classes[d.classId]?.primary[0] ?? 'str';
  return d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0) + otherSlotBonuses(d, a, excludeLevel, primary);
}

export function canBoostAt(
  content: ContentBundle,
  d: CharacterDraft,
  slotLevel: number,
  a: Ability,
  amount: 1 | 2,
): boolean {
  const feat = getFeatSlot(d, slotLevel).featId;
  const cap = feat && content.features[feat]?.category === 'epicBoon' ? 30 : 20;
  return abilityScoreExcludingSlot(content, d, a, slotLevel) + amount <= cap;
}

export function canBoost(d: CharacterDraft, a: Ability, amount: 1 | 2) {
  return d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0) + otherSlotBonuses(d, a, 4) + amount <= 20;
}

/** Older drafts may rely on the builder's implicit +2 to the primary ability. */
export function asiTargetsAt(content: ContentBundle, d: CharacterDraft, slotLevel = 4): Ability[] {
  const slot = getFeatSlot(d, slotLevel);
  if (slot.featId !== 'asi') return [];
  const chosen = Object.keys(slot.asiBonuses ?? {}) as Ability[];
  if (chosen.length) return chosen;
  return slotLevel === 4 ? [content.classes[d.classId]?.primary[0] ?? 'str'] : [];
}

export function asiTargets(content: ContentBundle, d: CharacterDraft): Ability[] {
  return asiTargetsAt(content, d, 4);
}

export function setAsiAt(
  content: ContentBundle,
  d: CharacterDraft,
  slotLevel: number,
  first: Ability,
  second?: Ability,
): CharacterDraft {
  const opts = levelOptions(content, d);
  const slot = getFeatSlot(d, slotLevel);
  if (!opts?.featLevels.includes(slotLevel) || slot.featId !== 'asi') return d;
  if (!canBoostAt(content, d, slotLevel, first, second ? 1 : 2)) return d;
  if (second && (first === second || !canBoostAt(content, d, slotLevel, second, 1))) return d;
  return writeFeatSlot(d, slotLevel, {
    featId: 'asi',
    asiBonuses: second ? { [first]: 1, [second]: 1 } : { [first]: 2 },
  });
}

export function setAsi(d: CharacterDraft, first: Ability, second?: Ability): CharacterDraft {
  if (d.level < 4 || d.featId !== 'asi' || !canBoost(d, first, second ? 1 : 2)) return d;
  if (second && (first === second || !canBoost(d, second, 1))) return d;
  return { ...d, asiBonuses: second ? { [first]: 1, [second]: 1 } : { [first]: 2 } };
}

function pickAsiForTotals(
  content: ContentBundle,
  d: CharacterDraft,
  slotLevel: number,
  totals: Record<Ability, number>,
): Partial<Record<Ability, number>> | undefined {
  if (slotLevel === 16 && !d.extraFeats?.[slotLevel]?.asiBonuses)
    return finalAsi(totals, content.classes[d.classId]?.primary ?? []);
  const [first, second] = asiTargetsAt(content, d, slotLevel);
  if (first) {
    if (second && first !== second && totals[first] + 1 <= 20 && totals[second] + 1 <= 20) {
      return { [first]: 1, [second]: 1 };
    }
    if (!second && totals[first] + 2 <= 20) return { [first]: 2 };
  }
  const order = unique([...(content.classes[d.classId]?.primary ?? []), 'con' as const, ...ABILITY_KEYS]);
  const major = order.find((a) => totals[a] + 2 <= 20);
  if (major) return { [major]: 2 };
  const [a, b] = order.filter((k) => totals[k] + 1 <= 20);
  return a && b ? { [a]: 1, [b]: 1 } : undefined;
}

// Prerequisites use the scores before this slot, not its own +1 or a later ASI.
export function featAllowed(
  content: ContentBundle,
  d: CharacterDraft,
  opts: LevelOptions,
  level: number,
  id: string,
  scores?: Record<Ability, number>,
) {
  const cls = content.classes[d.classId];
  const sub = d.subclassId ? content.subclasses[d.subclassId] : undefined;
  const feature = content.features[id];
  if (level < (feature?.minLevel ?? 1) || (level < 19 && feature?.category === 'epicBoon')) return false;
  const abilities =
    scores ??
    Object.fromEntries(
      ABILITY_KEYS.map((a) => {
        let score = d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0);
        for (const slot of opts.featSlots) {
          if (slot.level >= level) continue;
          if (slot.featAbility === a) score++;
          if (slot.featId === 'asi') score += getFeatSlot(d, slot.level).asiBonuses?.[a] ?? 0;
        }
        return [a, score];
      }),
    );
  return checkFeatPrerequisite(id, {
    abilities,
    armor: opts.armor,
    spellcasting: Boolean(
      cls?.spellcasting || (cls && level >= cls.subclassLevel && sub?.classId === d.classId && sub.spellcasting),
    ),
  });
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
  const next = { ...d };
  const cat = catalogOf(content);
  const granted = content.backgrounds[d.backgroundId]?.originFeat;
  const usedFeats = new Set<string>();
  const bgKey = featKey(granted);
  if (bgKey) usedFeats.add(bgKey);

  const totals: Record<Ability, number> = {
    str: d.baseAbilities.str + (d.backgroundBonuses.str ?? 0),
    dex: d.baseAbilities.dex + (d.backgroundBonuses.dex ?? 0),
    con: d.baseAbilities.con + (d.backgroundBonuses.con ?? 0),
    int: d.baseAbilities.int + (d.backgroundBonuses.int ?? 0),
    wis: d.baseAbilities.wis + (d.backgroundBonuses.wis ?? 0),
    cha: d.baseAbilities.cha + (d.backgroundBonuses.cha ?? 0),
  };

  const extraFeats: Record<number, FeatSlotSelection> = {};
  let level4Result: FeatSlotSelection | undefined;
  for (const slotLevel of initial.featLevels) {
    const raw = getFeatSlot(d, slotLevel);
    let chosenId =
      raw.featId ?? (slotLevel === 19 ? initial.epicBoons.find((id) => id === 'boonOfFortitude') : undefined);
    if (
      !chosenId ||
      !initial.feats.includes(chosenId) ||
      !featAllowed(content, d, initial, slotLevel, chosenId, totals) ||
      (chosenId !== 'asi' && usedFeats.has(featKey(chosenId) ?? chosenId))
    ) {
      chosenId = initial.feats.includes('asi')
        ? 'asi'
        : initial.feats.find((f) => f !== 'asi' && !usedFeats.has(featKey(f) ?? f));
    }
    let slotResult: FeatSlotSelection | undefined;
    if (chosenId === 'asi') {
      const asiBonuses = pickAsiForTotals(content, d, slotLevel, totals);
      if (asiBonuses) {
        for (const a of ABILITY_KEYS) totals[a] += asiBonuses[a] ?? 0;
        slotResult = { featId: 'asi', asiBonuses };
      } else {
        chosenId = initial.feats.find(
          (f) => f !== 'asi' && !cat.featAbilityOptions[f]?.length && !usedFeats.has(featKey(f) ?? f),
        );
      }
    }
    if (!slotResult && chosenId && chosenId !== 'asi') {
      const clsSaves: readonly Ability[] = content.classes[d.classId]?.saves ?? [];
      const rawAbilities = cat.featAbilityOptions[chosenId] ?? [];
      const abilities = chosenId === 'resilient' ? rawAbilities.filter((a) => !clsSaves.includes(a)) : rawAbilities;
      if (abilities.length > 0) {
        const preferred = unique([
          ...(raw.featId === chosenId && raw.featAbility && abilities.includes(raw.featAbility)
            ? [raw.featAbility]
            : []),
          ...(chosenId === 'resilient' && abilities.includes('con') ? ['con' as const] : []),
          ...(chosenId === 'resilient' && abilities.includes('wis') ? ['wis' as const] : []),
          ...abilities,
        ]);
        const cap = initial.epicBoons.includes(chosenId) ? 30 : 20;
        const target = preferred.find((a) => totals[a] + 1 <= cap) ?? preferred[0];
        if (target) {
          totals[target] = Math.min(cap, totals[target] + 1);
          usedFeats.add(featKey(chosenId) ?? chosenId);
          slotResult = { featId: chosenId, featAbility: target };
        }
      } else {
        usedFeats.add(featKey(chosenId) ?? chosenId);
        slotResult = { featId: chosenId };
      }
    }
    if (slotLevel === 4) {
      level4Result = slotResult;
    } else if (slotResult?.featId) {
      extraFeats[slotLevel] = slotResult;
    }
  }
  if (level4Result?.featId) next.featId = level4Result.featId;
  else delete next.featId;
  if (level4Result?.featAbility) next.featAbility = level4Result.featAbility;
  else delete next.featAbility;
  if (level4Result?.asiBonuses) next.asiBonuses = level4Result.asiBonuses;
  else delete next.asiBonuses;
  if (Object.keys(extraFeats).length > 0) next.extraFeats = extraFeats;
  else delete next.extraFeats;

  const choices = levelOptions(content, next) ?? initial;
  if (!choices.features.includes('boonOfEnergyResistance')) delete next.energyResistances;
  if (
    !choices.features.includes('boonOfSkill') ||
    !next.boonExpertise ||
    !choices.boonExpertiseOptions.includes(next.boonExpertise)
  )
    delete next.boonExpertise;
  for (const field of [
    'fightingStyleId',
    'secondFightingStyleId',
    'divineOrderId',
    'primalOrderId',
    'blessedStrikesId',
    'elementalFuryId',
    'elementalAffinityId',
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
    let cleaned = unique(invocationIds).filter((id) => invocations.includes(id));
    let changed = true;
    while (changed) {
      changed = false;
      const nextCleaned = cleaned.filter((id) => hasInvocationPrereq(id, cleaned));
      if (nextCleaned.length !== cleaned.length) {
        cleaned = nextCleaned;
        changed = true;
      }
    }
    const filled = [...cleaned];
    for (const id of invocations) {
      if (filled.length >= invocationLimit) break;
      if (!filled.includes(id) && hasInvocationPrereq(id, filled)) filled.push(id);
    }
    next.invocationIds = filled.slice(0, invocationLimit);
  } else delete next.invocationIds;
  if (metamagicLimit) next.metamagicIds = complete(metamagicIds, metamagic, metamagicLimit);
  else delete next.metamagicIds;
  next.skills = normalizeSkills(content, next, true, choices);
  const opts = levelOptions(content, next) ?? choices;
  if (opts.studentSkill) next.studentSkill = opts.studentSkill;
  else delete next.studentSkill;
  if (opts.expertiseLimit)
    next.expertiseSkills = complete(opts.expertiseSkills, opts.expertiseOptions, opts.expertiseLimit);
  else delete next.expertiseSkills;
  next.weaponMasteries = d.weaponMasteries.filter((id) => opts.masteries.includes(id)).slice(0, opts.masteryLimit);
  const electives = (selected: string[], pool: string[], cap: number) =>
    selected.filter((id) => pool.includes(id) && !opts.alwaysPreparedSpells.includes(id)).slice(0, cap);
  next.cantrips = electives(d.cantrips, opts.cantrips, opts.cantripLimit);
  next.spells = electives(d.spells, opts.spells, opts.spellLimit);
  const bookOpts = levelOptions(content, next) ?? opts;
  if (bookOpts.savantPool.length) next.savantSpells = complete(bookOpts.savantSpells, bookOpts.savantPool, 2);
  else delete next.savantSpells;
  if (opts.preparedSpellLimit) {
    next.preparedSpells = electives(
      d.preparedSpells ?? next.spells,
      [...next.spells, ...(next.savantSpells ?? [])],
      opts.preparedSpellLimit,
    );
  } else delete next.preparedSpells;
  if (opts.magicalDiscoveriesLimit > 0) {
    // Исключаем уже выбранные в draft.spells заклинания, а автозаполнение новых слотов делает fillNewlyUnlockedSpells в setLevel.
    const source = d.magicalDiscoveriesSpells ?? [];
    next.magicalDiscoveriesSpells = electives(
      source,
      opts.magicalDiscoveriesOptions,
      opts.magicalDiscoveriesLimit,
    ).filter((id) => !next.spells.includes(id));
  } else delete next.magicalDiscoveriesSpells;
  reconcileMastery(content, next);
  if (opts.arcanumChoices.length > 0) next.mysticArcanum = { ...opts.mysticArcanum };
  else delete next.mysticArcanum;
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

export function setSecondFightingStyle(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.secondFightingStyles.includes(id)
    ? reconcileTraining(content, { ...d, secondFightingStyleId: id })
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

export function setBlessedStrikes(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.blessedStrikesOptions.includes(id)
    ? reconcileTraining(content, { ...d, blessedStrikesId: id })
    : d;
}

export function setElementalAffinity(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.elementalAffinityOptions.includes(id)
    ? reconcileTraining(content, { ...d, elementalAffinityId: id })
    : d;
}

export function setElementalFury(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return levelOptions(content, d)?.elementalFuryOptions.includes(id)
    ? reconcileTraining(content, { ...d, elementalFuryId: id })
    : d;
}

export function setFeatAt(content: ContentBundle, d: CharacterDraft, slotLevel: number, id: string): CharacterDraft {
  const opts = levelOptions(content, d);
  if (
    !opts?.featLevels.includes(slotLevel) ||
    !opts.feats.includes(id) ||
    !featAllowed(content, d, opts, slotLevel, id)
  )
    return d;
  if (id !== 'asi' && featKey(content.backgrounds[d.backgroundId]?.originFeat) === featKey(id)) return d;
  if (
    id !== 'asi' &&
    opts.featLevels.some((lvl) => lvl !== slotLevel && featKey(getFeatSlot(d, lvl).featId) === featKey(id))
  ) {
    return d;
  }
  const cur = getFeatSlot(d, slotLevel);
  const next = writeFeatSlot(d, slotLevel, {
    featId: id,
    ...(id === cur.featId && cur.featAbility ? { featAbility: cur.featAbility } : {}),
    ...(id === 'asi' && cur.featId === 'asi' && cur.asiBonuses ? { asiBonuses: cur.asiBonuses } : {}),
  });
  return reconcileTraining(content, next);
}

export function setFeat(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  return setFeatAt(content, d, 4, id);
}

export function setFeatAbilityAt(
  content: ContentBundle,
  d: CharacterDraft,
  slotLevel: number,
  ability: Ability,
): CharacterDraft {
  const slot = levelOptions(content, d)?.featSlots.find((s) => s.level === slotLevel);
  if (!slot?.featAbilities.includes(ability) || !canBoostAt(content, d, slotLevel, ability, 1)) return d;
  return writeFeatSlot(d, slotLevel, { ...getFeatSlot(d, slotLevel), featAbility: ability });
}

export function setFeatAbility(content: ContentBundle, d: CharacterDraft, ability: Ability): CharacterDraft {
  return setFeatAbilityAt(content, d, 4, ability);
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
    ...(d.magicItems ? { magicItems: [...d.magicItems] } : {}),
    ...(d.notes !== undefined ? { notes: d.notes } : {}),
  };
  const bonus = skillSlots(content, d).bonus;
  if (bonus && !base.skills.includes(bonus)) next.skills = [...base.skills, bonus];
  return reconcileTraining(content, next);
}

const SIGNATURE_SPELL_ORDER: readonly string[] = [
  'meteorSwarm',
  'massHeal',
  'psychicScream',
  'powerWordHeal',
  'foresight',
  'powerWordKill',
  'timeStop',
  'forcecage',
  'fingerOfDeath',
  'fireStorm',
  'delayedBlastFireball',
  'prismaticSpray',
  'powerWordFortify',
  'conjureCelestial',
  'divineWord',
  'reverseGravity',
  'mordenkainenSword',
  'regenerate',
  'whirlwind',
  'chainLightning',
  'disintegrate',
  'heal',
  'harm',
  'sunbeam',
  'globeOfInvulnerability',
  'bladeBarrier',
  'massSuggestion',
  'ottoIrresistibleDance',
  'conjureFey',
  'heroesFeast',
  'circleOfDeath',
  'summonFiend',
  'wallOfIce',
  'eyebite',
  'trueSeeing',
  'coneOfCold',
  'massCureWounds',
  'synapticStatic',
  'holdMonster',
  'flameStrike',
  'destructiveWave',
  'steelWindStrike',
  'wallOfForce',
  'wallOfStone',
  'banishingSmite',
  'holyWeapon',
  'circleOfPower',
  'summonCelestial',
  'summonDragon',
  'conjureElemental',
  'cloudkill',
  'insectPlague',
  'dominatePerson',
  'telekinesis',
  'animateObjects',
  'mislead',
  'dawn',
  'greaterRestoration',
  'wallOfFire',
  'iceStorm',
  'banishment',
  'polymorph',
  'dimensionDoor',
  'blight',
  'fireShield',
  'greaterInvisibility',
  'psychicLance',
  'vitriolicSphere',
  'stormSphere',
  'deathWard',
  'auraOfLife',
  'auraOfPurity',
  'guardianOfFaith',
  'fountOfMoonlight',
  'conjureWoodlandBeings',
  'conjureMinorElementals',
  'summonElemental',
  'summonAberration',
  'summonConstruct',
  'blackTentacles',
  'sickeningRadiance',
  'resilientSphere',
  'staggeringSmite',
  'graspingVine',
  'shadowOfMoil',
  'fireball',
  'lightningBolt',
  'spiritGuardians',
  'counterspell',
  'haste',
  'hypnoticPattern',
  'summonFey',
  'mistyStep',
  'scorchingRay',
  'holdPerson',
  'invisibility',
];

function spellCircleOf(content: ContentBundle, id: string): number {
  const reaction = content.reactions[id];
  const slot = reaction?.cost.find((r) => r.res === 'spellSlot');
  return (
    content.actions[id]?.spell?.level ??
    reaction?.minSlotLevel ??
    (slot ? (typeof slot.level === 'number' ? slot.level : 1) : 0)
  );
}

export function fillNewlyUnlockedSpells(
  content: ContentBundle,
  selected: string[],
  pool: string[],
  alwaysPrepared: string[],
  limit: number,
  extraSlots: number,
): string[] {
  if (extraSlots <= 0 || selected.length >= limit) return selected;
  const taken = new Set([...selected, ...alwaysPrepared]);
  const candidates = pool
    .filter((id) => !taken.has(id))
    .sort((a, b) => {
      const la = spellCircleOf(content, a);
      const lb = spellCircleOf(content, b);
      if (lb !== la) return lb - la;
      const ia = SIGNATURE_SPELL_ORDER.indexOf(a);
      const ib = SIGNATURE_SPELL_ORDER.indexOf(b);
      if (ia !== ib) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      return 0;
    });
  return [...selected, ...candidates.slice(0, Math.min(extraSlots, limit - selected.length))];
}

export function setLevel(content: ContentBundle, d: CharacterDraft, level: number): CharacterDraft {
  if (!Number.isFinite(level)) return d;
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.trunc(level)));
  const cls = content.classes[d.classId];
  if (!cls || lv === d.level) return d;
  const prevOpts = levelOptions(content, d);
  const subs = catalogOf(content).subclassesByClass[d.classId] ?? [];
  let subclassId: string | undefined;
  if (lv >= cls.subclassLevel) subclassId = subs.some((s) => s.id === d.subclassId) ? d.subclassId : subs[0]?.id;
  const base = { ...d, level: lv };
  if (subclassId) base.subclassId = subclassId;
  else delete base.subclassId;
  const next = reconcileTraining(content, base);
  if (lv > d.level) {
    const opts = levelOptions(content, next);
    if (opts) {
      if (opts.masteryLimit > (prevOpts?.masteryLimit ?? 0))
        next.weaponMasteries = complete(next.weaponMasteries, opts.masteries, opts.masteryLimit);
      const addCantrips = Math.max(0, opts.cantripLimit - (prevOpts?.cantripLimit ?? 0));
      if (addCantrips > 0 && next.cantrips.length < opts.cantripLimit) {
        const cantripPool = opts.cantrips.filter((id) => !opts.alwaysPreparedSpells.includes(id));
        next.cantrips = complete(
          next.cantrips,
          cantripPool,
          Math.min(opts.cantripLimit, next.cantrips.length + addCantrips),
        );
      }
      const addSpells = Math.max(0, opts.spellLimit - (prevOpts?.spellLimit ?? 0));
      if (addSpells > 0 && next.spells.length < opts.spellLimit) {
        const excluded = [...opts.alwaysPreparedSpells, ...opts.savantSpells, ...(next.magicalDiscoveriesSpells ?? [])];
        // A direct jump can otherwise fill the entire book with high circles before learning any II.
        const book = [...next.spells];
        if (opts.masteryOptions) {
          for (const circle of [1, 2] as const) {
            // Savant spells disappear when switching to another school.
            if (
              spellMasteryOptions(content, book, circle).length ||
              book.length >= Math.min(opts.spellLimit, next.spells.length + addSpells)
            )
              continue;
            const candidates = spellMasteryOptions(content, opts.spells, circle);
            const pick = fillNewlyUnlockedSpells(content, [], candidates, excluded, 1, 1)[0];
            if (pick) book.push(pick);
          }
        }
        if (opts.signatureOptions) {
          const candidates = signatureSpellOptions(content, opts.spells);
          const needed = 2 - signatureSpellOptions(content, book).length;
          if (needed > 0)
            book.push(
              ...candidates
                .filter((id) => !book.includes(id) && !excluded.includes(id))
                .slice(0, Math.min(needed, opts.spellLimit - book.length)),
            );
        }
        next.spells = fillNewlyUnlockedSpells(
          content,
          book,
          opts.spells,
          excluded,
          opts.spellLimit,
          addSpells - (book.length - next.spells.length),
        );
      }
      if (opts.preparedSpellLimit) {
        next.preparedSpells = fillNewlyUnlockedSpells(
          content,
          next.preparedSpells ?? [],
          [...next.spells, ...opts.savantSpells],
          opts.alwaysPreparedSpells,
          opts.preparedSpellLimit,
          opts.preparedSpellLimit - (prevOpts?.preparedSpellLimit ?? 0),
        );
      }
      const addDiscoveries = Math.max(0, opts.magicalDiscoveriesLimit - (prevOpts?.magicalDiscoveriesLimit ?? 0));
      if (addDiscoveries > 0 && opts.magicalDiscoveriesLimit > 0) {
        const cur = next.magicalDiscoveriesSpells ?? [];
        if (cur.length < opts.magicalDiscoveriesLimit) {
          next.magicalDiscoveriesSpells = fillNewlyUnlockedSpells(
            content,
            cur,
            opts.magicalDiscoveriesOptions,
            [...opts.alwaysPreparedSpells, ...next.spells],
            opts.magicalDiscoveriesLimit,
            addDiscoveries,
          );
        }
      }
    }
  }
  reconcileMastery(content, next);
  return next;
}

// Resolve after changing the book (including Savant picks), not just after changing level.
function reconcileMastery(content: ContentBundle, next: CharacterDraft) {
  if (next.classId !== 'wizard' || next.level < 20) delete next.signatureSpells;
  if (next.classId !== 'wizard' || next.level < 18) {
    delete next.spellMastery;
    return;
  }
  let opts = levelOptions(content, next);
  if (opts?.signatureOptions) {
    next.signatureSpells = complete(opts.signatureSpells ?? [], opts.signatureOptions, 2);
    opts = levelOptions(content, next);
  }
  if (!opts?.spellMastery) {
    delete next.spellMastery;
    return;
  }
  next.spellMastery = opts.spellMastery;
  next.preparedSpells = fillNewlyUnlockedSpells(
    content,
    opts.preparedSpells,
    opts.preparationOptions,
    [],
    opts.preparedSpellLimit,
    (next.preparedSpells?.length ?? 0) - opts.preparedSpells.length,
  );
}

export function setSpellMastery(content: ContentBundle, d: CharacterDraft, circle: 1 | 2, id: string): CharacterDraft {
  const opts = levelOptions(content, d);
  if (!opts?.spellMastery || !opts.masteryOptions?.[circle].includes(id)) return d;
  const next = { ...d, spellMastery: { ...opts.spellMastery, [circle]: id } };
  reconcileMastery(content, next);
  return next;
}

export function setSubclass(content: ContentBundle, d: CharacterDraft, subclassId: string): CharacterDraft {
  const sub = content.subclasses[subclassId];
  const cls = content.classes[d.classId];
  if (!sub || !cls || sub.classId !== d.classId || d.level < cls.subclassLevel) return d;
  return reconcileTraining(content, { ...d, subclassId });
}

// ——— Характеристики ———

export function setAbilityMethod(d: CharacterDraft, method: AbilityMethod, content?: ContentBundle): CharacterDraft {
  if (d.abilityMethod === method) return d;
  if (method === 'pointBuy') {
    // Стандартный набор стоит ровно 27 очков — значения переносятся как есть.
    const base = pointBuySpent(d.baseAbilities).valid ? { ...d.baseAbilities } : allEights();
    const updated = { ...d, abilityMethod: method, baseAbilities: base };
    return content ? reconcileTraining(content, updated) : updated;
  }
  // Стандартный набор: значения раздаются в порядке текущих оценок.
  const order = [...ABILITY_KEYS].sort((a, b) => d.baseAbilities[b] - d.baseAbilities[a]);
  const base = { ...d.baseAbilities };
  order.forEach((a, i) => {
    base[a] = STANDARD_ARRAY[i] ?? 8;
  });
  const updated = { ...d, abilityMethod: method, baseAbilities: base };
  return content ? reconcileTraining(content, updated) : updated;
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

export function stepAbility(d: CharacterDraft, a: Ability, delta: 1 | -1, content?: ContentBundle): CharacterDraft {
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
  const updated = { ...d, baseAbilities: base };
  return content ? reconcileTraining(content, updated) : updated;
}

// ——— Навыки и магия ———

/** Добавить или убрать значение из списка с лимитом; при полном списке добавление не происходит. */
export function toggleLimited<T>(list: readonly T[], value: T, limit: number): T[] {
  if (list.includes(value)) return list.filter((v) => v !== value);
  return list.length >= limit ? [...list] : [...list, value];
}

export function toggleSpell(d: CharacterDraft, id: string, opts: LevelOptions): CharacterDraft {
  if (opts.savantSpells.includes(id)) return d;
  const spells = toggleLimited(d.spells, id, opts.spellLimit);
  if (!opts.preparedSpellLimit) return { ...d, spells };
  const prepared = d.preparedSpells ?? opts.preparedSpells;
  return { ...d, spells, preparedSpells: prepared.filter((s) => spells.includes(s) || opts.savantSpells.includes(s)) };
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
  return {
    ...d,
    maneuverIds:
      o.maneuverIds.length < o.maneuverLimit
        ? unique([...o.maneuverIds, id])
        : swap(o.maneuverIds, o.maneuvers, id, replace),
  };
}

export function setMysticArcanum(
  content: ContentBundle,
  d: CharacterDraft,
  circle: 6 | 7 | 8 | 9,
  id: string,
): CharacterDraft {
  const o = levelOptions(content, d);
  const slot = o?.arcanumChoices.find((ch) => ch.circle === circle);
  if (!slot?.options.includes(id)) return d;
  return reconcileTraining(content, { ...d, mysticArcanum: { ...d.mysticArcanum, [circle]: id } });
}

export function toggleInvocation(content: ContentBundle, d: CharacterDraft, id: string, replace?: string) {
  const o = levelOptions(content, d);
  if (!o?.invocationLimit || !o.invocations.includes(id)) return d;
  if (o.invocationIds.length < o.invocationLimit) {
    if (!hasInvocationPrereq(id, o.invocationIds)) return d;
    return { ...d, invocationIds: unique([...o.invocationIds, id]) };
  }
  const target =
    replace ??
    o.invocationIds.find((v) => !isInvocationRequired(v, o.invocationIds) && INVOCATION_PREREQUISITE[id] !== v);
  if (!target || isInvocationRequired(target, o.invocationIds)) return d;
  const invocationIds = swap(o.invocationIds, o.invocations, id, target);
  if (invocationIds.some((v) => !hasInvocationPrereq(v, invocationIds))) return d;
  return reconcileTraining(content, { ...d, invocationIds });
}

export function toggleMagicalDiscovery(content: ContentBundle, d: CharacterDraft, id: string): CharacterDraft {
  const o = levelOptions(content, d);
  if (!o?.magicalDiscoveriesLimit || !o.magicalDiscoveriesOptions.includes(id)) return d;
  const current = d.magicalDiscoveriesSpells ?? o.magicalDiscoveriesSpells;
  return { ...d, magicalDiscoveriesSpells: toggleLimited(current, id, o.magicalDiscoveriesLimit) };
}

export function toggleMetamagic(content: ContentBundle, d: CharacterDraft, id: string, replace?: string) {
  const o = levelOptions(content, d);
  if (!o?.metamagicLimit || !o.metamagic.includes(id)) return d;
  return {
    ...d,
    metamagicIds:
      o.metamagicIds.length < o.metamagicLimit
        ? unique([...o.metamagicIds, id])
        : swap(o.metamagicIds, o.metamagic, id, replace),
  };
}

export function toggleExpertise(content: ContentBundle, d: CharacterDraft, id: Skill, replace?: Skill) {
  const o = levelOptions(content, d);
  if (!o?.expertiseLimit || !o.expertiseOptions.includes(id)) return d;
  return {
    ...d,
    expertiseSkills:
      o.expertiseSkills.length < o.expertiseLimit
        ? unique([...o.expertiseSkills, id])
        : swap(o.expertiseSkills, o.expertiseOptions, id, replace),
  };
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
  if (opts.fixedSkills.includes(s) || opts.studentSkill === s) return d;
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
