import { FEAT_ABILITY_OPTIONS } from '@luprodo/content';
import {
  type Ability,
  type ActionId,
  type Choice,
  type ClassDef,
  type ContentBundle,
  type CreatureTemplate,
  collectModifiers,
  compileMap,
  createInitialState,
  evaluateValue,
  type Grant,
  type ItemDef,
  SKILL_ABILITY,
  type Skill,
  type WeaponFilter,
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

export interface LevelSelections {
  subclassId?: string;
  divineOrderId?: string;
  fightingStyleId?: string;
  primalOrderId?: string;
  maneuverIds?: string[];
  invocationIds?: string[];
  metamagicIds?: string[];
  speciesId?: string;
  speciesLineageId?: string;
  backgroundId?: string;
  originFeatId?: string;
  featId?: string;
  featAbility?: Ability;
  skills?: Skill[];
  expertiseSkills?: Skill[];
}

const isSkill = (s: string): s is Skill => typeof s === 'string' && Object.hasOwn(SKILL_ABILITY, s);
const armorProfs = new Set(['light', 'medium', 'heavy', 'shield']);
const tradition = (id: string) => (id === 'magicInitiate' ? 'magicInitiateWizard' : id);

function spellLevel(content: ContentBundle, id: ActionId) {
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

function resolveFeatures(
  content: ContentBundle,
  level: number,
  d: LevelSelections,
  grants: Grant[],
  choices: Choice[],
) {
  const list = (id: string) => content.lists[id]?.items ?? [];
  // Repeated choices (invocations at 1/2/5) add picks, not duplicate options.
  const pool = (id: string) => {
    const entries = choices.flatMap((c) => (c.c === 'feature' && c.id === id ? [c] : []));
    return {
      options: unique(entries.flatMap((c) => list(c.from))),
      limit: entries.reduce((n, c) => n + c.count, 0),
    };
  };
  const feats = pool('feat').options;
  const fightingStyles = pool('fightingStyle').options;
  const divineOrders = pool('divineOrder').options;
  const primalOrders = pool('primalOrder').options;
  const { options: maneuvers, limit: maneuverLimit } = pool('maneuvers');
  const { options: invocationPool, limit: invocationLimit } = pool('invocations');
  const invocations = invocationPool.filter((id) => id !== 'thirstingBlade' || level >= 5);
  const { options: metamagic, limit: metamagicLimit } = pool('metamagic');
  const species = typeof d.speciesId === 'string' ? content.species[d.speciesId] : undefined;
  const bg = typeof d.backgroundId === 'string' ? content.backgrounds[d.backgroundId] : undefined;
  const speciesLineages = species?.lineage ? list(species.lineage.from) : [];
  const featId = d.featId && feats.includes(d.featId) ? d.featId : undefined;
  const originFeats = species?.traits?.includes('versatile')
    ? unique([...list('originFeats'), ...list('magicInitiateTraditions')]).filter(
        (id) => (!bg || tradition(id) !== tradition(bg.originFeat)) && (!featId || tradition(id) !== tradition(featId)),
      )
    : [];
  const featAbilities = featId ? [...(FEAT_ABILITY_OPTIONS[featId] ?? [])] : [];
  const featAbility =
    d.featAbility && featAbilities.includes(d.featAbility)
      ? d.featAbility
      : featId === 'resilient'
        ? 'con'
        : featAbilities[0];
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
  const divineOrderId = pick(divineOrders, d.divineOrderId);
  const maneuverIds = pickMany(maneuvers, d.maneuverIds, maneuverLimit);
  const invocationIds = pickMany(invocations, d.invocationIds, invocationLimit);
  const metamagicIds = pickMany(metamagic, d.metamagicIds, metamagicLimit);
  const features = unique(
    [
      ...grants.flatMap((g) => ('feature' in g ? [g.feature] : [])),
      fightingStyleId,
      divineOrderId,
      primalOrderId,
      ...maneuverIds,
      ...invocationIds,
      ...metamagicIds,
      ...(species?.traits ?? []),
      lineage,
      bg?.originFeat,
      originFeatId,
      featId,
    ].filter((id): id is string => id !== undefined),
  );
  return {
    features,
    feats,
    fightingStyles,
    fightingStyleId,
    divineOrders,
    divineOrderId,
    primalOrders,
    primalOrderId,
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
  const resolved = resolveFeatures(content, level, d, grants, choices);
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
  const spellChoices = choices.filter((c) => c.c === 'spells');
  const cantrips = unique(spellChoices.filter((c) => c.maxLevel === 0).flatMap((c) => list(c.from))).filter(
    (id) => content.actions[id]?.spell?.level === 0,
  );
  const leveled = spellChoices.filter((c) => c.maxLevel !== 0);
  const spells = unique(leveled.flatMap((c) => list(c.from))).filter((id) => {
    const circle = spellLevel(content, id) ?? 0;
    return (
      circle > 0 &&
      spellSlots.some((n, idx) => idx + 1 >= circle && n > 0) &&
      leveled.some((c) => list(c.from).includes(id) && (c.maxLevel === undefined || c.maxLevel >= circle))
    );
  });
  const count = (zero: boolean) => spellChoices.reduce((n, c) => n + ((c.maxLevel === 0) === zero ? c.count : 0), 0);
  const cantripLimit =
    count(true) + Number(features.includes('divineOrderThaumaturge') || features.includes('primalOrderMagician'));
  const classSkills = list(cls.proficiencies.skills.from).filter(isSkill);
  const extraSkillCount = Number(features.includes('skillful'));
  const selectedSkills = Array.isArray(d.skills) ? d.skills.filter(isSkill) : [];
  const proficientSkills = unique([...selectedSkills, ...bonusProfs.filter(isSkill)]);
  // v1 drafts contain just background + class skills. Fill Skillful without
  // changing their serialized selections or duplicating a fixed proficiency.
  const bg = typeof d.backgroundId === 'string' ? content.backgrounds[d.backgroundId] : undefined;
  if (extraSkillCount && selectedSkills.length === cls.proficiencies.skills.choose + (bg?.skills?.length ?? 0)) {
    const extra = skills.find((s) => !proficientSkills.includes(s));
    if (extra) proficientSkills.push(extra);
  }
  const expertise = choices.flatMap((c) => (c.c === 'expertise' ? [c] : []));
  const expertiseLimit = expertise.reduce((n, c) => n + c.count, 0);
  const eligible = unique(expertise.flatMap((c) => list(c.from))).filter(isSkill);
  const expertiseOptions = d.skills === undefined ? eligible : proficientSkills.filter((s) => eligible.includes(s));
  const expertiseSkills = pickMany(expertiseOptions, d.expertiseSkills, expertiseLimit);
  return {
    ...resolved,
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
    spellLimit: count(false),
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
  const byClass = <T>(fn: (cls: ClassDef) => T): Record<string, T> =>
    Object.fromEntries(classes.map((c) => [c.id, fn(c)]));
  const levelsByClass = byClass((c) =>
    Object.fromEntries([1, 2, 3, 4, 5].map((level) => [level, levelOptions(content, c, level)])),
  );
  const levelsBySubclass = Object.fromEntries(
    subclasses.flatMap((s) => {
      const cls = content.classes[s.classId];
      if (!cls) return [];
      return [
        [s.id, Object.fromEntries([1, 2, 3, 4, 5].map((level) => [level, levelOptions(content, cls, level, s.id)]))],
      ];
    }),
  );
  return {
    classes,
    feats: featureList('levelFourFeats'),
    featAbilityOptions,
    originFeats: featureList('originFeats'),
    magicInitiateTraditions: featureList('magicInitiateTraditions'),
    speciesLineagesBySpecies,
    divineOrders: featureList('divineOrders'),
    primalOrders: featureList('primalOrders'),
    maneuvers: featureList('battleMasterManeuvers'),
    invocations: featureList('warlockInvocations'),
    metamagic: featureList('metamagicOptions'),
    fightingStyles: featureList('fightingStyles'),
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
