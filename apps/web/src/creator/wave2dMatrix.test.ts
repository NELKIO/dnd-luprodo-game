import {
  ALL_BATTLE_PRESETS,
  buildCreatureTemplate,
  type CharacterDraft,
  computeCharacterPreview,
  exportCharacterJson,
  importCharacterJson,
  MAX_CHARACTER_LEVEL,
  MAX_PLAYABLE_LEVEL,
  validateCharacterDraft,
} from '@luprodo/game';
import { INVOCATION_PREREQUISITE, mysticArcanumOptions } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { appContent } from '../content';
import { archetypeDraft, levelOptions, newDraft, setLevel, setMysticArcanum, setSubclass } from './draftOps';

const FULL_CASTERS = new Set(['wizard', 'cleric', 'druid', 'bard', 'sorcerer']);
const HALF_CASTERS = new Set(['paladin', 'ranger']);
const THIRD_CASTER_SUBS = new Set(['eldritchKnight', 'arcaneTrickster']);

const FULL_SLOTS: readonly (readonly number[])[] = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

const HALF_SLOTS: readonly (readonly number[])[] = [
  [],
  [2],
  [2],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2],
];

const PACT_SLOTS: readonly (readonly number[])[] = [
  [],
  [1],
  [2],
  [0, 2],
  [0, 2],
  [0, 0, 2],
  [0, 0, 2],
  [0, 0, 0, 2],
  [0, 0, 0, 2],
  [0, 0, 0, 0, 2],
  [0, 0, 0, 0, 2],
  [0, 0, 0, 0, 3],
  [0, 0, 0, 0, 3],
  [0, 0, 0, 0, 3],
  [0, 0, 0, 0, 3],
  [0, 0, 0, 0, 3],
  [0, 0, 0, 0, 3],
  [0, 0, 0, 0, 4],
  [0, 0, 0, 0, 4],
  [0, 0, 0, 0, 4],
  [0, 0, 0, 0, 4],
];

const ROLLBACK_LEVELS = [19, 18, 16, 12, 8, 1] as const;
const THIRD_SLOTS: readonly (readonly number[])[] = [
  [],
  [],
  [],
  [2],
  [3],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
];

function expectedSlots(classId: string, subclassId: string | undefined, level: number): readonly number[] {
  if (FULL_CASTERS.has(classId)) return FULL_SLOTS[level] ?? [];
  if (HALF_CASTERS.has(classId)) return HALF_SLOTS[level] ?? [];
  if (classId === 'warlock') return PACT_SLOTS[level] ?? [];
  if (subclassId && THIRD_CASTER_SUBS.has(subclassId)) return THIRD_SLOTS[level] ?? [];
  return [];
}

function expectedArcanumCircles(classId: string, level: number): (6 | 7 | 8 | 9)[] {
  if (classId !== 'warlock') return [];
  const circles: (6 | 7 | 8 | 9)[] = [];
  if (level >= 11) circles.push(6);
  if (level >= 13) circles.push(7);
  if (level >= 15) circles.push(8);
  if (level >= 17) circles.push(9);
  return circles;
}

function expectedPb(level: number): number {
  return Math.floor((level - 1) / 4) + 2;
}

