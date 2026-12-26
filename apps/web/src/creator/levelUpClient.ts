import type { CharacterDraft } from '@luprodo/game';
import * as gamePkg from '@luprodo/game';
import type { Ability, ActionId, ContentBundle, ItemDefId, Skill } from '@luprodo/rules';
import {
  equipmentOptions,
  fillNewlyUnlockedSpells,
  getFeatSlot,
  levelOptions,
  MAX_LEVEL,
  potionCount,
  potionId,
  setEquipment,
  setLevel,
  setPotions,
} from './draftOps';

export interface LevelUpOptions {
  upgradeEquipment?: boolean;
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
  newSpellSlots: { circle: number; prev: number; next: number }[];
  addedFeats: { level: number; featId: string; featAbility?: Ability; asiBonuses?: Partial<Record<Ability, number>> }[];
  addedSubclassId?: string;
  addedCantrips: ActionId[];
  addedSpells: ActionId[];
  addedPreparedSpells: ActionId[];
  addedArcanum: { circle: 6 | 7 | 8; spellId: ActionId }[];
  addedInvocations: string[];
  addedMetamagic: string[];
  addedManeuvers: string[];
  addedExpertise: Skill[];
  addedMasteries: string[];
  upgradedEquipment: { slot: string; prev?: ItemDefId; next: ItemDefId }[];
  pendingChoices: { kind: string; level?: number; count: number }[];
}
export type LevelResult = { draft: CharacterDraft; summary: LevelUpSummary };
const added = <T>(next: T[] = [], prev: T[] = []) => next.filter((id) => !prev.includes(id));

// Fill in level order so a long jump builds a usable book across circles, not just top-tier spells.
function fill(content: ContentBundle, d: CharacterDraft) {
  const o = levelOptions(content, d);
  if (!o) return d;
  const spells = (picked: string[] = [], pool: string[], cap: number, exclude: string[] = []) =>
    fillNewlyUnlockedSpells(content, picked, pool, [...o.alwaysPreparedSpells, ...exclude], cap, cap);
  const book = spells(d.spells, o.spells, o.spellLimit, [...o.savantSpells, ...(d.magicalDiscoveriesSpells ?? [])]);
  return {
    ...d,
    weaponMasteries: [...new Set([...d.weaponMasteries, ...o.masteries])].slice(0, o.masteryLimit),
    cantrips: spells(d.cantrips, o.cantrips, o.cantripLimit),
    spells: book,
    ...(o.preparedSpellLimit
      ? { preparedSpells: spells(d.preparedSpells, [...book, ...o.savantSpells], o.preparedSpellLimit) }
      : {}),
    ...(o.magicalDiscoveriesLimit
      ? {
          magicalDiscoveriesSpells: spells(
            d.magicalDiscoveriesSpells,
            o.magicalDiscoveriesOptions,
            o.magicalDiscoveriesLimit,
            book,
          ),
        }
      : {}),
  };
}

function upgrade(content: ContentBundle, d: CharacterDraft, changes: LevelUpSummary['upgradedEquipment']) {
  const tier = d.level >= 11 ? 3 : d.level >= 5 ? 2 : 1;
  const prev = d.equipment.body;
  if (tier > 1 && prev) {
    const base = gamePkg.computeCharacterPreview(d, content);
    let best = base.ac;
    for (const item of equipmentOptions(content, d, 'body')) {
      if (item.id === prev || (item.armor?.strReq ?? 0) > base.abilities.str) continue;
      const candidate = setEquipment(content, d, 'body', item.id);
      const { ac } = gamePkg.computeCharacterPreview(candidate, content);
      if (ac > best) {
        best = ac;
        d = candidate;
      }
    }
    if (d.equipment.body && prev !== d.equipment.body) changes.push({ slot: 'body', prev, next: d.equipment.body });
  }
  const potion = potionId(content);
  const count = potionCount(content, d);
  const total = Math.min(tier, 20 - d.consumables.length + count);
  if (potion && count < total) {
    d = setPotions(content, d, total);
    for (let i = count; i < total; i++) changes.push({ slot: 'consumables', next: potion });
  }
  return d;
}

export const trainingFields = [
  'fightingStyleId',
  'secondFightingStyleId',
  'divineOrderId',
  'primalOrderId',
  'blessedStrikesId',
  'elementalAffinityId',
  'elementalFuryId',
  'studentSkill',
] as const;

