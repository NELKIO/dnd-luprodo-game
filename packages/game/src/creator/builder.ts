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
  type ItemDefId,
  ownActions,
  queries,
  reactionsOf,
  SKILL_ABILITY,
  type Skill,
} from '@luprodo/rules';
import { initiativeBonus } from '../client/common';
import { type CharacterAppearance, inferOutfitStyle, isCharacterAppearance, sanitizeAppearance } from './appearance';
import { abilityRecord, inspectTemplate, levelOptions, skills, unique } from './catalog';

export { getCreatorCatalog, levelOptions } from './catalog';

export type AbilityMethod = 'pointBuy' | 'standardArray';
export type BackgroundBonusMode = '2-1' | '1-1-1';
type Slot = 'body' | 'mainHand' | 'offHand' | 'ranged' | 'ring1';
export interface CharacterDraft {
  id: string;
  name: string;
  speciesId: string;
  backgroundId: string;
  classId: string;
  subclassId?: string;
  featId?: string;
  asiBonuses?: Partial<Record<Ability, number>>;
  fightingStyleId?: string;
  divineOrderId?: string;
  level: number;
  abilityMethod: AbilityMethod;
  baseAbilities: Record<Ability, number>;
  backgroundBonuses: Partial<Record<Ability, number>>;
  skills: Skill[];
  weaponMasteries: string[];
  cantrips: ActionId[];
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
const record = (o: unknown) => o !== null && typeof o === 'object' && !Array.isArray(o);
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
  if (!Number.isInteger(d.level) || d.level < 1 || d.level > 5) error('level', 'outOfRange');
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
  const opts = levelOptions(
    content,
    cls,
    d.level,
    typeof d.subclassId === 'string' ? d.subclassId : undefined,
    typeof d.divineOrderId === 'string' ? d.divineOrderId : undefined,
  );
  if (d.featId !== undefined && !opts.feats.includes(d.featId)) error('featId', 'unavailable');
  if (d.fightingStyleId !== undefined && !opts.fightingStyles.includes(d.fightingStyleId))
    error('fightingStyleId', 'unavailable');
  if (d.divineOrderId !== undefined && !opts.divineOrders.includes(d.divineOrderId))
    error('divineOrderId', 'unavailable');
  if (d.asiBonuses !== undefined) {
    const values = d.asiBonuses;
    if (
      d.featId !== 'asi' ||
      !abilityMap(values) ||
      Object.values(values).some((n) => n !== 1 && n !== 2) ||
      Object.values(values).reduce((a, b) => a + b, 0) !== 2
    )
      error('asiBonuses', 'invalidDistribution');
  }
  const check = (field: 'skills' | 'weaponMasteries' | 'cantrips' | 'spells', choices: string[], limit: number) => {
    const values = d[field];
    if (
      !Array.isArray(values) ||
      values.length > limit ||
      new Set(values).size !== values.length ||
      values.some((v) => !choices.includes(v))
    )
      error(field, 'invalidSelection', { limit });
  };
  const skillCount = opts.skillCount + bg.skills.length;
  check('skills', [...opts.skills, ...bg.skills], skillCount);
  if (
    Array.isArray(d.skills) &&
    (d.skills.length !== skillCount || bg.skills.some((s) => !d.skills.includes(s as Skill)))
  )
    error('skills', 'required', { count: skillCount });
  check('weaponMasteries', opts.masteries, opts.masteryLimit);
  check('cantrips', opts.cantrips, opts.cantripLimit);
  check('spells', opts.spells, opts.spellLimit);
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
  const opts = levelOptions(content, cls, d.level, d.subclassId, d.divineOrderId);
  const feat = opts.feats.includes(d.featId ?? '') ? d.featId : undefined;
  const asi: Partial<Record<Ability, number>> =
    feat === 'asi' ? (d.asiBonuses ?? { [cls.primary[0] ?? 'str']: 2 }) : {};
  const abilities = abilityRecord(
    (a) =>
      d.baseAbilities[a] + (Object.hasOwn(d.backgroundBonuses, a) ? (d.backgroundBonuses[a] ?? 0) : 0) + (asi[a] ?? 0),
  );
  const con = abilityMod(abilities.con);
  const features = unique([
    ...opts.features.map((id) =>
      opts.fightingStyles.includes(id) && d.fightingStyleId && opts.fightingStyles.includes(d.fightingStyleId)
        ? d.fightingStyleId
        : id,
    ),
    ...species.traits,
    bg.originFeat,
    ...(feat ? [feat] : []),
  ]);
  const grants = features.flatMap((id) => {
    const grant = content.features[id]?.grants;
    if (!grant) return [];
    if (id === 'infernalLegacy' && d.level < 3) return [{ ...grant, reactions: [], resources: [] }];
    return [grant];
  });
  const ranks: Creature['proficiencies']['skills'] = Object.fromEntries(d.skills.map((s) => [s, 1 as const]));
  for (const id of features) {
    for (const m of content.features[id]?.modifiers ?? []) {
      if (m.m !== 'proficiency') continue;
      for (const p of m.in) {
        if (Object.hasOwn(SKILL_ABILITY, p) && !ranks[p]) ranks[p] = 1;
      }
    }
  }
  for (const c of opts.choices) {
    if (c.c !== 'expertise') continue;
    const eligible = d.skills.filter((s) => content.lists[c.from]?.items.includes(s));
    for (const s of eligible.slice(0, c.count)) ranks[s] = 2;
  }
  const eq = d.equipment;
  const ranged = content.items[eq.ranged ?? '']?.weapon;
  const actions = unique([
    ...d.cantrips,
    ...d.spells,
    ...(eq.mainHand ? ['meleeAttack'] : []),
    ...(ranged ? [ranged.range === 'ranged' ? 'rangedAttack' : 'throw'] : []),
    ...(content.items[eq.offHand ?? '']?.weapon ? ['offhandAttack'] : []),
    ...opts.grants.flatMap((g) => ('action' in g ? [g.action] : [])),
    ...grants.flatMap((g) => g.actions ?? []),
    ...commonActions,
  ]).filter((id) => !!content.actions[id]);
  const reactions = unique(['opportunityAttack', ...d.spells, ...grants.flatMap((g) => g.reactions ?? [])]).filter(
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
      saves: [...cls.saves],
      skills: ranks,
      weapons: opts.weapons.filter(
        (p) =>
          !Object.hasOwn(SKILL_ABILITY, p) &&
          p !== 'disguiseKit' &&
          p !== 'poisonersKit' &&
          p !== 'thievesTools' &&
          content.items[p]?.kind !== 'tool',
      ),
      armor: opts.armor,
    },
    features,
    actions,
    reactions,
    resources,
    weaponMasteries: [...d.weaponMasteries],
    equipment: { ...eq },
    inventory: [...d.consumables],
    // Reuse a registered rig, never the source character's stats, equipment or identity.
    modelKey: classArt(content, cls.id)?.modelKey ?? `custom-${cls.id}`,
    ...(!cls.spellcasting && actions.some((id) => content.actions[id]?.spell)
      ? { spellcasting: { ability: 'cha' as const } }
      : {}),
    portrait: d.appearance.portraitId,
  };
  const ctx = inspectTemplate(template, content);
  for (const { mod } of collectModifiers(ctx.state, ctx.roles.self, ctx.content)) {
    if (mod.m === 'hpMax') template.hp.max += evaluateValue(mod.add, ctx);
  }
  for (const { res, max: expr } of [
    ...opts.grants.flatMap((g) => ('resource' in g ? [{ res: g.resource, max: g.max }] : [])),
    ...grants.flatMap((g) => g.resources ?? []),
  ]) {
    const max = Math.max(resources[res]?.max ?? 0, evaluateValue(expr, ctx));
    resources[res] = { current: max, max };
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
    spellAttack: spellDc === undefined ? undefined : queries.attackBonus(state, id, content, { kind: 'rangedSpell' }),
    actions: ownActions(state, actor, content),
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
  opts: { id?: string; name?: string; level?: number } = {},
): CharacterDraft {
  const cls = content.classes[classId];
  if (!cls || !known(content.classes, classId)) throw new Error('creator.unknownClass');
  const level = Number.isFinite(opts.level) ? Math.max(1, Math.min(5, Math.trunc(opts.level ?? 3))) : 3;
  const subclassId =
    level >= cls.subclassLevel ? Object.values(content.subclasses).find((s) => s.classId === classId)?.id : undefined;
  const defaultDivineOrder = levelOptions(content, cls, level, subclassId).divineOrders[0];
  const choices = levelOptions(content, cls, level, subclassId, defaultDivineOrder);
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
    (bg) => unique([...bg.skills, ...choices.skills]).length >= choices.skillCount + bg.skills.length,
  );
  const bg = backgrounds.find((b) => b.abilities.includes(order[0] ?? 'str')) ?? backgrounds[0];
  const species = content.species.human ?? Object.values(content.species)[0];
  if (!bg || !species) throw new Error('creator.noOrigins');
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
    speciesId: species.id,
    backgroundId: bg.id,
    abilityMethod: 'standardArray',
    baseAbilities: abilityRecord((a) => STANDARD_ARRAY[score(a)] ?? 8),
    backgroundBonuses: { [major ?? bg.abilities[0]]: 2, [minor ?? bg.abilities[1]]: 1 },
    skills: unique([...bg.skills, ...choices.skills]).slice(0, bg.skills.length + choices.skillCount) as Skill[],
    weaponMasteries: unique([...equipped, ...choices.masteries])
      .filter((k) => choices.masteries.includes(k))
      .slice(0, choices.masteryLimit),
    cantrips: choices.cantrips.slice(0, choices.cantripLimit),
    spells: choices.spells.slice(0, choices.spellLimit),
    ...(level >= 4 && choices.feats.includes('asi') ? { featId: 'asi' } : {}),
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
    spells: ['fireball', 'lightningBolt', 'counterspell', 'shield'],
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

