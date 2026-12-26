import type { DecisiveBonusVM } from '@luprodo/game';
import type { RollBreakdown } from '../gameTypes';
import { useT } from '../i18n/useT';

/** Optional presentation facts. Never recompute the roll or infer a caster from a label. */
export function DecisiveBonus({ summary, roll }: { summary: DecisiveBonusVM; roll?: RollBreakdown }) {
  const t = useT();
  const { withoutTotal, withTotal, target, mods, allNeeded } = summary;
  const names = mods.map((m) => `${t(m.label)} ${t.signed(m.value)}`).join(' · ');
  const vs = roll?.target
    ? t(`ui.combatLog.vs.${roll.target.kind}`, { n: target })
    : t('ui.decisive.vs', { n: target });
  return (
    <span className="lp-decisive">
      <b>
        {allNeeded && mods.length > 1 ? `${t('ui.decisive.together')}: ` : ''}
        {names}
      </b>
      {' · '}
      {t(mods.length > 1 ? 'ui.decisive.compareMany' : 'ui.decisive.compare', {
        before: withoutTotal,
        vs,
        after: withTotal,
      })}
      {' · '}
      {t(roll?.kind === 'attack' ? 'ui.decisive.hit' : 'ui.combatLog.outcome.success')}
    </span>
  );
}
