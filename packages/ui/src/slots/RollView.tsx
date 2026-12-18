/**
 * Экран броска (проверка в диалоге): d20 крупно «докатывается» до результата ядра, бонусы списком, Сл, шанс до
 * броска, кнопка героического вдохновения (переброс). Помеха/преимущество — две кости, отброшенная тускнеет.
 * Идентификатор броска виден («кость с историей»).
 */
import { type CSSProperties, useEffect, useState } from 'react';
import { shortRollId } from '../adapters/rolls';
import { PortraitImg } from '../components/Art';
import { Btn } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

export const ROLL_ANIM_MS = 900;

/** Грань d20 «в полёте»: случайные числа, затем итог. */
function useRolling(final: number, key: string, instant: boolean): { face: number; done: boolean } {
  const [state, setState] = useState({ face: final, done: instant });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` — идентификатор броска: новый бросок перезапускает анимацию
  useEffect(() => {
    if (instant) {
      setState({ face: final, done: true });
      return;
    }
    const start = performance.now();
    let face = 1 + Math.floor(Math.random() * 20);
    setState({ face, done: false });
    const timer = setInterval(() => {
      const el = performance.now() - start;
      if (el >= ROLL_ANIM_MS) {
        clearInterval(timer);
        setState({ face: final, done: true });
        return;
      }
      face = ((face + 6 + Math.floor(Math.random() * 7)) % 20) + 1;
      setState({ face, done: false });
    }, 70);
    return () => clearInterval(timer);
  }, [final, key, instant]);
  return state;
}

export function D20(props: { face: number; state: 'rolling' | 'kept' | 'dropped'; crit?: 'nat20' | 'nat1' }) {
  return (
    <span className={`lp-d20 is-${props.state} ${props.crit ? `is-${props.crit}` : ''}`}>
      <svg viewBox="0 0 100 100" aria-hidden>
        <polygon className="lp-d20__body" points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5" />
        <polygon className="lp-d20__face" points="50,22 77,68 23,68" />
        <g className="lp-d20__edges">
          <path d="M50 3 50 22M91 26.5 77 68M9 26.5 23 68M50 97 23 68M50 97 77 68M91 73.5 77 68M9 73.5 23 68M50 22 9 26.5M50 22 91 26.5" />
        </g>
      </svg>
      <b className="lp-d20__num">{props.face}</b>
    </span>
  );
}

export function RollView(_: SlotProps) {
  const { send } = useUi();
  const reducedMotion = useUiState((s) => s.settings.reducedMotion);
  const t = useT();
  const r = useSessionValue((vm) => vm.pendingRoll());
  const who = useSessionValue((vm) => (r ? vm.portrait(r.who) : null));
  const inspTip = useTip({ kind: 'rule', id: 'heroicInspiration' });
  const rolling = useRolling(r?.roll.kept ?? 1, r?.id ?? '', reducedMotion || !r);
  if (!r) return null;
  const roll = r.roll;
  const done = rolling.done;
  const bonus = roll.total - roll.kept;
  const good = r.success;
  const outcome =
    roll.outcome === 'critSuccess'
      ? 'critSuccess'
      : roll.outcome === 'critFailure'
        ? 'critFailure'
        : good
          ? 'success'
          : 'failure';
  const whoName = t(r.whoName);
  return (
    <div className="lp-rollview-wrap">
      <section className={`lp-rollview lp-frame ${done ? (good ? 'is-success' : 'is-failure') : 'is-rolling'}`}>
        <header className="lp-rollview__head">
          <div className="lp-rollview__kind">{t(`ui.roll.title.${r.kind}`)}</div>
          <h2 className="lp-title lp-rollview__label">{t(r.label)}</h2>
          <div className="lp-rollview__who">
            {who ? (
              <span className="lp-rollview__avatar lp-portrait-frame">
                <PortraitImg portrait={who.portrait} name={whoName} />
              </span>
            ) : null}
            {t('ui.roll.who', { who: whoName })}
          </div>
        </header>
        <div className="lp-rollview__stage">
          <div className="lp-rollview__dc">
            <span className="lp-rollview__dcnum lp-num">{r.dc}</span>
            <span className="lp-rollview__dclabel">{t('ui.roll.dcLabel')}</span>
          </div>
          <div className="lp-rollview__dice">
            {roll.d20.length > 1 ? (
              roll.d20.map((d, i) => (
                <D20
                  // biome-ignore lint/suspicious/noArrayIndexKey: кости броска в порядке выпадения
                  key={i}
                  face={done ? d : rolling.face}
                  state={!done ? 'rolling' : i === roll.d20.indexOf(roll.kept) ? 'kept' : 'dropped'}
                />
              ))
            ) : (
              <D20
                face={rolling.face}
                state={done ? 'kept' : 'rolling'}
                {...(done && roll.kept === 20
                  ? { crit: 'nat20' as const }
                  : done && roll.kept === 1
                    ? { crit: 'nat1' as const }
                    : {})}
              />
            )}
          </div>
          <div className="lp-rollview__chance">
            <span className="lp-rollview__chancenum lp-num">{t.pct(r.chance)}</span>
            <span className="lp-rollview__chancelabel">{t('ui.roll.chanceLabel')}</span>
          </div>
        </div>
        {r.mode !== 'normal' ? <div className="lp-rollview__mode">{t(`ui.roll.mode.${r.mode}`)}</div> : null}
        <ul className="lp-rollview__bonuses">
          {r.bonuses.map((b, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: слагаемые броска статичны
            <li key={i}>
              <span>{t(b.label)}</span>
              <b className="lp-num">
                {t.signed(b.value)}
                {b.dice ? <small> {b.dice}</small> : null}
              </b>
            </li>
          ))}
        </ul>
        <div
          className={`lp-rollview__result ${done ? 'is-shown' : ''}`}
          style={{ '--roll-bonus': bonus } as CSSProperties}
        >
          <span className="lp-rollview__sum lp-num">
            {done ? roll.kept : '…'} {t.signed(bonus)} = <b>{done ? roll.total : '…'}</b>
          </span>
          <span className="lp-rollview__vs">{t('ui.combatLog.vs.DC', { n: r.dc })}</span>
          <span className={`lp-rollview__outcome lp-title is-${outcome}`}>
            {done ? t(`ui.roll.${outcome}`) : t('ui.roll.rolling')}
          </span>
        </div>
        <footer className="lp-rollview__actions">
          <span {...inspTip}>
            <Btn
              variant="ghost"
              disabled={!done || !r.canUseInspiration}
              onClick={() => send({ t: 'useInspiration' })}
              className="lp-rollview__insp"
            >
              <Glyph name="inspiration" />
              {r.rerolled ? t('ui.roll.rerolled') : t('ui.roll.inspiration')}
            </Btn>
          </span>
          <Btn
            variant="primary"
            disabled={!done || !r.canContinue}
            onClick={() => send({ t: 'dialogueContinue' })}
            hotkey="Space"
          >
            {t('ui.roll.continue')}
          </Btn>
        </footer>
        <div className="lp-rollid lp-rollview__id" title={r.id}>
          {t('ui.roll.id', { id: shortRollId(r.id) })}
        </div>
      </section>
    </div>
  );
}
