/**
 * Компактный тактический бейдж наведения у курсора (UX-2):
 * — Движение по земле: мини-пилюля с дистанцией (`4,5 м`) и меткой провокации только при OA.
 * — Цель атаки/умения: компактный бейдж с крупным шансом попадания/СЛ, костями урона/лечения и чипами модификаторов.
 * — Недоступная цель: красная пилюля с иконкой предупреждения и ровно первой краткой причиной.
 */
import type { GameSession, HoverInfoVM, UiText } from '@luprodo/game';
import { type CSSProperties, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { warningText } from '../combatSafety';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useHudValue, usePinnedHover, useScale, useSessionValue, useUi, useUiState } from '../context';
import type { DamageType } from '../gameTypes';
import { roman, useT } from '../i18n/useT';
import { isHoverRenderable } from '../keyboard';
import { LAYOUTS } from '../layout/layouts';
import { Keyword } from '../tooltip/RichText';
import type { SlotProps } from '../types';
import { RouteCost, ShotAngles } from './TacticalPreview';
import { TargetingOptions } from './TargetingOptions';

export const HOVER_PAD = 12;
export const HOVER_OFFSET_X = 18;

const FALLBACK_HOVER_SIZE: Record<'invalid' | 'move' | 'simple' | 'combat', { w: number; h: number }> = {
  invalid: { w: 200, h: 32 },
  move: { w: 120, h: 32 },
  simple: { w: 160, h: 32 },
  combat: { w: 260, h: 96 },
};

/** Зажимает координаты закреплённого у цели превью в границах холста HUD (с переворотом влево у правого края). */
export function placeHover(
  anchor: { x: number; y: number },
  size: { w: number; h: number },
  view: { w: number; h: number },
  pad = HOVER_PAD,
  offset = HOVER_OFFSET_X,
): { x: number; y: number; flipLeft: boolean } {
  const maxX = Math.max(pad, view.w - size.w - pad);
  const maxY = Math.max(pad, view.h - size.h - pad);
  let x = anchor.x + offset;
  let flipLeft = false;
  if (x + size.w > view.w - pad) {
    const leftX = anchor.x - offset - size.w;
    if (leftX >= pad || leftX + size.w - pad > view.w - pad - x) {
      x = leftX;
      flipLeft = true;
    }
  }
  const y = anchor.y - size.h / 2;
  return {
    x: Math.max(pad, Math.min(maxX, x)),
    y: Math.max(pad, Math.min(maxY, y)),
    flipLeft,
  };
}

function hoverTransform({ x, y }: { x: number; y: number }) {
  return `translate3d(${Math.round(x * 2) / 2}px,${Math.round(y * 2) / 2}px,0)`;
}

function anchorOf(
  info: HoverInfoVM,
  session: GameSession,
  worldToScreen: ReturnType<typeof useUi>['worldToScreen'],
  scale: number,
): { x: number; y: number } | null {
  if (!worldToScreen) return null;
  const sScale = scale > 0 ? scale : 1;
  const id = info.target.entity;
  const p = id ? (session.live.get(id)?.pos ?? session.getState().entities[id]?.pos) : info.target.point;
  if (!p) return null;
  const s = worldToScreen({ x: p.x, y: p.y + (id ? 2.2 : 0.25), z: p.z });
  if (!s.visible) return null;
  return { x: s.x / sScale, y: s.y / sScale };
}

/** Read just this damage type. Never build a character sheet for a pointer sample. */
export function hoverDefense(vm: GameSession['vm'], id: string, type: DamageType) {
  return vm.defenses(id).find((d) => d.type === type)?.level;
}

function weaponGlyph(kind?: 'melee' | 'ranged' | 'spell'): GlyphName {
  if (kind === 'ranged') return 'crosshair';
  if (kind === 'spell') return 'sparkles';
  return 'sword';
}

