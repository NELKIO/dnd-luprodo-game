import { describe, expect, it } from 'vitest';
import type { CombatState, D20TestParams, GameEvent, GameState } from '../src';
import { applyStatus, d20Test, tickStatuses } from '../src';
import { creature, eventsOf, makeA2Content } from './fixtures/a2';
import { equip, makeCreature, makeState } from './fixtures/basic';

const content = makeA2Content();

function arena(seed = 'statuses'): GameState {
  return makeState(
    [
      makeCreature('hero', { pos: { x: 0, y: 0, z: 0 } }),
      makeCreature('ally', { pos: { x: 1, y: 0, z: 0 } }),
      makeCreature('foe', { faction: 'hostile', controller: 'ai', pos: { x: 1.5, y: 0, z: 0 } }),
    ],
    seed,
  );
}

function combat(actorId: string, round = 1): CombatState {
  return {
    round,
    order: ['hero', 'ally', 'foe'].map((entityId, i) => ({ entityId, initiative: 20 - i, tiebreak: 0 })),
    index: ['hero', 'ally', 'foe'].indexOf(actorId),
    turn: {
      actorId,
      movementLeft: 9,
      actionUsed: 0,
      bonusUsed: false,
      reactionUsed: {},
      attacksLeft: 1,
      spellSlotSpentThisTurn: false,
    },
  };
}

function ids(state: GameState, who: string): string[] {
  return creature(state, who).statuses.map((s) => s.statusId);
}

