/**
 * Экран итогов сцены: заголовок, опыт с отметкой следующего уровня, итоги боя, добыча (тултипы), пометки
 * экзаменатора, карточки повышения уровня → превью повышения.
 */
import type { ItemVM } from '@luprodo/game';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { useArt } from '../art';
import { ArtIcon, PortraitImg } from '../components/Art';
import { Btn, SectionTitle } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';
import { DecisiveBonus } from './DecisiveBonus';
import { BellScore } from './InitiativeBar';
import { ForkButton } from './TurnForkPanel';

/** Пауза после завершения подачи, живых движений и аниме-врезки перед показом экрана итогов. */
export const END_SCREEN_BREATHER_MS = 800;
/** Жёсткий верхний предел ожидания при живом переходе в `ended`, чтобы экран итогов никогда не зависал. */
export const END_SCREEN_MAX_WAIT_MS = 2600;

function Loot(props: { item: ItemVM }) {
  const t = useT();
  const it = props.item;
  const tip = useTip(it.tooltip);
  return (
    <span
      className={`lp-item rarity-${it.rarity}`}
      style={{ '--rarity': `var(--rarity-${it.rarity})` } as CSSProperties}
      {...tip}
    >
      <ArtIcon icon={it.icon} kind={it.kind} label={t(it.name)} />
    </span>
  );
}

/**
 * Задержка показа `<EndScreen>` только при живом переходе в `mode === 'ended'` (не при старте сразу в `ended`,
 * как `?cp=end`): ждёт опустошения `presentation`, завершения `live`-перемещений и окончания аниме-врезки,
 * затем держит короткую паузу `END_SCREEN_BREATHER_MS` (жёстко ограничено `END_SCREEN_MAX_WAIT_MS`).
 */
export function useEndScreenReady(ended: boolean): boolean {
  const { session, cutInDirector } = useUi();
  const [ready, setReady] = useState(() => session.getState().mode === 'ended');
  const prevSessionRef = useRef(session);

  useEffect(() => {
    const sessionChanged = prevSessionRef.current !== session;
    prevSessionRef.current = session;
    if (!ended) {
      setReady(false);
      return;
    }
    if (sessionChanged) {
      setReady(session.getState().mode === 'ended');
      return;
    }
    if (ready) return;

    let done = false;
    let breather: ReturnType<typeof setTimeout> | undefined;
    const clearBreather = () => {
      if (breather !== undefined) {
        clearTimeout(breather);
        breather = undefined;
      }
    };
    const reveal = () => {
      if (done) return;
      done = true;
      clearBreather();
      clearTimeout(cap);
      setReady(true);
    };
    const isDrained = () => session.presentation.isIdle() && !session.live.isMoving() && !cutInDirector?.get();
    const check = () => {
      if (done) return;
      if (isDrained()) {
        if (breather === undefined) breather = setTimeout(reveal, END_SCREEN_BREATHER_MS);
      } else {
        clearBreather();
      }
    };

    const cap = setTimeout(reveal, END_SCREEN_MAX_WAIT_MS);
    const offPres = session.presentation.subscribe(check);
    const offLive = session.live.onArrive(check);
    const offCutIn = cutInDirector?.subscribe(check);
    check();

    return () => {
      done = true;
      clearBreather();
      clearTimeout(cap);
      offPres();
      offLive();
      offCutIn?.();
    };
  }, [ended, ready, session, cutInDirector]);

  return ended && ready;
}

interface EndScreenProps extends SlotProps {
  resume?: { label: string; onClick(): void };
  rematchLabel?: string;
  replay?: ReactNode;
  children?: ReactNode;
}

