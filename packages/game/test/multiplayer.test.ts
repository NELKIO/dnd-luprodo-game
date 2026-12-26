import type { Command, GameState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  type BattleConfig,
  type BattleSession,
  buildBattleScenario,
  chooseAiCommand,
  chooseAiReaction,
  createBattleSession,
  createDefaultDraft,
  createMemoryRoomRelay,
  createMultiplayerTransport,
  type MultiplayerMessage,
  type SocketLike,
  stateHash,
} from '../src';

const config: BattleConfig = {
  arenaId: 'trialCourtyard',
  mode: 'pvp',
  preset: 'sakura',
  seed: 'net',
  alpha: [{ team: 'alpha', slotId: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'scout' } }],
  beta: [{ team: 'beta', slotId: 'beta', controller: 'p2', source: { kind: 'template', templateId: 'scout' } }],
};
function client(socket: SocketLike, playerId: string, battle = config) {
  const { content, map } = buildBattleScenario(battle);
  let session: BattleSession;
  const transport = createMultiplayerTransport(socket, { content, map, playerId, getState: () => session.getState() });
  session = createBattleSession({ ...battle, localPlayerId: playerId }, { transport });
  return { session, transport };
}
function actor(state: GameState) {
  const id = state.pendingReaction?.who ?? state.combat?.turn.actorId;
  if (!id) throw new Error('not in combat');
  const c = state.entities[id];
  if (!c) throw new Error('no actor');
  return c;
}
function next(s: BattleSession) {
  const state = s.getState();
  const c = actor(state);
  const cmd = state.pendingReaction
    ? chooseAiReaction(state, s.content, s.map, { anyController: true })
    : chooseAiCommand(state, c.id, s.content, s.map);
  if (!cmd) throw new Error('missing command');
  expect(s.send(cmd).ok).toBe(true);
}
function transmit(socket: SocketLike, message: MultiplayerMessage) {
  socket.send(JSON.stringify(message));
}

