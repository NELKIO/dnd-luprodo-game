import {
  applyTowerPostBattle,
  type BattleConfig,
  type BattleSession,
  chooseTowerBoon,
  chooseTowerShrine,
  continueAboveSpire,
  createArchetypeDraft,
  createTowerBattleSession,
  createTowerRun,
  generateTowerFloor,
  listCustomCharacters,
  loadTowerArchive,
  POTION,
  PRESET_ACADEMY_HEROES,
  retireTowerRun,
  saveTowerArchive,
  shrineAvailable,
  TOWER_BOONS,
  TOWER_DIFFICULTIES,
  type TowerArchive,
  type TowerBoonId,
  type TowerDifficulty,
  type TowerRecord,
  type TowerRunState,
  towerBattleResult,
  towerBoonChoices,
  towerFloorPlan,
  updateTowerArchive,
} from '@luprodo/game';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { appContent, appT, creatureName, portraitUrl } from '../content';
import { towerLoc } from '../i18n/towerLoc';
import type { HubGame } from '../session';
import type { Lang } from '../url';
import { SpireMinimap } from './SpireMinimap';
import './tower.css';

/** Mount this exact session in the host, enable AI when presentation is ready and dispose on exit.
 * The session listener settles combatEnded even when TowerScreen is no longer mounted. */
export interface TowerLaunchPayload {
  config: BattleConfig;
  session: BattleSession;
  game: HubGame;
  run: TowerRunState;
}
export interface TowerScreenProps {
  lang?: Lang;
  onBack(): void;
  onLang?(lang: Lang): void;
  onLaunchFloor(payload: TowerLaunchPayload): void;
}
type PanelProps = { lang: Lang; run: TowerRunState };
const newSeed = () => `LUP-${globalThis.crypto.getRandomValues(new Uint32Array(1))[0]?.toString(36).toUpperCase()}`;
const marks = ['➶', '✦', '⚔', '♜', '✧', '♞', '♛'];
const tiers = { common: '✧', rare: '❖', legendary: '♛' };

