import {
  ABILITIES,
  type Ability,
  type ActionId,
  BOON_ABILITY_OPTIONS,
  BOON_ENERGIES,
  type Choice,
  type ClassDef,
  type ContentBundle,
  type CreatureTemplate,
  collectModifiers,
  compileMap,
  createInitialState,
  type DamageType,
  evaluateValue,
  FEAT_ABILITY_OPTIONS,
  FEAT_PREREQUISITES,
  featSpellcasting,
  type Grant,
  INVOCATION_MIN_LEVEL,
  type ItemDef,
  MAX_CHARACTER_LEVEL,
  mysticArcanumOptions,
  SKILL_ABILITY,
  type Skill,
  savantOptions,
  signatureSpellOptions,
  spellMasteryOptions,
  type WeaponFilter,
  WIZARD_PREPARED,
} from '@luprodo/rules';

export const skills = Object.keys(SKILL_ABILITY) as Skill[];
export const unique = <T>(list: T[]) => [...new Set(list)];

// An empty sandbox lets preview, caps and catalog entries use the real rules
// queries (including equipped instances) even for bundles without a campaign map.
const map = compileMap({
  id: 'preview',
  name: 'preview',
  size: { w: 2, d: 2 },
  cell: 0.5,
  brushes: [],
  props: [],
  zones: [],
  lighting: { timeOfDay: 'day', sunDir: { x: 0, y: 1, z: 0 } },
  spawns: [{ id: 'hero', entityTemplate: 'preview', faction: 'party', pos: { x: 1, y: 0, z: 1 }, facing: 0 }],
});
export function inspectTemplate(template: CreatureTemplate, bundle: ContentBundle) {
  const content = { ...bundle, creatures: { ...bundle.creatures, [template.id]: template } };
  const state = createInitialState({
    seed: 'preview',
    map,
    content,
    scenario: {
      id: 'preview',
      mapId: 'preview',
      party: [{ templateId: template.id, spawnId: 'hero', controller: 'p1' }],
      npcs: [],
      encounters: {},
      dialogues: [],
    },
  });
  return { state, content, roles: { self: 'hero' } };
}

export { MAX_CHARACTER_LEVEL } from '@luprodo/rules';
/** All levels supported by the builder. Shared with the web selector. */
export const CREATOR_LEVELS: readonly number[] = Array.from({ length: MAX_CHARACTER_LEVEL }, (_, i) => i + 1);
export const MAX_PLAYABLE_LEVEL = MAX_CHARACTER_LEVEL;

export { checkFeatPrerequisite, FEAT_PREREQUISITES, type FeatPrerequisite, INVOCATION_MIN_LEVEL } from '@luprodo/rules';

