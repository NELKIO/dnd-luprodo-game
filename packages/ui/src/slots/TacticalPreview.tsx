import type { HoverInfoVM } from '@luprodo/game';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi } from '../context';
import { type Translate, useT } from '../i18n/useT';

function threats(t: Translate, n: number) {
  if (!n) return t('ui.hover.noThreats');
  const form = new Intl.PluralRules(t.lang).select(n);
  return t(`ui.hover.threats.${form === 'one' || form === 'few' ? form : 'other'}`, { n });
}

export function RouteCost({ info }: { info: HoverInfoVM }) {
  const t = useT();
  const inCombat = useSessionValue((_, s) => s.getState().mode === 'combat');
  const { path, pathLength, movementAfter, oaCount, oaThreatNames } = info;
  if (!path) return null;
  const names = oaThreatNames?.map((name) => t(name)).join(', ');
  const risk =
    oaCount !== undefined
      ? threats(t, oaCount)
      : info.warnings.some((w) => w.kind === 'opportunityAttack')
        ? t('ui.hover.oaShort')
        : '';
  const details = [
    (!inCombat || pathLength !== undefined) && t('ui.hover.pathLength', { m: pathLength ?? path.length }),
    inCombat &&
      t(pathLength !== undefined || movementAfter !== undefined ? 'ui.hover.pathCost' : 'ui.common.meters', {
        m: path.cost,
      }),
    inCombat &&
      movementAfter !== undefined &&
      t(movementAfter < 0 ? 'ui.hover.pathShort' : 'ui.hover.pathRemaining', { m: Math.abs(movementAfter) }),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className="lp-route">
      <span className="lp-hover__dist lp-num">{details}</span>
      {info.warnings.some((w) => w.kind === 'visionRisk') && (
        <span className="lp-hover__oa">{t('ui.warning.visionRisk')}</span>
      )}
      {risk && (
        <span className={oaCount === 0 ? 'lp-route__clear' : 'lp-hover__oa'}>
          <Glyph name={oaCount === 0 ? 'shield' : 'warning'} />
          {risk}
          {names && oaCount !== 0 ? `: ${names}` : ''}
        </span>
      )}
    </span>
  );
}

export function ShotAngles({ info }: { info: HoverInfoVM }) {
  const { session } = useUi();
  const t = useT();
  const { input } = session;
  const blocked = useSessionValue((_, s) => !!s.getState().pendingReaction);
  const shots = info.shotAngles;
  if (blocked || (!info.canCompareShots && !shots) || (shots && shots.targetId !== info.target.entity)) return null;
  return (
    <div className="lp-angles">
      <button
        className="lp-btn lp-angles__toggle"
        type="button"
        aria-expanded={!!shots}
        disabled={!input.toggleShotAngles}
        onClick={() => input.toggleShotAngles?.()}
      >
        <Glyph name="crosshair" />
        {t('ui.shots.angle')}
      </button>
      {shots && (
        <>
          <span>{t('ui.shots.current', { chance: t.pct(shots.currentChance) })}</span>
          {!shots.options.length && <strong>{t('ui.shots.stay')}</strong>}
          {shots.options.slice(0, 2).map((opt) => (
            <button
              type="button"
              className={`lp-angles__route is-${opt.id}`}
              key={opt.id}
              disabled={!input.selectShotAngle}
              onClick={() => input.selectShotAngle?.(opt.id)}
            >
              <b className="lp-angles__id">{opt.id}</b>
              <span>
                <b>
                  {t('ui.common.meters', { m: opt.cost })} · {t.pct(opt.chance)}
                </b>
                {' · '}
                {threats(t, opt.knownThreats)}
                {opt.cover !== 'none' && ` · ${t(`rules.glossary.cover.${opt.cover}.name`)}`}
                {opt.highGround && ` · ${t('ui.hover.highGround')}`}
                <small>{t('ui.shots.move')}</small>
              </span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
