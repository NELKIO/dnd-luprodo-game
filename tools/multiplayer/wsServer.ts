import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const MAX_PAYLOAD_BYTES = 512 * 1024;
export const MAX_FRAGMENTS = 64;
export const DEFAULT_MAX_CONNECTIONS = 512;

export const WS_OPCODE = {
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
} as const;

export interface WsConnection {
  readonly closed: boolean;
  send(text: string): void;
  ping(payload?: Buffer): void;
  close(code?: number, reason?: string): void;
  onMessage(fn: (data: string) => void): () => void;
  onClose(fn: (code: number, reason: string) => void): () => void;
  onPong(fn: (payload: Buffer) => void): () => void;
}

export interface RoomHttpSummary {
  roomId: string;
  status: string;
  memberCount: number;
  arenaId?: string;
  mode?: string;
}

export interface WsServerOptions {
  host?: string;
  port?: number;
  maxPayloadBytes?: number;
  maxConnections?: number;
  onConnection: (conn: WsConnection, req: IncomingMessage) => void;
  getRooms?: () => RoomHttpSummary[];
  getRoomCount?: () => number;
}

export interface WsServerHandle {
  readonly host: string;
  readonly port: number;
  readonly url: string;
  readonly wsUrl: string;
  readonly connectionCount: number;
  close(): Promise<void>;
}

export function computeAcceptKey(secWebSocketKey: string): string {
  return createHash('sha1')
    .update(secWebSocketKey + WS_GUID)
    .digest('base64');
}

