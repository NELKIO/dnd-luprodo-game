import { describe, expect, it } from 'vitest';
import type { Creature } from '../src';
import { queries } from '../src';
import { addStatus, equip, makeContent, makeCreature, makeState } from './fixtures/basic';

function hero(abilities: Partial<Creature['abilities']> = {}, overrides: Partial<Creature> = {}): Creature {
  return makeCreature('hero', {
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...abilities },
    ...overrides,
  });
}

describe('queries.ac', () => {
  it('без доспеха: 10 + Ловкость', () => {
    const state = makeState([hero({ dex: 14 })]);
    expect(queries.ac(state, 'hero', makeContent())).toBe(12);
  });

  it('кольчуга (16) + щит (+2) = 18; Ловкость тяжёлому доспеху не нужна', () => {
    const state = makeState([hero({ dex: 14, str: 14 })]);
    equip(state, 'hero', 'body', 'chainMail');
    equip(state, 'hero', 'offHand', 'shield');
    expect(queries.ac(state, 'hero', makeContent())).toBe(18);
  });

  it('кожаный доспех 11 + Ловкость 16 (+3) = 14', () => {
    const state = makeState([hero({ dex: 16 })]);
    equip(state, 'hero', 'body', 'leather');
    expect(queries.ac(state, 'hero', makeContent())).toBe(14);
  });

  it('средний доспех ограничивает Ловкость +2', () => {
    const content = makeContent();
    const a = makeState([hero({ dex: 16 })]);
    equip(a, 'hero', 'body', 'chainShirt');
    expect(queries.ac(a, 'hero', content)).toBe(15);
    const b = makeState([hero({ dex: 20 })]);
    equip(b, 'hero', 'body', 'chainShirt');
    expect(queries.ac(b, 'hero', content)).toBe(15);
    const c = makeState([hero({ dex: 12 })]);
    equip(c, 'hero', 'body', 'chainShirt');
    expect(queries.ac(c, 'hero', content)).toBe(14);
  });

  it('прибавки (кольцо +1, Defense +1) складываются поверх базы', () => {
    const state = makeState([hero({ dex: 10 }, { features: ['test.defense'] })]);
    equip(state, 'hero', 'body', 'chainMail');
    equip(state, 'hero', 'offHand', 'shield');
    equip(state, 'hero', 'ring1', 'ringOfProtection');
    expect(queries.ac(state, 'hero', makeContent())).toBe(20);
  });

  it('тяжёлый доспех не берёт и отрицательную Ловкость: кольчуга при Ловкости 8 = 16, со щитом 18', () => {
    const content = makeContent();
    const a = makeState([hero({ dex: 8, str: 14 })]);
    equip(a, 'hero', 'body', 'chainMail');
    expect(queries.ac(a, 'hero', content)).toBe(16);
    equip(a, 'hero', 'offHand', 'shield');
    expect(queries.ac(a, 'hero', content)).toBe(18);
  });

  it('средний доспех берёт отрицательную Ловкость: кольчужная рубаха при Ловкости 8 = 12', () => {
    const state = makeState([hero({ dex: 8 })]);
    equip(state, 'hero', 'body', 'chainShirt');
    expect(queries.ac(state, 'hero', makeContent())).toBe(12);
  });

  it('явный maxDex: 0 — Ловкость не учитывается вовсе (ни плюс, ни минус)', () => {
    const content = makeContent();
    const low = makeState([hero({ dex: 8 })]);
    equip(low, 'hero', 'body', 'splintNoDex');
    expect(queries.ac(low, 'hero', content)).toBe(17);
    const high = makeState([hero({ dex: 18 })]);
    equip(high, 'hero', 'body', 'splintNoDex');
    expect(queries.ac(high, 'hero', content)).toBe(17);
  });

  it('КД стат-блока монстра без доспеха — база (12), щит и прибавки сверху', () => {
    const content = makeContent();
    const state = makeState([
      makeCreature('bandit', {
        templateId: 'test.bandit',
        classes: [],
        abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
      }),
    ]);
    expect(queries.ac(state, 'bandit', content)).toBe(12); // 10 + Ловкость (+1) дало бы 11
    equip(state, 'bandit', 'offHand', 'shield');
    expect(queries.ac(state, 'bandit', content)).toBe(14);
  });

  it('альтернативная формула (ac.formula) — берётся лучшая база, базы не складываются', () => {
    const state = makeState([hero({ dex: 14, con: 16 }, { features: ['test.unarmoredDefense'] })]);
    expect(queries.ac(state, 'hero', makeContent())).toBe(15); // 10 + 2 + 3 > 10 + 2
  });
});