describe('applyStatus: наложение и стакинг', () => {
  it('создаёт экземпляр с источником, длительностью и событием statusApplied', () => {
    const state = arena();
    const out: GameEvent[] = [];
    const id = applyStatus(state, 'foe', 'test.plain', { sourceId: 'hero', duration: { rounds: 3 } }, content, out);
    const [inst] = creature(state, 'foe').statuses;
    expect(inst).toMatchObject({ id, statusId: 'test.plain', sourceId: 'hero', duration: { rounds: 3 } });
    expect(inst?.appliedSeq).toBe(state.seq);
    expect(out).toEqual([
      { seq: state.seq, t: 'statusApplied', target: 'foe', statusId: 'test.plain', instanceId: id },
    ]);
  });

  it("stacking 'refresh' не дублирует экземпляр (обновляет длительность)", () => {
    const state = arena();
    const out: GameEvent[] = [];
    const a = applyStatus(state, 'foe', 'test.refresh', { sourceId: 'hero', duration: { rounds: 1 } }, content, out);
    const b = applyStatus(state, 'foe', 'test.refresh', { sourceId: 'ally', duration: { rounds: 5 } }, content, out);
    expect(b).toBe(a);
    expect(creature(state, 'foe').statuses).toHaveLength(1);
    expect(creature(state, 'foe').statuses[0]).toMatchObject({ sourceId: 'ally', duration: { rounds: 5 } });
    expect(eventsOf(out, 'statusApplied')).toHaveLength(2);
  });

  it("stacking 'stackInstances' дублирует экземпляры", () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.stacky', { sourceId: 'hero' }, content, []);
    applyStatus(state, 'foe', 'test.stacky', { sourceId: 'hero' }, content, []);
    expect(ids(state, 'foe')).toEqual(['test.stacky', 'test.stacky']);
    const [a, b] = creature(state, 'foe').statuses;
    expect(a?.id).not.toBe(b?.id);
  });

  it('без stacking: тот же источник обновляет, другой источник добавляет экземпляр', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.plain', { sourceId: 'hero', duration: { rounds: 1 } }, content, []);
    applyStatus(state, 'foe', 'test.plain', { sourceId: 'hero', duration: { rounds: 4 } }, content, []);
    expect(creature(state, 'foe').statuses).toHaveLength(1);
    expect(creature(state, 'foe').statuses[0]?.duration).toEqual({ rounds: 4 });
    applyStatus(state, 'foe', 'test.plain', { sourceId: 'ally', duration: { rounds: 2 } }, content, []);
    expect(creature(state, 'foe').statuses.map((s) => s.sourceId)).toEqual(['hero', 'ally']);
  });

  it("'replace' (в т.ч. по общему key), 'ignore', 'stackDuration'", () => {
    const state = arena();
    const out: GameEvent[] = [];
    applyStatus(state, 'foe', 'test.keyA', { sourceId: 'hero' }, content, out);
    applyStatus(state, 'foe', 'test.keyB', { sourceId: 'hero' }, content, out);
    expect(ids(state, 'foe')).toEqual(['test.keyB']);
    expect(eventsOf(out, 'statusRemoved').map((e) => e.statusId)).toEqual(['test.keyA']);

    const first = applyStatus(state, 'foe', 'test.ignore', { sourceId: 'hero', duration: { rounds: 1 } }, content, []);
    const again = applyStatus(state, 'foe', 'test.ignore', { sourceId: 'ally', duration: { rounds: 9 } }, content, []);
    expect(again).toBe(first);
    expect(creature(state, 'foe').statuses.find((s) => s.id === first)).toMatchObject({
      sourceId: 'hero',
      duration: { rounds: 1 },
    });

    applyStatus(state, 'foe', 'test.stackDuration', { sourceId: 'hero', duration: { rounds: 2 } }, content, []);
    applyStatus(state, 'foe', 'test.stackDuration', { sourceId: 'hero', duration: { rounds: 3 } }, content, []);
    const sd = creature(state, 'foe').statuses.filter((s) => s.statusId === 'test.stackDuration');
    expect(sd).toHaveLength(1);
    expect(sd[0]?.duration).toEqual({ rounds: 5 });
  });

  it('уровни (Exhaustion-подобный): +уровень до максимума, onMax на максимуме', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.levels', { sourceId: 'hero' }, content, []);
    applyStatus(state, 'foe', 'test.levels', { sourceId: 'hero', level: 1 }, content, []);
    expect(creature(state, 'foe').statuses).toHaveLength(1);
    expect(creature(state, 'foe').statuses[0]?.level).toBe(2);
    expect(state.flags['test.maxed']).toBeUndefined();
    applyStatus(state, 'foe', 'test.levels', { sourceId: 'hero', level: 5 }, content, []);
    expect(creature(state, 'foe').statuses[0]?.level).toBe(3);
    expect(state.flags['test.maxed']).toBe(true);
  });

  it('иммунитет к состоянию (по id и по группе) — статус не накладывается', () => {
    const state = arena();
    const foe = creature(state, 'foe');
    foe.features.push('test.immuneProne', 'test.immuneCharm');
    const out: GameEvent[] = [];
    expect(applyStatus(state, 'foe', 'prone', { sourceId: 'hero' }, content, out)).toBeUndefined();
    expect(applyStatus(state, 'foe', 'test.charm', { sourceId: 'hero' }, content, out)).toBeUndefined();
    expect(foe.statuses).toEqual([]);
    expect(out).toEqual([]);
  });

  it('триггеры статуса: statusApplied / statusRemoved', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.marked', { sourceId: 'hero', duration: { rounds: 1 } }, content, []);
    expect(state.flags['test.applied']).toBe(true);
    state.combat = combat('hero');
    tickStatuses(state, { phase: 'turnStart', actor: 'hero' }, content, []);
    expect(ids(state, 'foe')).toEqual([]);
    expect(state.flags['test.removed']).toBe(true);
  });

  it('неизвестный статус — громкая ошибка', () => {
    const state = arena();
    expect(() => applyStatus(state, 'foe', 'test.nope', {}, content, [])).toThrow(/rules\.error/);
  });
});

