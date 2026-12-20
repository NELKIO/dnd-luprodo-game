import type { RoomLobbyState, TeamSide } from '@luprodo/game';
import { Glyph, type Translate } from '@luprodo/ui';
import { useEffect, useRef, useState } from 'react';
import { appContent } from '../content';
import { resolveArenas } from './lobbyModel';
import { canStart, DEFAULT_ENDPOINT, type OnlineRoom, ROOM_CODE, serverUrl } from './onlineRoom';

const SERVER_KEY = 'luprodo.room.server';
const NAME_KEY = 'luprodo.room.name';
function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

interface OpenRoom {
  roomId: string;
  memberCount: number;
  arenaId: string;
  mode: string;
  status: string;
}

function useDirectory(endpoint: string) {
  const [directory, setDirectory] = useState<{ status: 'checking' | 'online' | 'offline'; rooms: OpenRoom[] }>({
    status: 'checking',
    rooms: [],
  });
  const [version, refresh] = useState(0);
  const prevEndpoint = useRef(endpoint);
  useEffect(() => {
    // Manual refresh and polling both restart discovery, even at the same endpoint.
    void version;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reqTimeout: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const endpointChanged = prevEndpoint.current !== endpoint;
    prevEndpoint.current = endpoint;
    setDirectory((prev) => (endpointChanged ? { status: 'checking', rooms: [] } : { ...prev, status: 'checking' }));
    async function check() {
      reqTimeout = setTimeout(() => controller.abort(), 4500);
      let online = false;
      let rooms: OpenRoom[] = [];
      try {
        const health = await fetch(serverUrl(endpoint, 'health'), { signal, cache: 'no-store' });
        online = health.ok && (await health.json()).ok === true;
        if (online) {
          const response = await fetch(serverUrl(endpoint, 'rooms'), { signal, cache: 'no-store' });
          if (response.ok) {
            const list = (await response.json()).rooms;
            if (Array.isArray(list))
              rooms = list.filter(
                (r: OpenRoom) =>
                  r?.status === 'lobby' &&
                  r.memberCount > 0 &&
                  typeof r.roomId === 'string' &&
                  ROOM_CODE.test(r.roomId) &&
                  typeof r.arenaId === 'string' &&
                  typeof r.mode === 'string',
              );
          } else {
            online = false;
          }
        }
      } catch {
        /* The socket can still work when discovery is unavailable. */
      } finally {
        clearTimeout(reqTimeout);
        reqTimeout = undefined;
      }
      if (stopped) return;
      setDirectory({ status: online ? 'online' : 'offline', rooms });
      timer = setTimeout(() => refresh((n) => n + 1), 10000);
    }
    timer = setTimeout(check, 300);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(reqTimeout);
      controller.abort();
    };
  }, [endpoint, version]);
  return { ...directory, refresh: () => refresh((n) => n + 1) };
}

type RoomProps = { room: OnlineRoom; t: Translate };

