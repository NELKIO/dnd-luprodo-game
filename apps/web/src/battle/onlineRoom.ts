import {
  applySessionCommand,
  type BattleConfig,
  type CombatantSlot,
  chooseAiCommand,
  chooseAiReaction,
  type RoomLobbyState,
  stateHash,
  type TeamSide,
  type Transport,
  validCommand,
} from '@luprodo/game';
import { type Command, type CommandResult, type GameState, sharedTurnGroup } from '@luprodo/rules';
import {
  createHostAuthority,
  DEFAULT_NOSTR_RELAYS,
  type HostAuthority,
  type Hosted,
  HostlessError,
  listSeats,
  newRoomCode,
  pruneSeats,
  realClock,
  type SessionOptions,
} from 'hostless';
import { createGameSession, type HubGame } from '../session';
import type { RoomInvite } from '../url';
import { ChalkBoard, type ChalkDraft, type ChalkMark } from './chalkMarks';
import {
  activeOwner,
  chalkPlayer,
  matchOffline,
  type OnlineRoomAction,
  type OnlineRoomDoc,
  playerFor,
  roomEngine,
  validateChalk,
} from './hostlessEngine';

export { assignControllers, canLaunch, canStart, controlsSlot } from './hostlessEngine';

const APP = { id: 'luprodo-dnd', protocol: 2 };
// Drop relays verified dead (HTTP 503 on every attempt) so clients don't spam failed sockets.
const NOSTR_RELAYS = DEFAULT_NOSTR_RELAYS.filter((url) => !url.includes('relay.mleku.dev'));
type Authority = Hosted<HostAuthority<OnlineRoomDoc, OnlineRoomAction>>;
type Network = Pick<SessionOptions, 'clock' | 'paths' | 'storage' | 'locks' | 'leaveOnPageHide' | 'kdfIterations'>;
export interface OnlineMatch {
  game: HubGame;
  config: BattleConfig;
  room: OnlineRoom;
  matchId: number;
}
interface RoomView {
  connection: 'idle' | 'connecting' | 'online' | 'reconnecting' | 'disconnected';
  route: 'direct' | 'tabs' | 'relay' | 'waitingPeer' | 'absent';
  offline: string[];
  lobby?: RoomLobbyState;
  match?: OnlineMatch;
  chalkMarks: readonly ChalkMark[];
  error: string | null;
  turn: 'mine' | 'other' | 'ai' | 'ended';
  resets: number;
  countdown?: number;
  canSkip?: boolean;
  retryReaction?: boolean;
}
function initialView(): RoomView {
  return {
    connection: 'idle',
    route: 'waitingPeer',
    offline: [],
    chalkMarks: [],
    error: null,
    turn: 'other',
    resets: 0,
  };
}
function fallback(state: GameState): Command | undefined {
  if (state.pendingReaction) return { t: 'reaction', promptId: state.pendingReaction.id, accept: false };
  if (state.combat) return { t: 'endTurn', actor: state.combat.turn.actorId };
}

/** A tab may be the guest of another tab on this browser. Web Locks protect each saved identity. */
function guestTab(code: string, save?: boolean | null) {
  try {
    const key = `${APP.id}:${code}`;
    if (save === null) sessionStorage.removeItem(key);
    else if (save !== undefined) sessionStorage.setItem(key, save ? 'guest' : 'host');
    return sessionStorage.getItem(key) === 'guest';
  } catch {
    return false;
  }
}

/** Room lifetime is independent of the current GameSession and its renderer. */
export class OnlineRoom {
  private view = initialView();
  private readonly chalk = new ChalkBoard();
  private chalkTimer?: ReturnType<typeof realClock.setTimeout>;
  private markSeq = 0;
  private listeners = new Set<() => void>();
  private authority?: Authority;
  private epoch = 0;
  private offs: (() => void)[] = [];
  private commit?: Parameters<NonNullable<Transport['onRemoteEvents']>>[0];
  private pending: { id: string; hash: string }[] = [];
  private guard?: { key: string; since: number; retries?: number; gaveUp?: boolean };
  private ai?: { key: string; count: number; due: number };
  private pruned = false;
  private readonly clock;
  private rendered?: number;
  private readonly network: Network;
  private readonly waitForRenderer: boolean;
  constructor({ waitForRenderer = false, ...network }: Network & { waitForRenderer?: boolean } = {}) {
    this.network = network;
    this.waitForRenderer = waitForRenderer;
    this.clock = network.clock ?? realClock;
  }

