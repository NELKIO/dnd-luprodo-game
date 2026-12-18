/**
 * UX-2 «Чек до оплаты» (Astra, отбор B1): у цели — строка превью «Пройти 4,5 м → выстрелить → останется 1,5 м»,
 * ниже шанс, средний урон с учётом промаха и первая атака по возможности на пути. Если действие недоступно —
 * вместо процента «как исправить» (причины и предупреждения). `T` закрепляет расчёт, `Esc` снимает.
 */
import type { GameSession, HoverInfoVM } from '@luprodo/game';
import type { CSSProperties } from 'react';
import { Glyph } from '../components/Glyph';
import { usePinnedHover, useScale, useSessionValue, useUi } from '../context';
import { useT } from '../i18n/useT';
import { Keyword } from '../tooltip/RichText';
import type { SlotProps } from '../types';

function anchorOf(
  info: HoverInfoVM,
  session: GameSession,
  worldToScreen: ReturnType<typeof useUi>['worldToScreen'],
  scale: number,
): { x: number; y: number } | null {
  if (!worldToScreen) return null;
  const id = info.target.entity;
  const p = id ? (session.live.get(id)?.pos ?? session.getState().entities[id]?.pos) : info.target.point;
  if (!p) return null;
  const s = worldToScreen({ x: p.x, y: p.y + (id ? 2.3 : 0.2), z: p.z });
  if (!s.visible) return null;
  return { x: s.x / scale, y: s.y / scale };
}