export function defaultAsiFor(
  totals: Record<Ability, number>,
  primary: readonly Ability[],
): Partial<Record<Ability, number>> {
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

export type Slot = 'body' | 'mainHand' | 'offHand' | 'ranged' | 'ring1';
export const slotNames: Slot[] = ['body', 'mainHand', 'offHand', 'ranged', 'ring1'];
export function equipmentAllowed(slot: Slot, id: string, content: ContentBundle, opts: LevelOptions) {
  const item = content.items[id];
  if (!item?.slots?.includes(slot)) return false;
  if (slot === 'body') return !!item.armor && opts.armor.includes(item.armor.category);
  if (slot === 'ring1') return true;
  if (slot === 'offHand' && item.shield) return opts.armor.includes('shield');
  const w = item.weapon;
  return !!w && [w.category, w.kind, id].some((p) => opts.weapons.includes(p));
}

export interface FeatSlotSelection {
  featId?: string;
  featAbility?: Ability;
  asiBonuses?: Partial<Record<Ability, number>>;
}

export interface ResolvedFeatSlot {
  level: number;
  options: string[];
  abilityCap: number;
  featId?: string;
  featAbility?: Ability;
  featAbilities: Ability[];
  asiBonuses?: Partial<Record<Ability, number>>;
}

export interface LevelSelections {
  subclassId?: string;
  divineOrderId?: string;
  fightingStyleId?: string;
  secondFightingStyleId?: string;
  primalOrderId?: string;
  blessedStrikesId?: string;
  elementalFuryId?: string;
  elementalAffinityId?: string;
  maneuverIds?: string[];
  invocationIds?: string[];
  metamagicIds?: string[];
  speciesId?: string;
  speciesLineageId?: string;
  backgroundId?: string;
  originFeatId?: string;
  featId?: string;
  featAbility?: Ability;
  asiBonuses?: Partial<Record<Ability, number>>;
  extraFeats?: Record<number, FeatSlotSelection>;
  skills?: Skill[];
  expertiseSkills?: Skill[];
  spells?: ActionId[];
  mysticArcanum?: Partial<Record<6 | 7 | 8 | 9, ActionId>>;
  spellMastery?: Record<1 | 2, ActionId>;
  signatureSpells?: ActionId[];
  energyResistances?: DamageType[];
  boonExpertise?: Skill;
  /** Wizard only. Omitted on legacy drafts; an explicit empty list prepares nothing. */
  preparedSpells?: ActionId[];
  savantSpells?: ActionId[];
  studentSkill?: Skill;
  magicalDiscoveriesSpells?: ActionId[];
}

const isSkill = (s: string): s is Skill => typeof s === 'string' && Object.hasOwn(SKILL_ABILITY, s);
const armorProfs = new Set(['light', 'medium', 'heavy', 'shield']);
const tradition = (id: string) => (id === 'magicInitiate' ? 'magicInitiateWizard' : id);

export function spellLevel(content: ContentBundle, id: ActionId) {
  const reaction = content.reactions[id];
  const slot = reaction?.cost.find((r) => r.res === 'spellSlot');
  return (
    content.actions[id]?.spell?.level ??
    reaction?.minSlotLevel ??
    (slot ? (typeof slot.level === 'number' ? slot.level : 1) : undefined)
  );
}

function pick(options: string[], id?: string, fallback = options[0]) {
  return id && options.includes(id) ? id : fallback;
}

function pickMany<T extends string>(options: T[], ids: T[] | undefined, limit: number) {
  if (ids === undefined) return options.slice(0, limit);
  return Array.isArray(ids) ? ids.filter((id) => options.includes(id)).slice(0, limit) : [];
}

/** Mastered spells stay in the book but do not consume daily preparation picks. */
export function wizardMastery(content: ContentBundle, book: string[], selected?: LevelSelections['spellMastery']) {
  const options = { 1: spellMasteryOptions(content, book, 1), 2: spellMasteryOptions(content, book, 2) };
  const choose = (circle: 1 | 2, preferred: string[]) =>
    pick(
      options[circle],
      selected?.[circle],
      preferred.find((id) => options[circle].includes(id)),
    );
  const first = choose(1, ['magicMissile', 'chromaticOrb', 'mageArmor']);
  const second = choose(2, ['scorchingRay', 'web', 'shatter']);
  return { options, selected: first && second ? { 1: first, 2: second } : undefined };
}

export function featAbilitiesFor(content: ContentBundle, id: string): Ability[] {
  const feat = content.features[id];
  return [
    ...(feat?.abilityOptions ??
      BOON_ABILITY_OPTIONS[id] ??
      FEAT_ABILITY_OPTIONS[id] ??
      (feat?.category === 'epicBoon' ? ABILITIES : [])),
  ];
}

export function wizardSignatures(content: ContentBundle, book: string[], selected?: string[]) {
  const options = signatureSpellOptions(content, book);
  return unique([...(selected ?? []), 'fireball', 'counterspell', ...options])
    .filter((id) => options.includes(id))
    .slice(0, 2);
}

function resolveFeatures(
  content: ContentBundle,
  level: number,
  d: LevelSelections,
  levels: { level: number; choices?: Choice[] }[],
  grants: Grant[],
  choices: Choice[],
  classSaves: readonly Ability[],
  hasSpellcasting: boolean,
) {
  const list = (id: string) => content.lists[id]?.items ?? [];
  // Repeated choices (invocations at 1/2/5/7, maneuvers at 3/7, fighting styles at 1/7) add picks, not duplicate options.
  const pool = (id: string) => {
    const entries = choices.flatMap((c) => (c.c === 'feature' && c.id === id ? [c] : []));
    return {
      options: unique(entries.flatMap((c) => list(c.from))),
      limit: entries.reduce((n, c) => n + c.count, 0),
    };
  };
  const grantedFeatureIds = new Set(grants.flatMap((g) => ('feature' in g ? [g.feature] : [])));
  const available = (id: string) => !FEAT_PREREQUISITES[id]?.requiresSpellcasting || hasSpellcasting;
  const epicBoons =
    level >= 19
      ? Object.values(content.features)
          .filter((f) => f.category === 'epicBoon' && available(f.id))
          .map((f) => f.id)
      : [];
  const feats = unique([...pool('feat').options, ...pool('epicBoon').options, ...epicBoons]).filter(available);
  const featLevels = unique([
    ...levels
      .filter((l) => l.choices?.some((c) => c.c === 'feature' && (c.id === 'feat' || c.id === 'epicBoon')))
      .map((l) => l.level),
    ...(level >= 19 ? [19] : []),
  ]).sort((a, b) => a - b);
  const { options: fightingStyles, limit: fightingStyleLimit } = pool('fightingStyle');
  const divineOrders = pool('divineOrder').options;
  const primalOrders = pool('primalOrder').options;
  const blessedStrikesOptions = pool('blessedStrikes').options;
  const elementalFuryOptions = pool('elementalFury').options;
  const elementalAffinityOptions = pool('elementalAffinity').options;
  const { options: maneuvers, limit: maneuverLimit } = pool('maneuvers');
  const extInvocations = pool('invocations');
  const coreInvocations = pool('invocationsL7');
  const invocationLimit = extInvocations.limit > 0 ? extInvocations.limit : coreInvocations.limit;
  const invocations =
    extInvocations.limit > 0
      ? extInvocations.options.filter((id) => level >= (INVOCATION_MIN_LEVEL[id] ?? 1))
      : coreInvocations.options.filter((id) => !grantedFeatureIds.has(id));
  const { options: metamagic, limit: metamagicLimit } = pool('metamagic');
  const species = typeof d.speciesId === 'string' ? content.species[d.speciesId] : undefined;
  const bg = typeof d.backgroundId === 'string' ? content.backgrounds[d.backgroundId] : undefined;
  const speciesLineages = species?.lineage ? list(species.lineage.from) : [];
  const resolveFeatSlot = (slotLevel: number): ResolvedFeatSlot => {
    const raw: FeatSlotSelection | undefined =
      slotLevel === 4
        ? { featId: d.featId, featAbility: d.featAbility, asiBonuses: d.asiBonuses }
        : d.extraFeats?.[slotLevel];
    const options = feats.filter(
      (id) => slotLevel >= (content.features[id]?.minLevel ?? 1) && (slotLevel >= 19 || !epicBoons.includes(id)),
    );
    const slotFeatId = raw?.featId && options.includes(raw.featId) ? raw.featId : undefined;
    const slotFeatAbilities = slotFeatId
      ? featAbilitiesFor(content, slotFeatId).filter((ab) => slotFeatId !== 'resilient' || !classSaves.includes(ab))
      : [];
    const slotFeatAbility =
      raw?.featAbility && slotFeatAbilities.includes(raw.featAbility)
        ? raw.featAbility
        : slotFeatId === 'resilient'
          ? slotFeatAbilities.includes('con')
            ? 'con'
            : slotFeatAbilities.includes('wis')
              ? 'wis'
              : slotFeatAbilities[0]
          : slotFeatAbilities[0];
    return {
      level: slotLevel,
      options,
      abilityCap: slotFeatId && epicBoons.includes(slotFeatId) ? 30 : 20,
      ...(slotFeatId ? { featId: slotFeatId } : {}),
      ...(slotFeatAbility ? { featAbility: slotFeatAbility } : {}),
      featAbilities: slotFeatAbilities,
      ...(slotFeatId === 'asi' && raw?.asiBonuses ? { asiBonuses: raw.asiBonuses } : {}),
    };
  };
  const featSlots = featLevels.map(resolveFeatSlot);
  const level4Slot = featSlots.find((s) => s.level === 4);
  const featAbilities = level4Slot?.featAbilities ?? [];
  const featAbility = level4Slot?.featAbility;
  const pickedFeatTraditions = new Set(featSlots.flatMap((s) => (s.featId ? [tradition(s.featId)] : [])));
  const originFeats = species?.traits?.includes('versatile')
    ? unique([...list('originFeats'), ...list('magicInitiateTraditions')]).filter(
        (id) => (!bg || tradition(id) !== tradition(bg.originFeat)) && !pickedFeatTraditions.has(tradition(id)),
      )
    : [];
  // Preserve the old, fixed Tiefling legacy when opening a v1 draft.
  const lineage = pick(
    speciesLineages,
    d.speciesLineageId,
    speciesLineages.find((id) => id === 'tieflingInfernal') ?? speciesLineages[0],
  );
  // Warden preserves the base cantrip budget of existing druids.
  const primalOrderId = pick(
    primalOrders,
    d.primalOrderId,
    primalOrders.find((id) => id === 'primalOrderWarden') ?? primalOrders[0],
  );
  const originFeatId = pick(originFeats, d.originFeatId);
  const fightingStyleId = pick(fightingStyles, d.fightingStyleId);
  const secondFightingStyles = fightingStyleLimit >= 2 ? fightingStyles.filter((id) => id !== fightingStyleId) : [];
  const secondFightingStyleId =
    fightingStyleLimit >= 2 ? pick(secondFightingStyles, d.secondFightingStyleId) : undefined;
  const divineOrderId = pick(divineOrders, d.divineOrderId);
  const blessedStrikesId = pick(blessedStrikesOptions, d.blessedStrikesId);
  const elementalFuryId = pick(elementalFuryOptions, d.elementalFuryId);
  const elementalAffinityId = pick(elementalAffinityOptions, d.elementalAffinityId);
  const maneuverIds = pickMany(maneuvers, d.maneuverIds, maneuverLimit);
  const invocationIds = pickMany(invocations, d.invocationIds, invocationLimit);
  const metamagicIds = pickMany(metamagic, d.metamagicIds, metamagicLimit);
  const features = unique(
    [
      ...grants.flatMap((g) => ('feature' in g ? [g.feature] : [])),
      fightingStyleId,
      secondFightingStyleId,
      divineOrderId,
      primalOrderId,
      blessedStrikesId,
      elementalFuryId,
      elementalAffinityId,
      ...maneuverIds,
      ...invocationIds,
      ...metamagicIds,
      ...(species?.traits ?? []),
      lineage,
      bg?.originFeat,
      originFeatId,
      ...featSlots.map((s) => s.featId),
    ].filter((id): id is string => id !== undefined),
  );
  return {
    features,
    feats,
    epicBoons,
    energyOptions: BOON_ENERGIES,
    featLevels,
    featSlots,
    fightingStyles,
    fightingStyleLimit,
    fightingStyleId,
    secondFightingStyles,
    secondFightingStyleId,
    divineOrders,
    divineOrderId,
    primalOrders,
    primalOrderId,
    blessedStrikesOptions,
    blessedStrikesId,
    elementalFuryOptions,
    elementalFuryId,
    elementalAffinityOptions,
    elementalAffinityId,
    speciesLineages,
    speciesLineageId: lineage,
    originFeats,
    originFeatId,
    featAbility,
    featAbilities,
    maneuvers,
    maneuverLimit,
    maneuverIds,
    invocations,
    invocationLimit,
    invocationIds,
    metamagic,
    metamagicLimit,
    metamagicIds,
  };
}

/** Pass the draft as argument four for origin-, skill- and choice-aware options. */
export function levelOptions(
  content: ContentBundle,
  cls: ClassDef,
  level: number,
  selections?: string | LevelSelections,
  divineOrderId?: string,
) {
  const d = typeof selections === 'object' && selections ? selections : { subclassId: selections, divineOrderId };
  const candidate =
    typeof d.subclassId === 'string' && level >= cls.subclassLevel ? content.subclasses[d.subclassId] : undefined;
  const sub = candidate?.classId === cls.id ? candidate : undefined;
  const levels = [...cls.levels, ...(sub?.levels ?? [])].filter((l) => l.level <= level);
  const grants = levels.flatMap((l) => l.grants ?? []);
  const choices = levels.flatMap((l) => l.choices ?? []);
  const list = (id: string) => content.lists[id]?.items ?? [];
  const casting = featSpellcasting(content, [{ classId: cls.id, subclassId: sub?.id, level }]);
  const resolved = resolveFeatures(content, level, d, levels, grants, choices, cls.saves, casting.spellcastingFeature);
  const { features } = resolved;
  const featureGrants = features.flatMap((id) => {
    const grant = content.features[id]?.grants;
    if (!grant) return [];
    if (id === 'infernalLegacy' && level < 3) return [{ ...grant, reactions: [], resources: [] }];
    return [grant];
  });
  const resourceGrants = [
    ...grants.flatMap((g) => ('resource' in g ? [{ res: g.resource, max: g.max }] : [])),
    ...featureGrants.flatMap((g) => g.resources ?? []),
  ];
  const ctx = inspectTemplate(
    {
      id: 'preview',
      name: 'preview',
      kind: 'character',
      source: 'original',
      license: 'project',
      modelKey: 'preview',
      size: 'medium',
      creatureType: 'humanoid',
      hp: { max: 1 },
      speed: { ft: 30 },
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      classes: [{ classId: cls.id, level, subclassId: sub?.id }],
      features,
      proficiencies: { skills: {}, armor: [], weapons: [], saves: [] },
    },
    content,
  );
  // Run the same conditional grants and slot tables as combat. Only the permanent
  // lineage tier is needed here; ability-dependent pools use the real hero below.
  const tier = resourceGrants.find((g) => g.res === 'lineageLevel');
  const actor = ctx.state.entities[ctx.roles.self];
  if (tier && actor) {
    const max = evaluateValue(tier.max, ctx);
    actor.resources[tier.res] = { max, current: max };
  }
  const mods = collectModifiers(ctx.state, ctx.roles.self, ctx.content).map(({ mod }) => mod);
  const spellSlots: number[] = [];
  for (const mod of mods) {
    if (mod.m !== 'resourceMax' || mod.res !== 'spellSlot' || !mod.level) continue;
    const i = mod.level - 1;
    while (spellSlots.length <= i) spellSlots.push(0);
    spellSlots[i] = (spellSlots[i] ?? 0) + evaluateValue(mod.add, ctx);
  }
  while (spellSlots.length && !spellSlots.at(-1)) spellSlots.pop();
  const activeGrants = [...featureGrants, ...mods.filter((m) => m.m === 'grant')];
  const grantedActions = unique([
    ...grants.flatMap((g) => ('action' in g ? [g.action] : [])),
    ...activeGrants.flatMap((g) => g.actions ?? []),
  ]);
  const grantedReactions = unique(activeGrants.flatMap((g) => g.reactions ?? []));
  const alwaysPreparedSpells: ActionId[] = unique<string>([...grantedActions, ...grantedReactions]).filter(
    (id) => spellLevel(content, id) !== undefined,
  );
  const spellcastingAbility =
    cls.spellcasting?.ability ?? sub?.spellcasting?.ability ?? (alwaysPreparedSpells.length ? 'cha' : undefined);
  const bonusProfs = mods.flatMap((m) => (m.m === 'proficiency' ? m.in : []));
  const armor = unique([...cls.proficiencies.armor, ...bonusProfs.filter((p) => armorProfs.has(p))]);
  const weaponKinds = new Set([
    'simple',
    'martial',
    'improvised',
    ...Object.values(content.items).flatMap((i) => (i.weapon ? [i.id, i.weapon.kind] : [])),
  ]);
  // Pact of the Blade grants proficiency only on melee attacks. Allow those
  // weapon kinds during equipment selection without unlocking martial bows.
  const meleeKinds = features.includes('pactOfTheBlade')
    ? Object.values(content.items).flatMap(({ weapon }) =>
        weapon?.range === 'melee' && weapon.category === 'martial' ? [weapon.kind] : [],
      )
    : [];
  const weapons = unique([
    ...cls.proficiencies.weapons,
    ...bonusProfs.filter((p) => weaponKinds.has(p)),
    ...meleeKinds,
  ]);
  const mastery = choices.find((c) => c.c === 'weaponMastery');
  const allowedWeapon = (item: ItemDef, filter: WeaponFilter = {}) => {
    const w = item.weapon;
    return (
      !!w &&
      [w.category, w.kind, item.id].some((k) => weapons.includes(k)) &&
      (!filter.range || filter.range === w.range) &&
      (!filter.kinds || filter.kinds.includes(w.kind)) &&
      (!filter.category || filter.category.includes(w.category)) &&
      (!filter.properties || filter.properties.every((p) => w.properties.includes(p)))
    );
  };
  const masteries = mastery
    ? unique(
        Object.values(content.items).flatMap((i) =>
          i.weapon && allowedWeapon(i, mastery.kinds) ? [i.weapon.kind] : [],
        ),
      )
    : [];
  const mysticArcanum: NonNullable<LevelSelections['mysticArcanum']> = {};
  const arcanumChoices = choices
    .filter((ch) => ch.c === 'mysticArcanum')
    .map(({ circle }) => {
      const options = mysticArcanumOptions(content, circle);
      const id = pick(options, d.mysticArcanum?.[circle]);
      if (id) mysticArcanum[circle] = id;
      return { circle, options };
    });
  const spellChoices = choices.filter((c) => c.c === 'spells');
  const cantrips = unique(spellChoices.filter((c) => c.maxLevel === 0).flatMap((c) => list(c.from))).filter(
    (id) => content.actions[id]?.spell?.level === 0,
  );
  const discoveryChoices = spellChoices.filter((c) => c.from === 'magicalDiscoveriesSpells');
  const leveled = spellChoices.filter((c) => c.maxLevel !== 0 && c.from !== 'magicalDiscoveriesSpells');
  const filterLeveled = (poolChoices: typeof leveled) =>
    unique(poolChoices.flatMap((c) => list(c.from))).filter((id) => {
      const circle = spellLevel(content, id) ?? 0;
      return (
        circle > 0 &&
        spellSlots.some((n, idx) => idx + 1 >= circle && n > 0) &&
        poolChoices.some((c) => list(c.from).includes(id) && (c.maxLevel === undefined || c.maxLevel >= circle))
      );
    });
  const spells = filterLeveled(
    features.includes('magicalSecrets')
      ? [
          ...leveled,
          ...['clericSpells', 'wizardSpells', 'druidSpells'].map((from) => ({
            c: 'spells' as const,
            from,
            count: 0,
            maxLevel: spellSlots.length,
          })),
        ]
      : leveled,
  );
  const magicalDiscoveriesOptions = filterLeveled(discoveryChoices);
  const magicalDiscoveriesLimit = discoveryChoices.reduce((n, c) => n + c.count, 0);
  const magicalDiscoveriesSpells =
    d.magicalDiscoveriesSpells === undefined
      ? magicalDiscoveriesOptions.filter((id) => !alwaysPreparedSpells.includes(id)).slice(0, magicalDiscoveriesLimit)
      : pickMany(magicalDiscoveriesOptions, d.magicalDiscoveriesSpells, magicalDiscoveriesLimit);
  const cantripLimit =
    spellChoices.reduce((n, c) => n + (c.maxLevel === 0 ? c.count : 0), 0) +
    Number(features.includes('divineOrderThaumaturge') || features.includes('primalOrderMagician'));
  const spellLimit = leveled.reduce((n, c) => n + c.count, 0);
  const preparedSpellLimit = cls.id === 'wizard' ? (WIZARD_PREPARED[level - 1] ?? 0) : 0;
  const book = pickMany(spells, d.spells ?? [], spellLimit);
  const savantPool = features.includes('evocationSavant')
    ? savantOptions(content).filter((id) => !alwaysPreparedSpells.includes(id) && !book.includes(id))
    : [];
  const savantSpells = pickMany(savantPool, d.savantSpells, 2);
  const fullBook = [...book, ...savantSpells];
  const masteryChoice = choices.some((ch) => ch.c === 'spellMastery')
    ? wizardMastery(content, fullBook, d.spellMastery)
    : undefined;
  const signatureOptions = cls.id === 'wizard' && level >= 20 ? signatureSpellOptions(content, fullBook) : undefined;
  const signatureSpells = signatureOptions ? pickMany(signatureOptions, d.signatureSpells ?? [], 2) : undefined;
  const mastered = [...Object.values(masteryChoice?.selected ?? {}), ...(signatureSpells ?? [])];
  const preparationOptions = preparedSpellLimit
    ? fullBook.filter((id) => !alwaysPreparedSpells.includes(id) && !mastered.includes(id))
    : [];
  // Old drafts have only a book. Keep its order and skip free grants when filling the active subset.
  const preparedSpells = pickMany(preparationOptions, d.preparedSpells, preparedSpellLimit);
  const classSkills = list(cls.proficiencies.skills.from).filter(isSkill);
  const extraSkillCount = Number(features.includes('skillful'));
  const selectedSkills = Array.isArray(d.skills) ? d.skills.filter(isSkill) : [];
  const fixedSkills = bonusProfs.filter(isSkill);
  const proficientSkills = unique([...selectedSkills, ...fixedSkills]);
  // v1 drafts contain just background + class skills. Fill Skillful without
  // changing their serialized selections or duplicating a fixed proficiency.
  const bg = typeof d.backgroundId === 'string' ? content.backgrounds[d.backgroundId] : undefined;
  if (extraSkillCount && selectedSkills.length === cls.proficiencies.skills.choose + (bg?.skills?.length ?? 0)) {
    const extra = skills.find((s) => !proficientSkills.includes(s));
    if (extra) proficientSkills.push(extra);
  }
  const studentOptions = features.includes('studentOfWar')
    ? classSkills.filter((s) => !proficientSkills.includes(s) && !bg?.skills.includes(s))
    : [];
  const studentSkill =
    d.studentSkill && studentOptions.includes(d.studentSkill)
      ? d.studentSkill
      : studentOptions.includes('history')
        ? 'history'
        : studentOptions[0];
  if (studentSkill) proficientSkills.push(studentSkill);
  const expertise = choices.flatMap((c) => (c.c === 'expertise' ? [c] : []));
  const expertiseLimit = expertise.reduce((n, c) => n + c.count, 0);
  const eligible = unique(expertise.flatMap((c) => list(c.from))).filter(isSkill);
  const expertiseOptions = d.skills === undefined ? eligible : proficientSkills.filter((s) => eligible.includes(s));
  const expertiseSkills = pickMany(expertiseOptions, d.expertiseSkills, expertiseLimit);
  return {
    ...resolved,
    casting,
    arcanumChoices,
    mysticArcanum,
    signatureOptions,
    signatureSpells,
    boonExpertiseOptions: skills.filter((s) => !expertiseSkills.includes(s)),
    masteryOptions: masteryChoice?.options,
    spellMastery: masteryChoice?.selected,
    fixedSkills,
    studentOptions,
    studentSkill,
    savantPool,
    savantSpells,
    expertiseSkills,
    expertiseOptions,
    expertiseLimit,
    proficientSkills,
    extraSkillCount,
    grantedActions,
    grantedReactions,
    resourceGrants,
    alwaysPreparedSpells,
    spellcastingAbility,
    grants,
    choices,
    armor,
    weapons,
    masteries,
    masteryLimit: mastery ? evaluateValue(mastery.count, ctx) : 0,
    skills: classSkills,
    skillCount: cls.proficiencies.skills.choose,
    cantrips,
    spells,
    cantripLimit,
    spellLimit,
    preparedSpellLimit,
    preparationOptions,
    preparedSpells,
    magicalDiscoveriesOptions,
    magicalDiscoveriesLimit,
    magicalDiscoveriesSpells,
    spellSlots,
  };
}

export function getCreatorCatalog(content: ContentBundle) {
  const classes = Object.values(content.classes);
  const subclasses = Object.values(content.subclasses);
  const items = Object.values(content.items);
  const featureList = (list: string) => (content.lists[list]?.items ?? []).flatMap((id) => content.features[id] ?? []);
  const species = Object.values(content.species);
  const speciesLineagesBySpecies = Object.fromEntries(
    species.map((s) => [s.id, s.lineage ? featureList(s.lineage.from) : []]),
  );
  const featAbilityOptions: Record<string, Ability[]> = Object.fromEntries(
    Object.entries(FEAT_ABILITY_OPTIONS)
      .filter(([id]) => content.features[id])
      .map(([id, options]) => [id, [...options]]),
  );
  const epicBoons = Object.values(content.features).filter((f) => f.category === 'epicBoon');
  for (const boon of epicBoons) featAbilityOptions[boon.id] = featAbilitiesFor(content, boon.id);
  const byClass = <T>(fn: (cls: ClassDef) => T): Record<string, T> =>
    Object.fromEntries(classes.map((c) => [c.id, fn(c)]));
  const levelsByClass = byClass((c) =>
    Object.fromEntries(CREATOR_LEVELS.map((level) => [level, levelOptions(content, c, level)])),
  );
  const levelsBySubclass = Object.fromEntries(
    subclasses.flatMap((s) => {
      const cls = content.classes[s.classId];
      if (!cls) return [];
      return [
        [s.id, Object.fromEntries(CREATOR_LEVELS.map((level) => [level, levelOptions(content, cls, level, s.id)]))],
      ];
    }),
  );
  return {
    classes,
    feats: featureList('levelFourFeats'),
    epicBoons,
    energyOptions: BOON_ENERGIES,
    featAbilityOptions,
    featPrerequisites: FEAT_PREREQUISITES,
    originFeats: featureList('originFeats'),
    magicInitiateTraditions: featureList('magicInitiateTraditions'),
    speciesLineagesBySpecies,
    divineOrders: featureList('divineOrders'),
    primalOrders: featureList('primalOrders'),
    blessedStrikesOptions: featureList('blessedStrikesOptions'),
    elementalFuryOptions: featureList('elementalFuryOptions'),
    maneuvers: featureList('battleMasterManeuvers'),
    invocations: featureList('warlockInvocations'),
    metamagic: featureList('metamagicOptions'),
    fightingStyles: featureList('fightingStyles'),
    magicalDiscoveriesSpells: content.lists.magicalDiscoveriesSpells?.items ?? [],
    subclasses,
    subclassesByClass: byClass((c) => subclasses.filter((s) => s.classId === c.id)),
    species,
    backgrounds: Object.values(content.backgrounds),
    skills: [...skills],
    levelsByClass,
    levelsBySubclass,
    weapons: items.filter((i) => i.weapon),
    armors: items.filter((i) => i.armor),
    shields: items.filter((i) => i.shield),
    rings: items.filter((i) => i.slots?.includes('ring1')),
    consumables: items.filter((i) => i.kind === 'consumable'),
  };
}

export type CreatorCatalog = ReturnType<typeof getCreatorCatalog>;
export type LevelOptions = ReturnType<typeof levelOptions>;

export function abilityRecord(fn: (a: Ability) => number): Record<Ability, number> {
  return { str: fn('str'), dex: fn('dex'), con: fn('con'), int: fn('int'), wis: fn('wis'), cha: fn('cha') };
}
