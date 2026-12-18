/**
 * Страница сравнения трёх стилей-финалистов `/?compare=1`:
 * - `spotlight` (по умолчанию `combat`) — 3 стиля на одной контрольной точке;
 * - `matrix` — полная сетка 3 стиля × 7 точек с закреплённой шапкой;
 * - `ab` — синхронное сравнение двух выбранных стилей рядом + полноэкранное переключение по `Space`.
 *
 * Показывает только реальные JPEG-снимки из `virtual:luprodo-compare-shots` (без рендера трёх WebGL-миров).
 */
import manifest from 'virtual:luprodo-compare-shots';
import { CHECKPOINT_IDS, type CheckpointId } from '@luprodo/game';
import type { SkinId } from '@luprodo/render-core';
import type { Translate } from '@luprodo/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hubT } from './i18n/hubT';
import { SKINS, type SkinEntry, skinEntry } from './skins';
import { type CompareRoute, type GameRoute, SKIN_IDS } from './url';
import './hub.css';
import './compare.css';

export interface CompareProps {
  route: CompareRoute;
  onChange(next: CompareRoute): void;
  onPlay(next: GameRoute): void;
  onExit(): void;
}

interface LightboxState {
  skin: SkinId;
  cp: CheckpointId;
  abFlip: boolean;
}

const DEFAULT_A: SkinId = 's2-stylized-3d';
const DEFAULT_B: SkinId = 's3-manhwa';

function shotUrl(skin: SkinId, cp: CheckpointId): string | null {
  const list = manifest.shots[skin];
  if (!list?.includes(cp)) return null;
  return `${manifest.base}/${skin}/${cp}.jpg`;
}

function stepIndex(index: number, delta: number, length: number): number {
  return (index + delta + length) % length;
}

function ShotFrame(props: {
  entry: SkinEntry;
  cp: CheckpointId;
  t: Translate;
  label: string;
  compact?: boolean;
  onOpen(trigger: HTMLButtonElement): void;
}) {
  const { entry, cp, t, label, compact, onOpen } = props;
  const src = shotUrl(entry.id, cp);
  return (
    <button
      type="button"
      className={`cmp-shot cmp-shot--${entry.short} ${compact ? 'is-compact' : ''} ${src ? '' : 'is-missing'}`}
      data-compare-shot={`${entry.id}:${cp}`}
      aria-label={t('ui.compare.open', { shot: label })}
      onClick={(e) => onOpen(e.currentTarget)}
    >
      {src ? (
        <img src={src} alt={label} loading="lazy" decoding="async" />
      ) : (
        <span className="cmp-shot__missing">{t('ui.compare.missing')}</span>
      )}
    </button>
  );
}

