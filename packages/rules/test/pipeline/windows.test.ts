/**
 * Окна реакций документа 11 §8 на всех путях урона и бросков: beforeAction, afterRoll (повторные проходы, полезность
 * по лучшему случаю), onHit, beforeDamage, afterDamage (авто-урон, Graze, поверхность), повторный вход (Riposte).
 */
import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from '../../src';
import { applyStatus, createRng, resolveMove, resumeAfterReaction, rollDie } from '../../src';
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

describe('afterDamage на любом уроне (Hellish Rebuke по форме)', () => {
  it('Magic Missile: реакция на урон от первого дротика — ответный урон заклинателю, один раз', () => {
    const w = fighter('w', 'duel.wizard', v(0, 0, 0), { actions: ['magicMissile'] });
    slots(w, [1]);
    const b = fighter('b', 'duel.brute', v(0, 0, 2), { reactions: ['rebuke'] });
    const state = duelState([w, b], content);
    const events = act(state, content, {
      actor: 'w',
      action: 'magicMissile',
      slotLevel: 1,
      targets: { entities: ['b', 'b', 'b'] },
    });
    expect(eventsOf(events, 'reactionUsed')).toEqual([expect.objectContaining({ who: 'b', reaction: 'rebuke' })]);
    const dmg = eventsOf(events, 'damage');
    expect(dmg.map((d) => d.target)).toEqual(['b', 'w', 'b', 'b']);
    expect(dmg[1]).toMatchObject({ target: 'w', source: 'b', amount: 5, type: 'fire' });
    expect(state.entities.w?.hp.current).toBe(25);
  });

  it('Graze: урон промаха открывает afterDamage', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0));
    const b = fighter('b', 'duel.brute', v(1, 0, 0), { reactions: ['rebuke'] });
    const state = duelState([f, b], content);
    arm(state, 'f', 'mainHand', 'greatsword');
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 2 && (r[0] ?? 0) <= 5),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('failure');
    expect(eventsOf(events, 'damage')).toEqual([
      expect.objectContaining({ target: 'b', source: 'f', amount: 3, type: 'slashing' }),
      expect.objectContaining({ target: 'f', source: 'b', amount: 5, type: 'fire' }),
    ]);
    expect(eventsOf(events, 'reactionUsed')).toEqual([expect.objectContaining({ who: 'b', reaction: 'rebuke' })]);
  });

  it('урон поверхности при входе открывает окна урона (temp HP из beforeDamage поглощает его)', () => {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0), { reactions: ['brace'] });
    const state = duelState([f], content);
    state.hazards.push({ id: 'h1', hazard: 'fire', center: v(3, 0, 0), radius: 1 });
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'f', path: [v(3, 0, 0)], kind: 'walk' }, content, undefined, out);
    expect(eventsOf(out, 'reactionUsed')).toEqual([expect.objectContaining({ who: 'f', reaction: 'brace' })]);
    expect(eventsOf(out, 'tempHp')).toEqual([expect.objectContaining({ target: 'f', amount: 5 })]);
    expect(state.entities.f?.hp.current).toBe(30);
  });
});

describe('окна beforeAction, onHit, beforeDamage', () => {
  /** Боец (+5) бьёт громилу (КД 14) длинным мечом; d20 = `d20`. */
  function duel(d20: number, reactions: { f?: string[]; b?: string[] }) {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0), { reactions: reactions.f ?? [] });
    const b = fighter('b', 'duel.brute', v(1, 0, 0), { reactions: reactions.b ?? [] });
    const state = duelState([f, b], content);
    arm(state, 'f', 'mainHand', 'longsword');
    arm(state, 'b', 'mainHand', 'longsword');
    reseed(
      state,
      seedWhere([20], (r) => r[0] === d20),
    );
    return state;
  }

  it('beforeAction: цель реагирует до броска — КД 14 + 5, 17 теперь промах', () => {
    const state = duel(12, { b: ['warding'] });
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(events.findIndex((e) => e.t === 'reactionUsed')).toBeLessThan(events.findIndex((e) => e.t === 'roll'));
    const roll = eventsOf(events, 'roll')[0]?.roll;
    expect(roll).toMatchObject({ total: 17, target: { kind: 'AC', value: 19 }, outcome: 'failure' });
  });

  it('onHit: после попадания до урона — отдельный урон излучением (раз в ход)', () => {
    const state = duel(15, { f: ['smite'] });
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const dmg = eventsOf(events, 'damage');
    expect(dmg.map((d) => d.type)).toEqual(['radiant', 'slashing']);
    expect(dmg[0]).toMatchObject({ target: 'b', source: 'f', amount: 4 });
  });

  it('beforeDamage: временные хиты до применения урона', () => {
    const state = duel(15, { b: ['brace'] });
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const used = events.findIndex((e) => e.t === 'reactionUsed');
    const dmgAt = events.findIndex((e) => e.t === 'damage');
    expect(used).toBeGreaterThan(-1);
    expect(used).toBeLessThan(dmgAt);
    const amount = eventsOf(events, 'damage')[0]?.amount ?? 0;
    expect(state.entities.b?.hp.current).toBe(30 - Math.max(0, amount - 5));
  });

  it('повторный вход: Riposte → ответный Riposte, реакции ограничивают цепочку', () => {
    // все броски — промахи (d20 = 2)
    const f = fighter('f', 'duel.fighter', v(0, 0, 0), { reactions: ['riposte'] });
    const b = fighter('b', 'duel.brute', v(1, 0, 0), { reactions: ['riposte'] });
    const state = duelState([b, f], content);
    arm(state, 'f', 'mainHand', 'longsword');
    arm(state, 'b', 'mainHand', 'longsword');
    reseed(
      state,
      seedWhere([20, 20, 20], (r) => r.every((x) => x === 2)),
    );
    const events = act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['f'] } });
    expect(eventsOf(events, 'roll').map((e) => [e.roll.who, e.roll.outcome])).toEqual([
      ['b', 'failure'],
      ['f', 'failure'],
      ['b', 'failure'],
    ]);
    expect(eventsOf(events, 'reactionUsed').map((e) => e.who)).toEqual(['f', 'b']);
    expect(state.combat?.turn.reactionUsed).toEqual({ f: true, b: true });
  });
});

