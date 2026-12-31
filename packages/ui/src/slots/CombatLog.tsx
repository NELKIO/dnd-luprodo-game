/**
 * Журнал боя (`09_ui_ux.md` §1.3): строки по событиям (показываются, когда подача дошла до их `seq`), раунды —
 * разделителями, бросок раскрывается в полный разбор `RollBreakdown` (кости d20, слагаемые, итог против КД/Сл),
 * урон — с костями и типом. «Кость с историей»: у урона — ссылка на бросок, который его вызвал.
 */
import type { CombatLogKind, CombatLogLineVM } from '@luprodo/game';
import { type CSSProperties, memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { damageRollLinks } from '../adapters/rolls';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useFocusRoll, useSessionStateValue, useUi, useUiState } from '../context';
import type { RollBreakdown } from '../gameTypes';
import { useT } from '../i18n/useT';
import { deepEqual } from '../store';
import type { SlotProps } from '../types';
import { DecisiveBonus } from './DecisiveBonus';

const KIND_GLYPH: Record<CombatLogKind, GlyphName> = {
  roll: 'd20',
  damage: 'sword',
  heal: 'heart',
  status: 'status',
  turn: 'bolt',
  round: 'star',
  combat: 'sword',
  life: 'skull',
  reaction: 'reaction',
  hazard: 'warning',
  prop: 'lock',
  item: 'bag',
  dialogue: 'scroll',
  xp: 'star',
  info: 'arrow',
};

export function outcomeKey(roll: RollBreakdown): string {
  return roll.kind === 'attack' ? `ui.combatLog.attack.${roll.outcome}` : `ui.combatLog.outcome.${roll.outcome}`;
}

function showOutcomeForLog(roll: RollBreakdown): boolean {
  return (
    roll.kind !== 'initiative' &&
    (Boolean(roll.target) ||
      roll.kind === 'deathSave' ||
      roll.outcome === 'critSuccess' ||
      roll.outcome === 'critFailure')
  );
}

/** Полный разбор броска. */
export function RollDetail(props: { roll: RollBreakdown } & Pick<CombatLogLineVM, 'decisiveBonus'>) {
  const t = useT();
  const r = props.roll;
  const good = r.outcome === 'success' || r.outcome === 'critSuccess';
  const showOutcome = showOutcomeForLog(r);
  const bonus = props.decisiveBonus ?? props.roll.decisiveBonus;
  return (
    <div className={`lp-rolldetail ${good ? 'is-good' : 'is-bad'}`}>
      <div className="lp-rolldetail__dice">
        {r.d20.map((d, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: кости броска в порядке выпадения
            key={i}
            className={`lp-d20face ${d === r.kept && (i === r.d20.indexOf(r.kept)) ? 'is-kept' : 'is-dropped'} ${d === 20 ? 'is-nat20' : d === 1 ? 'is-nat1' : ''}`}
            title={d === r.kept ? undefined : t('ui.combatLog.dropped')}
          >
            <Glyph name="d20" />
            <b>{d}</b>
          </span>
        ))}
        {r.mode !== 'normal' ? <span className="lp-rolldetail__mode">{t(`ui.combatLog.mode.${r.mode}`)}</span> : null}
      </div>
      <ul className="lp-rolldetail__mods">
        <li>
          <span>{t('ui.combatLog.d20')}</span>
          <b className="lp-num">{r.kept}</b>
        </li>
        {r.mods.map((m, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: слагаемые броска статичны
          <li key={i}>
            <span>
              {t(m.label)}
              {m.dice ? <small className="lp-rolldetail__dice-note"> {m.dice}</small> : null}
            </span>
            <b className="lp-num">{t.signed(m.value)}</b>
          </li>
        ))}
        <li className="lp-rolldetail__total">
          <span>{t('ui.combatLog.total')}</span>
          <b className="lp-num">{r.total}</b>
        </li>
      </ul>
      <div className="lp-rolldetail__foot">
        {r.target ? <span>{t(`ui.combatLog.vs.${r.target.kind}`, { n: r.target.value })}</span> : null}
        {showOutcome ? <span className="lp-rolldetail__outcome">{t(outcomeKey(r))}</span> : null}
      </div>
      {good && bonus ? <DecisiveBonus summary={bonus} roll={r} /> : null}
    </div>
  );
}

