import {
  type BattleConfig,
  chooseAiCommand,
  chooseAiReaction,
  createArchetypeDraft,
  createDefaultDraft,
  stateHash,
} from '@luprodo/game';
import { type Command, type GameEvent, sharedTurnGroup } from '@luprodo/rules';
import { type HostAuthority, listSeats } from 'hostless';
import { ManualClock, MemoryLocks, MemoryNetwork, MemoryStorage } from 'hostless/testing';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { appContent, appT } from '../content';
import { inviteUrl, parseInvite } from '../url';
import { type OnlineRoomAction, type OnlineRoomDoc, roomEngine } from './hostlessEngine';
import { applyBattleMode, makeCustomSlot, makeTemplateSlot } from './lobbyModel';
import { RoomActions } from './OnlineLobby';
import { assignControllers, canLaunch, OnlineRoom } from './onlineRoom';

const rooms = new Map<OnlineRoom, ManualClock>();
async function close(r: OnlineRoom) {
  const done = r.leave();
  // hostless waits 150ms for goodbye frames before dropping paths and releasing the seat lock.
  await rooms.get(r)?.advanceAsync(200);
  await done;
}
afterEach(async () => {
  for (const r of rooms.keys()) await close(r);
  rooms.clear();
});
function must<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Missing test value');
  return value;
}
const session = (r: OnlineRoom) => must(r.get().match).game.session;
const state = (r: OnlineRoom) => session(r).getState();
const lobby = (r: OnlineRoom) => must(r.get().lobby);
const actor = (r: OnlineRoom) => must(state(r).combat).turn.actorId;
function duel(host: OnlineRoom, guest: OnlineRoom): BattleConfig {
  return {
    arenaId: 'trialCourtyard',
    mode: 'pvp',
    preset: 'sakura',
    seed: 'net',
    alpha: [
      { team: 'alpha', slotId: 'alpha', controller: host.playerId, source: { kind: 'template', templateId: 'scout' } },
    ],
    beta: [
      { team: 'beta', slotId: 'beta', controller: guest.playerId, source: { kind: 'template', templateId: 'scout' } },
    ],
  };
}
async function pair(byCode = false) {
  const clock = new ManualClock(100000);
  const net = new MemoryNetwork(clock).medium('relay', { latency: 5 });
  function browser() {
    const storage = new MemoryStorage();
    const locks = new MemoryLocks();
    return {
      storage,
      open: () => {
        const r = new OnlineRoom({
          clock,
          storage,
          locks,
          paths: [net.path('relay')],
          leaveOnPageHide: false,
          kdfIterations: 2,
        });
        rooms.set(r, clock);
        return r;
      },
    };
  }
  const hostEnv = browser();
  const guestEnv = browser();
  const hostBrowser = hostEnv.open;
  const guestBrowser = guestEnv.open;
  const host = hostBrowser();
  const guest = guestBrowser();
  await host.connect('Alpha');
  expect(host.get().connection).toBe('online');
  const invite = must(host.invite);
  const link = inviteUrl(invite, new URL('https://user.github.io/luprodo_dnd/?lang=en'));
  expect(link).toBe(`https://user.github.io/luprodo_dnd/?page=battle&room=${invite.room}&host=${invite.host}`);
  await guest.connect('Beta', must(parseInvite(byCode ? invite.room : link)));
  const flush = (ms = 250) => clock.advanceAsync(ms);
  await flush(1500);
  expect(guest.get().connection).toBe('online');
  expect(lobby(guest)).toEqual(lobby(host));
  expect(lobby(host).members.map((m) => m.name)).toEqual(['Alpha', 'Beta']);
  function synced() {
    expect(stateHash(state(host))).toBe(stateHash(state(guest)));
    expect(guest.get().resets).toBe(host.get().resets);
  }
  async function start(config?: BattleConfig) {
    if (config) host.updateConfig(config);
    await flush();
    host.setReady(true);
    guest.startMatch();
    expect(host.get().match).toBeUndefined();
    guest.setReady(true);
    await flush();
    host.startMatch();
    await flush();
    expect(lobby(host).status).toBe('playing');
    synced();
  }
  async function act(cmd: Command) {
    const local = host.get().turn === 'mine' ? host : guest;
    const result = session(local).send(cmd);
    expect(result.ok, JSON.stringify(result.ok ? cmd : result.reasons)).toBe(true);
    await flush();
    synced();
  }
  const end = () => act({ t: 'endTurn', actor: actor(host) });
  return {
    host,
    guest,
    hostBrowser,
    guestBrowser,
    thirdBrowser: browser().open,
    hostStorage: hostEnv.storage,
    guestStorage: guestEnv.storage,
    invite,
    flush,
    start,
    act,
    end,
    synced,
  };
}

