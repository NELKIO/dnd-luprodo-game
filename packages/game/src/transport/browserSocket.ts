import type { SocketLike } from './multiplayer';

export type WebSocketLike = Pick<
  WebSocket,
  'readyState' | 'send' | 'close' | 'addEventListener' | 'removeEventListener'
>;

export interface BrowserSocket extends SocketLike {
  ready(): Promise<void>;
  onClose(fn: () => void): () => void;
}

const WS_CONNECTING = 0;
const WS_OPEN = 1;
const WS_CLOSING = 2;
const MAX_QUEUE_SIZE = 256;

export function wrapWebSocket(ws: WebSocketLike): BrowserSocket {
  const messageListeners = new Set<(data: string) => void>();
  const closeListeners = new Set<() => void>();
  const queue: string[] = [];
  const readyWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
  let closed = ws.readyState >= WS_CLOSING;
  let detached = false;

  const cleanup = () => {
    if (detached) return;
    detached = true;
    ws.removeEventListener('open', onOpen);
    ws.removeEventListener('message', onMessage);
    ws.removeEventListener('close', onCloseEvent);
    ws.removeEventListener('error', onErrorEvent);
  };

  const notifyClose = () => {
    if (closed) return;
    closed = true;
    queue.length = 0;
    const waiters = readyWaiters.splice(0);
    for (const waiter of waiters) waiter.reject(new Error('socket.closed'));
    const listeners = [...closeListeners];
    closeListeners.clear();
    messageListeners.clear();
    cleanup();
    for (const fn of listeners) fn();
  };

  const onOpen = () => {
    if (closed) return;
    const pending = queue.splice(0);
    try {
      for (const next of pending) {
        if (closed || ws.readyState !== WS_OPEN) break;
        ws.send(next);
      }
    } catch {
      notifyClose();
      return;
    }
    if (closed || ws.readyState >= WS_CLOSING) {
      notifyClose();
      return;
    }
    const waiters = readyWaiters.splice(0);
    for (const waiter of waiters) waiter.resolve();
  };

  const onMessage = (ev: Event) => {
    if (closed) return;
    const data = (ev as MessageEvent).data;
    if (typeof data !== 'string') return;
    for (const fn of [...messageListeners]) fn(data);
  };

  const onCloseEvent = () => {
    notifyClose();
  };

  const onErrorEvent = () => {
    if (readyWaiters.length > 0) {
      const waiters = readyWaiters.splice(0);
      for (const waiter of waiters) waiter.reject(new Error('socket.error'));
    }
    if (ws.readyState >= WS_CLOSING) {
      notifyClose();
    }
  };

  if (!closed) {
    ws.addEventListener('open', onOpen);
    ws.addEventListener('message', onMessage);
    ws.addEventListener('close', onCloseEvent);
    ws.addEventListener('error', onErrorEvent);
  } else {
    detached = true;
  }

  return {
    send(data) {
      if (closed || ws.readyState >= WS_CLOSING) {
        notifyClose();
        throw new Error('socket.closed');
      }
      if (ws.readyState === WS_CONNECTING) {
        if (queue.length >= MAX_QUEUE_SIZE) {
          throw new Error('socket.queueFull');
        }
        queue.push(data);
        return;
      }
      ws.send(data);
    },
    onMessage(fn) {
      if (closed) return () => {};
      messageListeners.add(fn);
      return () => {
        messageListeners.delete(fn);
      };
    },
    close() {
      if (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN) {
        ws.close();
      }
      notifyClose();
    },
    ready() {
      if (closed || ws.readyState >= WS_CLOSING) return Promise.reject(new Error('socket.closed'));
      if (ws.readyState === WS_OPEN) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        readyWaiters.push({ resolve, reject });
      });
    },
    onClose(fn) {
      if (closed) return () => {};
      closeListeners.add(fn);
      return () => {
        closeListeners.delete(fn);
      };
    },
  };
}
