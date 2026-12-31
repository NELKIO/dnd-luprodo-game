import shots from 'virtual:luprodo-hub-shots';
import { type CheckpointId, ECHO_EPISODES } from '@luprodo/game';
import { Glyph, VisualStylePicker } from '@luprodo/ui';
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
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

type Panel = 'quick' | 'campaign' | 'tools';
interface HubView {
  panel: Panel;
  audio: boolean;
}

// Sound is a layer over the current selection, not another destination.
export function hubNavigation(view: HubView, action: Panel | 'audio' | 'dismissAudio' | 'escape'): HubView {
  if (action === 'audio') return { ...view, audio: !view.audio };
  if (action === 'dismissAudio' || (action === 'escape' && view.audio)) return { ...view, audio: false };
  return { panel: action === 'escape' || action === view.panel ? 'quick' : action, audio: false };
}

function HubAudio({ lang, open, toggle }: { lang: Lang; open: boolean; toggle(): void }) {
  const t = hubT(lang);
  const audio = useSyncExternalStore(subscribeAudioSettings, getAudioSettings, getAudioSettings);
  const muted = audio.muted || audio.master === 0;
  return (
    <div className="hub-sound">
      <button
        type="button"
        data-hub-audio
        aria-controls="hub-audio"
        aria-expanded={open}
        aria-label={t('ui.settings.volume')}
        title={t('ui.settings.volume')}
        onClick={toggle}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="21"
          height="21"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 9h4l5-4v14l-5-4H3z" />
          <path d={muted ? 'M16 10l5 5m0-5-5 5' : 'M16 9q3 3 0 6m3-9q6 6 0 12'} />
        </svg>
      </button>
      <section id="hub-audio" className="hub-audio" aria-labelledby="hub-volume" hidden={!open}>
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
    </div>
  );
}

