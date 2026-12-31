import type { Ability, ActionId, ClassDef, ContentBundle, ItemDefId, Skill } from '@luprodo/rules';
import { type CharacterDraft, computeCharacterPreview } from './builder';
import { type LevelOptions as Choices, levelOptions, MAX_CHARACTER_LEVEL } from './catalog';
import { reconcileProgression } from './progression';

export interface LevelUpOptions {
  /** Обновить броню/расходники под новый тир (по умолчанию false). */
  upgradeEquipment?: boolean;
  /** Автозаполнить все новые слоты (по умолчанию true). */
  autoFillChoices?: boolean;
}

export interface LevelUpSummary {
  fromLevel: number;
  toLevel: number;
  prevMaxHp: number;
  nextMaxHp: number;
  hpDelta: number;
  prevAc: number;
  nextAc: number;
  prevPb: number;
  nextPb: number;
  newFeatures: string[];
  resourceChanges: { id: string; prev: number; next: number }[];
  newSpellSlots: { circle: number; prev: number; next: number }[];
  addedFeats: { level: number; featId: string; featAbility?: Ability; asiBonuses?: Partial<Record<Ability, number>> }[];
  addedSubclassId?: string;
  addedCantrips: ActionId[];
  addedSpells: ActionId[];
  addedPreparedSpells: ActionId[];
  addedArcanum: { circle: 6 | 7 | 8 | 9; spellId: ActionId }[];
  addedSpellMastery: ActionId[];
  addedSignatureSpells: ActionId[];
  addedInvocations: string[];
  addedMetamagic: string[];
  addedManeuvers: string[];
  addedExpertise: Skill[];
  addedMasteries: string[];
  upgradedEquipment: { slot: string; prev?: ItemDefId; next: ItemDefId }[];
  pendingChoices: { kind: string; level?: number; count: number }[];
}

function pending(content: ContentBundle, cls: ClassDef, before: Choices, from: number, d: CharacterDraft) {
  const result: LevelUpSummary['pendingChoices'] = [];
  let prev = before;
  for (let level = from + 1; level <= d.level; level++) {
    const next = levelOptions(content, cls, level, d);
    function add(kind: string, count = 1) {
      if (count > 0) result.push({ kind, level, count });
    }
    if (level === cls.subclassLevel && !d.subclassId) add('subclass');
    if (next.featLevels.includes(level)) add('feat');
    for (const [kind, field] of [
      ['cantrips', 'cantripLimit'],
      ['spells', 'spellLimit'],
      ['preparedSpells', 'preparedSpellLimit'],
      ['invocations', 'invocationLimit'],
      ['metamagic', 'metamagicLimit'],
      ['maneuvers', 'maneuverLimit'],
      ['expertise', 'expertiseLimit'],
      ['masteries', 'masteryLimit'],
      ['magicalDiscoveries', 'magicalDiscoveriesLimit'],
    ] as const)
      add(kind, next[field] - prev[field]);
    add('arcanum', next.arcanumChoices.length - prev.arcanumChoices.length);
    if (next.signatureOptions && !prev.signatureOptions) add('signatureSpells', 2);
    if (next.masteryOptions && !prev.masteryOptions) add('spellMastery', 2);
    for (const kind of [
      'fightingStyle',
      'secondFightingStyle',
      'divineOrder',
      'primalOrder',
      'blessedStrikes',
      'elementalFury',
      'elementalAffinity',
    ] as const) {
      const field = `${kind}Id` as const;
      if (next[field] && !prev[field]) add(kind);
    }
    if (next.studentSkill && !prev.studentSkill) add('studentSkill');
    if (next.savantPool.length && !prev.savantPool.length) add('savantSpells', Math.min(2, next.savantPool.length));
    prev = next;
  }
  return result;
}

/** Old saves omit some exact-count fields. Freeze their resolved values before changing the option pools. */
function retainImplicitChoices(d: CharacterDraft, o: Choices) {
  for (const field of [
    'fightingStyleId',
    'secondFightingStyleId',
    'originFeatId',
    'speciesLineageId',
    'divineOrderId',
    'primalOrderId',
    'blessedStrikesId',
    'elementalFuryId',
    'elementalAffinityId',
  ] as const) {
    if (o[field]) d[field] ??= o[field];
  }
  if (o.studentSkill) d.studentSkill ??= o.studentSkill;
  if (o.expertiseLimit) d.expertiseSkills ??= o.expertiseSkills;
  if (o.invocationLimit) d.invocationIds ??= o.invocationIds;
  if (o.maneuverLimit) d.maneuverIds ??= o.maneuverIds;
  if (o.metamagicLimit) d.metamagicIds ??= o.metamagicIds;
  if (o.preparedSpellLimit) d.preparedSpells ??= o.preparedSpells;
  if (o.savantPool.length) d.savantSpells ??= o.savantSpells;
  if (o.magicalDiscoveriesLimit) d.magicalDiscoveriesSpells ??= o.magicalDiscoveriesSpells;
}