  get playerId() {
    return playerFor(this.authority?.seatNumber ?? -1);
  }
  get isHost() {
    return !!this.authority?.isHost;
  }
  get invite(): RoomInvite | undefined {
    const a = this.authority;
    return a?.host ? { room: a.room.code, host: a.host.slice(0, 16) } : undefined;
  }
  get = () => this.view;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private publish(change: Partial<RoomView>) {
    if (change.connection && change.connection !== 'online') {
      this.clearChalk();
      change.chalkMarks = [];
    }
    this.view = { ...this.view, ...change };
    for (const fn of this.listeners) fn();
  }

  async connect(name: string, invite?: RoomInvite) {
    const closing = this.leave();
    const epoch = this.epoch;
    this.publish({ connection: 'connecting' });
    try {
      const code = invite?.room ?? newRoomCode();
      await closing;
      if (epoch !== this.epoch) return;
      if (!this.pruned) {
        this.pruned = true;
        await pruneSeats(
          APP.id,
          { idleMs: 7 * 24 * 60 * 60 * 1000 },
          { storage: this.network.storage, locks: this.network.locks, now: () => this.clock.now() },
        ).catch(() => {});
        if (epoch !== this.epoch) return;
      }
      const seats = listSeats(APP.id, this.network.storage).filter((s) => s.room === code);
      const saved = seats.find((s) => s.role === 'authority:host' && s.hasJournal);
      const asGuest = !this.network.storage && guestTab(code) && seats.some((s) => s.role === 'authority:guest');
      const recoverHost = saved && !asGuest && (!invite?.host || saved.peerId.startsWith(invite.host));
      const open = (role: 'host' | 'guest') =>
        createHostAuthority({
          ...this.network,
          ...(this.network.paths ? {} : { nostr: { relays: NOSTR_RELAYS } }),
          app: APP,
          code,
          role,
          host: invite?.host,
          engine: roomEngine(code),
          meta: { name: name.trim().slice(0, 32) },
          maxSeats: 8,
          presenceMs: 3000,
        });
      let a: Authority;
      try {
        a = await open(!invite || recoverHost ? 'host' : 'guest');
      } catch (e) {
        if (!recoverHost || !(e instanceof HostlessError) || e.code !== 'seat-busy') throw e;
        a = await open('guest');
      }
      if (epoch !== this.epoch) return a.close();
      this.authority = a;
      if (!this.network.storage) guestTab(code, !a.isHost);
      this.listen(a);
    } catch {
      if (epoch === this.epoch) this.fail('connectionFailed');
    }
  }

