import { randomBytes } from 'node:crypto';
import { createConnection } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type BattleConfig,
  type BattleSession,
  type BrowserSocket,
  buildBattleScenario,
  chooseAiCommand,
  chooseAiReaction,
  createBattleSession,
  createMultiplayerTransport,
  type MultiplayerMessage,
  wrapWebSocket,
} from '../../packages/game/src/index';
import type { Command, GameState } from '../../packages/rules/src/index';
import { parseCliArgs } from './cli';
import { createMultiplayerServer, type MultiplayerServer, ROOM_CODE_ALPHABET } from './roomServer';
import { MAX_FRAGMENTS, MAX_PAYLOAD_BYTES, WS_OPCODE } from './wsServer';

type MsgByType<T extends MultiplayerMessage['t']> = T extends 'ping' | 'pong'
  ? { t: T; nonce: string }
  : Extract<MultiplayerMessage, { t: T }>;

interface Collector {
  readonly messages: MultiplayerMessage[];
  mark(): number;
  waitFor<T extends MultiplayerMessage['t']>(
    type: T,
    predicate?: (msg: MsgByType<T>) => boolean,
    opts?: { from?: number; timeoutMs?: number },
  ): Promise<MsgByType<T>>;
  dispose(): void;
}

function collectMessages(socket: BrowserSocket): Collector {
  const messages: MultiplayerMessage[] = [];
  const waiters = new Set<(msg: MultiplayerMessage) => void>();

  const off = socket.onMessage((raw) => {
    let parsed: MultiplayerMessage;
    try {
      parsed = JSON.parse(raw) as MultiplayerMessage;
    } catch {
      return;
    }
    messages.push(parsed);
    for (const waiter of [...waiters]) waiter(parsed);
  });

  return {
    messages,
    mark() {
      return messages.length;
    },
    waitFor<T extends MultiplayerMessage['t']>(
      type: T,
      predicate?: (msg: MsgByType<T>) => boolean,
      opts?: { from?: number; timeoutMs?: number },
    ) {
      const from = opts?.from ?? 0;
      const timeoutMs = opts?.timeoutMs ?? 5000;
      const matches = (m: MultiplayerMessage): m is MsgByType<T> =>
        m.t === type && (!predicate || predicate(m as MsgByType<T>));

      for (let i = from; i < messages.length; i++) {
        const candidate = messages[i];
        if (candidate && matches(candidate)) return Promise.resolve(candidate);
      }

      return new Promise<MsgByType<T>>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(onMsg);
          reject(new Error(`Timed out waiting for message "${type}"`));
        }, timeoutMs);

        const onMsg = (m: MultiplayerMessage) => {
          if (!matches(m)) return;
          clearTimeout(timer);
          waiters.delete(onMsg);
          resolve(m);
        };
        waiters.add(onMsg);
      });
    },
    dispose() {
      off();
      waiters.clear();
    },
  };
}

function sendMsg(socket: BrowserSocket, msg: MultiplayerMessage) {
  socket.send(JSON.stringify(msg));
}

function activeActor(state: GameState) {
  const id = state.pendingReaction?.who ?? state.combat?.turn.actorId;
  if (!id) throw new Error('Expected active actor in combat');
  const entity = state.entities[id];
  if (!entity) throw new Error(`Missing entity ${id}`);
  return entity;
}

async function waitUntil(check: () => boolean, timeoutMs = 5000, label = 'condition'): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${label}`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

function encodeClientFrame(opcode: number, payload: Buffer, opts: { fin?: boolean; masked?: boolean } = {}): Buffer {
  const fin = opts.fin ?? true;
  const masked = opts.masked ?? true;
  const len = payload.length;
  const b0 = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
  const maskBit = masked ? 0x80 : 0x00;

  let header: Buffer;
  if (len <= 125) {
    header = Buffer.allocUnsafe(2);
    header[0] = b0;
    header[1] = maskBit | len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = b0;
    header[1] = maskBit | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = b0;
    header[1] = maskBit | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  if (!masked) {
    return Buffer.concat([header, payload]);
  }

  const mask = randomBytes(4);
  const maskedPayload = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    maskedPayload[i] = (payload[i] ?? 0) ^ (mask[i & 3] ?? 0);
  }
  return Buffer.concat([header, mask, maskedPayload]);
}

interface RawWsFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
}

function parseServerFrames(buf: Buffer): { frames: RawWsFrame[]; rest: Buffer } {
  const frames: RawWsFrame[] = [];
  let offset = 0;
  while (buf.length - offset >= 2) {
    const b0 = buf.readUInt8(offset);
    const b1 = buf.readUInt8(offset + 1);
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const len7 = b1 & 0x7f;
    let headerLen = 2;
    let payloadLen = len7;
    if (len7 === 126) {
      if (buf.length - offset < 4) break;
      payloadLen = buf.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len7 === 127) {
      if (buf.length - offset < 10) break;
      payloadLen = Number(buf.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    if (buf.length - offset < headerLen + payloadLen) break;
    const payload = Buffer.from(buf.subarray(offset + headerLen, offset + headerLen + payloadLen));
    frames.push({ fin, opcode, payload });
    offset += headerLen + payloadLen;
  }
  return { frames, rest: buf.subarray(offset) };
}

async function openRawWs(port: number, pathWithQuery: string) {
  const socket = createConnection({ host: '127.0.0.1', port });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });

  const key = randomBytes(16).toString('base64');
  socket.write(
    `GET ${pathWithQuery} HTTP/1.1\r\n` +
      `Host: 127.0.0.1:${port}\r\n` +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Key: ${key}\r\n` +
      'Sec-WebSocket-Version: 13\r\n' +
      '\r\n',
  );

  let rawBuf: Buffer = Buffer.alloc(0);
  let upgraded = false;
  const frames: RawWsFrame[] = [];
  const waiters = new Set<() => void>();

  const wake = () => {
    for (const w of [...waiters]) w();
  };

  socket.on('data', (chunk: Buffer) => {
    rawBuf = rawBuf.length === 0 ? chunk : Buffer.concat([rawBuf, chunk]);
    if (!upgraded) {
      const marker = rawBuf.indexOf('\r\n\r\n');
      if (marker === -1) return;
      const headText = rawBuf.subarray(0, marker).toString('utf8');
      if (!headText.startsWith('HTTP/1.1 101')) {
        socket.destroy(new Error(`Upgrade rejected: ${headText}`));
        return;
      }
      upgraded = true;
      rawBuf = rawBuf.subarray(marker + 4);
    }
    const parsed = parseServerFrames(rawBuf);
    rawBuf = parsed.rest;
    if (parsed.frames.length > 0) {
      frames.push(...parsed.frames);
    }
    wake();
  });

  await waitUntil(() => upgraded, 3000, 'raw WS upgrade');

  return {
    socket,
    frames,
    async waitForFrame(predicate: (frame: RawWsFrame) => boolean, timeoutMs = 3000): Promise<RawWsFrame> {
      const existing = frames.find(predicate);
      if (existing) return existing;
      return new Promise<RawWsFrame>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(new Error('Timed out waiting for raw WS frame'));
        }, timeoutMs);
        const check = () => {
          const found = frames.find(predicate);
          if (found) {
            clearTimeout(timer);
            waiters.delete(check);
            resolve(found);
          }
        };
        waiters.add(check);
      });
    },
    destroy() {
      socket.destroy();
    },
  };
}

