import type { MapDef } from '@luprodo/rules';
import { Glyph } from '@luprodo/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmAction, type Confirmation } from '../ConfirmAction';
import { appContent, appT } from '../content';
import { readRecovery, useDirtyRoute } from '../dirtyRoute';
import { type EditorText, editorText, type MapEditorKey } from '../i18n/mapEditorLoc';
import type { Lang } from '../url';
import {
  deleteCustomMap,
  duplicateCustomMap,
  exportMapJson,
  importMapJson,
  MAX_JSON,
  readCustomMaps,
  saveCustomMap,
} from './customMapsStorage';
import {
  type Brush,
  commit,
  compileCustomMap,
  type EditorMap,
  emptyMap,
  historyOf,
  LIMIT,
  MAX_SIZE,
  MIN_SIZE,
  type Mirror,
  newId,
  redo,
  resizeMap,
  SIDES,
  TERRAIN,
  THEMES,
  TILE,
  TIMES,
  undo,
  validateCustomMap,
  validLayout,
  validName,
  validSize,
} from './editorModel';
import { BrushIcon, MapCanvas, MiniMap } from './MapCanvas';
import { copyArena, createTemplate, TEMPLATES } from './templates';
import './mapEditor.css';

type Panel = 'library' | 'share' | 'analysis' | 'settings' | 'size' | 'world' | 'mirror';