  private clearChalk() {
    if (this.chalkTimer !== undefined) this.clock.clearTimeout(this.chalkTimer);
    this.chalkTimer = undefined;
    this.chalk.reset();
  }
  private showChalk() {
    if (this.chalkTimer !== undefined) this.clock.clearTimeout(this.chalkTimer);
    const next = this.chalk.nextExpiry;
    this.chalkTimer =
      next === undefined
        ? undefined
        : this.clock.setTimeout(
            () => {
              this.chalk.prune(this.clock.now());
              this.showChalk();
            },
            Math.max(0, next - this.clock.now()),
          );
    this.publish({ chalkMarks: this.chalk.marks });
  }
  /** GameHost calls this from a preview, not from combat input. The host echoes accepted marks. */
  sendMark(mark: ChalkDraft): boolean {
    const a = this.authority;
    const doc = a?.state;
    const game = this.view.match?.game;
    if (!a || !doc || !game || !a.host || a.seatNumber === null || this.view.connection !== 'online') return false;
    const round = game.session.getState().combat?.round;
    const input = {
      t: 'chalkMark',
      matchId: this.view.match?.matchId,
      round,
      id: `${a.seatNumber}:${this.clock.now()}:${++this.markSeq}`,
      kind: mark.kind === 'go' ? 'move' : mark.kind,
      from: mark.from,
      to: mark.to,
      ackOf: mark.ackOf,
    };
    const valid = validateChalk(doc, a.seatNumber, input, game.session.map);
    if (!valid) return false;
    if (a.isHost) return this.receiveMark(a, a.seatNumber, valid.packet);
    return a.room.channel('chalkMark').send(a.host, valid.packet, { reliable: false });
  }
  private receiveMark(a: Authority, seat: number, raw: unknown): boolean {
    const doc = a.state;
    const match = this.view.match;
    if (a !== this.authority || !doc || !match || match.matchId !== doc.matchId || this.view.connection !== 'online')
      return false;
    const map = match.game.session.map;
    const valid = validateChalk(doc, seat, raw, map);
    if (!valid || valid.packet.round !== match.game.session.getState().combat?.round) return false;
    const { player, packet } = valid;
    const accepted = this.chalk.accept(packet, player.playerId, player.name, map, this.clock.now(), a.isHost);
    if (!accepted) return false;
    if (a.isHost) {
      const channel = a.room.channel('chalkMark');
      for (const [peer, recipient] of Object.entries(a.seats)) {
        if (recipient !== 0 && chalkPlayer(doc, recipient))
          channel.send(peer, { ...accepted, seat }, { reliable: false });
      }
    }
    this.showChalk();
    return true;
  }

  private listen(a: Authority) {
    const { room } = a;
    const timeout = this.clock.setTimeout(() => {
      if (!this.view.lobby) this.fail('roomNotFound');
    }, 30000);
    const timer = this.clock.setInterval(() => this.tick(), 250);
    this.offs = [
      () => this.clock.clearInterval(timer),
      () => this.clock.clearTimeout(timeout),
      room.channel('chalkMark').on(({ peer, data }) => {
        // Only the authenticated host can relay a seat. A request never chooses its author.
        if (a.isHost) {
          const seat = a.seats[peer];
          if (seat !== undefined && seat !== 0) this.receiveMark(a, seat, data);
        } else if (peer === a.host) {
          const seat = (data as { seat?: unknown } | null)?.seat;
          if (typeof seat === 'number' && Number.isSafeInteger(seat)) this.receiveMark(a, seat, data);
        }
      }),
      a.on('state', (doc, info) => {
        const batch = ['command', 'aiStep', 'skip'].includes(info.action?.t ?? '');
        const isOwnBatch = info.seat !== null && info.seat === a.seatNumber;
        this.receive(doc, info.kind === 'snapshot', batch, isOwnBatch);
        if (info.kind === 'join') this.presence();
      }),
      a.on('rejected', ({ id }) => {
        if (this.pending.some((p) => p.id === id) && a.state) this.receive(a.state, true, false);
        this.publish({ error: 'invalidConfig' });
      }),
      a.on('host', ({ online }) => {
        if (this.view.lobby) this.publish({ connection: online ? 'online' : 'reconnecting' });
        this.presence();
      }),
      a.on('desync', () => this.publish({ connection: 'reconnecting' })),
      a.on('full', () => this.fail('full')),
      room.on('incompatible', () => {
        if (!a.isHost && !this.view.lobby) this.fail('invalidRoom');
      }),
      ...(['peer-join', 'peer-back', 'peer-away', 'peer-restart', 'peer-leave', 'route'] as const).map((event) =>
        room.on(event, () => this.presence()),
      ),
    ];
    if (a.state && a.seatNumber !== null) this.receive(a.state, true, false);
    this.presence();
  }

