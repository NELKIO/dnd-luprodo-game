import { describe, expect, it } from 'vitest';
import { abilityMod, proficiencyBonus, toMeters } from '../src';

describe('характеристики и бонус мастерства', () => {
  it('модификаторы и мастерство по 2024', () => {
    expect([abilityMod(1), abilityMod(10), abilityMod(15), abilityMod(20)]).toEqual([-5, 0, 2, 5]);
    expect([1, 4, 5, 9, 13, 17, 20].map(proficiencyBonus)).toEqual([2, 2, 3, 4, 5, 6, 6]);
  });

  it('модификатор: нечётные значения округляются вниз', () => {
    expect([abilityMod(3), abilityMod(8), abilityMod(9), abilityMod(11), abilityMod(30)]).toEqual([-4, -1, -1, 0, 10]);
  });

  it('бонус мастерства по полной таблице 1–20 (и CR 0 как уровень 1)', () => {
    const expected = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6];
    expect(Array.from({ length: 20 }, (_, i) => proficiencyBonus(i + 1))).toEqual(expected);
    expect(proficiencyBonus(0)).toBe(2);
  });
});

describe('единицы (D4: 5 фт = 1,5 м)', () => {
  it('футы переводятся в метры без ошибок округления', () => {
    expect(toMeters({ ft: 5 })).toBe(1.5);
    expect(toMeters({ ft: 30 })).toBe(9);
    expect(toMeters({ ft: 25 })).toBe(7.5);
    expect(toMeters({ ft: 35 })).toBe(10.5);
    expect(toMeters({ m: 4.5 })).toBe(4.5);
  });
});
