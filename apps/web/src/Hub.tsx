import shots from 'virtual:luprodo-hub-shots';
import { type CheckpointId, ECHO_EPISODES } from '@luprodo/game';
import { Glyph } from '@luprodo/ui';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getAudioSettings, setAudioSettings, subscribeAudioSettings } from './audio/audioSettings';
import { assetUrl } from './baseUrl';
import { Credits } from './Credits';
import { CHRONICLE_KEY, readReceipt, trialScenario } from './chronicle';
import { lessons } from './exams/examCatalog';
import { EXAM_KEY, readProgress } from './exams/progress';
import { examsLoc } from './i18n/examsLoc';
import { hubT } from './i18n/hubT';
import { wt } from './i18n/waveFeaturesLoc';
import { formatSaveMeta, SaveSlotsModal, saveChapterLabel } from './SaveSlotsModal';
import { defaultSaveStorage, getSaveStorageStatus, latestSave, SAVE_INDEX_KEY, type SaveRecord } from './saves';
import {
  type AtmospherePreset,
  DEFAULT_SKIN,
  defaultPresetForScenario,
  type Lang,
  PRESETS,
  systemHubPreset,
} from './url';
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
  onTower?(): void;
  onExams?(): void;
  onMapEditor?(): void;
  onCreator(): void;
}

function preview(preset: AtmospherePreset) {
  const shot = shots.includes(preset) ? preset : DEFAULT_SKIN;
  return shots.includes(shot) ? assetUrl(`hub/${shot}.jpg`) : assetUrl('assets/art/panels/panel-prologue-01.webp');
}

function HubAudio({ lang }: { lang: Lang }) {
  const t = hubT(lang);
  const audio = useSyncExternalStore(subscribeAudioSettings, getAudioSettings, getAudioSettings);
  return (
    <section className="hub-audio" aria-labelledby="hub-volume">
      <div className="hub-audio-head">
        <h2 id="hub-volume">{t('ui.settings.volume')}</h2>
        <label>
          <input
            type="checkbox"
            data-hub-mute
            checked={audio.muted}
            onChange={(e) => setAudioSettings({ muted: e.currentTarget.checked })}
          />
          {t('ui.hub.mute')}
        </label>
      </div>
      {(['master', 'music', 'sfx'] as const).map((channel) => (
        <label key={channel} className="hub-level">
          {t(`ui.settings.volume.${channel}`)}
          <input
            type="range"
            data-hub-volume={channel}
            min={0}
            max={1}
            step={0.01}
            value={audio[channel]}
            aria-valuetext={t.pct(audio[channel])}
            onChange={(e) => setAudioSettings({ [channel]: e.currentTarget.valueAsNumber })}
          />
          <span aria-hidden>{t.pct(audio[channel])}</span>
        </label>
      ))}
    </section>
  );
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
  onTower,
  onExams,
  onMapEditor,
  onCreator,
}: HubProps) {
  const t = hubT(lang);
  const exams = examsLoc(lang);
  const [completed, setCompleted] = useState(() => Object.keys(readProgress()).length);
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
    setCompleted(Object.keys(readProgress()).length);
    const storage = defaultSaveStorage();
    setSave(latestSave(storage));
    setTemporary(getSaveStorageStatus(storage).storage === 'memory');
    const next = readReceipt(storage);
    setReceipt(next);
    if (!next) setRemember(false);
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === SAVE_INDEX_KEY || event.key === CHRONICLE_KEY || event.key === EXAM_KEY)
        refreshSave();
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
              <nav className="hub-destinations" aria-label={exams.tools}>
                {onTower && (
                  <button type="button" className="hub-btn" onClick={onTower} data-menu-tower>
                    <Glyph name="crown" /> {t('ui.hub.tower')}
                  </button>
                )}
                {onExams && (
                  <button type="button" className="hub-btn" onClick={onExams} data-menu-exams>
                    <Glyph name="scroll" /> {exams.title}
                    <span className="hub-progress">{`${completed}/${lessons.length}`}</span>
                  </button>
                )}
                {onMapEditor && (
                  <button type="button" className="hub-btn" onClick={onMapEditor} data-menu-map-editor>
                    <Glyph name="palette" /> {t('ui.hub.mapEditor')}
                  </button>
                )}
                <a className="hub-btn" href={`?page=dm&lang=${lang}`} target="_blank" rel="noopener" data-menu-dm>
                  <Glyph name="book" /> {t('ui.dm.title')}
                </a>
              </nav>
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
                <section style={{ display: 'grid', gap: 6 }} aria-labelledby="hub-echo-label">
                  <button
                    type="button"
                    className="hub-btn hub-btn--chapter"
                    data-menu-echo
                    onClick={() => onPlay('twilight', 'start', ECHO_EPISODES[0])}
                  >
                    <Glyph name="scroll" />
                    <span id="hub-echo-label">{t('ui.hub.echo')}</span>
                  </button>
                  <small>{t('ui.hub.echoHint')}</small>
                  <details>
                    <summary style={{ cursor: 'pointer', color: 'var(--hub-dim)', fontSize: 13 }}>
                      {t('ui.hub.echoPractice')}
                    </summary>
                    {ECHO_EPISODES.slice(1).map((id) => (
                      <button
                        key={id}
                        type="button"
                        className="hub-btn hub-btn--chapter"
                        onClick={() => onPlay(defaultPresetForScenario(id), 'start', id)}
                      >
                        {t(`ui.hub.chapter.${id}`)}
                      </button>
                    ))}
                  </details>
                </section>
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
          <div className="hub-world">
            <img className="hub-shot" src={preview(preset)} alt={t(`ui.hub.${preset}`)} />
            <h2 id="hub-atmosphere">{t('ui.hub.atmosphere')}</h2>
            <fieldset className="hub-picks" aria-labelledby="hub-atmosphere">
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
            </fieldset>
            <HubAudio lang={lang} />
          </div>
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