  private presence() {
    const a = this.authority;
    if (!a) return;
    const peers = a.room.getPeers().filter((p) => p.state === 'connected');
    const peer = a.isHost ? peers.find((p) => a.seats[p.id] !== undefined) : peers.find((p) => p.id === a.host);
    if (a.isHost && a.state) {
      const offline = Object.entries(a.seats)
        .filter(([id, seat]) => seat !== 0 && !peers.some((p) => p.id === id))
        .map(([, seat]) => playerFor(seat));
      if (matchOffline(offline, a.state.match?.released).join() !== a.state.offline.join()) {
        a.act({ t: 'presence', offline });
      }
    }
    const route = peer
      ? peer.paths.includes('broadcast')
        ? 'tabs'
        : peer.route === 'relay'
          ? 'relay'
          : 'direct'
      : this.view.offline.length
        ? 'absent'
        : 'waitingPeer';
    this.publish({ route, ...(!a.isHost && !peer && this.view.lobby ? { connection: 'reconnecting' as const } : {}) });
  }

  private receive(doc: OnlineRoomDoc, snapshot: boolean, batch: boolean, isOwnBatch = false) {
    const { lobby, match, offline } = doc;
    if (!this.isHost && !lobby.members.some((m) => m.playerId === this.playerId)) {
      this.fail('connectionFailed');
      return;
    }
    const leftCombat = this.isHost && this.view.lobby?.status === 'playing' && lobby.status !== 'playing';
    let current = this.view.match;
    let resets = this.view.resets;
    if (current && (!match || current.matchId !== doc.matchId)) {
      current.game.session.dispose?.();
      current = undefined;
      this.ai = this.guard = undefined;
      this.pending = [];
    }
    if (match) {
      if (!current) {
        // A new occupant of a released seat is a spectator until the next match.
        // Never let the local input controller optimistically play the former guest's turn.
        const playerId = match.released?.includes(this.playerId) ? `spectator:${this.playerId}` : this.playerId;
        const config = { ...lobby.config, localPlayerId: playerId };
        const transport: Transport = {
          playerId,
          submit: (cmd) => this.submit(cmd),
          onRemoteEvents: (fn) => {
            this.commit = fn;
            return () => {
              if (this.commit === fn) this.commit = undefined;
            };
          },
        };
        const game = createGameSession({ cp: 'combat', battleConfig: config, transport });
        current = { room: this, config, game, matchId: doc.matchId };
        snapshot = true;
      }
      // A guest may submit multiple commands in one click. Matched optimistic batches already played.
      if (!snapshot && batch) {
        const predicted = isOwnBatch ? this.pending.shift() : undefined;
        if (predicted) snapshot = predicted.hash !== stateHash(match.state);
        else if (!isOwnBatch || !this.pending.length) this.commit?.(match.lastBatch, match.state, false);
      }
      if (snapshot) {
        this.pending = [];
        // GameSession appends to its history array; never give it the journal's array.
        this.commit?.([...(match.history ?? match.lastBatch)], match.state, true);
        resets++;
      }
    }
    if (snapshot || !match || lobby.status !== 'playing') this.clearChalk();
    if (match && lobby.status === 'playing') this.chalk.reset(doc.matchId, match.state.combat?.round);
    this.chalk.prune(this.clock.now(), offline);
    const owner = match && activeOwner(match.state);
    if (!owner || !offline.includes(owner)) this.guard = undefined;
    const turn =
      lobby.status === 'ended'
        ? 'ended'
        : owner === 'ai'
          ? 'ai'
          : owner && owner === current?.config.localPlayerId
            ? 'mine'
            : 'other';
    this.publish({
      lobby,
      offline,
      match: current,
      chalkMarks: this.chalk.marks,
      turn,
      resets,
      connection: 'online',
      error: null,
      ...(batch || !match || !offline.includes(owner ?? '')
        ? { countdown: undefined, canSkip: false, retryReaction: false }
        : {}),
    });
    // A replacement may have disconnected while its reused seat was pinned offline for combat.
    if (snapshot || leftCombat || (this.view.route === 'absent' && !offline.length)) this.presence();
  }

