import {
  ABILITIES,
  type Ability,
  type ActionId,
  abilityMod,
  type ContentBundle,
  type Creature,
  type CreatureTemplate,
  collectModifiers,
  evaluateValue,
  INVOCATION_PREREQUISITE,
  type ItemDefId,
  ownActions,
  queries,
  reactionsOf,
  SKILL_ABILITY,
  type Skill,
} from '@luprodo/rules';
import { initiativeBonus } from '../client/common';
import { type CharacterAppearance, inferOutfitStyle, isCharacterAppearance, sanitizeAppearance } from './appearance';
import {
  abilityRecord,
  checkFeatPrerequisite,
  defaultAsiFor,
  equipmentAllowed,
  type FeatSlotSelection,
  inspectTemplate,
  type LevelSelections,
  levelOptions,
  MAX_CHARACTER_LEVEL,
  type Slot,
  skills,
  slotNames,
  unique,
  wizardMastery,
  wizardSignatures,
} from './catalog';
import { applyRelics, magicItemError } from './magicItems';
import { chooseSpells, iconicBoons, profiles } from './presetProfiles';

export {
  ATTUNEMENT_LIMIT,
  attunementCount,
  healingFormula,
  MAGIC_ITEM_OPTIONS,
  MAGIC_ITEMS,
  type MagicItem,
  magicItemError,
  relicActive,
  relicKey,
  selectedRelics,
} from './magicItems';
export { decodeCharacterCode, encodeCharacterCode } from './shareCode';

import { bardStarter, reconcileProgression } from './progression';

export {
  CREATOR_LEVELS,
  type CreatorCatalog,
  checkFeatPrerequisite,
  FEAT_PREREQUISITES,
  type FeatPrerequisite,
  type FeatSlotSelection,
  getCreatorCatalog,
  INVOCATION_MIN_LEVEL,
  type LevelOptions,
  type LevelSelections,
  levelOptions,
  MAX_CHARACTER_LEVEL,
  MAX_PLAYABLE_LEVEL,
  type ResolvedFeatSlot,
  spellLevel,
} from './catalog';

export type AbilityMethod = 'pointBuy' | 'standardArray';
export type BackgroundBonusMode = '2-1' | '1-1-1';
export interface CharacterDraft extends LevelSelections {
  id: string;
  name: string;
  speciesId: string;
  backgroundId: string;
  classId: string;
  /** Starter preference only: no subclass grants before level 3. */
  plannedBardCollege?: 'dance' | 'valor';
  asiBonuses?: Partial<Record<Ability, number>>;
  level: number;
  abilityMethod: AbilityMethod;
  baseAbilities: Record<Ability, number>;
  backgroundBonuses: Partial<Record<Ability, number>>;
  skills: Skill[];
  weaponMasteries: string[];
  cantrips: ActionId[];
  /** Wizard spellbook; for other classes these are the active elective spells. */
  spells: ActionId[];
  equipment: Partial<Record<Slot, ItemDefId>>;
  consumables: ItemDefId[];
  magicItems?: string[];
  /** Public build notes; private tabletop session notes are not shared by default. */
  notes?: string;
  appearance: CharacterAppearance;
}
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_COSTS: Readonly<Record<number, number>> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
export function pointBuySpent(base: Record<Ability, number>) {
  let spent = 0;
  let valid = true;
  for (const a of ABILITIES) {
    const n = base?.[a];
    if (!Number.isInteger(n) || n < 8 || n > 15) valid = false;
    else spent += POINT_BUY_COSTS[n] ?? 0;
  }
  return { spent, remaining: POINT_BUY_BUDGET - spent, valid: valid && spent <= POINT_BUY_BUDGET };
}
export function sanitizeCharacterName(name: string) {
  return Array.from(name.replace(/[\p{Cc}<>\u202a-\u202e\u2066-\u2069]/gu, '').trim())
    .slice(0, 32)
    .join('')
    .trim();
}
export interface ValidationError {
  field: string;
  code: string;
  params?: Record<string, string | number>;
}
export interface ValidationResult {
  ok: boolean;
  errors: ValidationError[];
  warnings?: ValidationError[];
}
const record = (o: unknown): o is Record<string, unknown> => o !== null && typeof o === 'object' && !Array.isArray(o);
const known = (o: object, id: unknown) => typeof id === 'string' && Object.hasOwn(o, id);

const featTradition = (id: string) => (id === 'magicInitiate' ? 'magicInitiateWizard' : id);

function plainObject(value: unknown): value is Record<string, unknown> {
  return record(value) && [null, Object.prototype].includes(Object.getPrototypeOf(value));
}

/** At the final ASI, finish the main stat first, then improve two modifiers if possible. */
export function finalAsi(totals: Record<Ability, number>, primary: readonly Ability[]) {
  const order = unique<Ability>([...primary, 'con', 'dex', 'wis', ...ABILITIES]);
  const main = primary[0];
  const [a, b] = order.filter((k) => totals[k] < 20 && totals[k] % 2 === 1);
  if (a && b && (!main || totals[main] === 20 || a === main))
    return { [a]: 1, [b]: 1 } as Partial<Record<Ability, number>>;
  return defaultAsiFor(totals, order);
}
function validAsiDistribution(values: unknown): values is Partial<Record<Ability, number>> {
  if (!record(values) || !abilityMap(values)) return false;
  const nums = Object.values(values as Record<string, unknown>);
  return nums.every((n) => n === 1 || n === 2) && nums.reduce<number>((a, b) => a + (b as number), 0) === 2;
}

function abilityMap(value: object) {
  return (
    record(value) &&
    [null, Object.prototype].includes(Object.getPrototypeOf(value)) &&
    Reflect.ownKeys(value).every(
      (key) => ABILITIES.includes(key as Ability) && Object.prototype.propertyIsEnumerable.call(value, key),
    )
  );
}

