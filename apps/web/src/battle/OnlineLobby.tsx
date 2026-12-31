import type { RoomLobbyState } from '@luprodo/game';
import { Glyph, type Translate } from '@luprodo/ui';
import { formatCode } from 'hostless';
import { useEffect, useRef, useState } from 'react';
import { appContent, creatureName } from '../content';
import { inviteUrl, type Lang, parseInvite, type RoomInvite } from '../url';
import { fieldLoc } from './fieldLoc';
import { lairOwnerSlot } from './lobbyModel';
import { canStart, controlsSlot, type OnlineRoom } from './onlineRoom';

const NAME_KEY = 'luprodo.room.name';
export function playerName(t: Translate) {
  try {
    return localStorage.getItem(NAME_KEY)?.trim() || t('ui.online.player');
  } catch {
    return t('ui.online.player');
  }
}

type RoomProps = { room: OnlineRoom; t: Translate };
export function RoomBrowser({ room, t }: RoomProps) {
  const [enteredName, setName] = useState<string>();
  const name = enteredName ?? playerName(t);
  const [code, setCode] = useState('');
  const invite = parseInvite(code);
  const { connection, error } = room.get();
  const busy = connection === 'connecting';
  function enter(target?: RoomInvite) {
    const nickname = name.trim() || t('ui.online.player');
    try {
      if (nickname !== t('ui.online.player')) localStorage.setItem(NAME_KEY, nickname);
      else localStorage.removeItem(NAME_KEY);
    } catch {
      /* Storage is optional. */
    }
    void room.connect(nickname, target);
  }
  return (
    <main className="bl-panel bl-directory">
      <div className="bl-crest" aria-hidden>
        <Glyph name="crown" />
      </div>
      <h2>
        <Glyph name="shield" />
        {t('ui.online.title')}
      </h2>
      {error && (
        <p role="alert" className="bl-launch__errors">
          {t(`ui.online.${error}`)}
        </p>
      )}
      {busy ? (
        <div className="bl-top__head">
          <span role="status">{t('ui.online.connecting')}</span>
          <button type="button" onClick={() => room.leave()}>
            {t('ui.online.cancel')}
          </button>
        </div>
      ) : (
        <section className="bl-identity">
          <label>
            {t('ui.online.name')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
              maxLength={32}
              placeholder={t('ui.online.player')}
            />
          </label>
          <button type="button" className="bl-start" onClick={() => enter()}>
            <Glyph name="sword" />
            {t('ui.online.create')}
          </button>
          <form
            className="bl-join"
            onSubmit={(e) => {
              e.preventDefault();
              if (invite) enter(invite);
            }}
          >
            <label>
              {t('ui.online.code')}
              <input
                aria-label={t('ui.online.code')}
                value={code}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                placeholder={t('ui.online.paste')}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button type="submit" disabled={!invite}>
              {t('ui.online.join')}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}

export function RoomBanner({ room, t, lobby, lang }: RoomProps & { lobby: RoomLobbyState; lang?: Lang }) {
  const [copy, setCopy] = useState('copy');
  const manualLink = useRef<HTMLInputElement>(null);
  const { connection, error, route, offline } = room.get();
  const labels = fieldLoc[lang ?? 'ru'];
  const content = appContent();
  const weather = lobby.config.field?.weather ?? content.maps[lobby.config.arenaId]?.field?.weather;
  const owner = lobby.config.field?.lair && lairOwnerSlot(lobby.config, content);
  const me = lobby.members.find((m) => m.playerId === room.playerId);
  const invite = room.invite;
  const url = invite && inviteUrl(invite, window.location, lang);
  async function copyInvite() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopy('copied');
    } catch {
      setCopy('copyManual');
    }
  }
  async function shareInvite() {
    if (!url) return;
    try {
      await navigator.share({ title: t('ui.hub.title'), url });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      await copyInvite();
    }
  }
  useEffect(() => {
    if (copy === 'copyManual') manualLink.current?.select();
    if (copy !== 'copied') return;
    const timer = setTimeout(() => setCopy('copy'), 2500);
    return () => clearTimeout(timer);
  }, [copy]);
  return (
    <section className="bl-room">
      <div className="bl-top__head">
        <div className="bl-top__tools">
          <span className={`bl-light bl-light--${route === 'absent' ? 'offline' : connection}`} role="status">
            {t(`ui.online.${connection === 'online' ? route : connection}`)}
          </span>
          <span>
            <span className="bl-code-label">{t('ui.online.code')} </span>
            <strong className="bl-code">{formatCode(lobby.roomId, lobby.roomId.length / 2)}</strong>
          </span>
          <button type="button" className="bl-invite" disabled={!url} onClick={copyInvite} aria-live="polite">
            {t(`ui.online.${copy}`)}
          </button>
          {typeof navigator.share === 'function' && (
            <button type="button" className="bl-share" disabled={!url} onClick={shareInvite}>
              {t('ui.online.share')}
            </button>
          )}
        </div>
        <button type="button" className="bl-btn--ghost" onClick={() => void room.leave(true)}>
          {t('ui.online.leave')}
        </button>
      </div>
      {copy === 'copyManual' && (
        <input
          ref={manualLink}
          readOnly
          aria-label={t('ui.online.copy')}
          value={url}
          onFocus={(e) => e.target.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
      {weather && (
        <div className="bl-room__field" role="status" data-room-field>
          {labels.weather}: {labels[weather]}
          {owner &&
            owner.source.kind === 'template' &&
            ` · ${labels.lair}: ${owner.displayName ?? creatureName(t, owner.source.templateId)}`}
        </div>
      )}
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
            {!controlsSlot(lobby.config, m.playerId) && (
              <small className="bl-member__unassigned">{t('ui.online.unassigned')}</small>
            )}
            {offline.includes(m.playerId) ? (
              <>
                <span>{t('ui.online.absent')}</span>
                {room.isHost && (
                  <button type="button" className="bl-btn--sm" onClick={() => room.removeOffline(m.playerId)}>
                    {t('ui.online.remove')}
                  </button>
                )}
              </>
            ) : (
              <span className="bl-member__ready" data-ready={m.ready}>
                {m.ready ? `✓ ${t('ui.online.ready')}` : t('ui.online.waiting')}
              </span>
            )}
          </div>
        ))}
        {lobby.config.mode === 'pvp' && me && !room.isHost && (
          <fieldset className="bl-seg" aria-label={t('ui.online.preference')} disabled={connection !== 'online'}>
            {(['alpha', 'beta'] as const).map((team) => (
              <button
                key={team}
                type="button"
                aria-pressed={me.team === team}
                onClick={() => {
                  if (me.team !== team) room.setTeam(team);
                }}
              >
                {t(`ui.online.${team}`)}
              </button>
            ))}
          </fieldset>
        )}
      </div>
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
  const { offline } = room.get();
  const unassigned = !controlsSlot(lobby.config, room.playerId);
  return (
    <>
      <button
        type="button"
        aria-pressed={!!me?.ready}
        disabled={disabled || !me || unassigned || offline.includes(room.playerId)}
        title={unassigned ? t('ui.online.unassigned') : undefined}
        onClick={() => room.setReady(!me?.ready)}
      >
        {me?.ready ? '✓ ' : ''}
        {t('ui.online.ready')}
      </button>
      {room.isHost && (
        <button
          className="bl-start"
          type="button"
          disabled={disabled || !canStart(lobby, offline)}
          onClick={() => room.startMatch()}
        >
          <Glyph name="sword" />
          {t('ui.online.start')}
        </button>
      )}
    </>
  );
}
