import { describe, expect, it } from 'vitest';
import { duelContent, duelState, eventsOf, fighter, reseed, seedWhere, slots, v } from '../fixtures/duel';
import { act, reasons } from './helpers';

const content = duelContent();

function setup() {
  const w = fighter('w', 'duel.wizard', v(0, 0, 0), {
    actions: ['magicMissile', 'burningHands', 'fireBolt', 'grease'],
  });
  slots(w, [2, 1]);
  const b = fighter('b', 'duel.brute', v(0, 0, 2));
  const b2 = fighter('b2', 'duel.brute', v(6, 0, 6));
  return duelState([w, b, b2], content);
}

describe('Magic Missile', () => {
  it('ячейка 2-го круга — 4 дротика по 1d4+1 силовым уроном, без броска атаки', () => {
    const state = setup();
    const events = act(state, content, {
      actor: 'w',
      action: 'magicMissile',
      slotLevel: 2,
      targets: { entities: ['b', 'b', 'b2', 'b'] },
    });
    expect(eventsOf(events, 'roll')).toEqual([]);
    const dmg = eventsOf(events, 'damage');
    expect(dmg).toHaveLength(4);
    for (const d of dmg) {
      expect(d.type).toBe('force');
      expect(d.parts[0]?.dice).toBe('1d4');
      expect(d.parts[0]?.bonus).toBe(1);
      expect(d.amount).toBeGreaterThanOrEqual(2);
      expect(d.amount).toBeLessThanOrEqual(5);
    }
    expect(dmg.map((d) => d.target)).toEqual(['b', 'b', 'b2', 'b']);
    expect(eventsOf(events, 'resource')).toEqual([expect.objectContaining({ res: 'spellSlot', delta: -1, level: 2 })]);
    expect(state.entities.w?.resources.spellSlot?.byLevel).toEqual([2, 0]);
  });

  it('ячейка 1-го круга — не больше 3 дротиков', () => {
    const state = setup();
    expect(
      reasons(state, content, {
        actor: 'w',
        action: 'magicMissile',
        slotLevel: 1,
        targets: { entities: ['b', 'b', 'b', 'b'] },
      }),
    ).toContain('tooManyTargets');
    expect(
      reasons(state, content, {
        actor: 'w',
        action: 'magicMissile',
        slotLevel: 1,
        targets: { entities: ['b', 'b', 'b'] },
      }),
    ).toEqual([]);
  });

  it('без ячейки нужного круга — noSpellSlot; одна ячейка на заклинание за ход', () => {
    const state = setup();
    expect(
      reasons(state, content, { actor: 'w', action: 'magicMissile', slotLevel: 3, targets: { entities: ['b'] } }),
    ).toContain('noSpellSlot');
    act(state, content, { actor: 'w', action: 'magicMissile', slotLevel: 1, targets: { entities: ['b'] } });
    const again = reasons(state, content, {
      actor: 'w',
      action: 'magicMissile',
      slotLevel: 1,
      targets: { entities: ['b'] },
    });
    expect(again).toEqual(expect.arrayContaining(['noActionLeft', 'oneSpellSlotPerTurn']));
  });
});

describe('Burning Hands', () => {
  it('Сл 13; провал — полный урон 3d6 огнём', () => {
    const state = setup();
    reseed(
      state,
      seedWhere([6, 6, 6, 20], (r) => (r[3] ?? 0) < 13),
    );
    const events = act(state, content, {
      actor: 'w',
      action: 'burningHands',
      slotLevel: 1,
      targets: { point: v(0, 0, 2) },
    });
    const save = eventsOf(events, 'roll')[0]?.roll;
    expect(save?.kind).toBe('save');
    expect(save?.who).toBe('b');
    expect(save?.ability).toBe('dex');
    expect(save?.target).toEqual({ kind: 'DC', value: 13 });
    expect(save?.outcome).toBe('failure');
    const dmg = eventsOf(events, 'damage');
    expect(dmg).toHaveLength(1);
    expect(dmg[0]?.type).toBe('fire');
    expect(dmg[0]?.parts[0]?.dice).toBe('3d6');
    const rolled = (dmg[0]?.parts[0]?.rolls ?? []).reduce((s, x) => s + x, 0);
    expect(dmg[0]?.amount).toBe(rolled);
  });

  it('успех — половина урона с округлением вниз', () => {
    const state = setup();
    const seed = seedWhere(
      [6, 6, 6, 20],
      (r) => (r[3] ?? 0) >= 13 && ((r[0] ?? 0) + (r[1] ?? 0) + (r[2] ?? 0)) % 2 === 1,
    );
    reseed(state, seed);
    const events = act(state, content, {
      actor: 'w',
      action: 'burningHands',
      slotLevel: 1,
      targets: { point: v(0, 0, 2) },
    });
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('success');
    const dmg = eventsOf(events, 'damage')[0];
    const rolled = (dmg?.parts[0]?.rolls ?? []).reduce((s, x) => s + x, 0);
    expect(rolled % 2).toBe(1);
    expect(dmg?.amount).toBe(Math.floor(rolled / 2));
  });

  it('конус не задевает заклинателя и тех, кто вне конуса', () => {
    const state = setup();
    const events = act(state, content, {
      actor: 'w',
      action: 'burningHands',
      slotLevel: 1,
      targets: { point: v(0, 0, 2) },
    });
    const hit = eventsOf(events, 'roll').map((e) => e.roll.who);
    expect(hit).toEqual(['b']);
  });

  it('апкаст: +1d6 за круг выше первого', () => {
    const state = setup();
    const events = act(state, content, {
      actor: 'w',
      action: 'burningHands',
      slotLevel: 2,
      targets: { point: v(0, 0, 2) },
    });
    const parts = eventsOf(events, 'damage')[0]?.parts.map((p) => p.dice);
    expect(parts).toEqual(['3d6', '1d6']);
  });
});

describe('заговоры', () => {
  it('Fire Bolt: атака заклинанием (Инт + БМ), 1d10 огнём', () => {
    const state = setup();
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 15),
    );
    const events = act(state, content, { actor: 'w', action: 'fireBolt', targets: { entities: ['b'] } });
    const roll = eventsOf(events, 'roll')[0]?.roll;
    expect(roll?.mods.map((m) => [m.label, m.value])).toEqual([
      ['rules.ability.int', 3],
      ['rules.roll.proficiency', 2],
    ]);
    expect(eventsOf(events, 'damage')[0]?.parts[0]?.dice).toBe('1d10');
  });
});
