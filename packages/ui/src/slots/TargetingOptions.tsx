import type { GameSession, InputSnapshot, UiText } from '@luprodo/game';
import { useHudValue, useUi } from '../context';
import { roman, useT } from '../i18n/useT';

type Selection = { level: number } | { variant: string };
const activeLevel = (s: InputSnapshot) =>
  (s.mode.kind === 'targeting' ? s.mode.choice.slotLevel : undefined) ?? s.slotLevel ?? s.upcast?.[0];
const activeVariant = (s: InputSnapshot) =>
  (s.mode.kind === 'targeting' ? s.mode.choice.variant : undefined) ??
  s.variant ??
  s.variants?.find((v) => !v.choice.variant)?.id;

/** A repeated beginAction can commit a volley. Check live input, not just the previous frame's disabled state. */
export function changeTargetingOption(input: GameSession['input'], shown: InputSnapshot, selection: Selection) {
  const now = input.snapshot();
  const { mode } = now;
  if (
    mode.kind !== 'targeting' ||
    shown.mode.kind !== 'targeting' ||
    mode.actor !== shown.mode.actor ||
    mode.choice.action !== shown.mode.choice.action ||
    mode.choice.itemId !== shown.mode.choice.itemId
  )
    return;
  if ('level' in selection) {
    if (!now.upcast?.includes(selection.level) || activeLevel(now) === selection.level) return;
    input.beginAction({ ...mode.choice, slotLevel: selection.level }, mode.actor);
  } else {
    const variant = now.variants?.find((v) => v.id === selection.variant);
    if (!variant?.enabled || activeVariant(now) === variant.id) return;
    input.beginAction(variant.choice, mode.actor);
  }
}

export function TargetingOptions({
  compact,
  hints,
}: {
  compact?: boolean;
  hints?: Record<number, UiText> | undefined;
}) {
  const { session } = useUi();
  const t = useT();
  const snap = useHudValue(
    (_, s) => s.input.snapshot(),
    (a, b) =>
      a.mode === b.mode &&
      a.upcast === b.upcast &&
      a.variants === b.variants &&
      a.variant === b.variant &&
      a.slotLevel === b.slotLevel,
  );
  if (snap.mode.kind !== 'targeting') return null;
  const select = (selection: Selection) => changeTargetingOption(session.input, snap, selection);
  return (
    <>
      {snap.upcast && snap.upcast.length > 1 && (
        <fieldset className="lp-targeting__upcast" aria-label={t('ui.hud.circle')}>
          {!compact && <span className="lp-targeting__sub">{t('ui.hud.circle')}:</span>}
          {snap.upcast.map((level) => {
            const active = activeLevel(snap) === level;
            const hint = hints?.[level];
            return (
              <button
                key={level}
                type="button"
                className={`lp-targeting__circle ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                disabled={active}
                title={hint && t(hint)}
                onClick={(e) => {
                  e.currentTarget.blur();
                  select({ level });
                }}
              >
                <span>{roman(level)}</span>
                {hint && <small>{t(hint)}</small>}
              </button>
            );
          })}
        </fieldset>
      )}
      {!!snap.variants?.length && (
        <div className="lp-targeting__variants">
          {snap.variants.map((v) => {
            const active = v.id === activeVariant(snap);
            const reason = !v.enabled && v.reasons[0];
            const why = reason ? t(`rules.reason.${reason.code}`, reason.params) : undefined;
            return (
              <button
                key={v.id}
                type="button"
                className={`lp-targeting__variant ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                disabled={active || !v.enabled}
                title={why}
                onClick={(e) => {
                  e.currentTarget.blur();
                  select({ variant: v.id });
                }}
              >
                {t(v.name)}
                {why && <small> · {why}</small>}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