export function HoverPreview(_: SlotProps) {
  const { session, worldToScreen } = useUi();
  const pinnedHover = usePinnedHover();
  const scale = useScale();
  const t = useT();
  const live = useSessionValue((vm) => vm.hoverInfo());
  const targeting = useSessionValue((_vm, s) => s.input.mode.kind === 'targeting');
  const info = pinnedHover ?? live;
  if (!info || (info.preview.length === 0 && !info.action && !info.title)) {
    return targeting ? <TargetingChip /> : null;
  }
  const at = anchorOf(info, session, worldToScreen, scale);
  const style = at ? ({ '--hover-x': `${at.x}px`, '--hover-y': `${at.y}px` } as CSSProperties) : undefined;
  const firstOa = info.warnings.find((w) => w.kind === 'opportunityAttack');
  const otherWarnings = info.warnings.filter((w) => w !== firstOa);
  return (
    <>
      {targeting ? <TargetingChip /> : null}
      <aside
        className={`lp-hover lp-frame ${at ? 'is-anchored' : ''} ${info.valid ? 'is-valid' : 'is-invalid'} ${pinnedHover ? 'is-pinned' : ''}`}
        style={style}
      >
        {info.action || info.title ? (
          <div className="lp-hover__title lp-title">{t(info.action?.name ?? info.title)}</div>
        ) : null}
        {info.preview.length > 0 ? (
          <div className="lp-hover__plan">
            {info.preview.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: части превью упорядочены
              <span key={i} className="lp-hover__step">
                {i > 0 ? <Glyph name="arrow" className="lp-hover__arrow" /> : null}
                {t(p)}
              </span>
            ))}
          </div>
        ) : null}
        {info.valid ? (
          <div className="lp-hover__odds">
            {info.hitChance !== undefined ? (
              <span className="lp-hover__chance">
                <b className="lp-num">{t.pct(info.hitChance)}</b>
                <small>{t('ui.hover.hit')}</small>
              </span>
            ) : null}
            {info.save ? (
              <span className="lp-hover__chance">
                <b className="lp-num">{t.pct(info.save.failChance)}</b>
                <small>
                  {t('ui.hover.saveFail')} ·{' '}
                  {t('ui.hover.save', { ability: { key: `rules.ability.${info.save.ability}` }, dc: info.save.dc })}
                </small>
              </span>
            ) : null}
            {info.expectedDamage ? (
              <span
                className="lp-hover__dmg"
                style={{ '--kw-color': `var(--dmg-${info.expectedDamage.type})` } as CSSProperties}
              >
                <span className="lp-dice">
                  {t('ui.hover.damage', {
                    dice: info.expectedDamage.dice,
                    min: info.expectedDamage.min,
                    max: info.expectedDamage.max,
                    avg: info.expectedDamage.avg,
                  })}
                </span>
                <small>{t('ui.hover.expected', { n: Math.round(info.expectedDamage.expected * 10) / 10 })}</small>
              </span>
            ) : null}
            {info.heal ? (
              <span className="lp-hover__heal">
                {t('ui.hover.heal', { dice: info.heal.dice, min: info.heal.min, max: info.heal.max })}
              </span>
            ) : null}
          </div>
        ) : (
          <div className="lp-hover__fix">
            <span className="lp-hover__fixtitle">{t('ui.hover.fix')}</span>
            {info.reasons.map((r) => (
              <span key={r.code} className="lp-hover__reason">
                {t(`rules.reason.${r.code}`, r.params as Record<string, number> | undefined)}
              </span>
            ))}
          </div>
        )}
        {info.modifiers.length > 0 || info.cover !== 'none' || info.highGround ? (
          <div className="lp-hover__mods">
            {info.highGround ? (
              <Keyword tref={{ kind: 'rule', id: 'highGround' }}>{t('ui.hover.highGround')}</Keyword>
            ) : null}
            {info.cover !== 'none' &&
            !info.modifiers.some((m) => m.ref?.kind === 'rule' && String(m.ref.id).startsWith('cover')) ? (
              <Keyword tref={{ kind: 'rule', id: `cover.${info.cover}` }}>
                {t(`rules.glossary.cover.${info.cover}.name`)}
              </Keyword>
            ) : null}
            {info.modifiers.map((m, i) => {
              const label = `${t(m.label)}${m.value !== undefined ? ` ${t.signed(m.value)}` : ''}${m.dice ? ` ${m.dice}` : ''}`;
              return m.ref ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: модификаторы упорядочены
                <Keyword key={i} tref={m.ref}>
                  {label}
                </Keyword>
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: модификаторы упорядочены
                <span key={i} className={`lp-chip ${m.mode ? `is-${m.mode}` : ''}`}>
                  {label}
                </span>
              );
            })}
          </div>
        ) : null}
        {firstOa || otherWarnings.length > 0 ? (
          <ul className="lp-hover__warnings">
            {[...(firstOa ? [firstOa] : []), ...otherWarnings].map((w) => (
              <li key={w.kind} className={`is-${w.kind}`}>
                <Glyph name="warning" />
                {t(w.text)}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="lp-hover__hint">{t(pinnedHover ? 'ui.hover.pinned' : 'ui.hover.pin')}</div>
      </aside>
    </>
  );
}

function TargetingChip() {
  const { session } = useUi();
  const t = useT();
  const chip = useSessionValue((vm, s) => {
    const mode = s.input.mode;
    if (mode.kind !== 'targeting') return null;
    const actor = s.input.actor;
    const slot = actor
      ? vm
          .hotbar(actor)
          .tabs.flatMap((x) => x.slots)
          .find((x) => x.active)
      : undefined;
    return { name: slot?.name, picked: mode.picked.length, needed: mode.needed };
  });
  if (!chip) return null;
  return (
    <div className="lp-targeting lp-frame">
      {chip.name ? <span className="lp-targeting__name lp-title">{t(chip.name)}</span> : null}
      {chip.needed > 1 ? (
        <span className="lp-targeting__count">{t('ui.hud.targets', { picked: chip.picked, needed: chip.needed })}</span>
      ) : null}
      <button type="button" className="lp-btn lp-btn--ghost" onClick={() => session.input.cancel()}>
        {t('ui.hud.cancelTargeting')}
      </button>
    </div>
  );
}