const added = <T>(next: T[] = [], prev: T[] = []) => next.filter((id) => !prev.includes(id));

/** Manual mode intentionally returns an in-progress draft: exact-count choices must be completed before saving. */
export function autoLevelUpDraft(
  content: ContentBundle,
  draft: CharacterDraft,
  targetLevel: number,
  opts: LevelUpOptions = {},
): { draft: CharacterDraft; summary: LevelUpSummary } {
  const cls = content.classes[draft.classId];
  if (!cls) throw new Error('creator.unknownClass');
  const fromLevel = draft.level;
  const toLevel = Number.isFinite(targetLevel)
    ? Math.min(MAX_CHARACTER_LEVEL, Math.max(1, Math.trunc(targetLevel)))
    : fromLevel;
  const d = structuredClone(draft);
  const before = levelOptions(content, cls, fromLevel, draft);
  const fill = opts.autoFillChoices !== false;
  retainImplicitChoices(d, before);
  d.level = toLevel;
  // Subclass edits can change the eligible choices even when the level stays the same.
  reconcileProgression(content, d, fromLevel, fill, Boolean(opts.upgradeEquipment));
  const prev = computeCharacterPreview(draft, content);
  const next = computeCharacterPreview(d, content);
  const upgradedEquipment: LevelUpSummary['upgradedEquipment'] = [];
  if (d.equipment.body && d.equipment.body !== draft.equipment.body) {
    upgradedEquipment.push({ slot: 'body', prev: draft.equipment.body, next: d.equipment.body });
  }
  for (const id of d.consumables.slice(draft.consumables.length))
    upgradedEquipment.push({ slot: 'consumables', next: id });
  const addedFeats: LevelUpSummary['addedFeats'] = [];
  for (let level = fromLevel + 1; level <= toLevel; level++) {
    const slot = level === 4 ? d : d.extraFeats?.[level];
    if (!slot?.featId) continue;
    const { featId, featAbility, asiBonuses } = slot;
    addedFeats.push({ level, featId, ...(featAbility ? { featAbility } : {}), ...(asiBonuses ? { asiBonuses } : {}) });
  }
  const summary: LevelUpSummary = {
    fromLevel,
    toLevel,
    prevMaxHp: prev.maxHp,
    nextMaxHp: next.maxHp,
    hpDelta: next.maxHp - prev.maxHp,
    prevAc: prev.ac,
    nextAc: next.ac,
    prevPb: prev.proficiencyBonus,
    nextPb: next.proficiencyBonus,
    newFeatures: added(next.features, prev.features),
    resourceChanges: Object.keys({ ...prev.resourceMax, ...next.resourceMax })
      .map((id) => ({ id, prev: prev.resourceMax[id] ?? 0, next: next.resourceMax[id] ?? 0 }))
      .filter((pool) => pool.prev !== pool.next),
    newSpellSlots: Array.from({ length: Math.max(prev.spellSlots.length, next.spellSlots.length) }, (_, i) => ({
      circle: i + 1,
      prev: prev.spellSlots[i] ?? 0,
      next: next.spellSlots[i] ?? 0,
    })).filter((slot) => slot.next !== slot.prev),
    addedFeats,
    ...(d.subclassId && d.subclassId !== draft.subclassId ? { addedSubclassId: d.subclassId } : {}),
    addedCantrips: added(d.cantrips, draft.cantrips),
    addedSpells: added(d.spells, draft.spells),
    addedPreparedSpells: added(d.preparedSpells, draft.preparedSpells ?? before.preparedSpells),
    addedSignatureSpells: added(d.signatureSpells, draft.signatureSpells),
    addedSpellMastery: added(Object.values(d.spellMastery ?? {}), Object.values(draft.spellMastery ?? {})),
    addedArcanum: ([6, 7, 8, 9] as const).flatMap((circle) => {
      const spellId = d.mysticArcanum?.[circle];
      return spellId && draft.mysticArcanum?.[circle] !== spellId ? [{ circle, spellId }] : [];
    }),
    addedInvocations: added(d.invocationIds, before.invocationIds),
    addedMetamagic: added(d.metamagicIds, before.metamagicIds),
    addedManeuvers: added(d.maneuverIds, before.maneuverIds),
    addedExpertise: added(d.expertiseSkills, before.expertiseSkills),
    addedMasteries: added(d.weaponMasteries, draft.weaponMasteries),
    upgradedEquipment,
    pendingChoices: fill ? [] : pending(content, cls, before, fromLevel, d),
  };
  return { draft: d, summary };
}
