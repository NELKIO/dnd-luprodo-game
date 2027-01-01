import { type BattleConfig, computeCharacterPreview, computeTemplateStats, listCustomCharacters } from '@luprodo/game';
import { Glyph, type Lang, type Translate } from '@luprodo/ui';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { assetUrl } from '../baseUrl';
import { portraitUrl } from '../battle/battlePortrait';
import { appContent, appT } from '../content';
import { CONDITIONS } from '../creator/sheetSession';
import { type DmKey, dmLoc } from '../i18n/dmLoc';
import { routeSearch } from '../url';
import { Projection } from './DmProjector';
import { hostDesk } from './dmChannel';
import {
  aliasFor,
  buildPublicFrame,
  type DeskState,
  freshId,
  MAX_PARTICIPANTS,
  moveTied,
  newDesk,
  type Participant,
  type PublicRoll,
  participant,
  revealRoll,
  sortInitiative,
  stepTurn,
  withParticipants,
} from './dmTypes';
import { EncounterPanel } from './EncounterPanel';
import { DicePanel, ReferencePanel, SpotlightPanel } from './QuickPanels';
import { canConcentrate, changeHp, rollMonsterInitiative, toggleCondition } from './tabletopTracker';
import './dm.css';

function NumberField({
  label,
  value,
  min = 0,
  max = 99999,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  change(n: number): void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          if (e.target.validity.badInput) return;
          change(Math.max(min, Math.min(max, Math.trunc(Number(e.target.value)))));
        }}
      />
    </label>
  );
}

