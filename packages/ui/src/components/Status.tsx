import type { StatusChipVM } from '@luprodo/game';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import { ArtIcon } from './Art';

/** Значок состояния: рамка по полярности (бафф/дебафф), остаток раундов, отметка концентрации. */
export function StatusChip(props: { chip: StatusChipVM }) {
  const t = useT();
  const c = props.chip;
  const tip = useTip(c.tooltip);
  return (
    <span className={`lp-status is-${c.polarity}`} {...tip}>
      <ArtIcon icon={c.icon ?? c.statusId} kind="status" label={t(c.name)} />
      {c.rounds !== undefined ? <span className="lp-status__rounds">{c.rounds}</span> : null}
      {c.concentrationOf ? <span className="lp-status__conc" /> : null}
    </span>
  );
}

/** Ряд состояний с «+N», если не помещаются. */
export function StatusRow(props: { chips: StatusChipVM[]; max?: number }) {
  const max = props.max ?? 4;
  const shown = props.chips.slice(0, max);
  const rest = props.chips.length - shown.length;
  if (props.chips.length === 0) return null;
  return (
    <span className="lp-statuses">
      {shown.map((c) => (
        <StatusChip key={c.instanceId} chip={c} />
      ))}
      {rest > 0 ? <span className="lp-status lp-status--more">+{rest}</span> : null}
    </span>
  );
}
