import type { StatusChipVM } from '@luprodo/game';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import { ArtIcon } from './Art';

/** Значок состояния: рамка по полярности (бафф/дебафф), остаток раундов, отметка концентрации. */
export function StatusChip(props: { chip: StatusChipVM; showLabel?: boolean }) {
  const t = useT();
  const c = props.chip;
  const tip = useTip(c.tooltip);
  const label = t(c.name);
  return (
    <span className={`lp-status is-${c.polarity} ${props.showLabel ? 'has-label' : ''}`} {...tip}>
      <span className="lp-status__icon-wrap">
        <ArtIcon icon={c.icon ?? c.statusId} kind="status" label={label} />
        {c.rounds !== undefined ? <span className="lp-status__rounds">{c.rounds}</span> : null}
        {c.concentrationOf ? <span className="lp-status__conc" /> : null}
      </span>
      {props.showLabel ? <span className="lp-status__label">{label}</span> : null}
    </span>
  );
}

/** Ряд состояний с «+N», если не помещаются. */
export function StatusRow(props: { chips: StatusChipVM[]; max?: number; showLabels?: boolean }) {
  const max = props.max ?? 4;
  const shown = props.chips.slice(0, max);
  const rest = props.chips.length - shown.length;
  if (props.chips.length === 0) return null;
  return (
    <span className={`lp-statuses ${props.showLabels ? 'is-labeled' : ''}`}>
      {shown.map((c) => (
        <StatusChip key={c.instanceId} chip={c} showLabel={props.showLabels === true} />
      ))}
      {rest > 0 ? <span className="lp-status lp-status--more">+{rest}</span> : null}
    </span>
  );
}
