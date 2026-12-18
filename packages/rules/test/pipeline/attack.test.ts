import { describe, expect, it } from 'vitest';
import { arm, duelContent, duelMap, duelState, eventsOf, fighter, reseed, seedWhere, v } from '../fixtures/duel';
import { act, reasons } from './helpers';

const content = duelContent();

/** Боец (Сил 16, Лов 14, БМ +2) против громилы (КД 14) вплотную. */
function setup(extra: Parameters<typeof fighter>[3] = {}) {
  const f = fighter('f', 'duel.fighter', v(0, 0, 0), extra);
  const b = fighter('b', 'duel.brute', v(1, 0, 0));
  const state = duelState([f, b], content);
  return { state, f, b };
}

describe('атака оружием (SRD 5.2.1 «Making an Attack»)', () => {
  it('d20 + мод Силы + БМ против КД; урон = кость оружия + мод', () => {
    const { state } = setup();
    arm(state, 'f', 'mainHand', 'longsword');
    arm(state, 'f', 'offHand', 'shield');
    reseed(
      state,
      seedWhere([20, 8], (r) => r[0] === 10),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const [roll] = eventsOf(events, 'roll');
    expect(roll?.roll.kind).toBe('attack');
    expect(roll?.roll.kept).toBe(10);
    expect(roll?.roll.mods.map((m) => [m.label, m.value])).toEqual([
      ['rules.ability.str', 3],
      ['rules.roll.proficiency', 2],
    ]);
    expect(roll?.roll.total).toBe(15);
    expect(roll?.roll.target).toEqual({ kind: 'AC', value: 14 });
    expect(roll?.roll.outcome).toBe('success');
    const [dmg] = eventsOf(events, 'damage');
    expect(dmg?.parts[0]?.dice).toBe('1d8');
    expect(dmg?.parts[0]?.bonus).toBe(3);
    expect(dmg?.amount).toBe((dmg?.parts[0]?.rolls[0] ?? 0) + 3);
    expect(dmg?.type).toBe('slashing');
    expect(state.entities.b?.hp.current).toBe(30 - (dmg?.amount ?? 0));
  });

  it('Finesse: лучшая из Силы и Ловкости (плут — Лов +3)', () => {
    const r = fighter('r', 'duel.rogue', v(0, 0, 0));
    const b = fighter('b', 'duel.brute', v(1, 0, 0));
    const state = duelState([r, b], content);
    arm(state, 'r', 'mainHand', 'rapier');
    reseed(
      state,
      seedWhere([20], (x) => x[0] === 12),
    );
    const events = act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    const roll = eventsOf(events, 'roll')[0]?.roll;
    expect(roll?.mods[0]).toEqual({ label: 'rules.ability.dex', value: 3 });
    expect(eventsOf(events, 'damage')[0]?.parts[0]?.bonus).toBe(3);
  });

  it('промах — без урона', () => {
    const { state } = setup();
    arm(state, 'f', 'mainHand', 'longsword');
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 5),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('failure');
    expect(eventsOf(events, 'damage')).toEqual([]);
  });

  it('крит (натуральная 20) удваивает кости урона, но не модификатор', () => {
    const { state } = setup();
    arm(state, 'f', 'mainHand', 'longsword');
    arm(state, 'f', 'offHand', 'shield');
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 20),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('critSuccess');
    const dmg = eventsOf(events, 'damage')[0];
    expect(dmg?.crit).toBe(true);
    expect(dmg?.parts[0]?.dice).toBe('2d8');
    expect(dmg?.parts[0]?.rolls).toHaveLength(2);
    expect(dmg?.parts[0]?.bonus).toBe(3);
    const rolls = dmg?.parts[0]?.rolls ?? [];
    expect(dmg?.amount).toBe(rolls.reduce((s, x) => s + x, 0) + 3);
  });

  it('Versatile: свободная вторая рука — кость двумя руками (1d10)', () => {
    const { state } = setup();
    arm(state, 'f', 'mainHand', 'longsword');
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 15),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'damage')[0]?.parts[0]?.dice).toBe('1d10');
  });

  it('цель вне досягаемости — отказ tooFar', () => {
    const { state } = setup();
    arm(state, 'f', 'mainHand', 'longsword');
    const b = state.entities.b;
    if (b) b.pos = v(4, 0, 0);
    expect(reasons(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } })).toContain(
      'tooFar',
    );
  });
});

describe('экономия действий', () => {
  it('два действия «Атака» без Action Surge нельзя; после Action Surge — можно', () => {
    const { state } = setup({
      actions: ['meleeAttack', 'actionSurge'],
      resources: { actionSurge: { current: 1, max: 1 } },
    });
    arm(state, 'f', 'mainHand', 'longsword');
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 3),
    );
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(reasons(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } })).toEqual([
      'noActionLeft',
    ]);

    const surge = act(state, content, { actor: 'f', action: 'actionSurge' });
    expect(eventsOf(surge, 'resource').map((e) => [e.res, e.delta])).toEqual([
      ['actionSurge', -1],
      ['action', 1],
    ]);
    expect(state.entities.f?.resources.actionSurge?.current).toBe(0);
    expect(reasons(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } })).toEqual([]);
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(reasons(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } })).toEqual([
      'noActionLeft',
    ]);
    // Action Surge — раз в ход и при наличии заряда
    expect(reasons(state, content, { actor: 'f', action: 'actionSurge' })).toEqual(
      expect.arrayContaining(['limitReached', 'noResource']),
    );
  });

  it('Action Surge до основного действия даёт два действия', () => {
    const { state } = setup({
      actions: ['meleeAttack', 'actionSurge'],
      resources: { actionSurge: { current: 1, max: 1 } },
    });
    arm(state, 'f', 'mainHand', 'longsword');
    act(state, content, { actor: 'f', action: 'actionSurge' });
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(reasons(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } })).toEqual([]);
  });

  it('не свой ход — notYourTurn', () => {
    const { state } = setup();
    arm(state, 'b', 'mainHand', 'longsword');
    expect(reasons(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['f'] } })).toContain(
      'notYourTurn',
    );
  });
});

describe('высота (houseRules.highGroundAdvantage)', () => {
  const map = duelMap();
  function archery(archerPos: ReturnType<typeof v>, targetPos: ReturnType<typeof v>, flag: boolean) {
    const f = fighter('f', 'duel.fighter', archerPos);
    const b = fighter('b', 'duel.brute', targetPos);
    const state = duelState([f, b], content);
    state.houseRules.highGroundAdvantage = flag;
    arm(state, 'f', 'ranged', 'longbow');
    const events = act(state, content, { actor: 'f', action: 'rangedAttack', targets: { entities: ['b'] } }, map);
    return eventsOf(events, 'roll')[0]?.roll.mods ?? [];
  }

  it('дальняя атака оружием с высоты ≥ 2,5 м: +2', () => {
    expect(archery(v(10, 3, 4), v(2, 0, 4), true)).toContainEqual({ label: 'rules.roll.highGround', value: 2 });
  });

  it('снизу вверх: −2', () => {
    expect(archery(v(2, 0, 4), v(10, 3, 4), true)).toContainEqual({ label: 'rules.roll.lowGround', value: -2 });
  });

  it('флаг выключен — без модификатора', () => {
    const mods = archery(v(10, 3, 4), v(2, 0, 4), false);
    expect(mods.map((m) => m.label)).not.toContain('rules.roll.highGround');
    expect(mods.map((m) => m.label)).not.toContain('rules.roll.lowGround');
  });
});
