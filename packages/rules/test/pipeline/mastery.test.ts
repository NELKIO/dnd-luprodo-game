import { describe, expect, it } from 'vitest';
import { queries } from '../../src';
import { arm, duelContent, duelState, eventsOf, fighter, giveTurn, reseed, seedWhere, v } from '../fixtures/duel';
import { act, reasons } from './helpers';

const content = duelContent();

/** Боец (Сил 16, Лов 14, мастерство всех видов оружия) рядом с громилой (КД 14, Тел 12). */
function setup(weapon: string, slot: 'mainHand' | 'ranged' = 'mainHand') {
  const f = fighter('f', 'duel.fighter', v(0, 0, 0));
  const b = fighter('b', 'duel.brute', v(1, 0, 0));
  const state = duelState([f, b], content);
  arm(state, 'f', slot, weapon);
  arm(state, 'b', 'mainHand', 'longsword');
  return state;
}

const hitSeed = (more: number[] = [], pred: (r: number[]) => boolean = () => true) =>
  seedWhere([20, ...more], (r) => (r[0] ?? 0) >= 10 && (r[0] ?? 0) < 20 && pred(r));

describe('мастерство оружия', () => {
  it('Sap: помеха на следующую атаку цели, статус снимается её броском', () => {
    const state = setup('longsword');
    reseed(state, hitSeed());
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(state.entities.b?.statuses.map((s) => s.statusId)).toEqual(['sapped']);
    giveTurn(state, 'b', content);
    const events = act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['f'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.mode).toBe('disadvantage');
    expect(eventsOf(events, 'statusRemoved').map((e) => e.statusId)).toContain('sapped');
    expect(state.entities.b?.statuses).toEqual([]);
  });

  it('Vex: преимущество на следующую атаку наложившего по цели (не других)', () => {
    const state = setup('rapier');
    const r = fighter('r', 'duel.rogue', v(1, 0, 1));
    state.entities.r = r;
    arm(state, 'r', 'mainHand', 'rapier');
    reseed(state, hitSeed());
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(state.entities.b?.statuses.map((s) => s.statusId)).toEqual(['vexed']);
    // чужая атака не пользуется Vex и не снимает его
    giveTurn(state, 'r', content);
    const other = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(other, 'roll')[0]?.roll.mode).toBe('normal');
    expect(state.entities.b?.statuses.map((s) => s.statusId)).toContain('vexed');
    giveTurn(state, 'f', content);
    const mine = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(mine, 'roll')[0]?.roll.mode).toBe('advantage');
    expect(eventsOf(mine, 'statusRemoved').map((e) => e.statusId)).toContain('vexed');
  });

  it('Topple: спасбросок Тел против Сл 8 + мод + БМ, провал — Prone', () => {
    const state = setup('quarterstaff');
    reseed(
      state,
      hitSeed([8, 20], (r) => (r[2] ?? 20) <= 5),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const save = eventsOf(events, 'roll')[1]?.roll;
    expect(save).toMatchObject({
      kind: 'save',
      who: 'b',
      ability: 'con',
      target: { kind: 'DC', value: 13 },
      outcome: 'failure',
    });
    expect(state.entities.b?.statuses.map((s) => s.statusId)).toEqual(['prone']);
  });

  it('Topple: успех спасброска — без Prone', () => {
    const state = setup('quarterstaff');
    reseed(
      state,
      hitSeed([8, 20], (r) => (r[2] ?? 0) >= 15),
    );
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(state.entities.b?.statuses).toEqual([]);
  });

  it('Push: цель не больше Large отталкивается на 3 м от атакующего', () => {
    const state = setup('warhammer');
    reseed(state, hitSeed());
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'moved')).toEqual([expect.objectContaining({ actor: 'b', kind: 'forced', cost: 0 })]);
    expect(state.entities.b?.pos.x).toBeCloseTo(4, 5);
  });

  it('Push: Huge-цель не отталкивается', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0));
    const g = fighter('g', 'duel.giant', v(2, 0, 0));
    const state = duelState([f, g], content);
    arm(state, 'f', 'mainHand', 'warhammer');
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 15),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['g'] } });
    expect(eventsOf(events, 'damage')).toHaveLength(1);
    expect(eventsOf(events, 'moved')).toEqual([]);
  });

  it('Slow: −3 м скорости до начала следующего хода атакующего', () => {
    const state = setup('lightCrossbow', 'ranged');
    const b = state.entities.b;
    if (b) b.pos = v(6, 0, 0);
    reseed(state, hitSeed());
    act(state, content, { actor: 'f', action: 'rangedAttack', targets: { entities: ['b'] } });
    expect(state.entities.b?.statuses.map((s) => s.statusId)).toEqual(['slowed']);
    expect(queries.speed(state, 'b', content)).toBeCloseTo(6, 5);
  });

  it('Slow от двух попаданий не суммируется: −3 м', () => {
    const state = setup('lightCrossbow', 'ranged');
    const b = state.entities.b;
    if (b) b.pos = v(6, 0, 0);
    const turn = state.combat?.turn;
    reseed(
      state,
      hitSeed([8, 20, 8], (r) => (r[2] ?? 0) >= 10 && (r[2] ?? 0) < 20),
    );
    act(state, content, { actor: 'f', action: 'rangedAttack', targets: { entities: ['b'] } });
    if (turn) turn.actionUsed = 0;
    act(state, content, { actor: 'f', action: 'rangedAttack', targets: { entities: ['b'] } });
    expect(queries.speed(state, 'b', content)).toBeCloseTo(6, 5);
  });

  it('Graze: при промахе — урон, равный моду характеристики атаки', () => {
    const state = setup('greatsword');
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 2 && (r[0] ?? 0) <= 5),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('failure');
    expect(eventsOf(events, 'damage')).toEqual([expect.objectContaining({ target: 'b', amount: 3, type: 'slashing' })]);
  });

  it('Cleave: вторая атака по врагу в 1,5 м от первой цели, урон без мода; раз в ход', () => {
    const state = setup('greataxe');
    const b2 = fighter('b2', 'duel.brute', v(1, 0, 1));
    state.entities.b2 = b2;
    reseed(
      state,
      hitSeed([12, 20, 12], (r) => (r[2] ?? 0) >= 10 && (r[2] ?? 0) < 20),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const rolls = eventsOf(events, 'roll').map((e) => e.roll.against);
    expect(rolls).toEqual(['b', 'b2']);
    const dmg = eventsOf(events, 'damage');
    expect(dmg.map((d) => d.target)).toEqual(['b', 'b2']);
    expect(dmg[0]?.parts[0]?.bonus).toBe(3);
    expect(dmg[1]?.parts[0]?.bonus).toBe(0);
    expect(dmg[1]?.amount).toBe(dmg[1]?.parts[0]?.rolls[0]);
  });

  it('Nick (на оружии дополнительной атаки): атака Light — в рамках действия «Атака», без бонусного действия; урон без мода', () => {
    // основное — короткий меч (Vex, без Nick), дополнительная атака — кинжалом с Nick
    const state = setup('shortsword');
    arm(state, 'f', 'offHand', 'dagger');
    expect(reasons(state, content, { actor: 'f', action: 'offhandAttack', targets: { entities: ['b'] } })).toContain(
      'noLightAttack',
    );
    reseed(
      state,
      hitSeed([6, 20, 4], (r) => (r[2] ?? 0) >= 10 && (r[2] ?? 0) < 20),
    );
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const events = act(state, content, { actor: 'f', action: 'offhandAttack', targets: { entities: ['b'] } });
    expect(state.combat?.turn.bonusUsed).toBe(false);
    expect(state.combat?.turn.lightExtraUsed).toBe(true);
    const dmg = eventsOf(events, 'damage')[0];
    expect(dmg?.parts[0]?.dice).toBe('1d4');
    expect(dmg?.parts[0]?.bonus).toBe(0);
    expect(reasons(state, content, { actor: 'f', action: 'offhandAttack', targets: { entities: ['b'] } })).toContain(
      'lightExtraUsed',
    );
  });

  it('Nick только у основного оружия — дополнительная атака (без Nick) тратит бонусное действие', () => {
    const state = setup('scimitar');
    arm(state, 'f', 'offHand', 'shortsword');
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    act(state, content, { actor: 'f', action: 'offhandAttack', targets: { entities: ['b'] } });
    expect(state.combat?.turn.bonusUsed).toBe(true);
  });

  it('без мастерства вида оружия — эффекта нет', () => {
    const state = setup('longsword');
    const f = state.entities.f;
    if (f) f.templateId = 'duel.wizard';
    reseed(state, hitSeed());
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(state.entities.b?.statuses).toEqual([]);
  });
});
