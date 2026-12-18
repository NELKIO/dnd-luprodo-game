import { describe, expect, it } from 'vitest';
import type { ContentBundle, D20TestParams, GameState, RollBreakdown } from '../src';
import { d20Test } from '../src';
import { addStatus, equip, makeContent, makeCreature, makeState } from './fixtures/basic';

type Setup = (state: GameState) => void;

function duel(setup: Setup = () => {}, seed = 'duel'): GameState {
  const state = makeState(
    [
      makeCreature('hero', {
        abilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
        proficiencies: { saves: ['str', 'con'], skills: { athletics: 1, stealth: 2 }, weapons: ['martial'], armor: [] },
      }),
      makeCreature('foe', { faction: 'hostile', controller: 'ai' }),
    ],
    seed,
  );
  equip(state, 'hero', 'mainHand', 'longsword');
  setup(state);
  return state;
}

/** Перебирает сиды, пока бросок не даст нужную грань на выбранном d20 (не зависит от внутреннего порядка RNG). */
function rollWithFace(
  face: number,
  params: D20TestParams,
  content: ContentBundle,
  setup: Setup = () => {},
): { roll: RollBreakdown; state: GameState } {
  for (let i = 0; i < 2000; i++) {
    const state = duel(setup, `face-${i}`);
    const roll = d20Test(state, params, content);
    if (roll.kept === face) return { roll, state };
  }
  throw new Error(`no seed gives ${face}`);
}

const attack: D20TestParams = {
  kind: 'attack',
  who: 'hero',
  against: 'foe',
  attack: { kind: 'meleeWeapon' },
};