export function RoomBrowser({ room, t }: RoomProps) {
  const [endpoint, setEndpoint] = useState(() => stored(SERVER_KEY) || DEFAULT_ENDPOINT);
  const [name, setName] = useState(() => stored(NAME_KEY) || '');
  const [team, setTeam] = useState<TeamSide>('alpha');
  const [code, setCode] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  const directory = useDirectory(endpoint);
  const { connection, error } = room.get();
  const busy = connection === 'connecting';
  const arenas = resolveArenas(appContent());
  function enter(target: string) {
    if (!name.trim()) {
      if (target !== 'NEW') setCode(target);
      nameInput.current?.focus();
      return;
    }
    try {
      localStorage.setItem(SERVER_KEY, endpoint.trim());
      localStorage.setItem(NAME_KEY, name.trim());
    } catch {
      /* Private browsing may disable storage. */
    }
    room.connect({ endpoint: endpoint.trim(), name: name.trim(), team, code: target });
  }
  return (
    <div className="bl-directory">
      <div className="bl-top__head">
        <h2>
          <Glyph name="shield" />
          {t('ui.online.title')}
        </h2>
        <div className="bl-top__tools">
          <span role="status" className={`bl-light bl-light--${directory.status}`}>
            {t(`ui.online.${directory.status}`)}
          </span>
          <label className="bl-endpoint">
            <Glyph name="gear" />
            <input
              aria-label={t('ui.online.server')}
              value={endpoint}
              placeholder={DEFAULT_ENDPOINT}
              disabled={busy}
              onChange={(e) => setEndpoint(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="bl-btn--sm"
            onClick={directory.refresh}
            aria-label={t('ui.online.refresh')}
            title={t('ui.online.refresh')}
          >
            ↻
          </button>
        </div>
      </div>
      {directory.status === 'offline' && (
        <p className="bl-note">
          {t('ui.online.offlineHelp')} <code>pnpm multiplayer</code>
        </p>
      )}
      {error && (
        <p role="alert" className="bl-launch__errors">
          {t(`ui.online.${error}`)}
        </p>
      )}
      {busy && (
        <div className="bl-top__head">
          <span role="status">{t('ui.online.connecting')}</span>
          <button type="button" onClick={() => room.leave()}>
            {t('ui.online.cancel')}
          </button>
        </div>
      )}
      <fieldset disabled={busy} className="bl-doors">
        <section className="bl-panel bl-identity">
          <label>
            {t('ui.online.name')}
            <input
              ref={nameInput}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
              maxLength={32}
              placeholder={t('ui.online.nameHint')}
            />
          </label>
          <div>
            <span>{t('ui.online.preference')}</span>
            <fieldset className="bl-seg" aria-label={t('ui.online.preference')}>
              {(['alpha', 'beta'] as const).map((side) => (
                <button key={side} type="button" aria-pressed={team === side} onClick={() => setTeam(side)}>
                  <Glyph name={side === 'alpha' ? 'shield' : 'skull'} />
                  {t(`ui.online.${side}`)}
                </button>
              ))}
            </fieldset>
          </div>
          <button type="button" className="bl-start" onClick={() => enter('NEW')}>
            {t('ui.online.create')}
          </button>
          <form
            className="bl-join"
            onSubmit={(e) => {
              e.preventDefault();
              if (ROOM_CODE.test(code)) enter(code);
            }}
          >
            <input
              aria-label={t('ui.online.code')}
              className="bl-code"
              value={code}
              autoComplete="off"
              placeholder="······"
              onChange={(e) => setCode(e.target.value.trim().toUpperCase().slice(0, 6))}
            />
            <button type="submit" disabled={!ROOM_CODE.test(code)}>
              {t('ui.online.join')}
            </button>
          </form>
        </section>
        <section className="bl-panel bl-open">
          <h2>
            {t('ui.online.open')} <small>{directory.rooms.length}</small>
          </h2>
          {directory.rooms.length === 0 && (
            <div className="bl-empty-roster">
              <Glyph name="d20" />
              <p>{t('ui.online.empty')}</p>
            </div>
          )}
          {directory.rooms.map((r) => {
            const arena = arenas.find((a) => a.id === r.arenaId);
            return (
              <button type="button" key={r.roomId} className="bl-room-row" onClick={() => enter(r.roomId)}>
                <strong className="bl-code">{r.roomId}</strong>
                <span>
                  {arena ? t(arena.nameKey) : r.arenaId}
                  <small>
                    {t(`ui.online.${r.mode}`)} · {t('ui.online.players', { n: r.memberCount })}
                  </small>
                </span>
                <span aria-hidden>→</span>
              </button>
            );
          })}
        </section>
      </fieldset>
    </div>
  );
}

export function RoomBanner({ room, t, lobby }: RoomProps & { lobby: RoomLobbyState }) {
  const [copy, setCopy] = useState('copy');
  const { connection, error } = room.get();
  const slots = [...lobby.config.alpha, ...lobby.config.beta];
  const hostMissing = !lobby.members.some((m) => m.playerId === lobby.hostId);
  useEffect(() => {
    if (copy === 'copy') return;
    const timer = setTimeout(() => setCopy('copy'), 2500);
    return () => clearTimeout(timer);
  }, [copy]);
  return (
    <section className="bl-panel bl-room">
      <div className="bl-top__head">
        <div className="bl-top__tools">
          <span className={`bl-light bl-light--${connection}`}>{t(`ui.online.${connection}`)}</span>
          <strong className="bl-code" title={t('ui.online.code')}>
            {lobby.roomId}
          </strong>
          <button
            type="button"
            className="bl-btn--sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lobby.roomId);
                setCopy('copied');
              } catch {
                setCopy('copyManual');
              }
            }}
          >
            {t(`ui.online.${copy}`)}
          </button>
        </div>
        <button type="button" className="bl-btn--ghost" onClick={() => room.leave()}>
          {t('ui.online.leave')}
        </button>
      </div>
      <div className="bl-members" aria-live="polite">
        {lobby.members.map((m) => (
          <div key={m.playerId} className="bl-member" data-ready={m.ready}>
            {m.playerId === lobby.hostId && (
              <span className="bl-member__host" title={t('ui.online.host')} aria-label={t('ui.online.host')} role="img">
                ♛
              </span>
            )}
            <b className="bl-member__name">
              {m.name}
              {m.playerId === room.playerId && ` · ${t('ui.online.you')}`}
            </b>
            <small className="bl-member__side" data-side={m.team}>
              {t(`ui.online.${m.team}`)}
            </small>
            {!slots.some((s) => s.controller === m.playerId) && (
              <small className="bl-member__unassigned">{t('ui.online.unassigned')}</small>
            )}
            <span className="bl-member__ready" data-ready={m.ready}>
              {m.ready ? `✓ ${t('ui.online.ready')}` : t('ui.online.waiting')}
            </span>
          </div>
        ))}
      </div>
      {hostMissing && <p className="bl-note">{t('ui.online.hostMissing')}</p>}
      {error && (
        <p role="alert" className="bl-launch__errors">
          {t(`ui.online.${error}`)}
        </p>
      )}
    </section>
  );
}

export function RoomActions({ room, lobby, t, disabled }: RoomProps & { lobby: RoomLobbyState; disabled: boolean }) {
  const me = lobby.members.find((m) => m.playerId === room.playerId);
  return (
    <div className="bl-top__tools bl-room-actions">
      <button
        type="button"
        aria-pressed={!!me?.ready}
        disabled={disabled || !me}
        onClick={() => room.setReady(!me?.ready)}
      >
        {me?.ready ? '✓ ' : ''}
        {t('ui.online.ready')}
      </button>
      {room.playerId === lobby.hostId && (
        <button
          className="bl-start"
          type="button"
          disabled={disabled || !canStart(lobby)}
          onClick={() => room.startMatch()}
        >
          <Glyph name="sword" />
          {t('ui.online.start')}
        </button>
      )}
    </div>
  );
}
