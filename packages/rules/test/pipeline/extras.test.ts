import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src';
import { applyStatus, resolveMove, resumeAfterReaction } from '../../src';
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
  });
});