export function EndScreen({ resume, rematchLabel, replay, children }: EndScreenProps) {
  const { session, setWindows, hub } = useUi();
  const ended = useSessionValue((_, s) => s.getState().mode === 'ended');
  const ready = useEndScreenReady(ended);
  const dismissed = useUiState((s) => !!s.windows.endScreenDismissed);
  const t = useT();
  const art = useArt();
  const e = useSessionValue((vm) => vm.endScreen());
  if (!e || !ready || dismissed) return null;
  const { decisiveHighlights, partialStatsAfterLoad } = e;
  const load =
    resume ??
    (hub.onQuickLoad && hub.canQuickLoad !== false
      ? { onClick: hub.onQuickLoad, label: t('ui.endScreen.loadSave') }
      : undefined);
  const before = e.xp.total - e.xp.gained;
  const max = Math.max(e.xp.nextLevelAt, e.xp.total);
  const bg = art.panel('panel-prologue-04');
  return (
    <div className="lp-end" style={bg ? ({ '--end-art': `url("${bg}")` } as CSSProperties) : undefined}>
      <section className="lp-end__sheet lp-frame">
        <header className="lp-end__head">
          <Glyph name="d20" className="lp-end__seal" />
          <h1 className="lp-title lp-end__title">{t(e.outcome === 'draw' ? 'ui.log.combatEnded.draw' : e.title)}</h1>
        </header>
        {e.bell && <BellScore bell={e.bell} />}
        {!hub.battle && (
          <div className="lp-end__xp">
            <div className="lp-end__xplabel">
              <span>{t('ui.endScreen.xp')}</span>
              <b className="lp-num">{t('ui.endScreen.gained', { n: e.xp.gained })}</b>
              <span className="lp-num">{t('ui.endScreen.total', { total: e.xp.total, next: e.xp.nextLevelAt })}</span>
            </div>
            <div
              className="lp-xp lp-end__xpbar"
              style={
                {
                  '--xp-before': `${(before / max) * 100}%`,
                  '--xp-pct': `${(e.xp.total / max) * 100}%`,
                  '--xp-mark': `${(e.xp.nextLevelAt / max) * 100}%`,
                } as CSSProperties
              }
            >
              <span className="lp-xp__bar">
                <span className="lp-xp__gain" />
                <span className="lp-xp__fill" />
                <span className="lp-xp__mark" />
              </span>
            </div>
          </div>
        )}
        <div className="lp-end__cols" style={hub.battle ? { gridTemplateColumns: '1fr' } : undefined}>
          <div>
            <SectionTitle>{t('ui.endScreen.stats')}</SectionTitle>
            <dl className="lp-end__stats">
              {e.stats.map((s) => (
                <div key={'key' in s.label ? s.label.key : s.label.text}>
                  <dt>{t(s.label)}</dt>
                  <dd className="lp-num">{s.value}</dd>
                </div>
              ))}
            </dl>
            {partialStatsAfterLoad && <small className="lp-end__partial">{t('ui.endScreen.partial')}</small>}
          </div>
          {!hub.battle && (
            <div>
              <SectionTitle>{t('ui.endScreen.loot')}</SectionTitle>
              <div className="lp-end__loot">
                {e.loot.map((it) => (
                  <Loot key={it.id} item={it} />
                ))}
              </div>
              {e.notes.length > 0 ? (
                <>
                  <SectionTitle>{t('ui.endScreen.notes')}</SectionTitle>
                  <ul className="lp-end__notes">
                    {e.notes.map((n, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: пометки статичны
                      <li key={i}>{t(n)}</li>
                    ))}
                  </ul>
                </>
              ) : null}
            </div>
          )}
        </div>
        {decisiveHighlights?.length ? (
          <section className="lp-end__decisive">
            <SectionTitle>{t('ui.endScreen.decisive')}</SectionTitle>
            {decisiveHighlights.slice(0, 3).map(({ rollId, actorName, summary }) => (
              <div key={rollId}>
                <strong>{t(actorName)}</strong>
                <DecisiveBonus summary={summary} />
              </div>
            ))}
          </section>
        ) : null}
        {!hub.battle && e.levelUps.length > 0 ? (
          <>
            <SectionTitle>{t('ui.endScreen.levelUps')}</SectionTitle>
            <div className="lp-end__levelups">
              {e.levelUps.map((l) => (
                <div key={l.who} className="lp-end__lu">
                  <span className="lp-end__luportrait lp-portrait-frame">
                    <PortraitImg portrait={l.portrait} name={t(l.name)} />
                    <span className="lp-end__lustar">
                      <Glyph name="star" />
                    </span>
                  </span>
                  <span className="lp-end__luname">{t(l.name)}</span>
                  <span className="lp-end__lulevel">{t('ui.endScreen.toLevel', { level: l.level })}</span>
                  <Btn variant="primary" onClick={() => setWindows((w) => ({ ...w, levelUp: l.who }))}>
                    {t('ui.endScreen.levelUp')}
                  </Btn>
                </div>
              ))}
            </div>
          </>
        ) : null}
        {children}
        <footer className="lp-end__foot">
          {hub.battle && (
            <>
              <ForkButton />
              {replay}
              {hub.battle.rematch ? (
                <Btn variant="primary" onClick={hub.battle.rematch} disabled={!!hub.battle.rematchBlocked}>
                  {rematchLabel ?? t('ui.endScreen.rematch')}
                  {hub.battle.rematchBlocked && ` · ${hub.battle.rematchBlocked}`}
                </Btn>
              ) : null}
              <Btn {...(!hub.battle.rematch ? { variant: 'primary' as const } : {})} onClick={hub.battle.lobby}>
                {t(hub.battle.returnTo ? `ui.endScreen.${hub.battle.returnTo}` : 'ui.endScreen.lobby')}
              </Btn>
            </>
          )}
          {!hub.battle && ended && load ? (
            <Btn variant="primary" onClick={load.onClick}>
              {load.label}
            </Btn>
          ) : null}
          {!hub.battle && ended && hub.onNewGame ? (
            <Btn
              {...(!load ? { variant: 'primary' as const } : {})}
              onClick={() => hub.onNewGame?.(session.getState().houseRules)}
            >
              {t('ui.endScreen.restartChapter')}
            </Btn>
          ) : null}
          {(ended || hub.battle) && hub.onMainMenu ? (
            <Btn variant="ghost" onClick={hub.onMainMenu}>
              {t('ui.endScreen.menu')}
            </Btn>
          ) : (
            <Btn variant="ghost" onClick={() => setWindows((w) => ({ ...w, endScreenDismissed: true }))}>
              {t('ui.endScreen.continue')}
            </Btn>
          )}
        </footer>
      </section>
    </div>
  );
}