describe('hostless battle room', () => {
  it('joins by code and plays a complete PvP duel with one animated batch per command, rematch and return', async () => {
    const { host, guest, start, end, act, flush, invite, synced } = await pair(true);
    expect(lobby(host).config.beta.every((s) => s.controller === guest.playerId)).toBe(true);
    await start(duel(host, guest));
    const events: GameEvent[][] = [];
    const presentations: GameEvent[][] = [];
    session(host).onEvents((batch) => events.push(batch));
    session(guest).presentation.subscribe((p) => {
      if (p.phase === 'done') presentations.push(p.events);
    });
    for (let i = 0; i < 100 && state(host).combat; i++) {
      const st = state(host);
      const id = actor(host);
      const s = session(host);
      if (i < 4) {
        expect(session(host.get().turn === 'mine' ? guest : host).send({ t: 'endTurn', actor: id }).ok).toBe(false);
        await end();
      } else
        await act(
          st.pendingReaction
            ? must(chooseAiReaction(st, s.content, s.map, { anyController: true }))
            : chooseAiCommand(st, id, s.content, s.map),
        );
    }
    expect(lobby(guest).status).toBe('ended');
    expect(events.flat().some((e) => e.t === 'roll')).toBe(true);
    expect(presentations.flat()).toEqual(events.flat());
    expect(guest.get().resets).toBe(1);
    guest.rematch();
    expect(lobby(guest).status).toBe('ended');
    host.rematch();
    await flush();
    expect(guest.get().match?.matchId).toBe(2);
    expect(lobby(guest).config.seed).not.toBe('net');
    synced();
    host.returnToLobby();
    await flush();
    expect(guest.get().match).toBeUndefined();
    expect(guest.invite).toEqual(invite);
    expect(lobby(guest).members.every((m) => !m.ready)).toBe(true);
    await start();
    expect(guest.get().match?.matchId).toBe(3);
  });

  it('blocks unassigned Ready and stale launch until a third player receives a fighter', async () => {
    const { host, guest, thirdBrowser, invite, flush } = await pair();
    const third = thirdBrowser();
    await third.connect('Third', invite);
    await flush(1500);
    const actions = () =>
      renderToStaticMarkup(
        createElement(RoomActions, {
          room: third,
          lobby: lobby(third),
          t: appT('en'),
          disabled: false,
        }),
      );
    expect(actions()).toContain('disabled=""');
    third.setReady(true);
    await flush();
    expect(lobby(host).members[2]?.ready).toBe(false);
    const stale = { ...lobby(host), members: lobby(host).members.map((m) => ({ ...m, ready: true })) };
    const engine = roomEngine(stale.roomId);
    expect(engine.apply({ ...engine.init(), lobby: stale }, 0, { t: 'startMatch' })).toBeNull();

    const config = lobby(host).config;
    host.updateConfig({
      ...config,
      beta: config.beta.map((s, i) => (i === 1 ? { ...s, controller: third.playerId } : s)),
    });
    await flush();
    expect(actions()).not.toContain('disabled=""');
    for (const room of [host, guest, third]) room.setReady(true);
    await flush();
    host.startMatch();
    await flush();
    expect(lobby(third).status).toBe('playing');
    expect(Object.values(state(third).entities).some((c) => c.controller === third.playerId)).toBe(true);
  });

  it('blocks host rematch while a seat is offline, then advances once after reconnect', async () => {
    const { host, guest, guestBrowser, invite, start, flush } = await pair();
    await start(duel(host, guest));
    const id = guest.playerId;
    const first = host.get().match;
    await close(guest);
    await flush();
    expect(host.get().offline).toEqual([id]);
    expect(canLaunch(lobby(host), host.get().offline)).toBe(false);
    host.rematch();
    await flush();
    expect(host.get().match).toBe(first);
    const recovered = guestBrowser();
    await recovered.connect('Beta', invite);
    await flush(3000);
    expect(canLaunch(lobby(host), host.get().offline)).toBe(true);
    host.rematch();
    await flush();
    expect(host.get().match?.matchId).toBe(2);
    expect(recovered.get().match?.matchId).toBe(2);
    expect(stateHash(state(recovered))).toBe(stateHash(state(host)));
  });

  it('rejects forged ownership, host-only actions and stale steps at authority, not just in the UI', () => {
    const engine = roomEngine('ABCDEFGHJK');
    const host = must(engine.join?.(engine.init(), 0, { name: 'Host' }));
    const doc = must(engine.join?.(host, 1, { name: 'Guest' }));
    expect(engine.apply(doc, 1, { t: 'updateConfig', config: doc.lobby.config })).toBeNull();
    expect(engine.apply(doc, 0, { t: 'startMatch' })).toBeNull();
    const ready = { ...doc, lobby: { ...doc.lobby, members: doc.lobby.members.map((m) => ({ ...m, ready: true })) } };
    expect(engine.apply(ready, 1, { t: 'startMatch' })).toBeNull();
    const playing = engine.apply(ready, 0, { t: 'startMatch' });
    function accepted(result: OnlineRoomDoc | string | null) {
      if (!result || typeof result === 'string') throw new Error('Rejected');
      return result;
    }
    const battle = accepted(playing);
    const before = engine.hash?.(battle);
    const st = must(battle.match).state;
    const actor = must(st.combat).turn.actorId;
    const owner = st.entities[actor]?.controller === doc.lobby.hostId ? 0 : 1;
    const action = { t: 'command', matchId: battle.matchId, step: 0, cmd: { t: 'endTurn', actor } } as const;
    expect(engine.apply(battle, 1 - owner, action)).toBeNull();
    expect(engine.apply(battle, 1, { ...action, t: 'aiStep' })).toBeNull();
    expect(engine.apply(battle, 1, { t: 'presence', offline: [doc.lobby.hostId] })).toBeNull();
    expect(engine.apply(battle, 1, { t: 'rematch', seed: 'forged' })).toBeNull();
    expect(engine.apply(battle, 1, { t: 'lobby' })).toBeNull();
    expect(engine.apply(battle, owner, { ...action, matchId: 0 })).toBeNull();
    const next = accepted(engine.apply(battle, owner, action));
    expect(engine.apply(next, owner, action)).toBeNull();
    expect(engine.hash?.(battle)).toBe(before);
    expect(engine.hash?.(next)).not.toBe(before);
  });

  it('repairs a divergent shadow on heartbeat without replacing the game session', async () => {
    const { host, guest, start, flush } = await pair();
    await start(duel(host, guest));
    const existing = session(guest);
    // Simulate accidental corruption of the guest's shadow, not a local debug.load.
    must(state(guest).combat).round += 42;
    expect(stateHash(state(guest))).not.toBe(stateHash(state(host)));
    await flush(4000);
    expect(session(guest)).toBe(existing);
    expect(guest.get().resets).toBe(2);
    expect(stateHash(state(guest))).toBe(stateHash(state(host)));
  });

  it('delivers chalk through the authenticated co-op channel, never through combat or snapshots', async () => {
    const { host, guest, start, flush, synced, end } = await pair();
    const config = assignControllers(applyBattleMode(lobby(host).config, 'coop'), lobby(host).members);
    await start({ ...config, beta: [makeTemplateSlot(config, 'beta', 'bandit')] });
    for (let i = 0; i < 40 && host.get().turn === 'ai'; i++) await flush(250);
    expect(host.get().turn).not.toBe('ai');
    const snapshot = () => [state(host).seq, stateHash(state(host)), actor(host), host.get().resets];
    const initial = snapshot();
    const from = { x: 2, z: 2, y: 120, entityId: 'secret' };
    const to = { x: 5, z: 6, y: 120 };
    const events: GameEvent[] = [];
    session(host).onEvents((batch) => events.push(...batch));
    const preview = session(host).input.overlay;
    expect(guest.sendMark({ kind: 'push', from, to })).toBe(true);
    await flush(100);
    const first = must(host.get().chalkMarks[0]);
    expect(first).toMatchObject({ kind: 'push', initial: 'B', from: { x: 2, z: 2 }, to: { x: 5, z: 6 } });
    expect(first.from).not.toHaveProperty('entityId');
    expect(first.from?.y).not.toBe(120);
    expect(guest.get().chalkMarks).toEqual(host.get().chalkMarks);
    expect(host.sendMark({ kind: 'ack', to })).toBe(true);
    await flush(100);
    expect(guest.get().chalkMarks).toEqual([{ ...first, acked: true }]);
    expect(guest.sendMark({ kind: 'move', to: { x: -1, z: 0 } })).toBe(false);
    expect(events).toHaveLength(0);
    expect(session(host).input.overlay).toBe(preview);
    expect(snapshot()).toEqual(initial);
    synced();
    await flush(8000);
    expect(host.get().chalkMarks).toEqual([]);
    expect(guest.get().chalkMarks).toEqual([]);
    expect(snapshot()).toEqual(initial);
    host.sendMark({ kind: 'go', to });
    await flush(100);
    expect(guest.get().chalkMarks).toHaveLength(1);
    const round = state(host).combat?.round;
    for (let i = 0; i < 30 && state(host).combat?.round === round; i++) {
      if (host.get().turn === 'ai') await flush(500);
      else await end();
    }
    expect(state(host).combat?.round).not.toBe(round);
    expect(guest.get().chalkMarks).toEqual([]);
    guest.sendMark({ kind: 'danger', to });
    await flush(100);
    expect(host.get().chalkMarks).toHaveLength(1);
    host.rematch();
    await flush();
    expect(guest.get().chalkMarks).toEqual([]);
    expect(host.get().chalkMarks).toEqual([]);
    host.sendMark({ kind: 'danger', to });
    await close(host);
    expect(host.get().chalkMarks).toEqual([]);
  });

  it('forgets chalk across disconnects without replaying it on a recovered seat', async () => {
    const { host, guest, guestBrowser, invite, start, flush } = await pair();
    const config = assignControllers(applyBattleMode(lobby(host).config, 'coop'), lobby(host).members);
    await start({ ...config, beta: [makeTemplateSlot(config, 'beta', 'bandit')] });
    const mark = { kind: 'danger' as const, to: { x: 4, z: 4 } };
    expect(guest.sendMark(mark)).toBe(true);
    await flush(50);
    expect(host.get().chalkMarks).toHaveLength(1);
    await close(guest);
    await flush();
    expect(host.get().chalkMarks).toEqual([]);
    expect(guest.get().chalkMarks).toEqual([]);
    expect(host.sendMark(mark)).toBe(true);
    const recovered = guestBrowser();
    await recovered.connect('Beta', invite);
    await flush(3000);
    expect(recovered.get().connection).toBe('online');
    expect(recovered.get().chalkMarks).toEqual([]);
    expect(recovered.sendMark(mark)).toBe(true);
    await flush(50);
    expect(host.get().chalkMarks.some((m) => m.initial === 'B')).toBe(true);
    expect(recovered.get().chalkMarks.map((m) => m.initial)).toEqual(['B']);
  });

  it('does not send chalk in PvP', async () => {
    const { host, guest, start, flush } = await pair();
    await start(duel(host, guest));
    for (const r of [host, guest]) expect(r.sendMark({ kind: 'danger', to: { x: 2, z: 2 } })).toBe(false);
    await flush();
    expect(host.get().chalkMarks).toEqual([]);
    expect(guest.get().chalkMarks).toEqual([]);
  });

  it('runs paced co-op AI on host, mirrors batches without snapshots', async () => {
    const { host, guest, start, flush, end, synced } = await pair();
    const config = assignControllers(applyBattleMode(lobby(host).config, 'coop'), lobby(host).members);
    await start({ ...config, beta: [makeTemplateSlot(config, 'beta', 'bandit')] });
    expect(config.alpha.map((s) => s.controller)).toEqual([host.playerId, guest.playerId]);
    expect(lobby(guest).members.every((m) => m.team === 'alpha')).toBe(true);
    for (let i = 0; i < 4 && host.get().turn !== 'ai'; i++) await end();
    expect(host.get().turn).toBe('ai');
    const batches: GameEvent[][] = [];
    session(guest).onEvents((e) => batches.push(e));
    await flush(200);
    expect(batches).toHaveLength(0);
    for (let i = 0; i < 40 && host.get().turn === 'ai'; i++) {
      await flush(500);
      synced();
    }
    expect(host.get().turn).not.toBe('ai');
    expect(batches.flat().some((e) => e.t === 'turnEnded')).toBe(true);
    expect(guest.get().resets).toBe(1);
  });

  it('validates guest roster changes, capacity and team ownership; carries a custom hero into battle', async () => {
    const { host, guest, start, flush } = await pair();
    const config = duel(host, guest);
    host.updateConfig(config);
    await flush();
    guest.removeOwnSlot('alpha');
    guest.submitSlot('alpha', makeTemplateSlot(config, 'alpha', 'scout'));
    const draft = { ...createDefaultDraft('wizard', appContent(), { level: 5 }), name: 'Violet' };
    guest.submitSlot('beta', makeCustomSlot(config, 'beta', { ...draft, level: 99 }));
    await flush();
    expect(lobby(host).config).toEqual(config);
    guest.setTeam('alpha');
    await flush();
    expect(lobby(host).members[1]?.team).toBe('alpha');
    guest.setTeam('beta');
    await flush();
    guest.removeOwnSlot('beta');
    await flush();
    expect(lobby(host).config.beta).toEqual([]);
    const slot = makeCustomSlot(config, 'beta', draft);
    guest.submitSlot('beta', { ...slot, controller: host.playerId });
    await flush();
    expect(lobby(host).config.beta[0]).toEqual({ ...slot, controller: guest.playerId });
    for (let i = 0; i < 7; i++)
      guest.submitSlot('beta', { ...makeTemplateSlot(config, 'beta', 'kairen'), slotId: `extra${i}` });
    await flush();
    expect(lobby(host).config.beta.length).toBe(6);
    await start();
    expect(state(guest).entities[slot.slotId]?.controller).toBe(guest.playerId);
    expect(session(host).content.loc.en[`battle.${slot.slotId}.name`]).toBe('Violet');
  });

  it('syncs L16 builds and rejects a guest build above the playable cap', async () => {
    const { host, guest, flush, start } = await pair();
    const config = duel(host, guest);
    host.updateConfig(config);
    await flush();
    const lockDraft = createDefaultDraft('warlock', appContent(), { level: 16 });
    const wizDraft = createDefaultDraft('wizard', appContent(), { level: 16 });
    guest.submitSlot('beta', makeCustomSlot(config, 'beta', { ...wizDraft, level: 19 }));
    await flush();
    expect(lobby(host).config).toEqual(config);
    const lockSlot = makeCustomSlot(config, 'alpha', lockDraft);
    const wizSlot = makeCustomSlot(config, 'beta', wizDraft);
    await start({
      ...config,
      alpha: [{ ...lockSlot, controller: host.playerId }],
      beta: [{ ...wizSlot, controller: guest.playerId }],
    });
    for (const room of [host, guest]) {
      const lock = must(state(room).entities[lockSlot.slotId]);
      expect(lock.classes[0]?.level).toBe(16);
      expect(lock.mysticArcanum?.[8]).toBeTruthy();
      expect(lock.resources.mysticArcanum8?.current).toBe(1);
      expect(lock.mysticArcanum?.[6]).toBeTruthy();
      expect(lock.mysticArcanum).toEqual(lockDraft.mysticArcanum);
      expect(lock.resources.mysticArcanum6?.current).toBe(1);
      expect(lock.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
      const wiz = must(state(room).entities[wizSlot.slotId]);
      expect(wiz.classes[0]?.level).toBe(16);
      expect(wiz.resources.spellSlot?.byLevel).toEqual([4, 3, 3, 3, 2, 1, 1, 1]);
    }
  });

  it('mirrors spiritual weapon, shared turn switch, strike rolls and wild shape', async () => {
    const { host, guest, start, act, end } = await pair();
    const config = duel(host, guest);
    const cleric = makeCustomSlot(config, 'alpha', createArchetypeDraft('classCleric', appContent()));
    const druid = makeCustomSlot(config, 'beta', createArchetypeDraft('classDruid', appContent()));
    await start({
      ...config,
      seed: 'sw-integration',
      alpha: [{ ...cleric, controller: host.playerId }],
      beta: [{ ...druid, controller: guest.playerId }],
    });
    if (actor(host) !== cleric.slotId) await end();
    const foe = must(state(host).entities[druid.slotId]);
    await act({
      t: 'useAction',
      actor: cleric.slotId,
      action: 'spiritualWeapon',
      targets: { point: { ...foe.pos, x: foe.pos.x + 1.5 } },
    });
    const token = must(Object.values(state(guest).entities).find((c) => c.templateId === 'spiritualWeaponToken'));
    expect(session(guest).send({ t: 'switchTurnActor', actor: token.id }).ok).toBe(false);
    await act({ t: 'switchTurnActor', actor: token.id });
    await act({ t: 'useAction', actor: token.id, action: 'spiritualWeaponStrike', targets: { entities: [foe.id] } });
    expect(
      session(guest)
        .debug.events()
        .some((e) => e.t === 'roll' && e.roll.who === token.id),
    ).toBe(true);
    for (let i = 0; i < 5 && actor(host) !== foe.id; i++) await end();
    await act({ t: 'useAction', actor: foe.id, action: 'wildShape', variant: 'wolf', targets: {} });
    expect(guest.get().resets).toBe(1);
  });

  it('restores both identities and ongoing state on separate F5 reloads', async () => {
    const { host, guest, start, end, flush, invite, hostBrowser, guestBrowser } = await pair();
    await start(duel(host, guest));
    await end();
    await end();
    const expectedHistory = structuredClone(session(host).debug.events());
    expect(expectedHistory.length).toBeGreaterThan(2);
    const hash = stateHash(state(host));
    const ids = [host.playerId, guest.playerId];
    await close(host);
    await flush();
    expect(guest.get().connection).toBe('reconnecting');
    const h = hostBrowser();
    await h.connect('Alpha', invite);
    await flush(3500);
    expect(h.isHost).toBe(true);
    expect(h.invite).toEqual(invite);
    expect(guest.get().connection).toBe('online');
    await close(guest);
    await flush();
    const g = guestBrowser();
    await g.connect('Beta', invite);
    await flush(3500);
    expect([h.playerId, g.playerId]).toEqual(ids);
    expect(h.get().offline).toEqual([]);
    expect([stateHash(state(h)), stateHash(state(g))]).toEqual([hash, hash]);
    expect(session(h).debug.events()).toEqual(expectedHistory);
    expect(session(g).debug.events()).toEqual(expectedHistory);
    expect(session(h.get().turn === 'mine' ? h : g).send({ t: 'endTurn', actor: actor(h) }).ok).toBe(true);
    await flush();
    expect(stateHash(state(h))).toBe(stateHash(state(g)));
    expect(stateHash(state(h))).not.toBe(hash);
  });

  it.each(['online', 'disconnected', 'released', 'replaced'])('handles reactions for %s guest', async (status) => {
    const { host, guest, start, flush, act, end, thirdBrowser, invite } = await pair();
    const config = duel(host, guest);
    const draft = createDefaultDraft('wizard', appContent(), { level: 5 });
    await start({
      ...config,
      seed: 'reaction',
      beta: [{ team: 'beta', controller: guest.playerId, slotId: 'beta', source: { kind: 'custom', draft } }],
    });
    for (let i = 0; i < 20 && !state(host).pendingReaction; i++) {
      if (actor(host) === 'beta' || state(host).combat?.turn.actionUsed) await end();
      else await act({ t: 'useAction', actor: 'alpha', action: 'rangedAttack', targets: { entities: ['beta'] } });
    }
    const prompt = must(state(host).pendingReaction);
    expect(prompt.who).toBe('beta');
    expect(guest.get().turn).toBe('mine');
    if (status === 'online') {
      await act({ t: 'reaction', promptId: prompt.id, accept: true });
      expect(state(guest).pendingReaction).toBeUndefined();
      return;
    }
    const id = guest.playerId;
    if (status === 'disconnected') {
      await close(guest);
    } else {
      // A transport close alone leaves the seat bound and never calls the engine's leave hook.
      const { authority } = host as unknown as { authority: HostAuthority<OnlineRoomDoc, OnlineRoomAction> };
      const peer = must(Object.keys(authority.seats).find((p) => authority.seats[p] === 1));
      expect(authority.release(peer)).toBe(true);
      expect(host.get().offline).toEqual([id]);
      expect(lobby(host).members.some((m) => m.playerId === id)).toBe(false);
      expect(lobby(host).config.beta[0]?.controller).toBe('ai');
      expect(authority.act({ t: 'presence', offline: [] })).not.toBeNull();
      expect(host.get().offline).toEqual([id]);
      await close(guest);
      if (status === 'replaced') {
        const replacement = thirdBrowser();
        await replacement.connect('Third', invite);
        await flush(3000);
        expect(replacement.playerId).toBe(id);
        expect(replacement.get().turn).toBe('other');
        expect(must(replacement.get().match).config.localPlayerId).not.toBe(id);
        const doc = must(authority.state);
        const action = {
          t: 'command',
          matchId: doc.matchId,
          step: must(doc.match).step,
          cmd: { t: 'reaction', promptId: prompt.id, accept: true },
        } as const;
        expect(roomEngine(invite.room).apply(doc, 1, action)).toBeNull();
        expect(session(replacement).send(action.cmd).ok).toBe(false);
        expect(state(replacement).pendingReaction?.id).toBe(prompt.id);
        await close(replacement);
      }
    }
    await flush(1000);
    expect(host.get().offline).toEqual([id]);
    const reactions = () =>
      session(host)
        .debug.events()
        .filter((e) => e.t === 'reactionUsed').length;
    const before = reactions();
    const countdown = must(host.get().countdown);
    expect(countdown).toBeGreaterThan(0);
    await flush((countdown - 1) * 1000);
    expect(state(host).pendingReaction?.id).toBe(prompt.id);
    await flush(2000);
    expect(state(host).pendingReaction).toBeUndefined();
    expect(reactions()).toBe(before);
    expect(session(host).send({ t: 'endTurn', actor: 'alpha' }).ok).toBe(true);
    expect(actor(host)).toBe('beta');
    await flush(14000);
    host.skipTurn();
    expect(actor(host)).toBe('beta');
    await flush(2000);
    expect(host.get().canSkip).toBe(true);
    host.skipTurn();
    expect(actor(host)).toBe('alpha');
    host.returnToLobby();
    expect(host.get().offline).toEqual(status === 'released' ? [] : [id]);
  });

  it('rejects non-character templates from guests and enforces engine hygiene checks', async () => {
    const { host, guest, flush } = await pair();
    const config = duel(host, guest);
    host.updateConfig({ ...config, beta: [] });
    await flush();
    for (const templateId of ['usurperKing', 'horvenDol', 'scout']) {
      guest.submitSlot('beta', { ...makeTemplateSlot(config, 'beta', templateId), slotId: `bad_${templateId}` });
    }
    await flush();
    expect(lobby(host).config.beta).toEqual([]);
    guest.submitSlot('beta', { ...makeTemplateSlot(config, 'beta', 'kairen'), slotId: 'ok_kairen' });
    await flush();
    expect(lobby(host).config.beta.map((s) => s.slotId)).toEqual(['beta_1']);
    expect(lobby(host).config.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''))).toEqual([
      'kairen',
    ]);
    // Colliding client slotIds must both be accepted with unique authoritative slotIds.
    guest.submitSlot('beta', { ...makeTemplateSlot(config, 'beta', 'pim'), slotId: 'dup_slot' });
    guest.submitSlot('beta', { ...makeTemplateSlot(config, 'beta', 'ilvera'), slotId: 'dup_slot' });
    await flush();
    expect(lobby(host).config.beta.map((s) => s.slotId)).toEqual(['beta_1', 'beta_2', 'beta_3']);

    const engine = roomEngine('HYGIENE123');
    const circular: Record<string, unknown> = { t: 'setReady' };
    circular.self = circular;
    expect(engine.validateAction?.(null)).toBe(false);
    expect(engine.validateAction?.(['setReady'])).toBe(false);
    expect(engine.validateAction?.(circular)).toBe(false);
    expect(engine.validateAction?.({ t: 'setReady', ready: true })).toBe(true);

    const h = must(engine.join?.(engine.init(), 0, { name: '<>\n' }));
    expect(h.lobby.members[0]?.name).toBe('Player');
    expect(engine.join?.(h, 0, { name: 'Dup' })).toBe(h);
    const ready = {
      ...must(engine.join?.(h, 1, { name: 'Guest' })),
    };
    expect(engine.apply(ready, 0, { t: 'presence', offline: [123 as unknown as string] })).toBeNull();
    const started = engine.apply(
      { ...ready, lobby: { ...ready.lobby, members: ready.lobby.members.map((m) => ({ ...m, ready: true })) } },
      0,
      { t: 'startMatch' },
    );
    if (!started || typeof started === 'string') throw new Error('Expected startMatch to succeed');
    expect(engine.apply(started, 0, { t: 'rematch', seed: '   ' })).toBeNull();
    expect(engine.apply(started, 0, { t: 'rematch', seed: 'x'.repeat(257) })).toBeNull();
    const clonedBefore = must(started.match).state.combat?.round;
    must(must(started.match).state.combat).round = 999;
    const restarted = engine.apply(
      { ...ready, lobby: { ...ready.lobby, members: ready.lobby.members.map((m) => ({ ...m, ready: true })) } },
      0,
      { t: 'startMatch' },
    );
    if (!restarted || typeof restarted === 'string') throw new Error('Expected second startMatch to succeed');
    expect(must(restarted.match).state.combat?.round).toBe(clonedBefore);
  });

  it('removes persisted host seat on explicit leave(true) while keeping it on transient close', async () => {
    const { host, hostBrowser, hostStorage, invite, flush } = await pair();
    expect(
      listSeats('luprodo-dnd', hostStorage).some((s) => s.room === invite.room && s.role === 'authority:host'),
    ).toBe(true);
    await close(host);
    expect(
      listSeats('luprodo-dnd', hostStorage).some((s) => s.room === invite.room && s.role === 'authority:host'),
    ).toBe(true);
    const resumed = hostBrowser();
    await resumed.connect('Alpha', invite);
    await flush();
    expect(resumed.isHost).toBe(true);
    const leaving = resumed.leave(true);
    await flush(250);
    await leaving;
    expect(listSeats('luprodo-dnd', hostStorage).filter((s) => s.room === invite.room)).toEqual([]);
  });

  it('skips all remaining actors of an offline player in a shared turn group in one click', async () => {
    const { host, guest, start, end, flush } = await pair();
    const config: BattleConfig = {
      ...duel(host, guest),
      seed: 'shared-skip-2',
      alpha: [
        { team: 'alpha', slotId: 'a1', controller: host.playerId, source: { kind: 'template', templateId: 'scout' } },
      ],
      beta: [
        { team: 'beta', slotId: 'b1', controller: guest.playerId, source: { kind: 'template', templateId: 'scout' } },
        { team: 'beta', slotId: 'b2', controller: guest.playerId, source: { kind: 'template', templateId: 'scout' } },
      ],
    };
    await start(config);
    // Advance until it's beta's turn block (b1 & b2 consecutive). If alpha landed between them on this seed,
    // verify the order directly before exercising the shared-turn-group skip.
    for (let i = 0; i < 6 && host.get().turn === 'mine'; i++) await end();
    expect(sharedTurnGroup(state(host)).sort()).toEqual(['b1', 'b2']);
    await close(guest);
    await flush(15500);
    expect(host.get().canSkip).toBe(true);
    host.skipTurn();
    expect(actor(host)).toBe('a1');
    expect(host.get().turn).toBe('mine');
  });

  it('clears reaction countdown if skip retries keep failing', async () => {
    const { host, guest, start, flush, act, end } = await pair();
    const config = duel(host, guest);
    const draft = createDefaultDraft('wizard', appContent(), { level: 5 });
    await start({
      ...config,
      seed: 'reaction',
      beta: [{ team: 'beta', controller: guest.playerId, slotId: 'beta', source: { kind: 'custom', draft } }],
    });
    for (let i = 0; i < 20 && !state(host).pendingReaction; i++) {
      if (actor(host) === 'beta' || state(host).combat?.turn.actionUsed) await end();
      else await act({ t: 'useAction', actor: 'alpha', action: 'rangedAttack', targets: { entities: ['beta'] } });
    }
    expect(state(host).pendingReaction?.who).toBe('beta');
    await close(guest);
    await flush(1000);
    expect(host.get().countdown).toBeGreaterThan(0);
    const internal = host as unknown as { authority: { act: () => null } };
    const origAct = internal.authority.act.bind(internal.authority);
    internal.authority.act = () => null;
    try {
      await flush(10000);
      expect(host.get().countdown).toBeUndefined();
    } finally {
      internal.authority.act = origAct;
    }
    expect(host.get().retryReaction).toBe(true);
    const prompt = state(host).pendingReaction?.id;
    host.retryReaction();
    expect(state(host).pendingReaction?.id).not.toBe(prompt);
    expect(host.get().retryReaction).toBe(false);
  });

  it('propagates non-default lang in inviteUrl without breaking default ru links', () => {
    const invite = { room: 'BUMHKLFPLJ', host: 'abcdef1234567890' };
    const base = new URL('https://user.github.io/luprodo_dnd/');
    expect(inviteUrl(invite, base)).toBe(
      'https://user.github.io/luprodo_dnd/?page=battle&room=BUMHKLFPLJ&host=abcdef1234567890',
    );
    expect(inviteUrl(invite, base, 'ru')).toBe(
      'https://user.github.io/luprodo_dnd/?page=battle&room=BUMHKLFPLJ&host=abcdef1234567890',
    );
    expect(inviteUrl(invite, base, 'en')).toBe(
      'https://user.github.io/luprodo_dnd/?page=battle&room=BUMHKLFPLJ&host=abcdef1234567890&lang=en',
    );
  });
});
