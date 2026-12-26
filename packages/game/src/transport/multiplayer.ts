import {
  type Command,
  type CommandResult,
  type CompiledMap,
  type ContentBundle,
  type GameEvent,
  type GameState,
  isGameState,
  type PlayerId,
  type Reason,
} from '@luprodo/rules';
import { chooseAiCommand, chooseAiReaction } from '../ai/brain';
import type { BattleConfig, TeamSide } from '../battle/config';
import { buildBattleScenario } from '../battle/scenarioBuilder';
import { ownsCommand } from '../control';
import type { Transport } from '../types';
import { applySessionCommand } from './local';

// Shared by the browser host authority and the in-memory relay.
export { applySessionCommand, ownsCommand };
export type RoomId = string;
export interface RoomMember {
  playerId: PlayerId;
  name: string;
  team: TeamSide;
  ready: boolean;
}
export interface RoomLobbyState {
  roomId: RoomId;
  hostId: PlayerId;
  config: BattleConfig;
  members: RoomMember[];
  status: 'lobby' | 'playing' | 'ended';
}
/** seq counts accepted commands, not events (some commands emit zero events). */
interface Submission {
  seq: number;
  playerId: PlayerId;
  cmd: Command;
}
export type MultiplayerMessage =
  | { t: 'join'; member: RoomMember }
  | { t: 'leave'; playerId: PlayerId }
  | { t: 'updateConfig'; config: BattleConfig }
  | { t: 'setReady'; ready: boolean }
  | { t: 'startMatch' }
  | { t: 'lobby'; lobby: RoomLobbyState }
  | ({ t: 'submitCommand' } & Submission)
  | ({ t: 'commandBroadcast'; stateHash: string } & Submission)
  | { t: 'commandRejected'; seq: number; reasons: Reason[] }
  | { t: 'resyncRequest'; resyncId?: number }
  | { t: 'resyncState'; resyncId?: number; seq: number; state: GameState; stateHash: string; events: GameEvent[] }
  | { t: 'ping' | 'pong'; nonce: string };
export interface SocketLike {
  send(data: string): void;
  onMessage(fn: (data: string) => void): () => void;
  close(): void;
}

/** Fast deterministic divergence checksum, not a signature or authorization mechanism. */
export function stateHash(state: GameState): string {
  return multiplayerChecksum(JSON.stringify(state));
}

export function multiplayerChecksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
// Follow reaction continuations without recursing on untrusted depth or revisiting a cycle.
function stripBias(state: GameState) {
  const seen = new Set<object>();
  let current: unknown = state;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const { rng, pendingReaction } = current as GameState;
    if (rng && typeof rng === 'object') delete rng.bias;
    const resume = pendingReaction?.resume;
    current = resume && typeof resume === 'object' && 'snapshot' in resume ? resume.snapshot : undefined;
  }
}

function notify<T extends unknown[]>(listeners: Set<(...args: T) => void>, ...args: T) {
  for (const fn of [...listeners]) {
    try {
      fn(...args);
    } catch {
      // A broken peer or subscriber must not interrupt ordered delivery.
    }
  }
}

function parse(data: string): MultiplayerMessage | undefined {
  try {
    const message = JSON.parse(data);
    if (message && typeof message.t === 'string') return message;
  } catch {
    return;
  }
}
function reject(code: string): Extract<CommandResult, { ok: false }> {
  return { ok: false, reasons: [{ code }] };
}

