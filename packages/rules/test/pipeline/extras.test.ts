import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src';
import { applyStatus, resolveMove, resumeAfterReaction, tickStatuses } from '../../src';
import {
  arm,
  duelContent,
  duelState,
  eventsOf,
  fighter,
  giveTurn,
  reseed,
  seedWhere,
  slots,
  v,
} from '../fixtures/duel';
import { act } from './helpers';

const content = duelContent();

describe('данные A6: лечение с потолком, kill, побег из захвата', () => {
  it('heal.upToPercentOfMax: не выше половины максимума; выше — не лечит', () => {
    const c = fighter('c', 'duel.fighter', v(0, 0, 0), { actions: ['preserveLife'] });
    const low = fighter('low', 'duel.fighter', v(1, 0, 0), { hp: { current: 5, max: 30, temp: 0 } });
    const high = fighter('high', 'duel.fighter', v(2, 0, 0), { hp: { current: 20, max: 30, temp: 0 } });
    const state = duelState([c, low, high], content);
    const e1 = act(state, content, { actor: 'c', action: 'preserveLife', targets: { entities: ['low'] } });
    expect(eventsOf(e1, 'healed')).toEqual([expect.objectContaining({ target: 'low', amount: 10 })]);
    expect(state.entities.low?.hp.current).toBe(15);
    const turn = state.combat?.turn;
    if (turn) turn.actionUsed = 0;
    const e2 = act(state, content, { actor: 'c', action: 'preserveLife', targets: { entities: ['high'] } });
    expect(eventsOf(e2, 'healed')).toEqual([]);
  });

  it('эффект kill: Exhaustion 6 убивает', () => {
    const c = fighter('c', 'duel.fighter', v(0, 0, 0));
    const state = duelState([c], content);
    const out: GameEvent[] = [];
    applyStatus(state, 'c', 'exhaustion', { level: 6 }, content, out);
    expect(state.entities.c?.life.state).toBe('dead');
    expect(eventsOf(out, 'life')).toEqual([expect.objectContaining({ who: 'c', state: 'dead' })]);
  });

  it('escapeGrapple: Сил (Атлетика) против Сл 8 + мод Сил + БМ схватившего', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0), { actions: ['escapeGrapple'] });
    const b = fighter('b', 'duel.brute', v(1, 0, 0));
    const state = duelState([f, b], content);
    applyStatus(state, 'f', 'grappled', { sourceId: 'b' }, content, []);
    giveTurn(state, 'f', content);
    expect(state.combat?.turn.movementLeft).toBe(0);
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 9),
    );
    const events = act(state, content, { actor: 'f', action: 'escapeGrapple', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll).toMatchObject({
      kind: 'check',
      who: 'f',
      ability: 'str',
      skill: 'athletics',
      target: { kind: 'DC', value: 12 },
      outcome: 'success',
    });
    expect(state.entities.f?.statuses).toEqual([]);
    // скорость вернулась — движение хода тоже
    expect(state.combat?.turn.movementLeft).toBe(9);
  });
});

