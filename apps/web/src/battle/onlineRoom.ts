import {
  type BattleConfig,
  type BrowserSocket,
  createMultiplayerTransport,
  type MultiplayerMessage,
  type MultiplayerTransport,
  type RoomLobbyState,
  type RoomMember,
  type TeamSide,
  type Transport,
  wrapWebSocket,
} from '@luprodo/game';
import { createGameSession, type HubGame } from '../session';

export const DEFAULT_ENDPOINT = 'ws://127.0.0.1:8787';
export const ROOM_CODE = /^[A-Z0-9]{6}$/;

export function serverUrl(endpoint: string, path: 'ws' | 'health' | 'rooms') {
  const url = new URL(endpoint);
  if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password) throw new Error('invalidEndpoint');
  if (path !== 'ws') url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  return new URL(`/${path}`, url);
}

export interface RoomOptions {
  endpoint: string;
  name: string;
  team: TeamSide;
  code: string;
}

export interface OnlineMatch {
  game: HubGame;
  config: BattleConfig;
  room: OnlineRoom;
}

type Connection = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'disconnected';
interface RoomView {
  connection: Connection;
  lobby?: RoomLobbyState;
  match?: OnlineMatch;
  error: string | null;
  turn: 'mine' | 'other' | 'ai' | 'ended';
  resets: number;
}

function initialView(): RoomView {
  return { connection: 'idle', error: null, turn: 'other', resets: 0 };
}

/** Local P1/P2 are not network identities. Keep explicit assignments and fill new slots by side. */
export function assignControllers(config: BattleConfig, members: RoomMember[]): BattleConfig {
  function side(team: TeamSide) {
    const players = members.filter((m) => (config.mode === 'coop' ? team === 'alpha' : m.team === team));
    return config[team].map((slot, i) => {
      if (config.mode === 'coop' && team === 'beta') return { ...slot, controller: 'ai' };
      if (slot.controller !== 'p1' && slot.controller !== 'p2') return slot;
      return { ...slot, controller: players[i % players.length]?.playerId ?? 'ai' };
    });
  }
  return { ...config, alpha: side('alpha'), beta: side('beta') };
}

export function canStart(lobby: RoomLobbyState) {
  const slots = [...lobby.config.alpha, ...lobby.config.beta];
  return (
    lobby.status === 'lobby' &&
    lobby.members.every((m) => m.ready) &&
    slots.every((s) => s.controller === 'ai' || lobby.members.some((m) => m.playerId === s.controller))
  );
}

/** The room owns the socket across the lazy lobby → GameHost transition. Only the relay runs AI. */
export class OnlineRoom {
  private view = initialView();
  private listeners = new Set<() => void>();
  private socket?: BrowserSocket;
  private transport: MultiplayerTransport | undefined;
  private game: HubGame | undefined;
  private unsubSession: (() => void) | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private detach = () => {};
  private retries = 0;
  private options!: RoomOptions;
  private commit?: Parameters<MultiplayerTransport['onRemoteEvents']>[0];
  readonly playerId = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join('');

  constructor(private dial = (url: string) => wrapWebSocket(new WebSocket(url))) {}

  get = () => this.view;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private publish(change: Partial<RoomView>) {
    this.view = { ...this.view, ...change };
    for (const fn of this.listeners) fn();
  }

  connect(options: RoomOptions) {
    this.leave();
    this.options = options;
    this.retries = 0;
    this.open();
  }

  private open() {
    const { endpoint, name, team, code } = this.options;
    const lobby = this.view.lobby;
    this.publish({ connection: lobby ? 'reconnecting' : 'connecting', error: null });
    try {
      const url = serverUrl(endpoint, 'ws');
      url.search = new URLSearchParams({
        room: lobby?.roomId ?? code,
        player: this.playerId,
        name,
        team: lobby?.members.find((m) => m.playerId === this.playerId)?.team ?? team,
      }).toString();
      const socket = this.dial(url.href);
      this.socket = socket;
      const offClose = socket.onClose(() => this.lost());
      const offMessage = socket.onMessage((data) => {
        try {
          this.receive(JSON.parse(data));
        } catch {
          this.fail('invalidRoom');
        }
      });
      this.detach = () => {
        offClose();
        offMessage();
      };
      this.timer = setTimeout(() => this.lost(), 8000);
    } catch {
      this.fail('connectionFailed');
    }
  }

