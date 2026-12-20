import {
  type BrowserSocket,
  buildBattleScenario,
  type MultiplayerMessage,
  type RoomLobbyState,
  type RoomMember,
  stateHash,
} from '@luprodo/game';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appContent } from '../content';
import { applyBattleMode, createInitialBattleConfig } from './lobbyModel';
import { assignControllers, canStart, DEFAULT_ENDPOINT, OnlineRoom, serverUrl } from './onlineRoom';

const options = { endpoint: DEFAULT_ENDPOINT, name: 'Лука & Co', code: 'NEW', team: 'alpha' } as const;
const roomId = 'BR0NZE';
const pvp = applyBattleMode(createInitialBattleConfig(appContent()), 'pvp');
const host: RoomMember = { playerId: 'host', team: 'alpha', name: 'Host', ready: true };
const guest: RoomMember = { playerId: 'guest', team: 'beta', name: 'Guest', ready: true };

function lobby(owner = host, members = [owner]): RoomLobbyState {
  return {
    roomId,
    hostId: owner.playerId,
    members,
    status: 'lobby',
    config: assignControllers({ ...pvp, alpha: pvp.alpha.slice(0, 1), beta: pvp.beta.slice(0, 1) }, members),
  };
}

class MockSocket implements BrowserSocket {
  readonly sent: MultiplayerMessage[] = [];
  readonly messages = new Set<(data: string) => void>();
  readonly closes = new Set<() => void>();
  close = vi.fn();
  ready() {
    return Promise.resolve();
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  onMessage(fn: (data: string) => void) {
    this.messages.add(fn);
    return () => this.messages.delete(fn);
  }
  onClose(fn: () => void) {
    this.closes.add(fn);
    return () => this.closes.delete(fn);
  }
  receive(message: MultiplayerMessage) {
    for (const fn of [...this.messages]) fn(JSON.stringify(message));
  }
  drop() {
    for (const fn of [...this.closes]) fn();
  }
}

function setup() {
  const dial = vi.fn((_url: string) => new MockSocket());
  const room = new OnlineRoom(dial);
  const socket = () => dial.mock.results.at(-1)?.value as MockSocket;
  const url = () => new URL(dial.mock.lastCall?.[0] ?? '');
  return { room, socket, url, dial };
}

describe('serverUrl', () => {
  it('resolves relay routes at the origin and uses HTTP(S) only for discovery', () => {
    expect(serverUrl(`${DEFAULT_ENDPOINT}/old?key=value#x`, 'ws').href).toBe(`${DEFAULT_ENDPOINT}/ws`);
    expect(serverUrl(DEFAULT_ENDPOINT, 'health').href).toBe('http://127.0.0.1:8787/health');
    expect(serverUrl('wss://example.org/path', 'rooms').href).toBe('https://example.org/rooms');
    expect(serverUrl('wss://example.org', 'ws').href).toBe('wss://example.org/ws');
    for (const url of ['https://example.org', 'ws://user:pass@example.org', 'not a URL']) {
      expect(() => serverUrl(url, 'ws')).toThrow();
    }
  });
});

describe('online assignments', () => {
  it('maps local sides to members, preserves explicit assignments and fills missing sides with AI', () => {
    const assigned = assignControllers(pvp, [host, guest]);
    expect(assigned.alpha.map((s) => s.controller)).toEqual(['host', 'host']);
    expect(assigned.beta.map((s) => s.controller)).toEqual(pvp.beta.map(() => 'guest'));
    expect(assignControllers(assigned, [host])).toEqual(assigned);
    expect(assignControllers(pvp, [host]).beta.every((s) => s.controller === 'ai')).toBe(true);
    expect(pvp.alpha[0]?.controller).toBe('p1');
  });
  it('shares Alpha in co-op while Beta remains AI', () => {
    const config = assignControllers(applyBattleMode(pvp, 'coop'), [host, guest]);
    expect(config.alpha.map((s) => s.controller)).toEqual(['host', 'guest']);
    expect(config.beta.every((s) => s.controller === 'ai')).toBe(true);
  });
  it('canStart requires lobby status, all ready and every player controller present', () => {
    const ready = lobby(host, [host, guest]);
    expect(canStart(ready)).toBe(true);
    expect(canStart(lobby())).toBe(true);
    expect(canStart({ ...ready, status: 'playing' })).toBe(false);
    expect(canStart({ ...ready, members: [host] })).toBe(false);
    expect(canStart({ ...ready, members: [host, { ...guest, ready: false }] })).toBe(false);
  });
});

describe('OnlineRoom', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a lobby, assigns a named guest once and starts only after ready acknowledgements', () => {
    const { room, socket, url } = setup();
    const owner = { ...host, playerId: room.playerId, ready: false };
    const initial = lobby(owner);
    room.connect(options);
    expect(room.get().connection).toBe('connecting');
    expect(Object.fromEntries(url().searchParams)).toEqual({
      room: 'NEW',
      player: room.playerId,
      name: options.name,
      team: 'alpha',
    });
    const wire = socket();
    wire.receive({ t: 'lobby', lobby: initial });
    expect(room.get().connection).toBe('online');
    wire.receive({ t: 'lobby', lobby: { ...initial, members: [owner, { ...guest, name: guest.playerId }] } });
    expect(wire.sent).toEqual([]);
    const joined = { ...initial, members: [owner, guest] };
    wire.receive({ t: 'lobby', lobby: joined });
    wire.receive({ t: 'lobby', lobby: joined });
    const assigned = lobby(owner, [owner, guest]);
    expect(wire.sent).toEqual([{ t: 'updateConfig', config: assigned.config }]);
    wire.receive({ t: 'lobby', lobby: assigned });
    room.setReady(true);
    room.startMatch();
    expect(wire.sent.at(-1)).toEqual({ t: 'setReady', ready: true });
    wire.receive({ t: 'lobby', lobby: { ...assigned, members: [{ ...owner, ready: true }, guest] } });
    room.startMatch();
    expect(wire.sent.at(-1)).toEqual({ t: 'startMatch' });
    room.leave();
  });

  it('joins by code without host permissions and cancels pending reconnect on leave', () => {
    vi.useFakeTimers();
    const { room, socket, url, dial } = setup();
    room.connect({ ...options, code: roomId, team: 'beta' });
    expect(url().searchParams.get('room')).toBe(roomId);
    expect(url().searchParams.get('team')).toBe('beta');
    const joined = lobby(host, [host, { ...guest, playerId: room.playerId }]);
    socket().receive({ t: 'lobby', lobby: joined });
    expect(room.get().lobby).toEqual(joined);
    room.updateConfig(joined.config);
    room.startMatch();
    room.setReady(false);
    expect(socket().sent).toEqual([{ t: 'setReady', ready: false }]);
    socket().drop();
    expect(room.get().connection).toBe('reconnecting');
    room.leave();
    vi.runAllTimers();
    expect(dial).toHaveBeenCalledTimes(1);
    expect(room.get().connection).toBe('idle');
  });

  it('hands off only on a verified reset, then reconnects the same session and discards stale sockets', () => {
    vi.useFakeTimers();
    const { room, dial, url, socket } = setup();
    room.connect(options);
    const owner = { ...host, playerId: room.playerId };
    const ready = lobby(owner, [owner, guest]);
    const playing = { ...ready, status: 'playing' as const };
    const wire = socket();
    wire.receive({ t: 'lobby', lobby: ready });
    wire.receive({ t: 'lobby', lobby: playing });
    expect(wire.sent.at(-1)).toEqual({ t: 'resyncRequest' });
    expect(room.get().match).toBeUndefined();
    const { state } = buildBattleScenario(ready.config);
    const snapshot = { t: 'resyncState' as const, seq: 0, events: [], state, stateHash: stateHash(state) };
    wire.receive({ ...snapshot, stateHash: 'invalid' });
    expect(room.get().match).toBeUndefined();
    expect(room.get().connection).toBe('reconnecting');
    wire.receive(snapshot);
    const match = room.get().match;
    expect(match?.config.localPlayerId).toBe(room.playerId);
    expect(match?.room).toBe(room);
    expect(room.get().resets).toBe(1);
    wire.drop();
    expect(room.get().connection).toBe('reconnecting');
    expect(wire.messages.size).toBe(0);
    vi.advanceTimersByTime(750);
    expect(dial).toHaveBeenCalledTimes(2);
    expect(url().searchParams.get('room')).toBe(roomId);
    expect(url().searchParams.get('player')).toBe(room.playerId);
    const next = socket();
    next.receive({ t: 'lobby', lobby: playing });
    expect(vi.getTimerCount()).toBe(0);
    expect(next.sent).toEqual([{ t: 'resyncRequest' }]);
    expect(room.get().connection).toBe('reconnecting');
    const resumed = structuredClone(state);
    if (!resumed.combat) throw new Error('expected combat');
    resumed.combat.round += 1;
    next.receive({ ...snapshot, seq: 1, state: resumed, stateHash: stateHash(resumed) });
    expect(room.get().match).toBe(match);
    expect(match?.game.session.getState().combat?.round).toBe(resumed.combat.round);
    expect(room.get().connection).toBe('online');
    expect(room.get().resets).toBe(2);
    room.leave();
    expect(next.close).toHaveBeenCalledTimes(1);
    expect(next.messages.size + next.closes.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(room.get()).toEqual({ connection: 'idle', error: null, turn: 'other', resets: 0 });
  });

  it('reports roomNotFound and detaches without retrying a rejected join', () => {
    vi.useFakeTimers();
    const { room, socket, dial } = setup();
    room.connect({ ...options, code: roomId });
    socket().receive({ t: 'commandRejected', seq: 0, reasons: [{ code: 'roomNotFound' }] });
    expect(room.get()).toMatchObject({ connection: 'disconnected', error: 'roomNotFound' });
    expect(socket().close).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(dial).toHaveBeenCalledOnce();
    room.leave();
    expect(room.get().error).toBeNull();
  });
});
