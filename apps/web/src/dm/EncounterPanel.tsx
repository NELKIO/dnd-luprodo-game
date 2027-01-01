import type { BattleConfig } from '@luprodo/game';
import { MAX_CHARACTER_LEVEL } from '@luprodo/rules';
import { Glyph, type Translate } from '@luprodo/ui';
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portraitUrl } from '../battle/battlePortrait';
import { appContent, signed } from '../content';
import { type DmKey, dmLoc, typeName } from '../i18n/dmLoc';
import { MAX_PARTICIPANTS, type Participant, participant } from './dmTypes';
import { buildEncounterBattleConfig, exceedsBattleLimits } from './encounterBattle';
import {
  autoWave,
  crLabel,
  type Difficulty,
  difficulty,
  type Enemy,
  encounterCatalog,
  tiers,
  waveParticipants,
  waveXp,
  xpBudget,
} from './encounterBuilder';

function Options({
  label,
  value,
  options,
  change,
  format = String,
}: {
  label: string;
  value: string;
  options: string[];
  change(value: string): void;
  format?(value: string): string;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {options.map((key) => (
          <option value={key} key={key}>
            {format(key)}
          </option>
        ))}
      </select>
    </label>
  );
}
const levels = Array.from({ length: MAX_CHARACTER_LEVEL }, (_, i) => String(i + 1));

