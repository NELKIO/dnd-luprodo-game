import type { TurnLineSummary } from '@luprodo/game';
import { useRef } from 'react';
import { Btn } from '../components/Bits';
import { useModalFocus } from '../components/useModalFocus';
import { useSessionValue, useUi } from '../context';
import { roman, useT } from '../i18n/useT';

export function ForkButton() {
  const { hub } = useUi();
  const available = useSessionValue((_, s) => s.turnFork?.available);
  const t = useT();
  if (!available || !hub.onTurnFork) return null;
  return <Btn onClick={hub.onTurnFork}>{t('ui.fork.try')}</Btn>;
}

function Line({ title, line }: { title: string; line: TurnLineSummary }) {
  const t = useT();
  const slots = line.slotsSpent.flatMap((n, i) => (n ? [`${roman(i + 1)} ×${n}`] : []));
  return (
    <section>
      <h3 className="lp-title">{title}</h3>
      <strong>{t(line.outcome === 'nextRound' ? 'ui.fork.nextRound' : `ui.log.combatEnded.${line.outcome}`)}</strong>
      <span>{t('ui.fork.hp', { hp: line.partyHp, lost: line.hpLost })}</span>
      <span>
        {t('ui.fork.slots')}: {slots.join(' · ') || '—'}
      </span>
      <span>
        {t('ui.fork.concentration')}: {t(`ui.fork.${line.concentration}`)}
      </span>
      {line.position && <small>{t('ui.fork.position', { x: line.position.x, z: line.position.z })}</small>}
    </section>
  );
}

export function TurnForkPanel() {
  const { session } = useUi();
  const t = useT();
  const comparison = useSessionValue((_, s) => s.turnFork?.comparison);
  const ref = useRef<HTMLDivElement>(null);
  useModalFocus(ref, !!comparison);
  if (!comparison) return null;
  const close = () => session.turnFork?.dismiss();
  return (
    <div className="lp-modal">
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t('ui.fork.title')}
        className="lp-frame lp-fork"
      >
        <h2 className="lp-title">{t('ui.fork.title')}</h2>
        <div className="lp-fork__lines lp-num">
          <Line title={t('ui.fork.before')} line={comparison.before} />
          <Line title={t('ui.fork.after')} line={comparison.after} />
        </div>
        <small>{t('ui.fork.note')}</small>
        <footer className="lp-end__foot">
          {comparison.after.outcome === 'nextRound' && (
            <Btn variant="primary" onClick={close}>
              {t('ui.fork.continue')}
            </Btn>
          )}
          <Btn onClick={close}>{t('ui.fork.close')}</Btn>
        </footer>
      </div>
    </div>
  );
}