export function Compare(props: CompareProps) {
  const { route, onChange, onPlay, onExit } = props;
  const t = hubT(route.lang);
  const skinA: SkinId = route.a ?? DEFAULT_A;
  const skinB: SkinId = route.b ?? DEFAULT_B;

  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [original, setOriginal] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const openGame = useCallback(
    (skin: SkinId, cp: CheckpointId, ui: boolean) => {
      onPlay({ page: 'game', skin, cp, lang: route.lang, ui, dev: false });
    },
    [onPlay, route.lang],
  );

  const openLightbox = useCallback((skin: SkinId, cp: CheckpointId, abFlip: boolean, trigger: HTMLElement | null) => {
    returnFocus.current = trigger;
    setOriginal(false);
    setLightbox({ skin, cp, abFlip });
  }, []);

  const closeLightbox = useCallback(() => {
    setLightbox(null);
    setOriginal(false);
    const el = returnFocus.current;
    returnFocus.current = null;
    if (el) requestAnimationFrame(() => el.focus());
  }, []);

  useEffect(() => {
    document.documentElement.lang = route.lang;
    document.title = `LUPRODO — ${t('ui.compare.title')}`;
  }, [route.lang, t]);

  const lightboxOpen = lightbox !== null;
  useEffect(() => {
    if (lightboxOpen) closeBtnRef.current?.focus();
  }, [lightboxOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target && (target.tagName === 'SELECT' || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (lightbox) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeLightbox();
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          setLightbox((cur) => {
            if (!cur) return cur;
            if (cur.abFlip) return { ...cur, skin: cur.skin === skinA ? skinB : skinA };
            const idx = SKIN_IDS.indexOf(cur.skin);
            const nextSkin = SKIN_IDS[stepIndex(idx, delta, SKIN_IDS.length)] as SkinId;
            return { ...cur, skin: nextSkin };
          });
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const delta = e.key === 'ArrowDown' ? 1 : -1;
          setLightbox((cur) => {
            if (!cur) return cur;
            const idx = CHECKPOINT_IDS.indexOf(cur.cp);
            const nextCp = CHECKPOINT_IDS[stepIndex(idx, delta, CHECKPOINT_IDS.length)] as CheckpointId;
            return { ...cur, cp: nextCp };
          });
          return;
        }
        if (e.code === 'Space' && lightbox.abFlip) {
          e.preventDefault();
          setLightbox((cur) => (cur ? { ...cur, skin: cur.skin === skinA ? skinB : skinA } : cur));
          return;
        }
        return;
      }

      if (route.mode === 'ab' && e.code === 'Space' && !inField) {
        e.preventDefault();
        openLightbox(skinA, route.cp, true, (document.activeElement as HTMLElement | null) ?? null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, route.mode, route.cp, skinA, skinB, closeLightbox, openLightbox]);

  const setMode = (mode: CompareRoute['mode']) => {
    onChange({
      ...route,
      mode,
      ...(mode === 'ab' ? { a: skinA, b: skinB } : {}),
    });
  };

  const setCp = (cp: CheckpointId) => onChange({ ...route, cp });

  const shotTitle = (entry: SkinEntry, cp: CheckpointId) =>
    t('ui.compare.shot', { name: t(entry.titleKey), scene: t(`ui.hub.cp.${cp}`) });

  const lbEntry = lightbox ? skinEntry(lightbox.skin) : null;
  const lbSrc = lightbox ? shotUrl(lightbox.skin, lightbox.cp) : null;
  const lbHeading = lightbox && lbEntry ? shotTitle(lbEntry, lightbox.cp) : '';

  return (
    <div className="hub cmp" data-compare>
      <header className="hub-bar">
        <div className="hub-brand">
          <h1 className="hub-brand__name">{t('ui.compare.title')}</h1>
          <span className="hub-brand__sub">{t('ui.hub.subtitle')}</span>
        </div>
        <nav className="hub-bar__nav">
          <button type="button" className="hub-btn" onClick={onExit} data-compare-back>
            {t('ui.game.toHub')}
          </button>
          <a className="hub-link" href={`?gallery=1&lang=${route.lang}`}>
            {t('ui.hub.gallery')}
          </a>
          <fieldset className="hub-seg" aria-label={t('ui.hub.lang')}>
            {(['ru', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                className={l === route.lang ? 'is-on' : ''}
                aria-pressed={l === route.lang}
                onClick={() => onChange({ ...route, lang: l })}
                data-lang-btn={l}
              >
                {t(`ui.compare.${l}`)}
              </button>
            ))}
          </fieldset>
        </nav>
      </header>

      <main className="hub-main cmp-main">
        <p className="cmp-note">{t('ui.compare.note')}</p>

        <div className="cmp-toolbar">
          <fieldset className="hub-seg cmp-modes" aria-label={t('ui.compare.mode')}>
            {(['spotlight', 'matrix', 'ab'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={route.mode === m ? 'is-on' : ''}
                aria-pressed={route.mode === m}
                onClick={() => setMode(m)}
                data-compare-mode={m}
              >
                {t(`ui.compare.${m}`)}
              </button>
            ))}
          </fieldset>

          {route.mode !== 'matrix' ? (
            <div className="cmp-cps" role="tablist" aria-label={t('ui.dev.cp')}>
              {CHECKPOINT_IDS.map((cp) => (
                <button
                  key={cp}
                  type="button"
                  role="tab"
                  aria-selected={route.cp === cp}
                  className={`hub-btn cmp-cp-btn ${route.cp === cp ? 'is-on' : ''}`}
                  onClick={() => setCp(cp)}
                  data-compare-cp={cp}
                >
                  {t(`ui.hub.cp.${cp}`)}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {route.mode === 'spotlight' ? (
          <section className="cmp-spotlight" aria-label={t(`ui.hub.cp.${route.cp}`)}>
            {SKINS.map((entry) => {
              const label = shotTitle(entry, route.cp);
              return (
                <article key={entry.id} className="cmp-card" data-compare-card={entry.id}>
                  <ShotFrame
                    entry={entry}
                    cp={route.cp}
                    t={t}
                    label={label}
                    onOpen={(btn) => openLightbox(entry.id, route.cp, false, btn)}
                  />
                  <div className="cmp-card__body">
                    <div className="cmp-card__head">
                      <span className="cmp-badge">{entry.short.toUpperCase()}</span>
                      <h2 className="cmp-card__title">{t(entry.titleKey)}</h2>
                    </div>
                    <p className="cmp-card__tag">{t(entry.taglineKey)}</p>
                    <div className="cmp-card__actions">
                      <button
                        type="button"
                        className="hub-btn hub-btn--play"
                        onClick={() => openGame(entry.id, route.cp, true)}
                        data-compare-play={entry.id}
                      >
                        {t('ui.compare.play')}
                      </button>
                      <button
                        type="button"
                        className="hub-btn"
                        onClick={() => openGame(entry.id, route.cp, false)}
                        data-compare-nohud={entry.id}
                      >
                        {t('ui.compare.noHud')}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        ) : null}

        {route.mode === 'matrix' ? (
          <section className="cmp-matrix-wrap" aria-label={t('ui.compare.matrix')}>
            <div className="cmp-matrix">
              <div className="cmp-matrix__corner" aria-hidden />
              {SKINS.map((entry) => (
                <div key={entry.id} className="cmp-matrix__colhead">
                  <div className="cmp-matrix__skin">
                    <span className="cmp-badge">{entry.short.toUpperCase()}</span>
                    <strong>{t(entry.titleKey)}</strong>
                  </div>
                  <button
                    type="button"
                    className="hub-btn cmp-matrix__play"
                    onClick={() => openGame(entry.id, route.cp, true)}
                  >
                    {t('ui.hub.play')}
                  </button>
                </div>
              ))}

              {CHECKPOINT_IDS.map((cp) => (
                <div key={cp} className="cmp-matrix__row">
                  <div className="cmp-matrix__rowhead">
                    <span>{t(`ui.hub.cp.${cp}`)}</span>
                  </div>
                  {SKINS.map((entry) => (
                    <div key={`${entry.id}:${cp}`} className="cmp-matrix__cell">
                      <ShotFrame
                        entry={entry}
                        cp={cp}
                        t={t}
                        label={shotTitle(entry, cp)}
                        compact
                        onOpen={(btn) => openLightbox(entry.id, cp, false, btn)}
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {route.mode === 'ab' ? (
          <section className="cmp-ab" aria-label={t('ui.compare.ab')}>
            <div className="cmp-ab__bar">
              <label className="hub-cp">
                <span>{t('ui.compare.a')}</span>
                <select
                  value={skinA}
                  onChange={(e) => onChange({ ...route, a: e.target.value as SkinId, b: skinB })}
                  data-compare-select="a"
                >
                  {SKINS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.short.toUpperCase()} · {t(s.titleKey)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="hub-cp">
                <span>{t('ui.compare.b')}</span>
                <select
                  value={skinB}
                  onChange={(e) => onChange({ ...route, a: skinA, b: e.target.value as SkinId })}
                  data-compare-select="b"
                >
                  {SKINS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.short.toUpperCase()} · {t(s.titleKey)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="hub-btn hub-btn--play"
                onClick={(e) => openLightbox(skinA, route.cp, true, e.currentTarget)}
                data-compare-flip
              >
                {t('ui.compare.openFlip')}
              </button>
            </div>

            <div className="cmp-ab__grid">
              {[
                { key: 'a', entry: skinEntry(skinA) },
                { key: 'b', entry: skinEntry(skinB) },
              ].map(({ key, entry }) => {
                const label = shotTitle(entry, route.cp);
                return (
                  <article key={`${key}:${entry.id}`} className="cmp-card cmp-card--ab">
                    <ShotFrame
                      entry={entry}
                      cp={route.cp}
                      t={t}
                      label={label}
                      onOpen={(btn) => openLightbox(entry.id, route.cp, true, btn)}
                    />
                    <div className="cmp-card__body">
                      <div className="cmp-card__head">
                        <span className="cmp-badge">{entry.short.toUpperCase()}</span>
                        <h2 className="cmp-card__title">{t(entry.titleKey)}</h2>
                      </div>
                      <p className="cmp-card__tag">{t(entry.taglineKey)}</p>
                      <div className="cmp-card__actions">
                        <button
                          type="button"
                          className="hub-btn hub-btn--play"
                          onClick={() => openGame(entry.id, route.cp, true)}
                        >
                          {t('ui.compare.play')}
                        </button>
                        <button type="button" className="hub-btn" onClick={() => openGame(entry.id, route.cp, false)}>
                          {t('ui.compare.noHud')}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}
      </main>

      {lightbox && lbEntry ? (
        <div className="cmp-lb-backdrop">
          <button
            type="button"
            className="cmp-lb-scrim"
            aria-label={t('ui.compare.close')}
            tabIndex={-1}
            onClick={closeLightbox}
          />
          <div className="cmp-lb" role="dialog" aria-modal="true" aria-labelledby="cmp-lb-title">
            <header className="cmp-lb__bar">
              <div className="cmp-lb__titlewrap">
                <span className="cmp-badge">{lbEntry.short.toUpperCase()}</span>
                <h2 id="cmp-lb-title" className="cmp-lb__title">
                  {lbHeading}
                </h2>
                <span className="cmp-lb__hint">{t('ui.compare.keys')}</span>
              </div>
              <div className="cmp-lb__actions">
                {lightbox.abFlip ? (
                  <button
                    type="button"
                    className="hub-btn"
                    onClick={() =>
                      setLightbox((cur) => (cur ? { ...cur, skin: cur.skin === skinA ? skinB : skinA } : cur))
                    }
                  >
                    {t('ui.compare.flip')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`hub-btn ${original ? 'is-on' : ''}`}
                  aria-pressed={original}
                  onClick={() => setOriginal((v) => !v)}
                >
                  {t('ui.compare.original')}
                </button>
                <button
                  type="button"
                  className="hub-btn hub-btn--play"
                  onClick={() => openGame(lightbox.skin, lightbox.cp, true)}
                >
                  {t('ui.compare.play')}
                </button>
                <button type="button" className="hub-btn" onClick={() => openGame(lightbox.skin, lightbox.cp, false)}>
                  {t('ui.compare.noHud')}
                </button>
                <button type="button" ref={closeBtnRef} className="hub-btn" onClick={closeLightbox}>
                  {t('ui.compare.close')}
                </button>
              </div>
            </header>

            <div className={`cmp-lb__stage cmp-lb__stage--${lbEntry.short} ${original ? 'is-original' : ''}`}>
              {lbSrc ? (
                <img src={lbSrc} alt={lbHeading} />
              ) : (
                <div className="cmp-lb__missing">{t('ui.compare.missing')}</div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
