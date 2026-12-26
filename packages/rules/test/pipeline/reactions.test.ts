import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src';
import { leavingReachProvokes, resolveMove, resumeAfterReaction, validateReactionDecision } from '../../src';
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

/** Волшебник (КД 12 + щит 2 = 14) с Shield; громила (атака +4) бьёт его длинным мечом. */
function shieldSetup(d20: number) {
  const b = fighter('b', 'duel.brute', v(1, 0, 0));
  const w = fighter('w', 'duel.wizard', v(0, 0, 0), { reactions: ['shield'] });
  slots(w, [2]);
  const state = duelState([b, w], content);
  arm(state, 'b', 'mainHand', 'longsword');
  arm(state, 'w', 'offHand', 'shield');
  reseed(
    state,
    seedWhere([20], (r) => r[0] === d20),
  );
  return state;
}

describe('окно afterRoll и Shield', () => {
  it('ask у персонажа игрока: pendingReaction и событие reactionPrompt; Shield превращает 17 против КД 14 в промах', () => {
    const state = shieldSetup(13);
    const events = act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    const roll = eventsOf(events, 'roll')[0]?.roll;
    expect(roll?.total).toBe(17);
    expect(roll?.target?.value).toBe(14);
    const prompt = eventsOf(events, 'reactionPrompt')[0]?.prompt;
    expect(prompt).toMatchObject({ who: 'w', reaction: 'shield', window: 'afterRoll', options: ['1'] });
    expect(prompt?.trigger.roll?.total).toBe(17);
    expect(state.pendingReaction?.id).toBe(prompt?.id);
    expect(eventsOf(events, 'damage')).toEqual([]);
    const id = prompt?.id ?? '';

    const out: GameEvent[] = [];
    const r = resumeAfterReaction(
      state,
      { t: 'reaction', promptId: id, accept: true, option: '1', nextPolicy: 'off' },
      content,
      undefined,
      out,
    );
    expect(r).toBe('continue');
    expect(state.entities.w?.reactionPolicy.shield).toBe('off');
    expect(state.pendingReaction).toBeUndefined();
    expect(out[0]?.seq).toBeGreaterThan(events[events.length - 1]?.seq ?? 0);
    expect(eventsOf(out, 'reactionUsed')).toEqual([expect.objectContaining({ who: 'w', reaction: 'shield' })]);
    expect(eventsOf(out, 'statusApplied').map((e) => e.statusId)).toEqual(['shieldSpell']);
    expect(eventsOf(out, 'damage')).toEqual([]);
    // событие броска — снимок; после реакции — повторное `roll` с тем же id и новым исходом
    expect(eventsOf(events, 'roll')[0]?.roll.outcome).toBe('success');
    const updated = eventsOf(out, 'roll')[0]?.roll;
    expect(updated).toMatchObject({ id: roll?.id, total: 17, target: { kind: 'AC', value: 19 }, outcome: 'failure' });
    expect(state.entities.w?.resources.spellSlot?.byLevel).toEqual([1]);
    expect(state.combat?.turn.reactionUsed.w).toBe(true);
    expect(state.entities.w?.hp.current).toBe(30);
  });

  it('reaction{accept:false} продолжает конвейер: попадание и урон', () => {
    const state = shieldSetup(13);
    const events = act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    const id = eventsOf(events, 'reactionPrompt')[0]?.prompt.id ?? '';
    const out: GameEvent[] = [];
    resumeAfterReaction(state, { t: 'reaction', promptId: id, accept: false }, content, undefined, out);
    expect(eventsOf(out, 'reactionUsed')).toEqual([]);
    expect(eventsOf(out, 'damage')).toHaveLength(1);
    expect(state.entities.w?.resources.spellSlot?.byLevel).toEqual([2]);
    expect(state.combat?.turn.reactionUsed.w).toBeUndefined();
  });

  it('при натуральной 20 (крит) Shield не предлагается — исход не меняется', () => {
    const state = shieldSetup(20);
    const events = act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    expect(eventsOf(events, 'reactionPrompt')).toEqual([]);
    expect(state.pendingReaction).toBeUndefined();
    expect(eventsOf(events, 'damage')[0]?.crit).toBe(true);
  });

  it('попадание с запасом (22 против 14 + 5) — Shield бесполезен и не предлагается', () => {
    const state = shieldSetup(18);
    const events = act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    expect(eventsOf(events, 'reactionPrompt')).toEqual([]);
    expect(eventsOf(events, 'damage')).toHaveLength(1);
  });

  it('промах — Shield не предлагается (if: outcome hit)', () => {
    const state = shieldSetup(3);
    const events = act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    expect(eventsOf(events, 'reactionPrompt')).toEqual([]);
  });

  it('политика auto — Shield без запроса; off — не срабатывает', () => {
    const auto = shieldSetup(13);
    const w = auto.entities.w;
    if (w) w.reactionPolicy = { shield: 'auto' };
    const e1 = act(auto, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    expect(eventsOf(e1, 'reactionPrompt')).toEqual([]);
    expect(eventsOf(e1, 'reactionUsed')).toHaveLength(1);
    expect(eventsOf(e1, 'damage')).toEqual([]);

    const off = shieldSetup(13);
    const w2 = off.entities.w;
    if (w2) w2.reactionPolicy = { shield: 'off' };
    const e2 = act(off, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    expect(eventsOf(e2, 'reactionUsed')).toEqual([]);
    expect(eventsOf(e2, 'damage')).toHaveLength(1);
  });

  it('решение по чужому запросу отклоняется', () => {
    const state = shieldSetup(13);
    act(state, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    expect(validateReactionDecision(state, { promptId: 'nope', accept: true }).ok).toBe(false);
    expect(
      validateReactionDecision(state, {
        promptId: state.pendingReaction?.id ?? '',
        accept: false,
        nextPolicy: 'invalid' as never,
      }).ok,
    ).toBe(false);
    expect(
      validateReactionDecision(state, { promptId: state.pendingReaction?.id ?? '', accept: true, option: '9' }).ok,
    ).toBe(false);
  });

  it('переигрывание детерминировано: продолжение даёт то же, что авто-решение', () => {
    const asked = shieldSetup(13);
    const e1 = act(asked, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    const out: GameEvent[] = [];
    resumeAfterReaction(
      asked,
      { t: 'reaction', promptId: eventsOf(e1, 'reactionPrompt')[0]?.prompt.id ?? '', accept: true },
      content,
      undefined,
      out,
    );
    const auto = shieldSetup(13);
    const w = auto.entities.w;
    if (w) w.reactionPolicy = { shield: 'auto' };
    act(auto, content, { actor: 'b', action: 'meleeAttack', targets: { entities: ['w'] } });
    // запрос занимает один seq — сравниваем всё, кроме номеров событий
    const view = (s: typeof asked) => ({
      rng: s.rng,
      hp: Object.values(s.entities).map((c) => c.hp),
      statuses: Object.values(s.entities).map((c) => c.statuses.map((x) => x.statusId)),
      slots: s.entities.w?.resources,
      turn: s.combat?.turn,
    });
    expect(view(asked)).toEqual(view(auto));
  });
});

describe('атаки по возможности', () => {
  function oaSetup() {
    const f = fighter('f', 'duel.fighter', v(1.5, 0, 0));
    const b = fighter('b', 'duel.brute', v(0, 0, 0));
    const state = duelState([f, b], content);
    arm(state, 'b', 'mainHand', 'longsword');
    arm(state, 'f', 'mainHand', 'warhammer');
    return state;
  }

  it('выход из досягаемости врага провоцирует атаку по возможности', () => {
    const state = oaSetup();
    expect(leavingReachProvokes(state, 'f', [v(1.5, 0, 0), v(6, 0, 0)], content).map((p) => p.by)).toEqual(['b']);
    const out: GameEvent[] = [];
    expect(resolveMove(state, { actor: 'f', path: [v(6, 0, 0)], kind: 'walk' }, content, undefined, out)).toBe(
      'continue',
    );
    const rolls = eventsOf(out, 'roll');
    expect(rolls).toHaveLength(1);
    expect(rolls[0]?.roll).toMatchObject({ kind: 'attack', who: 'b', against: 'f' });
    expect(eventsOf(out, 'reactionUsed')).toEqual([
      expect.objectContaining({ who: 'b', reaction: 'opportunityAttack' }),
    ]);
    const moved = eventsOf(out, 'moved');
    expect(moved).toHaveLength(2);
    // первый отрезок кончается на границе досягаемости (центры 2,5 м)
    expect(moved[0]?.path[moved[0].path.length - 1]?.x).toBeCloseTo(2.5, 1);
    expect(state.entities.f?.pos).toEqual(v(6, 0, 0));
    expect(state.combat?.turn.movementLeft).toBeCloseTo(9 - 4.5, 5);
    expect(state.combat?.turn.reactionUsed.b).toBe(true);
  });

  it('Disengage — без атак по возможности', () => {
    const state = oaSetup();
    act(state, content, { actor: 'f', action: 'disengage' });
    expect(leavingReachProvokes(state, 'f', [v(6, 0, 0)], content)).toEqual([]);
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'f', path: [v(6, 0, 0)], kind: 'walk' }, content, undefined, out);
    expect(eventsOf(out, 'roll')).toEqual([]);
    expect(state.entities.f?.pos).toEqual(v(6, 0, 0));
  });

  it('принудительное перемещение (Push) не провоцирует', () => {
    const state = oaSetup();
    const r = fighter('r', 'duel.rogue', v(0, 0, 1.2));
    state.entities.r = r;
    state.combat?.order.push({ entityId: 'r', initiative: 1, tiebreak: 0 });
    arm(state, 'r', 'mainHand', 'rapier');
    // ход громилы рядом с бойцом и плутом; боец бьёт молотом (Push) в свой ход
    giveTurn(state, 'f', content);
    reseed(
      state,
      seedWhere([20, 10], (x) => x[0] === 15),
    );
    const events = act(state, content, { actor: 'f', action: 'meleeAttack', targets: { entities: ['b'] } });
    expect(eventsOf(events, 'moved')).toEqual([expect.objectContaining({ actor: 'b', kind: 'forced' })]);
    expect(eventsOf(events, 'roll')).toHaveLength(1);
    expect(eventsOf(events, 'reactionUsed')).toEqual([]);
  });

  it('трата реакции — событие resource (reaction −1)', () => {
    const state = oaSetup();
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'f', path: [v(6, 0, 0)], kind: 'walk' }, content, undefined, out);
    expect(eventsOf(out, 'resource')).toEqual([expect.objectContaining({ who: 'b', res: 'reaction', delta: -1 })]);
  });

  it('политика off у реакции — предпросмотр пути её не показывает и атаки нет', () => {
    const state = oaSetup();
    const b = state.entities.b;
    if (b) b.reactionPolicy = { opportunityAttack: 'off' };
    expect(leavingReachProvokes(state, 'f', [v(6, 0, 0)], content)).toEqual([]);
    const out: GameEvent[] = [];
    resolveMove(state, { actor: 'f', path: [v(6, 0, 0)], kind: 'walk' }, content, undefined, out);
    expect(eventsOf(out, 'roll')).toEqual([]);
  });

  it('оружие Reach: досягаемость 3 м — выход из неё провоцирует', () => {
    const state = oaSetup();
    const b = state.entities.b;
    state.items['b.glaive'] = { id: 'b.glaive', defId: 'glaive' };
    if (b) b.equipment.mainHand = 'b.glaive';
    const f = state.entities.f;
    if (f) f.pos = v(3, 0, 0);
    // центры 3 м: от края до края 2 м ≤ 3 м — в досягаемости; выход — когда от края до края больше 3 м
    const provs = leavingReachProvokes(state, 'f', [v(3, 0, 0), v(8, 0, 0)], content);
    expect(provs.map((p) => p.by)).toEqual(['b']);
    expect(provs[0]?.at.x).toBeCloseTo(4, 1);
  });

  it('прыжок (move с provokes): атака по возможности в точке выхода, переносы — события moved', () => {
    const state = oaSetup();
    const f = state.entities.f;
    if (f) f.actions = [...f.actions, 'leap'];
    const events = act(state, content, { actor: 'f', action: 'leap', targets: { point: v(6, 0, 0) } });
    const moved = eventsOf(events, 'moved');
    expect(moved.map((m) => m.kind)).toEqual(['teleport', 'jump', 'jump']);
    expect(moved[1]?.path[1]?.x).toBeCloseTo(2.5, 1);
    const rollAt = events.findIndex((e) => e.t === 'roll');
    expect(rollAt).toBeGreaterThan(events.indexOf(moved[1] as GameEvent));
    expect(rollAt).toBeLessThan(events.indexOf(moved[2] as GameEvent));
    expect(eventsOf(events, 'roll')[0]?.roll).toMatchObject({ who: 'b', against: 'f' });
    expect(state.entities.f?.pos).toEqual(v(6, 0, 0));
  });

  it('вне боя — без атак по возможности', () => {
    const state = oaSetup();
    delete state.combat;
    expect(leavingReachProvokes(state, 'f', [v(6, 0, 0)], content)).toEqual([]);
  });
});