  private receive(message: MultiplayerMessage) {
    if (message.t === 'commandRejected' && !this.view.match) {
      const code = message.reasons[0]?.code;
      if (!this.view.lobby) this.fail(code === 'roomNotFound' ? code : 'connectionFailed');
      else this.publish({ error: code === 'invalidConfig' ? code : 'notReady' });
    }
    if (message.t !== 'lobby') return;
    const { lobby } = message;
    const previous = this.view.lobby;
    if (!lobby.members.some((m) => m.playerId === this.playerId)) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    if (lobby.status !== 'lobby') {
      this.publish({ lobby });
      if (!this.transport) this.attachMatch(lobby);
      return;
    }
    this.retries = 0;
    this.publish({ lobby, connection: 'online', error: null });
    if (lobby.hostId !== this.playerId) return;
    const { config } = lobby;
    // The server starts with the host on Alpha and an AI scout on Beta.
    if (!previous && this.options.team === 'beta' && config.mode === 'pvp') {
      this.updateConfig({
        ...config,
        alpha: config.alpha.map((s) => ({ ...s, controller: 'ai' })),
        beta: config.beta.map((s) => ({ ...s, controller: this.playerId })),
      });
      return;
    }
    // connect() first announces a placeholder; join then publishes the display name and preference.
    const guest = lobby.members.find(
      (m) =>
        m.playerId !== this.playerId &&
        m.name !== m.playerId &&
        !previous?.members.some((p) => p.playerId === m.playerId && p.name !== p.playerId),
    );
    if (!guest || [...config.alpha, ...config.beta].some((s) => s.controller === guest.playerId)) return;
    const sides: TeamSide[] =
      config.mode === 'coop' ? ['alpha'] : [guest.team, guest.team === 'alpha' ? 'beta' : 'alpha'];
    for (const side of sides) {
      const free = config[side].find((s) => s.controller === 'ai');
      if (!free) continue;
      this.updateConfig({
        ...config,
        [side]: config[side].map((s) => (s === free ? { ...s, controller: guest.playerId } : s)),
      });
      break;
    }
  }

  private attachMatch(lobby: RoomLobbyState) {
    const socket = this.socket;
    if (!socket) return;
    const playerId = this.playerId;
    const config = { ...lobby.config, localPlayerId: playerId };
    // A stable adapter lets a reconnect replace the wire, not the session or its renderer.
    const adapter: Transport = {
      playerId,
      submit: (cmd) => this.transport?.submit(cmd) ?? { ok: false, reasons: [{ code: 'disconnected' }] },
      onRemoteEvents: (fn) => {
        this.commit = fn;
        return () => {
          this.commit = undefined;
        };
      },
      dispose: () => this.disconnect(),
    };
    const game = this.game ?? createGameSession({ cp: 'combat', battleConfig: config, transport: adapter });
    if (!this.game) {
      this.game = game;
      this.unsubSession = game.session.subscribe((state) => {
        const actor = state.pendingReaction?.who ?? state.combat?.turn.actorId;
        const owner = actor && state.entities[actor]?.controller;
        const turn = state.mode !== 'combat' ? 'ended' : owner === playerId ? 'mine' : owner === 'ai' ? 'ai' : 'other';
        if (turn !== this.view.turn) this.publish({ turn });
      });
    }
    const { content, map, getState } = game.session;
    const transport = createMultiplayerTransport(socket, { playerId, content, map, getState });
    this.transport = transport;
    transport.onDesync(() => this.publish({ connection: 'reconnecting' }));
    // onRemoteEvents requests a snapshot and validates its hash before calling us.
    transport.onRemoteEvents((events, state, reset) => {
      this.commit?.(events, state, reset);
      if (!reset) return;
      clearTimeout(this.timer);
      this.timer = undefined;
      this.retries = 0;
      this.publish({
        match: this.view.match ?? { game, config, room: this },
        connection: 'online',
        error: null,
        resets: this.view.resets + 1,
      });
    });
  }

  private send(message: MultiplayerMessage) {
    if (this.view.connection !== 'online' || this.view.lobby?.status !== 'lobby') return;
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      this.lost();
    }
  }

  updateConfig(config: BattleConfig) {
    if (this.view.lobby?.hostId === this.playerId) this.send({ t: 'updateConfig', config });
  }
  setReady(ready: boolean) {
    this.send({ t: 'setReady', ready });
  }
  startMatch() {
    const lobby = this.view.lobby;
    if (lobby?.hostId === this.playerId && canStart(lobby)) this.send({ t: 'startMatch' });
  }

  private disconnect() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.detach();
    this.detach = () => {};
    if (this.transport) this.transport.dispose();
    else this.socket?.close();
    this.transport = undefined;
    this.socket = undefined;
  }

  private fail(error: string) {
    this.disconnect();
    this.publish({ connection: 'disconnected', error });
  }

  private lost() {
    this.disconnect();
    if (!this.view.lobby || this.retries >= 3) return this.fail('connectionFailed');
    this.publish({ connection: 'reconnecting' });
    this.timer = setTimeout(() => this.open(), 750 * 2 ** this.retries++);
  }

  leave() {
    this.disconnect();
    this.unsubSession?.();
    this.unsubSession = undefined;
    this.game?.session.dispose?.();
    this.game = undefined;
    this.view = initialView();
    this.publish({});
  }
}
