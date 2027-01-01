import {
  computeCharacterPreview,
  encodeCharacterCode,
  exportCharacterJson,
  importCharacterJson,
  MAGIC_ITEM_OPTIONS,
  relicKey,
  validateCharacterDraft,
} from '@luprodo/game';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { appContent, appT } from '../content';
import { importedBuild } from './BuildShare';
import { relicLabel } from './creatorLabels';
import { catalogOf, newDraft, setLevel, setSubclass } from './draftOps';
import { sheetAttacks } from './sheetAttacks';
import {
  adjustHp,
  CONDITIONS,
  commitHeroSheet,
  type DraftSheet,
  dailyPreparation,
  damage,
  editSheet,
  exhaustionPenalty,
  forgetSession,
  heal,
  longRest,
  prepareAfterRest,
  readSession,
  resolveConcentration,
  rollCustom,
  rollD20,
  rollDamage,
  sessionFor,
  sheetLimits,
  sheetTest,
  shortRest,
  spendHitDie,
  spendRelicCharge,
  toggleCharge,
  writeSession,
} from './sheetSession';
import { TabletopSheet } from './TabletopSheet';

const content = appContent();
function fixture(classId: string, level = 5, sub?: string) {
  let draft = setLevel(content, newDraft(content, 'Nyx', classId), level);
  if (sub) draft = setSubclass(content, draft, sub);
  const preview = computeCharacterPreview(draft, content);
  const limits = sheetLimits(content, draft, preview);
  return { draft, preview, limits, s: sessionFor(limits) };
}
describe('tabletop session', () => {
  it('keeps two free signature casts independent of daily preparation and ordinary slots', () => {
    const { draft, s, limits } = fixture('wizard', 20);
    const prep = dailyPreparation(content, draft);
    const pools = limits.pools.filter((p) => p.id.startsWith('signature:'));
    expect(pools).toHaveLength(2);
    expect(prep).toBeDefined();
    for (const id of draft.signatureSpells ?? []) {
      expect(prep?.options).not.toContain(id);
      expect(pools).toContainEqual({ id: `signature:${id}`, max: 1, short: 1 });
    }
    const [first, second] = pools;
    const slot = limits.pools.find((p) => p.circle === 3);
    if (!first || !second || !slot) throw Error('missing wizard pools');
    const spent = toggleCharge(toggleCharge(s, slot, 0), first, 0);
    expect(spent.spent[first.id]).toEqual([0]);
    expect(spent.spent[second.id] ?? []).toEqual([]);
    const both = toggleCharge(spent, second, 0);
    expect(shortRest(both, limits).spent).toMatchObject({ [first.id]: [], [second.id]: [], slot3: [0] });
    expect(longRest(both, limits).spent).toEqual(s.spent);
  });
  it.each(['incapacitated', 'paralyzed', 'stunned', 'petrified', 'unconscious'])(
    'drops concentration and pending saves when %s',
    (condition) => {
      const { s, limits } = fixture('wizard');
      const focused = { ...s, concentrating: true, concentration: 'Web', concentrationChecks: [10] };
      expect(sessionFor(limits, { ...focused, conditions: [condition] })).toMatchObject({
        concentrating: false,
        concentration: '',
        concentrationChecks: [],
      });
      expect(sessionFor(limits, { ...focused, conditions: ['poisoned'] }).concentrating).toBe(true);
    },
  );
  it('keeps mastery outside daily preparation and tracks IX separately from pact magic', () => {
    const wizard = fixture('wizard', 18);
    expect(wizard.limits.pools).toContainEqual({ id: 'slot9', circle: 9, max: 1, short: 0 });
    const prep = dailyPreparation(content, wizard.draft);
    expect(Object.keys(wizard.limits.spellMastery ?? {})).toEqual(['1', '2']);
    for (const id of Object.values(wizard.limits.spellMastery ?? {})) {
      expect(wizard.preview.actions).toContain(id);
      expect(prep?.options).not.toContain(id);
    }
    const { limits } = fixture('warlock', 17);
    expect(limits.pools).toContainEqual({ id: 'mysticArcanum9', max: 1, short: 0 });
    const spent = sessionFor(limits, { spent: { slot5: [0, 1, 2, 3], mysticArcanum9: [0] } });
    expect(shortRest(spent, limits).spent).toMatchObject({ slot5: [], mysticArcanum9: [0] });
    expect(longRest(spent, limits).spent.mysticArcanum9 ?? []).toEqual([]);
  });
  it.each([
    [7, 10],
    [25, 12],
    [80, 30],
  ])('uses the entire %i damage before temporary HP for DC %i', (amount, dc) => {
    const { s, limits } = fixture('wizard');
    const focused = { ...s, tempHp: 100, concentrating: true, concentration: 'Web' };
    const hit = sessionFor(limits, damage(focused, amount));
    expect(hit).toMatchObject({ currentHp: s.maxHp, tempHp: 100 - amount, concentrationChecks: [dc] });
    expect(resolveConcentration(hit, dc)).toMatchObject({ concentrating: true, concentrationChecks: [] });
    expect(resolveConcentration(hit, dc - 1)).toMatchObject({
      concentrating: false,
      concentration: '',
      concentrationChecks: [],
    });
  });
  it('queues separate sources, ignores corrections and clears all pending checks on knockout', () => {
    const { s } = fixture('fighter');
    const focused = { ...s, tempHp: 30, concentrating: true, concentration: 'Bless' };
    expect(adjustHp(focused, -1)).toMatchObject({ tempHp: 30, currentHp: s.maxHp - 1, concentrationChecks: [] });
    expect(damage(focused, 0).concentrationChecks).toEqual([]);
    expect(damage(s, 1).concentrationChecks).toEqual([]);
    const hit = damage(damage(focused, 7), 25);
    expect(hit.concentrationChecks).toEqual([10, 12]);
    expect(resolveConcentration(hit).concentrationChecks).toEqual([12]);
    for (const down of [damage(hit, hit.currentHp), adjustHp(hit, -hit.currentHp)]) {
      expect(down).toMatchObject({ currentHp: 0, concentrating: false, concentration: '', concentrationChecks: [] });
    }
  });
  it('absorbs damage before HP, stops concentration on knockout and clears death saves only on revival', () => {
    const { s } = fixture('fighter');
    const shielded = { ...s, currentHp: 6, tempHp: 8, concentrating: true, concentration: 'Bless' };
    const hit = damage(shielded, 5);
    expect(hit).toMatchObject({ currentHp: 6, tempHp: 3, concentrating: true });
    expect(damage(hit, 7)).toMatchObject({ currentHp: 2, tempHp: 0 });
    const down = { ...damage(hit, 100), successes: 2, failures: 1 };
    expect(down).toMatchObject({ currentHp: 0, tempHp: 0, concentrating: false });
    expect(heal(down, 0).failures).toBe(1);
    expect(heal(down, 3)).toMatchObject({ currentHp: 3, failures: 0, successes: 0 });
    expect(heal(down, 999).currentHp).toBe(s.maxHp);
    expect(shielded.tempHp).toBe(8);
  });
  it.each(['wizard', 'warlock'])('tracks individual %s slots with pact-specific short rest', (classId) => {
    const { s, limits } = fixture(classId, 16);
    const pool = limits.pools.find((p) => p.circle === (classId === 'warlock' ? 5 : 1));
    if (!pool) throw Error('missing slots');
    const used = toggleCharge(s, pool, 1);
    expect(used.spent[pool.id]).toEqual([1]);
    expect(toggleCharge(used, pool, 1)).toEqual(s);
    expect(toggleCharge(used, pool, pool.max)).toEqual(used);
    expect(shortRest(used, limits).spent[pool.id]).toEqual(classId === 'warlock' ? [] : [1]);
    const depleted = limits.pools.reduce((state, p) => toggleCharge(state, p, 0), s);
    if (classId === 'warlock')
      for (const circle of [6, 7, 8]) expect(shortRest(depleted, limits).spent[`mysticArcanum${circle}`]).toEqual([0]);
    else expect(depleted.spent.slot8).toEqual([0]);
    const rested = longRest(
      {
        ...depleted,
        currentHp: 0,
        tempHp: 5,
        failures: 2,
        successes: 1,
        hitDiceSpent: 3,
        notes: 'Tomb',
        inventory: 'Ring',
        gold: 33,
        exhaustion: 3,
        conditions: ['poisoned'],
      },
      limits,
    );
    expect(rested).toEqual({
      ...s,
      notes: 'Tomb',
      inventory: 'Ring',
      gold: 33,
      exhaustion: 2,
      conditions: ['poisoned'],
    });
  });
  it('recovers action surge and only one second wind; spends a hit die with CON', () => {
    const { s, limits } = fixture('fighter', 12, 'battleMaster');
    const state = sessionFor(limits, { currentHp: 5, spent: { secondWind: [0, 1], actionSurge: [0] } });
    expect(shortRest(state, limits).spent).toMatchObject({ secondWind: [1], actionSurge: [] });
    expect(spendHitDie(state, limits, () => 6)).toMatchObject({ hitDiceSpent: 1, currentHp: 11 + limits.con });
    expect(spendHitDie(s, limits)).toBe(s);
    expect(spendHitDie({ ...state, hitDiceSpent: 12 }, limits).currentHp).toBe(5);
  });
  it('uses the real class grants for inspiration, focus and limited sorcerous restoration', () => {
    for (const [cls, id] of [
      ['monk', 'focus'],
      ['bard', 'bardicInspiration'],
    ] as const) {
      const { limits } = fixture(cls, 10);
      const pool = limits.pools.find((p) => p.id === id);
      expect(pool?.max).toBeGreaterThan(0);
      expect(pool?.short).toBe(pool?.max);
    }
    const { limits } = fixture('sorcerer', 10);
    const state = sessionFor(limits, { spent: { sorceryPoints: [0, 1, 2, 3, 4, 5, 6] } });
    const first = shortRest(state, limits);
    expect(first.spent.sorceryPoints).toEqual([5, 6]);
    expect(shortRest(first, limits)).toEqual(first);
  });
  it('clamps a negative temporary HP edit without changing wounds or the next damage amount', () => {
    const { s, draft, limits } = fixture('fighter');
    const update = vi.fn();
    const wounded = damage(s, 3);
    const { session } = editSheet(draft.id, limits, { ...wounded, tempHp: -5 }, { value: wounded, update });
    expect(update).toHaveBeenCalledWith({ ...wounded, tempHp: 0 });
    expect(damage(session, 1).currentHp).toBe(wounded.currentHp - 1);
  });
  it('keeps wounds on level changes and bounds malformed session imports', () => {
    const { s, limits } = fixture('wizard');
    const larger = fixture('wizard', 12).limits;
    expect(sessionFor(larger, damage(s, 7)).currentHp).toBe(larger.maxHp - 7);
    expect(sessionFor(larger, damage(s, 999)).currentHp).toBe(0);
    expect(
      sessionFor(limits, {
        tempHp: -10,
        gold: '100',
        exhaustion: 100,
        notes: {},
        inventory: 'x'.repeat(21000),
        spent: { slot1: [1, 1, -1, 88, '2'] },
        conditions: ['prone', 'prone', 'unknown'],
      }),
    ).toMatchObject({
      tempHp: 0,
      gold: 0,
      exhaustion: 6,
      notes: '',
      inventory: 'x'.repeat(20000),
      spent: { slot1: [1] },
      conditions: ['prone'],
    });
    expect(exhaustionPenalty(3)).toBe(-6);
    expect(exhaustionPenalty(6)).toBe(-12);
    for (const id of CONDITIONS)
      for (const lang of ['en', 'ru'] as const) expect(appT(lang).has(content.statuses[id]?.name ?? '')).toBe(true);
  });
  it('previews a dirty level-one build without overwriting a saved wizard on discard or a failed save', () => {
    const hero = { ...fixture('wizard', 12).draft, magicItems: ['wandOfMagicMissiles'] };
    const draft = { ...setLevel(content, hero, 1), magicItems: [] };
    for (const build of [hero, draft]) expect(validateCharacterDraft(build, content).ok).toBe(true);
    const limits = sheetLimits(content, hero, computeCharacterPreview(hero, content));
    const edited = sheetLimits(content, draft, computeCharacterPreview(draft, content));
    const spent = { slot5: [0], [relicKey('wandOfMagicMissiles')]: [1, 3] };
    const saved = sessionFor(limits, { currentHp: 5, spent });
    const original = JSON.stringify(saved, null, 2);
    const store = new Map([[`luprodo.sheet.v1.${hero.id}`, original]]);
    const setItem = vi.fn((k: string, value: string) => store.set(k, value));
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k), setItem } });
    try {
      const privateSheet: DraftSheet = {
        value: null,
        update: (next) => {
          privateSheet.value = next;
        },
      };
      const t = appT('en');
      const renderPreview = () =>
        renderToStaticMarkup(
          createElement(TabletopSheet, {
            t,
            draft,
            preview: computeCharacterPreview(draft, content),
            draftSheet: privateSheet,
            onClose: vi.fn(),
            onLevel: vi.fn(),
            onExport: vi.fn(),
            onImport: vi.fn(),
          }),
        );
      expect(renderPreview()).toContain(t('ui.sheet.preview'));
      const preview = sessionFor(edited, readSession(hero.id));
      expect(preview.currentHp).toBe(1);
      expect(preview.spent).not.toHaveProperty('slot5');
      expect(preview.spent).not.toHaveProperty(relicKey('wandOfMagicMissiles'));
      editSheet(hero.id, edited, { ...preview, notes: 'Preview only' }, privateSheet);
      expect(privateSheet.value).toMatchObject({ currentHp: 1, notes: 'Preview only' });
      expect(renderPreview()).toContain('Preview only');
      expect(commitHeroSheet(content, draft, privateSheet.value, false)).toBe(false);
      expect(setItem).not.toHaveBeenCalled();
      expect(store.get(`luprodo.sheet.v1.${hero.id}`)).toBe(original);
      expect(sessionFor(limits, readSession(hero.id))).toMatchObject({ currentHp: 5, spent, notes: '' });

      expect(commitHeroSheet(content, draft, privateSheet.value, true)).toBe(true);
      expect(setItem).toHaveBeenCalledTimes(1);
      expect(readSession(hero.id)).toEqual(privateSheet.value);
      expect(editSheet(hero.id, edited, heal(preview, 1), null).stored).toBe(true);
      expect(readSession(hero.id)).toMatchObject({ currentHp: 2 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('isolates hero saves and preserves a v1 draft alongside its JSON session', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k),
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    try {
      const { draft, s, limits } = fixture('rogue');
      const updated = { ...s, notes: 'Ink', gold: 17, inspiration: true };
      expect(writeSession(draft.id, updated)).toBe(true);
      expect(readSession('other')).toBeNull();
      const json = JSON.stringify({ ...JSON.parse(exportCharacterJson(draft)), session: readSession(draft.id) });
      expect(importCharacterJson(json, content)).toEqual(draft);
      expect(sessionFor(limits, JSON.parse(json).session)).toEqual(updated);
      forgetSession(draft.id);
      expect(readSession(draft.id)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
describe('tabletop relics and daily preparation', () => {
  it('keeps bounded coins, inventory and Unicode notes on rest and import, separate from public builds', () => {
    const { draft, limits } = fixture('wizard');
    const session = sessionFor(limits, {
      gold: 4,
      silver: 20.6,
      copper: 17,
      notes: 'Не показывать друзьям',
      inventory: 'Письмо',
    });
    expect(sessionFor(limits, JSON.parse(JSON.stringify(longRest(session, limits))))).toMatchObject({
      gold: 4,
      silver: 20,
      copper: 17,
      notes: session.notes,
      inventory: 'Письмо',
    });
    expect(sessionFor(limits, { silver: -100, copper: Infinity })).toMatchObject({ silver: 0, copper: 0 });
    const friend = importedBuild(encodeCharacterCode({ ...draft, notes: 'Север', magicItems: ['pearlOfPower'] }));
    expect(friend.id).not.toBe(draft.id);
    expect(friend).toMatchObject({ notes: 'Север', magicItems: ['pearlOfPower'] });
    expect(JSON.stringify(friend)).not.toContain(session.notes);
  });
  it('spends charges once, restores a slot and HP and never replenishes consumables on rest', () => {
    const draft = {
      ...fixture('wizard').draft,
      magicItems: ['wandOfMagicMissiles', 'pearlOfPower', 'potionOfGreaterHealing', 'ringOfSpellStoring'],
    };
    const limits = sheetLimits(content, draft, computeCharacterPreview(draft, content));
    const spend = (s: ReturnType<typeof sessionFor>, id: string) => {
      const pool = limits.pools.find((p) => p.relic?.id === id);
      if (!pool) throw Error(id);
      return spendRelicCharge(s, pool, limits, () => 2);
    };
    const initial = sessionFor(limits, { currentHp: 1, spent: { slot2: [0], slot3: [0] } });
    const pearl = spend(initial, 'pearlOfPower');
    expect(pearl.spent).toMatchObject({ slot2: [0], slot3: [] });
    expect(spend(pearl, 'pearlOfPower')).toBe(pearl);
    const healed = spend(pearl, 'potionOfGreaterHealing');
    expect(healed.currentHp).toBe(13);
    let used = spend(healed, 'ringOfSpellStoring');
    for (let i = 0; i < 7; i++) used = spend(used, 'wandOfMagicMissiles');
    expect(spend(used, 'wandOfMagicMissiles')).toBe(used);
    expect(shortRest(used, limits).spent[relicKey('wandOfMagicMissiles')]).toHaveLength(7);
    const rested = longRest(sessionFor(limits, used), limits);
    expect(rested.spent).toMatchObject({
      [relicKey('wandOfMagicMissiles')]: [],
      [relicKey('pearlOfPower')]: [],
      [relicKey('potionOfGreaterHealing')]: [0],
      [relicKey('ringOfSpellStoring')]: [0],
    });
  });
  it.each(['wizard', 'cleric', 'druid', 'paladin', 'ranger'])(
    'swaps only eligible %s spells after a long rest',
    (cls) => {
      const { draft, s, limits } = fixture(cls, 8);
      const prep = dailyPreparation(content, draft);
      if (!prep) throw Error('missing list');
      const added = prep.options.find((id) => !prep.selected.includes(id));
      if (!added) throw Error('no spare spell');
      const next = [added, ...prep.selected.slice(1)];
      expect(prepareAfterRest(content, draft, shortRest(s, limits), next)).toBeUndefined();
      const rested = sessionFor(limits, longRest(s, limits, true));
      expect(prepareAfterRest(content, draft, rested, [added, added])).toBeUndefined();
      expect(prepareAfterRest(content, draft, rested, ['unknown'])).toBeUndefined();
      const updated = prepareAfterRest(content, draft, rested, next);
      expect(updated?.[prep.field]).toEqual(next);
      if (!updated) throw Error();
      if (cls === 'wizard') expect(updated.spells).toEqual(draft.spells);
      const preview = computeCharacterPreview(updated, content);
      expect([...preview.actions, ...preview.reactions]).toContain(added);
    },
  );
  it('renders every relic in both languages and keeps damage dice separate from flat bonuses', () => {
    for (const item of MAGIC_ITEM_OPTIONS) {
      const ru = relicLabel(appT('ru'), item),
        en = relicLabel(appT('en'), item);
      expect(ru.name).not.toBe(en.name);
      expect(`${ru.effect} ${en.effect}`).not.toMatch(/\b(?:ft|feet|foot)\b|фт|фут/i);
    }
    const { draft } = fixture('fighter');
    const main = (magicItems: string[]) => {
      const next = { ...draft, magicItems };
      const attack = sheetAttacks(content, next, computeCharacterPreview(next, content)).find(
        (a) => a.id === 'mainHand',
      );
      if (!attack) throw Error();
      return attack;
    };
    const ordinary = main([]);
    expect(main(['weaponPlus2'])).toMatchObject({ bonus: ordinary.bonus + 2, mod: ordinary.mod + 2 });
    expect(main(['flameTongue']).dice).toBe(`${ordinary.dice}+2d6`);
    expect(main(['frostBrand']).dice).toBe(`${ordinary.dice}+1d6`);
  });
});
describe('tabletop dice', () => {
  it('breaks down all 18 skills and 6 saves with exhaustion and each d20 mode', () => {
    const { preview } = fixture('rogue', 12);
    const bonuses = [...Object.values(preview.skills), ...Object.values(preview.saves)];
    expect(bonuses).toHaveLength(24);
    for (const bonus of bonuses) {
      const pair = () => {
        const rolls = [3, 17];
        return () => rolls.shift() ?? 0;
      };
      expect(sheetTest(bonus, 1, 'normal', pair())).toMatchObject({ total: bonus + 1, dice: [3] });
      expect(sheetTest(bonus, 1, 'advantage', pair())).toMatchObject({
        total: bonus + 15,
        formula: expect.stringContaining('2d20↑ [3, 17]'),
      });
      expect(sheetTest(bonus, 1, 'disadvantage', pair())).toMatchObject({
        total: bonus + 1,
        formula: expect.stringContaining('2d20↓ [3, 17]'),
      });
    }
  });
  it('keeps the correct natural die and does not double flat damage', () => {
    const pair = () => {
      const rolls = [1, 20];
      return () => rolls.shift() ?? 0;
    };
    expect(rollD20(6, 'advantage', pair())).toEqual({
      dice: [1, 20],
      natural: 20,
      total: 26,
      critical: true,
      fumble: false,
    });
    expect(rollD20(-2, 'disadvantage', pair())).toMatchObject({ natural: 1, total: -1, critical: false, fumble: true });
    expect(rollD20(6, 'normal', () => 17).total).toBe(23);
    expect(rollDamage('2d6+1d4+1', 3, true, () => 2)).toEqual({
      dice: [2, 2, 2, 2, 2, 2],
      formula: '4d6+2d4',
      mod: 4,
      total: 16,
    });
    expect(rollDamage('1d8', -2, false, () => 1).total).toBe(0);
  });
  it('rolls bounded custom expressions without evaluating code', () => {
    expect(rollCustom('8d6+5', () => 3)?.total).toBe(29);
    expect(rollCustom('d100', (n) => n)?.total).toBe(100);
    expect(rollCustom('2d8 + d4 - 20', () => 2)?.total).toBe(-14);
    for (const expr of ['d0', 'd1', '100d20+d6', '1d1001', '8d6+', '2d4; alert(1)', '999999999d10', ''])
      expect(rollCustom(expr)).toBeNull();
  });
  it('builds weapon rolls across every class and scales attack cantrips by tier, not rays', () => {
    for (const cls of catalogOf(content).classes) {
      const { draft, preview } = fixture(cls.id, 16);
      const attacks = sheetAttacks(content, draft, preview);
      expect(
        attacks.some((a) => a.id === 'mainHand'),
        cls.id,
      ).toBe(true);
      for (const a of attacks)
        if (a.dice) expect(rollDamage(a.dice, a.mod, true, () => 1).total).toBeGreaterThanOrEqual(0);
    }
    const { draft, preview } = fixture('wizard', 12);
    const spells = sheetAttacks(content, draft, { ...preview, actions: ['fireBolt', 'eldritchBlast'] });
    expect(spells.find((a) => a.id === 'fireBolt')?.dice).toBe('1d10+1d10+1d10');
    expect(spells.find((a) => a.id === 'eldritchBlast')?.dice).toBe('1d10');
  });
});
