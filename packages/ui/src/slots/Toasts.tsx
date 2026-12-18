/**
 * Тосты: отказы ядра с причинами, «доступен уровень», автоматическая реакция с кнопкой смены режима (UX-5).
 */
import { useEffect } from 'react';
import { Glyph } from '../components/Glyph';
import { useToasts, useUi } from '../context';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';

export const TOAST_MS = 4200;

export function Toasts(_: SlotProps) {
  const { dismissToast } = useUi();
  const toasts = useToasts();
  const t = useT();
  const first = toasts[0];
  useEffect(() => {
    if (!first) return;
    const left = Math.max(400, TOAST_MS - (Date.now() - first.at));
    const timer = setTimeout(() => dismissToast(first.id), left);
    return () => clearTimeout(timer);
  }, [first, dismissToast]);
  if (toasts.length === 0) return null;
  return (
    <ol className="lp-toasts" aria-live="polite">
      {toasts.slice(-4).map((x) => (
        <li key={x.id} className={`lp-toast lp-frame is-${x.tone}`}>
          <Glyph name={x.tone === 'warn' ? 'warning' : x.tone === 'good' ? 'star' : 'reaction'} />
          <span className="lp-toast__text">{t(x.text)}</span>
          {x.action ? (
            <button type="button" className="lp-btn lp-btn--ghost lp-toast__action" onClick={x.action.run}>
              {t(x.action.label)}
            </button>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
