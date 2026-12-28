import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { describe, expect, it } from 'vitest';
import {
  ALL_BATTLE_PRESETS,
  autoLevelUpDraft,
  computeCharacterPreview,
  createArchetypeDraft,
  evaluateDraftBuild,
  levelOptions,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  validateCharacterDraft,
} from '../src';

const content = loadBundle(STAGE0_PACKS);
const presets = [...PRESET_ACADEMY_HEROES, ...PRESET_CLASS_ARCHETYPES];

describe('preset progression and instant level-up', () => {
  it('builds every preset at every playable level with legal choices', () => {
    expect(ALL_BATTLE_PRESETS).toHaveLength(20);
    for (const preset of presets) {
      for (let level = 1; level <= 20; level++) {
        const draft = createArchetypeDraft(preset.id, content, { level });
        expect(validateCharacterDraft(draft, content), `${preset.id}@${level}`).toEqual({ ok: true, errors: [] });
        const cls = content.classes[draft.classId];
        if (!cls) throw Error(`Missing class ${draft.classId}`);
        const options = levelOptions(content, cls, level, draft);
        expect(draft.cantrips.length, `${preset.id}@${level} cantrips`).toBe(options.cantripLimit);
        expect(draft.spells.length, `${preset.id}@${level} spells`).toBe(options.spellLimit);
        if (options.preparedSpellLimit)
          expect(draft.preparedSpells?.length, `${preset.id}@${level} prepared`).toBe(options.preparedSpellLimit);
        expect(
          draft.spells.every((id) => options.spells.includes(id)),
          `${preset.id}@${level} legal spells`,
        ).toBe(true);
        expect(
          draft.cantrips.every((id) => options.cantrips.includes(id)),
          `${preset.id}@${level} legal cantrips`,
        ).toBe(true);
        const preview = computeCharacterPreview(draft, content);
        if (level >= 17) {
          expect(preview.proficiencyBonus).toBe(6);
          if (cls.spellcasting?.progression === 'full' || cls.id === 'warlock') {
            expect(
              preview.actions.some((id) => content.actions[id]?.spell?.level === 9),
              `${preset.id}@${level} circle IX`,
            ).toBe(true);
          }
          if (cls.id === 'wizard' && level >= 18) {
            expect(Object.keys(draft.spellMastery ?? {})).toEqual(['1', '2']);
            for (const id of Object.values(draft.spellMastery ?? {})) {
              expect(preview.actions).toContain(id);
              expect(draft.preparedSpells).not.toContain(id);
            }
          }
        }
        const main = cls.primary[0] ?? 'str';
        expect(preview.abilities[main], `${preset.id}@${level} primary`).toBeGreaterThanOrEqual(
          level >= 8 ? 20 : level >= 4 ? 18 : 16,
        );
        expect(preview.abilities.con, `${preset.id}@${level} con`).toBeGreaterThanOrEqual(14);
        if (level >= 11 && draft.equipment.body)
          expect(
            content.items[draft.equipment.body]?.armor?.base,
            `${preset.id}@${level} armor`,
          ).toBeGreaterThanOrEqual(12);
      }
    }
  });

  it('round-trips every preset L1→20→16→1 without stale choices', () => {
    for (const preset of presets) {
      let d = createArchetypeDraft(preset.id, content, { level: 1 });
      for (const level of [20, 16, 1]) {
        const result = autoLevelUpDraft(content, d, level);
        d = result.draft;
        expect(d.level).toBe(level);
        expect(validateCharacterDraft(d, content).errors, `${preset.id}@${level}`).toEqual([]);
        if (level === 20 && preset.classId === 'wizard') {
          expect(result.summary.addedSpellMastery).toHaveLength(2);
          expect(result.summary.addedSignatureSpells).toHaveLength(2);
        }
        if (level === 20 && preset.classId === 'warlock')
          expect(result.summary.addedArcanum.map((a) => a.circle)).toEqual([6, 7, 8, 9]);
        if (level < 18) {
          expect(d.spellMastery).toBeUndefined();
          expect(d.signatureSpells).toBeUndefined();
          expect(d.extraFeats?.[19]).toBeUndefined();
          expect(d.boonExpertise).toBeUndefined();
          expect(d.energyResistances).toBeUndefined();
          expect(d.mysticArcanum?.[9]).toBeUndefined();
        }
      }
    }
  });

  it('auto-fills class progression, preserves identity, and supports downgrades', () => {
    for (const preset of PRESET_CLASS_ARCHETYPES) {
      const levelOne = createArchetypeDraft(preset.id, content, { level: 1 });
      const levelFive = autoLevelUpDraft(content, levelOne, 5);
      expect(validateCharacterDraft(levelFive.draft, content), `${preset.id} 1 to 5`).toEqual({ ok: true, errors: [] });
      expect(levelFive.summary).toMatchObject({ fromLevel: 1, toLevel: 5 });
      expect(levelFive.summary.hpDelta).toBe(levelFive.summary.nextMaxHp - levelFive.summary.prevMaxHp);
      if (levelFive.summary.newSpellSlots.length > 0)
        expect(levelFive.summary.newSpellSlots.some((slot) => slot.next > slot.prev)).toBe(true);
      expect(levelFive.summary.newFeatures.length).toBeGreaterThan(0);

      const levelSixteen = autoLevelUpDraft(content, levelOne, 16, { upgradeEquipment: true });
      expect(validateCharacterDraft(levelSixteen.draft, content), `${preset.id} 1 to 16`).toEqual({
        ok: true,
        errors: [],
      });
      expect(levelSixteen.draft.name).toBe(levelOne.name);
      expect(levelSixteen.draft.appearance).toEqual(levelOne.appearance);
      expect(levelSixteen.summary.toLevel).toBe(16);
      if (levelOne.equipment.body && levelSixteen.draft.equipment.body)
        expect(levelSixteen.summary.upgradedEquipment.some((item) => item.slot === 'body')).toBe(true);

      const levelThree = createArchetypeDraft(preset.id, content, { level: 3 });
      const customized = {
        ...levelThree,
        name: 'Chosen Hero',
        appearance: { ...levelThree.appearance, hairColor: '#57352c' },
      };
      const levelTwelve = autoLevelUpDraft(content, customized, 12);
      expect(validateCharacterDraft(levelTwelve.draft, content), `${preset.id} 3 to 12`).toEqual({
        ok: true,
        errors: [],
      });
      expect(levelTwelve.draft.name).toBe('Chosen Hero');
      expect(levelTwelve.draft.appearance.hairColor).toBe('#57352c');

      const lowered = autoLevelUpDraft(content, levelTwelve.draft, 5);
      expect(validateCharacterDraft(lowered.draft, content), `${preset.id} 12 to 5`).toEqual({ ok: true, errors: [] });
      expect(lowered.draft.level).toBe(5);
    }
  });

  it('reports manual choice slots and evaluates tactical build advice', () => {
    const source = createArchetypeDraft('classWizard', content, { level: 1 });
    const manual = autoLevelUpDraft(content, source, 12, { autoFillChoices: false });
    expect(validateCharacterDraft(manual.draft, content), 'manual draft remains legal').toEqual({
      warnings: [{ field: 'subclassId', code: 'required' }],
      ok: true,
      errors: [],
    });
    expect(manual.summary.pendingChoices.some((choice) => choice.kind === 'feat' && choice.level === 4)).toBe(true);
    expect(manual.summary.pendingChoices.some((choice) => choice.kind === 'spells')).toBe(true);
    expect(manual.summary.pendingChoices.every((choice) => choice.count > 0)).toBe(true);

    const analysis = evaluateDraftBuild(content, createArchetypeDraft('classWarlock', content, { level: 12 }));
    expect(['str', 'dex', 'con', 'int', 'wis', 'cha']).toContain(analysis.primary);
    expect(analysis.strengths.length + analysis.synergies.length + analysis.warnings.length).toBeGreaterThan(0);
    expect(analysis.synergies.some((hint) => hint.code === 'blast')).toBe(true);
  });
});