export function validateCharacterDraft(d: CharacterDraft, content: ContentBundle): ValidationResult {
  const errors: ValidationError[] = [];
  const error = (field: string, code: string, params?: ValidationError['params']) =>
    errors.push({ field, code, ...(params ? { params } : {}) });
  if (!record(d)) return { ok: false, errors: [{ field: 'draft', code: 'invalid' }] };
  if (
    typeof d.id !== 'string' ||
    !/^[a-z0-9_-]{1,40}$/.test(d.id) ||
    Object.hasOwn(Object.prototype, d.id) ||
    d.id === 'prototype'
  )
    error('id', 'invalidSlug');
  if (typeof d.name !== 'string' || !d.name || sanitizeCharacterName(d.name) !== d.name) error('name', 'invalidName');
  const relicError = magicItemError(d.magicItems);
  if (relicError) error('magicItems', relicError);
  if (d.notes !== undefined && (typeof d.notes !== 'string' || d.notes.length > 20000)) error('notes', 'invalid');
  if (!isCharacterAppearance(d.appearance)) error('appearance', 'invalid');
  if (!known(content.classes, d.classId)) error('classId', 'unknown');
  if (!known(content.species, d.speciesId)) error('speciesId', 'unknown');
  if (!known(content.backgrounds, d.backgroundId)) error('backgroundId', 'unknown');
  if (!Number.isInteger(d.level) || d.level < 1 || d.level > MAX_CHARACTER_LEVEL) error('level', 'outOfRange');
  const base = d.baseAbilities;
  if (!abilityMap(base) || !ABILITIES.every((a) => Object.hasOwn(base, a) && Number.isInteger(base[a])))
    error('baseAbilities', 'invalid');
  else if (d.abilityMethod === 'standardArray') {
    if (
      ABILITIES.map((a) => base[a])
        .sort((a, b) => b - a)
        .join() !== STANDARD_ARRAY.join()
    )
      error('baseAbilities', 'standardArray');
  } else if (d.abilityMethod === 'pointBuy') {
    if (!pointBuySpent(base).valid) error('baseAbilities', 'pointBuy', { budget: POINT_BUY_BUDGET });
  } else error('abilityMethod', 'invalid');
  const cls = known(content.classes, d.classId) ? content.classes[d.classId] : undefined;
  const bg = known(content.backgrounds, d.backgroundId) ? content.backgrounds[d.backgroundId] : undefined;
  if (!cls || !bg || errors.some((e) => e.field === 'level')) return { ok: false, errors };
  const bonuses = d.backgroundBonuses;
  if (
    !abilityMap(bonuses) ||
    Object.entries(bonuses).some(
      ([a, n]) => !bg.abilities.includes(a as Ability) || !Number.isInteger(n) || n < 0 || n > 2,
    ) ||
    Object.values(bonuses).reduce((a, b) => a + b, 0) !== 3
  )
    error('backgroundBonuses', 'invalidDistribution');
  if (
    d.subclassId !== undefined &&
    (d.level < cls.subclassLevel ||
      !known(content.subclasses, d.subclassId) ||
      content.subclasses[d.subclassId]?.classId !== cls.id)
  )
    error('subclassId', 'unavailable');
  const opts = levelOptions(content, cls, d.level, d);
  for (const [field, allowed] of [
    ['featId', opts.featSlots.find((s) => s.level === 4)?.options ?? []],
    ['featAbility', opts.featAbilities],
    ['fightingStyleId', opts.fightingStyles],
    ['secondFightingStyleId', opts.secondFightingStyles],
    ['divineOrderId', opts.divineOrders],
    ['primalOrderId', opts.primalOrders],
    ['blessedStrikesId', opts.blessedStrikesOptions],
    ['elementalFuryId', opts.elementalFuryOptions],
    ['elementalAffinityId', opts.elementalAffinityOptions],
    ['speciesLineageId', opts.speciesLineages],
    ['originFeatId', opts.originFeats],
  ] as const) {
    const value = d[field];
    if (value !== undefined && !allowed.some((id) => id === value)) error(field, 'unavailable');
  }
  if (d.asiBonuses !== undefined) {
    if (d.featId !== 'asi' || !validAsiDistribution(d.asiBonuses)) error('asiBonuses', 'invalidDistribution');
  }
  const extraFeatLevels = opts.featLevels.filter((lvl) => lvl !== 4);
  if (d.extraFeats !== undefined) {
    if (!plainObject(d.extraFeats)) {
      error('extraFeats', 'invalid');
    } else {
      for (const [key, rawSlot] of Object.entries(d.extraFeats)) {
        const lvl = Number(key);
        if (!Number.isInteger(lvl) || String(lvl) !== key || !extraFeatLevels.includes(lvl)) {
          error('extraFeats', 'unavailable');
          continue;
        }
        if (!plainObject(rawSlot)) {
          error(`extraFeats.${lvl}`, 'invalid');
          continue;
        }
        const slot = rawSlot as FeatSlotSelection;
        const resolvedSlot = opts.featSlots.find((s) => s.level === lvl);
        if (slot.featId !== undefined && !resolvedSlot?.options.includes(slot.featId)) {
          error(`extraFeats.${lvl}.featId`, 'unavailable');
        }
        if (slot.featAbility !== undefined && !resolvedSlot?.featAbilities.includes(slot.featAbility)) {
          error(`extraFeats.${lvl}.featAbility`, 'unavailable');
        }
        if (slot.asiBonuses !== undefined) {
          if (slot.featId !== 'asi' || !validAsiDistribution(slot.asiBonuses)) {
            error(`extraFeats.${lvl}.asiBonuses`, 'invalidDistribution');
          }
        }
      }
    }
  }
  const seenFeats = new Set<string>();
  if (bg.originFeat) seenFeats.add(featTradition(bg.originFeat));
  if (opts.originFeatId) seenFeats.add(featTradition(opts.originFeatId));
  const sub =
    typeof d.subclassId === 'string' && d.level >= cls.subclassLevel ? content.subclasses[d.subclassId] : undefined;
  const hasSpellcastingFeature = Boolean(cls.spellcasting || (sub?.classId === cls.id && sub.spellcasting));
  const baseValid = abilityMap(base) && ABILITIES.every((a) => Object.hasOwn(base, a) && Number.isInteger(base[a]));
  const bonusValid = abilityMap(bonuses);
  const totals =
    baseValid && bonusValid
      ? abilityRecord((a) => base[a] + (Number.isInteger(bonuses[a]) ? (bonuses[a] ?? 0) : 0))
      : undefined;
  for (const slot of opts.featSlots) {
    if (slot.featId && slot.featId !== 'asi') {
      const featField = slot.level === 4 ? 'featId' : `extraFeats.${slot.level}.featId`;
      const key = featTradition(slot.featId);
      if (seenFeats.has(key)) {
        error(featField, 'duplicateFeat');
      } else {
        seenFeats.add(key);
      }
      if (
        !checkFeatPrerequisite(slot.featId, {
          spellcasting: hasSpellcastingFeature,
          armor: opts.armor,
          ...(totals ? { abilities: totals } : {}),
        })
      ) {
        error(featField, 'unavailable');
      }
    }
    if (!totals) continue;
    if (slot.featId === 'asi') {
      const rawAsi = slot.level === 4 ? d.asiBonuses : d.extraFeats?.[slot.level]?.asiBonuses;
      const slotAsi = validAsiDistribution(rawAsi)
        ? rawAsi
        : slot.level === 4
          ? { [cls.primary[0] ?? 'str']: 2 }
          : defaultAsiFor(totals, cls.primary);
      let overflow = false;
      for (const a of ABILITIES) {
        const add = slotAsi[a] ?? 0;
        if (add > 0) {
          totals[a] += add;
          if (totals[a] > 20) overflow = true;
        }
      }
      if (overflow) error(slot.level === 4 ? 'asiBonuses' : `extraFeats.${slot.level}.asiBonuses`, 'outOfRange');
    } else if (slot.featId && slot.featAbility) {
      totals[slot.featAbility] = Math.min(slot.abilityCap, totals[slot.featAbility] + 1);
    }
  }
  const check = (field: keyof CharacterDraft, choices: string[], limit: number, exact = false) => {
    const values = d[field];
    if (exact && values === undefined) return; // implicit v1 defaults, never replace explicit selections
    if (
      !Array.isArray(values) ||
      (exact ? values.length !== limit : values.length > limit) ||
      new Set(values).size !== values.length ||
      values.some((v) => !choices.includes(v))
    )
      error(field, 'invalidSelection', { limit });
  };
  check('maneuverIds', opts.maneuvers, opts.maneuverLimit, true);
  check('invocationIds', opts.invocations, opts.invocationLimit, true);
  for (const id of opts.invocationIds) {
    const feature = INVOCATION_PREREQUISITE[id];
    if (feature && !opts.invocationIds.includes(feature)) error('invocationIds', 'required', { feature });
  }
  check('metamagicIds', opts.metamagic, opts.metamagicLimit, true);
  check('expertiseSkills', opts.expertiseOptions, opts.expertiseLimit, true);
  const skillCount = opts.skillCount + bg.skills.length;
  check('skills', opts.extraSkillCount ? skills : [...opts.skills, ...bg.skills], skillCount + opts.extraSkillCount);
  if (Array.isArray(d.skills)) {
    const classPicks = d.skills.filter((s) => !bg.skills.includes(s) && opts.skills.includes(s));
    if (classPicks.length < opts.skillCount || bg.skills.some((s) => !d.skills.includes(s as Skill)))
      error('skills', 'required', { count: skillCount });
  }
  check('weaponMasteries', opts.masteries, opts.masteryLimit);
  check('cantrips', opts.cantrips, opts.cantripLimit);
  check('spells', opts.spells, opts.spellLimit);
  if (opts.signatureOptions || d.signatureSpells !== undefined) {
    if (!opts.signatureOptions || !Array.isArray(d.signatureSpells)) error('signatureSpells', 'required', { count: 2 });
    else check('signatureSpells', opts.signatureOptions, 2, true);
  }
  if (d.energyResistances !== undefined) {
    if (!opts.features.includes('boonOfEnergyResistance')) error('energyResistances', 'unavailable');
    else check('energyResistances', opts.energyOptions, 2, true);
  }
  if (
    d.boonExpertise !== undefined &&
    (!opts.features.includes('boonOfSkill') || !opts.boonExpertiseOptions.includes(d.boonExpertise))
  )
    error('boonExpertise', 'unavailable');
  const mastery = d.spellMastery;
  if (opts.masteryOptions || mastery !== undefined) {
    if (
      !opts.masteryOptions ||
      !plainObject(mastery) ||
      Reflect.ownKeys(mastery).length !== 2 ||
      !([1, 2] as const).every(
        (circle) =>
          Object.prototype.propertyIsEnumerable.call(mastery, circle) &&
          opts.masteryOptions?.[circle].includes(mastery[circle]),
      )
    )
      error('spellMastery', 'invalidSelection', { limit: 2 });
  }
  const arcana = d.mysticArcanum;
  if (opts.arcanumChoices.length || arcana !== undefined) {
    if (
      !opts.arcanumChoices.length ||
      !plainObject(arcana) ||
      Reflect.ownKeys(arcana).length !== opts.arcanumChoices.length ||
      opts.arcanumChoices.some(({ circle, options }) => {
        const id = arcana[circle];
        return !Object.prototype.propertyIsEnumerable.call(arcana, circle) || !id || !options.includes(id);
      })
    )
      error('mysticArcanum', 'invalidSelection', { limit: opts.arcanumChoices.length });
  }
  if (d.studentSkill !== undefined && !opts.studentOptions.includes(d.studentSkill))
    error('studentSkill', 'invalidSelection', { limit: 1 });
  if (d.savantSpells !== undefined) {
    if (!opts.features.includes('evocationSavant')) error('savantSpells', 'unavailable');
    else check('savantSpells', opts.savantPool, Math.min(2, opts.savantPool.length), true);
  }
  if (d.preparedSpells !== undefined) {
    if (!opts.preparedSpellLimit) error('preparedSpells', 'unavailable');
    // A changed feat may now grant a book pick for free; the catalog skips that overlap.
    else
      check(
        'preparedSpells',
        Array.isArray(d.spells) ? [...d.spells, ...opts.savantSpells] : [],
        opts.preparedSpellLimit,
      );
  }
  if (d.magicalDiscoveriesSpells !== undefined) {
    check('magicalDiscoveriesSpells', opts.magicalDiscoveriesOptions, opts.magicalDiscoveriesLimit);
    if (Array.isArray(d.spells) && Array.isArray(d.magicalDiscoveriesSpells)) {
      const spellSet = new Set(d.spells);
      if (d.magicalDiscoveriesSpells.some((id) => spellSet.has(id))) {
        error('magicalDiscoveriesSpells', 'invalidSelection', { limit: opts.magicalDiscoveriesLimit });
      }
    }
  }
  if (!record(d.equipment)) error('equipment', 'invalid');
  else {
    for (const [key, id] of Object.entries(d.equipment)) {
      const slot = key as Slot;
      if (!slotNames.includes(slot) || !known(content.items, id) || !equipmentAllowed(slot, id, content, opts))
        error(`equipment.${slot}`, 'wrongSlot');
    }
    if (
      d.equipment.offHand &&
      typeof d.equipment.mainHand === 'string' &&
      content.items[d.equipment.mainHand]?.weapon?.properties.includes('twoHanded')
    )
      error('equipment.offHand', 'twoHanded');
  }
  if (
    !Array.isArray(d.consumables) ||
    d.consumables.length > 20 ||
    d.consumables.some((id) => !known(content.items, id) || content.items[id]?.kind !== 'consumable')
  )
    error('consumables', 'invalid');
  // Keep old subclass-less imports playable, but surface the missing mandatory pick to editors.
  const missingSubclass = d.level >= cls.subclassLevel && d.subclassId === undefined;
  return {
    ok: !errors.length,
    errors,
    ...(missingSubclass ? { warnings: [{ field: 'subclassId', code: 'required' }] } : {}),
  };
}