function Forecast({ info }: { info: HoverInfoVM }) {
  const t = useT();
  const f = info.forecast;
  if (!f) return null;
  return (
    <div className="lp-forecast lp-num">
      {f.kind === 'volley' && (
        <small>
          {t('ui.hover.assigned', { n: f.rows.reduce((n, r) => n + r.count, 0), max: info.targetCount ?? 1 })}
        </small>
      )}
      <small>{t(info.save ? 'ui.hover.saveFail' : 'ui.hover.hit')}</small>
      {f.rows.map((row) => (
        <span key={row.id} className={info.target.entity === row.id ? 'is-focus' : ''}>
          {t(row.name)}
          {f.kind === 'volley' ? ` ×${row.count}` : ''} · {t.pct(row.chance)}
          {row.expected !== undefined && ` · ≈${t.num(row.expected)}`}
        </span>
      ))}
      {f.total !== undefined && <strong>{t('ui.hover.total', { n: f.total })}</strong>}
    </div>
  );
}

export function HoverPreview(props: SlotProps) {
  const { session, worldToScreen, onRenderedFrame, mobile } = useUi();
  const held = useHudValue((_, s) => !!s.input.snapshot().touchPreview);
  const pinnedHover = usePinnedHover();
  const scale = useScale();
  const t = useT();
  const live = useSessionValue((vm) => vm.hoverInfo());
  const hoverSuppressed = useUiState((s) => !!s.hoverSuppressed);
  const targetingKind = useHudValue((_vm, s) => (s.input.mode.kind === 'targeting' ? s.input.mode.targeting : null));
  const targeting = targetingKind !== null;
  const rawInfo = pinnedHover ?? (hoverSuppressed ? null : live);
  const compare =
    !!live &&
    (!pinnedHover || pinnedHover.target.entity === live.target.entity) &&
    !!(live.canCompareShots || live.shotAngles);
  const info = compare ? live : isHoverRenderable(rawInfo) ? rawInfo : null;
  const hoveredEntityId = info?.target.entity;
  const liveTargetHp = useHudValue(
    (vm) => {
      const hp = hoveredEntityId ? vm.portrait(hoveredEntityId)?.hp : undefined;
      return hp ? `${hp.shown}/${hp.max}` : null;
    },
    undefined,
    [hoveredEntityId],
  );
  const damageType = info?.expectedDamage?.type;
  const defense = useHudValue(
    (vm) => (hoveredEntityId && damageType ? hoverDefense(vm, hoveredEntityId, damageType) : undefined),
    undefined,
    [hoveredEntityId, damageType],
  );
  const hasCombat = info
    ? compare || !!info.action || info.hitChance !== undefined || !!info.save || !!info.expectedDamage || !!info.heal
    : false;
  const mode: 'none' | 'invalid' | 'move' | 'simple' | 'combat' = !info
    ? 'none'
    : !info.valid
      ? 'invalid'
      : !hasCombat && info.path && info.path.cost > 0
        ? 'move'
        : !hasCombat
          ? 'simple'
          : 'combat';

  const at = info ? anchorOf(info, session, worldToScreen, scale) : null;
  const [card, cardRef] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<{
    w: number;
    h: number;
    vw: number;
    vh: number;
    right: number;
    top: number;
    bottom: number;
    initiativeBottom: number;
  } | null>(null);

  // Measure on resize, not after every pointer sample. A live camera frame
  // below needs only cached dimensions and never forces a layout read.
  useLayoutEffect(() => {
    const parent = card?.parentElement;
    if (!card || !parent) return;
    const hud = card.closest('.lp-ui');
    const party = mobile ? null : hud?.querySelector('.lp-party');
    const initiative = hud?.querySelector('.lp-initiative-wrap');
    const measure = () => {
      const pr = parent.getBoundingClientRect();
      const s = scale > 0 ? scale : 1;
      const fallback = LAYOUTS[props.layout].canvas;
      const p = party?.getBoundingClientRect();
      setBox({
        w: card.offsetWidth,
        h: card.offsetHeight,
        vw: pr.width / s || fallback.w,
        vh: pr.height / s || fallback.h,
        right: p ? (p.right - pr.left) / s + HOVER_PAD : 0,
        top: p ? (p.top - pr.top) / s : 0,
        bottom: p ? (p.bottom - pr.top) / s : 0,
        initiativeBottom: initiative ? (initiative.getBoundingClientRect().bottom - pr.top) / s + HOVER_PAD : 0,
      });
    };
    // The initial observer delivery already measures the new card after layout.
    // Reading it synchronously here forces a full HUD reflow during a cast.
    if (typeof ResizeObserver === 'undefined') return measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    observer.observe(parent);
    if (party) observer.observe(party);
    if (initiative) observer.observe(initiative);
    return () => observer.disconnect();
  }, [card, scale, props.layout, mobile]);

  const position = useCallback(
    (anchor: { x: number; y: number }) => {
      const view = box ? { w: box.vw, h: box.vh } : LAYOUTS[props.layout].canvas;
      const size = box ?? FALLBACK_HOVER_SIZE[mode === 'none' ? 'simple' : mode];
      // Keep the ground reticle clear of the forecast card on either side.
      const placed = placeHover(anchor, size, view, HOVER_PAD, targetingKind === 'area' ? 46 : HOVER_OFFSET_X);
      if (box) placed.y = Math.max(placed.y, box.initiativeBottom);
      if (
        box &&
        anchor.y + size.h / 2 > box.top &&
        anchor.y - size.h / 2 < box.bottom &&
        box.right + size.w <= view.w - HOVER_PAD
      )
        placed.x = Math.max(placed.x, box.right);
      return placed;
    },
    [box, props.layout, mode, targetingKind],
  );
  const placed = at ? position(at) : null;
  const frame = useRef({ info, placed, position });
  useLayoutEffect(() => {
    frame.current = { info, placed, position };
  }, [info, placed, position]);
  useLayoutEffect(() => {
    if (!card || !onRenderedFrame) return;
    return onRenderedFrame(() => {
      const { info, placed: last, position } = frame.current;
      if (document.hidden || !info || !last) return;
      const anchor = anchorOf(info, session, worldToScreen, scale);
      if (!anchor) return;
      const next = position(anchor);
      if (Math.abs(next.x - last.x) >= 0.5 || Math.abs(next.y - last.y) >= 0.5) {
        card.style.transform = hoverTransform(next);
        last.x = next.x;
        last.y = next.y;
      }
      if (next.flipLeft !== last.flipLeft) {
        card.classList.toggle('is-flipped', next.flipLeft);
        last.flipLeft = next.flipLeft;
      }
    });
  }, [card, onRenderedFrame, session, worldToScreen, scale]);

  const strike = useHudValue((_, s) => (s.presentation.isIdle() ? s.input.snapshot().continuation : undefined));
  if (strike)
    return (
      <div className="lp-targeting lp-frame lp-strike">
        <span>
          {t(strike.action)}
          {strike.target && ` · ${t(strike.target)}`}
        </span>
        {strike.reason ? (
          <span role="status">
            {t('ui.hover.cancelled')}: {t(`rules.reason.${strike.reason.code}`, strike.reason.params)}
          </span>
        ) : (
          <button type="button" className="lp-btn" onClick={() => session.input.continueStrike?.()}>
            {t('ui.hover.continueStrike')}
          </button>
        )}
        <button
          type="button"
          className="lp-btn"
          onClick={() => session.input.cancel()}
          aria-label={t('ui.common.close')}
        >
          ×
        </button>
      </div>
    );
  if (held) return <TapPreview info={live} />;
  if (mobile && targeting && !live?.reasons.length) return <TargetingChip info={live ?? undefined} />;
  if (!info) {
    return targeting ? <TargetingChip info={live ?? undefined} /> : null;
  }

  const style: CSSProperties | undefined = placed ? { transform: hoverTransform(placed) } : undefined;
  const anchorCls = `${placed ? 'is-anchored' : ''} ${pinnedHover ? 'is-pinned' : ''} ${compare ? 'has-angles' : ''} ${placed?.flipLeft ? 'is-flipped' : ''}`;
  const angles = compare && <ShotAngles info={info} />;
  const isSelfConfirm = targeting && (targetingKind === 'self' || Boolean(info.selfSummary));

  // 1. Недоступная цель / заблокированное действие — компактная багровая пилюля с одной краткой причиной.
  if (!info.valid) {
    const firstReason = info.reasons[0];
    const outOfRangeWarn = info.warnings.find((w) => w.kind === 'outOfRange');
    const maxRange =
      firstReason && (firstReason.code === 'tooFar' || firstReason.code === 'outOfRange')
        ? ((firstReason.params?.m ??
            firstReason.params?.range ??
            (outOfRangeWarn && 'params' in outOfRangeWarn.text ? outOfRangeWarn.text.params?.m : undefined)) as
            | number
            | undefined)
        : undefined;
    const reasonText =
      info.reasons.length > 0
        ? `${info.reasons
            .slice(0, 3)
            .map((reason, i) =>
              i === 0 && maxRange !== undefined
                ? t('ui.hover.outOfRangeMax', { m: maxRange })
                : t(`rules.reason.${reason.code}`, reason.params as Record<string, number> | undefined),
            )
            .join(' · ')}${info.reasons.length > 3 ? ` +${info.reasons.length - 3}` : ''}`
        : info.warnings[0]
          ? t(info.warnings[0].text)
          : t('ui.hover.invalid');
    if (targeting && (mobile || !placed || isSelfConfirm)) {
      return <TargetingChip info={info} invalidReason={reasonText} showAngles={compare} />;
    }
    return (
      <>
        {targeting ? <TargetingChip info={info} /> : null}
        <aside
          ref={cardRef}
          className={`lp-hover lp-hover--invalid is-invalid ${anchorCls}`}
          data-hover-mode="invalid"
          style={style}
        >
          <Glyph name="warning" className="lp-hover__warnicon" />
          <span className="lp-hover__reason">{reasonText}</span>
          {info.path && <RouteCost info={info} />}
          {angles}
        </aside>
      </>
    );
  }

  // 2. Путь по земле или к объекту — сохраняем название цели рядом с дистанцией.
  if (!hasCombat && info.path && info.path.cost > 0) {
    return (
      <>
        {targeting ? <TargetingChip /> : null}
        <aside
          ref={cardRef}
          className={`lp-hover lp-hover--move is-valid ${anchorCls}`}
          data-hover-mode="move"
          style={style}
        >
          {info.title && <span className="lp-hover__label">{t(info.title)}</span>}
          <RouteCost info={info} />
          {pinnedHover ? <span className="lp-hover__pinbadge">{t('ui.hover.pinned')}</span> : null}
        </aside>
      </>
    );
  }

  // 3. Простое наведение на объект / персонажа вне боевого расчёта.
  if (!hasCombat) {
    const label = info.title ? t(info.title) : '';
    if (!label) return targeting ? <TargetingChip /> : null;
    return (
      <>
        {targeting ? <TargetingChip /> : null}
        <aside
          ref={cardRef}
          className={`lp-hover lp-hover--simple is-valid ${anchorCls}`}
          data-hover-mode="simple"
          style={style}
        >
          <span className="lp-hover__label">{label}</span>
          {liveTargetHp ? <span className="lp-hover__hp lp-num">{liveTargetHp}</span> : null}
          {info.target.entity ? <span className="lp-hover__pinbadge">{t('ui.hover.examineHint')}</span> : null}
        </aside>
      </>
    );
  }

  // 4. Боевое действие / цель — компактный тактический бейдж (никогда не дублируем баннер AoE / self поверх TargetingChip).
  const criticalWarnings = info.warnings.filter(
    (w) =>
      (w.kind === 'opportunityAttack' && !info.path) ||
      w.kind === 'friendlyFire' ||
      w.kind === 'breaksConcentration' ||
      w.kind === 'longRange',
  );
  const visibleModifiers = criticalWarnings.some((w) => w.kind === 'longRange')
    ? info.modifiers.filter((m) => !('key' in m.label && m.label.key === 'ui.mod.longRange'))
    : info.modifiers;
  const hasMods = visibleModifiers.length > 0 || info.cover !== 'none' || info.highGround;
  const hasMetrics = info.hitChance !== undefined || !!info.save || !!info.expectedDamage || !!info.heal;
  if (targeting && (!placed || isSelfConfirm)) {
    return <TargetingChip info={info} showAngles={compare} />;
  }
  // При наведении на точку AoE без имени цели и без цифр/модификаторов не дублируем название заклинания вторым баннером.
  if (targeting && !compare && !info.title && !hasMetrics && !hasMods && criticalWarnings.length === 0) {
    return <TargetingChip info={info} />;
  }
  const label = targeting && !info.title ? undefined : (info.title ?? info.action?.name);
  const showWeaponLine = Boolean((info.weapon || info.action) && (info.title || (info.path && info.path.cost > 0)));
  const weaponLabel = info.weapon ? info.weapon.name : info.action?.name;

  return (
    <>
      {targeting ? <TargetingChip info={info} hideForecast /> : null}
      <aside
        ref={cardRef}
        className={`lp-hover lp-hover--combat is-valid ${anchorCls}`}
        data-hover-mode="combat"
        style={style}
      >
        <div className="lp-hover__top">
          <div className="lp-hover__target">
            {label ? <span className="lp-hover__label">{t(label)}</span> : null}
            {info.title && info.targetAc !== undefined ? (
              <span className="lp-hover__ac lp-num">{t('ui.hud.acValue', { n: info.targetAc })}</span>
            ) : null}
            {info.title && liveTargetHp ? <span className="lp-hover__hp lp-num">{liveTargetHp}</span> : null}
          </div>
          <div className="lp-hover__metrics">
            {!info.forecast && info.hitChance !== undefined ? (
              <b className="lp-hover__pct lp-num">{t.pct(info.hitChance)}</b>
            ) : null}
            {!info.forecast && info.save ? (
              <span className="lp-hover__save lp-num">
                {t('ui.hover.saveCompact', { dc: info.save.dc, pct: t.pct(info.save.failChance) })}
              </span>
            ) : null}
            {!info.forecast && info.expectedDamage ? (
              <span
                className="lp-hover__dmg lp-dice"
                style={{ '--kw-color': `var(--dmg-${info.expectedDamage.type})` } as CSSProperties}
              >
                {info.targetCount && info.targetCount > 1 ? `${info.targetCount}× ` : ''}
                {info.expectedDamage.dice}
                {defense && (
                  <>
                    {' '}
                    · {{ resist: '½', immune: '0', vulnerable: '×2' }[defense]}{' '}
                    {t(`rules.glossary.damage.${damageType}.name`)} ({t(`ui.sheet.defense.${defense}`)}) · ≈
                    {t.num(info.expectedDamage.expected)}
                  </>
                )}
              </span>
            ) : null}
            {info.heal ? <span className="lp-hover__heal lp-dice">+{info.heal.dice}</span> : null}
          </div>
        </div>
        {info.path && info.path.cost > 0 && <RouteCost info={info} />}
        <Forecast info={info} />
        {showWeaponLine && weaponLabel ? (
          <div className="lp-hover__weapon">
            <span className="lp-hover__weapon-name">
              <Glyph name={weaponGlyph(info.weapon?.kind)} />
              <span>{t(weaponLabel)}</span>
              {info.weapon?.thrown ? <span className="lp-hover__thrown">({t('ui.hover.thrownDrop')})</span> : null}
            </span>
          </div>
        ) : null}
        {hasMods ? (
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
            {visibleModifiers.map((m, i) => {
              const modLabel = (
                <span key={t(m.label)} className={m.mode ? `is-${m.mode}` : ''}>
                  {m.mode === 'advantage' ? '▲ ' : m.mode === 'disadvantage' ? '▼ ' : ''}
                  {t(m.label)}
                  {m.value !== undefined ? ` ${t.signed(m.value)}` : ''}
                  {m.dice ? ` ${m.dice}` : ''}
                </span>
              );
              return m.ref ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: модификаторы упорядочены
                <Keyword key={i} tref={m.ref}>
                  {modLabel}
                </Keyword>
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: модификаторы упорядочены
                <span key={i} className={`lp-chip ${m.mode ? `is-${m.mode}` : ''}`}>
                  {modLabel}
                </span>
              );
            })}
          </div>
        ) : null}
        {criticalWarnings.length > 0 ? (
          <ul className="lp-hover__warnings">
            {criticalWarnings.map((w) => (
              <li key={w.kind} className={`is-${w.kind}`}>
                <Glyph name="warning" />
                {w.kind === 'longRange' ? '▼ ' : ''}
                {warningText(session, t, w)}
              </li>
            ))}
          </ul>
        ) : null}
        {angles}
        {pinnedHover ? (
          <div className="lp-hover__hint">{t('ui.hover.pinned')}</div>
        ) : info.target.entity ? (
          <div className="lp-hover__hint">{t('ui.hover.examineHint')}</div>
        ) : null}
      </aside>
    </>
  );
}

