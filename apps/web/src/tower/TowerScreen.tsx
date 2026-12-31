import {
  ALL_BATTLE_PRESETS,
  ASCENT_LEVELS,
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
  MAX_PLAYABLE_LEVEL,
  POTION,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  retireTowerRun,
  shrineAvailable,
  spireBiome,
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
import { Glyph } from '@luprodo/ui';
import { type ReactNode, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { assetUrl } from '../baseUrl';
import { portraitUrl } from '../battle/battlePortrait';
import { appContent, appT, creatureName } from '../content';
import { towerLoc as baseTowerLoc } from '../i18n/towerLoc';
import type { HubGame } from '../session';
import type { Lang } from '../url';
import { persistTowerSlot, readTowerSlot } from './archiveGuard';
import { SpireMinimap } from './SpireMinimap';
import './tower.css';

function towerLoc(lang: Lang) {
  const loc = baseTowerLoc(lang);
  return {
    ...loc,
    t: (key: Parameters<typeof loc.t>[0]) => {
      if (key === 'ascending')
        return `${lang === 'ru' ? 'Авто · ур.' : 'Auto · Lv.'} ${ASCENT_LEVELS[0]} → ${ASCENT_LEVELS[6]} · ${lang === 'ru' ? 'Выше вершины' : 'Endless'} → ${MAX_PLAYABLE_LEVEL}`;
      if (key === 'levels')
        return `${lang === 'ru' ? 'Уровни по этажам' : 'Levels by floor'}: ${ASCENT_LEVELS.join(' · ')}. ${lang === 'ru' ? 'Дары могут ускорить рост.' : 'Boons can speed up your progress.'}`;
      return loc.t(key);
    },
  };
}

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
type Change = (next: TowerRunState) => void;
const newSeed = () => `LUP-${globalThis.crypto.getRandomValues(new Uint32Array(1))[0]?.toString(36).toUpperCase()}`;
const groups = ['presets', 'archetypes', 'roster'] as const;
const relics = {
  heart: 'aura-of-life',
  ward: 'shield-spell',
  dawn: 'carillon-chime',
  panacea: 'greater-restoration',
  elixir: 'potion-healing',
  boots: 'wing-gust',
  blade: 'astral-blade',
  aegis: 'mentor-shield',
  ember: 'fire-shield',
  winter: 'frost-armor',
  stars: 'full-of-stars',
  focus: 'mind-blank',
  oath: 'aura-of-protection',
  recovery: 'sorcerous-restoration',
  valor: 'battle-magic',
  spring: 'watery-sphere',
  phoenix: 'draconic-wings',
  wisdom: 'divination',
  crown: 'crown-of-stars',
  blessing: 'bless',
  bastion: 'bulwark-of-force',
  rest: 'second-wind',
  brew: 'bubbling-cauldron',
  ritual: 'restoring-touch',
} satisfies Record<TowerBoonId | 'rest' | 'brew' | 'ritual', string>;

function Relic({ id }: { id: keyof typeof relics }) {
  return <img alt="" src={assetUrl(`assets/art/icons/icon-${relics[id]}.webp`)} />;
}
function Portrait({ id }: { id?: string }) {
  return (
    <span className="tw-portrait" aria-hidden="true">
      <Glyph name="star" />
      {id && (
        <img
          key={id}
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
  for (const preset of ALL_BATTLE_PRESETS) {
    if (draftId !== undefined && draftId !== preset.id.toLowerCase()) continue;
    const key = `ui.archetype.${preset.id}`;
    if (name === appT('ru')(key) || name === appT('en')(key)) return appT(lang)(key);
  }
  return name;
}
const sparks = Array.from({ length: 28 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  animationDelay: `-${i * 3.7}s`,
  animationDuration: `${12 + (i % 9)}s`,
}));
function Scene() {
  return (
    <div className="tw-scene" aria-hidden="true">
      <img alt="" src={assetUrl('assets/art/panels/panel-prologue-05.webp')} />
      {sparks.map((style) => (
        <i key={style.left} style={style} />
      ))}
    </div>
  );
}
function Setup({
  lang,
  begin,
  seed,
  setSeed,
}: {
  lang: Lang;
  begin: Change;
  seed: string;
  setSeed: (value: string) => void;
}) {
  const { t, biome, trial } = towerLoc(lang);
  const content = appContent();
  const [level, setLevel] = useState<TowerRunState['startLevel']>('ascending');
  const [difficulty, setDifficulty] = useState<TowerDifficulty>('normal');
  const [group, setGroup] = useState<(typeof groups)[number]>('presets');
  const [selected, setSelected] = useState<string[]>(() => PRESET_ACADEMY_HEROES.slice(0, 4).map((p) => p.id));
  const custom = useMemo(() => listCustomCharacters(undefined, content), [content]);
  const presetHero = (p: (typeof ALL_BATTLE_PRESETS)[number]) => ({
    id: p.id,
    name: appT(lang)(`ui.archetype.${p.id}`),
    classId: p.classId,
    portrait: p.portraitId,
  });
  const roster = {
    presets: PRESET_ACADEMY_HEROES.map(presetHero),
    archetypes: PRESET_CLASS_ARCHETYPES.map(presetHero),
    roster: custom.map((h) => ({
      id: `custom:${h.id}`,
      name: h.name,
      classId: h.classId,
      portrait: h.appearance.portraitId,
    })),
  };
  const candidates = roster[group];
  const heroes = [...roster.presets, ...roster.archetypes, ...roster.roster];
  function toggle(key: string) {
    setSelected((ids) => (ids.includes(key) ? ids.filter((id) => id !== key) : ids.length < 4 ? [...ids, key] : ids));
  }
  // Use the real roster and seed for both the drawn map and the run, without saving a preview.
  const previewSeed = useDeferredValue(seed.trim());
  const preview = useMemo(() => {
    if (!selected.length || !previewSeed) return;
    try {
      const party = selected.map((id) => {
        const preset = ALL_BATTLE_PRESETS.find((p) => p.id === id);
        if (preset) {
          const draft = createArchetypeDraft(preset.id, content, { level: level === 'ascending' ? 3 : level });
          draft.name = appT(lang)(`ui.archetype.${preset.id}`);
          return draft;
        }
        const hero = custom.find((h) => `custom:${h.id}` === id);
        if (!hero) throw new Error('tower.noHero');
        return hero;
      });
      const run = createTowerRun({ party, seed: previewSeed, difficulty, startLevel: level }, content);
      return { run, floor: generateTowerFloor(run, content) };
    } catch {
      return undefined;
    }
  }, [selected, previewSeed, lang, custom, level, difficulty, content]);
  return (
    <div className="tw-stage tw-setup tw-settings">
      <section className="tw-panel tw-roster">
        <div className="tw-row">
          <h2>{t('heroes')}</h2>
          <b>{selected.length} / 4</b>
        </div>
        <div className="tw-tabs">
          {groups.map((id) => (
            <button key={id} type="button" aria-pressed={group === id} onClick={() => setGroup(id)}>
              {t(id)}
            </button>
          ))}
        </div>
        <div className="tw-picks" key={group}>
          {!candidates.length && <p>{t('noHeroes')}</p>}
          {candidates.map((h) => {
            const picked = selected.includes(h.id);
            return (
              <button
                type="button"
                className="tw-pick"
                key={h.id}
                aria-pressed={picked}
                disabled={!picked && selected.length >= 4}
                onClick={() => toggle(h.id)}
              >
                <Portrait id={h.portrait} />
                <span>
                  <strong>{h.name}</strong>
                  <small>{className(h.classId, lang)}</small>
                </span>
                <b aria-hidden="true">{picked ? <Glyph name="check" /> : '+'}</b>
              </button>
            );
          })}
        </div>
        <small>{t(selected.length === 4 ? 'full' : 'pick')}</small>
      </section>
      <section className="tw-lobby">
        <div className="tw-heading">
          <div className="tw-crest">
            <Glyph name="crown" />
          </div>
          <h2>{t('prepare')}</h2>
          <p>{t('intro')}</p>
        </div>
        <div className="tw-party">
          {['I', 'II', 'III', 'IV'].map((number, i) => {
            const h = heroes.find((hero) => hero.id === selected[i]);
            if (!h)
              return (
                <div className="tw-slot tw-vacant" aria-hidden="true" key={number}>
                  <Glyph name="inspiration" />
                  {number}
                </div>
              );
            return (
              <button
                type="button"
                className="tw-slot"
                key={h.id}
                title={`${t('remove')} · ${h.name}`}
                aria-label={`${t('remove')} · ${h.name}`}
                onClick={() => toggle(h.id)}
              >
                <Portrait id={h.portrait} />
                <span className="tw-dismiss">
                  <Glyph name="close" />
                </span>
                <strong>{h.name}</strong>
                <small>{className(h.classId, lang)}</small>
              </button>
            );
          })}
        </div>
        <div className="tw-panel tw-options">
          <h3>{t('settings')}</h3>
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
          <fieldset className="tw-levels">
            <legend>{t('startLevel')}</legend>
            <button type="button" aria-pressed={level === 'ascending'} onClick={() => setLevel('ascending')}>
              {t('ascending')}
            </button>
            {Array.from({ length: MAX_PLAYABLE_LEVEL }, (_, i) => i + 1).map((value) => (
              <button
                key={value}
                type="button"
                data-tower-level={value}
                aria-label={`${t('level')} ${value} · ${t('fixed')}`}
                aria-pressed={level === value}
                disabled={value < 3}
                onClick={() => setLevel(value)}
              >
                {value}
              </button>
            ))}
          </fieldset>
          <small>{level === 'ascending' ? t('levels') : t('fixedHint')}</small>
          <div className="tw-key">
            <label>
              {t('seed')}
              <input maxLength={128} value={seed} onChange={(e) => setSeed(e.target.value)} />
            </label>
            <button type="button" aria-label={t('roll')} title={t('roll')} onClick={() => setSeed(newSeed())}>
              <Glyph name="dice" />
            </button>
          </div>
        </div>
      </section>
      <section className="tw-panel tw-preview">
        <div className="tw-preview-body">
          <h3>{t('preview')}</h3>
          {preview ? (
            <>
              <h2>{biome(preview.floor.biome)}</h2>
              <div className="tw-meta">
                {trial(preview.floor.theme)} · {t('threat')} {preview.floor.threat.toLocaleString(lang)}
              </div>
              <SpireMinimap def={preview.floor.spireMap} lang={lang} />
            </>
          ) : (
            <p role="status">{t(!selected.length ? 'pick' : !previewSeed ? 'missingSeed' : 'error')}</p>
          )}
        </div>
        <footer className="tw-launch">
          <button
            className="tw-primary"
            type="button"
            disabled={!preview || previewSeed !== seed.trim()}
            onClick={() => preview && begin(preview.run)}
          >
            {t('begin')} <Glyph name="daggers" />
          </button>
        </footer>
      </section>
    </div>
  );
}

function Spire({ lang, run }: PanelProps) {
  const { t, trial, biome } = towerLoc(lang);
  const numbers = Array.from({ length: 7 }, (_, i) => Math.max(7, run.floor) - i);
  return (
    <section className="tw-panel tw-spire">
      <h2>{t('ascent')}</h2>
      <ol reversed>
        <li className="tw-infinite">
          <b>∞</b>
          <strong>{t('endless')}</strong>
        </li>
        {numbers.map((n) => {
          const f = towerFloorPlan(run, appContent(), n);
          const current = n === run.floor;
          const past = n < run.floor || (current && run.phase !== 'ready');
          return (
            <li key={n} aria-current={current ? 'step' : undefined} className={past ? 'tw-past' : ''}>
              <b>{past ? <Glyph name="check" title={t('passed')} /> : n}</b>
              <div>
                <strong>
                  {past && `${n} · `}
                  {trial(f.theme)} {f.boss && <Glyph name="crown" title={t('boss')} />}
                </strong>
                <small>{biome(f.biome)}</small>
                <span className="tw-threat">
                  {t('threat')} {f.threat.toLocaleString(lang)}
                </span>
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
          <details key={id} className={`tw-${TOWER_BOONS[id]}`}>
            <summary>
              <Relic id={id} />
              {name}
              {count > 1 ? ` ×${count}` : ''}
            </summary>
            <small>{hint}</small>
          </details>
        );
      })}
    </div>
  );
}
function Squad({ lang, run, retire }: PanelProps & { retire: () => void }) {
  const { t } = towerLoc(lang);
  const tr = appT(lang);
  return (
    <section className="tw-panel tw-squad">
      <div className="tw-row">
        <h2>{t('squad')}</h2>
        <b>{t(run.difficulty)}</b>
      </div>
      <div className="tw-members">
        {run.party.map((h) => {
          const slots = h.resources.spellSlot;
          const potions =
            h.draft.consumables.filter((id) => id === POTION).length +
            (h.draft.magicItems?.filter((id) => id.startsWith('potionOf')).length ?? 0);
          return (
            <div key={h.slotId} className="tw-card">
              <Portrait id={h.draft.appearance.portraitId} />
              <div>
                <strong title={h.draft.name}>{h.draft.name}</strong>
                <small>
                  {className(h.draft.classId, lang)} · {t('level')} {h.draft.level}
                </small>
                <div className="tw-health">
                  <meter min="0" max={h.maxHp} value={h.hp} aria-label={`${h.draft.name} · ${t('hp')}`} />
                  <span>
                    {h.hp}/{h.maxHp} {t('hp')}
                  </span>
                </div>
              </div>
              <small className="tw-resources">
                <span>
                  <Glyph name="potion" title={t('potions')} /> {potions}
                </span>
                <span>
                  <Glyph name="die" title={t('dice')} /> {h.draft.level - h.hitDiceSpent}/{h.draft.level}
                </span>
                {slots && (
                  <span title={slots.byLevel?.join(' / ')}>
                    <Glyph name="sparkles" />
                    {t('slots')} {slots.current}/{slots.max}
                  </span>
                )}
                {Object.entries(h.resources).map(([id, pool]) => {
                  const resource = appContent().resources[id];
                  if (
                    !resource ||
                    id === 'spellSlot' ||
                    !pool.max ||
                    pool.current === pool.max ||
                    !tr.has(resource.name)
                  )
                    return null;
                  return (
                    <span key={id}>
                      {tr(resource.name)} {pool.current}/{pool.max}
                    </span>
                  );
                })}
              </small>
            </div>
          );
        })}
      </div>
      <h3>
        {t('spoils')} · {run.boons.length}
      </h3>
      {run.boons.length ? <BoonList lang={lang} ids={run.boons} /> : <small>{t('noBoons')}</small>}
      <div className="tw-stats">
        {t('score')} {run.score.toLocaleString(lang)} · {t('turns')} {run.turns}
      </div>
      {run.phase !== 'summit' && (
        <button className="tw-retire" type="button" onClick={retire}>
          {t('retire')}
        </button>
      )}
    </section>
  );
}
function Overlay({
  lang,
  title,
  close,
  children,
}: {
  lang: Lang;
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return (
    <dialog className="tw-panel tw-modal" ref={dialog} aria-label={title} onCancel={close}>
      <div className="tw-row">
        <h2>{title}</h2>
        <button type="button" aria-label={towerLoc(lang).t('close')} onClick={close}>
          <Glyph name="close" />
        </button>
      </div>
      <div className="tw-scroll">{children}</div>
    </dialog>
  );
}
function Records({ lang, records }: { lang: Lang; records: TowerRecord[] }) {
  const { t } = towerLoc(lang);
  return (
    <>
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
    </>
  );
}
function Rewards({ lang, run, change }: PanelProps & { change: Change }) {
  const { t, boon } = towerLoc(lang);
  const rewards = run.phase === 'boon';
  return (
    <section className={`tw-rewards tw-heading${rewards ? '' : ' tw-sanctuary'}`}>
      <h3>
        {t('floor')} {run.floor} · {t('passed')}
      </h3>
      <h2>{t(rewards ? 'boons' : 'shrine')}</h2>
      <p>{t(rewards ? 'pickOne' : 'chooseRite')}</p>
      <div className="tw-choices" key={run.phase}>
        {rewards
          ? towerBoonChoices(run).map((id) => {
              const rarity = TOWER_BOONS[id];
              const [title, hint] = boon(id);
              return (
                <button
                  type="button"
                  key={id}
                  className={`tw-${rarity}`}
                  onClick={() => change(chooseTowerBoon(run, id, appContent()))}
                >
                  <i>
                    <Relic id={id} />
                  </i>
                  <small>{t(rarity)}</small>
                  <strong>{title}</strong>
                  <span>{hint}</span>
                  {(id === 'wisdom' || id === 'crown') && (
                    <small>
                      {run.party
                        .map(
                          ({ draft }) =>
                            `${draft.name}: ${draft.level} → ${Math.min(MAX_PLAYABLE_LEVEL, draft.level + (id === 'wisdom' ? 1 : 2))}`,
                        )
                        .join(' · ')}
                    </small>
                  )}
                </button>
              );
            })
          : (['rest', 'brew', 'ritual'] as const).map((id) => (
              <button
                type="button"
                key={id}
                disabled={!shrineAvailable(run, id)}
                onClick={() => change(chooseTowerShrine(run, id, appContent()))}
              >
                <i>
                  <Relic id={id} />
                </i>
                <strong>{t(id)}</strong>
                <span>{t(`${id}Hint`)}</span>
              </button>
            ))}
      </div>
    </section>
  );
}
function Result({ lang, run, change, again }: PanelProps & { change: Change; again: () => void }) {
  const { t } = towerLoc(lang);
  const summit = run.phase === 'summit';
  return (
    <section className="tw-panel tw-heading tw-result">
      <div className="tw-crest">
        <Glyph name={run.phase === 'fallen' ? 'skull' : 'crown'} />
      </div>
      <h2>{t(summit ? 'summit' : run.phase === 'fallen' ? 'fallen' : 'retired')}</h2>
      <h3>
        {t('floor')} {run.floor} · {t('score')} {run.score.toLocaleString(lang)} · {t('turns')} {run.turns}
      </h3>
      <div className="tw-faces">
        {run.party.map((h) => (
          <Portrait key={h.slotId} id={h.draft.appearance.portraitId} />
        ))}
      </div>
      {summit ? (
        <>
          <p>{t('triumph')}</p>
          <button className="tw-primary" type="button" onClick={() => change(continueAboveSpire(run))}>
            {t('endless')} ∞
          </button>
          <button type="button" onClick={() => change(retireTowerRun(run))}>
            {t('retire')}
          </button>
        </>
      ) : (
        <>
          <BoonList lang={lang} ids={run.boons} />
          <button className="tw-primary" type="button" onClick={again}>
            {t('again')}
          </button>
        </>
      )}
    </section>
  );
}
function FloorPanel({
  lang,
  run,
  launch,
  resuming,
}: PanelProps & { launch: (scout: boolean) => void; resuming: boolean }) {
  const { t, trial, biome, lore, law } = towerLoc(lang);
  const floor = useMemo(() => generateTowerFloor(run, appContent()), [run]);
  const guards = [...new Set(floor.foes.map((e) => e.templateId))].map(
    (id) => `${creatureName(appT(lang), id)} ×${floor.foes.filter((e) => e.templateId === id).length}`,
  );
  return (
    <section className="tw-battle">
      <div className="tw-banner tw-heading">
        <h2>
          <span>
            {t('floor')} {run.floor} · {trial(floor.theme)}
          </span>
          {biome(floor.biome)}
        </h2>
        <p>{lore(floor.biome)}</p>
      </div>
      <SpireMinimap def={floor.spireMap} lang={lang} />
      <div className="tw-brief">
        <p>
          <b>{t('law')}</b> {law(floor.law)}
        </p>
        <p>
          <b>{t('guards')}</b> {guards.join(' · ')}
        </p>
      </div>
      <div className="tw-entry">
        <button type="button" title={t('scoutHint')} onClick={() => launch(true)}>
          <Glyph name="eye" />
          {t('scout')}
        </button>
        <button type="button" className="tw-primary" onClick={() => launch(false)}>
          {t(resuming ? 'resume' : 'enter')} <Glyph name="daggers" />
        </button>
      </div>
    </section>
  );
}

// Keep a blocked-storage run alive through host → tower remounts in this tab.
let unsaved: TowerArchive | undefined;
export function TowerScreen({ lang = 'ru', onBack, onLang, onLaunchFloor }: TowerScreenProps) {
  const content = appContent();
  const { t } = towerLoc(lang);
  const [slot] = useState(() => readTowerSlot(content));
  const [archive, setArchive] = useState<TowerArchive>(() => unsaved ?? slot.archive);
  const [finished, setFinished] = useState<TowerRunState>();
  const [overlay, setOverlay] = useState<'hall' | 'guide' | 'retire'>();
  const [seed, setSeed] = useState(newSeed);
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
  const stage = finished ?? run;
  useLayoutEffect(() => {
    if (stage?.phase && stage.floor && !root.current?.closest('[hidden]'))
      window.scrollTo({ top: 0, behavior: 'auto' });
  }, [stage?.phase, stage?.floor]);
  useEffect(() => {
    // The host keeps this page mounted but hidden for the duration of a battle.
    if (root.current?.closest('[hidden]')) return;
    document.documentElement.lang = lang;
    document.title = `${t('title')} · ${t('academy')}`;
  });
  function change(next: TowerRunState) {
    const updated = updateTowerArchive(archive, next);
    unsaved = persistTowerSlot(updated, content) ? undefined : updated;
    setSaveError(!!unsaved);
    setArchive(updated);
    setFinished(updated.active ? undefined : next);
    setOverlay(undefined);
    setError(false);
    setResuming(false);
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
  const close = () => setOverlay(undefined);
  const reroll = !stage || (run?.floor === 1 && run.phase === 'ready');
  return (
    <main className="tw" lang={lang} ref={root} data-biome={spireBiome(stage?.floor ?? 1)}>
      <Scene />
      <header className="tw-bar">
        <button type="button" onClick={onBack}>
          ← {t('back')}
        </button>
        <h1>
          <Glyph name="crown" />
          {t('tower')}
        </h1>
        <div className="tw-seed" data-active={!!stage}>
          <span title={`${t('seed')} · ${stage?.seed ?? seed}`}>{stage?.seed ?? seed}</span>
          {reroll && (
            <button
              type="button"
              title={t(run ? 'redrawHint' : 'roll')}
              aria-label={t(run ? 'redraw' : 'roll')}
              onClick={() => (run ? change({ ...run, seed: newSeed() }) : setSeed(newSeed()))}
            >
              <Glyph name="dice" />
            </button>
          )}
        </div>
        <button type="button" aria-label={t('guide')} title={t('guide')} onClick={() => setOverlay('guide')}>
          <Glyph name="book" />
        </button>
        <button type="button" onClick={() => setOverlay('hall')}>
          <Glyph name="scroll" />
          {t('hall')}
        </button>
        {onLang && (
          <button type="button" onClick={() => onLang(lang === 'ru' ? 'en' : 'ru')}>
            {lang === 'ru' ? 'EN' : 'RU'}
          </button>
        )}
      </header>
      {slot.damaged && !stage && (
        <div role="alert">
          {lang === 'ru'
            ? 'Архив повреждён. Перед новой записью сохраним копию для восстановления.'
            : 'Damaged archive. A recovery copy will be kept before saving a new run.'}
        </div>
      )}
      {(saveError || error) && (
        <div role="alert">
          {saveError && t('saveError')} {error && t('error')}
        </div>
      )}
      {stage && (finished || stage.phase === 'summit') ? (
        <Result
          lang={lang}
          run={stage}
          change={change}
          again={() => {
            setFinished(undefined);
            setSeed(newSeed());
          }}
        />
      ) : run ? (
        <div className="tw-stage tw-run">
          {run.phase === 'ready' ? (
            <>
              <Spire lang={lang} run={run} />
              <FloorPanel run={run} lang={lang} launch={launch} resuming={resuming} />
            </>
          ) : (
            <Rewards run={run} lang={lang} change={change} />
          )}
          <Squad lang={lang} run={run} retire={() => setOverlay('retire')} />
        </div>
      ) : (
        <Setup lang={lang} begin={change} seed={seed} setSeed={setSeed} />
      )}
      {overlay && (
        <Overlay lang={lang} title={t(overlay)} close={close}>
          {overlay === 'hall' ? (
            <Records lang={lang} records={archive.records} />
          ) : overlay === 'guide' ? (
            <>
              <p>{t('rules')}</p>
              <h3>{t('scout')}</h3>
              <p>{t('scoutHint')}</p>
              <small>{t('scoreHint')}</small>
            </>
          ) : (
            run && (
              <>
                <p>{t('confirm')}</p>
                <div className="tw-entry">
                  <button type="button" onClick={close}>
                    {t('cancel')}
                  </button>
                  <button type="button" onClick={() => change(retireTowerRun(run))}>
                    {t('yes')}
                  </button>
                </div>
              </>
            )
          )}
        </Overlay>
      )}
    </main>
  );
}