const commonActions = [
  'unarmedStrike',
  'shove',
  'grapple',
  'dash',
  'disengage',
  'dodge',
  'help',
  'hide',
  'search',
  'jump',
  'escapeGrapple',
  'drinkPotion',
];
function assemble(d: CharacterDraft, content: ContentBundle): CreatureTemplate {
  const cls = content.classes[d.classId];
  const species = content.species[d.speciesId];
  const bg = content.backgrounds[d.backgroundId];
  if (!cls || !species || !bg) throw new Error('creator.unknownOrigin');
  const opts = levelOptions(content, cls, d.level, d);
  const abilities = abilityRecord(
    (a) => d.baseAbilities[a] + (Object.hasOwn(d.backgroundBonuses, a) ? (d.backgroundBonuses[a] ?? 0) : 0),
  );
  const tracked = { ...abilities };
  for (const slot of opts.featSlots) {
    if (slot.featId === 'asi') {
      const slotAsi =
        slot.asiBonuses ??
        (slot.level === 4 && tracked[cls.primary[0] ?? 'str'] + 2 <= 20
          ? { [cls.primary[0] ?? 'str']: 2 }
          : defaultAsiFor(tracked, cls.primary));
      for (const a of ABILITIES) {
        const add = slotAsi[a] ?? 0;
        if (add > 0) {
          abilities[a] = Math.min(20, abilities[a] + add);
          tracked[a] = Math.min(20, tracked[a] + add);
        }
      }
    } else if (slot.featId && slot.featAbility) {
      // Sharpshooter and Crossbow Expert already raise DEX in effectiveScore.
      const featureMod = content.features[slot.featId]?.modifiers?.some(
        (m) => m.m === 'ability' && m.ability === slot.featAbility && m.add === 1,
      );
      if (!featureMod) abilities[slot.featAbility] = Math.min(slot.abilityCap, abilities[slot.featAbility] + 1);
      tracked[slot.featAbility] = Math.min(slot.abilityCap, tracked[slot.featAbility] + 1);
    }
  }
  const { features } = opts;
  const epicBoonIds = features.filter((id) => opts.epicBoons.includes(id));
  const irresistibleAbility = opts.featSlots.find((s) => s.featId === 'boonOfIrresistibleOffense')?.featAbility;
  const resilientAbility = opts.featSlots.find((s) => s.featId === 'resilient')?.featAbility;
  const telekineticAbility = opts.featSlots.find((s) => s.featId === 'telekinetic')?.featAbility;
  // Equipment never qualifies a character for feats. Apply floors after advancement but before HP and grants.
  if (d.magicItems?.includes('amuletOfHealth')) abilities.con = Math.max(19, abilities.con);
  if (d.magicItems?.includes('beltOfHillGiantStrength')) abilities.str = Math.max(21, abilities.str);
  const con = abilityMod(abilities.con);
  const ranks: Creature['proficiencies']['skills'] = Object.fromEntries(
    opts.proficientSkills.map((s) => [s, 1 as const]),
  );
  for (const s of opts.expertiseSkills) ranks[s] = 2;
  if (features.includes('boonOfSkill')) {
    for (const s of skills) ranks[s] ||= 1;
    const expertise = d.boonExpertise ?? opts.boonExpertiseOptions[0];
    if (expertise) ranks[expertise] = 2;
  }
  const eq = d.equipment;
  const ranged = content.items[eq.ranged ?? '']?.weapon;
  const discoverySpells = d.magicalDiscoveriesSpells ?? opts.magicalDiscoveriesSpells;
  const activeSpells = opts.preparedSpellLimit ? opts.preparedSpells : d.spells;
  const signatures = opts.signatureSpells ?? [];
  const actions = unique([
    ...d.cantrips,
    ...activeSpells,
    ...Object.values(opts.mysticArcanum),
    ...Object.values(opts.spellMastery ?? {}),
    ...signatures,
    ...discoverySpells,
    ...(eq.mainHand ? ['meleeAttack'] : []),
    ...(ranged ? [ranged.range === 'ranged' ? 'rangedAttack' : 'throw'] : []),
    ...(content.items[eq.offHand ?? '']?.weapon ? ['offhandAttack'] : []),
    // Leave this conditional grant to ownActions: a campaign level-up can replace it mid-save.
    ...opts.grantedActions.filter((id) => id !== 'summonPrimalBeast'),
    ...commonActions,
  ]).filter((id) => !!content.actions[id]);
  const reactions = unique([
    'opportunityAttack',
    ...signatures,
    ...activeSpells,
    ...discoverySpells,
    ...opts.grantedReactions,
  ]).filter((id) => !!content.reactions[id]);
  const resources: Creature['resources'] = {};
  const template: CreatureTemplate = {
    id: d.id,
    source: 'original',
    license: 'project',
    name: `creator.${d.id}.name`,
    kind: 'character',
    size: species.size[0] ?? 'medium',
    creatureType: 'humanoid',
    abilities,
    speed: { ...species.speed },
    species: species.id,
    background: bg.id,
    classes: [{ classId: cls.id, level: d.level, ...(d.subclassId ? { subclassId: d.subclassId } : {}) }],
    hp: { max: cls.hitDie + con + (d.level - 1) * Math.max(1, cls.hitDie / 2 + 1 + con) },
    proficiencies: {
      saves:
        cls.id === 'monk' && d.level >= 14
          ? [...ABILITIES]
          : unique([
              ...cls.saves,
              ...(resilientAbility ? [resilientAbility] : []),
              ...(features.includes('slipperyMind') ? (['wis', 'cha'] as const) : []),
            ]),
      skills: ranks,
      weapons: opts.weapons,
      armor: opts.armor,
    },
    features,
    actions,
    reactions,
    resources,
    weaponMasteries: [...d.weaponMasteries],
    equipment: { ...eq },
    inventory: [...d.consumables, ...(cls.id === 'rogue' && content.items.poisonersKit ? ['poisonersKit'] : [])],
    // Reuse a registered rig, never the source character's stats, equipment or identity.
    modelKey: classArt(content, cls.id)?.modelKey ?? `custom-${cls.id}`,
    ...(epicBoonIds.length ? { epicBoonIds } : {}),
    ...(irresistibleAbility === 'str' || irresistibleAbility === 'dex' ? { irresistibleAbility } : {}),
    ...(features.includes('boonOfEnergyResistance')
      ? { energyResistances: d.energyResistances ?? opts.energyOptions.slice(0, 2) }
      : {}),
    ...(signatures.length === 2 ? { signatureSpells: signatures } : {}),
    ...(resilientAbility ? { resilientAbility } : {}),
    ...(telekineticAbility ? { telekineticAbility } : {}),
    ...(opts.arcanumChoices.length ? { mysticArcanum: opts.mysticArcanum } : {}),
    ...(opts.spellMastery ? { spellMastery: opts.spellMastery } : {}),
    ...(opts.preparedSpellLimit
      ? { spellbook: [...d.spells, ...opts.savantSpells], preparedSpells: [...activeSpells] }
      : {}),
    ...(opts.spellcastingAbility ? { spellcasting: { ability: opts.spellcastingAbility } } : {}),
    portrait: d.appearance.portraitId,
  };
  const ctx = inspectTemplate(template, content);
  // Primal Champion is a rules modifier, not a second permanent increase to the raw scores.
  if (cls.id === 'barbarian' && d.level === 20) {
    const effectiveCon = queries.abilityScore(ctx.state, ctx.roles.self, ctx.content, 'con');
    template.hp.max += d.level * (abilityMod(effectiveCon) - con);
  }
  for (const { mod } of collectModifiers(ctx.state, ctx.roles.self, ctx.content)) {
    if (mod.m === 'hpMax') template.hp.max += evaluateValue(mod.add, ctx);
  }
  for (const { res, max: expr } of opts.resourceGrants) {
    const max = Math.max(resources[res]?.max ?? 0, evaluateValue(expr, ctx));
    if (max > 0) resources[res] = { current: max, max };
  }
  if (opts.spellSlots.length) {
    const max = opts.spellSlots.reduce((a, b) => a + b, 0);
    resources.spellSlot = { current: max, max, byLevel: opts.spellSlots, byLevelMax: [...opts.spellSlots] };
  }
  if (d.magicItems?.length) applyRelics(d, content, template);
  return template;
}
export function buildCreatureTemplate(draft: CharacterDraft, content: ContentBundle): CreatureTemplate {
  const validation = validateCharacterDraft(draft, content);
  if (!validation.ok) throw new Error(`creator.invalidDraft: ${JSON.stringify(validation.errors)}`);
  return assemble(draft, content);
}

