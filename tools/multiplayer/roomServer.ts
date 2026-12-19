import { randomBytes } from 'node:crypto';
import {
  type BattleConfig,
  createMemoryRoomRelay,
  type MultiplayerMessage,
  type RoomLobbyState,
  type SocketLike,
  type TeamSide,
} from '../../packages/game/src/index';
import { createWsServer, MAX_PAYLOAD_BYTES, type RoomHttpSummary, safeParseUrl, type WsConnection } from './wsServer';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
const PLAYER_ID_RE = /^[a-zA-Z0-9_:-]{1,64}$/;
const MAX_DISPLAY_NAME_LENGTH = 32;
const DEFAULT_IDLE_ROOM_TTL_MS = 60_000;
const DEFAULT_MAX_ROOMS = 256;

export interface MultiplayerServerOptions {
  host?: string;
  port?: number;
  packs?: readonly string[];
  idleRoomTtlMs?: number;
  maxRooms?: number;
  maxPayloadBytes?: number;
  maxConnections?: number;
}

export interface RoomSummary extends RoomHttpSummary {
  roomId: string;
  status: RoomLobbyState['status'];
  memberCount: number;
  arenaId?: string;
  mode?: BattleConfig['mode'];
}

export interface RoomHandle {
  readonly roomId: string;
  readonly hostId: string;
  readonly relay: ReturnType<typeof createMemoryRoomRelay>;
  readonly connectionCount: number;
  readonly seq: number;
  getLobby(): RoomLobbyState | undefined;
  getState(): ReturnType<ReturnType<typeof createMemoryRoomRelay>['getState']>;
}

export interface MultiplayerServer {
  readonly url: string;
  readonly wsUrl: string;
  readonly port: number;
  listRooms(): RoomSummary[];
  getRoom(roomId: string): RoomHandle | undefined;
  close(): Promise<void>;
}

interface PeerBinding {
  readonly playerId: string;
  readonly ws: WsConnection;
  readonly relaySocket: SocketLike;
  detach(opts?: { skipCleanup?: boolean }): void;
}

interface InternalRoom {
  readonly roomId: string;
  readonly hostId: string;
  readonly relay: ReturnType<typeof createMemoryRoomRelay>;
  readonly connections: Map<string, PeerBinding>;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
}

export function generateRoomCode(existing: ReadonlyMap<string, unknown>): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const bytes = randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET.charAt((bytes[i] ?? 0) & 31);
    }
    if (!existing.has(code)) return code;
  }
  throw new Error('room.codeExhausted');
}

function createDefaultLobbyConfig(hostId: string, roomId: string): BattleConfig {
  return {
    arenaId: 'trialCourtyard',
    mode: 'pvp',
    preset: 'sakura',
    seed: `room-${roomId}`,
    alpha: [
      {
        team: 'alpha',
        slotId: 'alpha',
        controller: hostId,
        source: { kind: 'template', templateId: 'scout' },
      },
    ],
    beta: [
      {
        team: 'beta',
        slotId: 'beta',
        controller: 'ai',
        source: { kind: 'template', templateId: 'scout' },
      },
    ],
  };
}

function sendErrorAndClose(conn: WsConnection, closeCode: number, reasonCode: string) {
  const msg: MultiplayerMessage = {
    t: 'commandRejected',
    seq: 0,
    reasons: [{ code: reasonCode }],
  };
  conn.send(JSON.stringify(msg));
  conn.close(closeCode, reasonCode);
}

function toRoomSummary(room: InternalRoom): RoomSummary {
  const lobby = room.relay.getLobby();
  return {
    roomId: room.roomId,
    status: lobby?.status ?? 'lobby',
    memberCount: lobby?.members.length ?? 0,
    arenaId: lobby?.config.arenaId,
    mode: lobby?.config.mode,
  };
}

function toRoomHandle(room: InternalRoom): RoomHandle {
  return {
    roomId: room.roomId,
    hostId: room.hostId,
    relay: room.relay,
    get connectionCount() {
      return room.connections.size;
    },
    get seq() {
      return room.relay.seq;
    },
    getLobby: () => room.relay.getLobby(),
    getState: () => room.relay.getState(),
  };
}