function Portrait({ id }: { id?: string }) {
  return (
    <span className="tw-portrait" aria-hidden="true">
      ✦
      {id && (
        <img
          alt=""
          src={portraitUrl(id)}
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
    </span>
  );
}
function className(id: string, lang: Lang) {
  const tr = appT(lang);
  const key = `ui.lobby.class.${id}`;
  return tr.has(key) ? tr(key) : tr(appContent().classes[id]?.name ?? id);
}
// Old archives contain the translated name used at creation. Never translate a player's chosen name.
function academyName(name: string, lang: Lang, draftId?: string) {
  for (const preset of PRESET_ACADEMY_HEROES) {
    if (draftId !== undefined && draftId !== preset.id.toLowerCase()) continue;
    const key = `ui.archetype.${preset.id}`;
    if (name === appT('ru')(key) || name === appT('en')(key)) return appT(lang)(key);
  }
  return name;
}
function Setup({ lang, begin }: { lang: Lang; begin: (run: TowerRunState) => void }) {
  const { t } = towerLoc(lang);
  const content = appContent();
  const [seed, setSeed] = useState(newSeed);
  const [level, setLevel] = useState<TowerRunState['startLevel']>('ascending');
  const [difficulty, setDifficulty] = useState<TowerDifficulty>('normal');
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<string[]>(() => PRESET_ACADEMY_HEROES.slice(0, 4).map((p) => p.id));
  const custom = useMemo(() => listCustomCharacters(undefined, content), [content]);
  function toggle(key: string) {
    setSelected((ids) => (ids.includes(key) ? ids.filter((id) => id !== key) : ids.length < 4 ? [...ids, key] : ids));
  }
  function candidate(key: string, name: string, cls: string, portrait?: string) {
    const picked = selected.includes(key);
    return (
      <button
        type="button"
        className="tw-pick"
        key={key}
        aria-pressed={picked}
        disabled={!picked && selected.length >= 4}
        onClick={() => toggle(key)}
      >
        <Portrait id={portrait} />
        <span>
          <strong>{name}</strong>
          <small>{className(cls, lang)}</small>
        </span>
        <b aria-hidden="true">{picked ? '✓' : '+'}</b>
      </button>
    );
  }
  function assemble() {
    try {
      const party = selected.map((id) => {
        const preset = PRESET_ACADEMY_HEROES.find((p) => p.id === id);
        if (preset) {
          const draft = createArchetypeDraft(preset.id, content, { level: level === 'ascending' ? 3 : level });
          draft.name = appT(lang)(`ui.archetype.${preset.id}`);
          return draft;
        }
        const hero = custom.find((h) => `custom:${h.id}` === id);
        if (!hero) throw new Error('tower.noHero');
        return hero;
      });
      begin(createTowerRun({ party, seed, difficulty, startLevel: level }, content));
    } catch {
      setError(true);
    }
  }
  return (
    <div className="tw-setup">
      <section className="tw-panel">
        <div className="tw-row">
          <h2>
            {t('squad')} · {selected.length}/4
          </h2>
          <small>{t('pick')}</small>
        </div>
        <h3>{t('presets')}</h3>
        <div className="tw-picks">
          {PRESET_ACADEMY_HEROES.map((p) =>
            candidate(p.id, appT(lang)(`ui.archetype.${p.id}`), p.classId, p.portraitId),
          )}
        </div>
        {custom.length > 0 && (
          <>
            <h3>{t('roster')}</h3>
            <div className="tw-picks">
              {custom.map((h) => candidate(`custom:${h.id}`, h.name, h.classId, h.appearance.portraitId))}
            </div>
          </>
        )}
      </section>
      <section className="tw-panel tw-settings">
        <h2>{t('settings')}</h2>
        <label>
          {t('startLevel')}
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value === 'ascending' ? 'ascending' : Number(e.target.value))}
          >
            <option value="ascending">{t('ascending')}</option>
            {Array.from({ length: 10 }, (_, i) => i + 3).map((value) => (
              <option key={value} value={value}>
                {t('level')} {value} · {t('fixed')}
              </option>
            ))}
          </select>
        </label>
        <small>{level === 'ascending' ? t('levels') : t('fixedHint')}</small>
        <label>
          {t('difficulty')}
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as TowerDifficulty)}>
            {TOWER_DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {t(d)}
              </option>
            ))}
          </select>
        </label>
        <small>{t(`${difficulty}Hint`)}</small>
        <div className="tw-key">
          <label>
            {t('seed')}
            <input maxLength={128} value={seed} onChange={(e) => setSeed(e.target.value)} />
          </label>
          <button type="button" aria-label={t('roll')} title={t('roll')} onClick={() => setSeed(newSeed())}>
            ⟳
          </button>
        </div>
        {error && <p role="alert">{t('error')}</p>}
        <button className="tw-primary" type="button" disabled={!selected.length || !seed.trim()} onClick={assemble}>
          {t('begin')} →
        </button>
      </section>
    </div>
  );
}