export function EncounterPanel({
  t,
  participants,
  load,
  launch,
  launchSlot,
}: {
  launchSlot?: HTMLElement | null;
  t: Translate;
  participants: Participant[];
  load(rows: Participant[]): void;
  launch?(config: BattleConfig): void;
}) {
  const l = (key: DmKey) => dmLoc(t.lang, key);
  const catalogRef = useRef<HTMLElement>(null);
  const waveRef = useRef<HTMLElement>(null);
  const catalog = useMemo(() => encounterCatalog(appContent()), []);
  const [players, setPlayers] = useState(4);
  const [level, setLevel] = useState(1);
  const [theme, setTheme] = useState('');
  const [target, setTarget] = useState<Difficulty>('moderate');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [cr, setCr] = useState('');
  const [role, setRole] = useState('');
  const [wave, setWave] = useState<Enemy[]>([]);
  const [failed, setFailed] = useState(false);
  const [launchFailed, setLaunchFailed] = useState(false);
  const oversized = exceedsBattleLimits(players, wave.length);
  const [fill, setFill] = useState(true);
  const [hidden, setHidden] = useState(false);
  const budget = xpBudget(players, level);
  const xp = waveXp(wave);
  const tier = difficulty(xp, budget);
  const existing = participants.filter((p) => !p.monster).length;
  const missing = fill ? Math.max(0, players - existing) : 0;
  const slots = MAX_PARTICIPANTS - participants.length - missing;
  const types = ['', ...new Set(catalog.map((e) => e.type))];
  const roles = ['', ...new Set(catalog.map((e) => e.role))];
  const crs = ['', ...new Set(catalog.map((e) => crLabel(e.cr)))];
  const typeLabel = (key: string) => (key ? typeName(t.lang, key) : l('all'));
  const roleLabel = (key: string) => (key ? t(`ui.lobby.role.${key}`) : l('all'));
  const results = catalog.filter(
    (e) =>
      (!type || e.type === type) &&
      (!role || e.role === role) &&
      (!cr || crLabel(e.cr) === cr) &&
      `${t(e.name)} ${e.id}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  function replace(next: Enemy[]) {
    setWave(next);
    setFailed(false);
    setLaunchFailed(false);
  }
  function startBattle() {
    const config = buildEncounterBattleConfig({ players, level, templateIds: wave.map((e) => e.id) }, appContent(), t);
    if (config) launch?.(config);
    else setLaunchFailed(true);
  }
  return (
    <section className="dm-builder">
      {launch &&
        launchSlot &&
        wave.length > 0 &&
        createPortal(
          <button
            type="button"
            className="dm-gold"
            disabled={oversized}
            title={oversized ? l('battleLimits') : l('battleParty')}
            onClick={startBattle}
          >
            <Glyph name="daggers" />
            {l('launch')}
          </button>,
          launchSlot,
        )}
      <div className="dm-plan dm-list">
        <div className="dm-panel dm-budget" data-tier={tier}>
          <div className="dm-row dm-heading">
            <h2>
              <Glyph name="shield" />
              {l('party')}
            </h2>
            <small>D&D 2024</small>
          </div>
          <div className="dm-row dm-heading dm-total">
            <strong aria-live="polite">
              {xp} / {target === 'deadly' ? `> ${budget.high}` : budget[target]} {l('xp')}
            </strong>
            <span>{xp ? l(tier) : `${l('target')} · ${l(target)}`}</span>
          </div>
          <div className="dm-meter" aria-hidden="true">
            <div style={{ width: `${Math.min(100, (xp * 100) / budget.high)}%` }} />
            {tiers.map((id) => (
              <i key={id} style={{ insetInlineStart: `${(100 * budget[id]) / budget.high}%` }} />
            ))}
          </div>
          <div className="dm-row dm-tiers">
            {([...tiers, 'deadly'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={target === id}
                onClick={() => {
                  setTarget(id);
                  setFailed(false);
                }}
              >
                <span>{l(id)}</span>
                <b>
                  {id === 'deadly' ? `> ${budget.high}` : budget[id]} {l('xp')}
                </b>
              </button>
            ))}
          </div>
          <details className="dm-hint">
            <summary>
              {l('target')} · {l(target)}
            </summary>
            <small>
              {l('budgetNote')} {l('autoHint')}
            </small>
          </details>
          <div className="dm-row dm-filters">
            <Options
              label={l('players')}
              value={String(players)}
              options={levels.slice(0, 8)}
              change={(s) => {
                setPlayers(Number(s));
                setFailed(false);
                setLaunchFailed(false);
              }}
            />
            <Options
              label={t('ui.creator.level')}
              value={String(level)}
              options={levels}
              change={(s) => {
                setLevel(Number(s));
                setFailed(false);
                setLaunchFailed(false);
              }}
            />
            <Options
              label={l('theme')}
              value={theme}
              options={types}
              format={(id) => (id ? typeLabel(id) : l('any'))}
              change={(s) => {
                setTheme(s);
                setFailed(false);
              }}
            />
            <button
              type="button"
              className="dm-primary"
              title={l('autoHint')}
              disabled={slots <= 0}
              onClick={() => {
                const next = autoWave(
                  catalog.filter((e) => !theme || e.type === theme),
                  players,
                  level,
                  target,
                  slots,
                );
                if (next.length) replace(next);
                else setFailed(true);
              }}
            >
              <Glyph name="sparkles" />
              {l('pick')}
            </button>
          </div>
          <button
            type="button"
            className="dm-jump"
            onClick={() => catalogRef.current?.scrollIntoView({ block: 'start' })}
          >
            <Glyph name="book" />
            {t('ui.dm.bestiary')} · {results.length} ↓
          </button>
          {failed && <strong role="alert">{l('noWave')}</strong>}
          {!failed && xp > 0 && tier !== target && (target === 'deadly' || xp < budget[target]) && (
            <strong role="status">{l('underTarget')}</strong>
          )}
        </div>
        <section className="dm-panel dm-assembly" ref={waveRef}>
          <div className="dm-row dm-heading">
            <h2>
              <Glyph name="daggers" />
              {l('wave')} · {wave.length}
            </h2>
            <button type="button" disabled={!wave.length} onClick={() => replace([])}>
              {l('clear')}
            </button>
          </div>
          <div className="dm-members">
            {!wave.length && (
              <div className="dm-no-wave">
                <Glyph name="daggers" />
                <small>{l('noEnemies')}</small>
              </div>
            )}
            {Array.from(new Set(wave)).map((enemy) => {
              const count = wave.filter((e) => e === enemy).length;
              return (
                <div key={enemy.id} className="dm-row dm-wave">
                  {enemy.portrait && <img alt="" src={portraitUrl(enemy.portrait)} />}
                  <span>
                    {count} × {t(enemy.name)}
                    <small>
                      {count * enemy.xp} {l('xp')}
                    </small>
                  </span>
                  <button
                    type="button"
                    aria-label={`${l('decrease')} · ${t(enemy.name)}`}
                    onClick={() => replace(wave.filter((_, i) => i !== wave.indexOf(enemy)))}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    aria-label={`${l('increase')} · ${t(enemy.name)}`}
                    disabled={wave.length >= MAX_PARTICIPANTS}
                    onClick={() => replace([...wave, enemy])}
                  >
                    +
                  </button>
                </div>
              );
            })}
          </div>
          {wave.some((e) => e.cr > level) && <strong role="alert">{l('warning')}</strong>}
          <div className="dm-row">
            <label className="dm-check">
              <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />
              {l('fill')} (+{missing})
            </label>
            <label className="dm-check">
              <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
              {t('ui.dm.addHidden')}
            </label>
          </div>
          {wave.length > slots && <strong role="alert">{l('crowded')}</strong>}
          <div className="dm-row dm-wave-actions">
            <button
              className="dm-primary"
              type="button"
              disabled={!wave.length || wave.length > slots}
              onClick={() => {
                const heroes = Array.from({ length: missing }, (_, i) => {
                  const alias = `${l('player')} ${existing + i + 1}`;
                  return { ...participant(alias), alias };
                });
                load([...heroes, ...waveParticipants(wave, t, hidden)]);
                replace([]);
              }}
            >
              {l('load')} →
            </button>
            {launch && (
              <button type="button" className="dm-gold" onClick={startBattle} disabled={!wave.length || oversized}>
                {launchSlot && wave.length ? l('fight') : l('launch')}
              </button>
            )}
          </div>
          {launch &&
            (oversized ? <strong role="alert">{l('battleLimits')}</strong> : <small>{l('battleParty')}</small>)}
          {launch && launchFailed && <strong role="alert">{l('battleInvalid')}</strong>}
        </section>
      </div>
      <section className="dm-panel dm-catalog" ref={catalogRef}>
        <div
          className="dm-masthead"
          style={{ '--dm-beast': `url("${portraitUrl('crimson-dragon')}")` } as React.CSSProperties}
        >
          <h2>{t('ui.dm.bestiary')}</h2>
          <span>
            {results.length} / {catalog.length}
          </span>
          <button type="button" className="dm-jump" onClick={() => waveRef.current?.scrollIntoView({ block: 'start' })}>
            {l('wave')} · {wave.length} ↑
          </button>
        </div>
        <div className="dm-row dm-filters">
          <label className="dm-search">
            <Glyph name="search" />
            <input
              type="search"
              aria-label={l('search')}
              placeholder={l('enemySearch')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <Options label={l('type')} value={type} change={setType} options={types} format={typeLabel} />
          <Options label={t('ui.lobby.cr')} value={cr} change={setCr} options={crs} format={(id) => id || l('all')} />
          <Options label={l('role')} value={role} change={setRole} options={roles} format={roleLabel} />
        </div>
        {!results.length && <small>{l('none')}</small>}
        <div className="dm-grid">
          {results.map((e) => (
            <button
              className="dm-enemy"
              data-role={e.role}
              type="button"
              key={e.id}
              disabled={wave.length >= MAX_PARTICIPANTS}
              onClick={() => replace([...wave, e])}
            >
              {e.portrait && <img alt="" loading="lazy" src={portraitUrl(e.portrait)} />}
              <span>
                <b>{t(e.name)}</b>
                <small>
                  {t('ui.lobby.cr')} {crLabel(e.cr)} · {e.xp} {l('xp')}
                </small>
                <small>
                  {typeLabel(e.type)} · {roleLabel(e.role)}
                </small>
                <small>
                  {t('ui.creator.stat.hp')} {e.hp} · {t('ui.creator.stat.ac')} {e.ac} · {t('ui.creator.stat.init')}{' '}
                  {signed(e.dexMod)}
                </small>
              </span>
              <i aria-hidden="true">+</i>
            </button>
          ))}
        </div>
      </section>
    </section>
  );
}