function Recruit({ t, add, count }: { t: Translate; add(p: Participant): void; count: number }) {
  const content = appContent();
  const [roster, setRoster] = useState(() => listCustomCharacters(undefined, content));
  useEffect(() => {
    const refresh = () => setRoster(listCustomCharacters(undefined, content));
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [content]);
  const [choice, setChoice] = useState('');
  const [name, setName] = useState('');
  const [hidden, setHidden] = useState(false);
  const hero = roster.find((d) => `hero:${d.id}` === choice);
  const creature = content.creatures[choice];
  return (
    <form
      className="dm-panel dm-recruit"
      onSubmit={(e) => {
        e.preventDefault();
        let p: Participant;
        if (hero) {
          const stats = computeCharacterPreview(hero, content);
          p = participant(hero.name, stats.maxHp, stats.ac, hero.appearance.portraitId);
        } else if (creature) {
          const stats = computeTemplateStats(creature.id, content);
          p = {
            ...participant(t(creature.name), creature.hp.max, stats?.ac, creature.portrait),
            monster: creature.kind === 'monster',
            dexMod: Math.floor((creature.abilities.dex - 10) / 2),
          };
        } else {
          if (!name.trim()) return;
          p = participant(name.trim());
          setName('');
        }
        add({ ...p, hidden });
      }}
    >
      <h2>
        {t('ui.dm.roster')} · {count}/{MAX_PARTICIPANTS}
      </h2>
      <select aria-label={t('ui.dm.source')} value={choice} onChange={(e) => setChoice(e.target.value)}>
        <option value="">{t('ui.dm.manual')}</option>
        {roster.length > 0 && (
          <optgroup label={t('ui.dm.heroes')}>
            {roster.map((d) => (
              <option key={d.id} value={`hero:${d.id}`}>
                {d.name} · {d.level}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label={t('ui.dm.bestiary')}>
          {Object.values(content.creatures)
            .filter((c) => !c.tags?.includes('summon') && !c.summonScaling && !/^(?:echo\d+_|poly[A-Z])/.test(c.id))
            .sort((a, b) => t(a.name).localeCompare(t(b.name), t.lang))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {t(c.name)}
              </option>
            ))}
        </optgroup>
      </select>
      {!(hero || creature) && (
        <input
          required
          maxLength={60}
          placeholder={t('ui.dm.private')}
          aria-label={t('ui.dm.private')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <label className="dm-check">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        {t('ui.dm.addHidden')}
      </label>
      <button className="dm-gold" type="submit" disabled={count >= MAX_PARTICIPANTS || !(choice || name.trim())}>
        ＋ {t('ui.dm.add')}
      </button>
    </form>
  );
}

function ProjectorControls({
  id,
  t,
  connected,
  openSettings,
}: {
  id: string;
  t: Translate;
  connected: boolean;
  openSettings(): void;
}) {
  const [blocked, setBlocked] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = `?page=dm-projector&desk=${id}&lang=${t.lang}`;
  const link = new URL(url, window.location.href).href;
  return (
    <div className="dm-projector-controls">
      <button type="button" className="dm-sync" data-connected={connected} onClick={openSettings}>
        {dmLoc(t.lang, connected ? 'connected' : 'disconnected')}
      </button>
      <button
        type="button"
        aria-label={t('ui.dm.open')}
        onClick={() => {
          try {
            const popup = window.open(url, `dm-${id}`, 'popup,width=1280,height=720');
            if (popup) popup.opener = null;
            setBlocked(!popup);
          } catch {
            setBlocked(true);
          }
        }}
      >
        <Glyph name="eye" />
        {dmLoc(t.lang, 'open')}
      </button>
      {blocked && (
        <div className="dm-panel dm-blocked">
          <button type="button" aria-label={t('ui.saves.close')} onClick={() => setBlocked(false)}>
            ×
          </button>
          <small role="alert">{t('ui.dm.blocked')}</small>
          <input aria-label={t('ui.dm.screen')} readOnly value={link} onFocus={(e) => e.target.select()} />
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {t(copied ? 'ui.dm.copied' : 'ui.dm.copy')}
          </button>
        </div>
      )}
    </div>
  );
}

type Update = (change: (desk: DeskState) => DeskState) => void;
function Slot({
  t,
  desk,
  p,
  index,
  update,
}: {
  t: Translate;
  desk: DeskState;
  p: Participant;
  index: number;
  update: Update;
}) {
  const { participants } = desk;
  const l = (key: DmKey) => dmLoc(t.lang, key);
  const [amount, setAmount] = useState(1);
  const [duration, setDuration] = useState(0);
  const visibleIndex = participants.filter((row) => !row.hidden).indexOf(p);
  const edit = (patch: Partial<Participant>) =>
    update((d) =>
      withParticipants(
        d,
        d.participants.map((row) => (row.publicId === p.publicId ? { ...row, ...patch } : row)),
      ),
    );
  return (
    <article
      className="dm-panel dm-slot"
      id={`dm-slot-${p.publicId}`}
      data-hidden={p.hidden}
      aria-current={p.publicId === desk.active}
    >
      <div className="dm-row dm-slot-title">
        <b>
          {index + 1} · {p.name}
        </b>
        {p.hidden && (
          <span>
            <Glyph name="stealth" />
            {l('hidden')}
          </span>
        )}
        {desk.active === p.publicId && (
          <span>
            <Glyph name="daggers" />
            {l('current')}
          </span>
        )}
        <span className="dm-health">
          <Glyph name="heart" />
          {p.hp} / {p.maxHp}
        </span>
      </div>
      <div className="dm-row dm-stats">
        {p.portrait && <img alt="" src={portraitUrl(p.portrait)} />}
        <label>
          {t('ui.dm.private')}
          <input maxLength={60} value={p.name} onChange={(e) => edit({ name: e.target.value })} />
        </label>
        <label>
          {t('ui.dm.alias')}
          <input
            maxLength={36}
            value={p.alias}
            disabled={p.revealed}
            placeholder={visibleIndex < 0 ? '—' : aliasFor(desk, visibleIndex)}
            onChange={(e) => edit({ alias: e.target.value })}
          />
        </label>
        <NumberField
          label={t('ui.creator.stat.init')}
          value={p.initiative}
          min={-99}
          max={999}
          change={(initiative) => edit({ initiative })}
        />
        <NumberField
          label={t('ui.creator.stat.hp')}
          value={p.hp}
          max={p.maxHp}
          change={(hp) => edit(hp ? { hp } : { hp, concentrating: false, saves: [] })}
        />
        <NumberField
          label={t('ui.dm.max')}
          value={p.maxHp}
          min={1}
          change={(maxHp) => edit({ maxHp, hp: p.hp === p.maxHp ? maxHp : Math.min(p.hp, maxHp) })}
        />
        <NumberField label={t('ui.creator.stat.ac')} value={p.ac} max={999} change={(ac) => edit({ ac })} />
        <NumberField label={l('temp')} value={p.tempHp ?? 0} change={(tempHp) => edit({ tempHp })} />
      </div>
      <div className="dm-row dm-combat">
        {[-5, -10, 5].map((n) => (
          <button
            key={n}
            className={n > 0 ? 'dm-heal' : 'dm-damage'}
            type="button"
            onClick={() => edit(changeHp(p, n))}
          >
            {n > 0 ? `+${n}` : n}
          </button>
        ))}
        <NumberField label={l('amount')} min={1} value={amount} change={setAmount} />
        <button className="dm-damage" type="button" onClick={() => edit(changeHp(p, -amount))}>
          − {l('damage')}
        </button>
        <button className="dm-heal" type="button" onClick={() => edit(changeHp(p, amount))}>
          + {l('heal')}
        </button>
        <label className="dm-check">
          <input
            type="checkbox"
            checked={!!p.concentrating}
            disabled={!canConcentrate(p)}
            onChange={(e) => edit({ concentrating: e.target.checked, saves: [] })}
          />
          {l('focus')}
        </label>
        {!!p.saves?.length && (
          <div className="dm-row dm-save" role="status">
            <strong>
              {l('save')} {p.saves.join(' · ')}
            </strong>
            <button type="button" onClick={() => edit({ saves: p.saves?.slice(1) })}>
              {l('pass')}
            </button>
            <button type="button" onClick={() => edit({ saves: [], concentrating: false })}>
              {l('fail')}
            </button>
          </div>
        )}
      </div>
      <div className="dm-row">
        <button type="button" aria-pressed={p.revealed} onClick={() => edit({ revealed: !p.revealed })}>
          {t(p.revealed ? 'ui.dm.mask' : 'ui.dm.reveal')}
        </button>
        <button type="button" aria-pressed={p.hidden} onClick={() => edit({ hidden: !p.hidden })}>
          <Glyph name={p.hidden ? 'eye' : 'stealth'} />
          {t(p.hidden ? 'ui.dm.show' : 'ui.dm.hide')}
        </button>
        <label className="dm-check">
          <input type="checkbox" checked={!!p.monster} onChange={(e) => edit({ monster: e.target.checked })} />
          {l('monster')}
        </label>
        {p.monster && (
          <NumberField
            label={l('dexMod')}
            min={-10}
            max={20}
            value={p.dexMod ?? 0}
            change={(dexMod) => edit({ dexMod })}
          />
        )}
        {p.portrait && (
          <label className="dm-check">
            <input
              type="checkbox"
              disabled={p.revealed}
              checked={p.revealed || p.showPortrait}
              onChange={(e) => edit({ showPortrait: e.target.checked })}
            />
            {t('ui.creator.portrait')}
          </label>
        )}
        {([-1, 1] as const).map((dir) => (
          <button
            type="button"
            key={dir}
            aria-label={t(dir < 0 ? 'ui.dm.up' : 'ui.dm.downOrder')}
            disabled={participants[index + dir]?.initiative !== p.initiative}
            onClick={() => update((d) => moveTied(d, index, dir))}
          >
            {dir < 0 ? '↑' : '↓'}
          </button>
        ))}
        <button
          type="button"
          className="dm-remove"
          aria-label={t('ui.creator.delete')}
          onClick={() => {
            if (window.confirm(t('ui.dm.remove', { name: p.name })))
              update((d) =>
                withParticipants(
                  d,
                  d.participants.filter((row) => row.publicId !== p.publicId),
                ),
              );
          }}
        >
          ×
        </button>
      </div>
      <details>
        <summary>
          {t('ui.dm.badges')} ·{' '}
          {p.visibleBadges.map((id) => {
            const expiry = p.expires?.[id];
            return (
              <span className="dm-chip" key={id}>
                {t(appContent().statuses[id]?.name ?? id)}
                {expiry !== undefined && ` (${expiry - (p.turns ?? 0)})`}
              </span>
            );
          })}
          {p.note && ' ✎'}
        </summary>
        <div className="dm-row">
          <NumberField label={l('duration')} value={duration} max={999} change={setDuration} />
          <small>{l('expiry')}</small>
        </div>
        <div className="dm-row dm-conditions">
          {CONDITIONS.map((id) => {
            const active = p.visibleBadges.includes(id);
            return (
              <button
                type="button"
                key={id}
                aria-pressed={active}
                onClick={() => edit(toggleCondition(p, id, duration))}
              >
                {t(appContent().statuses[id]?.name ?? id)}
              </button>
            );
          })}
        </div>
        <textarea
          rows={2}
          placeholder={t('ui.dm.secret')}
          aria-label={t('ui.dm.secret')}
          value={p.note}
          onChange={(e) => edit({ note: e.target.value })}
        />
      </details>
    </article>
  );
}

const tabs = [
  ['builder', 'daggers'],
  ['tracker', 'hourglass'],
  ['library', 'book'],
  ['projector', 'eye'],
] as const;
type Tab = (typeof tabs)[number][0];
export function DmDesk({ lang, onLaunch3D }: { lang: Lang; onLaunch3D?(config: BattleConfig): void }) {
  const t = appT(lang);
  const l = (key: DmKey) => dmLoc(lang, key);
  const [tab, setTab] = useState<Tab>('builder');
  const [connected, setConnected] = useState(false);
  const [launchSlot, setLaunchSlot] = useState<HTMLDivElement | null>(null);
  const [tools, setTools] = useState(false);
  const [id] = useState(freshId);
  const root = useRef<HTMLElement>(null);
  function selectTab(key: Tab) {
    setTab(key);
    setTools(false);
  }
  const [initialDesk] = useState(() => newDesk(lang));
  const [desk, setDesk] = useState(initialDesk);
  function switchLanguage(next: Lang) {
    if (lang === next) return;
    // Use the app's history router without reloading the tab or losing the private desk.
    window.history.replaceState(window.history.state, '', routeSearch({ page: 'dm', lang: next }));
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }
  useEffect(() => {
    if (root.current?.closest('[hidden]')) return;
    document.documentElement.lang = lang;
    document.title = `${t('ui.dm.title')} · ${t('ui.hub.title')}`;
  });
  const host = useRef<ReturnType<typeof hostDesk> | null>(null);
  const update = useCallback<Update>((change) => setDesk((d) => ({ ...change(d), revision: d.revision + 1 })), []);
  const show = useCallback(
    (roll: PublicRoll | null) =>
      update((d) => (roll ? revealRoll(d, roll) : { ...d, revealedRoll: null, revealedDice: undefined })),
    [update],
  );
  useLayoutEffect(() => {
    host.current = hostDesk(id, initialDesk, show, setConnected);
    return () => host.current?.close();
  }, [id, initialDesk, show]);
  useLayoutEffect(() => {
    if (desk.lang !== lang) update((d) => ({ ...d, lang }));
  }, [desk.lang, lang, update]);
  useLayoutEffect(() => host.current?.update(desk), [desk]);
  const active = desk.participants.find((p) => p.publicId === desk.active);
  return (
    <main className="dm-desk" ref={root} data-tools={tools} data-tab={tab}>
      <img className="dm-stage" alt="" src={assetUrl('assets/art/panels/panel-prologue-05.webp')} />
      <header className="dm-bar">
        <a
          href={routeSearch({ page: 'hub', lang, credits: false })}
          aria-label={t('ui.game.toHub')}
          title={t('ui.game.toHub')}
        >
          ← <span>{t('ui.game.toHub')}</span>
        </a>
        <h1>
          <Glyph name="crown" />
          {l('desk')}
        </h1>
        <ProjectorControls t={t} id={id} connected={connected} openSettings={() => selectTab('projector')} />
        <fieldset className="dm-lang" aria-label={t('ui.hub.lang')}>
          {(['ru', 'en'] as const).map((code) => (
            <button
              type="button"
              lang={code}
              key={code}
              aria-pressed={lang === code}
              onClick={() => switchLanguage(code)}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </fieldset>
        <div className="dm-launch" ref={setLaunchSlot} />
        <button className="dm-mobile-tools" type="button" aria-pressed={tools} onClick={() => setTools(!tools)}>
          <Glyph name="d20" />
          {l('dice')}
        </button>
        <nav aria-label={l('console')}>
          {tabs.map(([key, icon]) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => selectTab(key)}>
              <Glyph name={icon} />
              {l(key)}
            </button>
          ))}
        </nav>
      </header>
      <div className="dm-layout">
        <aside className="dm-list dm-rail">
          <section className="dm-panel dm-quick">
            <div className="dm-row dm-heading">
              <h2>
                <Glyph name="eye" />
                {l('projector')}
              </h2>
              <small>16:9 · {id.slice(0, 5)}</small>
            </div>
            <button
              type="button"
              className="dm-curtain"
              aria-pressed={desk.curtain}
              onClick={() => update((d) => ({ ...d, curtain: !d.curtain }))}
            >
              <Glyph name={desk.curtain ? 'lock' : 'unlock'} />
              {t('ui.dm.curtain')} · {t(desk.curtain ? 'ui.dm.covered' : 'ui.dm.live')}
            </button>
            {desk.handout && (
              <button type="button" onClick={() => update((d) => ({ ...d, handout: undefined }))}>
                {l('return')}
              </button>
            )}
          </section>
          <DicePanel
            t={t}
            desk={desk}
            show={show}
            publish={(revealedDice) => update((d) => ({ ...d, handout: undefined, revealedRoll: null, revealedDice }))}
          />
        </aside>
        <div className="dm-work" hidden={tab !== 'builder'}>
          <EncounterPanel
            t={t}
            launchSlot={launchSlot}
            participants={desk.participants}
            launch={onLaunch3D}
            load={(wave) => {
              update((d) => withParticipants(d, [...d.participants, ...wave]));
              selectTab('tracker');
            }}
          />
        </div>
        <div className="dm-library" hidden={tab !== 'library'}>
          <SpotlightPanel
            t={t}
            desk={desk}
            show={(handout) => update((d) => ({ ...d, handout, revealedDice: undefined, revealedRoll: null }))}
          />
          <ReferencePanel t={t} />
        </div>
        {tab === 'projector' && (
          <section className="dm-panel dm-monitor">
            <div className="dm-row dm-heading">
              <h2>
                <Glyph name="eye" />
                {l('preview')}
              </h2>
              <span>{l(connected ? 'connected' : 'disconnected')} · 16:9</span>
            </div>
            <div className="dm-screen">
              <Projection frame={buildPublicFrame(desk)} t={t} />
            </div>
            <small>{t('ui.dm.tip')}</small>
          </section>
        )}
        <section className="dm-list dm-tracker" hidden={tab !== 'tracker'}>
          <div className="dm-row dm-panel dm-turn">
            <h2>
              {t('ui.dm.round')} {desk.round} · {active?.name || '—'}
            </h2>
            {active && (
              <button
                type="button"
                onClick={() =>
                  document.getElementById(`dm-slot-${active.publicId}`)?.scrollIntoView({ block: 'center' })
                }
              >
                ↓ {l('goActive')}
              </button>
            )}
            <button
              type="button"
              disabled={!active || stepTurn(desk, -1) === desk}
              onClick={() => update((d) => stepTurn(d, -1))}
            >
              ← {t('ui.dm.prev')}
            </button>
            <button
              className="dm-gold"
              type="button"
              onClick={() => {
                if (active) update((d) => stepTurn(d, 1));
                else if (window.confirm(t('ui.dm.skip')))
                  update((d) => ({ ...d, round: d.round + 1, revealedRoll: null, revealedDice: undefined }));
              }}
            >
              {t('ui.dm.next')} →
            </button>
          </div>
          <Recruit
            t={t}
            count={desk.participants.length}
            add={(p) => update((d) => withParticipants(d, [...d.participants, p]))}
          />
          <div className="dm-row dm-order">
            <h2>{t('ui.dm.order')}</h2>
            <button
              type="button"
              disabled={!desk.participants.some((p) => p.monster)}
              onClick={() => {
                const rows = rollMonsterInitiative(desk.participants);
                update((d) => sortInitiative(withParticipants(d, rows)));
              }}
            >
              {dmLoc(lang, 'rollAll')}
            </button>
            <button type="button" disabled={!active} onClick={() => update(sortInitiative)}>
              {t('ui.dm.sort')}
            </button>
          </div>
          <small>{dmLoc(lang, 'secrecy')}</small>
          {!desk.participants.length && (
            <div className="dm-empty">
              <div className="dm-seal" aria-hidden="true">
                ✦
              </div>
              {t('ui.dm.empty')}
            </div>
          )}
          {desk.participants.map((p, index) => (
            <Slot key={p.publicId} {...{ t, p, index, desk, update }} />
          ))}
        </section>
      </div>
    </main>
  );
}