export interface MapEditorScreenProps {
  lang: Lang;
  onBack: () => void;
  suspended?: boolean;
  onPlaytestMap?: (map: MapDef) => void;
  initialMap?: EditorMap;
  onLang?: (lang: Lang) => void;
}
function Dimensions({
  map,
  t,
  apply,
  ask,
}: {
  map: EditorMap;
  t: EditorText;
  apply: (map: EditorMap) => void;
  ask(request: Confirmation): void;
}) {
  const [width, setWidth] = useState(String(map.width));
  const [height, setHeight] = useState(String(map.height));
  const w = Number(width),
    h = Number(height);
  return (
    <form
      className="me-size"
      onSubmit={(e) => {
        e.preventDefault();
        if (!validSize(w) || !validSize(h)) return;
        const run = () => apply(resizeMap(map, w, h));
        if (w < map.width || h < map.height) ask({ question: t('crop'), action: t('resize'), run });
        else run();
      }}
    >
      <label>
        {t('width')}
        <input
          type="number"
          min={MIN_SIZE}
          max={MAX_SIZE}
          value={width}
          required
          onChange={(e) => setWidth(e.target.value)}
        />
      </label>
      <span>×</span>
      <label>
        {t('height')}
        <input
          type="number"
          min={MIN_SIZE}
          max={MAX_SIZE}
          value={height}
          required
          onChange={(e) => setHeight(e.target.value)}
        />
      </label>
      <button type="submit" disabled={w === map.width && h === map.height}>
        {t('resize')}
      </button>
    </form>
  );
}
function Share({ map, t, load }: { map: EditorMap; t: EditorText; load: (map: EditorMap) => void }) {
  const [value, setValue] = useState('');
  const [status, setStatus] = useState<MapEditorKey>();
  const input = useRef<HTMLTextAreaElement>(null);
  const json = validName(map.name) ? exportMapJson(map) : '';
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    link.download = `${map.id}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(json);
      setStatus('copied');
    } catch {
      setValue(json);
      requestAnimationFrame(() => input.current?.select());
      setStatus('manual');
    }
  }
  function parse(text: string) {
    try {
      const imported = importMapJson(text);
      load({ ...imported, id: newId() });
    } catch {
      setStatus('invalidJson');
    }
  }
  return (
    <div className="me-share">
      <div className="me-tools">
        <button type="button" disabled={!json} onClick={download}>
          {t('download')}
        </button>
        <button type="button" disabled={!json} onClick={copy}>
          {t('copyJson')}
        </button>
      </div>
      {!json && <small>{t('badName')}</small>}
      <label>
        {t('paste')}
        <textarea
          ref={input}
          value={value}
          maxLength={MAX_JSON}
          onChange={(e) => {
            setStatus(undefined);
            setValue(e.target.value);
          }}
          spellCheck={false}
        />
      </label>
      <input
        type="file"
        accept=".json,application/json"
        aria-label={t('paste')}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            if (file.size > MAX_JSON) throw new Error();
            setValue(await file.text());
            setStatus(undefined);
          } catch {
            setValue('');
            setStatus('invalidJson');
          }
        }}
      />
      <button type="button" className="me-primary" disabled={!value.trim()} onClick={() => parse(value)}>
        {t('import')}
      </button>
      <span role="status">{status && t(status)}</span>
    </div>
  );
}

export function MapEditorScreen({ lang, onBack, onPlaytestMap, initialMap, onLang, suspended }: MapEditorScreenProps) {
  const t = editorText(lang);
  useEffect(() => {
    if (suspended) return;
    document.documentElement.lang = lang;
    document.title = `${editorText(lang)('title')} · ${appT(lang)('ui.hub.title')}`;
  }, [lang, suspended]);
  const content = appContent();
  const [recovered] = useState(() =>
    initialMap
      ? undefined
      : readRecovery('map-editor', (raw) => {
          const draft = raw as EditorMap;
          // A partially typed (even empty) name is legal in the editor, not in the library.
          return validLayout(draft) && typeof draft.name === 'string' && draft.name.length <= 64 ? draft : undefined;
        }),
  );
  const [history, setHistory] = useState(() => historyOf(initialMap ?? recovered ?? createTemplate('duel', t('duel'))));
  const map = history.present;
  const [baseline, setBaseline] = useState<EditorMap | undefined>(recovered ? undefined : map);
  const dirty = map !== baseline;
  const allowDiscard = useDirtyRoute('map-editor', dirty ? map : undefined, t('discard'));
  const [message, setMessage] = useState<MapEditorKey>();
  const [brush, setBrush] = useState<Brush>('pillar');
  const [mode, setMode] = useState<'pan' | 'sight' | 'paint'>('paint');
  const [mirror, setMirror] = useState<Mirror>({});
  const [panel, setPanel] = useState<Panel>();
  const [confirmation, ask] = useState<Confirmation>();
  const [expanded, setExpanded] = useState(false);
  const [library, setLibrary] = useState<EditorMap[] | null>(() =>
    typeof window === 'undefined' ? [] : readCustomMaps(),
  );
  const templates = useMemo(() => TEMPLATES.map((key) => ({ key, layout: createTemplate(key, key) })), []);
  const dialog = useRef<HTMLDialogElement>(null);
  const typing = useRef(false);
  const analysis = useMemo(() => validateCustomMap(map, content), [map, content]);
  const number = appT(lang).num;
  const dimensions = `${number(map.width * TILE)} × ${number(map.height * TILE)} ${t('m')}`;
  const percent = (n: number) => `${Math.round((n / map.tiles.length) * 100)}%`;
  function change(next: EditorMap) {
    setMessage(undefined);
    setHistory((h) => commit(h, next));
  }
  function save() {
    try {
      setLibrary(saveCustomMap(map));
      setBaseline(map);
      setMessage('saved');
    } catch {
      setMessage('storageError');
    }
  }
  function load(next: EditorMap, saved = false) {
    if (!allowDiscard()) return;
    setHistory(historyOf(next));
    setBaseline(saved ? next : undefined);
    setMessage(undefined);
    setMode('paint');
    setMirror({});
    dialog.current?.close();
  }
  function open(panel: Panel) {
    if (panel === 'library') setLibrary(readCustomMaps());
    setPanel(panel);
  }
  useEffect(() => {
    if (panel) dialog.current?.showModal();
  }, [panel]);
  function duplicate(item: EditorMap) {
    try {
      duplicateCustomMap(item, t('copy'));
      setLibrary(readCustomMaps());
    } catch {
      setLibrary(null);
    }
  }
  function remove(item: EditorMap) {
    try {
      setLibrary(deleteCustomMap(item.id));
      if (item.id === map.id) setBaseline(undefined);
    } catch {
      setLibrary(null);
    }
  }
  useEffect(() => {
    if (panel || suspended || confirmation) return;
    function shortcut(e: KeyboardEvent) {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.code === 'KeyZ' || e.code === 'KeyY') {
        e.preventDefault();
        setHistory(e.code === 'KeyY' || e.shiftKey ? redo : undo);
        setMessage(undefined);
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [panel, suspended, confirmation]);
  const brushTip =
    brush === 'erase'
      ? 'eraseTip'
      : brush === 'water' || brush === 'pit' || brush === 'bridge' || brush === 'rough'
        ? 'waterTip'
        : brush === 'rise' || brush === 'peak'
          ? 'ladderTip'
          : 'shortcuts';
  function palette(label: MapEditorKey, tools: readonly Brush[]) {
    return (
      <div className="me-palette">
        <h3>{t(label)}</h3>
        {tools.map((b) => {
          const n = b === 'player' ? analysis.playerSpawns.length : b === 'enemy' ? analysis.enemySpawns.length : null;
          return (
            <button
              type="button"
              key={b}
              data-brush={b}
              aria-pressed={mode === 'paint' && b === brush}
              title={b === 'erase' ? t('eraseTip') : t(b)}
              onClick={() => {
                setBrush(b);
                setExpanded(false);
                setMode('paint');
                setMessage(undefined);
              }}
            >
              <BrushIcon brush={b} />
              <span>
                {t(b)}
                {n !== null && (b === 'player' || b === 'enemy') && (
                  <b>
                    {' '}
                    {n}/{LIMIT[b]}
                  </b>
                )}
              </span>
            </button>
          );
        })}
      </div>
    );
  }
  const status = !analysis.ok ? 'invalid' : analysis.warnings.length ? 'warning' : 'ready';
  const report = (
    <div className="me-report">
      <div className={analysis.ok ? 'me-good' : 'me-error'}>
        <Glyph name={analysis.ok ? 'check' : 'warning'} />
        <div>
          <strong>{t(analysis.ok ? 'valid' : 'invalid')}</strong>
          {analysis.ok && <small>{t('connected')}</small>}
        </div>
      </div>
      {analysis.errors.map((key) => (
        <p className="me-error" key={key}>
          {t(key)}
        </p>
      ))}
      {analysis.warnings.map((key) => (
        <p key={key}>{t(key)}</p>
      ))}
      {(['passable', 'cover'] as const).map((key) => (
        <div className="me-stat" key={key}>
          <span>{t(key)}</span>
          <b>{percent(analysis[key])}</b>
          <meter min="0" max={map.tiles.length} value={analysis[key]} aria-label={t(key)} />
        </div>
      ))}
    </div>
  );
  const collection = (
    <div className="me-collection">
      <h3>{t('templates')}</h3>
      <div className="me-list">
        {templates.map(({ key, layout }) => (
          <button key={key} type="button" onClick={() => load(createTemplate(key, t(key)))}>
            <MiniMap map={layout} />
            <span>
              {t(key)}
              <small>
                {layout.width} × {layout.height}
              </small>
            </span>
            <Glyph name="chevron" />
          </button>
        ))}
        <button type="button" className="me-new" onClick={() => load(emptyMap(t('newMap')))}>
          ＋ {t('newMap')}
        </button>
      </div>
      <details className="me-copies">
        <summary>{t('loadCopy')}</summary>
        <small>{t('snapping')}</small>
        {Object.values(content.maps).map((m) => {
          const name = appT(lang)(m.name);
          return (
            <button type="button" key={m.id} onClick={() => load(copyArena(m, `${name} (${t('copy')})`))}>
              {name}
            </button>
          );
        })}
      </details>
      <h3>
        {t('savedMaps')}
        {library && <b>{library.length}</b>}
      </h3>
      {!library ? (
        <p className="me-error">{t('storageError')}</p>
      ) : !library.length ? (
        <small>{t('empty')}</small>
      ) : (
        library.map((m) => (
          <div className="me-row" key={m.id}>
            <button type="button" onClick={() => load(m, true)}>
              {m.name} · {m.width}×{m.height}
            </button>
            <button type="button" onClick={() => duplicate(m)}>
              {t('duplicate')}
            </button>
            <button
              type="button"
              onClick={() =>
                ask({ question: t('remove', { name: m.name }), action: t('delete'), run: () => remove(m) })
              }
            >
              {t('delete')}
            </button>
          </div>
        ))
      )}
    </div>
  );
  const mirrorLabel = [mirror.x && 'X', mirror.y && 'Y'].filter(Boolean).join(' · ');
  return (
    <main className="me" lang={lang} data-time={map.time}>
      <header className="me-header">
        <button
          type="button"
          className="me-back"
          title={t('menu')}
          aria-label={`${t('back')} · ${t('menu')}`}
          onClick={() => {
            if (allowDiscard()) onBack();
          }}
        >
          <Glyph name="arrow" />
          <span>{t('menu')}</span>
        </button>
        <div className="me-document">
          <h1>{t('title')}</h1>
          <input
            className="me-name"
            aria-label={t('name')}
            placeholder={t('name')}
            value={map.name}
            maxLength={64}
            onBlur={() => {
              typing.current = false;
            }}
            onChange={(e) => {
              const name = e.target.value,
                group = typing.current;
              typing.current = true;
              setHistory((h) => {
                const present = { ...h.present, name };
                return group ? { ...h, present } : commit(h, present);
              });
              setMessage(undefined);
            }}
          />
        </div>
        <div className="me-options">
          <button
            type="button"
            title={t('size')}
            aria-label={`${t('size')} · ${dimensions}`}
            onClick={() => open('size')}
          >
            {map.width} × {map.height} <Glyph name="chevron" />
          </button>
          <button
            type="button"
            title={t('world')}
            aria-label={`${t('world')} · ${t(map.theme)} · ${t(map.time)}`}
            onClick={() => open('world')}
          >
            <Glyph name={map.time === 'night' ? 'moon' : map.time === 'dusk' ? 'sparkles' : 'sun'} />
            <span>{t(map.theme)}</span>
            <Glyph name="chevron" />
          </button>
          <button
            type="button"
            title={t('mirror')}
            aria-label={`${t('mirror')} ${mirrorLabel}`}
            data-enabled={!!mirrorLabel}
            onClick={() => open('mirror')}
          >
            ↔ <span>{t('mirror')}</span>
            {mirrorLabel}
            <Glyph name="chevron" />
          </button>
        </div>
        <button
          type="button"
          className="me-gear"
          data-enabled={!!mirrorLabel}
          aria-label={t('settings')}
          title={t('settings')}
          onClick={() => open('settings')}
        >
          <Glyph name="gear" />
        </button>
        <div className="me-history">
          <button
            type="button"
            title={t('undo')}
            aria-keyshortcuts="Control+Z Meta+Z"
            aria-label={t('undo')}
            disabled={!history.past.length}
            onClick={() => {
              setHistory(undo);
              setMessage(undefined);
            }}
          >
            <Glyph name="restore" />
          </button>
          <button
            type="button"
            title={t('redo')}
            aria-keyshortcuts="Control+Y Meta+Shift+Z"
            aria-label={t('redo')}
            disabled={!history.future.length}
            onClick={() => {
              setHistory(redo);
              setMessage(undefined);
            }}
          >
            <Glyph name="restore" />
          </button>
        </div>
        <button
          type="button"
          className="me-badge"
          data-state={status}
          title={`${t('analysis')} · ${t(status)}`}
          aria-label={`${t('analysis')} · ${t(status)}`}
          onClick={() => open('analysis')}
        >
          <Glyph name={status === 'ready' ? 'check' : 'warning'} />
          <span>{t(status)}</span>
        </button>
        <div className="me-files">
          <button
            type="button"
            onClick={save}
            className="me-save"
            aria-label={t('save')}
            title={dirty ? `${t('save')} · ${t('dirty')}` : t('save')}
            disabled={!validName(map.name)}
          >
            <Glyph name="scroll" /> <span>{t('save')}</span>
            {dirty && <i />}
          </button>
          <button type="button" title={t('library')} aria-label={t('library')} onClick={() => open('library')}>
            <Glyph name="book" /> <span>{t('library')}</span>
          </button>
          <button type="button" title={t('share')} aria-label={t('share')} onClick={() => open('share')}>
            {t('json')}
          </button>
          {onLang && (
            <button type="button" onClick={() => onLang(lang === 'ru' ? 'en' : 'ru')}>
              {lang === 'ru' ? 'EN' : 'RU'}
            </button>
          )}
        </div>
        <button
          type="button"
          className="me-primary"
          title={!onPlaytestMap ? t('noPlay') : analysis.ok ? t('play') : t('invalid')}
          disabled={!analysis.ok || !onPlaytestMap}
          onClick={() => onPlaytestMap?.(compileCustomMap(map))}
        >
          <Glyph name="daggers" />
          {t('play')}
        </button>
      </header>
      <div className="me-workspace">
        <aside className="me-panel me-paints" data-expanded={expanded}>
          <button
            className="me-drawer"
            type="button"
            aria-expanded={expanded}
            aria-controls="me-brushes"
            onClick={() => setExpanded(!expanded)}
          >
            <Glyph name="palette" />
            {t('brushes')}
            <BrushIcon brush={brush} />
            {t(brush)}
            <Glyph name="chevron" />
          </button>
          <div id="me-brushes">
            <h2>
              <Glyph name="palette" />
              {t('brushes')}
            </h2>
            {palette('terrain', [...TERRAIN, 'erase'])}
            {palette('obstacles', ['pillar', 'low', 'wall', 'crate', 'tree', 'sakura'])}
            {palette('objects', ['wagon', 'bridge', 'brazier', 'torch', 'oil', 'rune'])}
            {palette('starts', SIDES)}
          </div>
        </aside>
        <div className="me-center">
          <MapCanvas
            key={`${map.id}:${map.width}:${map.height}`}
            t={t}
            map={map}
            analysis={analysis}
            mode={mode}
            setMode={setMode}
            brush={brush}
            mirror={mirror}
            onChange={change}
            onReject={() => setMessage('placement')}
            dimensions={dimensions}
          />
          <div role="status" className="me-status">
            {message ? (
              t(message)
            ) : mode === 'paint' ? (
              <>
                <BrushIcon brush={brush} />
                {t(brush)}
                <span className={brushTip === 'shortcuts' ? 'me-desktop-hint' : undefined}>· {t(brushTip)}</span>
              </>
            ) : (
              <span>{t(mode === 'pan' ? 'panTip' : 'sightTip')}</span>
            )}
          </div>
        </div>
        <aside className="me-panel me-settings">
          <h2>
            <Glyph name="target" />
            {t('analysis')}
          </h2>
          {report}
          {collection}
        </aside>
      </div>
      <dialog ref={dialog} aria-label={panel && t(panel)} onClose={() => setPanel(undefined)}>
        <div className="me-tools">
          <h2>{panel && t(panel)}</h2>
          <button type="button" aria-label={t('close')} onClick={() => dialog.current?.close()}>
            <Glyph name="close" />
          </button>
        </div>
        {panel === 'share' && <Share t={t} map={map} load={load} />}
        {panel === 'library' && collection}
        {panel === 'analysis' && report}
        {(panel === 'settings' || panel === 'world') && (
          <div className="me-config">
            <label>
              {t('theme')}
              <select
                value={map.theme}
                onChange={(e) => change({ ...map, theme: e.target.value as EditorMap['theme'] })}
              >
                {THEMES.map((theme) => (
                  <option key={theme} value={theme}>
                    {t(theme)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="me-times" aria-label={t('time')}>
              {TIMES.map((time) => (
                <button
                  type="button"
                  key={time}
                  aria-pressed={map.time === time}
                  onClick={() => change({ ...map, time })}
                >
                  {t(time)}
                </button>
              ))}
            </fieldset>
          </div>
        )}
        {(panel === 'settings' || panel === 'mirror') && (
          <div className="me-config">
            {panel === 'settings' && <h3>{t('mirror')}</h3>}
            <small>{t('axes')}</small>
            <div className="me-times">
              {(['x', 'y'] as const).map((axis) => (
                <button
                  type="button"
                  key={axis}
                  aria-label={`${t('mirror')} ${axis.toUpperCase()}`}
                  aria-pressed={!!mirror[axis]}
                  onClick={() => setMirror((m) => ({ ...m, [axis]: !m[axis] }))}
                >
                  {axis === 'x' ? '↔ X' : '↕ Y'}
                </button>
              ))}
            </div>
          </div>
        )}
        {(panel === 'settings' || panel === 'size') && (
          <div className="me-config">
            <h3>{dimensions}</h3>
            <small>
              {t('scale')} · {MIN_SIZE}–{MAX_SIZE}
            </small>
            <Dimensions
              key={`${map.id}:${map.width}:${map.height}`}
              ask={ask}
              map={map}
              t={t}
              apply={(next) => {
                change(next);
                dialog.current?.close();
              }}
            />
          </div>
        )}
      </dialog>
      {confirmation && <ConfirmAction request={confirmation} cancel={t('cancel')} close={() => ask(undefined)} />}
    </main>
  );
}
