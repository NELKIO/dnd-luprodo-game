/**
 * Журнал боя (`09_ui_ux.md` §1.3): строки по событиям (показываются, когда подача дошла до их `seq`), раунды —
 * разделителями, бросок раскрывается в полный разбор `RollBreakdown` (кости d20, слагаемые, итог против КД/Сл),
 * урон — с костями и типом. «Кость с историей»: у урона — ссылка на бросок, который его вызвал.
 */
import type { CombatLogKind, CombatLogLineVM } from '@luprodo/game';
import { type CSSProperties, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { damageRollLinks } from '../adapters/rolls';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useFocusRoll, useSessionStateValue, useUi, useUiState } from '../context';
import type { RollBreakdown } from '../gameTypes';
import { useT } from '../i18n/useT';
import { deepEqual } from '../store';
import type { SlotProps } from '../types';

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
export function RollDetail(props: { roll: RollBreakdown }) {
  const t = useT();
  const r = props.roll;
  const good = r.outcome === 'success' || r.outcome === 'critSuccess';
  const showOutcome = showOutcomeForLog(r);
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
    const ref = useRef<HTMLLIElement>(null);
    useEffect(() => {
      if (props.focused) ref.current?.scrollIntoView({ block: 'nearest' });
    }, [props.focused]);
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
      <li ref={ref} className={cls} style={dmgStyle}>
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
        {l.roll && props.open ? <RollDetail roll={l.roll} /> : null}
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

export function CombatLog(_: SlotProps) {
  const { setWindows, setFocusRoll } = useUi();
  const focusRoll = useFocusRoll();
  const focusRollRef = useRef(focusRoll);
  focusRollRef.current = focusRoll;
  const expanded = useUiState((s) => !!s.windows.logExpanded);
  const t = useT();
  const lines = useSessionStateValue((vm) => vm.combatLog().filter((l) => l.presented));
  const links = useMemo(() => damageRollLinks(lines), [lines]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const listRef = useRef<HTMLOListElement>(null);
  const last = lines[lines.length - 1]?.id;
  const onToggle = useCallback((id: string) => {
    setOpen((o) => ({ ...o, [id]: !o[id] }));
  }, []);
  const onShowRoll = useCallback(
    (id: string) => {
      setFocusRoll(focusRollRef.current === id ? null : id);
    },
    [setFocusRoll],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: прокрутка к новой строке
  useEffect(() => {
    if (focusRoll) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last, expanded]);
  const shown = expanded ? lines : lines.slice(-40);
  return (
    <section className={`lp-log lp-frame ${expanded ? 'is-expanded' : ''}`} aria-label={t('ui.combatLog.title')}>
      <header className="lp-log__head">
        <span className="lp-title lp-log__title">
          <Glyph name="scroll" />
          {t('ui.combatLog.title')}
        </span>
        <button
          type="button"
          className="lp-btn lp-btn--icon lp-log__expand"
          title={t(expanded ? 'ui.combatLog.collapse' : 'ui.combatLog.expand')}
          onClick={() => setWindows((w) => ({ ...w, logExpanded: !w.logExpanded }))}
        >
          <Glyph name={expanded ? 'close' : 'book'} />
        </button>
      </header>
      <ol className="lp-log__list" ref={listRef}>
        {shown.length === 0 ? <li className="lp-log__empty">{t('ui.combatLog.empty')}</li> : null}
        {shown.map((l) => {
          const isFocus = !!focusRoll && l.roll?.id === focusRoll;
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