  private submit(cmd: Command): CommandResult {
    const a = this.authority;
    const doc = a?.state;
    const session = this.view.match?.game.session;
    if (!a || !doc?.match || !session || this.view.connection !== 'online')
      return { ok: false, reasons: [{ code: 'disconnected' }] };
    if (doc.match.released?.includes(this.playerId) || !validCommand(cmd, session.content))
      return { ok: false, reasons: [{ code: 'invalidCommand' }] };
    // GameSession requires a synchronous result. Host acts echo synchronously; guests reconcile by step + hash.
    const result = applySessionCommand(session.getState(), cmd, session.content, session.map);
    if (!result.ok) return result;
    const id = a.act({ t: 'command', cmd, matchId: doc.matchId, step: doc.match.step + this.pending.length });
    if (id === null) return { ok: false, reasons: [{ code: 'invalidCommand' }] };
    if (typeof id === 'string') this.pending.push({ id, hash: stateHash(result.state) });
    return result;
  }

  rendererReady(matchId: number) {
    this.rendered = matchId;
  }

  /** Only the host consults the wall clock or AI planner. Peers replay the chosen command. */
  private tick() {
    const a = this.authority;
    const doc = a?.state;
    const session = this.view.match?.game.session;
    if (!a?.isHost || !doc?.match || !session || doc.lobby.status !== 'playing') return;
    const { state, step } = doc.match;
    const owner = activeOwner(state);
    const now = this.clock.now();
    const actor = state.pendingReaction?.who ?? state.combat?.turn.actorId;
    const key = `${doc.matchId}:${state.combat?.round}:${state.combat?.index}:${actor}:${state.pendingReaction?.id}`;
    const pass = fallback(state);
    if (!pass || !actor) return;
    const group = state.pendingReaction ? undefined : sharedTurnGroup(state);
    const guardKey = state.pendingReaction
      ? `${key}:${step}`
      : `${doc.matchId}:${state.combat?.round}:${owner}:${group?.join(',') || actor}`;
    if (owner && doc.offline.includes(owner)) {
      if (this.guard?.key !== guardKey) this.guard = { key: guardKey, since: now, retries: 0 };
      const guard = this.guard;
      const elapsed = now - guard.since;
      if (state.pendingReaction) {
        if (!guard.gaveUp) {
          const countdown = Math.ceil((10000 - elapsed) / 1000);
          if (countdown <= 0) {
            if (a.act({ t: 'skip', cmd: pass, step, matchId: doc.matchId }) === null) {
              if (this.guard === guard) {
                guard.retries = (guard.retries ?? 0) + 1;
                if (guard.retries >= 3) {
                  guard.gaveUp = true;
                  this.publish({ countdown: undefined, retryReaction: true });
                }
              }
            } else if (this.guard === guard) {
              guard.retries = 0;
            }
          } else if (countdown !== this.view.countdown) this.publish({ countdown });
        }
      } else if (elapsed >= 15000 && !this.view.canSkip) this.publish({ canSkip: true });
    } else this.guard = undefined;
    if (owner !== 'ai' || (this.waitForRenderer && this.rendered !== doc.matchId)) return;
    if (this.ai?.key !== key) this.ai = { key, count: 0, due: now + 750 };
    if (now < this.ai.due || !session.presentation.isIdle()) return;
    this.ai.due = now + 750;
    let cmd: Command | null = null;
    try {
      if (this.ai.count++ < 12)
        cmd = state.pendingReaction
          ? chooseAiReaction(state, session.content, session.map)
          : chooseAiCommand(state, actor, session.content, session.map);
    } catch {
      /* End an unplannable turn rather than stalling. */
    }
    const act = (cmd: Command) => a.act({ t: 'aiStep', cmd, step, matchId: doc.matchId });
    if (!cmd || act(cmd) === null) act(pass);
  }