function TapPreview({ info }: { info: HoverInfoVM | null }) {
  const { session, setWindows } = useUi();
  const { input } = session;
  const t = useT();
  const target = input.hover?.entity;
  const hp = target ? session.vm.portrait(target)?.hp : undefined;
  const damage = info?.expectedDamage;
  const defense = useHudValue(
    (vm) => (target && damage ? hoverDefense(vm, target, damage.type) : undefined),
    undefined,
    [target, damage?.type],
  );
  const snap = input.snapshot();
  const name = info?.title ?? info?.action?.name ?? (target ? session.vm.portrait(target)?.name : undefined);
  const cancel = () => input.clearHover?.();
  const scene = input.mode;
  const addTarget = scene.kind === 'targeting' && scene.needed > scene.picked.length + 1;
  const preview = info?.preview.filter(
    (p) =>
      'key' in p &&
      ['ui.preview.talk', 'ui.preview.open', 'ui.preview.pickLock', 'ui.preview.climb', 'ui.preview.loot'].includes(
        p.key,
      ),
  );
  const affected = input.overlay.aoe?.affected ?? [];
  const action =
    info?.cursor === 'move'
      ? t('ui.touch.move')
      : addTarget || info?.cursor === 'default'
        ? t('ui.touch.pick')
        : t('ui.hud.confirm');
  return (
    <section className="lp-hand-preview" aria-live="polite">
      <div className="lp-hand-stats">
        {name && <b>{t(name)}</b>}
        {hp && (
          <span>
            {hp.shown}/{hp.max} ♥
          </span>
        )}
        {info?.targetAc !== undefined && <span>{t('ui.hud.acValue', { n: info.targetAc })}</span>}
        {info?.action && info.title && <span>{t(info.action.name)}</span>}
        {preview?.map((p) => (
          <span key={t(p)}>{t(p)}</span>
        ))}
        {info?.path && <RouteCost info={info} />}
        {info && <Forecast info={info} />}
        {!info?.forecast && info?.hitChance !== undefined && <strong>{t.pct(info.hitChance)}</strong>}
        {!info?.forecast && info?.save && (
          <strong>{t('ui.hover.saveCompact', { dc: info.save.dc, pct: t.pct(info.save.failChance) })}</strong>
        )}
        {!info?.forecast && damage && (
          <span className="lp-dice">
            {damage.dice}
            {defense && ` · ${t(`ui.sheet.defense.${defense}`)} · ≈${t.num(damage.expected)}`}
          </span>
        )}
        {info?.heal && <span className="lp-hover__heal">+{info.heal.dice}</span>}
        {affected.length > 0 && (
          <span>
            <Glyph name="target" /> {affected.length}
          </span>
        )}
        {info?.selfSummary && <span>{t(info.selfSummary)}</span>}
        {info?.modifiers
          .filter(
            (m) =>
              !(
                'key' in m.label &&
                m.label.key === 'ui.mod.longRange' &&
                info.warnings.some((w) => w.kind === 'longRange')
              ),
          )
          .map((m) => (
            <small key={t(m.label)}>
              {m.mode === 'advantage' ? '▲ ' : m.mode === 'disadvantage' ? '▼ ' : ''}
              {t(m.label)} {m.value !== undefined ? t.signed(m.value) : m.dice}
            </small>
          ))}
        {info?.warnings
          .filter((w) => w.kind !== 'opportunityAttack' || !info.path)
          .map((w) => (
            <em key={w.kind}>
              <Glyph name="warning" />
              {warningText(session, t, w)}
            </em>
          ))}
        {info?.reasons.slice(0, 3).map((reason) => (
          <em key={reason.code}>{t(`rules.reason.${reason.code}`, reason.params)}</em>
        ))}
        {scene.kind === 'targeting' && snap.slotLevel ? (
          <span>
            {t('ui.hud.circle')} {roman(snap.slotLevel)}
          </span>
        ) : null}
        {scene.kind === 'targeting' && <TargetingOptions compact />}
      </div>
      {info && <ShotAngles info={info} />}
      <div className="lp-hand-confirm">
        <button type="button" className="lp-hand-icon" aria-label={t('ui.touch.cancel')} onClick={cancel}>
          <Glyph name="close" />
        </button>
        {target && (
          <button
            type="button"
            className="lp-hand-icon"
            aria-label={t('ui.tip.examine')}
            onClick={() => {
              input.inspect?.(target);
              setWindows((w) => ({ ...w, sheet: target }));
            }}
          >
            <Glyph name="eye" />
          </button>
        )}
        {info?.valid && (
          <button type="button" className="lp-btn lp-btn--primary" onClick={() => input.confirmTap?.()}>
            {action}
          </button>
        )}
      </div>
    </section>
  );
}