function isolatedDefinitions(draft: CharacterDraft, bundle: ContentBundle) {
  return draft.magicItems?.length
    ? { ...bundle, features: { ...bundle.features }, items: { ...bundle.items }, actions: { ...bundle.actions } }
    : bundle;
}

/** A standalone unit plus the definitions it needs, without installing relics in the caller's bundle. */
export function compileDraftToUnit(draft: CharacterDraft, bundle: ContentBundle) {
  const content = isolatedDefinitions(draft, bundle);
  const template = buildCreatureTemplate(draft, content);
  return { template, content: { ...content, creatures: { ...content.creatures, [template.id]: template } } };
}

/** Preview also works mid-edit, e.g. before all points have been redistributed. */
export function computeCharacterPreview(draft: CharacterDraft, bundle: ContentBundle) {
  bundle = isolatedDefinitions(draft, bundle);
  const t = assemble(draft, bundle);
  const {
    state,
    content,
    roles: { self: id },
  } = inspectTemplate(t, bundle);
  const actor = state.entities[id];
  if (!actor) throw new Error('creator.missingPreview');
  const abilities = abilityRecord((a) => queries.abilityScore(state, id, content, a));
  const spellDc = queries.spellSaveDc(state, id, content);
  return {
    abilities,
    mods: abilityRecord((a) => abilityMod(abilities[a])),
    proficiencyBonus: queries.pb(state, id, content),
    maxHp: t.hp.max,
    ac: queries.ac(state, id, content),
    speed: queries.speed(state, id, content),
    initiative: initiativeBonus(state, id, content),
    saves: abilityRecord((a) => queries.saveBonus(state, id, content, a)),
    skills: Object.fromEntries(
      skills.map((s) => [s, queries.checkBonus(state, id, content, SKILL_ABILITY[s], s)]),
    ) as Record<Skill, number>,
    spellSlots: t.resources?.spellSlot?.byLevel ?? [],
    resourceMax: Object.fromEntries(
      Object.entries(t.resources ?? {})
        .filter(([id]) => id !== 'spellSlot')
        .map(([id, pool]) => [id, pool.max]),
    ),
    spellDc,
    spellcastingAbility: t.spellcasting?.ability,
    spellAttack: spellDc === undefined ? undefined : queries.attackBonus(state, id, content, { kind: 'rangedSpell' }),
    actions: ownActions(state, actor, content),
    mysticArcanum: t.mysticArcanum,
    spellMastery: t.spellMastery,
    signatureSpells: t.signatureSpells,
    epicBoonIds: t.epicBoonIds,
    reactions: reactionsOf(state, actor, content),
    features: t.features?.filter((feature) => !feature.startsWith('relic:')) ?? [],
  };
}