const LogLine = memo(
  function LogLine(props: {
    line: CombatLogLineVM;
    open: boolean;
    focused: boolean;
    rollRef: string | undefined;
    onToggle(id: string): void;
    onShowRoll(id: string): void;
  }) {
    const t = useT();
    const l = props.line;

    if (l.kind === 'round')
      return (
        <li className="lp-log__round">
          <span>{t(l.text)}</span>
        </li>
      );
    const dmgStyle = l.damage ? ({ '--kw-color': `var(--dmg-${l.damage.type})` } as CSSProperties) : undefined;
    const good = l.outcome === 'success' || l.outcome === 'critSuccess';
    const cls = [
      'lp-log__line',
      `is-${l.kind}`,
      l.roll ? 'is-expandable' : '',
      props.open ? 'is-open' : '',
      props.focused ? 'is-focused' : '',
      l.outcome ? (good ? 'is-good' : 'is-bad') : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <li className={cls} style={dmgStyle}>
        <div className="lp-log__row">
          <span className="lp-log__icon">
            <Glyph name={KIND_GLYPH[l.kind]} />
          </span>
          {l.roll ? (
            <button
              type="button"
              className="lp-log__text lp-log__toggle"
              onClick={() => props.onToggle(l.id)}
              aria-expanded={props.open}
            >
              {t(l.text)}
              {showOutcomeForLog(l.roll) ? <span className="lp-log__outcome">{t(outcomeKey(l.roll))}</span> : null}
            </button>
          ) : (
            <span className="lp-log__text">
              {l.damage?.resisted === 'immune' && 'key' in l.text
                ? t('ui.combatLog.noDamage', l.text.params)
                : t(l.text)}
              {l.damage?.crit ? <span className="lp-log__crit"> {t('ui.combatLog.crit')}</span> : null}
              {l.damage?.resisted ? (
                <span className="lp-log__resist">
                  {' '}
                  · {{ resist: '½', immune: '', vulnerable: '×2' }[l.damage.resisted]}{' '}
                  {t(`ui.combatLog.resisted.${l.damage.resisted}`)}
                </span>
              ) : null}
            </span>
          )}
          {props.rollRef ? (
            <button
              type="button"
              className="lp-log__rollref"
              title={t('ui.combatLog.rollRef')}
              onClick={() => props.rollRef && props.onShowRoll(props.rollRef)}
            >
              <Glyph name="d20" />
            </button>
          ) : null}
        </div>
        {l.damage ? (
          <div className="lp-log__parts">
            {l.damage.parts.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: части урона статичны
              <span key={i} className="lp-dice" style={{ '--kw-color': `var(--dmg-${p.type})` } as CSSProperties}>
                {p.label && `${t(p.label)}: `}
                {p.dice}
                {p.rolls.length > 0 ? ` [${p.rolls.join(', ')}]` : ''}
                {p.bonus ? `${p.dice || p.rolls.length > 0 ? ' ' : ''}${t.signed(p.bonus)}` : ''}
              </span>
            ))}
          </div>
        ) : null}
        {l.roll && props.open ? (
          <RollDetail roll={l.roll} {...(l.decisiveBonus ? { decisiveBonus: l.decisiveBonus } : {})} />
        ) : null}
      </li>
    );
  },
  (a, b) =>
    a.open === b.open &&
    a.focused === b.focused &&
    a.rollRef === b.rollRef &&
    a.onToggle === b.onToggle &&
    a.onShowRoll === b.onShowRoll &&
    (a.line === b.line || deepEqual(a.line, b.line)),
);

// Variable-height rows and fractional HUD scaling make a fixed line-height snap unreliable.
export function clippedLogStart(
  entry: Pick<IntersectionObserverEntry, 'rootBounds' | 'boundingClientRect' | 'intersectionRatio'>,
) {
  const { rootBounds, boundingClientRect: row, intersectionRatio } = entry;
  return !!rootBounds && intersectionRatio < 0.99 && row.top < rootBounds.top && row.height < rootBounds.height;
}

export function atLogEnd(el: Pick<HTMLElement, 'scrollTop' | 'clientHeight' | 'scrollHeight'>) {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 28;
}

export function unreadLines(lines: readonly { id: string }[], lastRead: string | null) {
  if (!lastRead) return 0;
  const index = lines.findLastIndex((line) => line.id === lastRead);
  return index < 0 ? 0 : lines.length - index - 1;
}

export function LogCatchUp({ count, onClick }: { count: number; onClick(): void }) {
  const t = useT();
  return count > 0 ? (
    <button type="button" className="lp-log__more" onClick={onClick}>
      {t('ui.combatLog.more', { n: count })}
    </button>
  ) : null;
}

