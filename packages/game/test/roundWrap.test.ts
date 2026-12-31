import { type Command, isGameState, newTurnState, parseResume, registerEncounterHandlers } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { applySessionCommand, buildBattleScenario } from '../src';

function need<T>(value: T | undefined): T {
  if (value === undefined) throw Error('missing fixture');
  return value;
}

function match(bell: boolean, field: boolean) {
  const source = { kind: 'template', templateId: 'scout' } as const;
  const { state, content, map } = buildBattleScenario({
    arenaId: 'astralBridge',
    seed: 'round-wrap',
    preset: 'twilight',
    mode: 'pvp',
    ...(bell ? { objective: { kind: 'bell' as const } } : {}),
    alpha: ['a', 'ally'].map((slotId) => ({ slotId, source, team: 'alpha', controller: 'p1' })),
    beta: [{ slotId: 'b', team: 'beta', controller: 'p2', source }],
  });
  const b = need(state.combat);
  function order(ids: string[]) {
    b.order = ids.map((entityId, i) => ({ entityId, initiative: 18 - i, tiebreak: 0 }));
    b.index = ids.length - 1;
    b.turn = newTurnState(state, need(ids.at(-1)), content);
  }
  order(['a', 'ally', 'b']);
  if (field) {
    content.maps[state.mapId] = {
      ...map.def,
      field: { weather: 'sakura', allowed: ['sakura'], anchors: [], devices: [], patches: [] },
    };
    b.field = { weather: 'sakura', last20: 1, warnings: [], usedRound: {} };
    registerEncounterHandlers(content, {
      onRoundStart({ s }) {
        s.flags.roundHook = s.combat?.round ?? -1;
      },
      resolveField20(s) {
        s.flags.ticks = Number(s.flags.ticks ?? 0) + 1;
      },
    });
  }
  function apply(s = state, cmd: Command = { t: 'endTurn', actor: need(s.combat).turn.actorId }) {
    const result = applySessionCommand(s, cmd, content, map);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    return result;
  }
  return { state, content, b, order, apply };
}

describe.each([false, true])('round boundary (Third Bell: %s)', (bell) => {
  describe.each([false, true])('initiative 20: %s', (field) => {
    it.each([
      { dead: false, count: 1 },
      { dead: true, count: 1 },
      { dead: false, count: 3 },
      { dead: true, count: 3 },
    ])('selects the first surviving slot after $count expiries, corpse prefix: $dead', ({ dead, count }) => {
      const { state, order, apply } = match(bell, field);
      const ally = need(state.entities.ally);
      if (dead) ally.life.state = 'dead';
      const pets = Array.from({ length: count }, (_, i) => `pet${i}`);
      for (const id of pets) {
        state.entities[id] = {
          ...structuredClone(need(state.entities.a)),
          id,
          inventory: [],
          equipment: {},
          summon: { ownerId: 'a', sourceAction: 'summon', expiresAtRound: 2 },
        };
      }
      order([...(dead ? ['ally'] : []), ...pets, 'a', ...(dead ? [] : ['ally']), 'b']);
      const { events, state: next } = apply();
      expect(events.filter((e) => e.t === 'despawned')).toHaveLength(count);
      expect(events.filter((e) => e.t === 'roundStarted')).toMatchObject([{ round: 2 }]);
      expect(events.filter((e) => e.t === 'turnStarted')).toMatchObject([{ actor: 'a' }]);
      expect(next.combat).toMatchObject({ round: 2, index: Number(dead), turn: { actorId: 'a' } });
      expect(next.flags['bell.lastScoredRound']).toBe(bell ? 1 : undefined);
      expect(next.flags.roundHook).toBe(field ? 2 : undefined);
      expect(next.flags.ticks).toBe(field ? 1 : undefined);
      expect(next.combat?.field?.last20).toBe(field ? 2 : undefined);
      expect(isGameState(next)).toBe(true);
      expect(apply(next).state.combat?.turn.actorId).toBe(dead ? 'b' : 'ally');
    });
  });

  it('reselects after round-start casualties and ends combat when no slots remain', () => {
    const { content, apply } = match(bell, true);
    registerEncounterHandlers(content, {
      onRoundStart({ s }) {
        need(s.entities.a).life.state = 'dead';
      },
    });
    expect(apply().state.combat?.turn.actorId).toBe('ally');
    registerEncounterHandlers(content, {
      onRoundStart({ s }) {
        for (const c of Object.values(s.entities)) c.life.state = 'dead';
      },
    });
    const result = apply();
    expect(result.state.combat).toBeUndefined();
    expect(result.events.filter((e) => e.t === 'combatEnded')).toHaveLength(1);
    expect(result.events.some((e) => e.t === 'turnStarted')).toBe(false);
  });
});