describe('пауза в глубине: атака по возможности → Shield движущегося', () => {
  it('перемещение встаёт на паузу и продолжается после решения', () => {
    const w = fighter('w', 'duel.wizard', v(1.5, 0, 0), { reactions: ['shield'] });
    slots(w, [1]);
    const b = fighter('b', 'duel.brute', v(0, 0, 0));
    const state = duelState([w, b], content);
    arm(state, 'b', 'mainHand', 'longsword');
    arm(state, 'w', 'offHand', 'shield');
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 12),
    );
    const out: GameEvent[] = [];
    expect(resolveMove(state, { actor: 'w', path: [v(6, 0, 0)], kind: 'walk' }, content, undefined, out)).toBe(
      'paused',
    );
    expect(state.pendingReaction?.reaction).toBe('shield');
    expect(eventsOf(out, 'moved')).toHaveLength(1);
    const more: GameEvent[] = [];
    const r = resumeAfterReaction(
      state,
      { t: 'reaction', promptId: state.pendingReaction?.id ?? '', accept: true },
      content,
      undefined,
      more,
    );
    expect(r).toBe('continue');
    expect(eventsOf(more, 'damage')).toEqual([]);
    expect(eventsOf(more, 'moved')).toHaveLength(1);
    expect(state.entities.w?.pos).toEqual(v(6, 0, 0));
    expect(state.entities.w?.statuses.map((s) => s.statusId)).toEqual(['shieldSpell']);
    // 2024: ячейка, потраченная реакцией в свой ход, — единственная ячейка хода
    expect(state.combat?.turn.spellSlotSpentThisTurn).toBe(true);
  });

  it('в свой ход после потраченной ячейки Shield не предлагается', () => {
    const w = fighter('w', 'duel.wizard', v(1.5, 0, 0), { reactions: ['shield'] });
    slots(w, [2]);
    const b = fighter('b', 'duel.brute', v(0, 0, 0));
    const state = duelState([w, b], content);
    arm(state, 'b', 'mainHand', 'longsword');
    const turn = state.combat?.turn;
    if (turn) turn.spellSlotSpentThisTurn = true;
    reseed(
      state,
      seedWhere([20], (r) => r[0] === 12),
    );
    const out: GameEvent[] = [];
    expect(resolveMove(state, { actor: 'w', path: [v(6, 0, 0)], kind: 'walk' }, content, undefined, out)).toBe(
      'continue',
    );
    expect(eventsOf(out, 'reactionPrompt')).toEqual([]);
    expect(eventsOf(out, 'damage')).toHaveLength(1);
  });
});

describe('окончание статусов по событиям правил', () => {
  it('Hidden: Dash не снимает; атака-заклинание держит преимущество до attackRolled; не-атакующее снимает на actionDeclared', () => {
    const hiddenContent = {
      ...content,
      statuses: {
        ...content.statuses,
        invisible: {
          id: 'invisible',
          name: 'test.status.invisible.name',
          description: 'test.status.invisible.desc',
          source: 'test',
          license: 'project' as const,
          groups: ['condition' as const],
          modifiers: [
            {
              m: 'rollMode' as const,
              on: { roll: 'attack' as const, side: 'against' as const },
              mode: 'disadvantage' as const,
            },
            {
              m: 'rollMode' as const,
              on: { roll: 'attack' as const, side: 'by' as const },
              mode: 'advantage' as const,
            },
          ],
        },
        ...(content.statuses.hidden ? { hidden: { ...content.statuses.hidden, implies: ['invisible' as const] } } : {}),
      },
    };
    const w = fighter('w', 'duel.wizard', v(0, 0, 0), { actions: ['fireBolt', 'burningHands', 'dash'] });
    slots(w, [1]);
    const b = fighter('b', 'duel.brute', v(0, 0, 3));
    const state = duelState([w, b], hiddenContent);
    applyStatus(state, 'w', 'hidden', { sourceId: 'w' }, hiddenContent, []);

    act(state, hiddenContent, { actor: 'w', action: 'dash' });
    expect(state.entities.w?.statuses.map((s) => s.statusId)).toEqual(['hidden', 'dashing']);

    const turn = state.combat?.turn;
    if (turn) turn.actionUsed = 0;
    const attackEvents = act(state, hiddenContent, { actor: 'w', action: 'fireBolt', targets: { entities: ['b'] } });
    const attackRollIndex = attackEvents.findIndex((e) => e.t === 'roll');
    const attackRemoved = attackEvents.findIndex((e) => e.t === 'statusRemoved' && e.statusId === 'hidden');
    expect(eventsOf(attackEvents, 'roll')[0]?.roll).toMatchObject({ mode: 'advantage' });
    expect(attackRollIndex).toBeGreaterThan(-1);
    expect(attackRemoved).toBeGreaterThan(attackRollIndex);

    applyStatus(state, 'w', 'hidden', { sourceId: 'w' }, hiddenContent, []);
    if (turn) turn.actionUsed = 0;
    const saveEvents = act(state, hiddenContent, {
      actor: 'w',
      action: 'burningHands',
      targets: { direction: v(0, 0, 1) },
    });
    const saveRemoved = saveEvents.findIndex((e) => e.t === 'statusRemoved' && e.statusId === 'hidden');
    expect(saveRemoved).toBeGreaterThan(-1);
    expect(saveRemoved).toBeLessThan(saveEvents.findIndex((e) => e.t === 'roll'));
  });

  it('Help (assisted): проверка с преимуществом, статус кончается на ней (checkRolled)', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0), { actions: ['escapeGrapple'] });
    const b = fighter('b', 'duel.brute', v(1, 0, 0));
    const state = duelState([f, b], content);
    applyStatus(state, 'f', 'grappled', { sourceId: 'b' }, content, []);
    applyStatus(state, 'f', 'assisted', { sourceId: 'f' }, content, []);
    const events = act(state, content, { actor: 'f', action: 'escapeGrapple', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll).toMatchObject({ kind: 'check', mode: 'advantage' });
    expect(eventsOf(events, 'statusRemoved').map((e) => e.statusId)).toContain('assisted');
    expect(state.entities.f?.statuses.map((s) => s.statusId)).not.toContain('assisted');
  });

  it('Grappled кончается, когда схвативший уходит дальше 1,5 м', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0));
    const b = fighter('b', 'duel.brute', v(1, 0, 0));
    const state = duelState([b, f], content);
    applyStatus(state, 'f', 'grappled', { sourceId: 'b' }, content, []);
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'b', path: [v(5, 0, 0)], kind: 'walk' }, content, undefined, out);
    expect(eventsOf(out, 'statusRemoved').map((e) => e.statusId)).toEqual(['grappled']);
    expect(state.entities.f?.statuses).toEqual([]);
  });

  it('Grappled кончается, когда схвативший выбывает (0 хитов)', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0));
    const b = fighter('b', 'duel.brute', v(1, 0, 0), { hp: { current: 1, max: 30, temp: 0 } });
    const r = fighter('r', 'duel.rogue', v(1, 0, 1));
    const state = duelState([r, b, f], content);
    arm(state, 'r', 'mainHand', 'rapier');
    applyStatus(state, 'f', 'grappled', { sourceId: 'b' }, content, []);
    reseed(
      state,
      seedWhere([20], (x) => (x[0] ?? 0) >= 12 && (x[0] ?? 0) < 20),
    );
    act(state, content, { actor: 'r', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(state.entities.b?.hp.current).toBe(0);
    expect(state.entities.f?.statuses).toEqual([]);
  });
});