describe('queries.abilityScore', () => {
  it('setMin поднимает до значения, но не снижает', () => {
    const content = makeContent();
    const weak = makeState([hero({ str: 10 })]);
    equip(weak, 'hero', 'hands', 'gauntletsOfPower');
    expect(queries.abilityScore(weak, 'hero', content, 'str')).toBe(19);
    const strong = makeState([hero({ str: 20 })]);
    equip(strong, 'hero', 'hands', 'gauntletsOfPower');
    expect(queries.abilityScore(strong, 'hero', content, 'str')).toBe(20);
  });

  it('add с потолком max; итоговое значение участвует в запросах', () => {
    const content = makeContent();
    const a = makeState([hero({ con: 19 }, { proficiencies: { saves: ['con'], skills: {}, weapons: [], armor: [] } })]);
    equip(a, 'hero', 'neck', 'amuletOfHealth');
    expect(queries.abilityScore(a, 'hero', content, 'con')).toBe(20);
    expect(queries.saveBonus(a, 'hero', content, 'con')).toBe(5 + 2);
    const b = makeState([hero({ con: 21 })]);
    equip(b, 'hero', 'neck', 'amuletOfHealth');
    expect(queries.abilityScore(b, 'hero', content, 'con')).toBe(21);
  });
});

describe('queries.attackBonus / saveBonus / checkBonus', () => {
  it('рукопашная оружием: Сила + БМ при владении', () => {
    const state = makeState([
      hero({ str: 16 }, { proficiencies: { saves: [], skills: {}, weapons: ['martial'], armor: [] } }),
    ]);
    equip(state, 'hero', 'mainHand', 'longsword');
    expect(queries.attackBonus(state, 'hero', makeContent(), { kind: 'meleeWeapon' })).toBe(5);
  });

  it('без владения оружием БМ не добавляется', () => {
    const state = makeState([hero({ str: 16 })]);
    equip(state, 'hero', 'mainHand', 'longsword');
    expect(queries.attackBonus(state, 'hero', makeContent(), { kind: 'meleeWeapon' })).toBe(3);
  });

  it('владение по виду оружия (kind) тоже засчитывается', () => {
    const state = makeState([
      hero({ str: 16 }, { proficiencies: { saves: [], skills: {}, weapons: ['longsword'], armor: [] } }),
    ]);
    equip(state, 'hero', 'mainHand', 'longsword');
    expect(queries.attackBonus(state, 'hero', makeContent(), { kind: 'meleeWeapon' })).toBe(5);
  });

  it('фехтовальное оружие берёт лучшую из Силы и Ловкости', () => {
    const state = makeState([
      hero({ str: 8, dex: 18 }, { proficiencies: { saves: [], skills: {}, weapons: ['martial'], armor: [] } }),
    ]);
    equip(state, 'hero', 'mainHand', 'rapier');
    expect(queries.attackBonus(state, 'hero', makeContent(), { kind: 'meleeWeapon' })).toBe(6);
  });

  it('дальнобойное оружие из слота ranged — Ловкость', () => {
    const state = makeState([
      hero({ str: 16, dex: 14 }, { proficiencies: { saves: [], skills: {}, weapons: ['simple'], armor: [] } }),
    ]);
    equip(state, 'hero', 'ranged', 'shortbow');
    expect(queries.attackBonus(state, 'hero', makeContent(), { kind: 'rangedWeapon' })).toBe(4);
  });

  it('атака заклинанием: заклинательная характеристика класса + БМ', () => {
    const state = makeState([hero({ int: 16 }, { classes: [{ classId: 'wizard', level: 3 }] })]);
    expect(queries.attackBonus(state, 'hero', makeContent(), { kind: 'rangedSpell' })).toBe(5);
  });

  it('плоские rollBonus-модификаторы входят в бонус, кости (Bless) — нет', () => {
    const state = makeState([
      hero({ str: 16 }, { proficiencies: { saves: [], skills: {}, weapons: ['martial'], armor: [] } }),
    ]);
    equip(state, 'hero', 'mainHand', 'longsword');
    addStatus(state, 'hero', 'bless');
    addStatus(state, 'hero', 'exhaustion', { level: 1 });
    expect(queries.attackBonus(state, 'hero', makeContent(), { kind: 'meleeWeapon' })).toBe(3);
  });

  it('спасбросок: мод + БМ при владении + кольцо', () => {
    const state = makeState([
      hero({ con: 14 }, { proficiencies: { saves: ['con'], skills: {}, weapons: [], armor: [] } }),
    ]);
    equip(state, 'hero', 'ring1', 'ringOfProtection');
    const content = makeContent();
    expect(queries.saveBonus(state, 'hero', content, 'con')).toBe(5);
    expect(queries.saveBonus(state, 'hero', content, 'wis')).toBe(1);
  });

  it('проверка навыка', () => {
    const state = makeState([
      hero({ dex: 14 }, { proficiencies: { saves: [], skills: { stealth: 2 }, weapons: [], armor: [] } }),
    ]);
    expect(queries.checkBonus(state, 'hero', makeContent(), 'dex', 'stealth')).toBe(6);
    expect(queries.checkBonus(state, 'hero', makeContent(), 'dex')).toBe(2);
  });

  it('бонус мастерства монстра — по CR', () => {
    const state = makeState([makeCreature('wolf', { templateId: 'test.wolf', classes: [] })]);
    expect(queries.pb(state, 'wolf', makeContent())).toBe(2);
  });
});