describe('afterRoll: повторные проходы в порядке инициативы', () => {
  it('Precision Attack превращает промах в попадание — затем Parry защищающегося', () => {
    // порядок инициативы: громила, боец; ход бойца
    const b = fighter('b', 'duel.brute', v(1, 0, 0), { reactions: ['parry'] });
    const f = fighter('f', 'duel.fighter', v(0, 0, 0), {
      reactions: ['precision'],
      resources: { superiorityDice: { current: 4, max: 4 } },
    });
    const state = duelState([b, f], content);
    arm(state, 'f', 'mainHand', 'longsword');
    arm(state, 'b', 'mainHand', 'longsword');
    giveTurn(state, 'f', content);
    // d20 = 8 (итог 13 против КД 14), d8 = 1 или 2: Precision → 14–15 (попадание), Parry −2 → промах
    reseed(
      state,
      seedWhere([20, 8], (r) => r[0] === 8 && (r[1] ?? 9) <= 2),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    const prompt = eventsOf(events, 'reactionPrompt')[0]?.prompt;
    expect(prompt).toMatchObject({ who: 'f', reaction: 'precision', window: 'afterRoll' });
    const out: GameEvent[] = [];
    resumeAfterReaction(state, { t: 'reaction', promptId: prompt?.id ?? '', accept: true }, content, undefined, out);
    expect(eventsOf(out, 'reactionUsed').map((e) => e.reaction)).toEqual(['precision', 'parry']);
    const final = eventsOf(out, 'roll').at(-1)?.roll;
    expect(final?.mods.map((m) => m.label)).toEqual([
      'rules.ability.str',
      'rules.roll.proficiency',
      'rules.roll.reaction',
      'rules.roll.reaction',
    ]);
    expect(final?.outcome).toBe('failure');
    expect(eventsOf(out, 'damage')).toEqual([]);
  });
});

describe('полезность changesOutcome — по лучшему случаю, без подсмотра костей', () => {
  /** Боец (+5) с Precision Attack (d8) против громилы под Shield (КД 19); первые броски — d20 атаки и d8. */
  function precisionSetup(d20: number, d8: (n: number) => boolean): { state: GameState; seed: string } {
    const f = fighter('f', 'duel.fighter', v(0, 0, 0), {
      reactions: ['precision'],
      resources: { superiorityDice: { current: 4, max: 4 } },
    });
    const b = fighter('b', 'duel.brute', v(1, 0, 0));
    const state = duelState([f, b], content);
    arm(state, 'f', 'mainHand', 'longsword');
    applyStatus(state, 'b', 'shieldSpell', { sourceId: 'b' }, content, []);
    const seed = seedWhere([20, 8], (r) => r[0] === d20 && d8(r[1] ?? 0));
    reseed(state, seed);
    return { state, seed };
  }

  it('промах на 8 (11 против 19): максимум d8 меняет исход — запрос есть, хотя выпадет меньше; RNG проверкой не тронут', () => {
    const { state, seed } = precisionSetup(6, (n) => n < 8);
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'reactionPrompt')[0]?.prompt.reaction).toBe('precision');
    // до запроса из RNG взят только d20 атаки: проверка полезности костей не бросала
    const rng = createRng(seed);
    rollDie(rng, 20);
    expect(state.rng).toEqual(rng);
    const out: GameEvent[] = [];
    resumeAfterReaction(
      state,
      { t: 'reaction', promptId: state.pendingReaction?.id ?? '', accept: true },
      content,
      undefined,
      out,
    );
    expect(eventsOf(out, 'roll').at(-1)?.roll.outcome).toBe('failure');
    expect(eventsOf(out, 'damage')).toEqual([]);
    expect(state.entities.f?.resources.superiorityDice?.current).toBe(3);
  });

  it('промах на 9 (10 против 19): даже 8 на кости не поможет — не предлагается', () => {
    const { state } = precisionSetup(5, () => true);
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'roll')[0]?.roll).toMatchObject({ total: 10, outcome: 'failure' });
    expect(eventsOf(events, 'reactionPrompt')).toEqual([]);
    expect(state.entities.f?.resources.superiorityDice?.current).toBe(4);
  });
});
