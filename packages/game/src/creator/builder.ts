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
  type FeatSlotSelection,
  inspectTemplate,
  type LevelSelections,
  levelOptions,
  MAX_CHARACTER_LEVEL,
  skills,
  spellLevel,
  unique,
} from './catalog';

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
type Slot = 'body' | 'mainHand' | 'offHand' | 'ranged' | 'ring1';
export interface CharacterDraft extends LevelSelections {
  id: string;
  name: string;
  speciesId: string;
  backgroundId: string;
  classId: string;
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
}
const record = (o: unknown): o is Record<string, unknown> => o !== null && typeof o === 'object' && !Array.isArray(o);
const known = (o: object, id: unknown) => typeof id === 'string' && Object.hasOwn(o, id);
const slotNames: Slot[] = ['body', 'mainHand', 'offHand', 'ranged', 'ring1'];
function equipmentAllowed(slot: Slot, id: string, content: ContentBundle, opts: ReturnType<typeof levelOptions>) {
  const item = content.items[id];
  if (!item?.slots?.includes(slot)) return false;
  if (slot === 'body') return !!item.armor && opts.armor.includes(item.armor.category);
  if (slot === 'ring1') return true;
  if (slot === 'offHand' && item.shield) return opts.armor.includes('shield');
  const w = item.weapon;
  return !!w && [w.category, w.kind, id].some((p) => opts.weapons.includes(p));
}

const featTradition = (id: string) => (id === 'magicInitiate' ? 'magicInitiateWizard' : id);

function plainObject(value: unknown): value is Record<string, unknown> {
  return record(value) && [null, Object.prototype].includes(Object.getPrototypeOf(value));
}

function defaultAsiFor(totals: Record<Ability, number>, primary: readonly Ability[]): Partial<Record<Ability, number>> {
  const order = unique<Ability>([...primary, 'con', 'dex', ...ABILITIES]);
  const firstPrimary = primary[0];
  if (firstPrimary && totals[firstPrimary] === 19) {
    const second =
      order.find((k) => k !== firstPrimary && totals[k] % 2 === 1 && totals[k] + 1 <= 20) ??
      order.find((k) => k !== firstPrimary && totals[k] + 1 <= 20);
    return second ? { [firstPrimary]: 1, [second]: 1 } : { [firstPrimary]: 1 };
  }
  const major = order.find((a) => totals[a] + 2 <= 20);
  if (major) return { [major]: 2 };
  const [a, b] = order.filter((k) => totals[k] + 1 <= 20);
  return a && b ? { [a]: 1, [b]: 1 } : a ? { [a]: 1 } : {};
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
    ['featId', opts.feats],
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
        if (slot.featId !== undefined && !opts.feats.includes(slot.featId)) {
          error(`extraFeats.${lvl}.featId`, 'unavailable');
        }
        const resolvedSlot = opts.featSlots.find((s) => s.level === lvl);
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
      totals[slot.featAbility] = Math.min(20, totals[slot.featAbility] + 1);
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
  return { ok: !errors.length, errors };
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
      if (!featureMod) abilities[slot.featAbility] = Math.min(20, abilities[slot.featAbility] + 1);
      tracked[slot.featAbility] = Math.min(20, tracked[slot.featAbility] + 1);
    }
  }
  const { features } = opts;
  const resilientAbility = opts.featSlots.find((s) => s.featId === 'resilient')?.featAbility;
  const telekineticAbility = opts.featSlots.find((s) => s.featId === 'telekinetic')?.featAbility;
  const con = abilityMod(abilities.con);
  const ranks: Creature['proficiencies']['skills'] = Object.fromEntries(
    opts.proficientSkills.map((s) => [s, 1 as const]),
  );
  for (const s of opts.expertiseSkills) ranks[s] = 2;
  const eq = d.equipment;
  const ranged = content.items[eq.ranged ?? '']?.weapon;
  const discoverySpells = d.magicalDiscoveriesSpells ?? opts.magicalDiscoveriesSpells;
  const activeSpells = opts.preparedSpellLimit ? opts.preparedSpells : d.spells;
  const actions = unique([
    ...d.cantrips,
    ...activeSpells,
    ...Object.values(opts.mysticArcanum),
    ...discoverySpells,
    ...(eq.mainHand ? ['meleeAttack'] : []),
    ...(ranged ? [ranged.range === 'ranged' ? 'rangedAttack' : 'throw'] : []),
    ...(content.items[eq.offHand ?? '']?.weapon ? ['offhandAttack'] : []),
    ...opts.grantedActions,
    ...commonActions,
  ]).filter((id) => !!content.actions[id]);
  const reactions = unique(['opportunityAttack', ...activeSpells, ...discoverySpells, ...opts.grantedReactions]).filter(
    (id) => !!content.reactions[id],
  );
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
    ...(resilientAbility ? { resilientAbility } : {}),
    ...(telekineticAbility ? { telekineticAbility } : {}),
    ...(opts.arcanumChoices.length ? { mysticArcanum: opts.mysticArcanum } : {}),
    ...(opts.preparedSpellLimit
      ? { spellbook: [...d.spells, ...opts.savantSpells], preparedSpells: [...activeSpells] }
      : {}),
    ...(opts.spellcastingAbility ? { spellcasting: { ability: opts.spellcastingAbility } } : {}),
    portrait: d.appearance.portraitId,
  };
  const ctx = inspectTemplate(template, content);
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
  return template;
}
export function buildCreatureTemplate(draft: CharacterDraft, content: ContentBundle): CreatureTemplate {
  const validation = validateCharacterDraft(draft, content);
  if (!validation.ok) throw new Error(`creator.invalidDraft: ${JSON.stringify(validation.errors)}`);
  return assemble(draft, content);
}