export function createArchetypeDraft(id: BattleArchetypeId, content: ContentBundle): CharacterDraft {
  const preset = ALL_BATTLE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error('creator.unknownArchetype');
  const d = createDefaultDraft(preset.classId, content, preset);
  const cls = content.classes[d.classId];
  if (!cls) throw new Error('creator.unknownClass');
  if (content.species[preset.speciesId]) d.speciesId = preset.speciesId;
  if (content.subclasses[preset.subclassId]) d.subclassId = preset.subclassId;
  let opts = levelOptions(content, cls, d.level, d.subclassId, d.divineOrderId);
  if (
    'divineOrderId' in preset &&
    typeof preset.divineOrderId === 'string' &&
    opts.divineOrders.includes(preset.divineOrderId) &&
    d.divineOrderId !== preset.divineOrderId
  ) {
    d.divineOrderId = preset.divineOrderId;
    opts = levelOptions(content, cls, d.level, d.subclassId, d.divineOrderId);
    d.cantrips = unique([...d.cantrips, ...opts.cantrips])
      .filter((cantrip) => opts.cantrips.includes(cantrip))
      .slice(0, opts.cantripLimit);
  }
  if ('featId' in preset && opts.feats.includes(preset.featId)) d.featId = preset.featId;
  if ('cantrips' in preset) {
    d.cantrips = unique([...preset.cantrips, ...d.cantrips])
      .filter((cantrip) => opts.cantrips.includes(cantrip))
      .slice(0, opts.cantripLimit);
  }
  if ('spells' in preset) {
    d.spells = unique([...preset.spells, ...d.spells])
      .filter((spell) => opts.spells.includes(spell))
      .slice(0, opts.spellLimit);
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
