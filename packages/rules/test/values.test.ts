import { describe, expect, it } from 'vitest';
import type { ValueContext } from '../src';
import { createRng, evaluateValue, hasDice, selectorMatches } from '../src';
import { makeContent, makeCreature, makeState } from './fixtures/basic';

function ctx(extra: Partial<ValueContext> = {}): ValueContext {
  const content = makeContent();
  content.scaleTables.cantrip = {
    id: 'cantrip',
    points: [
      { at: 1, value: '1d10' },
      { at: 5, value: '2d10' },
    ],
  };
  content.scaleTables.flat = {
    id: 'flat',
    points: [
      { at: 1, value: 2 },
      { at: 3, value: 3 },
    ],
  };
  const state = makeState([
    makeCreature('hero', {
      abilities: { str: 16, dex: 12, con: 10, int: 10, wis: 10, cha: 10 },
      classes: [
        { classId: 'fighter', level: 3 },
        { classId: 'wizard', level: 2 },
      ],
    }),
    makeCreature('foe', { abilities: { str: 8, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }),
  ]);
  return { state, content, roles: { self: 'hero', target: 'foe' }, ...extra };
}

describe('evaluateValue', () => {
  it('числа, характеристики, БМ, уровни', () => {
    const c = ctx();
    expect(evaluateValue(7, c)).toBe(7);
    expect(evaluateValue({ abilityMod: 'str' }, c)).toBe(3);
    expect(evaluateValue({ abilityMod: 'str', of: 'target' }, c)).toBe(-1);
    expect(evaluateValue({ pb: 'self' }, c)).toBe(3); // 5-й уровень персонажа
    expect(evaluateValue({ level: 'character' }, c)).toBe(5);
    expect(evaluateValue({ level: { class: 'wizard' } }, c)).toBe(2);
    expect(evaluateValue({ abilityMod: 'attack' }, { ...c, attackAbility: 'dex' })).toBe(1);
  });

  it('составные выражения: sum, mul, half (вниз), max, min', () => {
    const c = ctx();
    expect(evaluateValue({ sum: [2, { abilityMod: 'str' }] }, c)).toBe(5);
    expect(evaluateValue({ mul: [3, -2] }, c)).toBe(-6);
    expect(evaluateValue({ half: 7 }, c)).toBe(3);
    expect(evaluateValue({ max: [1, { abilityMod: 'str' }] }, c)).toBe(3);
    expect(evaluateValue({ min: [1, { abilityMod: 'str' }] }, c)).toBe(1);
  });

  it('кости: без rng — матожидание, с rng — бросок в диапазоне', () => {
    const c = ctx();
    expect(evaluateValue({ dice: '1d4' }, c)).toBe(2.5);
    expect(evaluateValue({ dice: '2d6+3' }, c)).toBe(10);
    const rng = createRng('v');
    for (let i = 0; i < 50; i++) {
      const v = evaluateValue({ dice: '1d4' }, c, rng);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(4);
    }
    expect(evaluateValue({ weaponDamage: 'main' }, { ...c, weaponDice: { main: '1d8' } })).toBe(4.5);
  });

  it('таблицы по уровню: ступени включительно, строковое значение — кость', () => {
    const c = ctx();
    expect(evaluateValue({ table: 'cantrip', by: 'characterLevel' }, c)).toBe(11); // 2d10 на 5-м уровне
    expect(evaluateValue({ table: 'flat', by: { classLevel: 'fighter' } }, c)).toBe(3);
    expect(evaluateValue({ table: 'flat', by: 'slotLevel' }, { ...c, slotLevel: 2 })).toBe(2);
  });

  it('нет субъекта или контекста — ошибка', () => {
    const c = ctx();
    expect(() => evaluateValue({ abilityMod: 'str', of: 'caster' }, c)).toThrow();
    expect(() => evaluateValue({ abilityMod: 'attack' }, c)).toThrow();
    expect(() => evaluateValue({ weaponDamage: 'off' }, c)).toThrow();
  });

  it('hasDice', () => {
    expect(hasDice(3)).toBe(false);
    expect(hasDice({ pb: 'self' })).toBe(false);
    expect(hasDice({ dice: '1d4' })).toBe(true);
    expect(hasDice({ sum: [1, { mul: [{ dice: '1d6' }, 2] }] })).toBe(true);
  });
});

describe('selectorMatches', () => {
  it('спасбросок концентрации — спасбросок Телосложения; от смерти — спасбросок без характеристики', () => {
    expect(selectorMatches({ roll: 'save', ability: 'con' }, { kind: 'concentration', ability: 'con' }, 'by')).toBe(
      true,
    );
    expect(selectorMatches({ roll: 'save' }, { kind: 'deathSave' }, 'by')).toBe(true);
    expect(selectorMatches({ roll: 'save', ability: 'wis' }, { kind: 'deathSave' }, 'by')).toBe(false);
  });

  it('инициатива — проверка Ловкости, но не проверка навыка', () => {
    expect(selectorMatches({ roll: 'check', ability: 'dex' }, { kind: 'initiative', ability: 'dex' }, 'by')).toBe(true);
    expect(selectorMatches({ roll: 'check', skill: 'stealth' }, { kind: 'initiative', ability: 'dex' }, 'by')).toBe(
      false,
    );
  });

  it('модификаторы цели действуют только через attack/against', () => {
    const attack = { kind: 'attack' as const, attack: { range: 'melee' as const, via: 'weapon' as const } };
    expect(selectorMatches({ roll: 'attack', side: 'against' }, attack, 'against')).toBe(true);
    expect(selectorMatches({ roll: 'attack', side: 'by' }, attack, 'against')).toBe(false);
    expect(selectorMatches({ roll: 'd20Test' }, attack, 'against')).toBe(false);
    expect(selectorMatches({ roll: 'attack', side: 'by', attack: 'ranged' }, attack, 'by')).toBe(false);
    expect(selectorMatches({ roll: 'attack', side: 'by', attack: 'weapon' }, attack, 'by')).toBe(true);
  });
});