function Spire({ lang, run }: PanelProps) {
  const { t, trial, biome } = towerLoc(lang);
  const content = appContent();
  const numbers = Array.from({ length: 7 }, (_, i) => Math.max(7, run.floor) - i);
  return (
    <section className="tw-panel tw-spire">
      <h2>{run.floor > 7 ? t('endless') : t('ascent')}</h2>
      <ol reversed>
        {numbers.map((n) => {
          const f = towerFloorPlan(run, content, n);
          const current = n === run.floor;
          const past = n < run.floor || (current && run.phase !== 'ready');
          return (
            <li key={n} aria-current={current ? 'step' : undefined} className={past ? 'tw-past' : ''}>
              <b aria-hidden="true">{past ? '✓' : marks[f.theme]}</b>
              <div>
                <strong>
                  {n} · {trial(f.theme)}
                </strong>
                <small>
                  {biome(f.biome)} ·{' '}
                  <span className="tw-threat">
                    {t('threat')} {f.threat.toLocaleString(lang)}
                  </span>
                </small>
                {current && <em>{past ? t('passed') : t('current')}</em>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
function BoonList({ lang, ids }: { lang: Lang; ids: TowerBoonId[] }) {
  const { boon } = towerLoc(lang);
  return (
    <div className="tw-tags">
      {[...new Set(ids)].map((id) => {
        const [name, hint] = boon(id);
        const count = ids.filter((b) => b === id).length;
        return (
          <span key={id} title={hint} className={`tw-${TOWER_BOONS[id]}`}>
            {name}
            {count > 1 ? ` ×${count}` : ''}
          </span>
        );
      })}
    </div>
  );
}
function Squad({ lang, run }: PanelProps) {
  const { t } = towerLoc(lang);
  return (
    <section className="tw-panel">
      <h2>{t('squad')}</h2>
      <div className="tw-picks">
        {run.party.map((h) => {
          const slots = h.resources.spellSlot;
          return (
            <div key={h.slotId} className="tw-card">
              <div className="tw-flex">
                <Portrait id={h.draft.appearance.portraitId} />
                <div>
                  <strong>{h.draft.name}</strong>
                  <small>
                    {className(h.draft.classId, lang)} · {t('level')} {h.draft.level}
                  </small>
                </div>
              </div>
              <div className="tw-health">
                <meter min="0" max={h.maxHp} value={h.hp} aria-label={`${h.draft.name} · ${t('hp')}`} />
                <span>
                  {h.hp}/{h.maxHp} {t('hp')}
                </span>
              </div>
              <small>
                {t('potions')}{' '}
                {h.draft.consumables.filter((id) => id === POTION).length +
                  (h.draft.magicItems?.filter((id) => id.startsWith('potionOf')).length ?? 0)}{' '}
                · {t('dice')} {h.draft.level - h.hitDiceSpent}/{h.draft.level}
              </small>
              {Object.entries(h.resources).map(([id, pool]) => {
                const resource = appContent().resources[id];
                if (!resource || id === 'spellSlot' || !pool.max || pool.current === pool.max) return null;
                const tr = appT(lang);
                return tr.has(resource.name) ? (
                  <small key={id}>
                    {tr(resource.name)} {pool.current}/{pool.max}
                  </small>
                ) : null;
              })}
              {slots && (
                <small>
                  {t('slots')} {slots.current}/{slots.max} · {slots.byLevel?.join(' / ')}
                </small>
              )}
            </div>
          );
        })}
      </div>
      {run.boons.length > 0 && (
        <>
          <h3>{t('spoils')}</h3>
          <BoonList lang={lang} ids={run.boons} />
        </>
      )}
    </section>
  );
}
function Records({ lang, records }: { lang: Lang; records: TowerRecord[] }) {
  const { t } = towerLoc(lang);
  return (
    <section className="tw-panel">
      <h2>{t('hall')}</h2>
      <small>{t('scoreHint')}</small>
      {!records.length && <p>{t('empty')}</p>}
      {records.map((r, i) => (
        <article className="tw-record" key={r.runId}>
          <div className="tw-row">
            <strong>
              #{i + 1} · {t('floor')} {r.floor} · {t(r.outcome)}
            </strong>
            <b>
              {t('score')} {r.score.toLocaleString(lang)}
            </b>
          </div>
          <small>
            {t('date')} {new Date(r.date).toLocaleDateString(lang)} · {t(r.difficulty)} · {t('turns')} {r.turns} ·{' '}
            {t('seed')} {r.seed}
          </small>
          <p>{r.party.map((name) => academyName(name, lang)).join(' · ')}</p>
          <BoonList lang={lang} ids={r.boons} />
        </article>
      ))}
    </section>
  );
}

function FloorPanel({
  lang,
  run,
  change,
  launch,
  resuming,
}: PanelProps & { change: (r: TowerRunState) => void; launch: (scout: boolean) => void; resuming: boolean }) {
  const { t, boon, trial, biome, lore, law } = towerLoc(lang);
  const content = appContent();
  const floor = useMemo(() => (run.phase === 'ready' ? generateTowerFloor(run, content) : undefined), [run, content]);
  if (run.phase === 'summit')
    return (
      <section className="tw-panel tw-victory">
        <div aria-hidden="true">♛</div>
        <h2>{t('summit')}</h2>
        <p>{t('triumph')}</p>
        <button className="tw-primary" type="button" onClick={() => change(continueAboveSpire(run))}>
          {t('endless')} ∞
        </button>
        <button type="button" onClick={() => change(retireTowerRun(run))}>
          {t('retire')}
        </button>
      </section>
    );
  if (run.phase === 'boon' || run.phase === 'shrine') {
    const rewards = run.phase === 'boon';
    return (
      <section className="tw-panel">
        <h2>{t(rewards ? 'boons' : 'shrine')}</h2>
        <p>{t(rewards ? 'pickOne' : 'chooseRite')}</p>
        <div className="tw-choices">
          {rewards
            ? towerBoonChoices(run).map((id) => {
                const rarity = TOWER_BOONS[id];
                const [title, hint] = boon(id);
                return (
                  <button
                    type="button"
                    key={id}
                    className={`tw-${rarity}`}
                    onClick={() => change(chooseTowerBoon(run, id, content))}
                  >
                    <i aria-hidden="true">{tiers[rarity]}</i>
                    <small>{t(rarity)}</small>
                    <strong>{title}</strong>
                    <span>{hint}</span>
                  </button>
                );
              })
            : (['rest', 'brew', 'ritual'] as const).map((id, i) => (
                <button
                  type="button"
                  key={id}
                  disabled={!shrineAvailable(run, id)}
                  onClick={() => change(chooseTowerShrine(run, id, content))}
                >
                  <i aria-hidden="true">{['☾', '⚗', '✧'][i]}</i>
                  <strong>{t(id)}</strong>
                  <span>{t(`${id}Hint`)}</span>
                </button>
              ))}
        </div>
      </section>
    );
  }
  if (!floor) return null;
  return (
    <section className="tw-panel tw-battle">
      <div className="tw-banner">
        <small>{biome(floor.biome)}</small>
        <h2>
          {t('floor')} {run.floor} · {trial(floor.theme)}
        </h2>
      </div>
      <div className="tw-survey">
        <SpireMinimap def={floor.spireMap} lang={lang} />
        <div>
          <p>{lore(floor.biome)}</p>
          <strong>{law(floor.law)}</strong>
          <small>{t('scoutHint')}</small>
          {run.floor === 1 && (
            <button type="button" title={t('redrawHint')} onClick={() => change({ ...run, seed: newSeed() })}>
              ⟳ {t('redraw')}
            </button>
          )}
        </div>
      </div>
      <div className="tw-tags">
        {floor.foes
          .map((e) => e.templateId)
          .filter((id, i, ids) => ids.indexOf(id) === i)
          .map((id) => (
            <span key={id}>
              {creatureName(appT(lang), id)} ×{floor.foes.filter((e) => e.templateId === id).length}
            </span>
          ))}
      </div>
      <div className="tw-entry">
        <button type="button" className="tw-primary" onClick={() => launch(false)}>
          {t(resuming ? 'resume' : 'enter')} ⚔
        </button>
        <button type="button" onClick={() => launch(true)}>
          {t('scout')}
        </button>
      </div>
    </section>
  );
}

// Keep a blocked-storage run alive through host → tower remounts in this tab.
let unsaved: TowerArchive | undefined;
let lastDefeat: string | undefined;
export function TowerScreen({ lang = 'ru', onBack, onLang, onLaunchFloor }: TowerScreenProps) {
  const content = appContent();
  const { t } = towerLoc(lang);
  const [archive, setArchive] = useState<TowerArchive>(() => unsaved ?? loadTowerArchive(content));
  const [hall, setHall] = useState(
    !archive.active && archive.records.length > 0 && archive.records.some((r) => r.runId === lastDefeat),
  );
  const [confirm, setConfirm] = useState(false);
  const [saveError, setSaveError] = useState(!!unsaved);
  const [error, setError] = useState(false);
  const [resuming, setResuming] = useState(!!archive.active);
  const run = useMemo(() => {
    const active = archive.active;
    if (!active) return;
    return {
      ...active,
      party: active.party.map((h) => ({
        ...h,
        draft: { ...h.draft, name: academyName(h.draft.name, lang, h.draft.id) },
      })),
    };
  }, [archive.active, lang]);
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (run?.floor && !root.current?.closest('[hidden]')) window.scrollTo({ top: 0, behavior: 'auto' });
  }, [run?.floor]);
  useEffect(() => {
    // The host keeps this page mounted but hidden for the duration of a battle.
    if (root.current?.closest('[hidden]')) return;
    document.documentElement.lang = lang;
    document.title = `${t('title')} · ${t('academy')}`;
  });
  function change(next: TowerRunState) {
    const updated = updateTowerArchive(archive, next);
    lastDefeat = next.phase === 'fallen' ? next.runId : undefined;
    unsaved = saveTowerArchive(updated) ? undefined : updated;
    setSaveError(!!unsaved);
    setArchive(updated);
    setConfirm(false);
    setError(false);
    setResuming(false);
    if (!updated.active) setHall(true);
  }
  function launch(scout: boolean) {
    if (!run) return;
    let session: BattleSession | undefined;
    try {
      const battle = createTowerBattleSession(run, content, { autoAi: false, scout });
      session = battle;
      const off = battle.onEvents((events) => {
        if (!events.some((e) => e.t === 'combatEnded')) return;
        off();
        const result = towerBattleResult(battle);
        if (result) change(applyTowerPostBattle(run, result));
      });
      onLaunchFloor({
        config: battle.config,
        session: battle,
        game: { session: battle, script: (cp) => battle.script(cp), seeded: true },
        run,
      });
    } catch {
      session?.dispose();
      setError(true);
    }
  }
  return (
    <main className="tw" lang={lang} ref={root}>
      <div className="tw-wrap">
        <header className="tw-row">
          <button type="button" onClick={onBack}>
            ← {t('back')}
          </button>
          <span>{t('academy')}</span>
          {onLang && (
            <button type="button" onClick={() => onLang(lang === 'ru' ? 'en' : 'ru')}>
              {lang === 'ru' ? 'EN' : 'RU'}
            </button>
          )}
          <button
            type="button"
            aria-pressed={hall}
            onClick={() => {
              lastDefeat = undefined;
              setHall(!hall);
            }}
          >
            {t(hall ? 'return' : 'hall')}
          </button>
        </header>
        <div className="tw-title">
          <h1>{t('title')}</h1>
          {!run && !hall && (
            <>
              <p>{t('intro')}</p>
              <small>{t('rules')}</small>
            </>
          )}
          {run && !hall && (
            <small>
              {t(run.difficulty)} · {t('score')} {run.score} · {t('turns')} {run.turns} · {t('seed')} {run.seed}
            </small>
          )}
        </div>
        {saveError && <p role="alert">{t('saveError')}</p>}
        {error && <p role="alert">{t('error')}</p>}
        {hall ? (
          <Records lang={lang} records={archive.records} />
        ) : run ? (
          <div className="tw-run">
            <Spire lang={lang} run={run} />
            <div className="tw-stack">
              <FloorPanel run={run} lang={lang} change={change} launch={launch} resuming={resuming} />
              <Squad lang={lang} run={run} />
              {run.phase !== 'summit' && (
                <div className="tw-retire">
                  {confirm ? (
                    <>
                      <span>{t('confirm')}</span>
                      <button type="button" onClick={() => setConfirm(false)}>
                        {t('cancel')}
                      </button>
                      <button type="button" onClick={() => change(retireTowerRun(run))}>
                        {t('yes')}
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirm(true)}>
                      {t('retire')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <Setup lang={lang} begin={change} />
        )}
      </div>
    </main>
  );
}
