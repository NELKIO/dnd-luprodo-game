import {
  ALL_BATTLE_PRESETS,
  CLOAK_STYLES,
  computeCharacterPreview,
  EYE_COLORS,
  FACE_MARKS,
  FACIAL_HAIR_STYLES,
  HAIR_STYLES,
  HEADGEAR_STYLES,
  inferOutfitStyle,
  isCharacterAppearance,
  PORTRAIT_IDS,
  randomizeAppearance,
  validateCharacterDraft,
} from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import { appContent, appT } from '../content';
import { spellCircle } from './CharacterCreator';
import {
  archetypeDraft,
  catalogOf,
  levelOptions,
  newDraft,
  previewAppearance,
  setAsi,
  setClass,
  setDivineOrder,
  setEquipment,
  setFeat,
  setFightingStyle,
  setLevel,
  setSpecies,
  suggestedPortrait,
} from './draftOps';

describe('character creator draftOps', () => {
  const content = appContent();
  const tRu = appT('ru');
  const tEn = appT('en');

  it('exposes all 6 playable D&D 2024 species with RU and EN names and trait descriptions', () => {
    const speciesIds = catalogOf(content).species.map((s) => s.id);
    expect(speciesIds).toEqual(['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'gnome']);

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

  it('unlocks six localized feats, applies Tough retroactively and cleans up on downgrade', () => {
    const low = newDraft(content, 'Hero', 'fighter');
    expect(setFeat(content, low, 'tough')).toBe(low);
    const d = setLevel(content, low, 4);
    const feats = levelOptions(content, d)?.feats ?? [];
    expect(feats).toEqual(['asi', 'tough', 'alert', 'warCaster', 'greatWeaponMaster', 'sharpshooter']);
    for (const id of feats) {
      const feature = content.features[id];
      if (!feature?.description) throw new Error(`Missing feat ${id}`);
      for (const t of [tRu, tEn]) {
        expect(t(feature.name)).not.toBe(feature.name);
        expect(t(feature.description)).not.toBe(feature.description);
      }
      expect(validateCharacterDraft(setFeat(content, d, id), content).ok).toBe(true);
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

    // Subclass-aware levelOptions delegates to levelsBySubclass when available.
    const subOpts = catalogOf(content).levelsBySubclass.bellWarden?.[5];
    if (subOpts) {
      expect(levelOptions(content, { classId: 'wizard', level: 5, subclassId: 'bellWarden' })).toBe(subOpts);
    }
    const classOpts = catalogOf(content).levelsByClass.wizard?.[5];
    expect(levelOptions(content, { classId: 'wizard', level: 5 })).toBe(classOpts);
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
});
