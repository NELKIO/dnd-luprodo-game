import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  applyCommand,
  attacksPerAction,
  isGameState,
  queries,
  resistanceOf,
  type Skill,
  toMeters,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  buildBattleScenario,
  buildCreatureTemplate,
  type CharacterDraft,
  computeCharacterPreview,
  createArchetypeDraft,
  createDefaultDraft,
  deleteCustomCharacter,
  exportCharacterJson,
  getCreatorCatalog,
  getRosterStatus,
  importCharacterJson,
  isCharacterAppearance,
  levelOptions,
  listCustomCharacters,
  PORTRAIT_IDS,
  PRESET_BATTLE_ARCHETYPES,
  pointBuySpent,
  RosterStorageError,
  SKIN_TONES,
  sanitizeAppearance,
  saveCustomCharacter,
  validateCharacterDraft,
} from '../src';

import { inspectTemplate } from '../src/creator/catalog';

const bundle = loadBundle(STAGE0_PACKS);
const draft = createDefaultDraft('fighter', bundle);
describe('Character creator', () => {
  it('uses the 27-point nonlinear schedule, rejecting fractional, out-of-range and overspent scores', () => {
    const scores = { str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 };
    expect(pointBuySpent(scores)).toEqual({ spent: 27, remaining: 0, valid: true });
    expect(pointBuySpent({ ...scores, con: 14, int: 10 }).remaining).toBe(0);
    for (const [i, cost] of [0, 1, 2, 3, 4, 5, 7, 9].entries())
      expect(pointBuySpent({ ...scores, str: i + 8 }).spent).toBe(18 + cost);
    for (const cha of [7, 8.5, 9, 16, NaN]) expect(pointBuySpent({ ...scores, cha }).valid).toBe(false);
    expect(
      validateCharacterDraft({ ...draft, abilityMethod: 'pointBuy', baseAbilities: { ...scores, cha: 9 } }, bundle).ok,
    ).toBe(false);
  });
  it('checks array multiset and the two origin distributions against the background', () => {
    const bg = bundle.backgrounds[draft.backgroundId];
    if (!bg) throw new Error();
    const [a, b, c] = bg.abilities;
    expect(validateCharacterDraft({ ...draft, baseAbilities: { ...draft.baseAbilities, str: 14 } }, bundle).ok).toBe(
      false,
    );
    for (const bonus of [
      { [a]: 1, [b]: 1, [c]: 1 },
      { [a]: 2, [b]: 1 },
    ])
      expect(validateCharacterDraft({ ...draft, backgroundBonuses: bonus }, bundle).errors).toEqual([]);
    for (const bonus of [{ [a]: 3 }, { [a]: 1 }, { [a]: 2, [b]: 2 }, { [a]: -1, [b]: 2, [c]: 2 }])
      expect(validateCharacterDraft({ ...draft, backgroundBonuses: bonus }, bundle).ok).toBe(false);
  });
  it('enforces subclass, spell, mastery, skill and equipment restrictions', () => {
    const wizard = createDefaultDraft('wizard', bundle, { level: 1 });
    for (const change of [
      { subclassId: 'evoker' },
      { spells: ['mistyStep'] },
      { spells: ['bless'] },
      { weaponMasteries: ['mace'] },
      { skills: [] },
      { equipment: { body: 'shield' } },
      { equipment: { offHand: 'shield' } },
      { consumables: ['longbow'] },
      { level: 0 },
      { level: 21 },
    ])
      expect(validateCharacterDraft({ ...wizard, ...change }, bundle).ok).toBe(false);
    expect(validateCharacterDraft({ ...draft, subclassId: 'evoker' }, bundle).ok).toBe(false);
    expect(
      validateCharacterDraft({ ...draft, weaponMasteries: ['mace', 'javelin', 'longbow', 'dagger'] }, bundle).ok,
    ).toBe(false);
  });
  it('keeps wizard books distinct from prepared actions and reactions at levels 1–8', () => {
    for (const [i, cap] of [4, 5, 6, 7, 9, 10, 11, 12].entries()) {
      const d = createDefaultDraft('wizard', bundle, { level: i + 1, backgroundId: 'criminal', speciesId: 'orc' });
      expect(d.spells).toHaveLength(6 + 2 * i);
      expect(d.preparedSpells).toHaveLength(cap);
      const book = d.spells;
      const ready = book.slice(-cap);
      const picked = { ...d, preparedSpells: ready };
      const built = buildCreatureTemplate(picked, bundle);
      const active = [...(built.actions ?? []), ...(built.reactions ?? [])];
      expect(book.filter((id) => active.includes(id))).toEqual(ready);
      for (const preparedSpells of [book, ['magicMissile', 'magicMissile'], ['bless']]) {
        expect(validateCharacterDraft({ ...d, preparedSpells }, bundle).errors).toContainEqual(
          expect.objectContaining({ field: 'preparedSpells' }),
        );
      }
      delete d.preparedSpells;
      const legacy = importCharacterJson(exportCharacterJson(d), bundle);
      const preview = computeCharacterPreview(legacy, bundle);
      expect(legacy.spells).toEqual(book);
      expect(book.filter((id) => [...preview.actions, ...preview.reactions].includes(id))).toEqual(book.slice(0, cap));
    }
  });
  it('does not prepare a book reaction implicitly or suppress gifts when the preparation list is empty', () => {
    const d = createDefaultDraft('wizard', bundle, { level: 5, backgroundId: 'sage', speciesId: 'orc' });
    d.spells = ['counterspell', 'fireball'];
    d.preparedSpells = [];
    const p = computeCharacterPreview(d, bundle);
    expect(p.reactions).toContain('shield');
    expect(p.reactions).not.toContain('counterspell');
    expect(p.actions).not.toContain('fireball');
    expect(buildCreatureTemplate({ ...d, preparedSpells: ['counterspell'] }, bundle).reactions).toContain(
      'counterspell',
    );
    expect(validateCharacterDraft({ ...d, preparedSpells: ['mistyStep'] }, bundle).ok).toBe(false);
    expect(validateCharacterDraft({ ...draft, preparedSpells: ['fireball'] }, bundle).ok).toBe(false);
  });
  it('validates Student of War and separates selectable Savant gifts from daily preparation', () => {
    const f = createDefaultDraft('fighter', bundle, { level: 3, subclassId: 'battleMaster' });
    const opts = options(f);
    const skill = opts.studentOptions.find((s) => s !== opts.studentSkill);
    if (!skill) throw Error('missing skill option');
    expect(buildCreatureTemplate({ ...f, studentSkill: skill }, bundle).proficiencies.skills[skill]).toBe(1);
    expect(validateCharacterDraft({ ...f, studentSkill: f.skills[0] }, bundle).ok).toBe(false);
    const wizard = createDefaultDraft('wizard', bundle, { level: 3, subclassId: 'evoker' });
    const d = {
      ...wizard,
      spells: ['grease', 'web'],
      savantSpells: ['magicMissile', 'shatter'],
      preparedSpells: ['shatter'],
    };
    const built = buildCreatureTemplate(d, bundle);
    expect(built.spellbook).toEqual(['grease', 'web', 'magicMissile', 'shatter']);
    expect(built.actions).toContain('shatter');
    expect(built.actions).not.toContain('magicMissile');
    expect(validateCharacterDraft({ ...d, savantSpells: ['web', 'shatter'] }, bundle).ok).toBe(false);
  });
  it('keeps the level 8 class wizard signature loadout playable', () => {
    const d = createArchetypeDraft('classWizard', bundle, { level: 8 });
    expect(d.preparedSpells).toHaveLength(12);
    const t = buildCreatureTemplate(d, bundle);
    expect(t.actions).toEqual(
      expect.arrayContaining(['wallOfFire', 'iceStorm', 'banishment', 'summonElemental', 'fireball']),
    );
    expect(t.reactions).toContain('shield');
  });
  it('derives catalogs from lists and classes, including reaction spells', () => {
    const catalog = getCreatorCatalog(bundle);
    expect(catalog.subclassesByClass.fighter?.some((s) => s.id === 'battleMaster')).toBe(true);
    expect(catalog.levelsByClass.wizard?.[1]?.spells).toContain('shield');
    expect(catalog.levelsByClass.wizard?.[1]?.spells).not.toContain('mistyStep');
    expect(catalog.levelsByClass.wizard?.[3]?.spells).toContain('mistyStep');
    expect(PRESET_BATTLE_ARCHETYPES).toHaveLength(8);
    for (const preset of PRESET_BATTLE_ARCHETYPES) {
      const hero = createArchetypeDraft(preset.id, bundle);
      expect(validateCharacterDraft(hero, bundle).errors).toEqual([]);
      expect(hero.equipment.mainHand).toBe(preset.mainHand);
      expect(PORTRAIT_IDS).toContain(hero.appearance.portraitId);
      expect(hero.name).toBe(bundle.loc.ru[`ui.archetype.${preset.id}`]);
      expect(hero.subclassId).toBe(preset.subclassId);
      expect(hero.appearance).toMatchObject({
        portraitId: preset.portraitId,
        speciesId: preset.speciesId,
        hairColor: preset.hairColor,
        hairStyle: preset.hairStyle,
      });
      if (hero.classId === 'wizard') expect(hero.appearance.outfitStyle).toBe('robe');
      const built = buildCreatureTemplate(hero, bundle);
      if (preset.portraitId === 'siren-infinite')
        expect(built.actions).toEqual(expect.arrayContaining(['fireball', 'lightningBolt', 'haste']));
      if (preset.portraitId === 'sienna-archmage') {
        expect(built.actions).toEqual(expect.arrayContaining(['fireball', 'web']));
        expect(built.spellbook).not.toContain('spiritGuardians');
        expect(built.reactions).toContain('counterspell');
      }
      if (preset.portraitId === 'eugene-reincarnated') {
        expect(built.equipment).toMatchObject({ mainHand: 'spear', ranged: 'longbow' });
        expect(built.weaponMasteries).toEqual(['spear', 'longbow']);
      }
      expect(bundle.creatures[hero.id]).toBeUndefined();
    }
    expect(new Set(PRESET_BATTLE_ARCHETYPES.map((p) => p.portraitId)).size).toBe(8);
    const lv3 = PRESET_BATTLE_ARCHETYPES.filter((p) => p.level === 3).map((p) => p.portraitId);
    const lv5 = PRESET_BATTLE_ARCHETYPES.filter((p) => p.level === 5).map((p) => p.portraitId);
    expect(new Set(lv3).size).toBe(lv3.length);
    expect(new Set(lv5).size).toBe(lv5.length);
  });
  it.each(Object.keys(bundle.classes))('builds playable %s levels 1–5 with rules-equivalent preview', (id) => {
    const cls = bundle.classes[id];
    if (!cls) throw new Error();
    for (let level = 1; level <= 5; level++) {
      const d = createDefaultDraft(id, bundle, { level });
      expect(validateCharacterDraft(d, bundle).errors).toEqual([]);
      const t = buildCreatureTemplate(d, bundle);
      const p = computeCharacterPreview(d, bundle);
      expect(p.proficiencyBonus).toBe(level === 5 ? 3 : 2);
      const draconicBonus = id === 'sorcerer' && level >= 3 ? level : 0;
      expect(p.maxHp).toBe(cls.hitDie + level * p.mods.con + (level - 1) * (cls.hitDie / 2 + 1) + draconicBonus);
      expect(p.spellSlots).toEqual(
        cls.spellcasting?.progression === 'half'
          ? [[2], [2], [3], [3], [4, 2]][level - 1]
          : cls.spellcasting?.progression === 'pact'
            ? [[1], [2], [0, 2], [0, 2], [0, 0, 2]][level - 1]
            : cls.spellcasting
              ? [[2], [3], [4, 2], [4, 3], [4, 3, 2]][level - 1]
              : [],
      );
      if (cls.spellcasting) {
        expect(t.resources?.spellSlot?.byLevelMax).toEqual(p.spellSlots);
        expect(p.spellDc).toBe(8 + (p.spellAttack ?? 0));
      }
      if (id === 'fighter') {
        expect(p.ac).toBe(19);
        expect(t.resources?.secondWind?.max).toBe(level >= 4 ? 3 : 2);
        expect(!!t.resources?.actionSurge).toBe(level >= 2);
        expect(t.resources?.superiorityDice?.max).toBe(level >= 3 ? 4 : undefined);
      }
      if (id === 'wizard') expect(t.reactions).toContain('shield');
      if (id === 'cleric') expect(t.resources?.channelDivinity?.max).toBe(level >= 2 ? 2 : undefined);
      if (id === 'rogue' && level >= 2) expect(p.actions).toContain('cunningDash');
      expect(t.actions).toContain('search');
      expect(t.resources?.heroicInspiration?.max).toBe(1);
    }
  });
  it.each(['paladin', 'ranger'])('builds level 4–5 %s with chosen ASI, style and class grants', (classId) => {
    const holy = classId === 'paladin';
    const primary = holy ? 'str' : 'dex';
    const secondary = holy ? 'cha' : 'wis';
    for (const level of [4, 5]) {
      const base = createDefaultDraft(classId, bundle, { level });
      const fightingStyleId = holy ? 'archery' : 'twoWeaponFighting';
      const asiBonuses = level === 4 ? { [primary]: 1, [secondary]: 1 } : { [primary]: 2 };
      const d = { ...base, featId: 'asi', asiBonuses, fightingStyleId };
      expect(validateCharacterDraft(d, bundle).errors).toEqual([]);
      const t = buildCreatureTemplate(d, bundle);
      expect(t.classes).toEqual([{ classId, level, subclassId: holy ? 'oathOfDevotion' : 'hunter' }]);
      expect(t.features).toEqual(expect.arrayContaining(['asi', fightingStyleId]));
      expect(t.features).not.toContain(holy ? 'defense' : 'archery');
      expect(t.features?.includes('extraAttack')).toBe(level === 5);
      expect(t.actions).toContain(holy ? 'divineSmite' : 'huntersMark');
      if (holy) expect(t.resources?.layOnHands).toMatchObject({ max: level * 5, current: level * 5 });
      const tough = buildCreatureTemplate({ ...base, featId: 'tough' }, bundle);
      expect(tough.hp.max).toBe(t.hp.max + level * 2);
      for (const a of [primary, secondary] as const)
        expect(t.abilities[a]).toBe(tough.abilities[a] + (asiBonuses[a] ?? 0));
      expect(validateCharacterDraft({ ...d, featId: 'tough' }, bundle).ok).toBe(false);
      expect(validateCharacterDraft({ ...d, asiBonuses: { dex: 3 } }, bundle).ok).toBe(false);
      expect(validateCharacterDraft({ ...d, fightingStyleId: 'alert' }, bundle).ok).toBe(false);
    }
  });
  it('spawns a custom hero into real rules combat', () => {
    const { state, map, content } = buildBattleScenario({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'hero',
      alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
      beta: [{ slotId: 'wolf', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
    });
    expect(isGameState(state)).toBe(true);
    expect(queries.ac(state, 'hero', content)).toBe(computeCharacterPreview(draft, bundle).ac);
    const first =
      state.combat?.turn.actorId === 'wolf'
        ? applyCommand(state, { t: 'endTurn', actor: 'wolf' }, content, map)
        : { ok: true, state };
    if (!first.ok || !first.state) throw new Error();
    const r = applyCommand(
      first.state,
      { t: 'useAction', actor: 'hero', action: 'actionSurge', targets: {} },
      content,
      map,
    );
    expect(r.ok && r.state.entities.hero?.resources.actionSurge?.current).toBe(0);
  });
  it('rejects reserved ids, inherited or extra scores and oversized inventories', () => {
    const base = Object.assign(Object.create({ str: draft.baseAbilities.str }), draft.baseAbilities, { extra: 1 });
    delete base.str;
    for (const change of [
      ...['__proto__', 'prototype', 'constructor'].map((id) => ({ id })),
      { baseAbilities: base },
      { backgroundBonuses: Object.assign(Object.create({ cha: 2 }), draft.backgroundBonuses) },
      { backgroundBonuses: { ...draft.backgroundBonuses, extra: 1 } },
      { consumables: Array(21).fill(draft.consumables[0]) },
    ])
      expect(validateCharacterDraft({ ...draft, ...change }, bundle).ok).toBe(false);
    expect(validateCharacterDraft({ ...draft, consumables: Array(20).fill(draft.consumables[0]) }, bundle).ok).toBe(
      true,
    );
  });
  it('keeps assassin tools out of weapons and gates infernal reactions and charges', () => {
    const rogue = buildCreatureTemplate(
      { ...createDefaultDraft('rogue', bundle, { level: 3 }), subclassId: 'assassin' },
      bundle,
    );
    expect(rogue.features).toContain('assassinsTools');
    for (const kit of ['disguiseKit', 'poisonersKit']) expect(rogue.proficiencies?.weapons).not.toContain(kit);
    for (const level of [1, 2, 3]) {
      const t = buildCreatureTemplate(
        { ...createDefaultDraft('fighter', bundle, { level }), speciesId: 'tiefling' },
        bundle,
      );
      expect(t.reactions?.includes('hellishRebuke')).toBe(level >= 3);
      expect(!!t.resources?.hellishRebuke).toBe(level >= 3);
    }
  });
  it('bounds and deduplicates the roster without overwriting newer or unreadable data', () => {
    const roster = Array.from({ length: 51 }, (_, i) => ({ ...draft, id: `hero${i}` }));
    let raw = JSON.stringify({ version: 1, roster: [roster[0], ...roster] });
    const store = {
      getItem: () => raw,
      setItem: (_: string, v: string) => {
        raw = v;
      },
    };
    expect(listCustomCharacters(store)).toEqual(roster.slice(0, 50));
    expect(getRosterStatus(store)).toMatchObject({ ok: true, count: 50 });
    expect(() => saveCustomCharacter(draft, store)).toThrow('creator.rosterFull');
    const future = JSON.stringify({ version: 2, roster });
    raw = future;
    expect(() => saveCustomCharacter(draft, store)).toThrow('creator.rosterCorrupt');
    expect(getRosterStatus(store)).toMatchObject({ ok: false, code: 'creator.rosterCorrupt' });
    expect(deleteCustomCharacter('hero0', store)).toBe(false);
    raw = '{broken-json';
    expect(listCustomCharacters(store)).toEqual([]);
    expect(() => saveCustomCharacter(draft, store)).toThrow(RosterStorageError);
    expect(() => saveCustomCharacter(draft, store)).toThrow('creator.rosterCorrupt');
    expect(raw).toBe('{broken-json');
    raw = future;
    store.getItem = () => {
      throw new Error('unavailable');
    };
    expect(listCustomCharacters(store)).toEqual([]);
    expect(() => saveCustomCharacter(draft, store)).toThrow('creator.rosterCorrupt');
    expect(raw).toBe(future);
  });
  it('throws creator.quotaExceeded without falling back silently to volatile memory', () => {
    const quotaStore = {
      getItem: () => null,
      setItem: () => {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      },
    };
    expect(() => saveCustomCharacter(draft, quotaStore)).toThrow(RosterStorageError);
    expect(() => saveCustomCharacter(draft, quotaStore)).toThrow('creator.quotaExceeded');
    expect(getRosterStatus(quotaStore)).toMatchObject({ ok: true, count: 0, volatile: false });
  });
  it('sanitizes appearance, name and slug', () => {
    expect(isCharacterAppearance({ ...draft.appearance, heightScale: 4 })).toBe(false);
    const a = sanitizeAppearance({ hairStyle: 'invalid', skinTone: '#oops', heightScale: 4 });
    expect(isCharacterAppearance(a)).toBe(true);
    expect(a.heightScale).toBe(1.15);
    expect(createDefaultDraft('fighter', bundle, { id: 'A B', name: '  <Alex>  ' })).toMatchObject({
      name: 'Alex',
      id: 'a-b',
    });
  });
  it('roundtrips versioned storage, rejecting damaged/untrusted imports', () => {
    const values = new Map<string, string>();
    const store = {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
    };
    const copy = importCharacterJson(exportCharacterJson(draft), bundle);
    expect(copy).toEqual(draft);
    saveCustomCharacter(copy, store);
    saveCustomCharacter(copy, store);
    expect(listCustomCharacters(store)).toEqual([draft]);
    expect(deleteCustomCharacter(draft.id, store)).toBe(true);
    expect(listCustomCharacters(store)).toEqual([]);
    expect(() => importCharacterJson('{"version":1,"draft":{}}')).toThrow();
    expect(() => importCharacterJson(exportCharacterJson({ ...draft, spells: ['fake'] }))).toThrow();
  });
});

function options(d: CharacterDraft) {
  const cls = bundle.classes[d.classId];
  if (!cls) throw new Error(d.classId);
  return levelOptions(bundle, cls, d.level, d);
}
function invalid(d: CharacterDraft, field: string) {
  expect(validateCharacterDraft(d, bundle).errors.map((e) => e.field)).toContain(field);
}
function combat(draft: CharacterDraft) {
  const { state, map, content } = buildBattleScenario({
    arenaId: 'trialCourtyard',
    mode: 'pve',
    preset: 'sakura',
    seed: 'creator',
    alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
    beta: [{ slotId: 'wolf', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
  });
  if (state.combat?.turn.actorId === 'hero') return { state, map, content };
  const turn = applyCommand(state, { t: 'endTurn', actor: 'wolf' }, content, map);
  if (!turn.ok) throw new Error('hero turn');
  return { state: turn.state, map, content };
}

describe('PHB 2024 creator', () => {
  const catalog = getCreatorCatalog(bundle);
  it('exposes and builds every species, lineage, background, style and feat', () => {
    expect(catalog.species).toHaveLength(10);
    expect(catalog.backgrounds).toHaveLength(16);
    expect(catalog.originFeats).toHaveLength(10);
    expect(catalog.feats).toHaveLength(35);
    expect(catalog.primalOrders).toHaveLength(2);
    expect(catalog.maneuvers).toHaveLength(14);
    expect(catalog.metamagic).toHaveLength(9);
    expect(catalog.invocations.map((f) => f.id)).toEqual(bundle.lists.warlockInvocations?.items);
    for (const { id: speciesId, lineage } of catalog.species) {
      const d = createDefaultDraft('fighter', bundle, { level: 5, speciesId });
      expect(buildCreatureTemplate(d, bundle).species).toBe(speciesId);
      if (!lineage) continue;
      const ids = catalog.speciesLineagesBySpecies[speciesId]?.map((f) => f.id);
      expect(ids).toEqual(bundle.lists[lineage.from]?.items);
      expect(ids).toContain(d.speciesLineageId);
      for (const speciesLineageId of ids ?? []) {
        const hero = { ...d, speciesLineageId };
        expect(buildCreatureTemplate(hero, bundle).features).toContain(speciesLineageId);
        expect(computeCharacterPreview(hero, bundle).features).toContain(speciesLineageId);
      }
    }
    for (const bg of catalog.backgrounds) {
      const d = createDefaultDraft('fighter', bundle, { backgroundId: bg.id });
      expect(d.backgroundId).toBe(bg.id);
      expect(buildCreatureTemplate(d, bundle).features).toContain(bg.originFeat);
      invalid({ ...d, originFeatId: bg.originFeat }, 'originFeatId');
    }
    for (const { id: fightingStyleId } of catalog.fightingStyles)
      expect(buildCreatureTemplate({ ...draft, fightingStyleId }, bundle).features).toContain(fightingStyleId);
    const eligibleFor = (featId: string) => {
      if (featId === 'inspiringLeader')
        return createDefaultDraft('cleric', bundle, { level: 4, backgroundId: 'acolyte' });
      if (['warCaster', 'spellSniper', 'elementalAdept', 'observant'].includes(featId)) {
        return createDefaultDraft('wizard', bundle, { level: 4, backgroundId: 'sage' });
      }
      if (['defensiveDuelist', 'sharpshooter', 'crossbowExpert'].includes(featId)) {
        return createDefaultDraft('rogue', bundle, { level: 4, backgroundId: 'wayfarer' });
      }
      return { ...draft, level: 4 };
    };
    for (const { id: featId } of catalog.feats) {
      const hero = eligibleFor(featId);
      const bg = bundle.backgrounds[hero.backgroundId];
      const safe =
        bg?.originFeat === featId || (featId === 'magicInitiateWizard' && bg?.originFeat === 'magicInitiateWizard')
          ? createDefaultDraft(hero.classId, bundle, { level: 4, backgroundId: 'guard' })
          : hero;
      const safeOrigin =
        safe.originFeatId === featId
          ? { ...safe, originFeatId: safe.originFeatId === 'lucky' ? 'alert' : 'lucky' }
          : safe;
      expect(buildCreatureTemplate({ ...safeOrigin, featId }, bundle).features, featId).toContain(featId);
    }
    // Spellcasting feat rejected on non-caster fighter; heavyArmorMaster rejected on wizard.
    invalid({ ...draft, level: 4, featId: 'warCaster' }, 'featId');
    invalid({ ...createDefaultDraft('wizard', bundle, { level: 4 }), featId: 'heavyArmorMaster' }, 'featId');
    for (const skinTone of SKIN_TONES.slice(9)) expect(sanitizeAppearance({ skinTone }).skinTone).toBe(skinTone);
  });
  it('builds every subclass with all level 5 feature, action and reaction grants', () => {
    expect(catalog.subclasses).toHaveLength(49);
    for (const sub of catalog.subclasses) {
      const d = createDefaultDraft(sub.classId, bundle, { level: 5, subclassId: sub.id });
      expect(d.subclassId).toBe(sub.id);
      expect(validateCharacterDraft(d, bundle).errors, sub.id).toEqual([]);
      const t = buildCreatureTemplate(d, bundle);
      const p = computeCharacterPreview(d, bundle);
      expect(p.maxHp).toBe(t.hp.max);
      for (const g of options(d).grants) {
        if ('feature' in g) expect(p.features).toContain(g.feature);
        if ('action' in g) expect(p.actions).toContain(g.action);
      }
      for (const id of options(d).alwaysPreparedSpells) expect([...p.actions, ...p.reactions], sub.id).toContain(id);
    }
    const abjurer = createDefaultDraft('wizard', bundle, {
      level: 5,
      subclassId: 'abjurer',
      backgroundId: 'guard',
      speciesId: 'dwarf',
    });
    expect(options(abjurer).alwaysPreparedSpells).toEqual(
      expect.arrayContaining(['shield', 'counterspell', 'mageArmor', 'dispelMagic']),
    );
    expect(options({ ...abjurer, level: 3 }).alwaysPreparedSpells).not.toContain('counterspell');
  });
  it.each([
    ['fighter', 'eldritchKnight', 'thunderwave'],
    ['rogue', 'arcaneTrickster', 'disguiseSelf'],
  ])('casts using INT and real third-caster slots: %s', (cls, subclassId, action) => {
    for (const level of [3, 4, 5]) {
      const d = createDefaultDraft(cls, bundle, { level, subclassId });
      const n = level === 3 ? 2 : 3;
      expect(options(d)).toMatchObject({
        spellcastingAbility: 'int',
        spellSlots: [n],
        cantripLimit: 2,
        spellLimit: level === 3 ? 3 : 4,
      });
      expect(d.cantrips).toHaveLength(2);
      d.spells = [action, 'shield'];
      const p = computeCharacterPreview(d, bundle);
      expect(p.spellDc).toBe(8 + p.proficiencyBonus + p.mods.int);
      expect(p.spellAttack).toBe(p.proficiencyBonus + p.mods.int);
      expect(p.reactions).toContain('shield');
      expect(buildCreatureTemplate(d, bundle).spellcasting).toEqual({ ability: 'int' });
      const { state, content, map } = combat(d);
      expect(queries.spellSaveDc(state, 'hero', content, cls)).toBe(p.spellDc);
      expect(queries.attackBonus(state, 'hero', content, { kind: 'rangedSpell', classId: cls })).toBe(p.spellAttack);
      const targets = action === 'thunderwave' ? { direction: { x: 1, y: 0, z: 0 } } : {};
      const cast = applyCommand(state, { t: 'useAction', actor: 'hero', action, targets }, content, map);
      expect(cast.ok && cast.state.entities.hero?.resources.spellSlot?.byLevel).toEqual([n - 1]);
    }
  });
  it('gates lineage resources, pinned spells, and species powers at their actual tiers', () => {
    for (const level of [1, 3, 5]) {
      const base = createDefaultDraft('fighter', bundle, { level });
      const elf = { ...base, speciesId: 'elf', speciesLineageId: 'elfWood' };
      expect(computeCharacterPreview(elf, bundle).speed).toBe(toMeters({ ft: 35 }));
      expect(options(elf).alwaysPreparedSpells.includes('longstrider')).toBe(level >= 3);
      expect(options(elf).alwaysPreparedSpells.includes('passWithoutTrace')).toBe(level >= 5);
      const tiefling = { ...base, speciesId: 'tiefling', speciesLineageId: 'tieflingAbyssal' };
      const p = computeCharacterPreview(tiefling, bundle);
      expect(p.actions).toContain('poisonSpray');
      expect(p.actions.includes('rayOfSickness')).toBe(level >= 3);
      expect(p.actions.includes('holdPerson')).toBe(level >= 5);
      expect(p.reactions).not.toContain('hellishRebuke');
      const dragon = { ...base, speciesId: 'dragonborn', speciesLineageId: 'dragonbornFire' };
      const { state, content } = inspectTemplate(buildCreatureTemplate(dragon, bundle), bundle);
      expect(resistanceOf(state, 'hero', 'fire', content).resist).toBe(true);
      expect(resistanceOf(state, 'hero', 'cold', content).resist).toBe(false);
      expect(computeCharacterPreview(dragon, bundle).actions.includes('draconicFlight')).toBe(level >= 5);
      expect(
        computeCharacterPreview({ ...base, speciesId: 'aasimar' }, bundle).actions.includes('celestialRevelation'),
      ).toBe(level >= 3);
      expect(computeCharacterPreview({ ...base, speciesId: 'orc' }, bundle).reactions).toContain('relentlessEndurance');
      const giant = buildCreatureTemplate({ ...base, speciesId: 'goliath', speciesLineageId: 'goliathCloud' }, bundle);
      expect(giant.actions).toContain('cloudsJaunt');
      expect(giant.resources?.giantAncestry?.max).toBe(level === 5 ? 3 : 2);
      invalid({ ...dragon, speciesLineageId: 'elfWood' }, 'speciesLineageId');
    }
  });
  it('casts innate magic without spell slots in live combat', () => {
    const d = { ...draft, speciesId: 'elf', speciesLineageId: 'elfWood' };
    const { state, map, content } = combat(d);
    expect(state.entities.hero?.resources.spellSlot).toBeUndefined();
    const cast = applyCommand(
      state,
      { t: 'useAction', actor: 'hero', action: 'longstrider', variant: 'innate', targets: { entities: ['hero'] } },
      content,
      map,
    );
    expect(cast.ok && cast.state.entities.hero?.resources.innate_longstrider?.current).toBe(0);
  });
  it('gives humans one unrestricted skill, without replacing class picks, and a distinct Versatile feat', () => {
    const base = createDefaultDraft('fighter', bundle, { backgroundId: 'guard' });
    const d: CharacterDraft = { ...base, originFeatId: 'magicInitiateWizard', skills: [...base.skills, 'arcana'] };
    expect(options(d).extraSkillCount).toBe(1);
    expect(options(d).alwaysPreparedSpells).toEqual(expect.arrayContaining(['fireBolt', 'rayOfFrost', 'shield']));
    expect(buildCreatureTemplate(d, bundle).proficiencies.skills.arcana).toBe(1);
    for (const { id: originFeatId } of catalog.magicInitiateTraditions)
      expect(buildCreatureTemplate({ ...d, originFeatId }, bundle).features).toContain(originFeatId);
    const skilled = buildCreatureTemplate({ ...d, originFeatId: 'skilled' }, bundle);
    expect(skilled.proficiencies.skills).toMatchObject({ perception: 1, insight: 1, investigation: 1 });
    invalid({ ...d, skills: ['athletics', 'perception', 'arcana', 'religion', 'history'] }, 'skills');
    invalid({ ...d, originFeatId: 'alert' }, 'originFeatId');
    invalid({ ...d, level: 4, featId: 'magicInitiateWizard' }, 'originFeatId');
    invalid({ ...d, speciesId: 'orc' }, 'originFeatId');
    invalid({ ...d, speciesId: 'orc', originFeatId: undefined }, 'skills');
  });
  it('switches Primal Order equipment and cantrip limits immediately', () => {
    const warden = { ...createDefaultDraft('druid', bundle, { level: 1 }), primalOrderId: 'primalOrderWarden' };
    const mage = { ...warden, primalOrderId: 'primalOrderMagician' };
    expect(options(mage).cantripLimit).toBe(options(warden).cantripLimit + 1);
    const gear = { body: 'chainShirt', mainHand: 'longsword' };
    expect(buildCreatureTemplate({ ...warden, equipment: gear }, bundle).proficiencies.weapons).toContain('martial');
    for (const slot of Object.keys(gear)) invalid({ ...mage, equipment: gear }, `equipment.${slot}`);
    const cantrips = options(mage).cantrips.slice(0, options(mage).cantripLimit);
    expect(validateCharacterDraft({ ...mage, cantrips }, bundle).ok).toBe(true);
    invalid({ ...warden, cantrips }, 'cantrips');
    invalid({ ...draft, primalOrderId: mage.primalOrderId }, 'primalOrderId');
  });
  it('replaces rather than appends default maneuvers and metamagic', () => {
    const maneuverIds = ['maneuverParry', 'maneuverRally', 'maneuverPushingAttack'];
    const t = buildCreatureTemplate({ ...draft, maneuverIds }, bundle);
    expect(t.actions).toEqual(expect.arrayContaining(['rally', 'pushingAttack']));
    expect(t.reactions).toContain('maneuverParry');
    expect(t.actions).not.toContain('tripAttack');
    expect(t.reactions).not.toContain('riposte');
    invalid({ ...draft, maneuverIds: maneuverIds.slice(1) }, 'maneuverIds');
    invalid({ ...draft, maneuverIds, subclassId: 'champion' }, 'maneuverIds');
    const sorcerer = createDefaultDraft('sorcerer', bundle, { level: 2 });
    const metamagicIds = ['metamagicSeeking', 'metamagicTwinned'];
    const custom = buildCreatureTemplate({ ...sorcerer, metamagicIds }, bundle);
    expect(custom.actions).toContain('twinnedSpell');
    expect(custom.reactions).toContain('seekingSpell');
    expect(custom.actions).not.toContain('quickenedSpell');
    invalid({ ...sorcerer, metamagicIds: [] }, 'metamagicIds');
    invalid({ ...sorcerer, metamagicIds: ['metamagicSeeking', 'metamagicSeeking'] }, 'metamagicIds');
    invalid({ ...createDefaultDraft('sorcerer', bundle, { level: 1 }), metamagicIds }, 'metamagicIds');
  });
  it('keeps the legacy Metamagic and Blast effects in live combat only when selected', () => {
    const sorcerer = createDefaultDraft('sorcerer', bundle, { level: 5 });
    const quicken = (d: CharacterDraft) => {
      const { state, map, content } = combat(d);
      return applyCommand(
        state,
        { t: 'useAction', actor: 'hero', action: 'quickenedSpell', targets: {} },
        content,
        map,
      );
    };
    const quick = quicken(sorcerer);
    expect(quick.ok && quick.state.entities.hero?.resources.sorceryPoints?.current).toBe(3);
    expect(quicken({ ...sorcerer, metamagicIds: ['metamagicSeeking', 'metamagicTwinned'] }).ok).toBe(false);

    const warlock = createDefaultDraft('warlock', bundle, { level: 5 });
    const blast = (d: CharacterDraft) => {
      const { state, map, content } = combat(d);
      const result = applyCommand(
        state,
        { t: 'useAction', actor: 'hero', action: 'eldritchBlast', targets: { entities: ['wolf'] } },
        content,
        map,
      );
      if (!result.ok) throw new Error(JSON.stringify(result.reasons));
      const hit = result.events.find((e) => e.t === 'damage' && e.type === 'force');
      if (hit?.t !== 'damage') throw new Error('Expected blast to hit');
      return hit.amount - hit.parts.flatMap((p) => p.rolls).reduce((a, b) => a + b, 0);
    };
    expect(blast(warlock)).toBe(computeCharacterPreview(warlock, bundle).mods.cha);
    expect(
      blast({
        ...warlock,
        invocationIds: ['devilsSight', 'pactOfTheTome', 'pactOfTheBlade', 'pactOfTheChain', 'eldritchMind'],
      }),
    ).toBe(0);
  });
  it('aggregates unique invocation choices and enforces the Thirsting Blade level gate', () => {
    const picks = ['pactOfTheChain', 'pactOfTheBlade', 'pactOfTheTome', 'devilsSight', 'thirstingBlade'];
    for (const level of [1, 2, 3, 4, 5]) {
      const n = level === 1 ? 1 : level === 5 ? 5 : 3;
      const d = { ...createDefaultDraft('warlock', bundle, { level }), invocationIds: picks.slice(0, n) };
      const opts = options(d);
      expect(opts.invocationLimit).toBe(n);
      expect(opts.invocations.includes('thirstingBlade')).toBe(level === 5);
      const t = buildCreatureTemplate(d, bundle);
      expect(t.features).not.toContain('agonizingBlast');
      expect(t.resources?.chainCall?.max).toBe(1);
      expect(t.actions).toContain('summonFamiliar');
      expect(opts.weapons.includes('longsword')).toBe(level >= 2);
      expect(opts.weapons).not.toContain('longbow');
      const { state, content } = inspectTemplate(t, bundle);
      expect(attacksPerAction(state, 'hero', content)).toBe(level === 5 ? 2 : 1);
      invalid({ ...d, invocationIds: picks.slice(0, n - 1) }, 'invocationIds');
      if (level < 5) invalid({ ...d, invocationIds: [...picks.slice(0, n - 1), 'thirstingBlade'] }, 'invocationIds');
      else
        invalid(
          { ...d, invocationIds: picks.map((id) => (id === 'pactOfTheBlade' ? 'eldritchMind' : id)) },
          'invocationIds',
        );
    }
  });
  it.each([
    ['rogue', 1, 2],
    ['bard', 2, 2],
    ['wizard', 2, 1],
  ] as const)('chooses only proficient, eligible Expertise skills: %s', (id, level, n) => {
    const base = createDefaultDraft(id, bundle, { level });
    const opts = options(base);
    expect(opts.expertiseLimit).toBe(n);
    const expertiseSkills = opts.expertiseOptions.slice(-n);
    const t = buildCreatureTemplate({ ...base, expertiseSkills }, bundle);
    for (const skill of opts.expertiseOptions)
      expect(t.proficiencies.skills[skill]).toBe(expertiseSkills.includes(skill) ? 2 : 1);
    invalid({ ...base, expertiseSkills: [] }, 'expertiseSkills');
    const bad = catalog.skills.find((s) => !opts.proficientSkills.includes(s));
    if (!bad) throw new Error('Missing untrained skill');
    invalid({ ...base, expertiseSkills: [bad, ...expertiseSkills.slice(1)] }, 'expertiseSkills');
    if (id === 'wizard') {
      const skills: Skill[] = [...base.skills, 'performance'];
      invalid({ ...base, skills, expertiseSkills: ['performance'] }, 'expertiseSkills');
    }
  });
  it('raises every allowed half-feat ability exactly once, including fixed modifiers, Resilient saves, prerequisites and cap at 20', () => {
    const wizBase = { ...createDefaultDraft('wizard', bundle, { level: 4 }), featId: undefined };
    const clrBase = { ...createDefaultDraft('cleric', bundle, { level: 4 }), featId: undefined };
    const ftrBase = { ...createDefaultDraft('fighter', bundle, { level: 4 }), featId: undefined };
    const rogBase = { ...createDefaultDraft('rogue', bundle, { level: 4 }), featId: undefined };
    for (const [featId, abilities] of Object.entries(catalog.featAbilityOptions)) {
      if (bundle.features[featId]?.category === 'epicBoon') continue; // L19 has its own cap and tests.
      const base =
        featId === 'inspiringLeader'
          ? clrBase
          : [
                'greatWeaponMaster',
                'heavyArmorMaster',
                'mediumArmorMaster',
                'shieldMaster',
                'polearmMaster',
                'sentinel',
                'charger',
                'mageSlayer',
                'dualWielder',
              ].includes(featId)
            ? ftrBase
            : ['sharpshooter', 'crossbowExpert', 'defensiveDuelist', 'speedy'].includes(featId)
              ? rogBase
              : wizBase;
      const clsSaves: readonly string[] = bundle.classes[base.classId]?.saves ?? [];
      const before = computeCharacterPreview(base, bundle);
      for (const featAbility of abilities) {
        if (featId === 'resilient' && clsSaves.includes(featAbility)) {
          invalid({ ...base, featId, featAbility }, 'featAbility');
          continue;
        }
        const d = { ...base, featId, featAbility };
        const t = buildCreatureTemplate(d, bundle);
        const p = computeCharacterPreview(d, bundle);
        expect(p.abilities, `${featId}:${featAbility}`).toEqual({
          ...before.abilities,
          [featAbility]: Math.min(20, before.abilities[featAbility] + 1),
        });
        if (featId !== 'resilient') continue;
        expect(t.proficiencies.saves).toEqual([...new Set([...clsSaves, featAbility])]);
        expect(p.saves[featAbility]).toBe(p.mods[featAbility] + p.proficiencyBonus);
      }
    }
    invalid({ ...wizBase, featId: 'sharpshooter', featAbility: 'str' }, 'featAbility');
    invalid({ ...wizBase, featId: 'asi', featAbility: 'dex' }, 'featAbility');
    // D&D 2024: half-feat (+1) is allowed at ability 20 and simply caps at 20.
    const cappedGwm = {
      ...createDefaultDraft('fighter', bundle, { level: 8, backgroundId: 'farmer' }),
      abilityMethod: 'pointBuy' as const,
      baseAbilities: { str: 15, dex: 10, con: 15, int: 8, wis: 10, cha: 8 },
      backgroundBonuses: { str: 2, con: 1 },
      featId: 'asi',
      asiBonuses: { str: 2 }, // 19
      extraFeats: {
        6: { featId: 'asi', asiBonuses: { str: 1, con: 1 } },
        8: { featId: 'greatWeaponMaster', featAbility: 'str' as const },
      },
    };
    expect(validateCharacterDraft(cappedGwm, bundle).errors).toEqual([]);
    expect(computeCharacterPreview(cappedGwm, bundle).abilities.str).toBe(20);
  });
  it('loads legacy v1 defaults without losing roster entries and round-trips explicit choices', () => {
    const roster = ['fighter', 'rogue', 'druid', 'warlock', 'sorcerer'].map((cls) => {
      const d = createDefaultDraft(cls, bundle, { level: 5 });
      delete d.primalOrderId;
      if (cls === 'fighter') d.featId = 'greatWeaponMaster';
      if (cls === 'rogue') d.speciesId = 'tiefling';
      return d;
    });
    let raw = JSON.stringify({ version: 1, roster });
    const store = {
      getItem: () => raw,
      setItem: (_key: string, value: string) => {
        raw = value;
      },
    };
    const loaded = listCustomCharacters(store, bundle);
    expect(loaded).toEqual(roster);
    const heroes = loaded.map((d) => buildCreatureTemplate(d, bundle));
    expect(heroes[0]?.actions).toContain('tripAttack');
    expect(heroes[1]?.reactions).toContain('hellishRebuke');
    expect(Object.values(heroes[1]?.proficiencies.skills ?? {}).filter((rank) => rank === 2)).toHaveLength(2);
    expect(heroes[2]?.features).toContain('primalOrderWarden');
    expect(heroes[3]?.features).toContain('agonizingBlast');
    expect(heroes[4]?.actions).toContain('quickenedSpell');
    const explicit: CharacterDraft = {
      ...draft,
      id: 'myhero',
      level: 5,
      originFeatId: 'lucky',
      featId: 'resilient',
      featAbility: 'wis',
      maneuverIds: ['maneuverParry', 'maneuverRally', 'maneuverTripAttack'],
    };
    saveCustomCharacter(explicit, store, bundle);
    expect(listCustomCharacters(store, bundle)).toEqual([...roster, explicit]);
    expect(importCharacterJson(exportCharacterJson(explicit), bundle)).toEqual(explicit);
  });
});
