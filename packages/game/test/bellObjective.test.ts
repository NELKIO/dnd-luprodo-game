import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  type Command,
  type Creature,
  findPath,
  footprintRadius,
  type GameEvent,
  isGameState,
  newTurnState,
  type StatusInstance,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  applySessionCommand,
  type BattleConfig,
  buildBattleScenario,
  createArchetypeDraft,
  createBattleSession,
  evaluateBellAtRoundEnd,
  validateBattleConfig,
} from '../src';

const source = { kind: 'template', templateId: 'scout' } as const;
const config: BattleConfig = {
  arenaId: 'astralBridge',
  seed: 'third-bell',
  preset: 'twilight',
  mode: 'pvp',
  objective: { kind: 'bell' },
  alpha: ['a', 'aa'].map((slotId) => ({ slotId, source, team: 'alpha', controller: 'p1' })),
  beta: [{ slotId: 'b', team: 'beta', controller: 'p2', source }],
};
const center = { x: 22, z: 17, y: 0 };
function status(c: Creature, statusId: string, params?: StatusInstance['params']) {
  const instance: StatusInstance = {
    statusId,
    id: statusId,
    sourceId: c.id,
    params,
    appliedSeq: 0,
    duration: 'permanent',
  };
  c.statuses.push(instance);
  return instance;
}
function match(objective = config.objective) {
  const scenario = buildBattleScenario({ ...config, objective });
  const { content, map } = scenario;
  let s = scenario.state;
  const get = (id: string) => {
    const c = s.entities[id];
    if (!c) throw Error(id);
    return c;
  };
  const combat = () => {
    if (!s.combat) throw Error('ended');
    return s.combat;
  };
  const b = combat();
  b.order.sort((u, v) => ['b', 'a', 'aa'].indexOf(u.entityId) - ['b', 'a', 'aa'].indexOf(v.entityId));
  b.index = 0;
  b.turn = newTurnState(s, 'b', content);
  const events: GameEvent[] = [];
  function send(cmd: Command = { t: 'endTurn', actor: combat().turn.actorId }) {
    const result = applySessionCommand(s, cmd, content, map);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    s = result.state;
    events.push(...result.events);
  }
  function round() {
    const n = combat().round;
    for (let i = 0; i < 8 && s.combat?.round === n; i++) send();
    expect(s.combat?.round).not.toBe(n);
  }
  return {
    get,
    send,
    round,
    events,
    content,
    map,
    get s() {
      return s;
    },
    evaluate: () => evaluateBellAtRoundEnd(s, content),
  };
}

