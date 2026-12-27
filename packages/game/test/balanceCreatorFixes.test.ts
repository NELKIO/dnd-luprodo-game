import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { ownActions } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  autoLevelUpDraft,
  buildCreatureTemplate,
  computeCharacterPreview,
  createDefaultDraft,
  exportCharacterJson,
  importCharacterJson,
  validateCharacterDraft,
} from '../src';
import { inspectTemplate } from '../src/creator/catalog';

const content = loadBundle(STAGE0_PACKS);
const dance = { mainHand: 'dagger', ranged: 'lightCrossbow' };
const valor = { body: 'chainShirt', mainHand: 'rapier', offHand: 'shield', ranged: 'lightCrossbow' };

describe('bard college starters', () => {
  it.each([3, 6, 14, 16])('uses unarmored defense and martial training at level %i', (level) => {
    for (const [subclassId, equipment] of Object.entries({ dance, valor })) {
      const d = createDefaultDraft('bard', content, { level, subclassId });
      expect(validateCharacterDraft(d, content).errors).toEqual([]);
      expect(d.equipment).toEqual(equipment);
      const { ac, mods } = computeCharacterPreview(d, content);
      expect(ac).toBe(subclassId === 'dance' ? 10 + mods.dex + mods.cha : 13 + Math.min(mods.dex, 2) + 2);
      if (level >= 14) expect(ac).toBeGreaterThanOrEqual(17);
    }
  });

  it.each(['dance', 'valor'])('unlocks %s at 2 → 3 and keeps the college through gear upgrades', (subclassId) => {
    const two = createDefaultDraft('bard', content, { level: 2, subclassId });
    expect(two.subclassId).toBeUndefined();
    expect(validateCharacterDraft(two, content).errors).toEqual([]);
    const { draft: three, summary } = autoLevelUpDraft(content, two, 3);
    expect(summary.addedSubclassId).toBe(subclassId);
    expect(two.equipment).toEqual({ ...dance, body: 'leatherArmor' });
    expect(three.equipment).toEqual(subclassId === 'dance' ? dance : valor);
    let next = three;
    for (const level of [6, 14, 16]) {
      next = autoLevelUpDraft(content, next, level, { upgradeEquipment: true }).draft;
      expect(next.subclassId).toBe(subclassId);
      expect(validateCharacterDraft(next, content).errors).toEqual([]);
      if (subclassId === 'dance') expect(next.equipment).toEqual(dance);
      else expect(next.equipment).toMatchObject({ mainHand: 'rapier', offHand: 'shield', ranged: 'lightCrossbow' });
    }
    expect(computeCharacterPreview(next, content).ac).toBeGreaterThanOrEqual(17);
  });

  it('respects armor explicitly equipped on an imported dancer, even with automatic upgrades', () => {
    const draft = createDefaultDraft('bard', content, { level: 3, subclassId: 'dance' });
    const equipment = { ...dance, body: 'leatherArmor' };
    const imported = importCharacterJson(exportCharacterJson({ ...draft, equipment }), content);
    expect(buildCreatureTemplate(imported, content).equipment).toEqual(equipment);
    expect(autoLevelUpDraft(content, imported, 16, { upgradeEquipment: true }).draft.equipment).toEqual(equipment);
  });

  it.each(['dance', 'valor'])('does not replace custom imported gear with the %s starter', (subclassId) => {
    const draft = createDefaultDraft('bard', content, { level: 2, subclassId });
    const equipment = { body: 'leatherArmor', mainHand: 'quarterstaff', ranged: 'lightCrossbow' };
    const imported = importCharacterJson(exportCharacterJson({ ...draft, equipment }), content);
    const leveled = autoLevelUpDraft(content, imported, 3).draft;
    expect(leveled.subclassId).toBe(subclassId);
    expect(buildCreatureTemplate(leveled, content).equipment).toEqual(equipment);
    expect(autoLevelUpDraft(content, leveled, 16).draft.equipment).toEqual(equipment);
    expect(imported.equipment).toEqual(equipment);
  });
});

describe('primal companion action', () => {
  it('does not pin the old action to a template created before Exceptional Training', () => {
    const draft = createDefaultDraft('ranger', content, { level: 6, subclassId: 'beastMaster' });
    const ctx = inspectTemplate(buildCreatureTemplate(draft, content), content);
    const hero = ctx.state.entities[ctx.roles.self];
    if (!hero?.classes[0]) throw Error('Missing ranger');
    expect(ownActions(ctx.state, hero, ctx.content)).toContain('summonPrimalBeast');
    hero.classes[0].level = 7;
    const actions = ownActions(ctx.state, hero, ctx.content);
    expect(actions).not.toContain('summonPrimalBeast');
    expect(actions).toContain('summonTrainedBeast');
  });

  it.each([3, 6, 7, 11, 16])('offers only the current beast for one bond at level %i', (level) => {
    const d = createDefaultDraft('ranger', content, { level, subclassId: 'beastMaster' });
    const actions = computeCharacterPreview(d, content).actions;
    expect(actions.filter((id) => ['summonPrimalBeast', 'summonTrainedBeast'].includes(id))).toEqual([
      level < 7 ? 'summonPrimalBeast' : 'summonTrainedBeast',
    ]);
    expect(buildCreatureTemplate(d, content).resources?.primalBond).toEqual({ current: 1, max: 1 });
  });
});
