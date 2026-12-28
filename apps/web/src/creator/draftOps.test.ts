import {
  ALL_BATTLE_PRESETS,
  buildCreatureTemplate,
  type CharacterDraft,
  CLOAK_STYLES,
  CREATOR_LEVELS,
  computeCharacterPreview,
  createDefaultDraft,
  EYE_COLORS,
  exportCharacterJson,
  FACE_MARKS,
  FACIAL_HAIR_STYLES,
  HAIR_STYLES,
  HEADGEAR_STYLES,
  importCharacterJson,
  inferOutfitStyle,
  isCharacterAppearance,
  MAX_CHARACTER_LEVEL,
  MAX_PLAYABLE_LEVEL,
  PORTRAIT_IDS,
  randomizeAppearance,
  SKIN_TONES,
  validateCharacterDraft,
} from '@luprodo/game';
import { INVOCATION_PREREQUISITE, mysticArcanumOptions, WIZARD_PREPARED } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { appContent, appT } from '../content';
import { HUB_STRINGS } from '../i18n/hubT';
import { errorText, spellCircle, tabOfField } from './CharacterCreator';
import {
  archetypeDraft,
  catalogOf,
  levelOptions,
  newDraft,
  previewAppearance,
  reconcileTraining,
  setAsi,
  setAsiAt,
  setBackground,
  setBlessedStrikes,
  setClass,
  setDivineOrder,
  setElementalFury,
  setEquipment,
  setFeat,
  setFeatAbility,
  setFeatAbilityAt,
  setFeatAt,
  setFightingStyle,
  setLevel,
  setMysticArcanum,
  setOriginFeat,
  setPrimalOrder,
  setSecondFightingStyle,
  setSpecies,
  setSpeciesLineage,
  setSubclass,
  skillSlots,
  skillsRemaining,
  suggestedPortrait,
  toggleExpertise,
  toggleInvocation,
  toggleLimited,
  toggleMagicalDiscovery,
  toggleManeuver,
  toggleMetamagic,
  toggleSkill,
  toggleSpell,
} from './draftOps';
import { autoLevelUpDraft } from './levelUpClient';

const ABILITY_KEYS_TEST = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const FEAT_ABILITY_MIN: Readonly<Record<string, readonly (typeof ABILITY_KEYS_TEST)[number][]>> = {
  greatWeaponMaster: ['str'],
  sharpshooter: ['dex'],
  defensiveDuelist: ['dex'],
  crossbowExpert: ['dex'],
  dualWielder: ['str', 'dex'],
  polearmMaster: ['str', 'dex'],
  sentinel: ['str', 'dex'],
  charger: ['str', 'dex'],
  grappler: ['str', 'dex'],
  mountedCombatant: ['str', 'dex'],
  inspiringLeader: ['wis', 'cha'],
  observant: ['int', 'wis'],
};
const FEAT_SPELLCASTING = new Set(['warCaster', 'spellSniper', 'elementalAdept']);
const FEAT_ARMOR_PROF: Readonly<Record<string, string>> = {
  heavyArmorMaster: 'heavy',
  mediumArmorMaster: 'medium',
  shieldMaster: 'shield',
};
function meetsFeatAbilityMin(
  featId: string,
  totals: Record<(typeof ABILITY_KEYS_TEST)[number], number>,
  opts?: { spellcastingAbility?: string; armor: readonly string[] },
): boolean {
  if (opts && FEAT_SPELLCASTING.has(featId) && !opts.spellcastingAbility) return false;
  const armorReq = FEAT_ARMOR_PROF[featId];
  if (opts && armorReq && !opts.armor.includes(armorReq)) return false;
  const req = FEAT_ABILITY_MIN[featId];
  return !req || req.some((ab) => totals[ab] >= 13);
}