describe('Authoritative multiplayer room', () => {
  it('rejects forged identities, attempts to play other turns, malformed commands, and replay', () => {
    const relay = createMemoryRoomRelay();
    relay.start(config);
    const p1 = relay.connect('p1'),
      p2 = relay.connect('p2');
    const rejections: MultiplayerMessage[] = [];
    p1.onMessage((data) => rejections.push(JSON.parse(data)));
    const current = relay.getState();
    if (!current) throw new Error();
    if (actor(current).controller === 'p1')
      transmit(p1, { t: 'submitCommand', playerId: 'p1', seq: 1, cmd: { t: 'endTurn', actor: 'alpha' } });
    const state = relay.getState();
    if (!state) throw new Error();
    const seq = relay.seq + 1;
    for (const [playerId, cmd] of [
      ['p1', { t: 'endTurn', actor: 'beta' }],
      ['p2', { t: 'endTurn', actor: 'beta' }],
      ['p1', { t: 'setHouseRules', houseRules: { karmicDice: true } }],
      ['p1', { t: 'moveTo', actor: 'alpha', dest: null }],
    ] as const) {
      transmit(p1, { t: 'submitCommand', playerId, cmd: cmd as Command, seq });
      expect(rejections.at(-1)?.t).toBe('commandRejected');
    }
    expect(relay.getState()).toEqual(state);
    const legal: MultiplayerMessage = { t: 'submitCommand', playerId: 'p2', cmd: { t: 'endTurn', actor: 'beta' }, seq };
    transmit(p2, legal);
    p2.onMessage((data) => rejections.push(JSON.parse(data)));
    transmit(p2, legal);
    expect(rejections.at(-1)).toMatchObject({ t: 'commandRejected', reasons: [{ code: 'wrongSequence' }] });
    expect(relay.seq).toBe(seq);
    p1.close();
    p2.close();
  });
  it('replicates a complete multi-turn duel, presentation, history and reconnect snapshots byte-for-byte', () => {
    const relay = createMemoryRoomRelay({ config });
    const p1 = client(relay.connect('p1'), 'p1').session;
    let p2 = client(relay.connect('p2'), 'p2').session;
    let shown = 0;
    let received = 0;
    p1.presentation.subscribe((p) => {
      if (p.phase === 'done') shown += p.events.length;
    });
    p1.onEvents((e) => {
      received += e.length;
    });
    const initial = p1.debug.events().length;
    for (let i = 0; i < 100 && p1.getState().combat; i++) {
      const c = actor(p1.getState());
      const [local, remote] = c.controller === 'p1' ? [p1, p2] : [p2, p1];
      if (!p1.getState().pendingReaction) {
        expect(local.input.actor).toBe(c.id);
        expect(remote.input.actor).toBeUndefined();
        expect(remote.vm.hotbar(c.id).endTurn.enabled).toBe(false);
        expect(remote.vm.portrait(c.id)?.isTurn).toBe(false);
        expect(remote.vm.resources(c.id).isTurn).toBe(false);
        expect(remote.send({ t: 'endTurn', actor: c.id }).ok).toBe(false);
      }
      // Guarantee several complete turns even with a lethal first volley on this seed.
      if (i < 4) expect(local.send({ t: 'endTurn', actor: c.id }).ok).toBe(true);
      else next(local);
      if (i === 2) {
        p2.dispose();
        p2 = client(relay.connect('p2'), 'p2').session;
      }
      expect(JSON.stringify(p2.getState())).toBe(JSON.stringify(p1.getState()));
      expect(JSON.stringify(relay.getState())).toBe(JSON.stringify(p1.getState()));
      expect(JSON.stringify(p1.debug.events())).toBe(JSON.stringify(p2.debug.events()));
    }
    expect(p1.getState().mode).toBe('ended');
    expect(p1.debug.events().filter((e) => e.t === 'turnStarted').length).toBeGreaterThan(1);
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBe(received);
    expect(received + initial).toBe(p1.debug.events().length);
    p1.dispose();
    p2.dispose();
  });
  it('accepts a restarted server, ignores redundant snapshots and unlocks after bad retries', () => {
    const { state, events, content, map } = buildBattleScenario(config);
    const c = actor(state);
    let receive: (data: string) => void = () => {};
    let requests = 0;
    const transport = createMultiplayerTransport(
      {
        send(data) {
          const message = JSON.parse(data);
          if (message.t === 'resyncRequest') expect(message.resyncId).toBe(++requests);
        },
        onMessage(fn) {
          receive = fn;
          return () => {};
        },
        close() {},
      },
      { content, map, playerId: c.controller, getState: () => state },
    );
    let resets = 0;
    transport.onRemoteEvents(() => {
      throw new Error('subscriber');
    });
    transport.onRemoteEvents(() => {
      resets++;
    });
    transport.onDesync(() => {
      throw new Error('observer');
    });
    const snapshot = (seq: number, hash = stateHash(state), resyncId?: number) =>
      receive(JSON.stringify({ t: 'resyncState', seq, resyncId, state, events, stateHash: hash }));
    snapshot(5);
    snapshot(4);
    transport.resync();
    snapshot(4);
    snapshot(4, undefined, requests - 1);
    expect(resets).toBe(1);
    expect(transport.submit({ t: 'endTurn', actor: c.id }).ok).toBe(false);
    snapshot(0, undefined, requests);
    expect(resets).toBe(2);
    const cmd = { t: 'endTurn', actor: c.id } as const;
    expect(transport.submit(cmd).ok).toBe(true);
    snapshot(0);
    expect(resets).toBe(2);
    transport.resync();
    snapshot(0, 'wrong');
    snapshot(0, 'wrong');
    expect(requests).toBe(4);
    expect(transport.submit(cmd).ok).toBe(true);
    transport.dispose();
  });
  it('delivers to later listeners, peers and queued replies despite a listener throwing', () => {
    const relay = createMemoryRoomRelay({ config });
    const one = relay.connect('p1'),
      two = relay.connect('p2');
    const seen: string[] = [];
    one.onMessage((data) => {
      if (JSON.parse(data).t === 'commandBroadcast') transmit(one, { t: 'ping', nonce: 'test' });
      throw new Error('broken listener');
    });
    one.onMessage((data) => seen.push(`one:${JSON.parse(data).t}`));
    two.onMessage((data) => seen.push(`two:${JSON.parse(data).t}`));
    const state = relay.getState();
    if (!state) throw new Error();
    const c = actor(state);
    transmit(c.controller === 'p1' ? one : two, {
      t: 'submitCommand',
      playerId: c.controller,
      seq: 1,
      cmd: { t: 'endTurn', actor: c.id },
    });
    expect(seen).toEqual(['one:commandBroadcast', 'two:commandBroadcast', 'one:pong']);
    one.close();
    two.close();
  });
  it('detects local divergence and restores the remote state including its log', () => {
    const relay = createMemoryRoomRelay({ config });
    const a = client(relay.connect('p1'), 'p1'),
      b = client(relay.connect('p2'), 'p2');
    const [sender, recipient] = actor(a.session.getState()).controller === 'p1' ? [a, b] : [b, a];
    let mismatches = 0;
    recipient.transport.onDesync(() => {
      mismatches++;
    });
    const state = structuredClone(recipient.session.getState());
    state.flags.diverged = true;
    recipient.session.debug.load(state);
    next(sender.session);
    expect(mismatches).toBe(1);
    expect(stateHash(recipient.session.getState())).toBe(stateHash(sender.session.getState()));
    expect(recipient.session.debug.events()).toEqual(sender.session.debug.events());
    a.session.dispose();
    b.session.dispose();
  });
  it('does not re-apply optimistic events when delayed ACKs arrive', () => {
    const relay = createMemoryRoomRelay({ config });
    const state = relay.getState();
    if (!state) throw new Error();
    const c = actor(state);
    const socket = relay.connect(c.controller);
    const delayed: (() => void)[] = [];
    const wrapper: SocketLike = {
      ...socket,
      onMessage(fn) {
        return socket.onMessage((data) => delayed.push(() => fn(data)));
      },
    };
    const { session } = client(wrapper, c.controller);
    delayed.shift()?.();
    expect(session.send({ t: 'useAction', actor: c.id, action: 'dash', targets: {} }).ok).toBe(true);
    expect(session.send({ t: 'endTurn', actor: c.id }).ok).toBe(true);
    const before = JSON.stringify(session.debug.events());
    for (const receive of delayed) receive();
    expect(JSON.stringify(session.debug.events())).toBe(before);
    expect(JSON.stringify(session.getState())).toBe(JSON.stringify(relay.getState()));
    session.dispose();
  });
  it('assigns the decision on an interrupt to the defender, including across reconnect', () => {
    const draft = createDefaultDraft('wizard', buildBattleScenario(config).content, { level: 5 });
    const battle: BattleConfig = {
      ...config,
      seed: 'reaction',
      beta: [{ slotId: 'beta', controller: 'p2', team: 'beta', source: { kind: 'custom', draft } }],
    };
    const relay = createMemoryRoomRelay({ config: battle });
    const p1 = client(relay.connect('p1'), 'p1', battle).session;
    const p2 = client(relay.connect('p2'), 'p2', battle).session;
    for (let i = 0; i < 20 && !p1.getState().pendingReaction && p1.getState().combat; i++) {
      const state = p1.getState();
      if (actor(state).id === 'beta') p2.input.endTurn();
      else if (state.combat?.turn.actionUsed) p1.input.endTurn();
      else
        expect(
          p1.send({ t: 'useAction', actor: 'alpha', action: 'rangedAttack', targets: { entities: ['beta'] } }).ok,
        ).toBe(true);
    }
    const prompt = p1.getState().pendingReaction;
    expect(prompt?.who).toBe('beta');
    const answer: Command = { t: 'reaction', promptId: prompt?.id ?? '', accept: false };
    expect(p1.send(answer).ok).toBe(false);
    p2.dispose();
    const socket = relay.connect('p2');
    const reconnected = client(
      {
        ...socket,
        onMessage(fn) {
          return socket.onMessage((data) => {
            const m = JSON.parse(data);
            if (m.t === 'resyncState') {
              m.state.rng.bias = 'max';
              m.state.pendingReaction.resume.snapshot.rng.bias = 'min';
            }
            fn(JSON.stringify(m));
          });
        },
      },
      'p2',
      battle,
    ).session;
    expect(reconnected.getState()).toEqual(p1.getState());
    expect(reconnected.send(answer).ok).toBe(true);
    expect(JSON.stringify(reconnected.getState())).toBe(JSON.stringify(p1.getState()));
    p1.dispose();
    reconnected.dispose();
  });
  it('replicates authoritative AI commands to both co-op clients', async () => {
    const battle: BattleConfig = {
      ...config,
      mode: 'coop',
      alpha: [
        ...config.alpha,
        { slotId: 'friend', team: 'alpha', controller: 'p2', source: { kind: 'template', templateId: 'scout' } },
      ],
      beta: [{ slotId: 'beta', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
    };
    const relay = createMemoryRoomRelay({ config: battle });
    const p1 = client(relay.connect('p1'), 'p1', battle).session;
    const p2 = client(relay.connect('p2'), 'p2', battle).session;
    while (p1.getState().combat?.round === 1) {
      const c = actor(p1.getState());
      if (c.controller === 'ai')
        await new Promise<void>((resolve) => {
          const off = p1.subscribe(() => {
            off();
            resolve();
          });
        });
      else (c.controller === 'p1' ? p1 : p2).input.endTurn();
    }
    expect(p1.debug.events().some((e) => e.t === 'turnEnded' && e.actor === 'beta')).toBe(true);
    expect(JSON.stringify(p2.getState())).toBe(JSON.stringify(relay.getState()));
    expect(JSON.stringify(p2.getState())).toBe(JSON.stringify(p1.getState()));
    p1.dispose();
    p2.dispose();
  });
  it('only host starts a ready lobby and only the relay can play AI turns', () => {
    const relay = createMemoryRoomRelay({ autoAi: false });
    const host = relay.connect('p1');
    const guest = relay.connect('p2');
    const battle: BattleConfig = { ...config, beta: config.beta.map((b) => ({ ...b, controller: 'ai' })), mode: 'pve' };
    transmit(guest, { t: 'updateConfig', config: battle });
    expect(relay.getLobby()).toBeUndefined();
    transmit(host, { t: 'updateConfig', config: battle });
    transmit(host, { t: 'startMatch' });
    expect(relay.getLobby()?.status).toBe('lobby');
    for (const s of [host, guest]) transmit(s, { t: 'setReady', ready: true });
    transmit(host, { t: 'startMatch' });
    expect(relay.getLobby()?.status).toBe('playing');
    const state = relay.getState();
    if (!state) throw new Error();
    if (actor(state).controller === 'p1')
      transmit(host, { t: 'submitCommand', playerId: 'p1', seq: 1, cmd: { t: 'endTurn', actor: 'alpha' } });
    const previous = relay.seq;
    transmit(host, { t: 'submitCommand', playerId: 'p1', seq: previous + 1, cmd: { t: 'endTurn', actor: 'beta' } });
    expect(relay.seq).toBe(previous);
    host.close();
    guest.close();
  });
  it('accepts switchTurnActor for shared initiative group over relay and rejects non-owners or bad actor ids', () => {
    const battle: BattleConfig = {
      ...config,
      mode: 'pvp',
      seed: 'shared-turn-net',
      alpha: [
        { slotId: 'a1', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'scout' } },
        { slotId: 'a2', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'scout' } },
      ],
      beta: [{ slotId: 'b1', team: 'beta', controller: 'p2', source: { kind: 'template', templateId: 'bandit' } }],
    };
    const relay = createMemoryRoomRelay({ config: battle, autoAi: false });
    const c1 = client(relay.connect('p1'), 'p1', battle).session;
    const c2 = client(relay.connect('p2'), 'p2', battle).session;
    for (let i = 0; i < 4; i++) {
      const act = actor(c1.getState());
      if (act.controller === 'p1') break;
      c2.send({ t: 'endTurn', actor: act.id });
    }
    const before = c1.getState();
    const curId = before.combat?.turn.actorId;
    const otherId = curId === 'a1' ? 'a2' : 'a1';
    const order = before.combat?.order ?? [];
    const curIdx = order.findIndex((o) => o.entityId === curId);
    const otherIdx = order.findIndex((o) => o.entityId === otherId);
    expect(Math.abs(curIdx - otherIdx)).toBe(1);
    expect(c2.send({ t: 'switchTurnActor', actor: otherId }).ok).toBe(false);
    expect(c1.send({ t: 'switchTurnActor', actor: '' }).ok).toBe(false);
    const switched = c1.send({ t: 'switchTurnActor', actor: otherId });
    expect(switched.ok).toBe(true);
    expect(c1.getState().combat?.turn.actorId).toBe(otherId);
    expect(c2.getState().combat?.turn.actorId).toBe(otherId);
    expect(relay.getState()?.combat?.turn.actorId).toBe(otherId);
    c1.dispose();
    c2.dispose();
  });
});
