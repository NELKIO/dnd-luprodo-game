import {
  type Ability,
  type ClassDef,
  type ContentBundle,
  type CreatureTemplate,
  compileMap,
  createInitialState,
  evaluateValue,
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

export function levelOptions(
  content: ContentBundle,
  cls: ClassDef,
  level: number,
  subclassId?: string,
  divineOrderId?: string,
) {
  const sub = subclassId && level >= cls.subclassLevel ? content.subclasses[subclassId] : undefined;
  const levels = [...cls.levels, ...(sub?.classId === cls.id ? sub.levels : [])].filter((l) => l.level <= level);
  const grants = levels.flatMap((l) => l.grants ?? []);
  const choices = levels.flatMap((l) => l.choices ?? []);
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
      classes: [{ classId: cls.id, level, subclassId }],
      proficiencies: { skills: {}, armor: [], weapons: [], saves: [] },
    },
    content,
  );
  const spellSlots: number[] = [];
  for (const g of grants) {
    if ('modifier' in g && g.modifier.m === 'resourceMax' && g.modifier.res === 'spellSlot' && g.modifier.level) {
      const i = g.modifier.level - 1;
      while (spellSlots.length <= i) spellSlots.push(0);
      spellSlots[i] = (spellSlots[i] ?? 0) + evaluateValue(g.modifier.add, ctx);
    }
  }
  while (spellSlots.length && !spellSlots.at(-1)) spellSlots.pop();
  const list = (id: string) => content.lists[id]?.items ?? [];
  const optionsFor = (id: string) => choices.flatMap((c) => (c.c === 'feature' && c.id === id ? list(c.from) : []));
  const feats = optionsFor('feat');
  const fightingStyles = optionsFor('fightingStyle');
  const divineOrders = optionsFor('divineOrder');
  const activeDivineOrder =
    divineOrders.length > 0
      ? divineOrderId && divineOrders.includes(divineOrderId)
        ? divineOrderId
        : divineOrders[0]
      : undefined;
  const features = unique([
    ...grants.flatMap((g) => ('feature' in g ? [g.feature] : [])),
    ...choices.flatMap((c) =>
      c.c === 'feature' && c.id !== 'feat' && c.id !== 'divineOrder' ? list(c.from).slice(0, c.count) : [],
    ),
    ...(activeDivineOrder ? [activeDivineOrder] : []),
  ]);
  const ARMOR_PROFS = new Set(['light', 'medium', 'heavy', 'shield']);
  const TOOL_PROFS = new Set(['disguiseKit', 'poisonersKit', 'thievesTools']);
  const bonusProfs = features.flatMap(
    (f) => content.features[f]?.modifiers?.flatMap((m) => (m.m === 'proficiency' ? m.in : [])) ?? [],
  );
  const armor = unique([...cls.proficiencies.armor, ...bonusProfs.filter((p) => ARMOR_PROFS.has(p))]);
  const isToolProf = (p: string) => TOOL_PROFS.has(p) || content.items[p]?.kind === 'tool';
  const isSkillProf = (p: string) => Object.hasOwn(SKILL_ABILITY, p);
  const weapons = unique([
    ...cls.proficiencies.weapons,
    ...bonusProfs.filter((p) => !ARMOR_PROFS.has(p) && !isSkillProf(p) && !isToolProf(p)),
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
    // Some spell-list entries (e.g. Shield, Counterspell, Hellish Rebuke) are reactions rather than actions.
    const reaction = content.reactions[id];
    const slot = reaction?.cost.find((r) => r.res === 'spellSlot');
    const circle =
      content.actions[id]?.spell?.level ??
      reaction?.minSlotLevel ??
      (slot ? (typeof slot.level === 'number' ? slot.level : 1) : 0);
    return (
      circle > 0 &&
      spellSlots.some((n, idx) => idx + 1 >= circle && n > 0) &&
      leveled.some((c) => list(c.from).includes(id) && (c.maxLevel === undefined || c.maxLevel >= circle))
    );
  });
  const count = (zero: boolean) => spellChoices.reduce((n, c) => n + ((c.maxLevel === 0) === zero ? c.count : 0), 0);
  const cantripLimit = count(true) + (activeDivineOrder === 'divineOrderThaumaturge' ? 1 : 0);
  const classSkills = list(cls.proficiencies.skills.from).filter((s): s is Skill => Object.hasOwn(SKILL_ABILITY, s));
  return {
    features,
    feats,
    fightingStyles,
    divineOrders,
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
    feats: (content.lists.levelFourFeats?.items ?? []).flatMap((id) => content.features[id] ?? []),
    subclasses,
    subclassesByClass: byClass((c) => subclasses.filter((s) => s.classId === c.id)),
    species: Object.values(content.species),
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

export function abilityRecord(fn: (a: Ability) => number): Record<Ability, number> {
  return { str: fn('str'), dex: fn('dex'), con: fn('con'), int: fn('int'), wis: fn('wis'), cha: fn('cha') };
}