describe('Third Bell reuses transactional turn advancement', () => {
  it('restores partial turns and keeps current reactions when switching back', () => {
    const { state, content, b, order, apply } = match(true, false);
    order(['b', 'ally', 'a']);
    b.index = 1;
    b.turn = newTurnState(state, 'ally', content);
    b.turn.actionUsed = 1;
    b.turn.movementLeft = 0.75;
    b.turn.bonusUsed = true;
    const switched = apply(state, { t: 'switchTurnActor', actor: 'a' }).state;
    need(switched.combat).turn.reactionUsed.ally = true;
    const restored = apply(switched, { t: 'switchTurnActor', actor: 'ally' }).state;
    expect(restored.combat?.turn).toMatchObject({
      actorId: 'ally',
      actionUsed: 1,
      movementLeft: 0.75,
      bonusUsed: true,
      reactionUsed: { ally: true },
    });
    expect(restored.combat?.groupTurns?.ally).toBeUndefined();
    expect(restored.flags['bell.lastScoredRound']).toBe(0);
  });

  it('replays a paused outgoing field tick without carrying nested RNG bias or scoring twice', () => {
    const { state, content, b, apply } = match(true, true);
    for (const slot of b.order) slot.initiative += 10;
    need(b.field).last20 = 0;
    const a = need(state.entities.a);
    a.reactions = ['brace'];
    const meta = { name: 'test', source: 'test', license: 'project', description: 'test' } as const;
    content.reactions = {
      ...content.reactions,
      brace: {
        ...meta,
        id: 'brace',
        window: 'beforeDamage',
        scope: 'self',
        if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
        cost: [{ res: 'reaction', amount: 1 }],
        prompt: 'ask',
        do: [{ e: 'tempHp', to: 'self', amount: 5 }],
      },
    };
    content.actions = {
      ...content.actions,
      pulse: {
        ...need(content.actions.fireball),
        id: 'pulse',
        resolution: { kind: 'auto' },
        outcomes: { always: [{ e: 'damage', to: 'target', type: 'force', amount: 1 }] },
      },
    };
    registerEncounterHandlers(content, {
      resolveField20(s, session, out, resolveAreas) {
        resolveAreas(s, session, { action: 'pulse', centers: [{ at: a.pos, anchor: 'a' }], sourceId: 'b' }, out);
      },
    });
    const paused = apply().state;
    expect(paused.flags['bell.lastScoredRound']).toBe(0);
    const prompt = need(paused.pendingReaction);
    const decision = { t: 'reaction', promptId: prompt.id, accept: true } as const;
    const expected = apply(paused, decision);
    paused.rng.bias = 'max';
    const snapshot = parseResume(prompt.resume).snapshot;
    snapshot.rng.bias = 'min';
    const replay = apply(paused, decision);
    expect(replay).toStrictEqual(expected);
    expect(snapshot.rng.bias).toBe('min');
    expect(replay.state.flags['bell.lastScoredRound']).toBe(1);
    expect(replay.state.combat).toMatchObject({ round: 2, turn: { actorId: 'a' } });
    expect(replay.events.filter((e) => e.t === 'turnStarted')).toHaveLength(1);
    expect(replay.events.filter((e) => e.t === 'roundStarted')).toHaveLength(1);
  });
});