describe('queries.spellSaveDc', () => {
  it('8 + мод заклинательной характеристики + БМ', () => {
    const state = makeState([hero({ int: 16 }, { classes: [{ classId: 'wizard', level: 3 }] })]);
    expect(queries.spellSaveDc(state, 'hero', makeContent())).toBe(13);
  });

  it('у незаклинателя Сл нет', () => {
    const state = makeState([hero()]);
    expect(queries.spellSaveDc(state, 'hero', makeContent())).toBeUndefined();
  });
});

describe('queries.speed (метры)', () => {
  it('база из шаблона: 30 фт = 9 м', () => {
    expect(queries.speed(makeState([hero()]), 'hero', makeContent())).toBe(9);
  });

  it('тяжёлый доспех без нужной Силы: −10 фт', () => {
    const content = makeContent();
    const weak = makeState([hero({ str: 13 })]);
    equip(weak, 'hero', 'body', 'plate');
    expect(queries.speed(weak, 'hero', content)).toBe(6);
    const strong = makeState([hero({ str: 15 })]);
    equip(strong, 'hero', 'body', 'plate');
    expect(queries.speed(strong, 'hero', content)).toBe(9);
  });

  it('Exhaustion 2: −10 фт', () => {
    const state = makeState([hero()]);
    addStatus(state, 'hero', 'exhaustion', { level: 2 });
    expect(queries.speed(state, 'hero', makeContent())).toBe(6);
  });

  it('множитель и обнуление скорости (set 0 побеждает)', () => {
    const content = makeContent();
    const fast = makeState([hero()]);
    addStatus(fast, 'hero', 'test.haste');
    expect(queries.speed(fast, 'hero', content)).toBe(18);
    addStatus(fast, 'hero', 'paralyzed');
    expect(queries.speed(fast, 'hero', content)).toBe(0);
  });
});

describe('queries.hitChance', () => {
  function setup(acDex: number, extra: (s: ReturnType<typeof makeState>) => void = () => {}) {
    const state = makeState([
      hero({ str: 16 }, { proficiencies: { saves: [], skills: {}, weapons: ['martial'], armor: [] } }),
      makeCreature('foe', {
        faction: 'hostile',
        abilities: { str: 10, dex: acDex, con: 10, int: 10, wis: 10, cha: 10 },
      }),
    ]);
    equip(state, 'hero', 'mainHand', 'longsword');
    extra(state);
    return state;
  }

  it('+5 против КД 15 → 55 %', () => {
    const state = setup(10, (s) => {
      equip(s, 'foe', 'body', 'chainShirt'); // 13 + 0
      equip(s, 'foe', 'offHand', 'shield'); // +2
    });
    expect(queries.ac(state, 'foe', makeContent())).toBe(15);
    expect(queries.hitChance(state, 'hero', 'foe', makeContent(), { kind: 'meleeWeapon' })).toBeCloseTo(0.55, 10);
  });

  it('преимущество: 1 − (1 − p)²; помеха: p²', () => {
    const content = makeContent();
    const adv = setup(10, (s) => {
      equip(s, 'foe', 'body', 'chainShirt');
      equip(s, 'foe', 'offHand', 'shield');
      addStatus(s, 'hero', 'test.adv');
    });
    expect(queries.hitChance(adv, 'hero', 'foe', content, { kind: 'meleeWeapon' })).toBeCloseTo(1 - 0.45 * 0.45, 10);
    const dis = setup(10, (s) => {
      equip(s, 'foe', 'body', 'chainShirt');
      equip(s, 'foe', 'offHand', 'shield');
    });
    expect(queries.hitChance(dis, 'hero', 'foe', content, { kind: 'meleeWeapon' }, { disadvantage: true })).toBeCloseTo(
      0.55 * 0.55,
      10,
    );
  });

  it('границы: натуральная 20 всегда попадает (5 %), натуральная 1 всегда мимо (95 %)', () => {
    const content = makeContent();
    const state = setup(10);
    expect(queries.hitChance(state, 'hero', 'foe', content, { kind: 'meleeWeapon' }, { ac: 40 })).toBeCloseTo(0.05, 10);
    expect(queries.hitChance(state, 'hero', 'foe', content, { kind: 'meleeWeapon' }, { ac: 2 })).toBeCloseTo(0.95, 10);
  });

  it('critRange 19 расширяет автопопадание до 10 %', () => {
    const state = setup(10, (s) => s.entities.hero?.features.push('test.improvedCritical'));
    expect(queries.hitChance(state, 'hero', 'foe', makeContent(), { kind: 'meleeWeapon' }, { ac: 40 })).toBeCloseTo(
      0.1,
      10,
    );
  });

  it('Bless 1d4 учитывается точно (усреднение по распределению кости)', () => {
    const state = setup(10, (s) => addStatus(s, 'hero', 'bless'));
    // +5 и 1d4 против КД 15: p = (11 + k) / 20, k = 1..4 → среднее 13,5 / 20
    expect(queries.hitChance(state, 'hero', 'foe', makeContent(), { kind: 'meleeWeapon' }, { ac: 15 })).toBeCloseTo(
      0.675,
      10,
    );
  });
});