describe('Prone (2024)', () => {
  function attack(state: GameState, who: string, against: string): string {
    const p: D20TestParams = { kind: 'attack', who, against, attack: { kind: 'meleeWeapon' } };
    return d20Test(state, p, content).mode;
  }

  it('атака по лежащему в пределах 1,5 м (от края до края) — с преимуществом, дальше — с помехой', () => {
    const state = arena();
    applyStatus(state, 'foe', 'prone', { sourceId: 'hero' }, content, []);
    expect(attack(state, 'hero', 'foe')).toBe('advantage'); // центры в 1,5 м — следы почти касаются
    creature(state, 'hero').pos = { x: -1, y: 0, z: 0 }; // центры в 2,5 м — зазор ровно 1,5 м
    expect(attack(state, 'hero', 'foe')).toBe('advantage');
    creature(state, 'hero').pos = { x: -1.1, y: 0, z: 0 }; // центры в 2,6 м — зазор 1,6 м
    expect(attack(state, 'hero', 'foe')).toBe('disadvantage');
    creature(state, 'hero').pos = { x: -6, y: 0, z: 0 };
    equip(state, 'hero', 'ranged', 'shortbow');
    const ranged: D20TestParams = { kind: 'attack', who: 'hero', against: 'foe', attack: { kind: 'rangedWeapon' } };
    expect(d20Test(state, ranged, content).mode).toBe('disadvantage'); // зазор 6,5 м
  });

  it('большой атакующий дотягивается дальше: зазор считается от его края', () => {
    const state = arena();
    applyStatus(state, 'foe', 'prone', { sourceId: 'hero' }, content, []);
    const hero = creature(state, 'hero');
    hero.size = 'large';
    hero.pos = { x: -1.5, y: 0, z: 0 }; // центры в 3 м: 3 − 1 − 0,5 = 1,5
    expect(attack(state, 'hero', 'foe')).toBe('advantage');
  });

  it('свои атаки лежащего — с помехой; вплотную по лежащему лежащий атакует обычным броском', () => {
    const state = arena();
    applyStatus(state, 'hero', 'prone', { sourceId: 'hero' }, content, []);
    expect(attack(state, 'hero', 'foe')).toBe('disadvantage');
    applyStatus(state, 'foe', 'prone', { sourceId: 'hero' }, content, []);
    expect(attack(state, 'hero', 'foe')).toBe('normal'); // помеха (сам лежит) + преимущество (цель лежит в 1,5 м)
  });
});

describe('tickStatuses: длительности', () => {
  it('{rounds} убывает в начале хода наложившего; 0 — статус снят', () => {
    const state = arena();
    state.combat = combat('hero');
    applyStatus(state, 'foe', 'test.plain', { sourceId: 'hero', duration: { rounds: 2 } }, content, []);
    tickStatuses(state, { phase: 'turnStart', actor: 'foe' }, content, []);
    expect(creature(state, 'foe').statuses[0]?.duration).toEqual({ rounds: 2 });
    tickStatuses(state, { phase: 'turnStart', actor: 'hero' }, content, []);
    expect(creature(state, 'foe').statuses[0]?.duration).toEqual({ rounds: 1 });
    const out: GameEvent[] = [];
    tickStatuses(state, { phase: 'turnStart', actor: 'hero' }, content, out);
    expect(creature(state, 'foe').statuses).toEqual([]);
    expect(eventsOf(out, 'statusRemoved')).toEqual([
      expect.objectContaining({ target: 'foe', statusId: 'test.plain' }),
    ]);
  });

  it('{minutes} переводится в раунды (1 мин = 10 раундов)', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.plain', { sourceId: 'hero', duration: { minutes: 1 } }, content, []);
    expect(creature(state, 'foe').statuses[0]?.duration).toEqual({ rounds: 10 });
  });

  it("until endOfTurn 'next', наложенный в свой ход, переживает конец текущего хода", () => {
    const state = arena();
    state.combat = combat('hero');
    const duration = { until: 'endOfTurn', whose: 'self', which: 'next' } as const;
    applyStatus(state, 'foe', 'test.plain', { sourceId: 'hero', duration }, content, []);
    expect(creature(state, 'foe').statuses[0]?.duration).toEqual({ until: 'endOfTurn', whose: 'hero', which: 'next' });
    tickStatuses(state, { phase: 'turnEnd', actor: 'hero' }, content, []);
    expect(ids(state, 'foe')).toEqual(['test.plain']);
    tickStatuses(state, { phase: 'turnEnd', actor: 'foe' }, content, []);
    expect(ids(state, 'foe')).toEqual(['test.plain']);
    tickStatuses(state, { phase: 'turnEnd', actor: 'hero' }, content, []);
    expect(ids(state, 'foe')).toEqual([]);
  });

  it("until startOfTurn — первое будущее начало хода (Shield вне своего хода); 'current' конца — ближайший конец", () => {
    const state = arena();
    state.combat = combat('foe');
    applyStatus(
      state,
      'hero',
      'test.plain',
      { sourceId: 'hero', duration: { until: 'startOfTurn', whose: 'self', which: 'next' } },
      content,
      [],
    );
    applyStatus(
      state,
      'ally',
      'test.plain',
      { sourceId: 'foe', duration: { until: 'endOfTurn', whose: 'target', which: 'current' } },
      content,
      [],
    );
    tickStatuses(state, { phase: 'turnEnd', actor: 'foe' }, content, []);
    expect(ids(state, 'hero')).toEqual(['test.plain']);
    tickStatuses(state, { phase: 'turnStart', actor: 'hero' }, content, []);
    expect(ids(state, 'hero')).toEqual([]);
    expect(ids(state, 'ally')).toEqual(['test.plain']);
    tickStatuses(state, { phase: 'turnEnd', actor: 'ally' }, content, []);
    expect(ids(state, 'ally')).toEqual([]);
  });

  it('endsOn {event: turnEnd} снимает статус в конце хода носителя', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.endsOnTurnEnd', { sourceId: 'hero' }, content, []);
    tickStatuses(state, { phase: 'turnEnd', actor: 'hero' }, content, []);
    expect(ids(state, 'foe')).toEqual(['test.endsOnTurnEnd']);
    tickStatuses(state, { phase: 'turnEnd', actor: 'foe' }, content, []);
    expect(ids(state, 'foe')).toEqual([]);
  });

  it('триггер turnStart (горение): урон в начале хода носителя', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.burning', { sourceId: 'hero' }, content, []);
    const out: GameEvent[] = [];
    tickStatuses(state, { phase: 'turnStart', actor: 'hero' }, content, out);
    expect(creature(state, 'foe').hp.current).toBe(20);
    tickStatuses(state, { phase: 'turnStart', actor: 'foe' }, content, out);
    expect(creature(state, 'foe').hp.current).toBe(17);
    expect(eventsOf(out, 'damage')).toEqual([
      expect.objectContaining({ target: 'foe', amount: 3, type: 'fire', source: 'hero' }),
    ]);
  });
});