describe('d20Test', () => {
  it('базовая атака: d20 + мод Силы + БМ, цель — КД противника', () => {
    const content = makeContent();
    const state = duel();
    const roll = d20Test(state, attack, content);
    expect(roll.kind).toBe('attack');
    expect(roll.who).toBe('hero');
    expect(roll.against).toBe('foe');
    expect(roll.mode).toBe('normal');
    expect(roll.d20).toHaveLength(1);
    expect(roll.kept).toBe(roll.d20[0]);
    expect(roll.mods).toEqual([
      { label: 'rules.ability.str', value: 3 },
      { label: 'rules.roll.proficiency', value: 2 },
    ]);
    expect(roll.total).toBe(roll.kept + 5);
    expect(roll.target).toEqual({ kind: 'AC', value: 10 });
    expect(roll.id).toMatch(/\S/);
  });

  it('бросок мутирует rng черновика; одинаковый сид — одинаковый бросок', () => {
    const content = makeContent();
    const a = duel();
    const b = duel();
    const before = [...a.rng.s];
    const ra = d20Test(a, attack, content);
    expect(a.rng.s).not.toEqual(before);
    expect(d20Test(b, attack, content)).toEqual(ra);
  });

  it('(a) преимущество бросает 2 d20 и берёт больший', () => {
    const content = makeContent();
    for (let i = 0; i < 30; i++) {
      const state = duel((s) => addStatus(s, 'hero', 'test.adv'), `adv-${i}`);
      const roll = d20Test(state, attack, content);
      expect(roll.mode).toBe('advantage');
      expect(roll.d20.length === 2).toBe(true);
      expect(roll.kept).toBe(Math.max(...roll.d20));
    }
  });

  it('помеха берёт меньший', () => {
    const content = makeContent();
    for (let i = 0; i < 30; i++) {
      const state = duel((s) => addStatus(s, 'hero', 'test.dis'), `dis-${i}`);
      const roll = d20Test(state, attack, content);
      expect(roll.mode).toBe('disadvantage');
      expect(roll.d20).toHaveLength(2);
      expect(roll.kept).toBe(Math.min(...roll.d20));
    }
  });

  it('(b) преимущество + помеха = обычный бросок (сколько бы ни было источников)', () => {
    const content = makeContent();
    const state = duel((s) => {
      addStatus(s, 'hero', 'test.adv');
      addStatus(s, 'hero', 'test.dis');
      addStatus(s, 'hero', 'poisoned');
    });
    const roll = d20Test(state, attack, content);
    expect(roll.mode).toBe('normal');
    expect(roll.d20).toHaveLength(1);

    const callerAdv = duel((s) => addStatus(s, 'hero', 'test.dis'));
    const r2 = d20Test(callerAdv, { ...attack, advantage: true }, content);
    expect(r2.mode).toBe('normal');
  });

  it('модификаторы цели со стороной against: атака по парализованному — с преимуществом', () => {
    const content = makeContent();
    const state = duel((s) => addStatus(s, 'foe', 'paralyzed'));
    const roll = d20Test(state, attack, content);
    expect(roll.mode).toBe('advantage');
    // а собственные атаки парализованного это преимущество не получают
    const own = d20Test(
      state,
      { kind: 'attack', who: 'foe', against: 'hero', attack: { kind: 'meleeWeapon' } },
      content,
    );
    expect(own.mode).toBe('normal');
  });

  it('(c) autoResult fail (Paralyzed, спасбросок Силы) → failure без учёта total', () => {
    const content = makeContent();
    for (let i = 0; i < 20; i++) {
      const state = duel((s) => addStatus(s, 'hero', 'paralyzed'), `para-${i}`);
      const str = d20Test(
        state,
        { kind: 'save', who: 'hero', ability: 'str', target: { kind: 'DC', value: 1 } },
        content,
      );
      expect(str.total).toBeGreaterThanOrEqual(1);
      expect(str.outcome).toBe('failure');
      const dex = d20Test(
        state,
        { kind: 'save', who: 'hero', ability: 'dex', target: { kind: 'DC', value: 1 } },
        content,
      );
      expect(dex.outcome).toBe('failure');
      const con = d20Test(
        state,
        { kind: 'save', who: 'hero', ability: 'con', target: { kind: 'DC', value: 1 } },
        content,
      );
      expect(con.outcome).toBe('success');
    }
  });

  it('спасбросок: мод + БМ при владении; Bless и кольцо добавляются', () => {
    const content = makeContent();
    const state = duel((s) => {
      addStatus(s, 'hero', 'bless');
      equip(s, 'hero', 'ring1', 'ringOfProtection');
    });
    const roll = d20Test(
      state,
      { kind: 'save', who: 'hero', ability: 'con', target: { kind: 'DC', value: 12 } },
      content,
    );
    expect(roll.mods[0]).toEqual({ label: 'rules.ability.con', value: 1 });
    expect(roll.mods[1]).toEqual({ label: 'rules.roll.proficiency', value: 2 });
    const bless = roll.mods.find((m) => m.dice === '1d4');
    expect(bless?.label).toBe('test.status.bless.name');
    expect(roll.mods).toContainEqual({ label: 'test.item.ringOfProtection.name', value: 1 });
    expect(roll.total).toBe(roll.kept + roll.mods.reduce((s, m) => s + m.value, 0));
    expect(roll.outcome).toBe(roll.total >= 12 ? 'success' : 'failure');
  });

  it('Bless rollBonus {dice:1d4} попадает в mods атаки', () => {
    const content = makeContent();
    for (let i = 0; i < 20; i++) {
      const state = duel((s) => addStatus(s, 'hero', 'bless'), `bless-${i}`);
      const roll = d20Test(state, attack, content);
      const bless = roll.mods.find((m) => m.label === 'test.status.bless.name');
      expect(bless?.dice).toBe('1d4');
      expect(bless?.value).toBeGreaterThanOrEqual(1);
      expect(bless?.value).toBeLessThanOrEqual(4);
      expect(roll.total).toBe(roll.kept + roll.mods.reduce((s, m) => s + m.value, 0));
    }
  });

  it('(d) натуральная 20 на атаке → critSuccess даже против огромного КД, натуральная 1 → critFailure', () => {
    const content = makeContent();
    const hi = rollWithFace(20, { ...attack, target: { kind: 'AC', value: 99 } }, content);
    expect(hi.roll.outcome).toBe('critSuccess');
    const lo = rollWithFace(1, { ...attack, target: { kind: 'AC', value: 1 } }, content);
    expect(lo.roll.outcome).toBe('critFailure');
  });

  it('обычное попадание и промах сравнивают total с КД', () => {
    const content = makeContent();
    const ten = rollWithFace(10, { ...attack, target: { kind: 'AC', value: 15 } }, content);
    expect(ten.roll.total).toBe(15);
    expect(ten.roll.outcome).toBe('success');
    const nine = rollWithFace(9, { ...attack, target: { kind: 'AC', value: 15 } }, content);
    expect(nine.roll.outcome).toBe('failure');
  });

  it('critRange 19 (Improved Critical): 19 на атаке — critSuccess', () => {
    const content = makeContent();
    const { roll } = rollWithFace(19, { ...attack, target: { kind: 'AC', value: 99 } }, content, (s) => {
      s.entities.hero?.features.push('test.improvedCritical');
    });
    expect(roll.outcome).toBe('critSuccess');
  });

  it('проверки: nat 20/1 НЕ автоуспех/автопровал при nat20AutoSuccessChecks = false', () => {
    const content = makeContent();
    const check: D20TestParams = { kind: 'check', who: 'foe', ability: 'str', skill: 'athletics' };
    const n20 = rollWithFace(20, { ...check, target: { kind: 'DC', value: 30 } }, content);
    expect(n20.roll.outcome).toBe('failure');
    const n1 = rollWithFace(1, { ...check, target: { kind: 'DC', value: 1 } }, content);
    expect(n1.roll.outcome).toBe('success');
  });

  it('проверки: при nat20AutoSuccessChecks = true nat 20 → critSuccess, nat 1 → critFailure', () => {
    const content = makeContent();
    const check: D20TestParams = { kind: 'check', who: 'foe', ability: 'str' };
    const on: Setup = (s) => {
      s.houseRules.nat20AutoSuccessChecks = true;
    };
    expect(rollWithFace(20, { ...check, target: { kind: 'DC', value: 30 } }, content, on).roll.outcome).toBe(
      'critSuccess',
    );
    expect(rollWithFace(1, { ...check, target: { kind: 'DC', value: 1 } }, content, on).roll.outcome).toBe(
      'critFailure',
    );
  });

  it('спасброски: nat 20/1 не крит', () => {
    const content = makeContent();
    const save: D20TestParams = { kind: 'save', who: 'foe', ability: 'wis', target: { kind: 'DC', value: 30 } };
    expect(rollWithFace(20, save, content).roll.outcome).toBe('failure');
  });

  it('проверка навыка: владение (+БМ) и компетентность (+2×БМ)', () => {
    const content = makeContent();
    const state = duel();
    const ath = d20Test(state, { kind: 'check', who: 'hero', ability: 'str', skill: 'athletics' }, content);
    expect(ath.mods).toEqual([
      { label: 'rules.ability.str', value: 3 },
      { label: 'rules.roll.proficiency', value: 2 },
    ]);
    expect(ath.skill).toBe('athletics');
    const stealth = d20Test(state, { kind: 'check', who: 'hero', ability: 'dex', skill: 'stealth' }, content);
    expect(stealth.mods).toEqual([
      { label: 'rules.ability.dex', value: 2 },
      { label: 'rules.roll.expertise', value: 4 },
    ]);
  });

  it('Exhaustion 2: −4 ко всем d20-тестам', () => {
    const content = makeContent();
    const state = duel((s) => addStatus(s, 'hero', 'exhaustion', { level: 2 }));
    const roll = d20Test(state, attack, content);
    expect(roll.mods).toContainEqual({ label: 'test.status.exhaustion.name', value: -4 });
    expect(roll.total).toBe(roll.kept + 3 + 2 - 4);
  });

  it('инициатива: мод Ловкости; Incapacitated (через Paralyzed) — помеха', () => {
    const content = makeContent();
    const state = duel((s) => addStatus(s, 'hero', 'paralyzed'));
    const roll = d20Test(state, { kind: 'initiative', who: 'hero' }, content);
    expect(roll.mods).toEqual([{ label: 'rules.ability.dex', value: 2 }]);
    expect(roll.mode).toBe('disadvantage');
  });

  it('отравление: помеха на проверки, но не на спасброски', () => {
    const content = makeContent();
    const state = duel((s) => addStatus(s, 'hero', 'poisoned'));
    expect(d20Test(state, { kind: 'check', who: 'hero', ability: 'wis' }, content).mode).toBe('disadvantage');
    expect(d20Test(state, { kind: 'save', who: 'hero', ability: 'wis' }, content).mode).toBe('normal');
  });

  it('спасбросок от смерти: Сл 10, nat 20 → critSuccess, nat 1 → critFailure', () => {
    const content = makeContent();
    const death: D20TestParams = { kind: 'deathSave', who: 'foe' };
    const n20 = rollWithFace(20, death, content);
    expect(n20.roll.target).toEqual({ kind: 'DC', value: 10 });
    expect(n20.roll.outcome).toBe('critSuccess');
    expect(rollWithFace(1, death, content).roll.outcome).toBe('critFailure');
    expect(rollWithFace(10, death, content).roll.outcome).toBe('success');
    expect(rollWithFace(9, death, content).roll.outcome).toBe('failure');
  });

  it('ситуативные модификаторы вызывающего попадают в mods и total', () => {
    const content = makeContent();
    const state = duel();
    const roll = d20Test(state, { ...attack, mods: [{ label: 'rules.roll.highGround', value: 2 }] }, content);
    expect(roll.mods).toContainEqual({ label: 'rules.roll.highGround', value: 2 });
    expect(roll.total).toBe(roll.kept + 3 + 2 + 2);
  });
});