function TargetingChip(props: {
  info?: HoverInfoVM;
  invalidReason?: string;
  showAngles?: boolean;
  hideForecast?: boolean;
}) {
  const { session, mobile } = useUi();
  const t = useT();
  const pending = useUiState((s) => s.confirmation);
  const chip = useHudValue((vm, s) => {
    const snap = s.input.snapshot();
    const mode = snap.mode;
    if (mode.kind !== 'targeting') return null;
    const actor = mode.actor;
    const slot = vm
      .hotbar(actor)
      .tabs.flatMap((x) => x.slots)
      .find((x) => x.active);
    const st = s.getState();
    const grouped: { id: string; name: UiText; count: number; lastIndex: number }[] = [];
    mode.picked.forEach((eid, idx) => {
      const existing = grouped.find((g) => g.id === eid);
      if (existing) {
        existing.count += 1;
        existing.lastIndex = idx;
      } else {
        const ent = st.entities[eid];
        const name: UiText = ent
          ? typeof ent.name === 'string'
            ? { key: ent.name }
            : { text: ent.name.text }
          : { text: eid };
        grouped.push({ id: eid, name, count: 1, lastIndex: idx });
      }
    });
    return {
      actor,
      name: slot?.name ?? { key: s.content.actions[mode.choice.action]?.name ?? mode.choice.action },
      picked: mode.points?.length ?? mode.picked.length,
      points: mode.points,
      minPoints: mode.minPoints ?? slot?.minPoints,
      aoe: slot?.aoe,
      range: slot?.range,
      healing: snap.healing,
      needed: mode.needed,
      fillLast: mode.fillLast,
      grouped,
      upcastHints: slot?.upcastHints,
      canConfirm: Boolean(snap.canConfirm),
    };
  });
  if (!chip) return null;
  const info = props.info;
  const warnings = pending?.kind === 'cast' ? pending.warnings : info?.warnings;
  const concWarn = warnings?.find((w) => w.kind === 'breaksConcentration');
  const ffWarn = warnings?.find((w) => w.kind === 'friendlyFire');
  return (
    <div className="lp-targeting lp-frame">
      {chip.name ? <span className="lp-targeting__name lp-title">{t(chip.name)}</span> : null}
      {chip.aoe && (
        <span className="lp-targeting__metric lp-num">
          {t(`ui.shape.${chip.aoe.shape}`, { m: chip.aoe.size })}
          {chip.range !== undefined &&
            Number.isFinite(chip.range) &&
            ` · ${t('ui.fact.range')}: ${t('ui.common.meters', { m: chip.range })}`}
        </span>
      )}
      {mobile && !chip.canConfirm && chip.needed === 1 && (
        <span className="lp-targeting__count">{t('ui.touch.target')}</span>
      )}
      <TargetingOptions hints={chip.upcastHints} />
      {props.showAngles && info && <ShotAngles info={info} />}
      {chip.points ? (
        <div className="lp-targeting__picks" data-impact-count={chip.picked}>
          <span aria-live="polite">
            {t(chip.minPoints === chip.needed ? 'ui.hud.requiredPoints' : 'ui.hud.points', {
              needed: chip.needed,
              picked: chip.picked,
            })}
          </span>
          {chip.points.map((point, i) => (
            <button
              type="button"
              className="lp-targeting__pick"
              // biome-ignore lint/suspicious/noArrayIndexKey: impacts can coincide and are removed by their ordinal.
              key={`${point.x}:${point.z}:${i}`}
              aria-label={t('ui.hud.removePoint', { n: i + 1 })}
              onClick={() => session.input.removeTarget?.(i)}
            >
              {i + 1} ×
            </button>
          ))}
        </div>
      ) : chip.needed > 1 ? (
        <span className="lp-targeting__count">{t('ui.hud.targets', { picked: chip.picked, needed: chip.needed })}</span>
      ) : null}
      {chip.healing && chip.picked > 0 && (
        <div className="lp-heal-plan">
          <strong>{t('ui.hud.healingLeft', { remaining: chip.healing.remaining, pool: chip.healing.pool })}</strong>
          <button type="button" className="lp-btn" onClick={() => session.input.setHealingAllocation?.()}>
            {t('ui.hud.autoHeal')}
          </button>
          {chip.healing.targets.map(({ id, missing }) => {
            const plan = chip.healing;
            if (!plan) return null;
            const n = plan.allocation[id] ?? 0;
            return (
              <label key={id}>
                {t(chip.grouped.find((g) => g.id === id)?.name)} (−{missing})
                <input
                  type="number"
                  min={0}
                  max={n + plan.remaining}
                  value={n}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const amount = Math.max(0, Math.min(n + plan.remaining, Math.trunc(e.target.valueAsNumber || 0)));
                    session.input.setHealingAllocation?.({ ...plan.allocation, [id]: amount });
                  }}
                />
              </label>
            );
          })}
        </div>
      )}
      {chip.grouped.length > 0 ? (
        <div className="lp-targeting__picks">
          {chip.grouped.map((g) => (
            <button
              key={g.id}
              type="button"
              className="lp-targeting__pick"
              aria-label={t('ui.hud.removeTarget', { who: g.name })}
              onClick={(e) => {
                e.currentTarget.blur();
                session.input.removeTarget?.(g.lastIndex);
              }}
            >
              <span>
                {t(g.name)}
                {g.count > 1 ? ` ×${g.count}` : ''}
              </span>
              <Glyph name="close" />
            </button>
          ))}
        </div>
      ) : null}
      {info?.selfSummary ? <span className="lp-targeting__summary">{t(info.selfSummary)}</span> : null}
      {info && !props.hideForecast && !props.invalidReason && <Forecast info={info} />}
      {!info?.forecast && info?.save ? (
        <span className="lp-targeting__metric lp-num">
          {t('ui.hover.saveCompact', { dc: info.save.dc, pct: t.pct(info.save.failChance) })}
        </span>
      ) : null}
      {!info?.forecast && info?.expectedDamage ? (
        <span
          className="lp-targeting__metric lp-dice"
          style={{ '--kw-color': `var(--dmg-${info.expectedDamage.type})` } as CSSProperties}
        >
          {chip.needed > 1 && !chip.points ? `${chip.needed}× ` : ''}
          {info.expectedDamage.dice}
        </span>
      ) : null}
      {info?.heal ? <span className="lp-targeting__metric lp-hover__heal lp-dice">+{info.heal.dice}</span> : null}
      {concWarn ? (
        <span className="lp-targeting__warn">
          <Glyph name="warning" />
          {t(concWarn.text)}
        </span>
      ) : null}
      {ffWarn ? (
        <span className="lp-targeting__warn">
          <Glyph name="warning" />
          {warningText(session, t, ffWarn)}
        </span>
      ) : null}
      {pending?.kind === 'cast' && (
        <strong role="alert" className="lp-targeting__warn">
          {t('ui.hover.confirmRisk')}
        </strong>
      )}
      {props.invalidReason ? (
        <span className="lp-targeting__invalid">
          <Glyph name="warning" />
          {props.invalidReason}
        </span>
      ) : null}
      {chip.points || (chip.canConfirm && !props.invalidReason) ? (
        <button
          type="button"
          className="lp-btn lp-btn--primary lp-targeting__confirm"
          disabled={!chip.canConfirm || (!!chip.points && chip.picked < (chip.minPoints ?? 1))}
          onClick={(e) => {
            e.currentTarget.blur();
            session.input.confirmTargeting?.();
          }}
        >
          {chip.points
            ? t('ui.hud.confirm')
            : chip.fillLast
              ? t('ui.hud.confirmVolley', { total: chip.needed, extra: chip.needed - chip.picked })
              : chip.needed > 1
                ? t('ui.hud.confirmCount', { picked: chip.picked, needed: chip.needed })
                : t('ui.hud.confirm')}
        </button>
      ) : null}
      <button
        type="button"
        className="lp-btn lp-btn--ghost"
        onClick={(e) => {
          e.currentTarget.blur();
          session.input.clearHover?.();
          session.input.cancel();
        }}
      >
        {t(mobile ? 'ui.touch.cancel' : 'ui.hud.cancelTargeting')}
      </button>
    </div>
  );
}