export function CombatLog(_: SlotProps) {
  const { setWindows, setFocusRoll } = useUi();
  const focusRoll = useFocusRoll();
  const focusRollRef = useRef(focusRoll);
  focusRollRef.current = focusRoll;
  const expanded = useUiState((s) => !!s.windows.logExpanded);
  const t = useT();
  // Repeated start/impact notifications often carry the same log. Filter
  // once per source revision, then compare only rows the player can see.
  const presented = useMemo(() => {
    let source: CombatLogLineVM[] | undefined;
    let visible: CombatLogLineVM[] = [];
    return (history: CombatLogLineVM[]) => {
      if (history !== source) {
        source = history;
        visible = history.filter((line) => line.presented);
      }
      return visible;
    };
  }, []);
  const lines = useSessionStateValue((vm) => presented(vm.combatLog()));
  const links = useMemo(() => damageRollLinks(lines), [lines]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const listRef = useRef<HTMLOListElement>(null);
  // Keep the compact window's first row mounted while reading, even as the last 40 shift.
  const [reading, setReading] = useState<{ first: string; last: string } | null>(null);
  const last = lines.at(-1)?.id;
  const focusIndex = focusRoll ? lines.findLastIndex((l) => l.roll?.id === focusRoll) : -1;
  const pastWindow = focusIndex >= 0 && focusIndex < lines.length - 40;
  const first = reading ? lines.findIndex((l) => l.id === reading.first) : -1;
  const shown = expanded || pastWindow ? lines : lines.slice(first >= 0 ? first : -40);
  const firstShown = shown[0]?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-observe only when the rendered slice changes
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) entry.target.toggleAttribute('data-clipped-start', clippedLogStart(entry));
      },
      { root: list, threshold: [0, 0.99, 1] },
    );
    for (const row of list.children) observer.observe(row);
    return () => observer.disconnect();
  }, [firstShown, last, shown.length]);
  const trackScroll = () => {
    const el = listRef.current;
    if (!el?.clientHeight) return;
    const start = shown[0]?.id;
    if (atLogEnd(el)) setReading(null);
    else if (start && last) setReading((prev) => prev ?? { first: start, last });
  };
  const follow = () => {
    setReading(null);
    setFocusRoll(null);
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  const onToggle = useCallback((id: string) => {
    setOpen((o) => ({ ...o, [id]: !o[id] }));
  }, []);
  const onShowRoll = useCallback(
    (id: string) => {
      setFocusRoll(focusRollRef.current === id ? null : id);
    },
    [setFocusRoll],
  );
  useLayoutEffect(() => {
    if (pastWindow && !expanded) setWindows((w) => ({ ...w, logExpanded: true }));
  }, [pastWindow, expanded, setWindows]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore only on append/window changes, not on user scroll
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (!reading || first < 0) {
      el.scrollTop = el.scrollHeight;
      if (reading) setReading(null);
    }
  }, [last, expanded]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: opening details can move the bottom without a scroll event
  useLayoutEffect(() => {
    if (focusRoll) listRef.current?.querySelector('.is-focused')?.scrollIntoView({ block: 'nearest' });
    trackScroll();
  }, [focusRoll, expanded]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: remeasure after the user expands or closes a breakdown
  useLayoutEffect(() => trackScroll(), [open]);
  return (
    <section className={`lp-log lp-frame ${expanded ? 'is-expanded' : ''}`} aria-label={t('ui.combatLog.title')}>
      <header className="lp-log__head">
        <span className="lp-title lp-log__title">
          <Glyph name="scroll" />
          {t('ui.combatLog.title')}
        </span>
        <LogCatchUp count={unreadLines(lines, reading?.last ?? null)} onClick={follow} />
        <button
          type="button"
          className="lp-btn lp-btn--icon lp-log__expand"
          title={t(expanded ? 'ui.combatLog.collapse' : 'ui.combatLog.expand')}
          onClick={() => {
            if (expanded) follow();
            setWindows((w) => ({ ...w, logExpanded: !w.logExpanded }));
          }}
        >
          <Glyph name={expanded ? 'close' : 'book'} />
        </button>
      </header>
      <ol className="lp-log__list" ref={listRef} onScroll={trackScroll}>
        {shown.length === 0 ? <li className="lp-log__empty">{t('ui.combatLog.empty')}</li> : null}
        {shown.map((l) => {
          const isFocus = lines[focusIndex] === l;
          return (
            <LogLine
              key={l.id}
              line={l}
              open={!!open[l.id] || isFocus}
              focused={isFocus}
              rollRef={links.get(l.id)}
              onToggle={onToggle}
              onShowRoll={onShowRoll}
            />
          );
        })}
      </ol>
    </section>
  );
}