function Stage({ preset }: { preset: AtmospherePreset }) {
  return (
    <div className="hub-stage" aria-hidden>
      <img className="hub-shot" src={preview(preset)} alt="" />
      {Array.from({ length: 22 }, (_, i) => {
        const x = (i * 37) % 101;
        return (
          <i key={x} style={{ left: `${x}%`, animationDelay: `${-i * 3.7}s`, animationDuration: `${12 + (i % 9)}s` }} />
        );
      })}
    </div>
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
  const [{ panel, audio }, navigate] = useReducer(hubNavigation, { panel: 'quick', audio: false });
  const panelTitle = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const quick = panel === 'quick';
  const saveMeta = save && `${formatSaveMeta(save, lang, t)}${temporary ? ` · ${wt(lang, 'temporary')}` : ''}`;
  const progress = `${completed}/${lessons.length}`;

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
    if (credits) navigate('quick');
  }, [credits]);

  useEffect(() => {
    if (panel !== 'quick') panelTitle.current?.focus();
    else {
      opener.current?.focus();
      opener.current = null;
    }
  }, [panel]);

  useEffect(() => {
    if (savesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (credits) onCredits(false);
        else {
          if (audio) document.querySelector<HTMLButtonElement>('[data-hub-audio]')?.focus();
          navigate('escape');
        }
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const active = document.activeElement;
      if (!(active instanceof HTMLButtonElement)) return;
      const menu = active.closest('.hub-actions');
      if (!menu) return;
      e.preventDefault();
      const entries = Array.from(menu.querySelectorAll<HTMLButtonElement>('.hub-choice'));
      const current = entries.indexOf(active);
      entries[(current + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length]?.focus();
    };
    const outside = (e: Event) => {
      if (e.target instanceof Element && !e.target.closest('.hub-sound')) navigate('dismissAudio');
    };
    window.addEventListener('keydown', onKey);
    if (audio) {
      document.addEventListener('pointerdown', outside);
      document.addEventListener('focusin', outside);
    }
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [audio, credits, onCredits, savesOpen]);

  return (
    <div className={`hub hub--${preset}`} data-hub>
      <Stage preset={preset} />
      <nav className={`hub-bar${quick ? '' : ' hub-bar--panel'}`}>
        {!credits && (
          <>
            <fieldset className="hub-seg hub-picks" aria-label={t('ui.hub.atmosphere')}>
              {PRESETS.map((p) => (
                <button
                  type="button"
                  key={p}
                  data-preset-pick={p}
                  aria-pressed={preset === p}
                  aria-label={t(`ui.hub.${p}`)}
                  onClick={() => setPreset(p)}
                >
                  <Glyph name={p === 'sakura' ? 'sun' : 'moon'} />
                  <span>{t(`ui.hub.${p}`)}</span>
                </button>
              ))}
            </fieldset>
            <HubAudio lang={lang} open={audio} toggle={() => navigate('audio')} />
          </>
        )}
        <VisualStylePicker lang={lang} />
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
        <>
          <main className="hub-main" data-hub-panel={panel}>
            <section className="hub-menu" aria-labelledby="hub-title">
              <header className="hub-brand">
                <div className="hub-crest" aria-hidden>
                  <Glyph name="d20" />
                </div>
                <h1 id="hub-title">{t('ui.hub.title')}</h1>
                <p>{t('ui.hub.subtitle')}</p>
              </header>
              <nav className="hub-actions" aria-labelledby="hub-title">
                {save && saveMeta && (
                  <div className="hub-save-row">
                    <button
                      type="button"
                      className="hub-choice"
                      data-menu-continue
                      aria-describedby="hub-saves"
                      onClick={() => onContinue(save)}
                    >
                      <Glyph name="history" /> {t('ui.hub.continue')}
                    </button>
                    <button type="button" className="hub-slots" data-menu-slots onClick={() => setSavesOpen(true)}>
                      <Glyph name="scroll" /> {t('ui.hub.slots')}
                    </button>
                    <small id="hub-saves" data-has-save="1" title={saveMeta}>
                      {saveMeta}
                    </small>
                  </div>
                )}
                <button
                  type="button"
                  className="hub-choice hub-primary"
                  title={t('ui.hub.simHint')}
                  onClick={onSimulator}
                  data-menu-simulator
                >
                  <Glyph name="daggers" /> {t('ui.hub.simulator')}
                </button>
                <button
                  type="button"
                  className="hub-choice"
                  data-menu-campaign
                  aria-controls="hub-panel"
                  aria-expanded={panel === 'campaign'}
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    navigate('campaign');
                  }}
                >
                  <Glyph name="book" /> {t('ui.hub.campaign')} <Glyph className="hub-chevron" name="chevron" />
                </button>
                {onTower && (
                  <button type="button" className="hub-choice" onClick={onTower} data-menu-tower>
                    <Glyph name="crown" /> {t('ui.hub.tower')}
                  </button>
                )}
                <button
                  type="button"
                  className="hub-choice"
                  title={t('ui.creator.title')}
                  onClick={onCreator}
                  data-menu-creator
                >
                  <Glyph name="inspiration" /> {t('ui.hub.creator')}
                </button>
                <button
                  type="button"
                  className="hub-choice"
                  data-menu-tools
                  aria-controls="hub-panel"
                  aria-expanded={panel === 'tools'}
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    navigate('tools');
                  }}
                >
                  <Glyph name="scroll" /> {t('ui.hub.tools')} <Glyph className="hub-chevron" name="chevron" />
                </button>
              </nav>
            </section>
            <section id="hub-panel" className="hub-panel" aria-label={t(`ui.hub.${panel}`)}>
              {!quick && (
                <header className="hub-panel-head" key={panel}>
                  <h2 ref={panelTitle} tabIndex={-1}>
                    {t(`ui.hub.${panel}`)}
                  </h2>
                  <button
                    type="button"
                    data-hub-close
                    aria-label={t('ui.credits.back')}
                    onClick={() => navigate('quick')}
                  >
                    <Glyph name="close" />
                  </button>
                </header>
              )}
              <section className="hub-trials" aria-labelledby="hub-trials-label" hidden={panel !== 'campaign'}>
                <h3 id="hub-trials-label">{t('ui.hub.trialsSection')}</h3>
                <button
                  type="button"
                  onClick={() => onPlay('twilight', 'start', 'stage0-tournament')}
                  data-menu-tournament
                >
                  <Glyph name="crown" /> {t('ui.hub.tournament')}
                </button>
                <button type="button" onClick={() => onPlay('twilight', 'start', 'stage0-caravan')} data-menu-caravan>
                  <Glyph name="daggers" /> {t('ui.hub.caravan')}
                </button>
                <button
                  type="button"
                  onClick={() => onPlay('sakura', 'start', trialScenario(remember ? receipt : null))}
                  data-menu-trial
                  data-menu-new
                >
                  <Glyph name="book" /> {t('ui.hub.new')}
                </button>
                {receipt && (
                  <label className="hub-remember" title={wt(lang, 'remember')}>
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                      data-remember-caravan
                    />
                    {t('ui.hub.remember')}
                    {temporary && ` · ${wt(lang, 'temporary')}`}
                  </label>
                )}
              </section>
              {panel !== 'tools' && (
                <section className="hub-echo" aria-labelledby="hub-echo-label">
                  <button
                    type="button"
                    className="hub-banner"
                    data-menu-echo
                    title={t('ui.hub.echoHint')}
                    onClick={() => onPlay('twilight', 'start', ECHO_EPISODES[0])}
                  >
                    <img alt="" src={assetUrl('assets/art/portraits/painted/ilvera-tess.webp')} />
                    <span>
                      <small>{t('ui.hub.expedition')}</small>
                      <strong id="hub-echo-label">{t('ui.hub.echo')}</strong>
                    </span>
                    <Glyph name="chevron" />
                  </button>
                  <div className="hub-episodes" hidden={quick}>
                    <p>{t('ui.hub.echoHint')}</p>
                    <h3>{t('ui.hub.echoPractice')}</h3>
                    {ECHO_EPISODES.slice(1).map((id) => (
                      <button
                        key={id}
                        type="button"
                        data-menu-episode={id}
                        onClick={() => onPlay(defaultPresetForScenario(id), 'start', id)}
                      >
                        {t(`ui.hub.chapter.${id}`)}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {panel !== 'campaign' && (
                <div className="hub-tools">
                  {onExams && (
                    <button
                      type="button"
                      onClick={onExams}
                      data-menu-exams
                      title={exams.title}
                      aria-label={`${exams.title} ${progress}`}
                    >
                      <Glyph name="scroll" />
                      <span>
                        {quick ? t('ui.hub.examsShort') : exams.title}
                        {!quick && <small>{t('ui.hub.examHint')}</small>}
                      </span>
                      <b>{progress}</b>
                    </button>
                  )}
                  {onMapEditor && (
                    <button
                      type="button"
                      onClick={onMapEditor}
                      data-menu-map-editor
                      title={t('ui.hub.mapEditor')}
                      aria-label={t('ui.hub.mapEditor')}
                    >
                      <Glyph name="palette" />
                      <span>
                        {quick ? t('ui.hub.editorShort') : t('ui.hub.mapEditor')}
                        {!quick && <small>{t('ui.hub.editorHint')}</small>}
                      </span>
                    </button>
                  )}
                  <a
                    href={`?page=dm&lang=${lang}`}
                    target="_blank"
                    rel="noopener"
                    data-menu-dm
                    aria-label={t('ui.dm.title')}
                    title={t('ui.hub.dmHint')}
                  >
                    <Glyph name="book" />
                    <span>
                      {t('ui.dm.title')}
                      {!quick && <small>{t('ui.hub.dmHint')}</small>}
                    </span>
                  </a>
                </div>
              )}
            </section>
          </main>
          <footer className="hub-status">
            <button type="button" data-menu-saves onClick={() => setSavesOpen(true)}>
              <Glyph name="scroll" /> {t('ui.hub.savesBtn')}
            </button>
            <button type="button" ref={creditsBtn} onClick={() => onCredits(true)} data-credits-btn>
              <Glyph name="star" /> {t('ui.hub.credits')}
            </button>
            <small>{t('ui.hub.signature')}</small>
          </footer>
        </>
      )}
      {savesOpen && (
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
      )}
    </div>
  );
}
