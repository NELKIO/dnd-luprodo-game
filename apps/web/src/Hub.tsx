/**
 * Хаб стилей — точка входа владельца: пять карточек (название, одна фраза, превью), «Играть», с какой контрольной
 * точки начать, язык RU/EN, «Авторы / Credits» и ссылка на галерею UI. Статус карточки («готов» / «заглушка») —
 * по тому, экспортирует ли пакет скина `SkinModule` (`probeSkin`, без создания рендера).
 */

import shots from 'virtual:luprodo-hub-shots';
import { CHECKPOINT_IDS, type CheckpointId } from '@luprodo/game';
import type { SkinId } from '@luprodo/render-core';
import type { Translate } from '@luprodo/ui';
import { useEffect, useRef, useState } from 'react';
import { Credits } from './Credits';
import { hubT } from './i18n/hubT';
import { type FallbackReason, probeSkin, SKINS, type SkinEntry } from './skins';
import type { Lang } from './url';
import './hub.css';

export interface HubProps {
  lang: Lang;
  credits: boolean;
  onLang(lang: Lang): void;
  onCredits(open: boolean): void;
  onCompare(): void;
  onPlay(skin: SkinId, cp: CheckpointId): void;
}

type Status = 'loading' | 'ready' | 'error' | FallbackReason;

/** Хаб обслуживается от корня (как `assetsBase: '/assets'` в игре). */
const BASE = '/';

function Card(props: { entry: SkinEntry; t: Translate; status: Status; onPlay(): void }) {
  const { entry, t, status } = props;
  const title = t(entry.titleKey);
  const hasShot = shots.includes(entry.id);
  const src = BASE + (hasShot ? entry.preview.shot : entry.preview.art);
  const fallback = status === 'missing' || status === 'loadError' || status === 'initError';
  return (
    <article className={`hub-card hub-card--${entry.short}`} data-skin-card={entry.id}>
      <div className={`hub-card__shot ${hasShot ? 'is-shot' : ''}`}>
        <img src={src} alt={t('ui.hub.preview', { name: title })} loading="lazy" />
        <span className="hub-card__num">{entry.short.toUpperCase()}</span>
      </div>
      <div className="hub-card__body">
        <h2 className="hub-card__title">{title}</h2>
        <p className="hub-card__tagline">{t(entry.taglineKey)}</p>
        <div className="hub-card__foot">
          <span
            className={`hub-card__status is-${fallback ? 'fallback' : status}`}
            title={fallback ? t('ui.hub.status.fallbackHint') : undefined}
            data-status={status}
          >
            {t(`ui.hub.status.${fallback ? 'fallback' : status}`)}
          </span>
          <button
            type="button"
            className="hub-btn hub-btn--play"
            onClick={props.onPlay}
            aria-label={t('ui.hub.playNamed', { name: title })}
            data-play-skin={entry.id}
          >
            {t('ui.hub.play')}
          </button>
        </div>
      </div>
    </article>
  );
}

export function Hub(props: HubProps) {
  const t = hubT(props.lang);
  const [cp, setCp] = useState<CheckpointId>('start');
  const [status, setStatus] = useState<Record<string, Status>>({});
  const creditsBtn = useRef<HTMLButtonElement>(null);
  const wasCredits = useRef(props.credits);
  const onCredits = useRef(props.onCredits);
  onCredits.current = props.onCredits;

  useEffect(() => {
    document.documentElement.lang = props.lang;
    document.title = `LUPRODO — ${t('ui.hub.subtitle')}`;
  }, [props.lang, t]);

  // «Авторы» закрылись — фокус обратно на кнопку; Esc закрывает экран «Авторы».
  useEffect(() => {
    if (wasCredits.current && !props.credits) creditsBtn.current?.focus();
    wasCredits.current = props.credits;
    if (!props.credits) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCredits.current(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.credits]);

  useEffect(() => {
    let live = true;
    for (const s of SKINS)
      void probeSkin(s.id).then((st) => {
        if (live) setStatus((m) => ({ ...m, [s.id]: st }));
      });
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="hub" data-hub>
      <header className="hub-bar">
        <div className="hub-brand">
          <h1 className="hub-brand__name">{t('ui.hub.title')}</h1>
          <span className="hub-brand__sub">{t('ui.hub.subtitle')}</span>
        </div>
        <nav className="hub-bar__nav">
          <button type="button" className="hub-btn hub-btn--play" onClick={props.onCompare} data-compare-btn>
            {t('ui.hub.compare')}
          </button>
          <a className="hub-link" href={`?gallery=1&lang=${props.lang}`}>
            {t('ui.hub.gallery')}
          </a>
          <button
            type="button"
            ref={creditsBtn}
            className={`hub-btn ${props.credits ? 'is-on' : ''}`}
            aria-pressed={props.credits}
            onClick={() => props.onCredits(!props.credits)}
            data-credits-btn
          >
            {t('ui.hub.credits')}
          </button>
          <fieldset className="hub-seg" aria-label={t('ui.hub.lang')}>
            {(['ru', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                className={l === props.lang ? 'is-on' : ''}
                aria-pressed={l === props.lang}
                onClick={() => props.onLang(l)}
                data-lang-btn={l}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </fieldset>
        </nav>
      </header>

      {props.credits ? (
        <main className="hub-main">
          <Credits t={t} onBack={() => props.onCredits(false)} />
        </main>
      ) : (
        <main className="hub-main">
          <div className="hub-intro">
            <p className="hub-lead">{t('ui.hub.lead')}</p>
            <label className="hub-cp">
              <span>{t('ui.hub.startAt')}</span>
              <select value={cp} onChange={(e) => setCp(e.target.value as CheckpointId)} data-cp-select>
                {CHECKPOINT_IDS.map((id) => (
                  <option key={id} value={id}>
                    {t(`ui.hub.cp.${id}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="hub-grid">
            {SKINS.map((s) => (
              <Card
                key={s.id}
                entry={s}
                t={t}
                status={status[s.id] ?? 'loading'}
                onPlay={() => props.onPlay(s.id, cp)}
              />
            ))}
          </div>
        </main>
      )}
    </div>
  );
}