// The engine takes typed commands. Check untrusted JSON before passing it to the engine.
export function validCommand(c: Command, content: ContentBundle): boolean {
  const id = (v: unknown) => typeof v === 'string' && v.length > 0 && !Object.hasOwn(Object.prototype, v);
  const ids = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(id));
  const point = (v: unknown) =>
    !!v && typeof v === 'object' && ['x', 'y', 'z'].every((k) => Number.isFinite(Reflect.get(v, k)));
  if (!c || typeof c !== 'object') return false;
  switch (c.t) {
    case 'endTurn':
      return true;
    case 'switchTurnActor':
      return id(c.actor);
    case 'reaction':
      return typeof c.accept === 'boolean' && (c.option === undefined || id(c.option));
    case 'moveTo':
      return point(c.dest) && !c.group;
    case 'useAction': {
      const t = c.targets;
      return (
        id(c.action) &&
        Object.hasOwn(content.actions, c.action) &&
        !!t &&
        typeof t === 'object' &&
        !Array.isArray(t) &&
        ids(t.entities) &&
        ids(t.props) &&
        (t.point === undefined || point(t.point)) &&
        (t.points === undefined || (Array.isArray(t.points) && t.points.length <= 64 && t.points.every(point))) &&
        (t.direction === undefined || point(t.direction)) &&
        (c.slotLevel === undefined || (Number.isInteger(c.slotLevel) && c.slotLevel >= 1 && c.slotLevel <= 9)) &&
        (c.variant === undefined || id(c.variant)) &&
        (c.itemId === undefined || id(c.itemId))
      );
    }
    case 'transferItem':
      return id(c.itemId) && id(c.to) && (typeof c.from === 'string' ? id(c.from) : !!c.from && id(c.from.prop));
    case 'equip':
    case 'unequip':
      return (
        ['body', 'head', 'neck', 'cloak', 'hands', 'feet', 'ring1', 'ring2', 'mainHand', 'offHand', 'ranged'].includes(
          c.slot,
        ) &&
        (c.t === 'unequip' || id(c.itemId))
      );
    case 'setReactionPolicy':
      return id(c.reaction) && ['ask', 'auto', 'off'].includes(c.policy);
    case 'interact':
      return (
        ['open', 'loot', 'pickLock', 'climb', 'use', 'talk'].includes(c.verb) &&
        !!c.target &&
        typeof c.target === 'object' &&
        ('entity' in c.target ? id(c.target.entity) : id(c.target.prop))
      );
    default:
      return false;
  }
}

export interface MemoryRoomOptions {
  roomId?: RoomId;
  hostId?: PlayerId;
  config?: BattleConfig;
  packs?: readonly string[];
  autoAi?: boolean;
  lobby?: boolean;
}
interface Peer {
  id: PlayerId;
  deliver(message: MultiplayerMessage): void;
}

/** One authoritative match per relay. connect() is a trusted host-side identity binding;
 * neither join nor submitCommand can change the identity of an existing socket. */