export async function createMultiplayerServer(opts: MultiplayerServerOptions = {}): Promise<MultiplayerServer> {
  const host = opts.host ?? '127.0.0.1';
  const port = opts.port ?? 0;
  const idleRoomTtlMs = opts.idleRoomTtlMs ?? DEFAULT_IDLE_ROOM_TTL_MS;
  const maxRooms = opts.maxRooms ?? DEFAULT_MAX_ROOMS;
  const maxPayloadBytes = opts.maxPayloadBytes ?? MAX_PAYLOAD_BYTES;

  const rooms = new Map<string, InternalRoom>();
  let shuttingDown = false;

  const clearRoomTimer = (room: InternalRoom) => {
    if (room.idleTimer !== undefined) {
      clearTimeout(room.idleTimer);
      room.idleTimer = undefined;
    }
  };

  const scheduleRoomCleanup = (room: InternalRoom) => {
    if (shuttingDown || room.connections.size > 0) return;
    clearRoomTimer(room);
    if (idleRoomTtlMs <= 0) {
      rooms.delete(room.roomId);
      return;
    }
    room.idleTimer = setTimeout(() => {
      room.idleTimer = undefined;
      if (room.connections.size === 0) {
        rooms.delete(room.roomId);
      }
    }, idleRoomTtlMs);
    room.idleTimer.unref();
  };

  const wsServer = await createWsServer({
    host,
    port,
    maxPayloadBytes,
    maxConnections: opts.maxConnections,
    getRooms: () => [...rooms.values()].map(toRoomSummary),
    getRoomCount: () => rooms.size,
    onConnection(conn, req) {
      if (shuttingDown) {
        conn.close(1001, 'Server shutting down');
        return;
      }

      const parsed = safeParseUrl(req.url);
      if (!parsed) {
        sendErrorAndClose(conn, 4000, 'invalidUrl');
        return;
      }
      const playerId = parsed.searchParams.get('player')?.trim() ?? '';
      if (!PLAYER_ID_RE.test(playerId) || playerId === 'ai') {
        sendErrorAndClose(conn, 4000, 'invalidPlayer');
        return;
      }

      const rawName = parsed.searchParams.get('name')?.trim();
      const displayName = (rawName || playerId).slice(0, MAX_DISPLAY_NAME_LENGTH);
      const rawTeam = parsed.searchParams.get('team')?.trim().toLowerCase();
      const explicitTeam: TeamSide | undefined = rawTeam === 'alpha' || rawTeam === 'beta' ? rawTeam : undefined;
      const rawRoom = parsed.searchParams.get('room')?.trim().toUpperCase() ?? '';

      let createdRoom = false;
      let room: InternalRoom | undefined;
      if (!rawRoom || rawRoom === 'NEW') {
        if (rooms.size >= maxRooms) {
          sendErrorAndClose(conn, 4008, 'serverFull');
          return;
        }
        let roomId: string;
        let relay: ReturnType<typeof createMemoryRoomRelay>;
        try {
          roomId = generateRoomCode(rooms);
          relay = createMemoryRoomRelay({
            roomId,
            hostId: playerId,
            config: createDefaultLobbyConfig(playerId, roomId),
            packs: opts.packs,
            lobby: true,
          });
        } catch {
          sendErrorAndClose(conn, 1011, 'roomCreateFailed');
          return;
        }
        room = {
          roomId,
          hostId: playerId,
          relay,
          connections: new Map(),
          idleTimer: undefined,
        };
        rooms.set(roomId, room);
        createdRoom = true;
      } else {
        room = rooms.get(rawRoom);
        if (!room) {
          sendErrorAndClose(conn, 4004, 'roomNotFound');
          return;
        }
      }

      const existing = room.connections.get(playerId);
      if (existing) {
        if (!existing.ws.closed) {
          sendErrorAndClose(conn, 4009, 'playerInUse');
          return;
        }
        existing.detach({ skipCleanup: true });
      }

      let relaySocket: SocketLike;
      try {
        relaySocket = room.relay.connect(playerId);
      } catch {
        if (createdRoom) {
          clearRoomTimer(room);
          rooms.delete(room.roomId);
        } else if (room.connections.size === 0) {
          scheduleRoomCleanup(room);
        }
        sendErrorAndClose(conn, 4000, 'invalidPlayer');
        return;
      }

      let detached = false;
      const offRelay = relaySocket.onMessage((data) => {
        if (!conn.closed) conn.send(data);
      });
      const offWsMsg = conn.onMessage((data) => {
        try {
          relaySocket.send(data);
        } catch {
          conn.close(1011, 'relayDisconnected');
        }
      });

      const activeRoom = room;
      let offWsClose: () => void = () => {};

      const binding: PeerBinding = {
        playerId,
        ws: conn,
        relaySocket,
        detach(detachOpts) {
          if (detached) return;
          detached = true;
          offWsMsg();
          offWsClose();
          offRelay();
          if (activeRoom.connections.get(playerId) === binding) {
            activeRoom.connections.delete(playerId);
          }
          relaySocket.close();
          if (!detachOpts?.skipCleanup && activeRoom.connections.size === 0) {
            scheduleRoomCleanup(activeRoom);
          }
        },
      };

      offWsClose = conn.onClose(() => {
        binding.detach();
      });

      activeRoom.connections.set(playerId, binding);
      clearRoomTimer(activeRoom);

      const effectiveTeam: TeamSide =
        explicitTeam ??
        (activeRoom.relay.getLobby()?.config.beta.some((s) => s.controller === playerId) ? 'beta' : 'alpha');

      const joinMessage: MultiplayerMessage = {
        t: 'join',
        member: { playerId, name: displayName, team: effectiveTeam, ready: false },
      };
      relaySocket.send(JSON.stringify(joinMessage));
    },
  });

  return {
    url: wsServer.url,
    wsUrl: wsServer.wsUrl,
    port: wsServer.port,
    listRooms() {
      return [...rooms.values()].map(toRoomSummary);
    },
    getRoom(roomId) {
      const normalized = roomId.trim().toUpperCase();
      const found = rooms.get(normalized);
      return found ? toRoomHandle(found) : undefined;
    },
    async close() {
      shuttingDown = true;
      for (const room of rooms.values()) {
        clearRoomTimer(room);
        for (const binding of [...room.connections.values()]) {
          binding.detach();
        }
      }
      rooms.clear();
      await wsServer.close();
    },
  };
}