export function encodeFrame(opcode: number, payload: Buffer, fin = true): Buffer {
  const len = payload.length;
  const firstByte = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
  let header: Buffer;
  if (len <= 125) {
    header = Buffer.allocUnsafe(2);
    header[0] = firstByte;
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = firstByte;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = firstByte;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export function encodeCloseFrame(code?: number, reason = ''): Buffer {
  if (code === undefined) return encodeFrame(WS_OPCODE.CLOSE, Buffer.alloc(0));
  const rawReason = Buffer.from(reason, 'utf8');
  const reasonBytes = rawReason.length > 123 ? rawReason.subarray(0, 123) : rawReason;
  const payload = Buffer.allocUnsafe(2 + reasonBytes.length);
  payload.writeUInt16BE(code, 0);
  reasonBytes.copy(payload, 2);
  return encodeFrame(WS_OPCODE.CLOSE, payload);
}

export function safeParseUrl(raw: string | undefined): URL | null {
  try {
    return new URL(raw ?? '/', 'http://localhost');
  } catch {
    return null;
  }
}

function isSendableCloseCode(code: number): boolean {
  return (code >= 1000 && code <= 1003) || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999);
}

interface InternalConnection extends WsConnection {
  feed(chunk: Buffer): void;
  destroyNow(): void;
}

function createWsConnection(
  socket: Duplex,
  maxPayloadBytes: number,
  onFinalized: () => void,
  onBeforeAttach?: () => void,
): InternalConnection {
  const messageListeners = new Set<(data: string) => void>();
  const closeListeners = new Set<(code: number, reason: string) => void>();
  const pongListeners = new Set<(payload: Buffer) => void>();
  const maxBufferedBytes = maxPayloadBytes * 2;

  let buffer: Buffer = Buffer.alloc(0);
  let fragOpcode: number | null = null;
  let fragChunks: Buffer[] = [];
  let fragBytes = 0;
  let fragCount = 0;
  let closed = false;
  let closeSent = false;
  let destroyTimer: ReturnType<typeof setTimeout> | undefined;

  const clearDestroyTimer = () => {
    if (destroyTimer !== undefined) {
      clearTimeout(destroyTimer);
      destroyTimer = undefined;
    }
  };

  const scheduleDestroyTimer = () => {
    clearDestroyTimer();
    destroyTimer = setTimeout(() => {
      destroyTimer = undefined;
      if (!socket.destroyed) socket.destroy();
    }, 250);
    destroyTimer.unref();
  };

  const finalize = (code: number, reason: string) => {
    if (closed) return;
    closed = true;
    buffer = Buffer.alloc(0);
    fragOpcode = null;
    fragChunks = [];
    fragBytes = 0;
    fragCount = 0;
    const listeners = [...closeListeners];
    closeListeners.clear();
    messageListeners.clear();
    pongListeners.clear();
    onFinalized();
    for (const fn of listeners) fn(code, reason);
  };

  const sendRaw = (frame: Buffer) => {
    if (closed || closeSent || socket.destroyed || !socket.writable) return;
    try {
      socket.write(frame);
    } catch {
      socket.destroy();
    }
  };

  const closeConnection = (code = 1000, reason = '') => {
    if (closed) return;
    if (!closeSent && !socket.destroyed && socket.writable) {
      closeSent = true;
      try {
        socket.end(encodeCloseFrame(code, reason));
      } catch {
        socket.destroy();
      }
      scheduleDestroyTimer();
    } else if (!socket.destroyed) {
      socket.destroy();
    }
    finalize(code, reason);
  };

  const destroyNow = () => {
    clearDestroyTimer();
    if (!closeSent && !socket.destroyed && socket.writable) {
      closeSent = true;
      try {
        socket.write(encodeCloseFrame(1001, 'Server shutting down'));
      } catch {
        // Ignore write failures during shutdown.
      }
    }
    if (!socket.destroyed) socket.destroy();
    finalize(1001, 'Server shutting down');
  };

  const parseFrames = () => {
    while (buffer.length >= 2 && !closed) {
      const b0 = buffer.readUInt8(0);
      const b1 = buffer.readUInt8(1);
      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      const len7 = b1 & 0x7f;

      if (rsv !== 0 || !masked) {
        closeConnection(1002, 'Protocol error');
        return;
      }

      let offset = 2;
      let payloadLen: number;
      if (len7 === 126) {
        if (buffer.length < 4) break;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len7 === 127) {
        if (buffer.length < 10) break;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > 0x7fffffffffffffffn) {
          closeConnection(1002, 'Invalid 64-bit length');
          return;
        }
        if (bigLen > BigInt(maxPayloadBytes)) {
          closeConnection(1009, 'Message too big');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      } else {
        payloadLen = len7;
      }

      const isControl = (opcode & 0x08) !== 0;
      const isValidOpcode =
        opcode === WS_OPCODE.CONTINUATION ||
        opcode === WS_OPCODE.TEXT ||
        opcode === WS_OPCODE.BINARY ||
        opcode === WS_OPCODE.CLOSE ||
        opcode === WS_OPCODE.PING ||
        opcode === WS_OPCODE.PONG;

      if (!isValidOpcode) {
        closeConnection(1002, 'Unsupported opcode');
        return;
      }
      if (isControl && (!fin || payloadLen > 125)) {
        closeConnection(1002, 'Invalid control frame');
        return;
      }
      if (payloadLen > maxPayloadBytes) {
        closeConnection(1009, 'Message too big');
        return;
      }
      if (!isControl && opcode === WS_OPCODE.CONTINUATION && fragBytes + payloadLen > maxPayloadBytes) {
        closeConnection(1009, 'Message too big');
        return;
      }

      const totalLen = offset + 4 + payloadLen;
      if (buffer.length < totalLen) break;

      const m0 = buffer.readUInt8(offset);
      const m1 = buffer.readUInt8(offset + 1);
      const m2 = buffer.readUInt8(offset + 2);
      const m3 = buffer.readUInt8(offset + 3);
      const mask = [m0, m1, m2, m3] as const;
      const payloadStart = offset + 4;
      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer.readUInt8(payloadStart + i) ^ (mask[i & 3] ?? 0);
      }

      buffer = totalLen === buffer.length ? Buffer.alloc(0) : Buffer.from(buffer.subarray(totalLen));

      if (opcode === WS_OPCODE.PING) {
        sendRaw(encodeFrame(WS_OPCODE.PONG, payload));
        continue;
      }
      if (opcode === WS_OPCODE.PONG) {
        for (const fn of [...pongListeners]) fn(payload);
        continue;
      }
      if (opcode === WS_OPCODE.CLOSE) {
        if (payload.length === 1) {
          closeConnection(1002, 'Invalid close frame');
          return;
        }
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        const reason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
        const echoCode = isSendableCloseCode(code) ? code : 1000;
        if (!closeSent && !socket.destroyed && socket.writable) {
          closeSent = true;
          try {
            socket.end(encodeCloseFrame(echoCode, reason));
          } catch {
            socket.destroy();
          }
          scheduleDestroyTimer();
        } else if (!socket.destroyed) {
          socket.destroy();
        }
        finalize(code, reason);
        return;
      }

      if (opcode === WS_OPCODE.CONTINUATION) {
        if (fragOpcode === null) {
          closeConnection(1002, 'Unexpected continuation frame');
          return;
        }
        fragCount += 1;
        if (fragCount > MAX_FRAGMENTS) {
          closeConnection(1009, 'Too many fragments');
          return;
        }
        if (payload.length > 0) {
          fragChunks.push(payload);
          fragBytes += payload.length;
        }
        if (fragBytes > maxPayloadBytes) {
          closeConnection(1009, 'Message too big');
          return;
        }
        if (fin) {
          const full = Buffer.concat(fragChunks, fragBytes);
          const originalOpcode = fragOpcode;
          fragOpcode = null;
          fragChunks = [];
          fragBytes = 0;
          fragCount = 0;
          if (originalOpcode === WS_OPCODE.TEXT) {
            const text = full.toString('utf8');
            for (const fn of [...messageListeners]) fn(text);
          } else {
            closeConnection(1003, 'Binary messages not supported');
            return;
          }
        }
        continue;
      }

      if (fragOpcode !== null) {
        closeConnection(1002, 'Expected continuation frame');
        return;
      }
      if (opcode === WS_OPCODE.BINARY) {
        closeConnection(1003, 'Binary messages not supported');
        return;
      }

      if (!fin) {
        fragOpcode = opcode;
        fragChunks = payload.length > 0 ? [payload] : [];
        fragBytes = payload.length;
        fragCount = 1;
      } else {
        const text = payload.toString('utf8');
        for (const fn of [...messageListeners]) fn(text);
      }
    }
    if (!closed && buffer.length > 0 && buffer.buffer.byteLength > buffer.length * 2) {
      buffer = Buffer.from(buffer);
    }
  };

  const feed = (chunk: Buffer) => {
    if (closed || chunk.length === 0) return;
    if (buffer.length + chunk.length > maxBufferedBytes) {
      closeConnection(1009, 'Message too big');
      return;
    }
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    parseFrames();
  };

  socket.on('data', (chunk: Buffer | string) => {
    feed(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  });

  socket.on('error', () => {
    clearDestroyTimer();
    finalize(1006, 'Socket error');
  });

  socket.on('close', () => {
    clearDestroyTimer();
    finalize(1006, 'Connection closed');
  });

  onBeforeAttach?.();

  return {
    get closed() {
      return closed;
    },
    send(text) {
      if (closed) return;
      sendRaw(encodeFrame(WS_OPCODE.TEXT, Buffer.from(text, 'utf8')));
    },
    ping(payload = Buffer.alloc(0)) {
      if (closed) return;
      sendRaw(encodeFrame(WS_OPCODE.PING, payload.length > 125 ? payload.subarray(0, 125) : payload));
    },
    close(code = 1000, reason = '') {
      closeConnection(code, reason);
    },
    onMessage(fn) {
      if (closed) return () => {};
      messageListeners.add(fn);
      return () => {
        messageListeners.delete(fn);
      };
    },
    onClose(fn) {
      if (closed) return () => {};
      closeListeners.add(fn);
      return () => {
        closeListeners.delete(fn);
      };
    },
    onPong(fn) {
      if (closed) return () => {};
      pongListeners.add(fn);
      return () => {
        pongListeners.delete(fn);
      };
    },
    feed,
    destroyNow,
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(payload);
}

function rejectUpgrade(socket: Duplex, statusLine: string, extraHeaders = '') {
  try {
    socket.end(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\n${extraHeaders}\r\n`);
  } catch {
    socket.destroy();
  }
}

export async function createWsServer(opts: WsServerOptions): Promise<WsServerHandle> {
  const host = opts.host ?? '127.0.0.1';
  const requestedPort = opts.port ?? 0;
  const maxPayloadBytes = opts.maxPayloadBytes ?? MAX_PAYLOAD_BYTES;
  const maxConnections =
    typeof opts.maxConnections === 'number' && Number.isInteger(opts.maxConnections) && opts.maxConnections >= 0
      ? opts.maxConnections
      : DEFAULT_MAX_CONNECTIONS;
  const connections = new Set<InternalConnection>();

  const httpServer = createServer((req, res) => {
    const method = req.method ?? 'GET';
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    const parsedUrl = safeParseUrl(req.url);
    if (!parsedUrl) {
      sendJson(res, 400, { error: 'invalid_url' });
      return;
    }
    const pathname = parsedUrl.pathname;
    if (method === 'GET' && pathname === '/health') {
      const roomCount = opts.getRoomCount ? opts.getRoomCount() : (opts.getRooms?.().length ?? 0);
      sendJson(res, 200, { ok: true, rooms: roomCount, connections: connections.size });
      return;
    }
    if (method === 'GET' && pathname === '/rooms') {
      const rooms = opts.getRooms ? opts.getRooms() : [];
      sendJson(res, 200, { rooms });
      return;
    }
    sendJson(res, 404, { error: 'not_found' });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const onUpgradeSocketError = () => {
      if (!socket.destroyed) socket.destroy();
    };
    socket.on('error', onUpgradeSocketError);

    if (!safeParseUrl(req.url)) {
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }

    const upgradeHeader = req.headers.upgrade?.toLowerCase();
    const connectionTokens = (req.headers.connection ?? '')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim());
    const version = req.headers['sec-websocket-version'];
    const rawKey = req.headers['sec-websocket-key'];
    const key = Array.isArray(rawKey) ? rawKey[0] : rawKey;

    if (req.method !== 'GET' || upgradeHeader !== 'websocket' || !connectionTokens.includes('upgrade')) {
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }
    if (version !== undefined && version !== '13') {
      rejectUpgrade(socket, '426 Upgrade Required', 'Sec-WebSocket-Version: 13\r\n');
      return;
    }
    if (typeof key !== 'string' || !key.trim()) {
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }
    if (connections.size >= maxConnections) {
      rejectUpgrade(socket, '503 Service Unavailable');
      return;
    }

    const accept = computeAcceptKey(key.trim());
    const response =
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      '\r\n';

    if (socket.destroyed || !socket.writable) return;

    if ('setNoDelay' in socket && typeof (socket as Socket).setNoDelay === 'function') {
      (socket as Socket).setNoDelay(true);
    }
    try {
      socket.write(response);
    } catch {
      if (!socket.destroyed) socket.destroy();
      return;
    }
    if (socket.destroyed || !socket.writable) return;

    const conn = createWsConnection(
      socket,
      maxPayloadBytes,
      () => {
        connections.delete(conn);
      },
      () => {
        socket.off('error', onUpgradeSocketError);
      },
    );
    connections.add(conn);

    opts.onConnection(conn, req);
    if (!conn.closed && head.length > 0) {
      conn.feed(head);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      httpServer.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(requestedPort, host);
  });

  const address = httpServer.address() as AddressInfo;
  const actualPort = address.port;
  const displayHost = host.includes(':') ? `[${host}]` : host;
  const url = `http://${displayHost}:${actualPort}`;
  const wsUrl = `ws://${displayHost}:${actualPort}/ws`;

  let closePromise: Promise<void> | undefined;

  return {
    host,
    port: actualPort,
    url,
    wsUrl,
    get connectionCount() {
      return connections.size;
    },
    close() {
      if (closePromise) return closePromise;
      closePromise = new Promise<void>((resolve, reject) => {
        for (const conn of [...connections]) {
          conn.destroyNow();
        }
        connections.clear();
        httpServer.close((err) => {
          if (err) reject(err);
          else resolve();
        });
        if (typeof httpServer.closeAllConnections === 'function') {
          httpServer.closeAllConnections();
        }
      });
      return closePromise;
    },
  };
}