export function createMemoryRoomRelay(options: MemoryRoomOptions = {}) {
  const peers = new Map<PlayerId, Peer>();
  const roomId = options.roomId ?? 'memory';
  const hostId = options.hostId ?? 'p1';
  let config: BattleConfig | undefined;
  let match: ReturnType<typeof buildBattleScenario> | undefined;
  let status: RoomLobbyState['status'] = 'lobby';
  let seq = 0;
  let members: RoomMember[] = [];
  const inbox: Array<() => void> = [];
  let dispatching = false;
  // A listener can synchronously reply. Finish delivering N to everyone before N+1.
  function dispatch(fn: () => void) {
    inbox.push(fn);
    if (dispatching) return;
    dispatching = true;
    try {
      while (inbox.length) inbox.shift()?.();
    } finally {
      dispatching = false;
    }
  }
  function broadcast(message: MultiplayerMessage) {
    for (const p of [...peers.values()]) p.deliver(message);
  }
  function lobby(): RoomLobbyState | undefined {
    return config ? structuredClone({ roomId, hostId, config, members, status }) : undefined;
  }
  function publishLobby() {
    const state = lobby();
    if (state) broadcast({ t: 'lobby', lobby: state });
  }
  function snapshot(peer: Peer, resyncId?: number) {
    if (!match || status === 'lobby') return;
    const state = structuredClone(match.state);
    stripBias(state);
    peer.deliver({
      t: 'resyncState',
      ...(resyncId !== undefined ? { resyncId } : {}),
      seq,
      state,
      stateHash: stateHash(state),
      events: match.events,
    });
  }
  function configure(next: BattleConfig) {
    if (status !== 'lobby') throw new Error('room.alreadyStarted');
    const copy = structuredClone(next);
    delete copy.localPlayerId;
    match = buildBattleScenario(copy, options.packs);
    config = copy;
    members = members.map((member) => ({
      ...member,
      team: copy.beta.some((s) => s.controller === member.playerId) ? 'beta' : 'alpha',
      ready: false,
    }));
    publishLobby();
  }
  function start(next?: BattleConfig) {
    if (next) configure(next);
    if (!match || status !== 'lobby') throw new Error('room.notReady');
    status = 'playing';
    publishLobby();
    for (const p of peers.values()) snapshot(p);
    scheduleAi();
  }
  function command(playerId: PlayerId, cmd: Command): CommandResult {
    if (!match || status !== 'playing') return reject('notInCombat');
    const { state, content, map } = match;
    if (playerId !== 'ai' && (!validCommand(cmd, content) || !ownsCommand(state, cmd, playerId)))
      return reject('notYourTurn');
    let result: CommandResult;
    try {
      result = applySessionCommand(state, cmd, content, map);
    } catch {
      return reject('invalidCommand');
    }
    if (!result.ok) return result;
    match.state = result.state;
    match.events.push(...result.events);
    if (result.state.mode !== 'combat') status = 'ended';
    broadcast({ t: 'commandBroadcast', seq: ++seq, cmd, playerId, stateHash: stateHash(result.state) });
    if (status === 'ended') publishLobby();
    else scheduleAi();
    return result;
  }
  let scheduled = false;
  let turnKey = '';
  let aiCommands = 0;
  function scheduleAi() {
    if (options.autoAi === false || scheduled || !peers.size || status !== 'playing' || !match) return;
    const { state, content, map } = match;
    const actor = state.pendingReaction?.who ?? state.combat?.turn.actorId;
    if (!actor || state.entities[actor]?.controller !== 'ai') return;
    scheduled = true;
    queueMicrotask(() =>
      dispatch(() => {
        scheduled = false;
        if (!peers.size || match?.state !== state) return;
        const key = `${state.combat?.round}:${state.combat?.index}:${actor}`;
        if (key !== turnKey) {
          turnKey = key;
          aiCommands = 0;
        }
        let cmd: Command | null = null;
        try {
          cmd = state.pendingReaction
            ? chooseAiReaction(state, content, map)
            : ++aiCommands > 12
              ? { t: 'endTurn' as const, actor }
              : chooseAiCommand(state, actor, content, map);
        } catch {
          cmd = null;
        }
        const res = cmd ? command('ai', cmd) : undefined;
        if (!res?.ok) {
          const fallback: Command = state.pendingReaction
            ? { t: 'reaction', promptId: state.pendingReaction.id, accept: false }
            : { t: 'endTurn', actor };
          command('ai', fallback);
        }
      }),
    );
  }
  function disconnect(peer: Peer) {
    if (peers.get(peer.id) !== peer) return;
    peers.delete(peer.id);
    members = members.filter((m) => m.playerId !== peer.id);
    publishLobby();
  }
  function handle(peer: Peer, m: MultiplayerMessage | undefined) {
    if (peers.get(peer.id) !== peer) return;
    const fail = (code: string) => peer.deliver({ t: 'commandRejected', seq, reasons: [{ code }] });
    if (!m) return fail('invalidMessage');
    const member = members.find((x) => x.playerId === peer.id);
    switch (m.t) {
      case 'submitCommand': {
        if (m.playerId !== peer.id) return fail('notYourTurn');
        if (m.seq !== seq + 1) return fail('wrongSequence');
        const result = command(peer.id, m.cmd);
        if (!result.ok) peer.deliver({ t: 'commandRejected', seq, reasons: result.reasons });
        break;
      }
      case 'join':
        if (
          !member ||
          m.member?.playerId !== peer.id ||
          typeof m.member.name !== 'string' ||
          !['alpha', 'beta'].includes(m.member.team)
        )
          return fail('invalidMember');
        member.name = m.member.name;
        member.team = m.member.team;
        publishLobby();
        snapshot(peer);
        break;
      case 'leave':
        disconnect(peer);
        break;
      case 'setReady':
        if (status !== 'lobby' || !member || typeof m.ready !== 'boolean') return fail('notInLobby');
        member.ready = m.ready;
        publishLobby();
        break;
      case 'updateConfig':
        if (peer.id !== hostId || status !== 'lobby') return fail('forbidden');
        try {
          configure(m.config);
        } catch {
          fail('invalidConfig');
        }
        break;
      case 'startMatch':
        if (
          peer.id !== hostId ||
          status !== 'lobby' ||
          !config ||
          !members.every((p) => p.ready) ||
          [...config.alpha, ...config.beta].some((s) => s.controller !== 'ai' && !peers.has(s.controller))
        )
          return fail('notReady');
        start();
        break;
      case 'resyncRequest':
        snapshot(peer, m.resyncId);
        break;
      case 'ping':
        peer.deliver({ t: 'pong', nonce: m.nonce });
        break;
      default:
        fail('invalidMessage');
    }
  }
  function connect(playerId: PlayerId): SocketLike {
    if (!playerId || playerId === 'ai' || peers.has(playerId)) throw new Error('room.invalidPlayer');
    const listeners = new Set<(data: string) => void>();
    const peer: Peer = {
      id: playerId,
      deliver(message) {
        const data = JSON.stringify(message);
        notify(listeners, data);
      },
    };
    peers.set(playerId, peer);
    members.push({
      playerId,
      name: playerId,
      team: config?.beta.some((s) => s.controller === playerId) ? 'beta' : 'alpha',
      ready: false,
    });
    publishLobby();
    scheduleAi();
    return {
      send(data) {
        if (peers.get(playerId) !== peer) throw new Error('room.disconnected');
        dispatch(() => handle(peer, parse(data)));
      },
      onMessage(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      close() {
        listeners.clear();
        disconnect(peer);
      },
    };
  }
  if (options.config) {
    configure(options.config);
    if (!options.lobby) start();
  }
  return {
    connect,
    start,
    getLobby: lobby,
    getState: () => structuredClone(match?.state),
    get seq() {
      return seq;
    },
  };
}

export interface MultiplayerTransportOptions {
  playerId: PlayerId;
  content: ContentBundle;
  map: CompiledMap;
  getState(): GameState;
}
export interface Desync {
  seq: number;
  expected: string;
  actual: string;
}
export interface MultiplayerTransport extends Transport {
  readonly playerId: PlayerId;
  onRemoteEvents: NonNullable<Transport['onRemoteEvents']>;
  onDesync(fn: (event: Desync) => void): () => void;
  resync(): void;
  dispose(): void;
}

/** Optimistic sends keep the synchronous GameSession contract on WebSockets. The ordered
 * pending queue also handles multiple commands in one click and synchronous in-memory ACKs. */
export function createMultiplayerTransport(
  socket: SocketLike,
  opts: MultiplayerTransportOptions,
): MultiplayerTransport {
  const listeners = new Set<Parameters<MultiplayerTransport['onRemoteEvents']>[0]>();
  const desync = new Set<(event: Desync) => void>();
  const pending: Array<{
    seq: number;
    hash: string;
    result: Extract<CommandResult, { ok: true }>;
    published: boolean;
  }> = [];
  let seq = 0;
  let confirmedHash: string | undefined;
  let closed = false;
  let syncing = false;
  let resyncId = 0;
  let snapshotRetries = 0;
  let sending = false;
  let failure: CommandResult | undefined;
  const send = (m: MultiplayerMessage) => socket.send(JSON.stringify(m));
  function resync() {
    if (closed) return;
    syncing = true;
    pending.length = 0;
    send({ t: 'resyncRequest', resyncId: ++resyncId });
  }
  function mismatch(at: number, expected: string, actual: string) {
    if (sending) failure = reject('desync');
    notify(desync, { seq: at, expected, actual });
    resync();
  }
  const unsubscribe = socket.onMessage((data) => {
    const m = parse(data);
    if (closed || !m) return;
    if (m.t === 'resyncState') {
      if (!Number.isSafeInteger(m.seq) || m.seq < 0) return;
      // Only a reply to this exact request can confirm a server restart (lower seq).
      const currentReply = syncing && m.resyncId === resyncId;
      if (!currentReply && (m.resyncId !== undefined || m.seq < seq)) return;
      stripBias(m.state);
      const valid = isGameState(m.state) && m.state.mapId === opts.map.def.id && Array.isArray(m.events);
      const actual = valid ? stateHash(m.state) : 'invalid';
      if (!valid || actual !== m.stateHash) {
        // Bound retries even on synchronous pipes delivering a persistently invalid snapshot.
        if (snapshotRetries++ < 1) mismatch(m.seq, m.stateHash, actual);
        else {
          snapshotRetries = 0;
          syncing = false;
        }
        return;
      }
      // Compare with the last ACK, not the optimistic state already visible to the session.
      if (!syncing && m.seq === seq && pending.length && actual === confirmedHash) return;
      snapshotRetries = 0;
      syncing = false;
      confirmedHash = actual;
      seq = m.seq;
      pending.length = 0;
      notify(listeners, m.events, m.state, true);
    } else if (m.t === 'commandRejected') {
      if (sending) failure = { ok: false, reasons: m.reasons };
      if (pending.length || seq !== m.seq) resync();
    } else if (m.t === 'commandBroadcast' && !syncing) {
      if (m.seq <= seq) return;
      if (m.seq !== seq + 1) return mismatch(m.seq, String(seq + 1), String(m.seq));
      const own = pending.shift();
      if (own) {
        if (m.playerId !== opts.playerId || own.seq !== m.seq || own.hash !== m.stateHash)
          return mismatch(m.seq, m.stateHash, own.hash);
        confirmedHash = own.hash;
        seq = m.seq;
        if (!own.published) notify(listeners, own.result.events, own.result.state);
        return;
      }
      let result: CommandResult;
      try {
        result = applySessionCommand(opts.getState(), m.cmd, opts.content, opts.map);
      } catch {
        return mismatch(m.seq, m.stateHash, 'invalid');
      }
      if (!result.ok) return mismatch(m.seq, m.stateHash, 'rejected');
      const actual = stateHash(result.state);
      if (actual !== m.stateHash) return mismatch(m.seq, m.stateHash, actual);
      confirmedHash = actual;
      seq = m.seq;
      notify(listeners, result.events, result.state);
    } else if (m.t === 'ping') send({ t: 'pong', nonce: m.nonce });
  });
  return {
    playerId: opts.playerId,
    submit(cmd) {
      if (closed || syncing || sending) return reject('busy');
      const state = opts.getState();
      if (!validCommand(cmd, opts.content)) return reject('invalidCommand');
      if (!ownsCommand(state, cmd, opts.playerId)) return reject('notYourTurn');
      const result = applySessionCommand(state, cmd, opts.content, opts.map);
      if (!result.ok) return result;
      const entry = { seq: seq + pending.length + 1, hash: stateHash(result.state), result, published: false };
      confirmedHash ??= stateHash(state);
      pending.push(entry);
      sending = true;
      failure = undefined;
      try {
        send({ t: 'submitCommand', playerId: opts.playerId, cmd, seq: entry.seq });
      } catch {
        pending.pop();
        return reject('disconnected');
      } finally {
        sending = false;
      }
      entry.published = true;
      return failure ?? result;
    },
    onRemoteEvents(fn) {
      listeners.add(fn);
      if (listeners.size === 1) resync();
      return () => listeners.delete(fn);
    },
    onDesync(fn) {
      desync.add(fn);
      return () => desync.delete(fn);
    },
    resync,
    dispose() {
      if (closed) return;
      closed = true;
      unsubscribe();
      pending.length = 0;
      listeners.clear();
      desync.clear();
      socket.close();
    },
  };
}
