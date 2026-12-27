import { buildPublicFrame, type DeskState, freshId, type PublicFrame, type PublicRoll, publicRoll } from './dmTypes';

const PULSE = 1500;
const TIMEOUT = 6000;
const lobby = 'luprodo-dm-presence';
const screen = (id: string) => `luprodo-dm-desk:${id}`;
const inbox = (id: string) => `luprodo-dm-roll:${id}`;
type Presence = { type: 'discover' } | { type: 'open' | 'closed'; id: string };
type ScreenMessage =
  | { type: 'hello'; nonce: string }
  | { type: 'frame'; frame: PublicFrame; at: number; nonce?: string; lang?: DeskState['lang'] }
  | { type: 'ack'; revision: number }
  | { type: 'closed' };

// Storage is an event transport only. Never read a previous frame on startup or persist desk state.
function channel<T>(key: string, receive: (message: T) => void) {
  try {
    const bus = new BroadcastChannel(key);
    bus.onmessage = (e) => receive(e.data);
    return { send: (msg: T) => bus.postMessage(msg), close: () => bus.close() };
  } catch {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key || !e.newValue) return;
      try {
        receive(JSON.parse(e.newValue));
      } catch {
        /* Ignore malformed events. */
      }
    };
    window.addEventListener('storage', onStorage);
    return {
      send(msg: T) {
        try {
          window.localStorage.setItem(key, JSON.stringify(msg));
          window.localStorage.removeItem(key);
        } catch {
          /* Blocked storage: the projector stays covered. */
        }
      },
      close: () => window.removeEventListener('storage', onStorage),
    };
  }
}

export function hostDesk(
  id: string,
  initial: DeskState,
  onRoll: (roll: PublicRoll) => void,
  onSync?: (connected: boolean) => void,
) {
  let frame = buildPublicFrame(initial);
  let lang = initial.lang;
  let running = true;
  let lastAck: number | undefined;
  const projector = channel<ScreenMessage>(screen(id), (msg) => {
    if (!running) return;
    if (msg?.type === 'hello') projector.send({ type: 'frame', frame, lang, at: Date.now(), nonce: msg.nonce });
    if (msg?.type === 'ack' && msg.revision === frame.revision) {
      if (lastAck === undefined) onSync?.(true);
      lastAck = Date.now();
    }
  });
  const presence = channel<Presence>(lobby, (msg) => {
    if (running && msg?.type === 'discover') presence.send({ type: 'open', id });
  });
  const rolls = channel<PublicRoll>(inbox(id), (msg) => {
    const roll = publicRoll(msg);
    if (running && roll) onRoll(roll);
  });
  const publish = () => {
    if (running) projector.send({ type: 'frame', frame, lang, at: Date.now() });
  };
  const pulse = () => {
    if (lastAck !== undefined && Date.now() - lastAck >= TIMEOUT) {
      lastAck = undefined;
      onSync?.(false);
    }
    if (running) presence.send({ type: 'open', id });
    publish();
  };
  const hide = () => {
    running = false;
    projector.send({ type: 'closed' });
    presence.send({ type: 'closed', id });
  };
  const resume = () => {
    running = true;
    pulse();
  };
  pulse();
  const timer = window.setInterval(pulse, PULSE);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', resume);
  return {
    update(desk: DeskState) {
      frame = buildPublicFrame(desk);
      lang = desk.lang;
      publish();
    },
    close() {
      hide();
      window.clearInterval(timer);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', resume);
      projector.close();
      presence.close();
      rolls.close();
    },
  };
}

export function watchProjector(
  id: string,
  render: (frame: PublicFrame | null) => void,
  onLanguage?: (lang: DeskState['lang']) => void,
) {
  let nonce = freshId();
  let revision = -1;
  let last = 0;
  const cover = () => {
    nonce = freshId();
    last = 0;
    render(null);
  };
  const bus = channel<ScreenMessage>(screen(id), (msg) => {
    if (msg?.type === 'closed') return cover();
    if (msg?.type !== 'frame' || !msg.frame || Math.abs(Date.now() - msg.at) > TIMEOUT) return;
    // On first load or after losing the host, require a fresh response to *this* window.
    if ((!last || msg.nonce) && msg.nonce !== nonce) return;
    if (msg.frame.revision < revision) return;
    last = Date.now();
    revision = msg.frame.revision;
    if (msg.lang === 'ru' || msg.lang === 'en') onLanguage?.(msg.lang);
    render(msg.frame);
    // Only acknowledge accepted frames. A popup handle alone does not mean the display is receiving them.
    bus.send({ type: 'ack', revision });
  });
  const check = () => {
    if (last && Date.now() - last >= TIMEOUT) cover();
    if (!last) bus.send({ type: 'hello', nonce });
  };
  check();
  const timer = window.setInterval(check, PULSE);
  window.addEventListener('pagehide', cover);
  window.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', check);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('pagehide', cover);
    window.removeEventListener('pageshow', check);
    document.removeEventListener('visibilitychange', check);
    bus.close();
  };
}

export function watchDesks(update: (ids: string[]) => void) {
  const hosts = new Map<string, number>();
  const bus = channel<Presence>(lobby, (msg) => {
    if (msg?.type === 'open') {
      const known = hosts.has(msg.id);
      hosts.set(msg.id, Date.now());
      if (!known) update([...hosts.keys()]);
    } else if (msg?.type === 'closed' && hosts.delete(msg.id)) update([...hosts.keys()]);
  });
  bus.send({ type: 'discover' });
  const timer = window.setInterval(() => {
    for (const [id, seen] of hosts)
      if (Date.now() - seen >= TIMEOUT) {
        hosts.delete(id);
        update([...hosts.keys()]);
      }
  }, PULSE);
  return () => {
    window.clearInterval(timer);
    bus.close();
  };
}
export function sendSheetRoll(id: string, roll: PublicRoll) {
  const safe = publicRoll(roll);
  if (!safe) return;
  const bus = channel<PublicRoll>(inbox(id), () => {});
  bus.send(safe);
  bus.close();
}