function pending(
  content: ContentBundle,
  before: CharacterDraft,
  after: CharacterDraft,
): LevelUpSummary['pendingChoices'] {
  const a = levelOptions(content, before);
  const b = levelOptions(content, after);
  const result: LevelUpSummary['pendingChoices'] = [];
  if (!a || !b) return result;
  const add = (kind: string, count = 1) => {
    if (count > 0) result.push({ kind, count, level: after.level });
  };
  if (after.level === content.classes[after.classId]?.subclassLevel && !after.subclassId) add('subclass');
  if (b.featLevels.includes(after.level)) add('feat');
  for (const field of trainingFields) if (b[field] && !a[field]) add(field);
  for (const { circle } of b.arcanumChoices) if (!a.mysticArcanum[circle]) add(`mysticArcanum${circle}`);
  for (const field of [
    'maneuver',
    'invocation',
    'metamagic',
    'expertise',
    'mastery',
    'cantrip',
    'spell',
    'preparedSpell',
    'magicalDiscoveries',
  ] as const) {
    const key = `${field}Limit` as const;
    add(field, b[key] - a[key]);
  }
  if (!a.savantPool.length && b.savantPool.length) add('savantSpells', b.savantSpells.length);
  return result;
}

export function fallbackLevelUpDraft(
  content: ContentBundle,
  draft: CharacterDraft,
  targetLevel: number,
  opts: LevelUpOptions = {},
): LevelResult {
  const target = Number.isFinite(targetLevel) ? Math.min(MAX_LEVEL, Math.trunc(targetLevel)) : draft.level;
  const pendingChoices: LevelUpSummary['pendingChoices'] = [];
  const upgradedEquipment: LevelUpSummary['upgradedEquipment'] = [];
  let next = target < draft.level ? setLevel(content, draft, target) : draft;
  for (let level = draft.level + 1; level <= target; level++) {
    if (opts.autoFillChoices === false) {
      const raised = { ...next, level };
      pendingChoices.push(...pending(content, next, raised));
      next = raised;
    } else next = fill(content, setLevel(content, next, level));
  }
  if (opts.upgradeEquipment && next.level > draft.level) next = upgrade(content, next, upgradedEquipment);
  const prev = gamePkg.computeCharacterPreview(draft, content);
  const cur = gamePkg.computeCharacterPreview(next, content);
  const o = levelOptions(content, next);
  const summary: LevelUpSummary = {
    fromLevel: draft.level,
    toLevel: next.level,
    prevMaxHp: prev.maxHp,
    nextMaxHp: cur.maxHp,
    hpDelta: cur.maxHp - prev.maxHp,
    prevAc: prev.ac,
    nextAc: cur.ac,
    prevPb: prev.proficiencyBonus,
    nextPb: cur.proficiencyBonus,
    newFeatures: added(cur.features, prev.features),
    newSpellSlots: Array.from({ length: Math.max(prev.spellSlots.length, cur.spellSlots.length) }, (_, i) => ({
      circle: i + 1,
      prev: prev.spellSlots[i] ?? 0,
      next: cur.spellSlots[i] ?? 0,
    })).filter((s) => s.next !== s.prev),
    addedFeats: (o?.featLevels ?? []).flatMap((level) => {
      const slot = getFeatSlot(next, level);
      return level > draft.level && slot.featId ? [{ level, ...slot, featId: slot.featId }] : [];
    }),
    ...(next.subclassId && next.subclassId !== draft.subclassId ? { addedSubclassId: next.subclassId } : {}),
    addedCantrips: added(next.cantrips, draft.cantrips),
    addedSpells: added(next.spells, draft.spells),
    addedPreparedSpells: added(next.preparedSpells, draft.preparedSpells),
    addedArcanum: ([6, 7, 8] as const).flatMap((circle) => {
      const spellId = next.mysticArcanum?.[circle];
      return spellId && draft.mysticArcanum?.[circle] !== spellId ? [{ circle, spellId }] : [];
    }),
    addedInvocations: added(next.invocationIds, draft.invocationIds),
    addedMetamagic: added(next.metamagicIds, draft.metamagicIds),
    addedManeuvers: added(next.maneuverIds, draft.maneuverIds),
    addedExpertise: added(next.expertiseSkills, draft.expertiseSkills),
    addedMasteries: added(next.weaponMasteries, draft.weaponMasteries),
    upgradedEquipment,
    pendingChoices,
  };
  return { draft: next, summary };
}

export function autoLevelUpDraft(
  content: ContentBundle,
  draft: CharacterDraft,
  targetLevel: number,
  opts?: LevelUpOptions,
): LevelResult {
  const engine = (gamePkg as { autoLevelUpDraft?: typeof fallbackLevelUpDraft }).autoLevelUpDraft;
  return (engine ?? fallbackLevelUpDraft)(content, draft, targetLevel, opts);
}
