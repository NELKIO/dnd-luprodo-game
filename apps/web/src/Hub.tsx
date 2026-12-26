import shots from 'virtual:luprodo-hub-shots';
import type { CheckpointId } from '@luprodo/game';
import { Glyph } from '@luprodo/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { assetUrl } from './baseUrl';
import { Credits } from './Credits';
import { CHRONICLE_KEY, readReceipt, trialScenario } from './chronicle';
import { hubT } from './i18n/hubT';
import { wt } from './i18n/waveFeaturesLoc';
import { formatSaveMeta, SaveSlotsModal, saveChapterLabel } from './SaveSlotsModal';
import { defaultSaveStorage, getSaveStorageStatus, latestSave, SAVE_INDEX_KEY, type SaveRecord } from './saves';
import { type AtmospherePreset, DEFAULT_SKIN, type Lang, PRESETS, systemHubPreset } from './url';
import './hub.css';

export { formatSaveMeta, saveChapterLabel };

export interface HubProps {
  lang: Lang;
  credits: boolean;
  preset?: AtmospherePreset;
  onPresetChange?(preset: AtmospherePreset): void;
  onLang(lang: Lang): void;
  onCredits(open: boolean): void;
  onPlay(preset: AtmospherePreset, cp: CheckpointId, scenario?: string): void;
  onContinue(record: SaveRecord): void;
  onSimulator(): void;
  onCreator(): void;
}

function preview(preset: AtmospherePreset) {
  const shot = shots.includes(preset) ? preset : DEFAULT_SKIN;
  return shots.includes(shot) ? assetUrl(`hub/${shot}.jpg`) : assetUrl('assets/art/panels/panel-prologue-01.webp');
}

export function Hub({
  lang,
  credits,
  preset: controlledPreset,
  onPresetChange,
  onLang,
  onCredits,
  onPlay,
  onContinue,
  onSimulator,
  onCreator,
}: HubProps) {
  const t = hubT(lang);
  const [localPreset, setLocalPreset] = useState<AtmospherePreset>(() => systemHubPreset());
  const preset = controlledPreset ?? localPreset;
  const setPreset = (next: AtmospherePreset) => {
    if (controlledPreset === undefined) setLocalPreset(next);
    onPresetChange?.(next);
  };
  const [save, setSave] = useState<SaveRecord | null>(() => latestSave(defaultSaveStorage()));
  const [savesOpen, setSavesOpen] = useState(false);
  const [receipt, setReceipt] = useState(() => readReceipt());
  const [remember, setRemember] = useState(false);
  const [temporary, setTemporary] = useState(() => getSaveStorageStatus().storage === 'memory');
  const creditsBtn = useRef<HTMLButtonElement>(null);
  const wasCredits = useRef(credits);

  const refreshSave = useCallback(() => {
    const storage = defaultSaveStorage();
    setSave(latestSave(storage));
    setTemporary(getSaveStorageStatus(storage).storage === 'memory');
    const next = readReceipt(storage);
    setReceipt(next);
    if (!next) setRemember(false);
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === SAVE_INDEX_KEY || event.key === CHRONICLE_KEY) refreshSave();
    };
    refreshSave();
    window.addEventListener('focus', refreshSave);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', refreshSave);
      window.removeEventListener('storage', onStorage);
    };
  }, [refreshSave]);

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
              <a className="hub-btn" href={`?page=dm&lang=${lang}`} target="_blank" rel="noopener" data-menu-dm>
                <Glyph name="book" /> {t('ui.dm.title')}
              </a>
              {save && (
                <div className="hub-save-group">
                  <div className="hub-save-row">
                    <button
                      type="button"
                      className="hub-btn hub-btn--continue"
                      data-menu-continue
                      aria-describedby="hub-saves"
                      onClick={() => onContinue(save)}
                    >
                      <Glyph name="book" /> {t('ui.hub.continue')}
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn--slots"
                      data-menu-saves
                      onClick={() => setSavesOpen(true)}
                    >
                      <Glyph name="scroll" /> {t('ui.hub.slots')}
                    </button>
                  </div>
                  <small id="hub-saves" data-has-save="1">
                    {formatSaveMeta(save, lang, t)}
                    {temporary && ` · ${wt(lang, 'temporary')}`}
                  </small>
                </div>
              )}

              <section className="hub-trials" aria-labelledby="hub-trials-label">
                <div id="hub-trials-label" className="hub-section-label">
                  {t('ui.hub.trialsSection')}
                </div>
                <button
                  type="button"
                  className="hub-btn hub-btn--chapter"
                  onClick={() => onPlay('twilight', 'start', 'stage0-tournament')}
                  data-menu-tournament
                >
                  <Glyph name="crown" /> {t('ui.hub.tournament')}
                </button>
                <button
                  type="button"
                  className="hub-btn hub-btn--chapter"
                  onClick={() => onPlay('twilight', 'start', 'stage0-caravan')}
                  data-menu-caravan
                >
                  <Glyph name="daggers" /> {t('ui.hub.caravan')}
                </button>
                <button
                  type="button"
                  className="hub-btn hub-btn--chapter"
                  onClick={() => onPlay('sakura', 'start', trialScenario(remember ? receipt : null))}
                  data-menu-trial
                  data-menu-new
                >
                  <Glyph name="book" /> {t('ui.hub.new')}
                </button>
                {receipt && (
                  <label style={{ cursor: 'pointer', color: 'var(--hub-dim)', fontSize: 13, paddingBlock: 5 }}>
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                      data-remember-caravan
                    />{' '}
                    {wt(lang, 'remember')}
                    {temporary && ` · ${wt(lang, 'temporary')}`}
                  </label>
                )}
              </section>

              <div className="hub-util-row">
                {!save && (
                  <button type="button" className="hub-util-btn" data-menu-saves onClick={() => setSavesOpen(true)}>
                    <Glyph name="scroll" /> {t('ui.hub.savesBtn')}
                  </button>
                )}
                <button
                  type="button"
                  className="hub-util-btn"
                  ref={creditsBtn}
                  onClick={() => onCredits(true)}
                  data-credits-btn
                >
                  <Glyph name="scroll" /> {t('ui.hub.credits')}
                </button>
              </div>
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
      {savesOpen ? (
        <SaveSlotsModal
          lang={lang}
          mode="load"
          onClose={() => setSavesOpen(false)}
          onLoad={(record) => {
            setSavesOpen(false);
            onContinue(record);
          }}
          onChanged={refreshSave}
        />
      ) : null}
    </div>
  );
}