const serversToCleanup: MultiplayerServer[] = [];

afterEach(async () => {
  while (serversToCleanup.length > 0) {
    const srv = serversToCleanup.pop();
    if (srv) await srv.close();
  }
});

async function startTestServer(opts?: Parameters<typeof createMultiplayerServer>[0]) {
  const srv = await createMultiplayerServer({ port: 0, ...opts });
  serversToCleanup.push(srv);
  return srv;
}

describe('Networked WebSocket Multiplayer Room Server', () => {
  it('serves /health and /rooms with CORS headers and live room counts', async () => {
    const server = await startTestServer();

    const healthBefore = await fetch(`${server.url}/health`);
    expect(healthBefore.status).toBe(200);
    expect(healthBefore.headers.get('access-control-allow-origin')).toBe('*');
    expect(await healthBefore.json()).toEqual({ ok: true, rooms: 0, connections: 0 });

    const roomsBefore = await fetch(`${server.url}/rooms`);
    expect(roomsBefore.status).toBe(200);
    expect(roomsBefore.headers.get('access-control-allow-origin')).toBe('*');
    expect(await roomsBefore.json()).toEqual({ rooms: [] });

    const ws = new WebSocket(`${server.wsUrl}?room=NEW&player=p1&name=Host&team=alpha`);
    const sock = wrapWebSocket(ws);
    const col = collectMessages(sock);
    await sock.ready();
    const lobby = await col.waitFor('lobby');
    const roomId = lobby.lobby.roomId;

    expect(roomId).toHaveLength(6);
    for (const ch of roomId) {
      expect(ROOM_CODE_ALPHABET.includes(ch)).toBe(true);
    }

    const healthAfter = await fetch(`${server.url}/health`);
    expect(await healthAfter.json()).toEqual({ ok: true, rooms: 1, connections: 1 });

    const roomsAfter = await fetch(`${server.url}/rooms`);
    const roomsText = await roomsAfter.text();
    const roomsJson = JSON.parse(roomsText) as {
      rooms: Array<Record<string, unknown>>;
    };
    expect(roomsJson.rooms).toHaveLength(1);
    expect(roomsJson.rooms[0]).toEqual({
      roomId,
      status: 'lobby',
      memberCount: 1,
      arenaId: 'trialCourtyard',
      mode: 'pvp',
    });
    expect('hostId' in (roomsJson.rooms[0] ?? {})).toBe(false);
    expect('members' in (roomsJson.rooms[0] ?? {})).toBe(false);
    expect(roomsText).not.toContain('playerId');
    expect(roomsText).not.toContain('p1');

    // Non-existent room receives structured error and closes with 4004.
    const badWs = new WebSocket(`${server.wsUrl}?room=ZZZZZZ&player=p2`);
    const badMessages: MultiplayerMessage[] = [];
    const badClosed = new Promise<number>((resolve) => {
      badWs.addEventListener('message', (ev) => {
        if (typeof ev.data === 'string') badMessages.push(JSON.parse(ev.data) as MultiplayerMessage);
      });
      badWs.addEventListener('close', (ev) => resolve(ev.code));
    });
    expect(await badClosed).toBe(4004);
    expect(badMessages.some((m) => m.t === 'commandRejected' && m.reasons[0]?.code === 'roomNotFound')).toBe(true);

    col.dispose();
    sock.close();
  });

  it('handles RFC 6455 framing: 16-bit large JSON, fragmentation, split TCP chunks, ping/pong, invalid JSON, unmasked & oversize guards', async () => {
    const server = await startTestServer();

    // 1) Native WebSocket: wrapWebSocket send-queueing while CONNECTING, large payload (>2000B -> len 126), app ping/pong, invalid JSON.
    const ws = new WebSocket(`${server.wsUrl}?room=NEW&player=p1&name=StressHost&team=alpha`);
    const sock = wrapWebSocket(ws);
    const col = collectMessages(sock);

    // Queue a large ping (> 2500 bytes, testing 16-bit extended frame length 126) BEFORE open!
    const largeNonce = 'X'.repeat(2600);
    sendMsg(sock, { t: 'ping', nonce: largeNonce });
    await sock.ready();

    const pong = await col.waitFor('pong', (m) => m.nonce === largeNonce);
    expect(pong.nonce).toBe(largeNonce);

    // Invalid JSON is rejected cleanly without disconnecting the client.
    const rejectMark = col.mark();
    sock.send('{not-valid-json');
    const rejected = await col.waitFor('commandRejected', undefined, { from: rejectMark });
    expect(rejected.reasons[0]?.code).toBe('invalidMessage');

    // Still alive after invalid JSON!
    sendMsg(sock, { t: 'ping', nonce: 'still-alive' });
    const pong2 = await col.waitFor('pong', (m) => m.nonce === 'still-alive');
    expect(pong2.nonce).toBe('still-alive');

    col.dispose();
    sock.close();

    // 2) Raw TCP RFC 6455 tests: protocol Ping/Pong (0x9 -> 0xA), fragmented text (FIN=0 + 0x0), split chunks & coalesced frames.
    const raw1 = await openRawWs(server.port, '/ws?room=NEW&player=raw1&name=Raw&team=alpha');
    const pingPayload = Buffer.from('hb-42', 'utf8');
    raw1.socket.write(encodeClientFrame(WS_OPCODE.PING, pingPayload));
    const pongFrame = await raw1.waitForFrame((f) => f.opcode === WS_OPCODE.PONG);
    expect(pongFrame.payload.toString('utf8')).toBe('hb-42');

    // Fragmented text message + coalesced second frame split across 2 TCP writes!
    const fragText = JSON.stringify({ t: 'ping', nonce: 'fragmented-hello-world' });
    const mid = Math.floor(fragText.length / 2);
    const f1 = encodeClientFrame(WS_OPCODE.TEXT, Buffer.from(fragText.slice(0, mid), 'utf8'), { fin: false });
    const f2 = encodeClientFrame(WS_OPCODE.CONTINUATION, Buffer.from(fragText.slice(mid), 'utf8'), { fin: true });
    const f3 = encodeClientFrame(
      WS_OPCODE.TEXT,
      Buffer.from(JSON.stringify({ t: 'ping', nonce: 'coalesced' }), 'utf8'),
    );
    const combined = Buffer.concat([f1, f2, f3]);

    // Split across two arbitrary TCP writes (cutting right through the middle of a frame header!).
    raw1.socket.write(combined.subarray(0, 7));
    await new Promise((r) => setTimeout(r, 15));
    raw1.socket.write(combined.subarray(7));

    const fragPong = await raw1.waitForFrame(
      (f) => f.opcode === WS_OPCODE.TEXT && f.payload.toString('utf8').includes('fragmented-hello-world'),
    );
    expect(JSON.parse(fragPong.payload.toString('utf8'))).toEqual({ t: 'pong', nonce: 'fragmented-hello-world' });

    const coalescedPong = await raw1.waitForFrame(
      (f) => f.opcode === WS_OPCODE.TEXT && f.payload.toString('utf8').includes('coalesced'),
    );
    expect(JSON.parse(coalescedPong.payload.toString('utf8'))).toEqual({ t: 'pong', nonce: 'coalesced' });
    raw1.destroy();

    // 3) Unmasked client frame MUST be rejected with close code 1002.
    const rawUnmasked = await openRawWs(server.port, '/ws?room=NEW&player=unmasked');
    rawUnmasked.socket.write(encodeClientFrame(WS_OPCODE.TEXT, Buffer.from('hi'), { masked: false }));
    const close1002 = await rawUnmasked.waitForFrame((f) => f.opcode === WS_OPCODE.CLOSE);
    expect(close1002.payload.readUInt16BE(0)).toBe(1002);
    rawUnmasked.destroy();

    // 4) Oversize payload (> MAX_PAYLOAD_BYTES) MUST be rejected with close code 1009.
    const rawOversize = await openRawWs(server.port, '/ws?room=NEW&player=oversize');
    const oversizeHeader = Buffer.allocUnsafe(14);
    oversizeHeader[0] = 0x80 | WS_OPCODE.TEXT;
    oversizeHeader[1] = 0x80 | 127; // masked + 64-bit length
    oversizeHeader.writeBigUInt64BE(BigInt(MAX_PAYLOAD_BYTES + 1), 2);
    randomBytes(4).copy(oversizeHeader, 10);
    rawOversize.socket.write(oversizeHeader);
    const close1009 = await rawOversize.waitForFrame((f) => f.opcode === WS_OPCODE.CLOSE);
    expect(close1009.payload.readUInt16BE(0)).toBe(1009);
    rawOversize.destroy();
  });

  it('plays a full live PvP battle over real WebSockets with spoof rejection, reconnect resync, and byte-identical state', async () => {
    const server = await startTestServer();

    const ws1 = new WebSocket(`${server.wsUrl}?room=NEW&player=p1&name=Host&team=alpha`);
    const s1 = wrapWebSocket(ws1);
    const c1 = collectMessages(s1);
    await s1.ready();

    const initialLobby = await c1.waitFor('lobby');
    const roomId = initialLobby.lobby.roomId;
    expect(roomId).toHaveLength(6);

    // Join using lowercase room code to verify case-insensitive room lookup.
    const ws2 = new WebSocket(`${server.wsUrl}?room=${roomId.toLowerCase()}&player=p2&name=Guest&team=beta`);
    const s2 = wrapWebSocket(ws2);
    const c2 = collectMessages(s2);
    await s2.ready();

    await c1.waitFor('lobby', (m) => m.lobby.members.length === 2);
    await c2.waitFor('lobby', (m) => m.lobby.members.length === 2);

    const pvpConfig: BattleConfig = {
      arenaId: 'academyHall',
      mode: 'pvp',
      preset: 'sakura',
      seed: 'net-pvp-42',
      alpha: [
        { team: 'alpha', slotId: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'banditCaptain' } },
      ],
      beta: [
        { team: 'beta', slotId: 'beta', controller: 'p2', source: { kind: 'template', templateId: 'banditCaptain' } },
      ],
    };

    const cfgMark1 = c1.mark();
    const cfgMark2 = c2.mark();
    sendMsg(s1, { t: 'updateConfig', config: pvpConfig });
    await c1.waitFor('lobby', (m) => m.lobby.config.arenaId === 'academyHall' && m.lobby.config.seed === 'net-pvp-42', {
      from: cfgMark1,
    });
    await c2.waitFor('lobby', (m) => m.lobby.config.arenaId === 'academyHall' && m.lobby.config.seed === 'net-pvp-42', {
      from: cfgMark2,
    });

    const readyMark1 = c1.mark();
    sendMsg(s1, { t: 'setReady', ready: true });
    sendMsg(s2, { t: 'setReady', ready: true });
    await c1.waitFor('lobby', (m) => m.lobby.members.length === 2 && m.lobby.members.every((member) => member.ready), {
      from: readyMark1,
    });

    const startMark1 = c1.mark();
    const startMark2 = c2.mark();
    sendMsg(s1, { t: 'startMatch' });
    const initResync1 = await c1.waitFor('resyncState', undefined, { from: startMark1 });
    const initResync2 = await c2.waitFor('resyncState', undefined, { from: startMark2 });
    expect(initResync1.stateHash).toBe(initResync2.stateHash);

    const createClientSession = async (sock: BrowserSocket, col: Collector, playerId: string) => {
      const { content, map } = buildBattleScenario(pvpConfig);
      const syncMark = col.mark();
      let session: BattleSession;
      const transport = createMultiplayerTransport(sock, {
        content,
        map,
        playerId,
        getState: () => session.getState(),
      });
      session = createBattleSession({ ...pvpConfig, localPlayerId: playerId }, { transport });
      await col.waitFor('resyncState', undefined, { from: syncMark });
      return { session, transport };
    };

    const p1Client = await createClientSession(s1, c1, 'p1');
    let p2Client = await createClientSession(s2, c2, 'p2');
    let activeC2 = c2;
    let activeS2 = s2;

    const roomHandle = server.getRoom(roomId);
    expect(roomHandle).toBeDefined();
    expect(JSON.stringify(p1Client.session.getState())).toBe(JSON.stringify(p2Client.session.getState()));
    expect(JSON.stringify(p1Client.session.getState())).toBe(JSON.stringify(roomHandle?.getState()));

    // Play multiple real PvP combat turns over WebSockets (including movement / actions / endTurn).
    let expectedSeq = 0;
    const seenCmdTypes = new Set<Command['t']>();
    for (let step = 0; step < 8 && p1Client.session.getState().mode === 'combat'; step++) {
      const state = p1Client.session.getState();
      const actor = activeActor(state);
      const isP1 = actor.controller === 'p1';
      const local = isP1 ? p1Client.session : p2Client.session;
      const cmd = state.pendingReaction
        ? chooseAiReaction(state, local.content, local.map, { anyController: true })
        : chooseAiCommand(state, actor.id, local.content, local.map);
      if (!cmd) throw new Error('Expected valid tactical command');
      seenCmdTypes.add(cmd.t);

      const m1 = c1.mark();
      const m2 = activeC2.mark();
      const result = local.send(cmd);
      expect(result.ok).toBe(true);
      expectedSeq += 1;

      await c1.waitFor('commandBroadcast', (m) => m.seq === expectedSeq, { from: m1 });
      await activeC2.waitFor('commandBroadcast', (m) => m.seq === expectedSeq, { from: m2 });

      expect(JSON.stringify(p1Client.session.getState())).toBe(JSON.stringify(p2Client.session.getState()));
      expect(JSON.stringify(p1Client.session.getState())).toBe(JSON.stringify(roomHandle?.getState()));
    }
    expect(seenCmdTypes.size).toBeGreaterThanOrEqual(2);

    // Ensure it is p2's turn so we can test p1 spoofing p2's turn.
    let guard = 0;
    while (
      p1Client.session.getState().mode === 'combat' &&
      activeActor(p1Client.session.getState()).controller !== 'p2' &&
      guard++ < 10
    ) {
      const state = p1Client.session.getState();
      const actor = activeActor(state);
      const cmd: Command = state.pendingReaction
        ? { t: 'reaction', promptId: state.pendingReaction.id, accept: false }
        : { t: 'endTurn', actor: actor.id };
      const m1 = c1.mark();
      const m2 = activeC2.mark();
      expect(p1Client.session.send(cmd).ok).toBe(true);
      expectedSeq += 1;
      await c1.waitFor('commandBroadcast', (m) => m.seq === expectedSeq, { from: m1 });
      await activeC2.waitFor('commandBroadcast', (m) => m.seq === expectedSeq, { from: m2 });
    }

    expect(p1Client.session.getState().mode).toBe('combat');
    const p2Actor = activeActor(p1Client.session.getState());
    expect(p2Actor.controller).toBe('p2');

    // Spoof check 1: p1 tries to play p2's turn with playerId: 'p1'.
    const spoofMark1 = c1.mark();
    sendMsg(s1, {
      t: 'submitCommand',
      playerId: 'p1',
      seq: expectedSeq + 1,
      cmd: { t: 'endTurn', actor: p2Actor.id },
    });
    const spoofReject1 = await c1.waitFor('commandRejected', undefined, { from: spoofMark1 });
    expect(spoofReject1.reasons[0]?.code).toBe('notYourTurn');

    // Spoof check 2: p1 tries to forge playerId: 'p2'.
    const spoofMark2 = c1.mark();
    sendMsg(s1, {
      t: 'submitCommand',
      playerId: 'p2',
      seq: expectedSeq + 1,
      cmd: { t: 'endTurn', actor: p2Actor.id },
    });
    const spoofReject2 = await c1.waitFor('commandRejected', undefined, { from: spoofMark2 });
    expect(spoofReject2.reasons[0]?.code).toBe('notYourTurn');
    expect(roomHandle?.seq).toBe(expectedSeq);

    // Disconnect + Reconnect test for p2!
    activeC2.dispose();
    p2Client.session.dispose();
    await waitUntil(() => roomHandle?.connectionCount === 1, 3000, 'p2 disconnect');

    const ws2Reconnect = new WebSocket(`${server.wsUrl}?room=${roomId}&player=p2&name=Guest&team=beta`);
    activeS2 = wrapWebSocket(ws2Reconnect);
    activeC2 = collectMessages(activeS2);
    await activeS2.ready();

    const reconnectSnapshot = await activeC2.waitFor('resyncState', (m) => m.seq === expectedSeq);
    expect(reconnectSnapshot.seq).toBe(expectedSeq);

    p2Client = await createClientSession(activeS2, activeC2, 'p2');
    expect(JSON.stringify(p2Client.session.getState())).toBe(JSON.stringify(p1Client.session.getState()));
    expect(JSON.stringify(p2Client.session.getState())).toBe(JSON.stringify(roomHandle?.getState()));

    // Play another turn after reconnect to prove p2 is fully live again.
    const postReconnectActor = activeActor(p2Client.session.getState());
    expect(postReconnectActor.controller).toBe('p2');
    const postCmd: Command = p2Client.session.getState().pendingReaction
      ? { t: 'reaction', promptId: p2Client.session.getState().pendingReaction?.id ?? '', accept: false }
      : { t: 'endTurn', actor: postReconnectActor.id };
    const pm1 = c1.mark();
    const pm2 = activeC2.mark();
    expect(p2Client.session.send(postCmd).ok).toBe(true);
    expectedSeq += 1;
    await c1.waitFor('commandBroadcast', (m) => m.seq === expectedSeq, { from: pm1 });
    await activeC2.waitFor('commandBroadcast', (m) => m.seq === expectedSeq, { from: pm2 });

    // Final byte-identical assertion across P1, P2, and server!
    const p1Json = JSON.stringify(p1Client.session.getState());
    const p2Json = JSON.stringify(p2Client.session.getState());
    const srvJson = JSON.stringify(roomHandle?.getState());
    expect(p1Json).toBe(p2Json);
    expect(p1Json).toBe(srvJson);

    c1.dispose();
    activeC2.dispose();
    p1Client.session.dispose();
    p2Client.session.dispose();
  });

  it('runs a Co-op vs AI battle on provincialRoad with server-authoritative AI turns broadcast identically to both clients', async () => {
    const server = await startTestServer();

    const ws1 = new WebSocket(`${server.wsUrl}?room=NEW&player=p1&name=Ranger&team=alpha`);
    const s1 = wrapWebSocket(ws1);
    const c1 = collectMessages(s1);
    await s1.ready();
    const roomId = (await c1.waitFor('lobby')).lobby.roomId;

    const ws2 = new WebSocket(`${server.wsUrl}?room=${roomId}&player=p2&name=Fighter&team=alpha`);
    const s2 = wrapWebSocket(ws2);
    const c2 = collectMessages(s2);
    await s2.ready();
    await c1.waitFor('lobby', (m) => m.lobby.members.length === 2);

    const coopConfig: BattleConfig = {
      arenaId: 'provincialRoad',
      mode: 'coop',
      preset: 'twilight',
      seed: 'net-coop-77',
      alpha: [
        { team: 'alpha', slotId: 'hero1', controller: 'p1', source: { kind: 'template', templateId: 'scout' } },
        { team: 'alpha', slotId: 'hero2', controller: 'p2', source: { kind: 'template', templateId: 'scout' } },
      ],
      beta: [{ team: 'beta', slotId: 'wolf1', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
    };

    const cfgMark = c1.mark();
    sendMsg(s1, { t: 'updateConfig', config: coopConfig });
    await c1.waitFor('lobby', (m) => m.lobby.config.arenaId === 'provincialRoad' && m.lobby.config.mode === 'coop', {
      from: cfgMark,
    });

    const readyMark = c1.mark();
    sendMsg(s1, { t: 'setReady', ready: true });
    sendMsg(s2, { t: 'setReady', ready: true });
    await c1.waitFor('lobby', (m) => m.lobby.members.length === 2 && m.lobby.members.every((x) => x.ready), {
      from: readyMark,
    });

    const startMark1 = c1.mark();
    const startMark2 = c2.mark();
    sendMsg(s1, { t: 'startMatch' });
    await c1.waitFor('resyncState', undefined, { from: startMark1 });
    await c2.waitFor('resyncState', undefined, { from: startMark2 });

    const { content, map } = buildBattleScenario(coopConfig);
    const syncMark1 = c1.mark();
    const syncMark2 = c2.mark();
    let p1Session: BattleSession;
    const t1 = createMultiplayerTransport(s1, { content, map, playerId: 'p1', getState: () => p1Session.getState() });
    p1Session = createBattleSession({ ...coopConfig, localPlayerId: 'p1' }, { transport: t1 });

    let p2Session: BattleSession;
    const t2 = createMultiplayerTransport(s2, { content, map, playerId: 'p2', getState: () => p2Session.getState() });
    p2Session = createBattleSession({ ...coopConfig, localPlayerId: 'p2' }, { transport: t2 });

    await c1.waitFor('resyncState', undefined, { from: syncMark1 });
    await c2.waitFor('resyncState', undefined, { from: syncMark2 });

    const roomHandle = server.getRoom(roomId);
    expect(roomHandle).toBeDefined();

    // Advance through Round 1 so the server-authoritative AI takes its full turn!
    let guard = 0;
    while (p1Session.getState().mode === 'combat' && p1Session.getState().combat?.round === 1 && guard++ < 25) {
      const state = p1Session.getState();
      const actor = activeActor(state);
      if (actor.controller === 'ai') {
        await waitUntil(
          () =>
            p1Session.getState().mode !== 'combat' ||
            p1Session.getState().combat?.round !== 1 ||
            activeActor(p1Session.getState()).controller !== 'ai',
          5000,
          'server AI turn completion',
        );
      } else {
        const local = actor.controller === 'p1' ? p1Session : p2Session;
        const cmd: Command = state.pendingReaction
          ? { t: 'reaction', promptId: state.pendingReaction.id, accept: false }
          : { t: 'endTurn', actor: actor.id };
        const beforeSeq = roomHandle?.seq ?? 0;
        expect(local.send(cmd).ok).toBe(true);
        const targetSeq = beforeSeq + 1;
        await c1.waitFor('commandBroadcast', (m) => m.seq >= targetSeq);
        await c2.waitFor('commandBroadcast', (m) => m.seq >= targetSeq);
      }
      // Wait for p2 to catch up to p1's state after any AI bursts.
      await waitUntil(
        () =>
          JSON.stringify(p1Session.getState()) === JSON.stringify(p2Session.getState()) &&
          JSON.stringify(p1Session.getState()) === JSON.stringify(roomHandle?.getState()),
        3000,
        'p1/p2/server state convergence',
      );
    }

    // Verify AI actually acted authoritatively and broadcast to both clients!
    expect(c1.messages.some((m) => m.t === 'commandBroadcast' && m.playerId === 'ai')).toBe(true);
    expect(c2.messages.some((m) => m.t === 'commandBroadcast' && m.playerId === 'ai')).toBe(true);
    expect(p1Session.debug.events().some((e) => e.t === 'turnEnded' && e.actor === 'wolf1')).toBe(true);
    expect(JSON.stringify(p1Session.getState())).toBe(JSON.stringify(p2Session.getState()));
    expect(JSON.stringify(p1Session.getState())).toBe(JSON.stringify(roomHandle?.getState()));

    c1.dispose();
    c2.dispose();
    p1Session.dispose();
    p2Session.dispose();
  });

  it('cleans up idle empty rooms after idleRoomTtlMs and shuts down cleanly', async () => {
    const server = await startTestServer({ idleRoomTtlMs: 40 });
    const ws = new WebSocket(`${server.wsUrl}?room=NEW&player=p1`);
    const sock = wrapWebSocket(ws);
    const col = collectMessages(sock);
    await sock.ready();
    const roomId = (await col.waitFor('lobby')).lobby.roomId;

    expect(server.listRooms()).toHaveLength(1);
    expect(server.getRoom(roomId)).toBeDefined();

    col.dispose();
    sock.close();

    await waitUntil(() => server.listRooms().length === 0, 2000, 'idle room TTL cleanup');
    expect(server.getRoom(roomId)).toBeUndefined();
    await server.close();
  });

  it('rejects malformed URLs on HTTP and upgrade with 400 without crashing', async () => {
    const server = await startTestServer();

    const sendRawRequest = async (payload: string): Promise<string> => {
      const sock = createConnection({ host: '127.0.0.1', port: server.port });
      let data = '';
      sock.on('error', () => {});
      await new Promise<void>((resolve, reject) => {
        sock.once('connect', resolve);
        sock.once('error', reject);
      });
      sock.write(payload);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1000);
        sock.on('data', (chunk: Buffer) => {
          data += chunk.toString('utf8');
          if (data.includes('\r\n\r\n')) {
            clearTimeout(timer);
            resolve();
          }
        });
        sock.once('end', () => {
          clearTimeout(timer);
          resolve();
        });
        sock.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      sock.destroy();
      return data;
    };

    for (const target of ['//', '//[::1']) {
      const httpResp = await sendRawRequest(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\n\r\n`);
      expect(httpResp.startsWith('HTTP/1.1 400')).toBe(true);

      const key = randomBytes(16).toString('base64');
      const wsResp = await sendRawRequest(
        `GET ${target} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${server.port}\r\n` +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Key: ${key}\r\n` +
          'Sec-WebSocket-Version: 13\r\n\r\n',
      );
      expect(wsResp.startsWith('HTTP/1.1 400')).toBe(true);
    }

    const health = await fetch(`${server.url}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, rooms: 0, connections: 0 });
  });

  it('rejects active-player hijack with 4009 playerInUse and caps display name to 32 chars', async () => {
    const server = await startTestServer({ idleRoomTtlMs: 0 });
    const longName = 'A'.repeat(50);

    const ws1 = new WebSocket(`${server.wsUrl}?room=NEW&player=p1&name=${longName}&team=alpha`);
    const s1 = wrapWebSocket(ws1);
    const c1 = collectMessages(s1);
    await s1.ready();
    const lobby = await c1.waitFor('lobby');
    const roomId = lobby.lobby.roomId;
    expect(lobby.lobby.members[0]?.name).toBe('A'.repeat(32));

    // Intruder trying to join as already-connected player p1 is rejected with 4009 playerInUse.
    const intruder = new WebSocket(`${server.wsUrl}?room=${roomId}&player=p1&name=Attacker`);
    const intruderMsgs: MultiplayerMessage[] = [];
    const intruderCloseCode = await new Promise<number>((resolve) => {
      intruder.addEventListener('message', (ev) => {
        if (typeof ev.data === 'string') intruderMsgs.push(JSON.parse(ev.data) as MultiplayerMessage);
      });
      intruder.addEventListener('close', (ev) => resolve(ev.code));
    });
    expect(intruderCloseCode).toBe(4009);
    expect(intruderMsgs.some((m) => m.t === 'commandRejected' && m.reasons[0]?.code === 'playerInUse')).toBe(true);

    // Legitimate p1 connection remains intact and responsive.
    const pingMark = c1.mark();
    sendMsg(s1, { t: 'ping', nonce: 'legit-still-open' });
    const pong = await c1.waitFor('pong', (m) => m.nonce === 'legit-still-open', { from: pingMark });
    expect(pong.nonce).toBe('legit-still-open');
    expect(server.getRoom(roomId)?.connectionCount).toBe(1);

    c1.dispose();
    s1.close();
  });

  it('survives mid-upgrade socket resets without crashing', async () => {
    const server = await startTestServer();
    const key = randomBytes(16).toString('base64');

    const sendAndReset = async (payload: string) => {
      const sock = createConnection({ host: '127.0.0.1', port: server.port });
      sock.on('error', () => {});
      await new Promise<void>((resolve, reject) => {
        sock.once('connect', resolve);
        sock.once('error', reject);
      });
      sock.write(payload);
      sock.resetAndDestroy();
    };

    // Valid upgrade followed by immediate TCP RST.
    await sendAndReset(
      `GET /ws?room=NEW&player=rst1 HTTP/1.1\r\n` +
        `Host: 127.0.0.1:${server.port}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${key}\r\n` +
        'Sec-WebSocket-Version: 13\r\n\r\n',
    );
    // Rejected upgrade followed by immediate TCP RST.
    await sendAndReset(
      `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`,
    );

    await new Promise((r) => setTimeout(r, 30));
    const health = await fetch(`${server.url}/health`);
    expect(health.status).toBe(200);
    expect(((await health.json()) as { ok: boolean }).ok).toBe(true);
  });

  it('enforces fragment cap, buffered bytes cap, RFC close code sanitization, maxConnections, CLI port, and browserSocket guards', async () => {
    const server = await startTestServer({ maxConnections: 2 });

    // 1) Fragment cap: 1 initial empty TEXT frame + MAX_FRAGMENTS empty CONTINUATION frames -> close 1009.
    const rawFrag = await openRawWs(server.port, '/ws?room=NEW&player=frag');
    rawFrag.socket.write(encodeClientFrame(WS_OPCODE.TEXT, Buffer.alloc(0), { fin: false }));
    const emptyCont = encodeClientFrame(WS_OPCODE.CONTINUATION, Buffer.alloc(0), { fin: false });
    for (let i = 0; i < MAX_FRAGMENTS; i++) {
      rawFrag.socket.write(emptyCont);
    }
    const fragClose = await rawFrag.waitForFrame((f) => f.opcode === WS_OPCODE.CLOSE);
    expect(fragClose.payload.readUInt16BE(0)).toBe(1009);
    rawFrag.destroy();

    // 2) Client CLOSE with forbidden code 1006 is echoed back as 1000.
    const rawClose = await openRawWs(server.port, '/ws?room=NEW&player=badclose');
    const badClosePayload = Buffer.allocUnsafe(2);
    badClosePayload.writeUInt16BE(1006, 0);
    rawClose.socket.write(encodeClientFrame(WS_OPCODE.CLOSE, badClosePayload));
    const echoedClose = await rawClose.waitForFrame((f) => f.opcode === WS_OPCODE.CLOSE);
    expect(echoedClose.payload.readUInt16BE(0)).toBe(1000);
    rawClose.destroy();

    // Wait for closed connections to finalize before testing maxConnections=2.
    let activeConns = 1;
    for (let i = 0; i < 50 && activeConns > 0; i++) {
      const res = (await (await fetch(`${server.url}/health`)).json()) as { connections: number };
      activeConns = res.connections;
      if (activeConns > 0) await new Promise((r) => setTimeout(r, 10));
    }

    // 3) Buffered bytes cap (> maxPayloadBytes * 2) closes with 1009 before parsing.
    const smallServer = await startTestServer({ maxPayloadBytes: 64 });
    const rawBuf = await openRawWs(smallServer.port, '/ws?room=NEW&player=bigbuf');
    const validMaskedHdr = Buffer.from([0x80 | WS_OPCODE.TEXT, 0x80 | 126, 0x00, 0x40, 0, 0, 0, 0]);
    rawBuf.socket.write(Buffer.concat([validMaskedHdr, Buffer.alloc(121)]));
    const bufClose = await rawBuf.waitForFrame((f) => f.opcode === WS_OPCODE.CLOSE);
    expect(bufClose.payload.readUInt16BE(0)).toBe(1009);
    rawBuf.destroy();

    activeConns = 1;
    for (let i = 0; i < 50 && activeConns > 0; i++) {
      const res = (await (await fetch(`${server.url}/health`)).json()) as { connections: number };
      activeConns = res.connections;
      if (activeConns > 0) await new Promise((r) => setTimeout(r, 10));
    }

    // 4) maxConnections=2 rejects a 3rd simultaneous upgrade with 503.
    const c1 = await openRawWs(server.port, '/ws?room=NEW&player=mc1');
    const c2 = await openRawWs(server.port, '/ws?room=NEW&player=mc2');
    const c3Sock = createConnection({ host: '127.0.0.1', port: server.port });
    c3Sock.on('error', () => {});
    await new Promise<void>((resolve, reject) => {
      c3Sock.once('connect', resolve);
      c3Sock.once('error', reject);
    });
    c3Sock.write(
      `GET /ws?room=NEW&player=mc3 HTTP/1.1\r\n` +
        `Host: 127.0.0.1:${server.port}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n` +
        'Sec-WebSocket-Version: 13\r\n\r\n',
    );
    const c3Resp = await new Promise<string>((resolve) => {
      let text = '';
      c3Sock.on('data', (chunk: Buffer) => {
        text += chunk.toString('utf8');
        if (text.includes('\r\n\r\n')) resolve(text);
      });
    });
    expect(c3Resp.startsWith('HTTP/1.1 503')).toBe(true);
    c3Sock.destroy();
    c1.destroy();
    c2.destroy();

    // 5) CLI rejects empty --port= and missing --port value.
    expect(() => parseCliArgs(['--port='])).toThrow();
    expect(() => parseCliArgs(['--port=   '])).toThrow();
    expect(() => parseCliArgs(['--port'])).toThrow();

    // 6) browserSocket queue cap, onOpen throw settlement, and onErrorEvent when already CLOSED.
    const makeMockWs = () => {
      const listeners = new Map<string, Set<EventListener>>();
      let sendImpl = (_data: string | ArrayBufferLike | Blob | ArrayBufferView) => {};
      const mock = {
        readyState: 0 as 0 | 1 | 2 | 3,
        send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
          sendImpl(data);
        },
        setSend(fn: typeof sendImpl) {
          sendImpl = fn;
        },
        close() {
          mock.readyState = 3;
        },
        addEventListener(type: string, fn: EventListener) {
          let set = listeners.get(type);
          if (!set) {
            set = new Set();
            listeners.set(type, set);
          }
          set.add(fn);
        },
        removeEventListener(type: string, fn: EventListener) {
          listeners.get(type)?.delete(fn);
        },
        emit(type: string) {
          for (const fn of [...(listeners.get(type) ?? [])]) {
            fn(new Event(type));
          }
        },
      };
      return mock;
    };

    const mQueue = makeMockWs();
    const sQueue = wrapWebSocket(mQueue);
    for (let i = 0; i < 256; i++) sQueue.send(`m${i}`);
    expect(() => sQueue.send('overflow')).toThrow('socket.queueFull');
    sQueue.close();

    const mThrow = makeMockWs();
    mThrow.setSend(() => {
      throw new Error('boom');
    });
    const sThrow = wrapWebSocket(mThrow);
    sThrow.send('trigger');
    const readyThrow = sThrow.ready();
    mThrow.readyState = 1;
    mThrow.emit('open');
    await expect(readyThrow).rejects.toThrow('socket.closed');

    const mErrClosed = makeMockWs();
    const sErrClosed = wrapWebSocket(mErrClosed);
    const readyErr = sErrClosed.ready();
    mErrClosed.readyState = 3;
    mErrClosed.emit('error');
    await expect(readyErr).rejects.toThrow('socket.error');
  });
});