describe('character creator draftOps', () => {
  const content = appContent();
  const tRu = appT('ru');
  const tEn = appT('en');

  const catalog = catalogOf(content);
  function valid(d: CharacterDraft) {
    expect(
      validateCharacterDraft(d, content).errors,
      `${d.classId}/${d.subclassId}/${d.level}/${d.speciesId}/${d.backgroundId}`,
    ).toEqual([]);
    return d;
  }

  it('gates all twelve Epic Boons at 19 and clears their dependent choices on replacement or rollback', () => {
    const base = valid(setLevel(content, newDraft(content, 'Nyx', 'wizard'), 19));
    const opts = levelOptions(content, base);
    if (!opts) throw Error('missing wizard choices');
    expect(opts.epicBoons).toHaveLength(12);
    for (const id of opts.epicBoons) {
      expect(setFeatAt(content, base, 16, id)).toBe(base);
      const chosen = valid(setFeatAt(content, base, 19, id));
      expect(computeCharacterPreview(chosen, content).epicBoonIds).toEqual([id]);
    }
    const energy = valid({
      ...setFeatAt(content, base, 19, 'boonOfEnergyResistance'),
      energyResistances: opts.energyOptions.slice(-2),
    });
    const skill = valid(setFeatAt(content, energy, 19, 'boonOfSkill'));
    expect(skill.energyResistances).toBeUndefined();
    const expertise = levelOptions(content, skill)?.boonExpertiseOptions.at(-1);
    expect(expertise).toBeDefined();
    const down = valid(setLevel(content, valid({ ...skill, boonExpertise: expertise }), 18));
    expect(down.boonExpertise).toBeUndefined();
    expect(down.extraFeats?.[19]).toBeUndefined();
  });

  it('offers the level 19 feat and level 20 signatures in the manual wizard upgrade', () => {
    const start = valid(setLevel(content, newDraft(content, 'Nyx', 'wizard'), 18));
    const { summary } = autoLevelUpDraft(content, start, 20, { autoFillChoices: false });
    expect(summary.pendingChoices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'feat', level: 19 }),
        expect.objectContaining({ kind: 'signatureSpells', level: 20, count: 2 }),
      ]),
    );
  });

  describe('instant leveling · game engine', () => {
    const levelUp = autoLevelUpDraft;
    it('advances 1 → 5 with an accurate preview, preserving player choices and equipment', () => {
      const first = setLevel(content, newDraft(content, 'Nyx', 'wizard'), 1);
      const snapshot = structuredClone(first);
      const { draft, summary } = levelUp(content, first, 5);
      valid(draft);
      expect(first).toEqual(snapshot);
      expect(draft).toMatchObject({
        level: 5,
        id: first.id,
        name: first.name,
        equipment: first.equipment,
        appearance: first.appearance,
        skills: first.skills,
        baseAbilities: first.baseAbilities,
        consumables: first.consumables,
      });
      expect(draft.spells).toEqual(expect.arrayContaining(first.spells));
      expect(draft.cantrips).toEqual(expect.arrayContaining(first.cantrips));
      expect(summary.addedSubclassId).toBe(draft.subclassId);
      expect(summary.addedFeats.map((f) => f.level)).toEqual([4]);
      const prev = computeCharacterPreview(first, content);
      const next = computeCharacterPreview(draft, content);
      expect(summary).toMatchObject({
        fromLevel: 1,
        toLevel: 5,
        prevMaxHp: prev.maxHp,
        nextMaxHp: next.maxHp,
        hpDelta: next.maxHp - prev.maxHp,
        prevPb: 2,
        nextPb: 3,
        prevAc: prev.ac,
        nextAc: next.ac,
        upgradedEquipment: [],
      });
      expect(summary.newSpellSlots).toContainEqual({ circle: 3, prev: 0, next: 2 });
      expect(summary.addedSpells.length).toBeGreaterThan(0);
      expect(summary.addedPreparedSpells.length).toBeGreaterThan(0);
    });
    it('keeps Battle Master maneuvers and a customized earlier feat on a 3 → 12 jump', () => {
      const third = setSubclass(content, newDraft(content, 'Hero', 'fighter'), 'battleMaster');
      const { draft, summary } = levelUp(content, third, 12);
      valid(draft);
      expect(draft.subclassId).toBe('battleMaster');
      expect(draft.maneuverIds).toEqual(expect.arrayContaining(third.maneuverIds ?? []));
      expect(summary.addedManeuvers.length).toBeGreaterThan(0);
      expect(summary.addedFeats.map((f) => f.level)).toEqual([4, 6, 8, 12]);
      const fourth = setFeat(content, setLevel(content, third, 4), 'greatWeaponMaster');
      const raised = levelUp(content, fourth, 12);
      expect(raised.draft.featId).toBe('greatWeaponMaster');
      expect(raised.draft.featAbility).toBe(fourth.featAbility);
      valid(raised.draft);
    });
    it('fills invocations and all three Mystic Arcana over 1 → 16', () => {
      const first = setLevel(content, newDraft(content, 'Mira', 'warlock'), 1);
      const { draft, summary } = levelUp(content, first, 16);
      valid(draft);
      expect(summary.addedArcanum.map((a) => a.circle)).toEqual([6, 7, 8]);
      expect(draft.invocationIds).toEqual(expect.arrayContaining(first.invocationIds ?? []));
      expect(draft.invocationIds).toHaveLength(levelOptions(content, draft)?.invocationLimit ?? 0);
      expect(summary.addedInvocations.length).toBeGreaterThan(0);
    });
    it('leaves elective slots for manual decisions and reports a checklist', () => {
      const third = newDraft(content, 'Scribe', 'wizard');
      const { draft, summary } = levelUp(content, third, 12, { autoFillChoices: false });
      expect(draft.spells).toEqual(third.spells);
      expect(summary.pendingChoices.some((c) => c.level === 4)).toBe(true);
      expect(summary.pendingChoices.some((c) => /spell/i.test(c.kind))).toBe(true);
      expect(summary.pendingChoices.every((c) => c.count > 0)).toBe(true);
    });
    it('only upgrades armor and potions by explicit request', () => {
      const first = { ...setLevel(content, newDraft(content, 'Blade', 'fighter'), 1), consumables: [] };
      const keep = levelUp(content, first, 16);
      expect(keep.draft.consumables).toEqual([]);
      expect(keep.draft.equipment).toEqual(first.equipment);
      const { draft, summary } = levelUp(content, first, 16, { upgradeEquipment: true });
      valid(draft);
      expect(draft.equipment.mainHand).toBe(first.equipment.mainHand);
      expect(draft.consumables.length).toBeGreaterThan(0);
      expect(summary.upgradedEquipment.length).toBeGreaterThan(0);
      expect(summary.nextAc).toBeGreaterThanOrEqual(summary.prevAc);
    });
  });
  it('fills the game engine across all twelve classes without exceeding limits', () => {
    for (const cls of catalog.classes) {
      const first = setLevel(content, newDraft(content, 'Hero', cls.id), 1);
      const { draft } = autoLevelUpDraft(content, first, 16);
      valid(draft);
      const o = levelOptions(content, draft);
      if (!o) throw Error('missing class');
      expect(draft.spells.length, cls.id).toBe(o.spellLimit);
      expect(draft.preparedSpells?.length ?? 0).toBe(o.preparedSpellLimit);
      expect(draft.metamagicIds?.length ?? 0).toBe(o.metamagicLimit);
      expect(draft.expertiseSkills?.length ?? 0).toBe(o.expertiseLimit);
      expect(draft.weaponMasteries.length).toBe(Math.min(o.masteries.length, o.masteryLimit));
    }
  });

  it('exposes all 10 playable D&D 2024 species with RU and EN names and trait descriptions', () => {
    const speciesIds = catalogOf(content).species.map((s) => s.id);
    expect(speciesIds).toEqual([
      'human',
      'elf',
      'dwarf',
      'halfling',
      'tiefling',
      'gnome',
      'dragonborn',
      'goliath',
      'orc',
      'aasimar',
    ]);

    for (const s of catalogOf(content).species) {
      expect(tRu(s.name)).not.toBe(s.name);
      expect(tEn(s.name)).not.toBe(s.name);
      expect(s.traits.length).toBeGreaterThan(0);
      for (const traitId of s.traits) {
        const feat = content.features[traitId];
        expect(feat, `missing feature ${traitId} for species ${s.id}`).toBeTruthy();
        if (!feat) continue;
        expect(tRu(feat.name)).not.toBe(feat.name);
        expect(tEn(feat.name)).not.toBe(feat.name);
        expect(feat.description).toBeTruthy();
        if (feat.description) {
          expect(tRu(feat.description)).not.toBe(feat.description);
          expect(tEn(feat.description)).not.toBe(feat.description);
        }
      }
    }
  });

  it.each([
    {
      cls: 'paladin',
      style: 'defense',
      body: 'chainMail',
      outfit: 'heavy',
      weapon: 'longsword',
      offHand: 'shield',
      spell: 'bless',
      feature: 'paladinsSmite',
      preset: 'dawnKnight',
      feat: 'greatWeaponMaster',
    },
    {
      cls: 'ranger',
      style: 'archery',
      body: 'studdedLeather',
      outfit: 'light',
      weapon: 'shortsword',
      offHand: 'scimitar',
      spell: 'entangle',
      feature: 'favoredEnemy',
      preset: 'wildHunter',
      feat: 'sharpshooter',
    },
  ] as const)('starts $cls with matching gear, magic, outfit and level-gated choices', (spec) => {
    const d = setClass(content, newDraft(content, 'Hero', 'wizard'), spec.cls);
    expect(d.equipment).toMatchObject({ body: spec.body, mainHand: spec.weapon, offHand: spec.offHand });
    expect(d.spells).toContain(spec.spell);
    expect(d.fightingStyleId).toBe(spec.style);
    expect(computeCharacterPreview(d, content).features).toContain(spec.feature);
    expect(previewAppearance(d, content).outfitStyle).toBe(spec.outfit);
    expect(setEquipment(content, d, 'body', undefined).appearance.outfitStyle).toBe(spec.outfit);
    expect(validateCharacterDraft(d, content).ok).toBe(true);
    const first = setLevel(content, d, 1);
    expect(first).not.toHaveProperty('fightingStyleId');
    expect(setFightingStyle(content, first, spec.style)).toBe(first);
    expect(validateCharacterDraft(first, content).ok).toBe(true);
    expect(setLevel(content, first, 2).fightingStyleId).toBe(spec.style);
    const preset = archetypeDraft(spec.preset, content);
    expect(preset.featId).toBe(spec.feat);
    expect(validateCharacterDraft(preset, content).ok).toBe(true);
  });

  it('applies a single fighting style, retaining it across level changes but not a class reset', () => {
    const first = setLevel(content, newDraft(content, 'Hero', 'fighter'), 1);
    expect(first.fightingStyleId).toBe('defense');
    const archer = setFightingStyle(content, first, 'archery');
    expect(setFightingStyle(content, archer, 'unknown')).toBe(archer);
    const preview = computeCharacterPreview(archer, content);
    expect(preview.ac).toBe(computeCharacterPreview(first, content).ac - 1);
    expect(preview.features).toContain('archery');
    expect(preview.features).not.toContain('defense');
    const trained = setLevel(content, setFightingStyle(content, archer, 'twoWeaponFighting'), 5);
    expect(trained.fightingStyleId).toBe('twoWeaponFighting');
    const caster = setClass(content, trained, 'wizard');
    expect(caster).not.toHaveProperty('fightingStyleId');
    expect(caster.asiBonuses).toEqual({ int: 2 });
    expect(validateCharacterDraft(caster, content).ok).toBe(true);
  });

  it('unlocks 35 distinct localized feats, applies Tough retroactively and cleans up on downgrade', () => {
    const low = newDraft(content, 'Hero', 'fighter');
    expect(setFeat(content, low, 'tough')).toBe(low);
    const d = setLevel(content, low, 4);
    const feats = levelOptions(content, d)?.feats ?? [];
    const dOpts = levelOptions(content, d);
    const baseTotals = Object.fromEntries(
      ABILITY_KEYS_TEST.map((a) => [a, d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0)]),
    ) as Record<(typeof ABILITY_KEYS_TEST)[number], number>;
    expect(new Set(feats).size).toBe(feats.length);
    for (const id of feats) {
      const feature = content.features[id];
      if (!feature?.description) throw new Error(`Missing feat ${id}`);
      for (const t of [tRu, tEn]) {
        expect(t(feature.name)).not.toBe(feature.name);
        expect(t(feature.description)).not.toBe(feature.description);
      }
      if (!meetsFeatAbilityMin(id, baseTotals, dOpts ?? undefined)) continue;
      expect(validateCharacterDraft(setFeat(content, d, id), content).ok, id).toBe(true);
    }
    const tough = setFeat(content, d, 'tough');
    expect(tough).not.toHaveProperty('asiBonuses');
    expect(computeCharacterPreview(tough, content).maxHp).toBe(computeCharacterPreview(d, content).maxHp + 8);
    const five = setLevel(content, tough, 5);
    expect(five.featId).toBe('tough');
    const wizard = setClass(content, five, 'wizard');
    expect(wizard.featId).toBe('tough');
    const three = setLevel(content, wizard, 3);
    expect(three).not.toHaveProperty('featId');
    expect(validateCharacterDraft(three, content).ok).toBe(true);
    expect(validateCharacterDraft({ ...three, featId: 'tough' }, content).ok).toBe(false);
  });

  it('allocates exactly two ASI points with a cap, updates preview immediately and drops stale bonuses', () => {
    const d = setLevel(content, newDraft(content, 'Hero', 'ranger'), 4);
    expect(d.featId).toBe('asi');
    expect(d.asiBonuses).toEqual({ dex: 2 });
    const single = setAsi(d, 'wis');
    const split = setAsi(single, 'wis', 'con');
    expect(split.asiBonuses).toEqual({ wis: 1, con: 1 });
    const a = computeCharacterPreview(single, content).abilities;
    const b = computeCharacterPreview(split, content).abilities;
    expect(b.wis).toBe(a.wis - 1);
    expect(b.con).toBe(a.con + 1);
    expect(setAsi(split, 'wis', 'wis')).toBe(split);
    const capped = { ...split, baseAbilities: { ...split.baseAbilities, str: 19 }, backgroundBonuses: {} };
    expect(setAsi(capped, 'str')).toBe(capped);
    expect(setAsi(capped, 'str', 'dex').asiBonuses).toEqual({ str: 1, dex: 1 });
    expect(validateCharacterDraft(split, content).ok).toBe(true);
    expect(validateCharacterDraft({ ...split, asiBonuses: { wis: 1 } }, content).ok).toBe(false);
    expect(validateCharacterDraft({ ...split, featId: 'tough' }, content).ok).toBe(false);
    const five = setLevel(content, split, 5);
    expect(five.asiBonuses).toEqual(split.asiBonuses);
    const low = setLevel(content, five, 3);
    expect(low).not.toHaveProperty('asiBonuses');
    expect(low).not.toHaveProperty('featId');
    expect(validateCharacterDraft(low, content).ok).toBe(true);
  });

  it('updates speciesId and outfitStyle via inferOutfitStyle immediately on species, class, and armor changes', () => {
    let draft = newDraft(content, 'Tester', 'fighter');
    expect(validateCharacterDraft(draft, content).ok).toBe(true);
    expect(previewAppearance(draft, content).speciesId).toBe('human');
    expect(previewAppearance(draft, content).outfitStyle).toBe(
      inferOutfitStyle({ bodyItemId: draft.equipment.body, classId: 'fighter', content }),
    );

    draft = setSpecies(draft, 'tiefling');
    expect(draft.appearance.speciesId).toBe('tiefling');
    expect(previewAppearance(draft, content).speciesId).toBe('tiefling');
    expect(validateCharacterDraft(draft, content).ok).toBe(true);

    draft = setClass(content, draft, 'wizard');
    expect(draft.appearance.speciesId).toBe('tiefling');
    expect(draft.appearance.outfitStyle).toBe('robe');
    expect(previewAppearance(draft, content).outfitStyle).toBe('robe');
    expect(validateCharacterDraft(draft, content).ok).toBe(true);

    draft = setClass(content, draft, 'rogue');
    expect(draft.appearance.outfitStyle).toBe('light');
    expect(previewAppearance(draft, content).outfitStyle).toBe('light');

    draft = setEquipment(content, draft, 'body', undefined);
    expect(draft.appearance.outfitStyle).toBe('light');
    expect(previewAppearance(draft, content).outfitStyle).toBe('light');

    draft = setClass(content, draft, 'fighter');
    draft = setEquipment(content, draft, 'body', 'chainMail');
    expect(draft.appearance.outfitStyle).toBe('heavy');
    expect(previewAppearance(draft, content).outfitStyle).toBe('heavy');

    draft = setEquipment(content, draft, 'body', undefined);
    expect(draft.appearance.outfitStyle).toBe('heavy');
    expect(previewAppearance(draft, content).outfitStyle).toBe('heavy');

    // Old saved drafts without appearance.speciesId/outfitStyle still preview accurately.
    const legacy = {
      ...draft,
      speciesId: 'elf',
      classId: 'wizard',
      equipment: {},
      appearance: { ...draft.appearance },
    };
    delete legacy.appearance.speciesId;
    delete legacy.appearance.outfitStyle;
    expect(previewAppearance(legacy, content).speciesId).toBe('elf');
    expect(previewAppearance(legacy, content).outfitStyle).toBe('robe');
  });

  it('supports all 12 D&D 2024 classes with portraits, roles, unarmored outfits, and subclass levelOptions', () => {
    const classes = [
      'fighter',
      'rogue',
      'cleric',
      'wizard',
      'paladin',
      'ranger',
      'barbarian',
      'bard',
      'druid',
      'monk',
      'sorcerer',
      'warlock',
    ] as const;

    const catalogClasses = catalogOf(content).classes.map((c) => c.id);
    for (const cls of classes) {
      expect(catalogClasses).toContain(cls);
      expect(tRu(`ui.creator.role.${cls}`)).not.toBe(`ui.creator.role.${cls}`);
      expect(tEn(`ui.creator.role.${cls}`)).not.toBe(`ui.creator.role.${cls}`);

      const d = newDraft(content, 'Hero', cls);
      expect(validateCharacterDraft(d, content).ok, `invalid draft for ${cls}`).toBe(true);
      expect(PORTRAIT_IDS).toContain(d.appearance.portraitId);

      const unarmored = { ...d, equipment: {} };
      expect(previewAppearance(unarmored, content).outfitStyle).toBe(
        inferOutfitStyle({ bodyItemId: undefined, classId: cls, content }),
      );

      for (const s of catalogOf(content).species) {
        expect(PORTRAIT_IDS).toContain(suggestedPortrait(cls, s.id));
      }
    }

    for (const preset of ALL_BATTLE_PRESETS) {
      const d = archetypeDraft(preset.id, content);
      expect(validateCharacterDraft(d, content).ok, `invalid preset ${preset.id}`).toBe(true);
      expect(PORTRAIT_IDS).toContain(d.appearance.portraitId);
    }

    const wizard = setLevel(content, newDraft(content, 'Hero', 'wizard'), 5);
    const bell = valid(setSubclass(content, wizard, 'bellWarden'));
    expect(levelOptions(content, bell)?.spells).toEqual(catalog.levelsBySubclass.bellWarden?.[5]?.spells);
    expect(levelOptions(content, bell)?.proficientSkills).toEqual(expect.arrayContaining(bell.skills));
  });

  it('assigns distinct valid auto-portraits per (class, species) unless keepPortrait is set', () => {
    const classes = ['fighter', 'paladin', 'wizard', 'rogue', 'cleric', 'ranger'] as const;
    const defaultPortraits = classes.map((cls) => newDraft(content, 'Hero', cls).appearance.portraitId);
    expect(new Set(defaultPortraits).size).toBe(classes.length);
    for (const id of defaultPortraits) expect(PORTRAIT_IDS).toContain(id);

    for (const cls of classes) {
      for (const s of catalogOf(content).species) {
        expect(PORTRAIT_IDS).toContain(suggestedPortrait(cls, s.id));
      }
    }

    let d = newDraft(content, 'Hero', 'wizard');
    expect(d.appearance.portraitId).toBe('siren-infinite');
    d = setSpecies(d, 'elf');
    expect(d.appearance.portraitId).toBe('sienna-archmage');
    d = setClass(content, d, 'paladin');
    expect(d.appearance.portraitId).toBe('kairen-irsan');
    d = setSpecies(d, 'human');
    expect(d.appearance.portraitId).toBe('amy-crimson');

    expect(archetypeDraft('duelist', content).appearance.portraitId).toBe('siren-infinite');
    expect(archetypeDraft('dawnKnight', content).appearance.portraitId).toBe('amy-crimson');
    expect(archetypeDraft('wildHunter', content).appearance.portraitId).toBe('eugene-reincarnated');
    expect(archetypeDraft('scoutMarksman', content).appearance.portraitId).toBe('sienna-archmage');

    const custom = { ...d, appearance: { ...d.appearance, portraitId: 'corvin-gast' } };
    expect(setClass(content, custom, 'ranger', { keepPortrait: true }).appearance.portraitId).toBe('corvin-gast');
    expect(setSpecies(custom, 'dwarf', { keepPortrait: true }).appearance.portraitId).toBe('corvin-gast');
  });

  it('localizes every new field and routes errors, including exact counts and Pact prerequisites', () => {
    expect(Object.keys(HUB_STRINGS.en).sort()).toEqual(Object.keys(HUB_STRINGS.ru).sort());
    for (const [tab, fields] of Object.entries({
      origin: ['speciesLineageId', 'originFeatId'],
      class: ['primalOrderId', 'maneuverIds', 'invocationIds', 'metamagicIds', 'featAbility'],
      skills: ['expertiseSkills', 'preparedSpells'],
    })) {
      for (const field of fields) {
        expect(tabOfField(`${field}.0`)).toBe(tab);
        for (const t of [tRu, tEn]) {
          expect(t.has(`ui.creator.field.${field}`)).toBe(true);
          expect(errorText(t, { field, code: 'invalidSelection', params: { limit: 2 } })).toContain('2');
        }
      }
    }
    for (const t of [tRu, tEn]) {
      expect(
        errorText(t, { field: 'invocationIds', code: 'required', params: { feature: 'pactOfTheBlade' } }),
      ).toContain(t('ui.creator.err.blade'));
      for (const id of PORTRAIT_IDS) expect(t.has(`ui.creator.portraitName.${id}`)).toBe(true);
      for (const f of [
        ...catalog.subclasses,
        ...catalog.maneuvers,
        ...catalog.metamagic,
        ...catalog.invocations,
        ...catalog.primalOrders,
        ...Object.values(catalog.speciesLineagesBySpecies).flat(),
      ]) {
        expect(t.has(f.name), f.name).toBe(true);
        expect(f.description && t.has(f.description), f.id).toBe(true);
      }
    }
  });

  it('switches every ancestry, removes incompatible features, and previews species skin tones', () => {
    expect(SKIN_TONES).toHaveLength(15);
    let d = newDraft(content, 'Hero', 'fighter');
    for (const { id } of catalog.species) {
      d = valid(setSpecies(d, id));
      const lineages = catalog.speciesLineagesBySpecies[id] ?? [];
      if (!lineages.length) expect(d.speciesLineageId).toBeUndefined();
      else expect(lineages.map((f) => f.id)).toContain(d.speciesLineageId);
      if (['dragonborn', 'orc', 'goliath', 'aasimar'].includes(id))
        expect(SKIN_TONES.slice(9)).toContain(d.appearance.skinTone);
      for (const f of lineages) {
        d = valid(setSpeciesLineage(content, d, f.id));
        expect(computeCharacterPreview(d, content).features).toContain(f.id);
        expect(valid(setClass(content, d, 'wizard')).speciesLineageId).toBe(f.id);
      }
      expect(setSpeciesLineage(content, d, 'missing')).toBe(d);
    }
    const elf = setSpeciesLineage(content, setSpecies(d, 'elf'), 'elfHigh');
    const five = valid(setLevel(content, elf, 5));
    expect(levelOptions(content, five)?.alwaysPreparedSpells.length).toBeGreaterThan(
      levelOptions(content, setLevel(content, elf, 1))?.alwaysPreparedSpells.length ?? 0,
    );
  });

  it('materializes legacy human choices and handles duplicate feats, traditions and all backgrounds', () => {
    const legacy = createDefaultDraft('fighter', content, { backgroundId: 'criminal' });
    expect(skillsRemaining(content, legacy)).toBe(1);
    let d = valid(reconcileTraining(content, legacy));
    expect(skillsRemaining(content, d)).toBe(0);
    expect(d.originFeatId).not.toBe('alert');
    expect(setOriginFeat(content, d, 'alert')).toBe(d);
    expect(catalog.originFeats).toHaveLength(10);
    expect(catalog.backgrounds).toHaveLength(16);
    for (const f of [...catalog.originFeats, ...catalog.magicInitiateTraditions]) {
      if (f.id === 'alert') continue;
      d = valid(setOriginFeat(content, d, f.id));
      expect(buildCreatureTemplate(d, content).features).toContain(f.id);
    }
    expect(levelOptions(content, d)?.alwaysPreparedSpells).toContain('shield');
    d = valid(setBackground(content, d, 'sage'));
    expect(d.originFeatId).not.toBe('magicInitiateWizard');
    expect(setOriginFeat(content, d, 'magicInitiateWizard')).toBe(d);
    d = setLevel(content, setOriginFeat(content, d, 'lucky'), 4);
    d = valid(setFeat(content, d, 'lucky'));
    expect(d.originFeatId).not.toBe('lucky');
    for (const bg of catalog.backgrounds) {
      d = valid(setBackground(content, d, bg.id));
      expect(d.skills).toEqual(expect.arrayContaining(bg.skills));
      expect(d.originFeatId).not.toBe(bg.originFeat);
      expect(d.featId).not.toBe(bg.originFeat);
    }
    const orc = valid(setSpecies(d, 'orc'));
    expect(orc).not.toHaveProperty('originFeatId');
    expect(orc.skills).toHaveLength(d.skills.length - 1);
  });

  it('swaps Skillful into any untrained skill without consuming a class slot', () => {
    const d = setBackground(content, newDraft(content, 'Hero', 'fighter'), 'criminal');
    const { required, picks, bonus } = skillSlots(content, d);
    expect(bonus).toBeTruthy();
    for (const s of catalog.skills) {
      const next = valid(toggleSkill(content, d, s, bonus));
      // Feature proficiencies (e.g. Student of War) must not consume Skillful.
      if (levelOptions(content, d)?.proficientSkills.includes(s) && !d.skills.includes(s)) {
        expect(next.skills).toEqual(d.skills);
        expect(buildCreatureTemplate(next, content).proficiencies.skills[s]).toBeGreaterThan(0);
      } else expect(next.skills).toContain(s);
      expect(next.skills).toEqual(expect.arrayContaining([...required, ...picks.slice(0, 2)]));
      expect(skillsRemaining(content, next)).toBe(0);
    }
    const extra = valid(toggleSkill(content, d, 'religion'));
    expect(skillSlots(content, extra).bonus).toBe('religion');
    const opts = levelOptions(content, extra);
    const untrained = opts?.skills.find((s) => !opts.proficientSkills.includes(s));
    if (!untrained) throw Error('missing class skill to swap');
    const swapped = valid(toggleSkill(content, extra, untrained, picks[0]));
    expect(swapped.skills).toContain('religion');
    expect(swapped.skills).toContain(untrained);
    expect(swapped.skills).not.toContain(picks[0]);
    expect(swapped.studentSkill).toBe(extra.studentSkill);
    expect(valid(setClass(content, swapped, 'rogue')).skills).toContain('religion');
    const orc = valid(setSpecies(swapped, 'orc'));
    expect(toggleSkill(content, orc, 'religion')).toBe(orc);
  });

  it('reconciles Warden gear and grants a free cantrip choice, not a pinned spell, to Magicians', () => {
    const d = newDraft(content, 'Hero', 'druid');
    expect(d.primalOrderId).toBe('primalOrderWarden');
    const body = valid(setEquipment(content, d, 'body', 'chainShirt'));
    const mage = valid(setPrimalOrder(content, body, 'primalOrderMagician'));
    const opts = levelOptions(content, mage);
    expect(opts?.armor).not.toContain('medium');
    expect(mage.equipment.body).not.toBe('chainShirt');
    expect(mage.cantrips).toHaveLength(d.cantrips.length + 1);
    expect(opts?.alwaysPreparedSpells).toEqual(levelOptions(content, body)?.alwaysPreparedSpells);
    expect(opts?.alwaysPreparedSpells).not.toContain('elementalism');
    expect(valid(setPrimalOrder(content, mage, 'primalOrderWarden')).cantrips).toHaveLength(d.cantrips.length);
  });

  it('swaps exact picks, respects Pact prerequisites and cleans up level-gated choices', () => {
    const fighter = setSubclass(content, newDraft(content, 'Hero', 'fighter'), 'battleMaster');
    expect(levelOptions(content, fighter)?.maneuvers).toHaveLength(14);
    const tactician = valid(toggleManeuver(content, fighter, 'maneuverParry', fighter.maneuverIds?.[1]));
    expect(tactician.maneuverIds).toHaveLength(3);
    expect(tactician.maneuverIds?.[1]).toBe('maneuverParry');
    expect(valid(setSubclass(content, tactician, 'champion'))).not.toHaveProperty('maneuverIds');
    let lock = valid(setLevel(content, setClass(content, tactician, 'warlock'), 1));
    expect(lock.invocationIds).toHaveLength(1);
    expect(toggleInvocation(content, lock, 'thirstingBlade')).toBe(lock);
    lock = valid(toggleInvocation(content, lock, 'pactOfTheBlade'));
    lock = valid(setEquipment(content, lock, 'mainHand', 'greatsword'));
    lock = valid(setLevel(content, lock, 2));
    expect(lock.invocationIds).toHaveLength(3);
    lock = valid(setLevel(content, lock, 5));
    expect(levelOptions(content, lock)?.invocations).not.toContain('whispersOfTheGrave');
    lock = valid(setLevel(content, lock, 7));
    expect(levelOptions(content, lock)?.invocations).not.toContain('lifedrinker');
    lock = valid(setLevel(content, lock, 9));
    expect(levelOptions(content, lock)?.invocations).toEqual(
      catalog.invocations.map((f) => f.id).filter((id) => id !== 'devouringBlade' && id !== 'witchSight'),
    );
    expect(lock.invocationIds).toHaveLength(7);
    lock = valid(setLevel(content, lock, 5));
    lock = valid(toggleInvocation(content, lock, 'thirstingBlade'));
    expect(lock.invocationIds).toHaveLength(5);
    expect(lock.invocationIds).toContain('thirstingBlade');
    expect(toggleInvocation(content, lock, 'eldritchSpear', 'pactOfTheBlade')).toBe(lock);
    lock = valid(setLevel(content, lock, 4));
    expect(lock.invocationIds).not.toContain('thirstingBlade');
    lock = valid(toggleInvocation(content, lock, 'eldritchSpear', 'pactOfTheBlade'));
    expect(lock.equipment.mainHand).not.toBe('greatsword');
    const sorc = valid(setClass(content, lock, 'sorcerer'));
    expect(sorc).not.toHaveProperty('invocationIds');
    expect(levelOptions(content, sorc)?.metamagic).toHaveLength(9);
    const quick = valid(toggleMetamagic(content, sorc, 'metamagicQuickened'));
    expect(quick.metamagicIds).toHaveLength(2);
    expect(quick.metamagicIds).toContain('metamagicQuickened');
    expect(valid(setLevel(content, quick, 1))).not.toHaveProperty('metamagicIds');
  });

  it.each(['rogue', 'bard', 'wizard'])('keeps Expertise on eligible proficiencies for %s', (cls) => {
    const d = newDraft(content, 'Hero', cls);
    const count = cls === 'wizard' ? 1 : 2;
    expect(d.expertiseSkills).toHaveLength(count);
    const s = levelOptions(content, d)?.expertiseOptions.find(
      (v) => !d.expertiseSkills?.includes(v) && skillSlots(content, d).picks.includes(v),
    );
    if (!s) throw Error(`Missing Expertise option for ${cls}`);
    const next = valid(toggleExpertise(content, d, s));
    expect(buildCreatureTemplate(next, content).proficiencies.skills[s]).toBe(2);
    const alt = levelOptions(content, next)?.skills.find((v) => !next.skills.includes(v));
    if (!alt) throw Error('Missing alternate skill');
    const changed = valid(toggleSkill(content, next, alt, s));
    expect(changed.expertiseSkills).toHaveLength(count);
    if (!levelOptions(content, changed)?.proficientSkills.includes(s)) expect(changed.expertiseSkills).not.toContain(s);
    expect(valid(setClass(content, changed, 'fighter'))).not.toHaveProperty('expertiseSkills');
  });

  it('applies every half-feat exactly once, changes Resilient saves and clears the bonus', () => {
    const d = setLevel(content, newDraft(content, 'Hero', 'fighter'), 4);
    const dOpts = levelOptions(content, d);
    const eligibleFeats = new Set(dOpts?.feats ?? []);
    const baseTotals = Object.fromEntries(
      ABILITY_KEYS_TEST.map((a) => [a, d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0)]),
    ) as Record<(typeof ABILITY_KEYS_TEST)[number], number>;
    const clsSaves: readonly string[] = content.classes.fighter?.saves ?? [];
    for (const [id, rawAbilities] of Object.entries(catalog.featAbilityOptions)) {
      if (!eligibleFeats.has(id) || !meetsFeatAbilityMin(id, baseTotals, dOpts ?? undefined)) continue;
      const abilities = id === 'resilient' ? rawAbilities.filter((a) => !clsSaves.includes(a)) : rawAbilities;
      const feat = valid(setFeat(content, d, id));
      expect(abilities).toContain(feat.featAbility);
      expect(feat).not.toHaveProperty('asiBonuses');
      for (const a of abilities) {
        const boosted = valid(setFeatAbility(content, feat, a));
        expect(computeCharacterPreview(boosted, content).abilities[a]).toBe(
          d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0) + 1,
        );
        if (id === 'resilient') expect(buildCreatureTemplate(boosted, content).proficiencies.saves).toContain(a);
      }
      expect(valid(setFeat(content, feat, 'asi'))).not.toHaveProperty('featAbility');
      expect(valid(setLevel(content, feat, 3))).not.toHaveProperty('featAbility');
    }
    const capped = { ...setFeat(content, d, 'resilient'), baseAbilities: { ...d.baseAbilities, wis: 20 } };
    expect(setFeatAbility(content, capped, 'wis')).toBe(capped);
  });

  it.each([
    ['fighter', 'eldritchKnight'],
    ['rogue', 'arcaneTrickster'],
  ])('unlocks INT magic at L3 and removes stale spells for %s', (cls, sub) => {
    const d = valid(setSubclass(content, newDraft(content, 'Hero', cls), sub));
    const o = levelOptions(content, d);
    if (!o?.cantrips[0] || !o.spells.includes('shield')) throw Error('Missing subclass spells');
    expect(o.spellcastingAbility).toBe('int');
    expect(o.cantripLimit).toBe(2);
    expect(o.spellLimit).toBe(3);
    const caster = valid({
      ...d,
      cantrips: toggleLimited(d.cantrips, o.cantrips[0], o.cantripLimit),
      spells: toggleLimited(d.spells, 'shield', o.spellLimit),
    });
    const preview = computeCharacterPreview(caster, content);
    expect(preview.spellDc).toBe(8 + preview.mods.int + preview.proficiencyBonus);
    expect(preview.reactions).toContain('shield');
    const low = valid(setLevel(content, caster, 2));
    expect(low.spells).toEqual([]);
    expect(low.cantrips).toEqual([]);
    expect(low.subclassId).toBeUndefined();
  });

  it('keeps pinned gifts separate from elective spells when origins change', () => {
    const base = setBackground(content, newDraft(content, 'Hero', 'wizard'), 'criminal');
    const spells = ['shield', 'magicMissile'];
    const caster = valid({ ...base, spells, preparedSpells: spells, cantrips: ['fireBolt'] });
    const gifted = valid(setOriginFeat(content, caster, 'magicInitiateWizard'));
    expect(gifted.spells).toEqual(['magicMissile']);
    expect(gifted.preparedSpells).toEqual(['magicMissile']);
    expect(gifted.cantrips).toEqual([]);
    expect(levelOptions(content, gifted)?.alwaysPreparedSpells).toEqual(expect.arrayContaining(['fireBolt', 'shield']));
    const preview = computeCharacterPreview(gifted, content);
    expect(preview.reactions).toContain('shield');
    expect(preview.actions).toContain('fireBolt');
    expect(levelOptions(content, valid(setSpecies(gifted, 'orc')))?.alwaysPreparedSpells).not.toContain('shield');
  });

  it('does not dirty a saved half-feat or change a custom skin when choosing ancestry', () => {
    const base = setSpecies(newDraft(content, 'Hero', 'fighter'), 'dragonborn');
    const jade = valid(setSpeciesLineage(content, base, 'dragonbornAcid'));
    expect(jade.appearance.skinTone).not.toBe(base.appearance.skinTone);
    const custom = { ...jade, appearance: { ...jade.appearance, skinTone: '#fff0cc' } };
    const cold = valid(setSpeciesLineage(content, custom, 'dragonbornCold'));
    expect(cold.appearance.skinTone).toBe(custom.appearance.skinTone);
    const hero = valid(setClass(content, setFeat(content, setLevel(content, cold, 5), 'resilient'), 'wizard'));
    expect(JSON.stringify(reconcileTraining(content, hero))).toBe(JSON.stringify(hero));
  });

  it('round-trips all 49 subclasses through levels 1–5 and 11–14 with changing species and backgrounds', () => {
    expect(catalog.subclasses).toHaveLength(49);
    let d = newDraft(content, 'Hero', 'fighter');
    for (const [i, sub] of catalog.subclasses.entries()) {
      d = valid(setClass(content, d, sub.classId));
      d = valid(setSpecies(d, catalog.species[i % catalog.species.length]?.id ?? 'human'));
      d = valid(setBackground(content, d, catalog.backgrounds[i % catalog.backgrounds.length]?.id ?? 'sage'));
      for (const level of [1, 2, 3, 4, 5, 11, 12, 13, 14]) {
        d = valid(setLevel(content, d, level));
        if (level === 3) d = valid(setSubclass(content, d, sub.id));
        if (level >= 3) expect(d.subclassId).toBe(sub.id);
      }
      expect(importCharacterJson(exportCharacterJson(d), content)).toEqual(d);
    }
  });

  it('reports 3rd circle for counterspell reaction via minSlotLevel', () => {
    expect(spellCircle('counterspell')).toBe(3);
    expect(spellCircle('shield')).toBe(1);
    expect(spellCircle('fireball')).toBe(3);
  });

  it('switches Cleric Divine Order between Protector (heavy armor) and Thaumaturge (+1 cantrip)', () => {
    const cleric = newDraft(content, 'Acolyte', 'cleric');
    expect(cleric.divineOrderId).toBe('divineOrderProtector');
    const protOpts = levelOptions(content, cleric);
    expect(protOpts?.divineOrders).toEqual(['divineOrderProtector', 'divineOrderThaumaturge']);
    expect(protOpts?.armor).toContain('heavy');
    expect(validateCharacterDraft(cleric, content).ok).toBe(true);

    const thaum = setDivineOrder(content, cleric, 'divineOrderThaumaturge');
    const thaumOpts = levelOptions(content, thaum);
    expect(thaum.divineOrderId).toBe('divineOrderThaumaturge');
    expect(thaumOpts?.cantripLimit).toBe((protOpts?.cantripLimit ?? 0) + 1);
    expect(thaum.cantrips.length).toBe(thaumOpts?.cantripLimit);
    expect(thaumOpts?.armor).not.toContain('heavy');
    expect(thaum.equipment.body).toBeTruthy();
    expect(thaum.equipment.body).not.toBe('chainMail');
    const fallbackArmor = thaum.equipment.body ? content.items[thaum.equipment.body] : undefined;
    expect(fallbackArmor?.armor?.category).toMatch(/^(medium|light)$/);
    expect(validateCharacterDraft(thaum, content).ok).toBe(true);
  });

  it('supports expanded appearance options, translations, previewAppearance preservation, and randomizeAppearance', () => {
    for (const h of HAIR_STYLES) {
      expect(tRu(`ui.creator.hairStyle.${h}`), `ru hair ${h}`).not.toBe(`ui.creator.hairStyle.${h}`);
      expect(tEn(`ui.creator.hairStyle.${h}`), `en hair ${h}`).not.toBe(`ui.creator.hairStyle.${h}`);
    }
    for (const f of FACIAL_HAIR_STYLES) {
      expect(tRu(`ui.creator.facialHairStyle.${f}`), `ru facial ${f}`).not.toBe(`ui.creator.facialHairStyle.${f}`);
      expect(tEn(`ui.creator.facialHairStyle.${f}`), `en facial ${f}`).not.toBe(`ui.creator.facialHairStyle.${f}`);
    }
    for (const g of HEADGEAR_STYLES) {
      expect(tRu(`ui.creator.headgearStyle.${g}`), `ru headgear ${g}`).not.toBe(`ui.creator.headgearStyle.${g}`);
      expect(tEn(`ui.creator.headgearStyle.${g}`), `en headgear ${g}`).not.toBe(`ui.creator.headgearStyle.${g}`);
    }
    for (const c of CLOAK_STYLES) {
      expect(tRu(`ui.creator.cloakStyle.${c}`), `ru cloak ${c}`).not.toBe(`ui.creator.cloakStyle.${c}`);
      expect(tEn(`ui.creator.cloakStyle.${c}`), `en cloak ${c}`).not.toBe(`ui.creator.cloakStyle.${c}`);
    }
    for (const m of FACE_MARKS) {
      expect(tRu(`ui.creator.faceMarkStyle.${m}`), `ru mark ${m}`).not.toBe(`ui.creator.faceMarkStyle.${m}`);
      expect(tEn(`ui.creator.faceMarkStyle.${m}`), `en mark ${m}`).not.toBe(`ui.creator.faceMarkStyle.${m}`);
    }

    const base = newDraft(content, 'Stylist', 'paladin');
    const customLook = {
      ...base.appearance,
      hairStyle: 'twinTails' as const,
      eyeColor: EYE_COLORS[2],
      facialHair: 'goatee' as const,
      headgear: 'crown' as const,
      cloakStyle: 'royal' as const,
      faceMark: 'arcaneMark' as const,
    };
    const previewed = previewAppearance({ ...base, appearance: customLook }, content);
    expect(previewed.hairStyle).toBe('twinTails');
    expect(previewed.eyeColor).toBe(EYE_COLORS[2]);
    expect(previewed.facialHair).toBe('goatee');
    expect(previewed.headgear).toBe('crown');
    expect(previewed.cloakStyle).toBe('royal');
    expect(previewed.faceMark).toBe('arcaneMark');
    expect(isCharacterAppearance(previewed)).toBe(true);
    expect(validateCharacterDraft({ ...base, appearance: previewed }, content).ok).toBe(true);

    let seed = 0.17;
    const rng = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    for (let i = 0; i < 10; i++) {
      const rand = randomizeAppearance(base.appearance, rng);
      expect(isCharacterAppearance(rand)).toBe(true);
      expect(validateCharacterDraft({ ...base, appearance: rand }, content).ok).toBe(true);
      expect(rand.portraitId).toBe(base.appearance.portraitId);
      expect(HAIR_STYLES).toContain(rand.hairStyle);
      expect(EYE_COLORS).toContain(rand.eyeColor);
      expect(CLOAK_STYLES).toContain(rand.cloakStyle);
    }
  });

  it('supports Levels 6–8 multi-slot ASI/Feats, Blessed Strikes, Elemental Fury, 2nd Style, Magical Discoveries and Warlock L7 prereqs', () => {
    const valid = (d: CharacterDraft) => {
      expect(validateCharacterDraft(d, content).errors).toEqual([]);
      return d;
    };

    // Fighter L8: 3 feat slots [4, 6, 8], prevents duplicate non-ASI feat and respects cumulative 20 cap.
    let f = valid(setLevel(content, newDraft(content, 'Hero', 'fighter'), 8));
    expect(levelOptions(content, f)?.featLevels).toEqual([4, 6, 8]);
    expect(f.extraFeats?.[6]?.featId).toBe('asi');
    expect(f.extraFeats?.[8]?.featId).toBe('asi');
    expect(setFeatAt(content, f, 6, 'warCaster')).toBe(f);
    const wizard = setLevel(content, newDraft(content, 'Hero', 'wizard'), 4);
    expect(setFeatAt(content, wizard, 4, 'heavyArmorMaster')).toBe(wizard);
    f = valid(setFeatAt(content, f, 6, 'resilient'));
    expect(setFeatAbilityAt(content, f, 6, 'con')).toBe(f);
    f = valid(setFeatAbilityAt(content, f, 6, 'wis'));
    expect(buildCreatureTemplate(f, content).proficiencies.saves).toContain('wis');
    // Cannot pick resilient again at L8
    expect(setFeatAt(content, f, 8, 'resilient')).toBe(f);
    f = valid(setFeatAt(content, f, 8, 'asi'));
    f = valid(setAsiAt(content, f, 8, 'con', 'dex'));
    expect(f.extraFeats?.[8]?.asiBonuses).toEqual({ con: 1, dex: 1 });
    // Downgrading to L5 removes L6 & L8 extraFeats cleanly
    const f5 = valid(setLevel(content, f, 5));
    expect(f5.extraFeats).toBeUndefined();

    // Champion Fighter L7: distinct 2nd Fighting Style
    let champ = valid(setSubclass(content, setLevel(content, newDraft(content, 'Hero', 'fighter'), 7), 'champion'));
    expect(champ.secondFightingStyleId).toBeDefined();
    expect(champ.secondFightingStyleId).not.toBe(champ.fightingStyleId);
    const altStyle = levelOptions(content, champ)?.secondFightingStyles.find((s) => s !== champ.secondFightingStyleId);
    if (altStyle) {
      champ = valid(setSecondFightingStyle(content, champ, altStyle));
      expect(champ.secondFightingStyleId).toBe(altStyle);
    }

    // Cleric L7 Blessed Strikes & Druid L7 Elemental Fury
    const cleric7 = valid(setLevel(content, newDraft(content, 'Hero', 'cleric'), 7));
    expect(cleric7.blessedStrikesId).toBe('divineStrike');
    const potentCleric = valid(setBlessedStrikes(content, cleric7, 'potentSpellcastingCleric'));
    expect(potentCleric.blessedStrikesId).toBe('potentSpellcastingCleric');

    const druid7 = valid(setLevel(content, newDraft(content, 'Hero', 'druid'), 7));
    expect(druid7.elementalFuryId).toBe('primalStrike');
    const potentDruid = valid(setElementalFury(content, druid7, 'potentSpellcastingDruid'));
    expect(potentDruid.elementalFuryId).toBe('potentSpellcastingDruid');

    // Lore Bard L6 Magical Discoveries
    let bard6 = valid(setSubclass(content, setLevel(content, newDraft(content, 'Hero', 'bard'), 6), 'lore'));
    expect(bard6.magicalDiscoveriesSpells).toHaveLength(2);
    const firstDisc = bard6.magicalDiscoveriesSpells?.[0];
    if (firstDisc) {
      bard6 = valid(toggleMagicalDiscovery(content, bard6, firstDisc));
      expect(bard6.magicalDiscoveriesSpells).toHaveLength(1);
      bard6 = valid(toggleMagicalDiscovery(content, bard6, 'counterspell'));
      expect(bard6.magicalDiscoveriesSpells).toContain('counterspell');
    }

    // Warlock L7: 6 invocations, Pact of the Chain prereq for investmentOfTheChainMaster, Pact of the Blade prereq for eldritchSmite
    let lock7 = valid(setLevel(content, newDraft(content, 'Hero', 'warlock'), 7));
    expect(lock7.invocationIds).toHaveLength(6);
    expect(levelOptions(content, lock7)?.spellSlots).toEqual([0, 0, 0, 2]);
    lock7 = valid(toggleInvocation(content, lock7, 'investmentOfTheChainMaster'));
    expect(lock7.invocationIds).toContain('investmentOfTheChainMaster');
    // Cannot swap out pactOfTheChain while investmentOfTheChainMaster is held
    expect(toggleInvocation(content, lock7, 'eldritchSpear', 'pactOfTheChain')).toBe(lock7);
  });

  it('keeps wizard preparations in sync with edits to the book and changes of level or class', () => {
    const wizL3 = newDraft(content, 'Archmage', 'wizard');
    const legacy = { ...wizL3 };
    delete legacy.preparedSpells;
    expect(reconcileTraining(content, legacy).preparedSpells).toEqual(wizL3.preparedSpells);
    const wizL8 = valid(setLevel(content, wizL3, 8));
    expect(wizL8.spells.length).toBe(levelOptions(content, wizL8)?.spellLimit);
    expect(wizL8.spells.some((id) => content.actions[id]?.spell?.level === 4)).toBe(true);
    expect(wizL8.spells).toContain('wallOfFire');
    expect(wizL8.spells).toContain('iceStorm');
    expect(wizL8.preparedSpells).toHaveLength(12);
    const opts = levelOptions(content, wizL8);
    if (!opts || !wizL3.preparedSpells) throw Error('Missing wizard preparation options');
    expect(wizL8.preparedSpells).toEqual(expect.arrayContaining([...wizL3.preparedSpells, 'wallOfFire', 'iceStorm']));
    const removed = valid(toggleSpell(wizL8, 'wallOfFire', opts));
    expect(removed.preparedSpells).not.toContain('wallOfFire');
    const restored = valid(toggleSpell(removed, 'wallOfFire', opts));
    expect(restored.spells).toContain('wallOfFire');
    expect(restored.preparedSpells).not.toContain('wallOfFire');
    expect(valid(setLevel(content, restored, 3)).preparedSpells).toEqual(wizL3.preparedSpells);
    expect(valid(setClass(content, restored, 'cleric')).preparedSpells).toBeUndefined();
  });

  it('routes errors for new L6–8 fields', () => {
    expect(tabOfField('extraFeats.6.asiBonuses')).toBe('class');
    expect(tabOfField('blessedStrikesId')).toBe('class');
    expect(tabOfField('elementalFuryId')).toBe('class');
    expect(tabOfField('secondFightingStyleId')).toBe('class');
    expect(tabOfField('magicalDiscoveriesSpells')).toBe('skills');
    expect(errorText(tEn, { field: 'extraFeats.8.featId', code: 'duplicateFeat' })).toContain('already chosen');
    expect(
      errorText(tEn, { field: 'invocationIds', code: 'required', params: { feature: 'pactOfTheChain' } }),
    ).toContain('Pact of the Chain');
  });

  it('opens L11–12 with valid presets, spell slots, Wizard spellbook cap and smart VI picks', () => {
    expect(MAX_PLAYABLE_LEVEL).toBe(20);
    const lock16 = setLevel(content, newDraft(content, 'Nyx', 'warlock'), 16);
    expect(lock16.mysticArcanum?.[8]).toBe('powerWordStun');
    expect(lock16.invocationIds).toHaveLength(9);
    expect(validateCharacterDraft(lock16, content).errors).toEqual([]);
    const down = setLevel(content, lock16, 14);
    expect(down.mysticArcanum?.[8]).toBeUndefined();
    expect(down.invocationIds).not.toContain('witchSight');
    expect(down.extraFeats?.[16]).toBeUndefined();
    const fighter16 = setLevel(content, newDraft(content, 'Blade', 'fighter'), 16);
    expect(fighter16.weaponMasteries).toHaveLength(6);
    expect(fighter16.extraFeats?.[16]?.featId).toBe('asi');
    expect(MAX_CHARACTER_LEVEL).toBe(20);
    expect(CREATOR_LEVELS).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    const fullCasters = new Set(['wizard', 'cleric', 'druid', 'bard', 'sorcerer']);
    const halfCasters = new Set(['paladin', 'ranger']);

    for (const level of [11, 12] as const) {
      for (const preset of ALL_BATTLE_PRESETS) {
        const d = archetypeDraft(preset.id, content, undefined, level);
        expect(validateCharacterDraft(d, content).errors, `${preset.id}@${level}`).toEqual([]);
        const t = buildCreatureTemplate(d, content);
        expect(t.classes?.[0]?.level).toBe(level);
        if (fullCasters.has(preset.classId)) {
          expect(t.resources?.spellSlot?.byLevelMax, `${preset.id}@${level}`).toEqual([4, 3, 3, 3, 2, 1]);
        } else if (halfCasters.has(preset.classId)) {
          expect(t.resources?.spellSlot?.byLevelMax, `${preset.id}@${level}`).toEqual([4, 3, 3]);
        } else if (preset.classId === 'warlock') {
          expect(t.resources?.spellSlot?.byLevelMax, `${preset.id}@${level}`).toEqual([0, 0, 0, 0, 3]);
          expect(t.mysticArcanum?.[6]).toBeDefined();
          if (t.mysticArcanum?.[6]) {
            expect(t.actions).toContain(t.mysticArcanum[6]);
            expect(d.spells).not.toContain(t.mysticArcanum[6]);
          }
          expect(t.features).toContain('mysticArcanum6');
        }
      }
    }

    const wiz12 = archetypeDraft('classWizard', content, undefined, 12);
    expect(validateCharacterDraft(wiz12, content).errors).toEqual([]);
    const wizOpts = levelOptions(content, wiz12);
    expect(wiz12.spells).toHaveLength(28);
    expect(wiz12.preparedSpells).toHaveLength(WIZARD_PREPARED[11]);
    const wizT = buildCreatureTemplate(wiz12, content);
    expect(wizT.spellbook).toHaveLength(28 + (wizOpts?.savantSpells.length ?? 0));
    expect(wizT.preparedSpells).toHaveLength(16);
    if (content.actions.chainLightning?.spell?.level === 6) {
      expect(wiz12.preparedSpells).toContain('chainLightning');
    }

    const bard12 = archetypeDraft('classBard', content, undefined, 12);
    expect(validateCharacterDraft(bard12, content).errors).toEqual([]);
    if (content.actions.massSuggestion?.spell?.level === 6) {
      expect(bard12.spells).toContain('massSuggestion');
    }

    const sorc12 = archetypeDraft('classSorcerer', content, undefined, 12);
    expect(validateCharacterDraft(sorc12, content).errors).toEqual([]);
    expect(sorc12.extraFeats?.[12]).toEqual({ featId: 'resilient', featAbility: 'wis' });
    expect(wiz12.extraFeats?.[12]).toEqual({ featId: 'resilient', featAbility: 'con' });

    const fighter12 = archetypeDraft('classFighter', content, undefined, 12);
    expect(validateCharacterDraft(fighter12, content).errors).toEqual([]);
    expect(fighter12.extraFeats?.[12]).toEqual({ featId: 'speedy', featAbility: 'con' });
  });

  it('validates Mystic Arcanum VI and Devouring Blade prerequisite chains in creator and storage', () => {
    const valid = (d: CharacterDraft) => {
      expect(validateCharacterDraft(d, content).errors).toEqual([]);
      return d;
    };

    const lock10 = valid(setLevel(content, newDraft(content, 'Warden', 'warlock'), 10));
    expect(lock10.mysticArcanum).toBeUndefined();
    expect(validateCharacterDraft({ ...lock10, mysticArcanum: { 6: 'circleOfDeath' } }, content).ok).toBe(false);

    let lock11 = valid(setLevel(content, lock10, 11));
    const arcanumOpts = levelOptions(content, lock11)?.arcanumChoices[0]?.options ?? [];
    expect(arcanumOpts.length).toBeGreaterThan(0);
    expect(arcanumOpts).toEqual(mysticArcanumOptions(content, 6));
    expect(lock11.mysticArcanum?.[6]).toBe(arcanumOpts[0]);

    const missingArcanum = { ...lock11 };
    delete missingArcanum.mysticArcanum;
    expect(validateCharacterDraft(missingArcanum, content).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'mysticArcanum', code: 'invalidSelection' })]),
    );
    expect(validateCharacterDraft({ ...lock11, mysticArcanum: { 6: 'fireball' } }, content).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'mysticArcanum', code: 'invalidSelection' })]),
    );

    const altArcanum = arcanumOpts.find((id) => id !== lock11.mysticArcanum?.[6]);
    if (altArcanum) {
      lock11 = valid(setMysticArcanum(content, lock11, 6, altArcanum));
      expect(lock11.mysticArcanum?.[6]).toBe(altArcanum);
      const t = buildCreatureTemplate(lock11, content);
      expect(t.mysticArcanum?.[6]).toBe(altArcanum);
      expect(t.actions).toContain(altArcanum);
      expect(computeCharacterPreview(lock11, content).mysticArcanum?.[6]).toBe(altArcanum);
    }

    expect(valid(setLevel(content, lock11, 10)).mysticArcanum).toBeUndefined();
    expect(valid(setClass(content, lock11, 'fighter')).mysticArcanum).toBeUndefined();

    // Default L12 Warlock lacks thirstingBlade, so devouringBlade must be rejected.
    const lock12Default = valid(setLevel(content, lock11, 12));
    expect(lock12Default.invocationIds).toHaveLength(8);
    expect(INVOCATION_PREREQUISITE.devouringBlade).toBe('thirstingBlade');
    expect(toggleInvocation(content, lock12Default, 'devouringBlade')).toBe(lock12Default);
    const badIds = [...(lock12Default.invocationIds ?? []).slice(0, 7), 'devouringBlade'];
    expect(validateCharacterDraft({ ...lock12Default, invocationIds: badIds }, content).errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'invocationIds', code: 'required', params: { feature: 'thirstingBlade' } }),
      ]),
    );

    // Archetype L12 Warlock picks Pact of the Blade -> Thirsting Blade -> Devouring Blade and round-trips JSON.
    const archLock12 = valid(archetypeDraft('classWarlock', content, undefined, 12));
    expect(archLock12.invocationIds).toContain('pactOfTheBlade');
    expect(archLock12.invocationIds).toContain('thirstingBlade');
    expect(archLock12.invocationIds).toContain('devouringBlade');
    expect(toggleInvocation(content, archLock12, 'eldritchSpear', 'thirstingBlade')).toBe(archLock12);
    expect(toggleInvocation(content, archLock12, 'eldritchSpear', 'pactOfTheBlade')).toBe(archLock12);
    const downgraded = valid(setLevel(content, archLock12, 11));
    expect(downgraded.invocationIds).not.toContain('devouringBlade');

    const imported = importCharacterJson(exportCharacterJson(archLock12), content);
    expect(imported.level).toBe(12);
    expect(imported.mysticArcanum).toEqual(archLock12.mysticArcanum);
    expect(imported.invocationIds).toEqual(archLock12.invocationIds);
  });

  it('routes and localizes L11–12 UI keys in EN and RU', () => {
    expect(tabOfField('mysticArcanum')).toBe('skills');
    expect(errorText(tEn, { field: 'mysticArcanum', code: 'invalidSelection', params: { limit: 1 } })).toContain(
      'Mystic Arcanum',
    );
    expect(errorText(tRu, { field: 'mysticArcanum', code: 'invalidSelection', params: { limit: 1 } })).toContain(
      'Мистический арканум',
    );
    expect(
      errorText(tEn, { field: 'invocationIds', code: 'required', params: { feature: 'thirstingBlade' } }),
    ).toContain('Thirsting Blade');
    expect(
      errorText(tRu, { field: 'invocationIds', code: 'required', params: { feature: 'thirstingBlade' } }),
    ).toContain('Жаждущий клинок');

    for (const key of [
      'ui.creator.err.thirstingBlade',
      'ui.creator.field.mysticArcanum',
      'ui.creator.keepThirsting',
      'ui.creator.mysticArcanumCircle',
      'ui.creator.mysticArcanumHint',
      'ui.levelUp.invocation',
      'ui.levelUp.mysticArcanum',
    ]) {
      expect(tEn(key), `en:${key}`).not.toBe(key);
      expect(tRu(key), `ru:${key}`).not.toBe(key);
    }
  });

  it('opens L13–14 with PB +5, Fighter 5 feats, Magical Secrets VII, half/third-caster slots and Mystic Arcanum VII', () => {
    const c14 = content;
    const fullCasters = new Set(['wizard', 'cleric', 'druid', 'bard', 'sorcerer']);
    const halfCasters = new Set(['paladin', 'ranger']);

    for (const level of [13, 14] as const) {
      for (const preset of ALL_BATTLE_PRESETS) {
        const d = archetypeDraft(preset.id, c14, undefined, level);
        expect(validateCharacterDraft(d, c14).errors, `${preset.id}@${level}`).toEqual([]);
        const t = buildCreatureTemplate(d, c14);
        const preview = computeCharacterPreview(d, c14);
        expect(t.classes?.[0]?.level).toBe(level);
        expect(preview.proficiencyBonus, `pb:${preset.id}@${level}`).toBe(5);
        if (fullCasters.has(preset.classId)) {
          expect(t.resources?.spellSlot?.byLevelMax, `${preset.id}@${level}`).toEqual([4, 3, 3, 3, 2, 1, 1]);
        } else if (halfCasters.has(preset.classId)) {
          expect(t.resources?.spellSlot?.byLevelMax, `${preset.id}@${level}`).toEqual([4, 3, 3, 1]);
        } else if (preset.classId === 'warlock') {
          expect(t.resources?.spellSlot?.byLevelMax, `${preset.id}@${level}`).toEqual([0, 0, 0, 0, 3]);
          expect(t.mysticArcanum?.[6]).toBeDefined();
          expect(t.mysticArcanum?.[7]).toBeDefined();
          if (t.mysticArcanum?.[7]) {
            expect(t.actions).toContain(t.mysticArcanum[7]);
            expect(d.spells).not.toContain(t.mysticArcanum[7]);
          }
          expect(t.features).toContain('mysticArcanum6');
          expect(t.features).toContain('mysticArcanum7');
        }
      }
    }

    // Fighter L14 gets 5 feat slots: [4, 6, 8, 12, 14], keeps L12 speedy, and drops L14 when downgraded.
    const f14 = archetypeDraft('classFighter', c14, undefined, 14);
    expect(validateCharacterDraft(f14, c14).errors).toEqual([]);
    expect(levelOptions(c14, f14)?.featLevels).toEqual([4, 6, 8, 12, 14]);
    expect(f14.extraFeats?.[6]).toBeDefined();
    expect(f14.extraFeats?.[8]).toBeDefined();
    expect(f14.extraFeats?.[12]).toEqual({ featId: 'speedy', featAbility: 'con' });
    expect(f14.extraFeats?.[14]?.featId).toBeDefined();
    const f13 = setLevel(c14, f14, 13);
    expect(validateCharacterDraft(f13, c14).errors).toEqual([]);
    expect(levelOptions(c14, f13)?.featLevels).toEqual([4, 6, 8, 12]);
    expect(f13.extraFeats?.[14]).toBeUndefined();

    // Eldritch Knight & Arcane Trickster gain circle-III slots at L13–14.
    const ek13 = setSubclass(c14, setLevel(c14, newDraft(c14, 'Knight', 'fighter'), 13), 'eldritchKnight');
    expect(validateCharacterDraft(ek13, c14).errors).toEqual([]);
    expect(computeCharacterPreview(ek13, c14).spellSlots).toEqual([4, 3, 2]);
    const at14 = setSubclass(c14, setLevel(c14, newDraft(c14, 'Trickster', 'rogue'), 14), 'arcaneTrickster');
    expect(validateCharacterDraft(at14, c14).errors).toEqual([]);
    expect(computeCharacterPreview(at14, c14).spellSlots).toEqual([4, 3, 2]);

    // Wizard prepared caps match D&D 2024: 17 at L13, 18 at L14.
    expect(archetypeDraft('classWizard', c14, undefined, 13).preparedSpells).toHaveLength(WIZARD_PREPARED[12]);
    expect(archetypeDraft('classWizard', c14, undefined, 14).preparedSpells).toHaveLength(WIZARD_PREPARED[13]);

    // Bard L13+ Magical Secrets exposes cleric/druid/wizard circle-VII spells.
    const bard13 = archetypeDraft('classBard', c14, undefined, 13);
    const bardOpts = levelOptions(c14, bard13);
    expect(bardOpts?.features).toContain('magicalSecrets');
    expect(bardOpts?.spells).toContain('conjureCelestial');
    expect(bardOpts?.spells).toContain('delayedBlastFireball');

    // Warlock Mystic Arcanum VII selection, validation, downgrade, class reset and JSON round-trip.
    let lock13 = setLevel(c14, newDraft(c14, 'Azrael', 'warlock'), 13);
    expect(validateCharacterDraft(lock13, c14).errors).toEqual([]);
    const arcanum7Opts = levelOptions(c14, lock13)?.arcanumChoices.find((c) => c.circle === 7)?.options ?? [];
    expect(arcanum7Opts).toEqual(mysticArcanumOptions(c14, 7));
    expect(arcanum7Opts[0]).toBe('fingerOfDeath');
    expect(lock13.mysticArcanum?.[7]).toBe('fingerOfDeath');

    const missing7 = { ...lock13, mysticArcanum: { 6: lock13.mysticArcanum?.[6] } };
    expect(validateCharacterDraft(missing7, c14).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'mysticArcanum', code: 'invalidSelection' })]),
    );
    expect(
      validateCharacterDraft({ ...lock13, mysticArcanum: { ...lock13.mysticArcanum, 7: 'circleOfDeath' } }, c14).errors,
    ).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'mysticArcanum', code: 'invalidSelection' })]));

    const alt7 = arcanum7Opts.find((id) => id !== lock13.mysticArcanum?.[7]);
    expect(alt7).toBeDefined();
    if (alt7) {
      lock13 = setMysticArcanum(c14, lock13, 7, alt7);
      expect(validateCharacterDraft(lock13, c14).errors).toEqual([]);
      expect(lock13.mysticArcanum?.[7]).toBe(alt7);
      expect(computeCharacterPreview(lock13, c14).mysticArcanum?.[7]).toBe(alt7);
    }

    const imported = importCharacterJson(exportCharacterJson(lock13), c14);
    expect(imported.level).toBe(13);
    expect(imported.mysticArcanum).toEqual(lock13.mysticArcanum);

    const downgraded12 = setLevel(c14, lock13, 12);
    expect(downgraded12.mysticArcanum?.[6]).toBe(lock13.mysticArcanum?.[6]);
    expect(downgraded12.mysticArcanum?.[7]).toBeUndefined();
    expect(setClass(c14, lock13, 'fighter').mysticArcanum).toBeUndefined();

    // RU+EN localization keys for Mystic Arcanum VII feature & resource.
    for (const key of [
      'content.core-srd521.feature.mysticArcanum7.name',
      'content.core-srd521.feature.mysticArcanum7.desc',
      'content.core-srd521.resource.mysticArcanum7.name',
      'content.core-srd521.resource.mysticArcanum7.desc',
    ]) {
      expect(tEn(key), `en:${key}`).not.toBe(key);
      expect(tRu(key), `ru:${key}`).not.toBe(key);
    }
  });
});