function classArt(content: ContentBundle, classId: string) {
  const rig =
    classId === 'ranger' || classId === 'monk' || classId === 'bard'
      ? 'rogue'
      : classId === 'paladin' || classId === 'barbarian'
        ? 'fighter'
        : classId === 'druid'
          ? 'cleric'
          : classId === 'sorcerer' || classId === 'warlock'
            ? 'wizard'
            : classId;
  return Object.values(content.creatures).find(
    (t) => t.kind === 'character' && t.classes?.some((cl) => cl.classId === rig),
  );
}

// Starter loadouts are preferences, never grants. Missing or incompatible items are omitted.
const starters: Record<string, CharacterDraft['equipment']> = {
  fighter: { body: 'chainMail', mainHand: 'longsword', offHand: 'shield', ranged: 'longbow' },
  rogue: { body: 'leatherArmor', mainHand: 'shortsword', offHand: 'dagger', ranged: 'shortbow' },
  cleric: { body: 'chainShirt', mainHand: 'mace', offHand: 'shield' },
  wizard: { mainHand: 'quarterstaff' },
  paladin: { body: 'chainMail', mainHand: 'longsword', offHand: 'shield', ranged: 'javelin' },
  ranger: { body: 'studdedLeather', mainHand: 'shortsword', offHand: 'scimitar', ranged: 'longbow' },
  barbarian: { mainHand: 'greataxe', ranged: 'javelin' },
  druid: { body: 'leatherArmor', mainHand: 'quarterstaff', offHand: 'shield' },
  monk: { mainHand: 'quarterstaff', ranged: 'dagger' },
  sorcerer: { mainHand: 'quarterstaff' },
  warlock: { body: 'leatherArmor', mainHand: 'quarterstaff' },
};
export function createDefaultDraft(
  classId: string,
  content: ContentBundle,
  opts: {
    id?: string;
    name?: string;
    level?: number;
    speciesId?: string;
    backgroundId?: string;
    subclassId?: string;
  } = {},
): CharacterDraft {
  const cls = content.classes[classId];
  if (!cls || !known(content.classes, classId)) throw new Error('creator.unknownClass');
  const level = Number.isFinite(opts.level)
    ? Math.max(1, Math.min(MAX_CHARACTER_LEVEL, Math.trunc(opts.level ?? 3)))
    : 3;
  const subclasses = Object.values(content.subclasses).filter((s) => s.classId === classId);
  const subclassId =
    level >= cls.subclassLevel ? (subclasses.find((s) => s.id === opts.subclassId) ?? subclasses[0])?.id : undefined;
  const base = levelOptions(content, cls, level, subclassId);
  const defaultDivineOrder = base.divineOrders[0];
  const { primalOrderId } = base;
  const order = unique<Ability>([
    cls.primary[0] ?? 'str',
    ...(cls.spellcasting?.progression === 'half' || classId === 'monk' ? cls.primary : []),
    'con',
    'dex',
    ...cls.primary,
    ...ABILITIES,
  ]);
  const score = (a: Ability) => order.indexOf(a);
  const backgrounds = Object.values(content.backgrounds).filter(
    (bg) => unique([...bg.skills, ...base.skills]).length >= base.skillCount + bg.skills.length,
  );
  const bg =
    backgrounds.find((b) => b.id === opts.backgroundId) ??
    backgrounds.find((b) => b.abilities.includes(order[0] ?? 'str')) ??
    backgrounds[0];
  const species =
    Object.values(content.species).find((s) => s.id === opts.speciesId) ??
    content.species.human ??
    Object.values(content.species)[0];
  if (!bg || !species) throw new Error('creator.noOrigins');
  const choices = levelOptions(content, cls, level, {
    subclassId,
    primalOrderId,
    speciesId: species.id,
    backgroundId: bg.id,
  });
  const { speciesLineageId } = choices;
  const [major, minor] = [...bg.abilities].sort((a, b) => score(a) - score(b));
  const equipment: CharacterDraft['equipment'] = {};
  const preferred =
    classId === 'bard'
      ? bardStarter(subclassId)
      : (starters[classId] ?? {
          mainHand: Object.values(content.items).find((i) => equipmentAllowed('mainHand', i.id, content, choices))?.id,
        });
  for (const slot of slotNames) {
    const id = preferred[slot];
    if (id && equipmentAllowed(slot, id, content, choices)) equipment[slot] = id;
  }
  const equipped = Object.values(equipment).flatMap((id) => content.items[id]?.weapon?.kind ?? []);
  // Fill elective slots with distinct spells first, but still accept v1 selections
  // that also occur in the pinned list.
  const elective = (pool: ActionId[], count: number) =>
    pool.filter((id) => !choices.alwaysPreparedSpells.includes(id)).slice(0, count);
  const baseAbilities = abilityRecord((a) => STANDARD_ARRAY[score(a)] ?? 8);
  const backgroundBonuses: Partial<Record<Ability, number>> = {
    [major ?? bg.abilities[0]]: 2,
    [minor ?? bg.abilities[1]]: 1,
  };
  const totals = abilityRecord((a) => baseAbilities[a] + (backgroundBonuses[a] ?? 0));
  const hasLevel4Feat = choices.featLevels.includes(4) && choices.feats.includes('asi');
  let l4AsiBonuses: Partial<Record<Ability, number>> | undefined;
  if (hasLevel4Feat) {
    const primary = cls.primary[0] ?? 'str';
    if (totals[primary] !== 19 && totals[primary] + 2 <= 20) {
      totals[primary] += 2;
    } else {
      l4AsiBonuses = defaultAsiFor(totals, order);
      for (const a of ABILITIES) totals[a] += l4AsiBonuses[a] ?? 0;
    }
  }
  const extraFeats: Record<number, FeatSlotSelection> = {};
  for (const featLevel of choices.featLevels) {
    if (featLevel === 4) continue;
    const boon = iconicBoons[classId];
    if (featLevel === 19 && boon && choices.epicBoons.includes(boon[0])) {
      extraFeats[featLevel] = { featId: boon[0], featAbility: boon[1] };
      continue;
    }
    if (choices.feats.includes('asi')) {
      const slotAsi = featLevel === 16 ? finalAsi(totals, cls.primary) : defaultAsiFor(totals, order);
      const sum = Object.values(slotAsi).reduce((acc, n) => acc + (n ?? 0), 0);
      if (sum === 2) {
        extraFeats[featLevel] = { featId: 'asi', asiBonuses: slotAsi };
        for (const a of ABILITIES) totals[a] += slotAsi[a] ?? 0;
        continue;
      }
    }
    const used = new Set(Object.values(extraFeats).map((s) => s.featId));
    const hasSpellcasting = Boolean(cls.spellcasting || content.subclasses[subclassId ?? '']?.spellcasting);
    const fallbackFeat = choices.feats.find(
      (f) =>
        f !== 'asi' &&
        !used.has(f) &&
        featTradition(f) !== featTradition(bg.originFeat) &&
        checkFeatPrerequisite(f, { spellcasting: hasSpellcasting, armor: choices.armor, abilities: totals }),
    );
    if (fallbackFeat) extraFeats[featLevel] = { featId: fallbackFeat };
  }
  const electivePool = choices.spells.filter((id) => !choices.savantSpells.includes(id));
  const defaultSpells =
    choices.spellSlots[5] || choices.spellSlots[6]
      ? chooseSpells(
          content,
          { classId, subclassId, id: classId },
          electivePool,
          choices.spellLimit,
          choices.alwaysPreparedSpells,
        )
      : elective(electivePool, choices.spellLimit);
  const spellMastery = choices.masteryOptions
    ? wizardMastery(content, [...defaultSpells, ...choices.savantSpells]).selected
    : undefined;
  const signatureSpells = choices.signatureOptions
    ? wizardSignatures(content, [...defaultSpells, ...choices.savantSpells])
    : undefined;
  const discoveryPool = choices.magicalDiscoveriesOptions.filter(
    (id) => !choices.alwaysPreparedSpells.includes(id) && !defaultSpells.includes(id),
  );
  const defaultDiscoveries =
    choices.magicalDiscoveriesLimit > 0 ? discoveryPool.slice(0, choices.magicalDiscoveriesLimit) : undefined;
  const portraitId = classArt(content, classId)?.portrait;
  const outfitStyle = inferOutfitStyle({ bodyItemId: equipment.body, classId, content });
  return {
    id:
      (opts.id ?? classId)
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-')
        .slice(0, 40) || 'hero',
    name: sanitizeCharacterName(opts.name ?? classId) || 'Hero',
    classId,
    level,
    ...(subclassId ? { subclassId } : {}),
    ...(classId === 'bard' && level < cls.subclassLevel && (opts.subclassId === 'dance' || opts.subclassId === 'valor')
      ? { plannedBardCollege: opts.subclassId }
      : {}),
    ...(defaultDivineOrder ? { divineOrderId: defaultDivineOrder } : {}),
    ...(primalOrderId ? { primalOrderId } : {}),
    ...(choices.blessedStrikesId ? { blessedStrikesId: choices.blessedStrikesId } : {}),
    ...(choices.elementalFuryId ? { elementalFuryId: choices.elementalFuryId } : {}),
    ...(choices.elementalAffinityId ? { elementalAffinityId: choices.elementalAffinityId } : {}),
    ...(choices.secondFightingStyleId ? { secondFightingStyleId: choices.secondFightingStyleId } : {}),
    ...(speciesLineageId ? { speciesLineageId } : {}),
    speciesId: species.id,
    backgroundId: bg.id,
    abilityMethod: 'standardArray',
    baseAbilities,
    backgroundBonuses,
    skills: unique([...bg.skills, ...choices.skills]).slice(0, bg.skills.length + choices.skillCount) as Skill[],
    weaponMasteries: unique([...equipped, ...choices.masteries])
      .filter((k) => choices.masteries.includes(k))
      .slice(0, choices.masteryLimit),
    cantrips: elective(choices.cantrips, choices.cantripLimit),
    spells: defaultSpells,
    ...(choices.arcanumChoices.length ? { mysticArcanum: choices.mysticArcanum } : {}),
    ...(choices.preparedSpellLimit
      ? {
          ...(spellMastery ? { spellMastery } : {}),
          ...(signatureSpells ? { signatureSpells } : {}),
          preparedSpells: defaultSpells
            .filter((id) => !Object.values(spellMastery ?? {}).includes(id) && !signatureSpells?.includes(id))
            .slice(0, choices.preparedSpellLimit),
        }
      : {}),
    ...(defaultDiscoveries ? { magicalDiscoveriesSpells: defaultDiscoveries } : {}),
    ...(hasLevel4Feat ? { featId: 'asi', ...(l4AsiBonuses ? { asiBonuses: l4AsiBonuses } : {}) } : {}),
    ...(Object.keys(extraFeats).length ? { extraFeats } : {}),
    equipment,
    consumables: Object.values(content.items)
      .filter((i) => i.kind === 'consumable')
      .slice(0, 1)
      .map((i) => i.id),
    appearance: sanitizeAppearance({ portraitId, speciesId: species.id, outfitStyle }),
  };
}