describe('endsOn saveAt (Hold Person-подобный статус)', () => {
  it('спасбросок в конце хода цели: успех снимает статус', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.holdEasy', { sourceId: 'hero' }, content, []);
    const out: GameEvent[] = [];
    tickStatuses(state, { phase: 'turnEnd', actor: 'hero' }, content, out);
    expect(eventsOf(out, 'roll')).toEqual([]);
    tickStatuses(state, { phase: 'turnEnd', actor: 'foe' }, content, out);
    const [roll] = eventsOf(out, 'roll');
    expect(roll?.roll).toMatchObject({ kind: 'save', who: 'foe', ability: 'wis', target: { kind: 'DC', value: 1 } });
    expect(roll?.roll.outcome).toBe('success');
    expect(ids(state, 'foe')).toEqual([]);
    expect(eventsOf(out, 'statusRemoved')).toHaveLength(1);
  });

  it('провал — статус остаётся; спасбросок не в начале хода', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.holdHard', { sourceId: 'hero' }, content, []);
    const out: GameEvent[] = [];
    tickStatuses(state, { phase: 'turnStart', actor: 'foe' }, content, out);
    expect(eventsOf(out, 'roll')).toEqual([]);
    tickStatuses(state, { phase: 'turnEnd', actor: 'foe' }, content, out);
    expect(eventsOf(out, 'roll')[0]?.roll.outcome).toBe('failure');
    expect(ids(state, 'foe')).toEqual(['test.holdHard']);
  });

  it('Сл {spellSave: source} — Сл заклинаний наложившего', () => {
    const state = arena();
    const hero = creature(state, 'hero');
    hero.classes = [{ classId: 'wizard', level: 5 }];
    hero.abilities.int = 18;
    applyStatus(state, 'foe', 'test.holdSpell', { sourceId: 'hero' }, content, []);
    const out: GameEvent[] = [];
    tickStatuses(state, { phase: 'turnEnd', actor: 'foe' }, content, out);
    expect(eventsOf(out, 'roll')[0]?.roll.target).toEqual({ kind: 'DC', value: 15 });
  });
});