describe('wave 2D creator matrix', () => {
  const content = appContent();

  function checkDraft(d: CharacterDraft, label: string, expectedSubId: string | undefined, failures: string[]) {
    const cls = content.classes[d.classId];
    if (!cls) {
      failures.push(`${label}: missing class ${d.classId}`);
      return;
    }
    const validation = validateCharacterDraft(d, content);
    if (validation.errors.length > 0) {
      failures.push(`${label}: validation errors ${JSON.stringify(validation.errors)}`);
      return;
    }

    const opts = levelOptions(content, d);
    if (!opts) {
      failures.push(`${label}: levelOptions returned null`);
      return;
    }

    let tpl: ReturnType<typeof buildCreatureTemplate>;
    let preview: ReturnType<typeof computeCharacterPreview>;
    try {
      tpl = buildCreatureTemplate(d, content);
      preview = computeCharacterPreview(d, content);
    } catch (err) {
      failures.push(`${label}: build/preview threw ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    if (tpl.classes?.[0]?.classId !== d.classId) {
      failures.push(`${label}: template classId=${tpl.classes?.[0]?.classId} expected ${d.classId}`);
    }
    if (tpl.classes?.[0]?.level !== d.level) {
      failures.push(`${label}: template level=${tpl.classes?.[0]?.level} expected ${d.level}`);
    }
    const wantSub = d.level >= cls.subclassLevel ? expectedSubId : undefined;
    if (d.subclassId !== wantSub) {
      failures.push(`${label}: draft subclassId=${d.subclassId} expected ${wantSub}`);
    }
    if (tpl.classes?.[0]?.subclassId !== wantSub) {
      failures.push(`${label}: template subclassId=${tpl.classes?.[0]?.subclassId} expected ${wantSub}`);
    }
    if (tpl.hp.max <= 0 || !Number.isFinite(tpl.hp.max)) {
      failures.push(`${label}: invalid template hp.max=${tpl.hp.max}`);
    }
    if (preview.proficiencyBonus !== expectedPb(d.level)) {
      failures.push(`${label}: pb=${preview.proficiencyBonus} expected ${expectedPb(d.level)}`);
    }
    if (preview.maxHp <= 0 || !Number.isFinite(preview.maxHp)) {
      failures.push(`${label}: invalid preview maxHp=${preview.maxHp}`);
    }
    if (preview.ac < 10 || !Number.isFinite(preview.ac)) {
      failures.push(`${label}: invalid preview ac=${preview.ac}`);
    }

    const wantSlots = expectedSlots(d.classId, wantSub, d.level);
    const gotPreviewSlots = preview.spellSlots ?? [];
    const gotTplSlots = tpl.resources?.spellSlot?.byLevelMax ?? [];
    if (JSON.stringify(gotPreviewSlots) !== JSON.stringify(wantSlots)) {
      failures.push(
        `${label}: preview spellSlots=${JSON.stringify(gotPreviewSlots)} expected ${JSON.stringify(wantSlots)}`,
      );
    }
    if (JSON.stringify(gotTplSlots) !== JSON.stringify(wantSlots)) {
      failures.push(
        `${label}: template spellSlots=${JSON.stringify(gotTplSlots)} expected ${JSON.stringify(wantSlots)}`,
      );
    }

    // Check option caps and no stale higher-level selections.
    if (d.cantrips.length > opts.cantripLimit) {
      failures.push(`${label}: cantrips=${d.cantrips.length} > limit=${opts.cantripLimit}`);
    }
    if (d.spells.length > opts.spellLimit) {
      failures.push(`${label}: spells=${d.spells.length} > limit=${opts.spellLimit}`);
    }
    if (d.preparedSpells && d.preparedSpells.length > opts.preparedSpellLimit) {
      failures.push(`${label}: preparedSpells=${d.preparedSpells.length} > limit=${opts.preparedSpellLimit}`);
    }
    if (d.invocationIds) {
      if (d.invocationIds.length > opts.invocationLimit) {
        failures.push(`${label}: invocations=${d.invocationIds.length} > limit=${opts.invocationLimit}`);
      }
      for (const inv of d.invocationIds) {
        const prereq = INVOCATION_PREREQUISITE[inv];
        if (prereq && !d.invocationIds.includes(prereq)) {
          failures.push(`${label}: invocation ${inv} missing prereq ${prereq}`);
        }
      }
    } else if (opts.invocationLimit > 0) {
      failures.push(`${label}: missing invocationIds when limit=${opts.invocationLimit}`);
    }
    if (d.metamagicIds && d.metamagicIds.length > opts.metamagicLimit) {
      failures.push(`${label}: metamagic=${d.metamagicIds.length} > limit=${opts.metamagicLimit}`);
    }
    if (d.maneuverIds && d.maneuverIds.length > opts.maneuverLimit) {
      failures.push(`${label}: maneuvers=${d.maneuverIds.length} > limit=${opts.maneuverLimit}`);
    }
    if (d.expertiseSkills && d.expertiseSkills.length > opts.expertiseLimit) {
      failures.push(`${label}: expertise=${d.expertiseSkills.length} > limit=${opts.expertiseLimit}`);
    }
    if (d.extraFeats) {
      for (const key of Object.keys(d.extraFeats)) {
        const slotLv = Number(key);
        if (slotLv > d.level || !opts.featLevels.includes(slotLv)) {
          failures.push(`${label}: stale extraFeats[${key}] not in featLevels=${JSON.stringify(opts.featLevels)}`);
        }
      }
    }
    if (!opts.featLevels.includes(4) && d.featId !== undefined) {
      failures.push(`${label}: stale L4 featId=${d.featId} at L${d.level}`);
    }

    if (
      Boolean(d.spellMastery) !== (d.classId === 'wizard' && d.level >= 18) ||
      JSON.stringify(tpl.spellMastery) !== JSON.stringify(d.spellMastery)
    )
      failures.push(`${label}: invalid Spell Mastery`);
    if (
      Boolean(d.signatureSpells) !== (d.level === 20 && d.classId === 'wizard') ||
      JSON.stringify(tpl.signatureSpells) !== JSON.stringify(d.signatureSpells)
    )
      failures.push(`${label}: invalid signatures`);
    if (d.level >= 19 && !d.extraFeats?.[19]) failures.push(`${label}: missing L19 choice`);
    const wantArcana = expectedArcanumCircles(d.classId, d.level);
    if (wantArcana.length === 0) {
      if (d.mysticArcanum !== undefined) {
        failures.push(`${label}: unexpected draft mysticArcanum=${JSON.stringify(d.mysticArcanum)}`);
      }
      if (tpl.mysticArcanum !== undefined) {
        failures.push(`${label}: unexpected template mysticArcanum=${JSON.stringify(tpl.mysticArcanum)}`);
      }
    } else {
      const gotCircles = Object.keys(d.mysticArcanum ?? {})
        .map(Number)
        .sort((a, b) => a - b);
      if (JSON.stringify(gotCircles) !== JSON.stringify(wantArcana)) {
        failures.push(
          `${label}: mysticArcanum circles=${JSON.stringify(gotCircles)} expected ${JSON.stringify(wantArcana)}`,
        );
      }
      for (const circle of wantArcana) {
        const pick = d.mysticArcanum?.[circle];
        const validOpts = mysticArcanumOptions(content, circle);
        if (!pick || !validOpts.includes(pick)) {
          failures.push(`${label}: mysticArcanum[${circle}]=${pick} invalid`);
          continue;
        }
        if (tpl.mysticArcanum?.[circle] !== pick) {
          failures.push(`${label}: template mysticArcanum[${circle}]=${tpl.mysticArcanum?.[circle]} expected ${pick}`);
        }
        if (!tpl.actions?.includes(pick)) {
          failures.push(`${label}: template actions missing mysticArcanum[${circle}]=${pick}`);
        }
        if (d.spells.includes(pick)) {
          failures.push(`${label}: mysticArcanum[${circle}]=${pick} leaked into draft.spells`);
        }
        const featId = `mysticArcanum${circle}`;
        if (!tpl.features?.includes(featId)) {
          failures.push(`${label}: template features missing ${featId}`);
        }
      }
    }
  }

  it('builds all 49 subclasses across L1..20, round-trips L20 JSON, and rolls back L20→19→18→16→12→8→1 cleanly', () => {
    expect(MAX_PLAYABLE_LEVEL).toBe(20);
    expect(MAX_CHARACTER_LEVEL).toBe(20);

    const subclasses = Object.values(content.subclasses).sort((a, b) =>
      a.classId === b.classId ? a.id.localeCompare(b.id) : a.classId.localeCompare(b.classId),
    );
    expect(subclasses).toHaveLength(49);

    const failures: string[] = [];

    for (const sub of subclasses) {
      const cls = content.classes[sub.classId];
      if (!cls) {
        failures.push(`${sub.id}: missing parent class ${sub.classId}`);
        continue;
      }

      // Incremental progression L1 -> L20
      let d = setLevel(content, newDraft(content, `M_${sub.id}`, sub.classId), 1);
      checkDraft(d, `${sub.classId}/${sub.id}@1`, sub.id, failures);

      for (let lv = 2; lv <= 20; lv++) {
        d = setLevel(content, d, lv);
        if (lv === cls.subclassLevel) {
          d = setSubclass(content, d, sub.id);
        }
        checkDraft(d, `${sub.classId}/${sub.id}@${lv}`, sub.id, failures);
      }

      // L20 JSON export/import round-trip
      try {
        const imported = importCharacterJson(exportCharacterJson(d), content);
        if (imported.level !== 20 || imported.classId !== sub.classId || imported.subclassId !== sub.id) {
          failures.push(`${sub.classId}/${sub.id}@20 json: mismatch class/sub/level`);
        }
        if (JSON.stringify(imported.mysticArcanum) !== JSON.stringify(d.mysticArcanum)) {
          failures.push(`${sub.classId}/${sub.id}@20 json: mysticArcanum mismatch`);
        }
        if (JSON.stringify(imported.extraFeats) !== JSON.stringify(d.extraFeats)) {
          failures.push(`${sub.classId}/${sub.id}@20 json: extraFeats mismatch`);
        }
        checkDraft(imported, `${sub.classId}/${sub.id}@20:json`, sub.id, failures);
      } catch (err) {
        failures.push(`${sub.classId}/${sub.id}@20 json: threw ${err instanceof Error ? err.message : String(err)}`);
      }

      // Rollback through the previous cap.
      let rb = d;
      for (const targetLv of ROLLBACK_LEVELS) {
        rb = setLevel(content, rb, targetLv);
        checkDraft(rb, `${sub.classId}/${sub.id}:rb@${targetLv}`, sub.id, failures);
      }
      if (rb.extraFeats !== undefined) {
        failures.push(`${sub.classId}/${sub.id}:rb@1 still has extraFeats=${JSON.stringify(rb.extraFeats)}`);
      }
      if (rb.mysticArcanum !== undefined) {
        failures.push(`${sub.classId}/${sub.id}:rb@1 still has mysticArcanum=${JSON.stringify(rb.mysticArcanum)}`);
      }
      if (cls.subclassLevel > 1 && rb.subclassId !== undefined) {
        failures.push(`${sub.classId}/${sub.id}:rb@1 still has subclassId=${rb.subclassId}`);
      }
    }

    expect(failures, failures.join('\n')).toEqual([]);
  }, 20000);

  it('handles direct L1→20→19→18→16→12→8→1 jumps for all 49 subclasses without stale fields', () => {
    const subclasses = Object.values(content.subclasses).sort((a, b) => a.id.localeCompare(b.id));
    expect(subclasses).toHaveLength(49);
    const failures: string[] = [];

    for (const sub of subclasses) {
      let d = setLevel(content, newDraft(content, `J_${sub.id}`, sub.classId), 1);
      d = setLevel(content, d, 20);
      d = setSubclass(content, d, sub.id);
      checkDraft(d, `jump:${sub.classId}/${sub.id}@20`, sub.id, failures);
      for (const targetLv of ROLLBACK_LEVELS) {
        d = setLevel(content, d, targetLv);
        checkDraft(d, `jump:${sub.classId}/${sub.id}->${targetLv}`, sub.id, failures);
      }
    }

    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('builds all 20 battle presets at every level 1..20 and round-trips L20 JSON', () => {
    expect(ALL_BATTLE_PRESETS).toHaveLength(20);
    const failures: string[] = [];

    for (const preset of ALL_BATTLE_PRESETS) {
      for (let lv = 1; lv <= 20; lv++) {
        const d = archetypeDraft(preset.id, content, undefined, lv);
        const cls = content.classes[preset.classId];
        const expectedSub = cls && lv >= cls.subclassLevel ? d.subclassId : undefined;
        checkDraft(d, `preset:${preset.id}@${lv}`, expectedSub, failures);

        if (lv === 20) {
          try {
            const imported = importCharacterJson(exportCharacterJson(d), content);
            checkDraft(imported, `preset:${preset.id}@20:json`, expectedSub, failures);
          } catch (err) {
            failures.push(`preset:${preset.id}@20:json threw ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('switches Arcanum IX without changing the pact pool or lower circles', () => {
    const lock = setLevel(content, newDraft(content, 'Veyr', 'warlock'), 17);
    expect(lock.mysticArcanum?.[9]).toBe('powerWordKill');
    const next = setMysticArcanum(content, lock, 9, 'psychicScream');
    expect(validateCharacterDraft(next, content).errors).toEqual([]);
    const template = buildCreatureTemplate(next, content);
    expect(template.mysticArcanum?.[9]).toBe('psychicScream');
    expect(template.actions).toContain('psychicScream');
    expect(template.resources?.spellSlot?.byLevelMax).toEqual([0, 0, 0, 0, 4]);
    const back = setLevel(content, next, 16);
    expect(back.mysticArcanum?.[9]).toBeUndefined();
    expect(validateCharacterDraft({ ...back, mysticArcanum: next.mysticArcanum }, content).ok).toBe(false);
    expect(validateCharacterDraft({ ...next, mysticArcanum: back.mysticArcanum }, content).ok).toBe(false);
  });

  it('validates Warlock Mystic Arcanum VIII lifecycle, switching, rejection and downgrade', () => {
    const lock14 = setLevel(content, newDraft(content, 'Veyr', 'warlock'), 14);
    expect(validateCharacterDraft(lock14, content).errors).toEqual([]);
    expect(lock14.mysticArcanum?.[6]).toBeDefined();
    expect(lock14.mysticArcanum?.[7]).toBeDefined();
    expect(lock14.mysticArcanum?.[8]).toBeUndefined();
    expect(
      validateCharacterDraft(
        { ...lock14, mysticArcanum: { ...lock14.mysticArcanum, 8: mysticArcanumOptions(content, 8)[0] } },
        content,
      ).ok,
    ).toBe(false);

    let lock15 = setLevel(content, lock14, 15);
    expect(validateCharacterDraft(lock15, content).errors).toEqual([]);
    const opts8 = levelOptions(content, lock15)?.arcanumChoices.find((c) => c.circle === 8)?.options ?? [];
    expect(opts8.length).toBeGreaterThan(0);
    expect(opts8).toEqual(mysticArcanumOptions(content, 8));
    expect(lock15.mysticArcanum?.[8]).toBe(opts8[0]);

    const missing8 = {
      ...lock15,
      mysticArcanum: { 6: lock15.mysticArcanum?.[6], 7: lock15.mysticArcanum?.[7] },
    };
    expect(validateCharacterDraft(missing8, content).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'mysticArcanum', code: 'invalidSelection' })]),
    );
    expect(
      validateCharacterDraft({ ...lock15, mysticArcanum: { ...lock15.mysticArcanum, 8: 'circleOfDeath' } }, content)
        .errors,
    ).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'mysticArcanum', code: 'invalidSelection' })]));

    const alt8 = opts8.find((id) => id !== lock15.mysticArcanum?.[8]);
    expect(alt8).toBeDefined();
    if (alt8) {
      lock15 = setMysticArcanum(content, lock15, 8, alt8);
      expect(validateCharacterDraft(lock15, content).errors).toEqual([]);
      const lock16 = setLevel(content, lock15, 16);
      expect(validateCharacterDraft(lock16, content).errors).toEqual([]);
      expect(lock16.mysticArcanum?.[8]).toBe(alt8);
      const tpl = buildCreatureTemplate(lock16, content);
      expect(tpl.mysticArcanum?.[8]).toBe(alt8);
      expect(tpl.actions).toContain(alt8);
      expect(computeCharacterPreview(lock16, content).mysticArcanum?.[8]).toBe(alt8);

      const back14 = setLevel(content, lock16, 14);
      expect(back14.mysticArcanum?.[6]).toBe(lock16.mysticArcanum?.[6]);
      expect(back14.mysticArcanum?.[7]).toBe(lock16.mysticArcanum?.[7]);
      expect(back14.mysticArcanum?.[8]).toBeUndefined();
      const back12 = setLevel(content, lock16, 12);
      expect(back12.mysticArcanum?.[6]).toBe(lock16.mysticArcanum?.[6]);
      expect(back12.mysticArcanum?.[7]).toBeUndefined();
      expect(back12.mysticArcanum?.[8]).toBeUndefined();
      expect(setLevel(content, lock16, 8).mysticArcanum).toBeUndefined();
      expect(setLevel(content, lock16, 1).mysticArcanum).toBeUndefined();
    }
  });
});