/** 8 именных героев Академии Лупродо. Стабильные ID используются сохранениями лобби и локализацией. */
export const PRESET_ACADEMY_HEROES = [
  {
    id: 'vanguard',
    name: 'Эйрен Лупродо',
    speciesId: 'human',
    subclassId: 'battleMaster',
    hairColor: '#f2c850',
    outfitPrimary: '#304880',
    accentColor: '#ebc775',
    classId: 'fighter',
    level: 3,
    mainHand: 'longsword',
    hairStyle: 'short',
    bodyType: 'athletic',
    portraitId: 'kairen-irsan',
  },
  {
    id: 'shadowblade',
    name: 'Рия Алая',
    speciesId: 'human',
    subclassId: 'assassin',
    hairColor: '#de272c',
    outfitPrimary: '#242233',
    accentColor: '#992e46',
    classId: 'rogue',
    level: 3,
    mainHand: 'shortsword',
    hairStyle: 'ponytail',
    bodyType: 'slim',
    portraitId: 'ilvera-tess',
  },
  {
    id: 'sunCleric',
    name: 'Леон Крей',
    speciesId: 'human',
    subclassId: 'lifeDomain',
    backgroundId: 'acolyte',
    hairColor: '#2257bd',
    outfitPrimary: '#b3becd',
    accentColor: '#304880',
    classId: 'cleric',
    level: 3,
    mainHand: 'mace',
    hairStyle: 'short',
    bodyType: 'athletic',
    portraitId: 'tamir-vale',
  },
  {
    id: 'arcaneEvoker',
    name: 'Селена Вейс',
    speciesId: 'human',
    subclassId: 'evoker',
    hairColor: '#f3f5ff',
    outfitPrimary: '#589acf',
    accentColor: '#fcf0d7',
    classId: 'wizard',
    level: 3,
    mainHand: 'quarterstaff',
    hairStyle: 'long',
    bodyType: 'slim',
    portraitId: 'pim-okar',
  },
  {
    id: 'duelist',
    name: 'Широн Вейл',
    speciesId: 'human',
    classId: 'wizard',
    subclassId: 'evoker',
    level: 5,
    mainHand: 'quarterstaff',
    spells: ['fireball', 'lightningBolt', 'haste'],
    hairStyle: 'spiky',
    hairColor: '#ecba40',
    outfitPrimary: '#242233',
    accentColor: '#d88643',
    bodyType: 'slim',
    portraitId: 'siren-infinite',
  },
  {
    id: 'dawnKnight',
    name: 'Амелия Кармис',
    speciesId: 'human',
    classId: 'paladin',
    subclassId: 'oathOfDevotion',
    level: 5,
    mainHand: 'greatsword',
    featId: 'greatWeaponMaster',
    hairStyle: 'long',
    hairColor: '#c81850',
    outfitPrimary: '#992e46',
    accentColor: '#ebc775',
    bodyType: 'athletic',
    portraitId: 'amy-crimson',
  },
  {
    id: 'wildHunter',
    name: 'Юджин Лион',
    speciesId: 'human',
    classId: 'ranger',
    subclassId: 'hunter',
    level: 5,
    mainHand: 'spear',
    featId: 'sharpshooter',
    hairStyle: 'spiky',
    hairColor: '#a6b0bd',
    outfitPrimary: '#467454',
    accentColor: '#b3becd',
    bodyType: 'athletic',
    portraitId: 'eugene-reincarnated',
  },
  {
    id: 'scoutMarksman',
    name: 'Сиенна Аркана',
    speciesId: 'elf',
    classId: 'wizard',
    subclassId: 'bellWarden',
    level: 5,
    mainHand: 'quarterstaff',
    spells: ['web', 'counterspell', 'fireball'],
    hairStyle: 'long',
    hairColor: '#c7b5ee',
    outfitPrimary: '#7b4ca9',
    accentColor: '#aa9dcf',
    bodyType: 'slim',
    portraitId: 'sienna-archmage',
  },
] as const;

