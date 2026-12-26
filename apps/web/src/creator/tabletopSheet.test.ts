import { computeCharacterPreview, exportCharacterJson, importCharacterJson } from '@luprodo/game';
import { describe, expect, it, vi } from 'vitest';
import { appContent, appT } from '../content';
import { catalogOf, newDraft, setLevel, setSubclass } from './draftOps';
import { sheetAttacks } from './sheetAttacks';
import {
  adjustHp,
  CONDITIONS,
  damage,
  exhaustionPenalty,
  forgetSession,
  heal,
  longRest,
  readSession,
  resolveConcentration,
  rollCustom,
  rollD20,
  rollDamage,
  sessionFor,
  sheetLimits,
  shortRest,
  spendHitDie,
  toggleCharge,
  writeSession,
} from './sheetSession';

const content = appContent();
function fixture(classId: string, level = 5, sub?: string) {
  let draft = setLevel(content, newDraft(content, 'Nyx', classId), level);
  if (sub) draft = setSubclass(content, draft, sub);
  const preview = computeCharacterPreview(draft, content);
  const limits = sheetLimits(content, draft, preview);
  return { draft, preview, limits, s: sessionFor(limits) };
}
describe('tabletop session', () => {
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
describe('tabletop dice', () => {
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
