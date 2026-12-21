import shots from 'virtual:luprodo-hub-shots';
import { CHECKPOINT_IDS, type CheckpointId } from '@luprodo/game';
import { Glyph, type Translate } from '@luprodo/ui';
import { useEffect, useRef, useState } from 'react';
import { Credits } from './Credits';
import { hubT } from './i18n/hubT';
import { defaultSaveStorage, latestSave, type SaveRecord } from './saves';
import { type AtmospherePreset, DEFAULT_PRESET, DEFAULT_SKIN, type Lang, PRESETS } from './url';
import './hub.css';

export interface HubProps {
  lang: Lang;
  credits: boolean;
  onLang(lang: Lang): void;
  onCredits(open: boolean): void;
  onPlay(preset: AtmospherePreset, cp: CheckpointId, scenario?: string): void;
  onContinue(record: SaveRecord): void;
  onSimulator(): void;
  onCreator(): void;
}

function saveChapterLabel(save: SaveRecord, t: Translate): string {
  const sid = save.scenarioId ?? save.state.scenarioId;
  if (sid === 'stage0-caravan') return t('ui.hub.chapter.caravan');
  return t('ui.hub.chapter.trial');
}

function formatSaveMeta(save: SaveRecord, lang: Lang, t: Translate): string {
  const time = new Date(save.savedAt).toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const chapter = saveChapterLabel(save, t);
  const mode = t(`ui.hub.mode.${save.mode}`);
  const detail =
    save.mode === 'combat' && save.round !== undefined
      ? t('ui.hub.saveMetaCombat', { mode, round: save.round, time })
      : t('ui.hub.saveMeta', { mode, time });
  return `${chapter} · ${detail}`;
}

function preview(preset: AtmospherePreset) {
  const shot = shots.includes(preset) ? preset : DEFAULT_SKIN;
  return shots.includes(shot) ? `/hub/${shot}.jpg` : '/assets/art/panels/panel-prologue-01.webp';
}

export function Hub({ lang, credits, onLang, onCredits, onPlay, onContinue, onSimulator, onCreator }: HubProps) {
  const t = hubT(lang);
  const [cp, setCp] = useState<CheckpointId>('start');
  const [preset, setPreset] = useState<AtmospherePreset>(DEFAULT_PRESET);
  const [save, setSave] = useState<SaveRecord | null>(() => latestSave(defaultSaveStorage()));
  const creditsBtn = useRef<HTMLButtonElement>(null);
  const wasCredits = useRef(credits);

  useEffect(() => {
    const refresh = () => setSave(latestSave(defaultSaveStorage()));
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t('ui.hub.title');
  }, [lang, t]);

  useEffect(() => {
    if (wasCredits.current && !credits) creditsBtn.current?.focus();
    wasCredits.current = credits;
    if (!credits) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCredits(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [credits, onCredits]);

  return (
    <div className={`hub hub--${preset}`} data-hub>
      <nav className="hub-bar">
        <details className="hub-dev">
          <summary>Dev</summary>
          <div>
            <a className="hub-link" href={`?gallery=1&lang=${lang}`}>
              <Glyph name="book" /> {t('ui.hub.gallery')}
            </a>
            <label className="hub-cp">
              {t('ui.hub.startAt')}
              <select value={cp} onChange={(e) => setCp(e.target.value as CheckpointId)} data-cp-select>
                {CHECKPOINT_IDS.map((id) => (
                  <option key={id} value={id}>
                    {t(`ui.hub.cp.${id}`)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => onPlay(preset, cp)}>
              {t(`ui.hub.cp.${cp}`)} →
            </button>
          </div>
        </details>
        <fieldset className="hub-seg" aria-label={t('ui.hub.lang')}>
          {(['ru', 'en'] as const).map((l) => (
            <button type="button" key={l} aria-pressed={l === lang} onClick={() => onLang(l)} data-lang-btn={l}>
              {l.toUpperCase()}
            </button>
          ))}
        </fieldset>
      </nav>
      {credits ? (
        <main className="hub-credits">
          <Credits t={t} onBack={() => onCredits(false)} />
        </main>
      ) : (
        <main className="hub-main">
          <section className="hub-menu" aria-labelledby="hub-title">
            <div className="hub-crest" aria-hidden>
              <Glyph name="d20" />
            </div>
            <h1 id="hub-title">{t('ui.hub.title')}</h1>
            <p className="hub-sub">{t('ui.hub.subtitle')}</p>
            <div className="hub-actions">
              <button type="button" className="hub-btn hub-new" onClick={onSimulator} data-menu-simulator>
                <Glyph name="daggers" /> {t('ui.hub.simulator')}
              </button>
              <small>{t('ui.hub.simHint')}</small>
              <button type="button" className="hub-btn" onClick={onCreator} data-menu-creator>
                <Glyph name="star" /> {t('ui.hub.creator')}
              </button>
              {save && (
                <>
                  <button
                    type="button"
                    className="hub-btn"
                    data-menu-continue
                    aria-describedby="hub-saves"
                    onClick={() => {
                      if (save) onContinue(save);
                    }}
                  >
                    <Glyph name={save ? 'book' : 'lock'} /> {t('ui.hub.continue')}
                  </button>
                  <small id="hub-saves" data-has-save={save ? '1' : '0'}>
                    {save ? formatSaveMeta(save, lang, t) : t('ui.hub.saves')}
                  </small>
                </>
              )}
              <button type="button" className="hub-btn" onClick={() => onPlay(preset, 'start')} data-menu-new>
                <Glyph name="book" /> {t('ui.hub.new')}
              </button>
              <button
                type="button"
                className="hub-btn"
                onClick={() => onPlay('twilight', 'start', 'stage0-caravan')}
                data-menu-caravan
              >
                <Glyph name="daggers" /> {t('ui.hub.caravan')}
              </button>
              <button
                type="button"
                className="hub-btn"
                ref={creditsBtn}
                onClick={() => onCredits(true)}
                data-credits-btn
              >
                <Glyph name="scroll" /> {t('ui.hub.credits')}
              </button>
            </div>
          </section>
          <section className="hub-world" aria-labelledby="hub-atmosphere">
            <img className="hub-shot" src={preview(preset)} alt={t(`ui.hub.${preset}`)} />
            <h2 id="hub-atmosphere">{t('ui.hub.atmosphere')}</h2>
            <div className="hub-picks">
              {PRESETS.map((p) => (
                <button
                  type="button"
                  key={p}
                  data-preset-pick={p}
                  aria-pressed={preset === p}
                  onClick={() => setPreset(p)}
                >
                  <span aria-hidden>{p === 'sakura' ? '☀' : '☾'}</span>
                  {t(`ui.hub.${p}`)}
                </button>
              ))}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