/** Preview also works mid-edit, e.g. before all points have been redistributed. */
export function computeCharacterPreview(draft: CharacterDraft, bundle: ContentBundle) {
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
    spellDc,
    spellcastingAbility: t.spellcasting?.ability,
    spellAttack: spellDc === undefined ? undefined : queries.attackBonus(state, id, content, { kind: 'rangedSpell' }),
    actions: ownActions(state, actor, content),
    mysticArcanum: t.mysticArcanum,
    reactions: reactionsOf(state, actor, content),
    features: t.features ?? [],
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
  bard: { body: 'leatherArmor', mainHand: 'dagger', ranged: 'lightCrossbow' },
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
  const preferred = starters[classId] ?? {
    mainHand: Object.values(content.items).find((i) => equipmentAllowed('mainHand', i.id, content, choices))?.id,
  };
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
      ? fillArchetypeSpells(
          content,
          highCirclePicks(classId, choices.spellSlots),
          [],
          electivePool,
          choices.alwaysPreparedSpells,
          choices.spellLimit,
          choices.spellSlots,
        )
      : elective(electivePool, choices.spellLimit);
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
          preparedSpells:
            choices.spellSlots[5] || choices.spellSlots[6]
              ? fillArchetypeSpells(
                  content,
                  highCirclePicks(classId, choices.spellSlots),
                  defaultSpells,
                  defaultSpells,
                  choices.alwaysPreparedSpells,
                  choices.preparedSpellLimit,
                  choices.spellSlots,
                )
              : defaultSpells.slice(0, choices.preparedSpellLimit),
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
    spells: ['spiritGuardians', 'counterspell', 'fireball'],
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
    mainHand: 'quarterstaff',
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

function sixthCirclePicks(classId: string): ActionId[] {
  switch (classId) {
    case 'cleric':
      return ['heal', 'harm'];
    case 'druid':
      return ['heal', 'conjureFey'];
    case 'bard':
      return ['massSuggestion', 'ottoIrresistibleDance'];
    default:
      return ['chainLightning', 'disintegrate'];
  }
}

function seventhCirclePicks(classId: string): ActionId[] {
  switch (classId) {
    case 'cleric':
      return ['conjureCelestial', 'fireStorm', 'powerWordFortify', 'divineWord', 'regenerate'];
    case 'druid':
      return ['fireStorm', 'reverseGravity', 'whirlwind', 'regenerate'];
    case 'bard':
      return ['powerWordFortify', 'prismaticSpray', 'forcecage', 'mordenkainenSword', 'regenerate'];
    case 'sorcerer':
      return ['delayedBlastFireball', 'fingerOfDeath', 'fireStorm', 'prismaticSpray', 'reverseGravity', 'whirlwind'];
    default:
      return [
        'forcecage',
        'fingerOfDeath',
        'delayedBlastFireball',
        'prismaticSpray',
        'reverseGravity',
        'mordenkainenSword',
        'whirlwind',
      ];
  }
}

function highCirclePicks(classId: string, spellSlots: readonly number[]): ActionId[] {
  const eighth =
    classId === 'cleric'
      ? ['holyAura', 'sunburst']
      : classId === 'druid'
        ? ['sunburst', 'befuddlement']
        : classId === 'wizard'
          ? ['powerWordStun', 'maze']
          : ['powerWordStun', 'sunburst'];
  return [
    ...(spellSlots[7] ? eighth : []),
    ...(spellSlots[6] ? seventhCirclePicks(classId) : []),
    ...(spellSlots[5] ? sixthCirclePicks(classId) : []),
  ];
}

const ARCHETYPE_HIGH_SPELLS: readonly ActionId[] = [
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
  'summonElemental',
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
  'spiritualWeapon',
  'moonbeam',
  'aid',
  'lesserRestoration',
  'shatter',
  'web',
  'heatMetal',
  'passWithoutTrace',
  'shield',
  'healingWord',
  'guidingBolt',
  'bless',
  'cureWounds',
  'magicMissile',
  'burningHands',
  'chromaticOrb',
  'huntersMark',
  'divineSmite',
  'searingSmite',
  'faerieFire',
  'entangle',
  'thunderwave',
  'shieldOfFaith',
  'hex',
  'armorOfAgathys',
  'hellishRebuke',
];

function fillArchetypeSpells(
  content: ContentBundle,
  preferred: readonly ActionId[],
  fallback: readonly ActionId[],
  pool: readonly ActionId[],
  alwaysPrepared: readonly ActionId[],
  limit: number,
  spellSlots: readonly number[],
): ActionId[] {
  if (limit <= 0) return [];
  const allowed = unique(pool.filter((id) => !alwaysPrepared.includes(id)));
  const allowedSet = new Set(allowed);
  const picked: ActionId[] = [];
  const seen = new Set<ActionId>();
  const pickedByCircle = new Map<number, number>();
  const add = (id: ActionId) => {
    if (picked.length >= limit || seen.has(id) || !allowedSet.has(id)) return;
    seen.add(id);
    picked.push(id);
    const circle = spellLevel(content, id) ?? 0;
    if (circle > 0) pickedByCircle.set(circle, (pickedByCircle.get(circle) ?? 0) + 1);
  };
  for (const id of preferred) add(id);
  if (picked.length >= limit) return picked;

  const rankSpell = (a: ActionId, b: ActionId): number => {
    const ia = ARCHETYPE_HIGH_SPELLS.indexOf(a);
    const ib = ARCHETYPE_HIGH_SPELLS.indexOf(b);
    if (ia !== ib) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    const fa = fallback.indexOf(a);
    const fb = fallback.indexOf(b);
    if (fa !== fb) return (fa < 0 ? 999 : fa) - (fb < 0 ? 999 : fb);
    return 0;
  };

  const remainingByCircle = new Map<number, ActionId[]>();
  const totalByCircle = new Map<number, number>();
  for (const id of allowed) {
    const circle = spellLevel(content, id) ?? 0;
    if (circle <= 0) continue;
    totalByCircle.set(circle, (totalByCircle.get(circle) ?? 0) + 1);
    if (!seen.has(id)) {
      const list = remainingByCircle.get(circle) ?? [];
      list.push(id);
      remainingByCircle.set(circle, list);
    }
  }
  for (const list of remainingByCircle.values()) list.sort(rankSpell);

  const isPact = spellSlots.length > 0 && (spellSlots[0] ?? 0) === 0;
  let activeCircles = [...totalByCircle.keys()]
    .filter((c) => isPact || (spellSlots[c - 1] ?? 0) > 0)
    .sort((a, b) => a - b);
  if (activeCircles.length === 0) activeCircles = [...totalByCircle.keys()].sort((a, b) => a - b);

  // Стратифицированная квота по кругам пропорционально открытым ячейкам (всегда закрывая 1..maxCircle).
  const weights = activeCircles.map((c) => (isPact ? (c >= 3 ? 2 : 1) : Math.max(2, spellSlots[c - 1] ?? 1)));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  const quotas = new Map<number, number>();
  const remainders: { circle: number; rem: number }[] = [];
  let assigned = 0;
  activeCircles.forEach((c, idx) => {
    const exact = (limit * (weights[idx] ?? 1)) / totalWeight;
    const base = Math.floor(exact);
    quotas.set(c, base);
    assigned += base;
    remainders.push({ circle: c, rem: exact - base });
  });
  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : b.circle - a.circle));
  for (let i = 0; assigned < limit && i < remainders.length; i++) {
    const entry = remainders[i];
    if (!entry) break;
    quotas.set(entry.circle, (quotas.get(entry.circle) ?? 0) + 1);
    assigned++;
  }
  if (limit >= activeCircles.length) {
    for (const c of activeCircles) {
      if ((quotas.get(c) ?? 0) >= 1) continue;
      const donor = [...activeCircles]
        .filter((d) => (quotas.get(d) ?? 0) > 1)
        .sort((a, b) => (quotas.get(b) ?? 0) - (quotas.get(a) ?? 0) || a - b)[0];
      if (donor !== undefined) {
        quotas.set(donor, (quotas.get(donor) ?? 0) - 1);
        quotas.set(c, 1);
      }
    }
  }
  // Для полукастеров не отдаём второму кругу более половины слотов, чтобы всегда оставался 1-й круг.
  if (!isPact && activeCircles.length === 2 && activeCircles[0] === 1 && activeCircles[1] === 2) {
    const l2Cap = Math.max(1, Math.floor(limit / 2));
    const l2Quota = quotas.get(2) ?? 0;
    if (l2Quota > l2Cap) {
      quotas.set(2, l2Cap);
      quotas.set(1, (quotas.get(1) ?? 0) + (l2Quota - l2Cap));
    }
  }

  for (const c of [...activeCircles].reverse()) {
    const target = quotas.get(c) ?? 0;
    const list = remainingByCircle.get(c) ?? [];
    for (const id of list) {
      if (picked.length >= limit || (pickedByCircle.get(c) ?? 0) >= target) break;
      add(id);
    }
  }

  // Дозаполнение (round-robin от старших кругов к младшим), если в каком-то круге не хватило заклинаний.
  const descCircles = [...new Set([...activeCircles, ...remainingByCircle.keys()])].sort((a, b) => b - a);
  let progressed = true;
  while (picked.length < limit && progressed) {
    progressed = false;
    for (const c of descCircles) {
      if (picked.length >= limit) break;
      const next = (remainingByCircle.get(c) ?? []).find((id) => !seen.has(id));
      if (next) {
        add(next);
        progressed = true;
      }
    }
  }
  return picked;
}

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
  const d = createDefaultDraft(preset.classId, content, { ...preset, level: targetLevel });
  const cls = content.classes[d.classId];
  if (!cls) throw new Error('creator.unknownClass');
  let opts = levelOptions(content, cls, d.level, d);
  if (
    'divineOrderId' in preset &&
    typeof preset.divineOrderId === 'string' &&
    opts.divineOrders.includes(preset.divineOrderId) &&
    d.divineOrderId !== preset.divineOrderId
  ) {
    d.divineOrderId = preset.divineOrderId;
    opts = levelOptions(content, cls, d.level, d);
    d.cantrips = unique([...d.cantrips, ...opts.cantrips])
      .filter((cantrip) => opts.cantrips.includes(cantrip))
      .slice(0, opts.cantripLimit);
  }
  if ('featId' in preset && opts.featLevels.includes(4) && opts.feats.includes(preset.featId)) {
    d.featId = preset.featId;
    delete d.asiBonuses;
    opts = levelOptions(content, cls, d.level, d);
    if (d.extraFeats && Object.keys(d.extraFeats).length > 0) {
      const totals = abilityRecord((a) => d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0));
      const l4Slot = opts.featSlots.find((s) => s.level === 4);
      if (l4Slot?.featAbility) totals[l4Slot.featAbility] += 1;
      const order = unique<Ability>([...cls.primary, 'con', 'dex', ...ABILITIES]);
      const rebuilt: Record<number, FeatSlotSelection> = {};
      for (const featLevel of opts.featLevels) {
        if (featLevel === 4) continue;
        if (opts.feats.includes('asi')) {
          const slotAsi = featLevel === 16 ? finalAsi(totals, cls.primary) : defaultAsiFor(totals, order);
          const sum = Object.values(slotAsi).reduce((acc, n) => acc + (n ?? 0), 0);
          if (sum === 2) {
            rebuilt[featLevel] = { featId: 'asi', asiBonuses: slotAsi };
            for (const a of ABILITIES) totals[a] += slotAsi[a] ?? 0;
            continue;
          }
        }
        const used = new Set([
          featTradition(d.featId),
          ...Object.values(rebuilt)
            .map((s) => s.featId)
            .filter((fid): fid is string => fid !== undefined)
            .map((fid) => featTradition(fid)),
        ]);
        const bgOrigin = content.backgrounds[d.backgroundId]?.originFeat;
        const bgOriginTrad = bgOrigin ? featTradition(bgOrigin) : undefined;
        const hasSpellcasting = Boolean(cls.spellcasting || content.subclasses[d.subclassId ?? '']?.spellcasting);
        const fallbackFeat = opts.feats.find(
          (f) =>
            f !== 'asi' &&
            !used.has(featTradition(f)) &&
            featTradition(f) !== bgOriginTrad &&
            checkFeatPrerequisite(f, { spellcasting: hasSpellcasting, armor: opts.armor, abilities: totals }),
        );
        if (fallbackFeat) rebuilt[featLevel] = { featId: fallbackFeat };
      }
      if (Object.keys(rebuilt).length) d.extraFeats = rebuilt;
      else delete d.extraFeats;
      opts = levelOptions(content, cls, d.level, d);
    }
  }
  if (d.level >= 11 && opts.invocations.includes('thirstingBlade')) {
    const build = [
      'pactOfTheBlade',
      'agonizingBlast',
      'repellingBlast',
      'thirstingBlade',
      'eldritchSmite',
      'eldritchMind',
      'lifedrinker',
      'devouringBlade',
      'witchSight',
    ];
    d.invocationIds = unique([...build, ...opts.invocations])
      .filter((id) => opts.invocations.includes(id))
      .slice(0, opts.invocationLimit);
    opts = levelOptions(content, cls, d.level, d);
  }
  if (d.level >= 12 && d.extraFeats?.[12]?.featId === 'asi') {
    // Prioritise the primary score. At the cap, protect concentration or improve martial survivability.
    const cleared: Record<number, FeatSlotSelection> = { ...d.extraFeats };
    for (const featLevel of opts.featLevels) {
      if (featLevel >= 12) cleared[featLevel] = {};
    }
    const before = levelOptions(content, cls, d.level, { ...d, extraFeats: cleared });
    const scores = abilityRecord((a) => d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0));
    for (const slot of before.featSlots) {
      if (slot.level >= 12) continue;
      if (slot.featAbility) scores[slot.featAbility]++;
      if (slot.featId !== 'asi') continue;
      const bonus = slot.asiBonuses ?? { [cls.primary[0] ?? 'str']: 2 };
      for (const a of ABILITIES) scores[a] += bonus[a] ?? 0;
    }
    const main = cls.primary[0];
    const caster = cls.spellcasting?.progression === 'full' || cls.spellcasting?.progression === 'pact';
    const featId = caster ? 'resilient' : 'speedy';
    const featAbility = caster && cls.saves.includes('con') ? 'wis' : 'con';
    if (
      main &&
      scores[main] >= 20 &&
      scores[featAbility] < 20 &&
      opts.feats.includes(featId) &&
      !before.features.includes(featId) &&
      (!caster || !cls.saves.includes(featAbility)) &&
      checkFeatPrerequisite(featId, {
        spellcasting: Boolean(cls.spellcasting || content.subclasses[d.subclassId ?? '']?.spellcasting),
        armor: before.armor,
        abilities: scores,
      })
    ) {
      d.extraFeats[12] = { featId, featAbility };
      scores[featAbility] = Math.min(20, scores[featAbility] + 1);
      // Recompute any higher ASI/feat slots (e.g., Fighter L14) against the updated ability totals.
      const order = unique<Ability>([...cls.primary, 'con', 'dex', ...ABILITIES]);
      const bgOrigin = content.backgrounds[d.backgroundId]?.originFeat;
      const bgOriginTrad = bgOrigin ? featTradition(bgOrigin) : undefined;
      const hasSpellcasting = Boolean(cls.spellcasting || content.subclasses[d.subclassId ?? '']?.spellcasting);
      for (const featLevel of opts.featLevels) {
        if (featLevel <= 12) continue;
        if (opts.feats.includes('asi')) {
          const slotAsi = featLevel === 16 ? finalAsi(scores, cls.primary) : defaultAsiFor(scores, order);
          const sum = Object.values(slotAsi).reduce((acc, n) => acc + (n ?? 0), 0);
          if (sum === 2) {
            d.extraFeats[featLevel] = { featId: 'asi', asiBonuses: slotAsi };
            for (const a of ABILITIES) scores[a] += slotAsi[a] ?? 0;
            continue;
          }
        }
        const used = new Set(
          opts.featLevels
            .filter((lvl) => lvl < featLevel)
            .map((lvl) => (lvl === 4 ? d.featId : d.extraFeats?.[lvl]?.featId))
            .filter((fid): fid is string => fid !== undefined)
            .map((fid) => featTradition(fid)),
        );
        const fallbackFeat = opts.feats.find(
          (f) =>
            f !== 'asi' &&
            !used.has(featTradition(f)) &&
            featTradition(f) !== bgOriginTrad &&
            checkFeatPrerequisite(f, { spellcasting: hasSpellcasting, armor: before.armor, abilities: scores }),
        );
        if (fallbackFeat) d.extraFeats[featLevel] = { featId: fallbackFeat };
        else delete d.extraFeats[featLevel];
      }
      opts = levelOptions(content, cls, d.level, d);
    }
  }
  if ('cantrips' in preset) {
    d.cantrips = unique([...preset.cantrips, ...d.cantrips])
      .filter((cantrip) => opts.cantrips.includes(cantrip))
      .slice(0, opts.cantripLimit);
  }
  if (opts.spellLimit > 0) {
    const preferred = [
      ...highCirclePicks(d.classId, opts.spellSlots),
      ...(opts.spellSlots.length >= 5
        ? ['coneOfCold', 'massCureWounds', 'synapticStatic', 'holdMonster', 'flameStrike']
        : []),
      ...('spells' in preset ? preset.spells : []),
    ];
    d.spells = fillArchetypeSpells(
      content,
      preferred,
      d.spells,
      opts.spells,
      [...opts.alwaysPreparedSpells, ...opts.savantSpells],
      opts.spellLimit,
      opts.spellSlots,
    );
    if (opts.preparedSpellLimit) {
      d.preparedSpells = fillArchetypeSpells(
        content,
        preferred,
        d.spells,
        d.spells,
        opts.alwaysPreparedSpells,
        opts.preparedSpellLimit,
        opts.spellSlots,
      );
    }
  }
  if (opts.magicalDiscoveriesLimit > 0) {
    const usedSpells = new Set([...opts.alwaysPreparedSpells, ...d.spells]);
    d.magicalDiscoveriesSpells = opts.magicalDiscoveriesOptions
      .filter((id) => !usedSpells.has(id))
      .sort((a, b) => {
        const la = spellLevel(content, a) ?? 0;
        const lb = spellLevel(content, b) ?? 0;
        if (lb !== la) return lb - la;
        const ia = ARCHETYPE_HIGH_SPELLS.indexOf(a);
        const ib = ARCHETYPE_HIGH_SPELLS.indexOf(b);
        if (ia !== ib) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
        return 0;
      })
      .slice(0, opts.magicalDiscoveriesLimit);
  }
  if (equipmentAllowed('mainHand', preset.mainHand, content, opts)) {
    d.equipment.mainHand = preset.mainHand;
    const weapon = content.items[preset.mainHand]?.weapon;
    if (
      weapon?.properties.includes('twoHanded') ||
      (!weapon?.properties.includes('light') && content.items[d.equipment.offHand ?? '']?.weapon)
    )
      delete d.equipment.offHand;
    const equipped = Object.values(d.equipment).flatMap((item) => content.items[item]?.weapon?.kind ?? []);
    d.weaponMasteries = unique([...equipped, ...d.weaponMasteries])
      .filter((k) => opts.masteries.includes(k))
      .slice(0, opts.masteryLimit);
  }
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