/** 12 классовых архетипов — по одному на каждый базовый класс D&D 2024. */
export const PRESET_CLASS_ARCHETYPES = [
  {
    id: 'classFighter',
    name: 'Воин (Мастер боя)',
    speciesId: 'human',
    classId: 'fighter',
    subclassId: 'battleMaster',
    level: 5,
    mainHand: 'longsword',
    hairStyle: 'short',
    hairColor: '#57352c',
    outfitPrimary: '#304880',
    accentColor: '#ebc775',
    bodyType: 'sturdy',
    portraitId: 'arch-fighter',
  },
  {
    id: 'classRogue',
    name: 'Плут (Убийца)',
    speciesId: 'halfling',
    classId: 'rogue',
    subclassId: 'assassin',
    level: 5,
    mainHand: 'shortsword',
    hairStyle: 'ponytail',
    hairColor: '#251c23',
    outfitPrimary: '#242233',
    accentColor: '#992e46',
    bodyType: 'slim',
    portraitId: 'arch-rogue',
  },
  {
    id: 'classCleric',
    name: 'Жрец (Домен Жизни)',
    speciesId: 'dwarf',
    classId: 'cleric',
    subclassId: 'lifeDomain',
    backgroundId: 'acolyte',
    level: 5,
    mainHand: 'mace',
    spells: ['spiritGuardians', 'spiritualWeapon', 'guidingBolt', 'healingWord', 'holdPerson', 'shieldOfFaith'],
    hairStyle: 'short',
    hairColor: '#d79255',
    outfitPrimary: '#b3becd',
    accentColor: '#ebc775',
    bodyType: 'sturdy',
    portraitId: 'arch-cleric',
  },
  {
    id: 'classWizard',
    name: 'Волшебник (Воплотитель)',
    speciesId: 'gnome',
    classId: 'wizard',
    subclassId: 'evoker',
    level: 5,
    mainHand: 'quarterstaff',
    spells: [
      'fireball',
      'lightningBolt',
      'counterspell',
      'shield',
      'wallOfFire',
      'iceStorm',
      'banishment',
      'summonElemental',
    ],
    hairStyle: 'long',
    hairColor: '#f3f5ff',
    outfitPrimary: '#589acf',
    accentColor: '#fcf0d7',
    bodyType: 'slim',
    portraitId: 'arch-wizard',
  },
  {
    id: 'classPaladin',
    name: 'Паладин (Клятва преданности)',
    speciesId: 'human',
    classId: 'paladin',
    subclassId: 'oathOfDevotion',
    level: 5,
    mainHand: 'greatsword',
    featId: 'greatWeaponMaster',
    hairStyle: 'long',
    hairColor: '#ffe297',
    outfitPrimary: '#fcf0d7',
    accentColor: '#ebc775',
    bodyType: 'athletic',
    portraitId: 'arch-paladin',
  },
  {
    id: 'classRanger',
    name: 'Следопыт (Охотник)',
    speciesId: 'elf',
    classId: 'ranger',
    subclassId: 'hunter',
    level: 5,
    mainHand: 'shortsword',
    featId: 'sharpshooter',
    hairStyle: 'braid',
    hairColor: '#92513d',
    outfitPrimary: '#467454',
    accentColor: '#b3becd',
    bodyType: 'athletic',
    portraitId: 'arch-ranger',
  },
  {
    id: 'classBarbarian',
    name: 'Варвар (Берсерк)',
    speciesId: 'dwarf',
    classId: 'barbarian',
    subclassId: 'berserker',
    level: 5,
    mainHand: 'greataxe',
    featId: 'greatWeaponMaster',
    hairStyle: 'spiky',
    hairColor: '#de272c',
    outfitPrimary: '#6e5546',
    accentColor: '#d88643',
    bodyType: 'sturdy',
    portraitId: 'arch-barbarian',
  },
  {
    id: 'classBard',
    name: 'Бард (Коллегия знаний)',
    speciesId: 'elf',
    classId: 'bard',
    subclassId: 'lore',
    level: 5,
    mainHand: 'dagger',
    spells: ['hypnoticPattern', 'faerieFire', 'healingWord', 'shatter', 'thunderwave', 'holdPerson'],
    hairStyle: 'long',
    hairColor: '#ed527d',
    outfitPrimary: '#992e46',
    accentColor: '#ebc775',
    bodyType: 'slim',
    portraitId: 'arch-bard',
  },
  {
    id: 'classDruid',
    name: 'Друид (Круг Луны)',
    speciesId: 'elf',
    classId: 'druid',
    subclassId: 'moon',
    backgroundId: 'hermit', // Keep the shapeshifter's loadout free of Sage's new wizard attacks.
    level: 5,
    mainHand: 'quarterstaff',
    cantrips: ['produceFlame', 'shillelagh', 'starryWisp'],
    spells: ['moonbeam', 'callLightning', 'entangle', 'healingWord', 'faerieFire', 'goodberry'],
    hairStyle: 'braid',
    hairColor: '#62d5c1',
    outfitPrimary: '#467454',
    accentColor: '#d88643',
    bodyType: 'athletic',
    portraitId: 'arch-druid',
  },
  {
    id: 'classMonk',
    name: 'Монах (Открытая ладонь)',
    speciesId: 'human',
    classId: 'monk',
    subclassId: 'openHand',
    level: 5,
    mainHand: 'quarterstaff',
    hairStyle: 'bald',
    hairColor: '#251c23',
    outfitPrimary: '#d88643',
    accentColor: '#fcf0d7',
    bodyType: 'athletic',
    portraitId: 'arch-monk',
  },
  {
    id: 'classSorcerer',
    name: 'Чародей (Драконья магия)',
    speciesId: 'tiefling',
    classId: 'sorcerer',
    subclassId: 'draconic',
    level: 5,
    mainHand: 'quarterstaff',
    spells: ['chromaticOrb', 'fireball', 'haste', 'shield', 'mistyStep', 'counterspell'],
    hairStyle: 'spiky',
    hairColor: '#ee9435',
    outfitPrimary: '#992e46',
    accentColor: '#ec637d',
    bodyType: 'slim',
    portraitId: 'arch-sorcerer',
  },
  {
    id: 'classWarlock',
    name: 'Колдун (Договор Исчадия)',
    speciesId: 'tiefling',
    classId: 'warlock',
    subclassId: 'fiend',
    level: 5,
    mainHand: 'rapier',
    spells: ['hex', 'armorOfAgathys', 'hungerOfHadar', 'hellishRebuke', 'mistyStep', 'counterspell'],
    hairStyle: 'hood',
    hairColor: '#995def',
    outfitPrimary: '#473746',
    accentColor: '#7b4ca9',
    bodyType: 'slim',
    portraitId: 'arch-warlock',
  },
] as const;

