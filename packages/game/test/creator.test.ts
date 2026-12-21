import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, isGameState, queries } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  buildBattleScenario,
  buildCreatureTemplate,
  computeCharacterPreview,
  createArchetypeDraft,
  createDefaultDraft,
  deleteCustomCharacter,
  exportCharacterJson,
  getCreatorCatalog,
  getRosterStatus,
  importCharacterJson,
  isCharacterAppearance,
  listCustomCharacters,
  PORTRAIT_IDS,
  PRESET_BATTLE_ARCHETYPES,
  pointBuySpent,
  RosterStorageError,
  sanitizeAppearance,
  saveCustomCharacter,
  validateCharacterDraft,
} from '../src';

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
      { level: 6 },
    ])
      expect(validateCharacterDraft({ ...wizard, ...change }, bundle).ok).toBe(false);
    expect(validateCharacterDraft({ ...draft, subclassId: 'evoker' }, bundle).ok).toBe(false);
    expect(
      validateCharacterDraft({ ...draft, weaponMasteries: ['mace', 'javelin', 'longbow', 'dagger'] }, bundle).ok,
    ).toBe(false);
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
        expect(built.actions).toEqual(expect.arrayContaining(['fireball', 'spiritGuardians']));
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