describe('длительности Vex и Help (наложение)', () => {
  it('Vex — до конца следующего хода атакующего', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0));
    const b = fighter('b', 'duel.brute', v(1, 0, 0));
    const state = duelState([f, b], content);
    arm(state, 'f', 'mainHand', 'rapier');
    reseed(
      state,
      seedWhere([20], (x) => (x[0] ?? 0) >= 10 && (x[0] ?? 0) < 20),
    );
    act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const ids = () => state.entities.b?.statuses.map((s) => s.statusId);
    expect(ids()).toEqual(['vexed']);
    tickStatuses(state, { phase: 'turnEnd', actor: 'f' }, content, []);
    tickStatuses(state, { phase: 'turnStart', actor: 'b' }, content, []);
    tickStatuses(state, { phase: 'turnEnd', actor: 'b' }, content, []);
    tickStatuses(state, { phase: 'turnStart', actor: 'f' }, content, []);
    expect(ids()).toEqual(['vexed']);
    tickStatuses(state, { phase: 'turnEnd', actor: 'f' }, content, []);
    expect(ids()).toEqual([]);
  });

  it('Help «отвлечь» — до начала следующего хода помогавшего', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0));
    const b = fighter('b', 'duel.brute', v(1, 0, 0));
    const state = duelState([f, b], content);
    act(state, content, { actor: 'f', action: 'help', variant: 'distract', targets: { entities: ['b'] } });
    const ids = () => state.entities.b?.statuses.map((s) => s.statusId);
    expect(ids()).toEqual(['distracted']);
    tickStatuses(state, { phase: 'turnEnd', actor: 'f' }, content, []);
    tickStatuses(state, { phase: 'turnStart', actor: 'b' }, content, []);
    tickStatuses(state, { phase: 'turnEnd', actor: 'b' }, content, []);
    expect(ids()).toEqual(['distracted']);
    tickStatuses(state, { phase: 'turnStart', actor: 'f' }, content, []);
    expect(ids()).toEqual([]);
  });
});