  retryReaction() {
    // Host authority is the source of truth; never reuse an old decline command.
    const a = this.authority;
    const doc = a?.state;
    if (!a?.isHost || !doc?.match || !this.guard?.gaveUp || doc.lobby.status !== 'playing') return;
    const { state, step } = doc.match;
    const prompt = state.pendingReaction;
    const owner = activeOwner(state);
    if (
      !prompt ||
      !owner ||
      !doc.offline.includes(owner) ||
      this.guard.key !==
        `${doc.matchId}:${state.combat?.round}:${state.combat?.index}:${prompt.who}:${prompt.id}:${step}`
    )
      return;
    this.guard.gaveUp = false;
    this.guard.retries = 0;
    this.publish({ retryReaction: false });
    this.tick();
  }

  skipTurn() {
    const a = this.authority;
    const initial = a?.state;
    if (!a?.isHost || !this.view.canSkip || !initial?.match || initial.match.state.pendingReaction) return;
    const owner = activeOwner(initial.match.state);
    const initialRound = initial.match.state.combat?.round;
    if (!owner || !initial.offline.includes(owner) || initialRound === undefined) return;
    const group = sharedTurnGroup(initial.match.state);
    const max = Math.max(1, group.length);
    for (let i = 0; i < max; i++) {
      const doc = a.state;
      if (!doc?.match || doc.lobby.status !== 'playing' || doc.match.state.pendingReaction) break;
      const state = doc.match.state;
      if (state.combat?.round !== initialRound || activeOwner(state) !== owner || !doc.offline.includes(owner)) break;
      if (i > 0 && !group.includes(state.combat?.turn.actorId ?? '')) break;
      const prevActor = state.combat?.turn.actorId;
      const cmd = fallback(state);
      if (cmd?.t !== 'endTurn') break;
      if (a.act({ t: 'skip', cmd, step: doc.match.step, matchId: doc.matchId }) === null) {
        this.publish({ error: 'invalidConfig' });
        break;
      }
      const after = a.state?.match?.state;
      if (!after?.combat || after.combat.turn.actorId === prevActor) break;
    }
  }
  private send(action: OnlineRoomAction) {
    if (this.view.connection !== 'online') return;
    if (this.authority?.act(action) === null) this.publish({ error: 'invalidConfig' });
  }
  updateConfig(config: BattleConfig) {
    if (this.isHost) this.send({ t: 'updateConfig', config });
  }
  setReady(ready: boolean) {
    this.send({ t: 'setReady', ready });
  }
  setTeam(team: TeamSide) {
    this.send({ t: 'setTeam', team });
  }
  submitSlot(team: TeamSide, slot: CombatantSlot) {
    this.send({ t: 'submitSlot', team, slot });
  }
  removeOwnSlot(slotId: string) {
    this.send({ t: 'removeOwnSlot', slotId });
  }
  startMatch() {
    if (this.isHost) this.send({ t: 'startMatch' });
  }
  rematch() {
    if (this.isHost) this.send({ t: 'rematch', seed: newRoomCode() });
  }
  returnToLobby() {
    if (this.isHost) this.send({ t: 'lobby' });
  }
  removeOffline(id: string) {
    const a = this.authority;
    if (!a?.isHost || a.state?.lobby.status !== 'lobby' || !a.state.offline.includes(id)) return;
    const peer = Object.keys(a.seats).find((p) => playerFor(a.seats[p] ?? -1) === id);
    if (peer) a.release(peer);
  }
  private fail(error: string) {
    void this.leave();
    this.publish({ connection: 'disconnected', error });
  }
  async leave(forget = false) {
    this.epoch++;
    this.clearChalk();
    for (const off of this.offs.splice(0)) off();
    const a = this.authority;
    this.authority = undefined;
    this.rendered = undefined;
    this.view.match?.game.session.dispose?.();
    this.ai = this.guard = undefined;
    this.pending = [];
    this.view = initialView();
    this.publish({});
    if (forget && a) {
      if (!this.network.storage) guestTab(a.room.code, null);
      if (a.seat) {
        try {
          a.destroy();
          await a.room.leave();
        } finally {
          await a.seat.remove();
        }
        return;
      }
    }
    await a?.close();
  }
}
