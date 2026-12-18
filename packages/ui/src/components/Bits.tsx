/**
 * Общие куски: полоса хитов, окно, кнопка, знак хода «Безмолвный колокол».
 */
import { type CSSProperties, type ReactNode, useId, useRef } from 'react';
import { useT } from '../i18n/useT';
import { Glyph } from './Glyph';
import { useModalFocus } from './useModalFocus';

const pctOf = (v: number, max: number) => `${Math.max(0, Math.min(100, max > 0 ? (v / max) * 100 : 0))}%`;

/**
 * Полоса хитов. `shown` — хиты по показанным событиям (контракты §5.4): светлый «след» между `shown` и `current`
 * держится, пока анимация урона не дойдёт до этого `seq`.
 */
export function HpBar(props: {
  current: number;
  max: number;
  temp?: number;
  shown?: number;
  bloodied?: boolean;
  label?: boolean;
  className?: string;
}) {
  const t = useT();
  const shown = props.shown ?? props.current;
  const temp = props.temp ?? 0;
  const cls = ['lp-hp', props.bloodied ? 'is-bloodied' : '', props.className ?? ''].filter(Boolean).join(' ');
  return (
    <div
      className={cls}
      style={
        {
          '--hp-pct': pctOf(Math.min(shown, props.current), props.max),
          '--hp-trail': pctOf(Math.max(shown, props.current), props.max),
          '--hp-temp': pctOf(temp, props.max),
        } as CSSProperties
      }
    >
      <span className="lp-hp__trail" />
      <span className="lp-hp__fill" />
      {temp > 0 ? <span className="lp-hp__temp" /> : null}
      {props.label !== false ? (
        <span className="lp-hp__label">
          {t('ui.hud.hp', { current: shown, max: props.max })}
          {temp > 0 ? <span className="lp-hp__templabel"> {t('ui.hud.tempHp', { n: temp })}</span> : null}
        </span>
      ) : null}
    </div>
  );
}

export function Btn(props: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'ghost' | 'danger' | 'icon';
  title?: string;
  className?: string;
  active?: boolean;
  hotkey?: string;
}) {
  const cls = [
    'lp-btn',
    props.variant ? `lp-btn--${props.variant}` : '',
    props.active ? 'is-active' : '',
    props.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" className={cls} onClick={props.onClick} disabled={props.disabled} title={props.title}>
      {props.children}
      {props.hotkey ? <kbd className="lp-kbd">{props.hotkey}</kbd> : null}
    </button>
  );
}

/**
 * Окно поверх HUD: рамка темы, заголовок, кнопка закрытия. Для вспомогательных технологий — модальный диалог
 * (`role="dialog"`, `aria-modal`, подпись — заголовок); фокус уходит в окно, Tab не выходит за него, при
 * закрытии фокус возвращается к тому, кто окно открыл.
 */
export function Window(props: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose?: () => void;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  useModalFocus(ref);
  return (
    <section
      ref={ref}
      className={`lp-window lp-frame ${props.className ?? ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <header className="lp-window__head">
        <div className="lp-window__titles">
          <h2 className="lp-title lp-window__title" id={titleId}>
            {props.title}
          </h2>
          {props.subtitle ? <div className="lp-window__subtitle">{props.subtitle}</div> : null}
        </div>
        {props.actions}
        {props.onClose ? (
          <button
            type="button"
            className="lp-btn lp-btn--icon lp-window__close"
            onClick={props.onClose}
            title={t('ui.common.close')}
          >
            <Glyph name="close" />
          </button>
        ) : null}
      </header>
      <div className="lp-window__body">{props.children}</div>
    </section>
  );
}

/**
 * «Безмолвный колокол» — знак хода (Astra, черта 1): перечёркнутый колокол на портрете, в очереди и под ногами.
 * При передаче хода черта прочерчивается за `--ui-bell-dur` (180 мс); `key` по владельцу перезапускает анимацию.
 */
export function Bell(props: { className?: string; title?: string }) {
  return (
    <span className={`lp-bell ${props.className ?? ''}`} title={props.title}>
      <Glyph name="bell" />
    </span>
  );
}

export function SectionTitle(props: { children: ReactNode }) {
  return <h3 className="lp-section-title">{props.children}</h3>;
}
