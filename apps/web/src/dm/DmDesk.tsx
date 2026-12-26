import { computeCharacterPreview, computeTemplateStats, listCustomCharacters } from '@luprodo/game';
import type { Lang, Translate } from '@luprodo/ui';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appContent, appT, portraitUrl } from '../content';
import { CONDITIONS, rollD20 } from '../creator/sheetSession';
import { RollLine } from './DmProjector';
import { hostDesk } from './dmChannel';
import {
  aliasFor,
  CAPTIONS,
  type Caption,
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
      className="dm-panel"
      onSubmit={(e) => {
        e.preventDefault();
        let p: Participant;
        if (hero) {
          const stats = computeCharacterPreview(hero, content);
          p = participant(hero.name, stats.maxHp, stats.ac, hero.appearance.portraitId);
        } else if (creature) {
          const stats = computeTemplateStats(creature.id, content);
          p = participant(t(creature.name), creature.hp.max, stats?.ac, creature.portrait);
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

function DicePanel({ t, desk, show }: { t: Translate; desk: DeskState; show(roll: PublicRoll | null): void }) {
  const [mod, setMod] = useState(0);
  const [caption, setCaption] = useState<Caption>('attack');
  const [roll, setRoll] = useState<PublicRoll | null>(null);
  return (
    <section className="dm-panel">
      <h2>{t('ui.dm.dice')}</h2>
      <div className="dm-row">
        <select aria-label={t('ui.dm.caption')} value={caption} onChange={(e) => setCaption(e.target.value as Caption)}>
          {CAPTIONS.map((id) => (
            <option key={id} value={id}>
              {t(`ui.dm.roll.${id}`)}
            </option>
          ))}
        </select>
        <NumberField label="±" value={mod} min={-99} max={99} change={setMod} />
      </div>
      <button
        type="button"
        onClick={() => {
          const { natural, total } = rollD20(mod);
          setRoll({ caption, kept: natural, total });
        }}
      >
        {t('ui.sheet.throw')} d20
      </button>
      {roll && (
        <>
          <RollLine t={t} roll={roll} />
          <button type="button" className="dm-gold" onClick={() => show(roll)}>
            {t('ui.dm.revealRoll')}
          </button>
        </>
      )}
      {desk.revealedRoll && (
        <button type="button" onClick={() => show(null)}>
          × {t('ui.dm.clearRoll')}
        </button>
      )}
      {desk.history.length > 0 && (
        <details open>
          <summary>{t('ui.dm.history')}</summary>
          {desk.history.map((item) => (
            <button type="button" key={item.id} onClick={() => show(item)}>
              ↗ <RollLine t={t} roll={item} />
            </button>
          ))}
        </details>
      )}
    </section>
  );
}

function ProjectorControls({ id, t }: { id: string; t: Translate }) {
  const [blocked, setBlocked] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = `?page=dm-projector&desk=${id}&lang=${t.lang}`;
  const link = new URL(url, window.location.href).href;
  return (
    <section className="dm-panel">
      <h2>
        {t('ui.dm.screen')} · {id.slice(0, 5)}
      </h2>
      <button
        type="button"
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
        {t('ui.dm.open')}
      </button>
      {blocked && (
        <>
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
        </>
      )}
      <small>{t('ui.dm.tip')}</small>
    </section>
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
  const visibleIndex = participants.filter((row) => !row.hidden).indexOf(p);
  const edit = (patch: Partial<Participant>) =>
    update((d) =>
      withParticipants(
        d,
        d.participants.map((row) => (row.publicId === p.publicId ? { ...row, ...patch } : row)),
      ),
    );
  return (
    <article className="dm-panel dm-slot" data-hidden={p.hidden} aria-current={p.publicId === desk.active}>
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
        <NumberField label={t('ui.creator.stat.hp')} value={p.hp} max={p.maxHp} change={(hp) => edit({ hp })} />
        <NumberField
          label={t('ui.dm.max')}
          value={p.maxHp}
          min={1}
          change={(maxHp) => edit({ maxHp, hp: p.hp === p.maxHp ? maxHp : Math.min(p.hp, maxHp) })}
        />
        <NumberField label={t('ui.creator.stat.ac')} value={p.ac} max={999} change={(ac) => edit({ ac })} />
      </div>
      <div className="dm-row">
        <button type="button" aria-pressed={p.revealed} onClick={() => edit({ revealed: !p.revealed })}>
          {t(p.revealed ? 'ui.dm.mask' : 'ui.dm.reveal')}
        </button>
        <button type="button" aria-pressed={p.hidden} onClick={() => edit({ hidden: !p.hidden })}>
          {t(p.hidden ? 'ui.dm.show' : 'ui.dm.hide')}
        </button>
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
          {p.visibleBadges.map((id) => t(appContent().statuses[id]?.name ?? id)).join(', ') || '—'}
          {p.note && ' ✎'}
        </summary>
        <div className="dm-row">
          {CONDITIONS.map((id) => {
            const active = p.visibleBadges.includes(id);
            return (
              <button
                type="button"
                key={id}
                aria-pressed={active}
                onClick={() =>
                  edit({ visibleBadges: active ? p.visibleBadges.filter((b) => b !== id) : [...p.visibleBadges, id] })
                }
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

export function DmDesk({ lang }: { lang: Lang }) {
  const t = appT(lang);
  const [id] = useState(freshId);
  const [desk, setDesk] = useState(() => newDesk(lang));
  const host = useRef<ReturnType<typeof hostDesk> | null>(null);
  const update = useCallback<Update>((change) => setDesk((d) => ({ ...change(d), revision: d.revision + 1 })), []);
  const show = useCallback(
    (roll: PublicRoll | null) => update((d) => (roll ? revealRoll(d, roll) : { ...d, revealedRoll: null })),
    [update],
  );
  useLayoutEffect(() => {
    host.current = hostDesk(id, newDesk(lang), show);
    return () => host.current?.close();
  }, [id, lang, show]);
  useLayoutEffect(() => host.current?.update(desk), [desk]);
  const active = desk.participants.find((p) => p.publicId === desk.active);
  return (
    <main className="dm-desk">
      <header>
        <h1>{t('ui.dm.title')}</h1>
        <strong>
          {t('ui.dm.round')} {desk.round} · {active?.name || '—'}
        </strong>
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
            else if (window.confirm(t('ui.dm.skip'))) update((d) => ({ ...d, round: d.round + 1, revealedRoll: null }));
          }}
        >
          {t('ui.dm.next')} →
        </button>
        <button
          type="button"
          className="dm-curtain"
          aria-pressed={desk.curtain}
          onClick={() => update((d) => ({ ...d, curtain: !d.curtain }))}
        >
          {t('ui.dm.curtain')} · {t(desk.curtain ? 'ui.dm.covered' : 'ui.dm.live')}
        </button>
      </header>
      <div className="dm-layout">
        <aside>
          <ProjectorControls t={t} id={id} />
          <Recruit
            t={t}
            count={desk.participants.length}
            add={(p) => update((d) => withParticipants(d, [...d.participants, p]))}
          />
          <DicePanel t={t} desk={desk} show={show} />
        </aside>
        <section className="dm-list">
          <div className="dm-row">
            <h2>{t('ui.dm.order')}</h2>
            <button type="button" disabled={!active} onClick={() => update(sortInitiative)}>
              {t('ui.dm.sort')}
            </button>
          </div>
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