/** Обратная совместимость: список героев Академии (8) + объединённый реестр всех пресетов (20). */
export const PRESET_BATTLE_ARCHETYPES = PRESET_ACADEMY_HEROES;
export const ALL_BATTLE_PRESETS = [...PRESET_ACADEMY_HEROES, ...PRESET_CLASS_ARCHETYPES] as const;

export type AcademyHeroId = (typeof PRESET_ACADEMY_HEROES)[number]['id'];
export type ClassArchetypeId = (typeof PRESET_CLASS_ARCHETYPES)[number]['id'];
export type BattleArchetypeId = (typeof ALL_BATTLE_PRESETS)[number]['id'];

export function createArchetypeDraft(
  id: BattleArchetypeId,
  content: ContentBundle,
  optsArg?: { level?: number },
): CharacterDraft {
  const preset = ALL_BATTLE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error('creator.unknownArchetype');
  const targetLevel =
    optsArg?.level !== undefined && Number.isFinite(optsArg.level)
      ? Math.max(1, Math.min(MAX_CHARACTER_LEVEL, Math.trunc(optsArg.level)))
      : preset.level;
  const profile = profiles[preset.classId];
  if (!profile) throw new Error('creator.unknownClass');
  const d: CharacterDraft = {
    id: preset.id.toLowerCase(),
    name: preset.name,
    classId: preset.classId,
    speciesId: preset.speciesId,
    level: targetLevel,
    subclassId: preset.subclassId,
    backgroundId: profile.background,
    abilityMethod: 'pointBuy',
    baseAbilities: { ...profile.base },
    backgroundBonuses: { ...profile.bonuses },
    skills: [],
    weaponMasteries: [],
    spells: [],
    cantrips: [],
    equipment: {},
    consumables: [],
    appearance: sanitizeAppearance({ speciesId: preset.speciesId, portraitId: preset.portraitId }),
  };
  reconcileProgression(content, d, 0, true, true, preset.mainHand);
  d.appearance = sanitizeAppearance({
    ...d.appearance,
    portraitId: preset.portraitId,
    speciesId: d.speciesId,
    outfitStyle: inferOutfitStyle({ bodyItemId: d.equipment.body, classId: d.classId, content }),
    hairColor: preset.hairColor,
    outfitPrimary: preset.outfitPrimary,
    accentColor: preset.accentColor,
    cloakColor: preset.outfitPrimary,
    hairStyle: preset.hairStyle,
    bodyType: preset.bodyType,
  });
  return d;
}

export const buildArchetypeDraft = createArchetypeDraft;