function apexBell(seed: string, hero: 'classRogue' | 'classWizard') {
  const draft = createArchetypeDraft(hero, loadBundle(STAGE0_PACKS), { level: 20 });
  if (hero === 'classRogue') draft.subclassId = 'thief';
  const battle = createBattleSession(
    {
      ...config,
      mode: 'pve',
      localPlayerId: 'p1',
      seed,
      preset: 'sakura',
      alpha: [{ slotId: 'hero_0', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
      beta: [{ slotId: 'boss', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'bandit' } }],
    },
    { autoAi: false },
  );
  const send = (cmd: Command = { t: 'endTurn', actor: battle.getState().combat?.turn.actorId ?? '' }) => {
    const result = applySessionCommand(battle.getState(), cmd, battle.content, battle.map);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    expect(isGameState(result.state)).toBe(true);
    battle.debug.load(result.state);
    return result.state;
  };
  return { battle, send };
}

describe('Third Bell', () => {
  it.each(['bell2', 'bell3', 'bell4'])('executes each initiative slot exactly once in %s', (seed) => {
    const { battle, send } = apexBell(seed, 'classRogue');
    try {
      const entries = battle.vm.initiative().entries;
      expect(new Set(entries.map((e) => e.slotKey)).size).toBe(3);
      if (seed !== 'bell4')
        expect(entries.map((e) => e.initiative)).toEqual(seed === 'bell2' ? [29, 19, 18] : [18, 17, 8]);
      const normal = entries.filter((e) => !e.slotKey.endsWith(':reflexes'));
      expect(normal).toHaveLength(2);
      for (const [round, order] of [
        [1, entries],
        [2, normal],
      ] as const) {
        for (const [i, expected] of order.entries()) {
          const vm = battle.vm.initiative();
          expect(vm.round).toBe(round);
          expect(vm.entries).toHaveLength(order.length);
          expect(vm.entries.find((e) => e.current)?.slotKey).toBe(expected.slotKey);
          expect(vm.entries.map((e) => e.acted)).toEqual(order.map((_, j) => j < i));
          send();
        }
        expect(battle.getState().flags['bell.lastScoredRound']).toBe(round);
      }
    } finally {
      battle.dispose();
    }
  });
  it('bell2: exhausts Time Stop before advancing or scoring and keeps every snapshot valid', () => {
    const { battle, send } = apexBell('bell2', 'classWizard');
    try {
      const actor = 'hero_0';
      let s = send({ t: 'useAction', actor, action: 'timeStop', slotLevel: 9, targets: {} });
      for (let remaining = 2; remaining >= 0; remaining--) {
        expect(s.combat?.extraTurns).toMatchObject({ actorId: actor, remaining });
        expect(s.combat?.turn.actorId).toBe(actor);
        expect(s.flags['bell.lastScoredRound']).toBe(0);
        s = send();
      }
      expect(s.combat?.extraTurns).toBeUndefined();
      expect(s.combat?.turn.actorId).toBe('boss');
      expect(send().combat?.round).toBe(2);
    } finally {
      battle.dispose();
    }
  });
  it('uses the sanctuary floor, symmetric reachable approaches and opt-in config only', () => {
    const m = match();
    expect(m.s.flags).toMatchObject({
      'bell.active': true,
      'bell.centerX': 22,
      'bell.centerY': 0,
      'bell.centerZ': 17,
      'bell.radius': 3,
      'bell.target': 3,
      'bell.maxRounds': 5,
      'bell.lastScoredRound': 0,
      'bell.controller': 'empty',
    });
    const distance = (c: Creature) => findPath(m.map, c.pos, center, { radius: footprintRadius(c.size) })?.length;
    expect(distance(m.get('a'))).toBeGreaterThan(10);
    expect(distance(m.get('a'))).toBeCloseTo(distance(m.get('b')) ?? 0, 1);
    for (const changes of [
      { arenaId: 'academyHall' },
      { mode: 'spectate' as const },
      { objective: { kind: 'bell' as const, radius: NaN } },
      { objective: { kind: 'bell' as const, targetScore: -1 } },
    ])
      expect(validateBattleConfig({ ...config, ...changes }, m.content).ok).toBe(false);
    expect(buildBattleScenario({ ...config, objective: undefined }).state.flags).not.toHaveProperty('bell.active');
  });
  it('does not count heads, does not mutate the input and never scores twice', () => {
    const m = match();
    for (const c of Object.values(m.s.entities)) c.pos = { ...center };
    const scored = m.evaluate();
    expect(scored.flags).toMatchObject({
      'bell.controller': 'contested',
      'bell.scoreAlpha': 0,
      'bell.scoreBeta': 0,
      'bell.lastScoredRound': 1,
    });
    expect(m.s.flags['bell.lastScoredRound']).toBe(0);
    expect(evaluateBellAtRoundEnd(scored, m.content)).toBe(scored);
  });
  it.each(['banished', 'maze', 'incapacitated', 'paralyzed'])('ignores %s', (id) => {
    const m = match();
    const a = m.get('a');
    a.pos = center;
    status(a, id);
    expect(m.evaluate().flags['bell.controller']).toBe('empty');
  });
  it('excludes summons, late joiners, fled and downed fighters; checks both distance limits', () => {
    const m = match();
    const a = m.get('a');
    a.pos = center;
    m.s.entities.extra = { ...a, id: 'extra' };
    a.summon = { ownerId: 'aa', sourceAction: 'summon' };
    expect(m.evaluate().flags['bell.scoreAlpha']).toBe(0);
    delete a.summon;
    a.fled = true;
    expect(m.evaluate().flags['bell.scoreAlpha']).toBe(0);
    a.fled = false;
    a.life.state = 'downed';
    expect(m.evaluate().flags['bell.scoreAlpha']).toBe(0);
    a.life.state = 'alive';
    a.pos = { ...center, x: 25.0000005, y: 0.6 };
    expect(m.evaluate().flags['bell.scoreAlpha']).toBe(1);
    a.pos.x = 25.000002;
    expect(m.evaluate().flags['bell.scoreAlpha']).toBe(0);
    a.pos.x = 22;
    a.pos.y = 0.601;
    expect(m.evaluate().flags['bell.scoreAlpha']).toBe(0);
  });
  it('scores the original side while dominated and hides invisible presence on both sides of the edge', () => {
    const m = match();
    const b = m.get('b');
    b.faction = 'party';
    status(b, 'dominated', { origFaction: 'hostile' });
    status(b, 'invisible');
    expect(m.evaluate().flags['bell.controller']).toBe('hidden');
    b.pos = center;
    expect(m.evaluate().flags).toMatchObject({ 'bell.scoreBeta': 1, 'bell.controller': 'hidden' });
  });
  it('does not score when shared initiative switches to or from the last slot', () => {
    const m = match();
    m.get('a').pos = center;
    m.send();
    for (const actor of ['aa', 'a', 'aa']) m.send({ t: 'switchTurnActor', actor });
    m.send();
    expect(m.s.flags['bell.scoreAlpha']).toBe(0);
    m.send();
    expect(m.s.flags['bell.scoreAlpha']).toBe(1);
    expect(m.s.combat?.round).toBe(2);
    expect(evaluateBellAtRoundEnd(m.evaluate(), m.content).flags['bell.scoreAlpha']).toBe(2);
  });
  it('does not skip an unfinished ally when the switched-in last actor falls', () => {
    const m = match();
    m.get('a').pos = center;
    m.send();
    m.send({ t: 'switchTurnActor', actor: 'aa' });
    m.get('aa').life.state = 'downed';
    m.send();
    expect(m.s.combat?.turn.actorId).toBe('a');
    expect(m.s.flags['bell.lastScoredRound']).toBe(0);
    m.send();
    expect(m.s.flags['bell.scoreAlpha']).toBe(1);
    expect(m.s.combat?.round).toBe(2);
  });
  it('awards the point after a forced shove by the last actor, not before', () => {
    const m = match();
    m.send();
    m.send();
    const actor = m.get('aa');
    actor.pos = { ...center, x: 23 };
    actor.actions.push('shove');
    actor.abilities.str = 30;
    const target = m.get('b');
    target.pos = { ...center, x: 24.5 };
    target.abilities.str = target.abilities.dex = 1;
    m.s.houseRules.shoveAsBonusAction = false;
    m.send({ t: 'useAction', actor: 'aa', action: 'shove', variant: 'shovePush', targets: { entities: ['b'] } });
    expect(m.events.some((e) => e.t === 'moved' && e.kind === 'forced')).toBe(true);
    expect(m.get('b').pos.x).toBeGreaterThan(25);
    expect(m.s.flags['bell.scoreAlpha']).toBe(0);
    m.send();
    expect(m.s.flags['bell.scoreAlpha']).toBe(1);
  });
  it.each([true, false])('waits for the final hazard reaction before scoring or eliminating (accept=%s)', (accept) => {
    const m = match({ kind: 'bell', targetScore: 1 });
    m.send();
    m.send();
    m.get('a').life.state = 'dead';
    const last = m.get('aa');
    last.pos = center;
    last.hp.current = 1;
    last.reactions.push('brace');
    last.reactionPolicy.brace = 'ask';
    const meta = { name: 'brace', source: 'test', license: 'project', description: 'brace' } as const;
    m.content.reactions = {
      ...m.content.reactions,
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
    m.content.hazards = {
      ...m.content.hazards,
      flame: {
        ...meta,
        id: 'flame',
        layer: 'ground',
        onTurnEnd: [{ e: 'damage', to: 'target', amount: 4, type: 'fire' }],
      },
    };
    m.s.hazards.push({ id: 'h', hazard: 'flame', ownerId: 'b', center, radius: 1 });
    m.send();
    const prompt = m.s.pendingReaction;
    expect.assert(prompt);
    expect(m.evaluate()).toBe(m.s);
    expect(m.s.flags['bell.scoreAlpha']).toBe(0);
    expect(m.s.combat?.round).toBe(1);
    m.send({ t: 'reaction', promptId: prompt.id, accept });
    expect(m.s.pendingReaction).toBeUndefined();
    expect(m.s.flags).toMatchObject({
      'scene.outcome': accept ? 'victory' : 'betaVictory',
      'bell.scoreAlpha': Number(accept),
      'bell.lastScoredRound': Number(accept),
    });
    expect(m.events.filter((e) => e.t === 'combatEnded')).toHaveLength(1);
    expect(m.events.some((e) => e.t === 'roundStarted')).toBe(false);
  });
  it('scores BEFORE first-turn status expiry; elimination takes priority', () => {
    const m = match();
    const b = m.get('b');
    b.pos = center;
    status(b, 'incapacitated').duration = { rounds: 1 };
    m.round();
    expect(m.s.flags).toMatchObject({ 'bell.scoreBeta': 0, 'bell.controller': 'beta' });
    m.send();
    m.send();
    m.get('b').life.state = 'dead';
    m.get('aa').pos = center;
    m.send();
    expect(m.s.flags).toMatchObject({ 'scene.outcome': 'victory', 'bell.scoreAlpha': 0, 'bell.lastScoredRound': 1 });
    expect(m.events.filter((e) => e.t === 'combatEnded')).toHaveLength(1);
  });
  it('ends a Beta win before round four, with no XP or duplicate end', () => {
    const m = match();
    m.get('b').pos = center;
    const xp = m.s.xp;
    for (let i = 0; i < 3; i++) m.round();
    expect(m.s.mode).toBe('ended');
    expect(m.s.combat).toBeUndefined();
    expect(m.s.xp).toBe(xp);
    expect(m.s.flags).toMatchObject({ 'scene.outcome': 'betaVictory', 'bell.scoreBeta': 3 });
    expect(m.events.filter((e) => e.t === 'combatEnded')).toHaveLength(1);
    expect(m.events.filter((e) => e.t === 'roundStarted')).toHaveLength(2);
  });
  it('ends a local PvE objective win by an AI Beta with the correct side', () => {
    const { state, content, map } = buildBattleScenario({
      ...config,
      mode: 'pve',
      beta: config.beta.map((b) => ({ ...b, controller: 'ai' })),
      objective: { kind: 'bell', targetScore: 1 },
    });
    const beta = state.entities.b;
    expect.assert(beta);
    beta.pos = center;
    let next = state;
    for (let i = 0; i < 3; i++) {
      const actor = next.combat?.turn.actorId;
      expect.assert(actor);
      const res = applySessionCommand(next, { t: 'endTurn', actor }, content, map);
      expect.assert(res.ok);
      next = res.state;
    }
    expect(next.mode).toBe('ended');
    expect(next.flags).toMatchObject({ 'scene.outcome': 'betaVictory', 'bell.scoreBeta': 1 });
  });
  it('uses one overtime then draws at 0:0 without a defeat', () => {
    const m = match();
    for (let i = 0; i < 5; i++) m.round();
    expect(m.s.combat?.round).toBe(6);
    m.round();
    expect(m.s.flags).toMatchObject({
      'scene.outcome': 'draw',
      'bell.scoreAlpha': 0,
      'bell.scoreBeta': 0,
      'bell.lastScoredRound': 6,
    });
    expect(m.s.mode).toBe('ended');
    expect(m.s.combat).toBeUndefined();
    expect(m.events.some((e) => e.t === 'combatEnded' && e.result === 'defeat')).toBe(false);
  });
  it('uses the points leader at the cap with custom geometry and target', () => {
    const m = match({ kind: 'bell', maxRounds: 2, targetScore: 4, center: { x: 21, z: 18 }, radius: 1 });
    m.get('a').pos = { ...center, x: 21, z: 18 };
    m.round();
    m.get('a').pos = { ...center, x: 23 };
    m.round();
    expect(m.s.flags).toMatchObject({ 'scene.outcome': 'victory', 'bell.scoreAlpha': 1 });
  });
});
