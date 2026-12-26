/**
 * Тесты живой сессии (`createSession`, A7): реальное ядро `@luprodo/rules`, ViewModels, ввод/таргетинг,
 * очередь подачи как барьер для хода ИИ, пауза ИИ на реакции игрока, `saveState` / `debug.load` / `dispose`.
 */
import type { GameEvent, GameState } from '@luprodo/rules';
import { applyCommand, applyStoryEffects, checkCombatEnd, mapView, queries } from '@luprodo/rules';
import { describe, expect, it, vi } from 'vitest';
import { createInputController } from '../src/client/input';
import { createLivePositions } from '../src/client/live';
import { createPresentationQueue } from '../src/client/presentation';
import { rulesAdapter } from '../src/rulesAdapter';
import { buildCheckpoint } from '../src/scenario/checkpoints';
import { createSession } from '../src/session';
import type { PresentationSink } from '../src/types';

function must<T>(x: T | undefined | null, msg = 'expected defined'): T {
  if (x === undefined || x === null) throw new Error(msg);
  return x;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flushMicrotasks = async (n = 8) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

describe('createSession (live)', () => {
  it('создаёт живую сессию (debug.mock === false) и работает с реальным хотбаром и ячейками', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      expect(s.debug.mock).toBe(false);
      expect(s.debug.seed).toBe('42');
      expect(s.debug.checkpoint).toBe('combat');
      expect(s.getState().mode).toBe('combat');

      const st = structuredClone(s.getState()) as GameState;
      const casterId = must(st.party.members.find((id) => st.entities[id]?.actions.includes('burningHands')));
      const combat = must(st.combat);

      // Ставим ход заклинателя, чтобы проверить доступность заговоров и заклинаний.
      const idx = combat.order.findIndex((o) => o.entityId === casterId);
      combat.index = idx;
      combat.turn.actorId = casterId;
      combat.turn.actionUsed = 0;
      combat.turn.bonusUsed = false;
      combat.turn.spellSlotSpentThisTurn = false;
      s.debug.load(st);

      const bar1 = s.vm.hotbar(casterId);
      const slots1 = bar1.tabs.flatMap((t) => t.slots);
      const fireBolt = slots1.find((x) => x.choice.action === 'fireBolt');
      const burningHands = slots1.find((x) => x.choice.action === 'burningHands');
      expect(fireBolt?.enabled).toBe(true);
      expect(burningHands?.enabled).toBe(true);

      // Тратим все ячейки заклинаний — burningHands отключается с причиной noSpellSlot, fireBolt остаётся доступным.
      const spent = structuredClone(s.getState()) as GameState;
      const slotRes = must(spent.entities[casterId]?.resources.spellSlot);
      slotRes.current = 0;
      slotRes.byLevel = slotRes.byLevel?.map(() => 0);
      s.debug.load(spent);

      const slots2 = s.vm.hotbar(casterId).tabs.flatMap((t) => t.slots);
      const fb2 = slots2.find((x) => x.choice.action === 'fireBolt');
      const bh2 = slots2.find((x) => x.choice.action === 'burningHands');
      expect(fb2?.enabled).toBe(true);
      expect(bh2?.enabled).toBe(false);
      expect(bh2?.reasons.some((r) => r.code === 'noSpellSlot')).toBe(true);
    } finally {
      s.dispose();
    }
  });

  it('vm.hoverInfo считает hitChance с учётом высоты/преимущества и таргетинга AoE-конуса', () => {
    const s = createSession({ checkpoint: 'aoe', seed: '42', autoAi: false });
    try {
      expect(s.input.mode.kind).toBe('targeting');
      expect(s.input.overlay.aoe?.valid).toBe(true);
      const hostilesInCone = (s.input.overlay.aoe?.affected ?? []).filter(
        (id) => s.getState().entities[id]?.faction === 'hostile',
      );
      expect(hostilesInCone.length).toBeGreaterThanOrEqual(2);

      // Проверяем hitChance при наведении стрелка с высоты (+2 к броску по highGroundAdvantage) против ровной земли.
      const st = structuredClone(s.getState()) as GameState;
      const archer = must(st.entities.ilvera);
      const target = must(Object.values(st.entities).find((e) => e.faction === 'hostile' && e.life.state === 'alive'));
      const combat = must(st.combat);
      archer.statuses = [];
      target.statuses = [];
      target.pos = { x: 16.25, y: 0, z: 20.25 };
      const idx = combat.order.findIndex((o) => o.entityId === archer.id);
      combat.index = idx;
      combat.turn.actorId = archer.id;
      combat.turn.actionUsed = 0;

      // На земле (обычный бросок без преимущества).
      archer.pos = { x: 16.25, y: 0, z: 12.25 };
      s.debug.load(st);
      s.input.beginAction({ action: 'rangedAttack' }, archer.id);
      s.input.pointerMove({ entity: target.id });
      const groundHover = must(s.vm.hoverInfo());
      const baseChance = must(groundHover.hitChance);
      expect(baseChance).toBeGreaterThan(0);
      expect(groundHover.highGround).toBe(false);

      // На галерее (+3 м, без преград по прямой линии обзора с края обвала).
      const high = structuredClone(st);
      must(high.entities[archer.id]).pos = { x: 10.75, y: 3, z: 28.25 };
      must(high.entities[target.id]).pos = { x: 10.75, y: 0, z: 22.25 };
      s.debug.load(high);
      s.input.beginAction({ action: 'rangedAttack' }, archer.id);
      s.input.pointerMove({ entity: target.id });
      const highHover = must(s.vm.hoverInfo());
      expect(highHover.highGround).toBe(true);
      expect(must(highHover.hitChance)).toBeGreaterThan(baseChance);

      // Преимущество (например, статус steadyAim) повышает hitChance по формуле 1 - (1 - p)^2.
      const coverAc = groundHover.cover === 'half' ? 2 : groundHover.cover === 'threeQuarters' ? 5 : 0;
      const advState = structuredClone(st);
      must(advState.entities[archer.id]).statuses.push({
        id: 'st_adv',
        statusId: 'steadyAim',
        sourceId: archer.id,
        appliedSeq: 1,
        duration: { until: 'endOfTurn', whose: archer.id, which: 'current' },
      });
      s.debug.load(advState);
      s.input.beginAction({ action: 'rangedAttack' }, archer.id);
      s.input.pointerMove({ entity: target.id });
      const advHover = must(s.vm.hoverInfo());
      const expectedAdv = queries.hitChance(
        advState,
        archer.id,
        target.id,
        s.content,
        { kind: 'rangedWeapon', itemId: archer.equipment.ranged },
        { ac: queries.ac(advState, target.id, s.content) + coverAc },
      );
      expect(must(advHover.hitChance)).toBeCloseTo(Math.max(0.05, Math.min(0.95, expectedAdv)), 5);
      expect(must(advHover.hitChance)).toBeCloseTo(1 - (1 - baseChance) ** 2, 5);
      expect(must(advHover.hitChance)).toBeGreaterThan(baseChance);
    } finally {
      s.dispose();
    }
  });

  it('presentation.idle() удерживает ход ИИ до завершения анимации', async () => {
    const gates: ReturnType<typeof deferred>[] = [];
    const presented: GameEvent[][] = [];
    const presenter: PresentationSink = {
      present(events) {
        presented.push(events);
        const d = deferred();
        gates.push(d);
        return d.promise;
      },
    };

    // Готовим состояние, где сразу после хода игрока ходит враг.
    const base = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    const st = structuredClone(base.getState()) as GameState;
    base.dispose();

    const combat = must(st.combat);
    const order = combat.order;
    const playerIdx = order.findIndex((o, i) => {
      const next = must(order[(i + 1) % order.length]);
      return st.entities[o.entityId]?.controller !== 'ai' && st.entities[next.entityId]?.controller === 'ai';
    });
    expect(playerIdx).toBeGreaterThanOrEqual(0);
    const playerId = must(order[playerIdx]).entityId;
    const aiId = must(order[(playerIdx + 1) % order.length]).entityId;
    combat.index = playerIdx;
    combat.turn.actorId = playerId;

    const s = createSession({ saveState: st, autoAi: true, presenter });
    try {
      const res = s.send({ t: 'endTurn', actor: playerId });
      expect(res.ok).toBe(true);
      expect(s.getState().combat?.turn.actorId).toBe(aiId);
      const seqRightAfterEndTurn = s.getState().seq;

      // Пока презентер не завершил пакет `endTurn`, ИИ обязан ждать!
      await flushMicrotasks();
      expect(s.getState().seq).toBe(seqRightAfterEndTurn);
      expect(s.getState().combat?.turn.actorId).toBe(aiId);
      expect(gates.length).toBeGreaterThan(0);

      // Отпускаем презентер по шагам — ИИ должен начать ходить.
      let steps = 0;
      while (s.getState().combat?.turn.actorId === aiId && steps++ < 20) {
        while (gates.length > 0) gates.shift()?.resolve();
        await flushMicrotasks();
      }
      expect(s.getState().seq).toBeGreaterThan(seqRightAfterEndTurn);
    } finally {
      while (gates.length > 0) gates.shift()?.resolve();
      s.dispose();
    }
  });

  it('pendingReaction игрока ставит ИИ на паузу и возобновляет его после ответа игрока', async () => {
    const base = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    const st = structuredClone(base.getState()) as GameState;
    const content = base.content;
    const map = base.map;
    base.dispose();

    // Настраиваем ситуацию: враг атакует игрока, а у игрока (Пим) реакция `shield` в режиме `ask`.
    const casterId = must(st.party.members.find((id) => st.entities[id]?.reactions.includes('shield')));
    const attacker = must(Object.values(st.entities).find((e) => e.faction === 'hostile' && e.life.state === 'alive'));
    const caster = must(st.entities[casterId]);
    const combat = must(st.combat);
    caster.reactionPolicy.shield = 'ask';
    caster.hp.current = caster.hp.max;
    // Оставляем только этого атакующего в живых, чтобы сценарий был предельно предсказуемым.
    for (const c of Object.values(st.entities)) {
      if (c.faction === 'hostile' && c.id !== attacker.id) {
        c.hp.current = 0;
        c.life.state = 'dead';
      }
      if (c.faction === 'party' && c.id !== casterId) {
        c.pos = { x: 4.25, y: 0, z: 6.25 };
      }
    }
    caster.pos = { x: 16.25, y: 0, z: 16.25 };
    attacker.pos = { x: 16.25, y: 0, z: 17.75 };
    const atkIdx = combat.order.findIndex((o) => o.entityId === attacker.id);
    combat.index = atkIdx;
    combat.turn.actorId = attacker.id;
    combat.turn.actionUsed = 0;
    combat.turn.bonusUsed = false;
    combat.turn.reactionUsed = {};

    // Подбираем сид так, чтобы атака врага гарантированно вызвала окно Shield у игрока.
    let stateWithTrigger: GameState | null = null;
    for (let i = 1; i <= 40; i++) {
      const probe = structuredClone(st);
      probe.rng = { seed: `shield-${i}`, s: [i * 11, i * 23, i * 37, i * 53] };
      const r = applyCommand(
        probe,
        { t: 'useAction', actor: attacker.id, action: 'meleeAttack', targets: { entities: [casterId] } },
        content,
        map,
      );
      if (r.ok && r.state.pendingReaction?.who === casterId) {
        stateWithTrigger = probe;
        break;
      }
    }
    const triggerState = must(stateWithTrigger);

    const s = createSession({ saveState: triggerState, autoAi: true });
    try {
      await flushMicrotasks(12);
      // ИИ атаковал и остановился в ожидании решения игрока!
      const paused = s.getState();
      expect(paused.pendingReaction?.who).toBe(casterId);
      const seqPaused = paused.seq;

      // Повторное ожидание не двигает состояние, пока игрок не ответит.
      await flushMicrotasks(8);
      expect(s.getState().seq).toBe(seqPaused);

      // Игрок отвечает на реакцию — ИИ автоматически завершает ход и передаёт управление игроку!
      const prompt = must(paused.pendingReaction);
      const reply = s.send({
        t: 'reaction',
        promptId: prompt.id,
        accept: true,
        ...(prompt.options?.[0] ? { option: prompt.options[0] } : {}),
      });
      expect(reply.ok).toBe(true);

      await flushMicrotasks(20);
      expect(s.getState().pendingReaction).toBeUndefined();
      const nextTurnActor = must(s.getState().combat?.turn.actorId);
      expect(nextTurnActor).not.toBe(attacker.id);
      expect(s.getState().entities[nextTurnActor]?.controller).not.toBe('ai');
    } finally {
      s.dispose();
    }
  });

  it('saveState, debug.load (очищает rng.bias) и dispose работают корректно', () => {
    const s1 = createSession({ checkpoint: 'start', seed: '77', autoAi: false });
    const snapshot = structuredClone(s1.getState()) as GameState;
    snapshot.rng.bias = 'max';
    s1.dispose();

    const s2 = createSession({ saveState: snapshot, autoAi: false });
    expect(s2.debug.checkpoint).toBeUndefined();
    expect(s2.debug.seed).toBe('77');
    expect(s2.getState().rng.bias).toBeUndefined();

    const another = structuredClone(s2.getState()) as GameState;
    another.rng.bias = 'min';
    another.flags.loadedMarker = true;
    s2.debug.load(another);
    expect(s2.getState().rng.bias).toBeUndefined();
    expect(s2.getState().flags.loadedMarker).toBe(true);
    expect(s2.debug.events()).toEqual([]);

    s2.dispose();
    const afterDispose = s2.send({
      t: 'moveTo',
      actor: s2.getState().party.leader,
      dest: { x: 16.25, y: 0, z: 8.25 },
    });
    expect(afterDispose.ok).toBe(false);
  });

  it('W2-01/W2-06/W2-07: halt on AI error, setAutoAi, dispose cleanup, and mapId check on debug.load', async () => {
    const base = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    const st = structuredClone(base.getState()) as GameState;
    base.dispose();

    const aiActor = must(Object.values(st.entities).find((e) => e.controller === 'ai' && e.life.state === 'alive'));
    const broken = structuredClone(st);
    broken.pendingReaction = {
      id: 'bad_prompt',
      who: aiActor.id,
      reaction: 'shield',
      window: 'afterRoll',
      trigger: {},
      resume: undefined,
    };

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const presenter: PresentationSink = { present: () => Promise.resolve() };
    const s = createSession({ saveState: broken, autoAi: false, presenter });
    try {
      const idleSpy = vi.spyOn(s.presentation, 'idle');
      let stateCalls = 0;
      let eventCalls = 0;
      s.subscribe(() => stateCalls++);
      s.onEvents(() => eventCalls++);

      // With autoAi disabled, AI does not run.
      await flushMicrotasks(8);
      expect(idleSpy).toHaveBeenCalledTimes(0);

      // Enabling autoAi starts the loop; failed reaction send sets haltedOnError (no microtask loop).
      s.setAutoAi?.(true);
      await flushMicrotasks(20);
      expect(idleSpy).toHaveBeenCalledTimes(1);

      expect(s.vm.aiHalted).toMatchObject({ actorId: aiActor.id, reason: expect.any(String) });
      expect(s.vm.initiative().aiHalted).toEqual(s.aiHalted);
      expect(stateCalls).toBe(1); // The UI sees the halt without a fabricated game event.
      expect(eventCalls).toBe(0);

      // Calling setAutoAi(true) again on the stuck state does not spin-loop.
      s.setAutoAi?.(true);
      await flushMicrotasks(20);
      expect(idleSpy).toHaveBeenCalledTimes(1);

      // Unexpected rejection in runAiLoop is caught cleanly, logged once, and halts scheduling.
      idleSpy.mockRejectedValueOnce(new Error('idle boom'));
      s.debug.load(broken);
      await flushMicrotasks(20);
      expect(errSpy).toHaveBeenCalledTimes(1);
      expect(idleSpy).toHaveBeenCalledTimes(2);
      await flushMicrotasks(20);
      expect(idleSpy).toHaveBeenCalledTimes(2);

      expect(s.aiHalted).toEqual({ actorId: aiActor.id, reason: 'aiLoopFailed' });
      expect(stateCalls).toBe(3); // Previous halt, reset and the new halt.
      const gate = deferred();
      s.presentation.attach({ present: () => gate.promise });
      s.presentation.enqueue([{ t: 'turnStarted', actor: aiActor.id, seq: broken.seq }]);
      s.retryAiStep?.();
      expect(idleSpy).toHaveBeenCalledTimes(2);
      gate.resolve();
      await flushMicrotasks(20);
      s.retryAiStep?.();
      s.retryAiStep?.();
      expect(s.aiHalted).toBeUndefined();
      await flushMicrotasks(20);
      expect(idleSpy).toHaveBeenCalledTimes(3);
      expect(s.aiHalted?.actorId).toBe(aiActor.id);
      expect(s.getState().seq).toBe(broken.seq);
      expect(eventCalls).toBe(0);

      // debug.load with wrong mapId throws game.unknownMap.
      const wrongMap = structuredClone(st);
      wrongMap.mapId = 'nonexistent_map';
      expect(() => s.debug.load(wrongMap)).toThrow('game.unknownMap');

      // A retry invalidated by a new epoch must never act on the replacement state.
      s.retryAiStep?.();
      s.setAutoAi?.(false);
      const beforeLoad = stateCalls;
      s.debug.load(st);
      expect(stateCalls).toBe(beforeLoad + 1);
      await flushMicrotasks(8);
      expect(s.aiHalted).toBeUndefined();
      expect(idleSpy).toHaveBeenCalledTimes(4);

      // dispose() clears subscribers and detaches presenter.
      const attachSpy = vi.spyOn(s.presentation, 'attach');
      s.dispose();
      expect(attachSpy).toHaveBeenCalledWith(null);
      expect(s.send({ t: 'endTurn', actor: must(st.combat?.turn.actorId) }).ok).toBe(false);
      expect(eventCalls).toBe(0);
    } finally {
      errSpy.mockRestore();
      s.dispose();
    }
  });

  it('W2-02: recursively strips rng.bias in nested pendingReaction.resume.snapshot (cycle-safe)', () => {
    const base = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    const st = structuredClone(base.getState()) as GameState;
    base.dispose();

    const inner = structuredClone(st);
    inner.rng.bias = 'max';
    const outer = structuredClone(st);
    outer.rng.bias = 'min';
    const pendingSnap = structuredClone(st);
    pendingSnap.rng.bias = 'max';
    type ResumeWithSnap = { snapshot?: GameState };
    const setResume = (target: GameState, resume: ResumeWithSnap, id: string) => {
      target.pendingReaction = {
        id,
        who: must(Object.values(st.entities)[0]).id,
        reaction: 'shield',
        window: 'afterRoll',
        trigger: {},
        resume: resume as unknown as NonNullable<GameState['pendingReaction']>['resume'],
      };
    };
    const getSnap = (target: GameState): GameState => {
      const resume = must(target.pendingReaction?.resume) as unknown as { snapshot: GameState };
      return resume.snapshot;
    };

    setResume(inner, { snapshot: pendingSnap }, 'p_inner');
    setResume(outer, { snapshot: inner }, 'p_outer');

    const s = createSession({ saveState: outer, autoAi: false });
    try {
      const loaded = s.getState();
      expect('bias' in loaded.rng).toBe(false);
      const r1 = getSnap(loaded);
      expect('bias' in r1.rng).toBe(false);
      const r2 = getSnap(r1);
      expect('bias' in r2.rng).toBe(false);

      // Cycle-safe: self-referential snapshot terminates without overflowing.
      const cyclic = structuredClone(st);
      const cycleResume: ResumeWithSnap = {};
      cyclic.rng.bias = 'max';
      setResume(cyclic, cycleResume, 'p_cycle');
      cycleResume.snapshot = cyclic;
      s.debug.load(cyclic);
      expect('bias' in s.getState().rng).toBe(false);
    } finally {
      s.dispose();
    }
  });

  it('W2-05: sets scene.outcome on defeat and endScene so loaded defeat save renders defeat', () => {
    const base = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    const defeatState = structuredClone(base.getState()) as GameState;
    const endState = structuredClone(base.getState()) as GameState;
    const content = base.content;
    const map = base.map;
    base.dispose();

    for (const c of Object.values(defeatState.entities)) {
      if (c.faction === 'party') {
        c.hp.current = 0;
        c.life.state = 'dead';
      }
    }
    const dDefeat = { s: defeatState, content, map: mapView(map, defeatState), out: [] as GameEvent[] };
    expect(checkCombatEnd(dDefeat)).toBe(true);
    expect(defeatState.mode).toBe('ended');
    expect(defeatState.flags['scene.outcome']).toBe('defeat');

    const loaded = createSession({ saveState: defeatState, autoAi: false });
    try {
      expect(loaded.vm.endScreen()?.outcome).toBe('defeat');
    } finally {
      loaded.dispose();
    }

    const dEnd = { s: endState, content, map: mapView(map, endState), out: [] as GameEvent[] };
    applyStoryEffects(dEnd, endState.party.leader, [{ e: 'endScene', outcome: 'customEnding' }]);
    expect(endState.flags['scene.outcome']).toBe('customEnding');
    expect(endState.mode).toBe('ended');
  });

  it('stages push/pull, blink and split OA walks until each individual move beat', async () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      let now = 0;
      const state = structuredClone(s.getState());
      const actor = state.party.leader;
      const live = createLivePositions({ getState: () => state, map: s.map, clock: () => now, onZone: () => {} });
      const path = [0, 3, 6, 3, 0, 9].map((x) => ({ x, y: 0, z: 0 }));
      const moves: GameEvent[] = (['walk', 'walk', 'forced', 'forced', 'teleport'] as const).map((kind, i) => ({
        t: 'moved',
        actor,
        seq: i + 1,
        path: path.slice(i, i + 2),
        cost: 0,
        kind,
      }));
      must(state.entities[actor]).pos = must(path.at(-1));
      live.add(moves, true);
      for (const [i, e] of moves.entries()) {
        expect(live.get(actor)).toMatchObject({ moving: false, pos: path[i] });
        live.begin([e]);
        expect(live.get(actor)?.moving).toBe(i !== 4);
        now += 1200;
        live.tick();
        await live.arrival(actor);
        expect(live.get(actor)?.pos).toEqual(path[i + 1]);
      }
      expect(live.isMoving()).toBe(false);
    } finally {
      s.dispose();
    }
  });

  it('W2-08/W2-09/W2-13/W2-15: timer cleanup, live reset semantics, destroyed prop skip, canonical checkpoint key', async () => {
    // W2-08: presentation queue clears activeTimer on flush() and reset().
    vi.useFakeTimers();
    try {
      const q = createPresentationQueue(0, 5000);
      q.attach({ present: () => new Promise<void>(() => {}) });
      q.enqueue([{ t: 'flag', seq: 1, key: 'a', value: true }]);
      expect(vi.getTimerCount()).toBe(1);
      q.flush();
      expect(vi.getTimerCount()).toBe(0);

      q.enqueue([{ t: 'flag', seq: 2, key: 'b', value: true }]);
      expect(vi.getTimerCount()).toBe(1);
      q.reset(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }

    // W2-09: live.reset() clears tracks, resolves waiters, does NOT fire onArrive callbacks.
    const base = createSession({ checkpoint: 'start', seed: '42', autoAi: false });
    const st = structuredClone(base.getState()) as GameState;
    const content = base.content;
    const map = base.map;
    base.dispose();

    const arrived: string[] = [];
    const live = createLivePositions({
      getState: () => st,
      map,
      clock: () => 0,
      onZone: () => {},
    });
    live.onArrive((id) => arrived.push(id));
    live.add([
      {
        t: 'moved',
        seq: 10,
        actor: st.party.leader,
        kind: 'walk',
        path: [
          { x: 0, y: 0, z: 0 },
          { x: 9, y: 0, z: 0 },
        ],
        cost: 9,
      },
    ]);
    const waiting = live.arrival(st.party.leader);
    expect(live.isMoving(st.party.leader)).toBe(true);
    live.reset();
    await waiting;
    expect(live.isMoving(st.party.leader)).toBe(false);
    expect(arrived).toEqual([]);

    // W2-13: showInteractables skips destroyed props.
    const interactableProp = must(map.def.props.find((p) => p.interact?.length));
    const destroyedState = structuredClone(st);
    destroyedState.props[interactableProp.id] = {
      ...destroyedState.props[interactableProp.id],
      destroyed: true,
    };
    const input = createInputController({
      getState: () => destroyedState,
      ctx: { content, map, adapter: rulesAdapter },
      send: () => ({ ok: false, reasons: [{ code: 'busy' }] }),
      hotbar: () => ({
        actorId: destroyedState.party.leader,
        tabs: [],
        quick: [],
        endTurn: { visible: false, enabled: false, reasons: [] },
      }),
    });
    input.reset();
    input.key('Tab');
    expect(input.overlay.highlights.some((h) => h.prop === interactableProp.id)).toBe(false);

    // W2-15: houseRules key order produces identical cached checkpoint.
    const cpA = buildCheckpoint('start', {
      seed: 'order-test',
      content,
      map,
      houseRules: { highGroundAdvantage: true, bonusActionPotions: false },
    });
    const cpB = buildCheckpoint('start', {
      seed: 'order-test',
      content,
      map,
      houseRules: { bonusActionPotions: false, highGroundAdvantage: true },
    });
    expect(cpA).toEqual(cpB);
  });
});
