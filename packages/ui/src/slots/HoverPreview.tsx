/**
 * Компактный тактический бейдж наведения у курсора (UX-2):
 * — Движение по земле: мини-пилюля с дистанцией (`4,5 м`) и меткой провокации только при OA.
 * — Цель атаки/умения: компактный бейдж с крупным шансом попадания/СЛ, костями урона/лечения и чипами модификаторов.
 * — Недоступная цель: красная пилюля с иконкой предупреждения и ровно первой краткой причиной.
 */
import type { GameSession, HoverInfoVM } from '@luprodo/game';
import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { Glyph } from '../components/Glyph';
import { usePinnedHover, useScale, useSessionValue, useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import { isHoverRenderable } from '../keyboard';
import { LAYOUTS } from '../layout/layouts';
import { Keyword } from '../tooltip/RichText';
import type { SlotProps } from '../types';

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
): { x: number; y: number; flipLeft: boolean } {
  const maxX = Math.max(pad, view.w - size.w - pad);
  const maxY = Math.max(pad, view.h - size.h - pad);
  let x = anchor.x + HOVER_OFFSET_X;
  let flipLeft = false;
  if (x + size.w > view.w - pad) {
    const leftX = anchor.x - HOVER_OFFSET_X - size.w;
    if (leftX >= pad || anchor.x - HOVER_OFFSET_X - pad > view.w - pad - x) {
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

export function HoverPreview(props: SlotProps) {
  const { session, worldToScreen } = useUi();
  const pinnedHover = usePinnedHover();
  const scale = useScale();
  const t = useT();
  const live = useSessionValue((vm) => vm.hoverInfo());
  const hoverSuppressed = useUiState((s) => !!s.hoverSuppressed);
  const targeting = useSessionValue((_vm, s) => s.input.mode.kind === 'targeting');
  const rawInfo = pinnedHover ?? (hoverSuppressed ? null : live);
  const info = isHoverRenderable(rawInfo) ? rawInfo : null;
  const hasCombat = info
    ? !!info.action || info.hitChance !== undefined || !!info.save || !!info.expectedDamage || !!info.heal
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
  const atX = at?.x ?? null;
  const atY = at?.y ?? null;
  const cardRef = useRef<HTMLElement>(null);
  const [box, setBox] = useState<{ w: number; h: number; vw: number; vh: number } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: пересчёт размера при смене содержимого, якоря или масштаба
  useLayoutEffect(() => {
    const el = cardRef.current;
    const parent = el?.parentElement;
    if (!el || !parent || atX === null || atY === null) return;
    const pr = parent.getBoundingClientRect();
    const s = scale > 0 ? scale : 1;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const fallback = LAYOUTS[props.layout].canvas;
    const vw = pr.width > 0 ? pr.width / s : fallback.w;
    const vh = pr.height > 0 ? pr.height / s : fallback.h;
    setBox((prev) =>
      prev && prev.w === w && prev.h === h && prev.vw === vw && prev.vh === vh ? prev : { w, h, vw, vh },
    );
  }, [atX, atY, scale, props.layout, mode, info, pinnedHover]);

  if (!info) {
    return targeting ? <TargetingChip /> : null;
  }

  const view = box ? { w: box.vw, h: box.vh } : LAYOUTS[props.layout].canvas;
  const size = box ? { w: box.w, h: box.h } : FALLBACK_HOVER_SIZE[mode === 'none' ? 'simple' : mode];
  const placed = at ? placeHover(at, size, view) : null;
  const style = placed ? ({ '--hover-x': `${placed.x}px`, '--hover-y': `${placed.y}px` } as CSSProperties) : undefined;
  const anchorCls = `${placed ? 'is-anchored' : ''} ${pinnedHover ? 'is-pinned' : ''}`;
  const firstOa = info.warnings.find((w) => w.kind === 'opportunityAttack');

  // 1. Недоступная цель / заблокированное действие — компактная багровая пилюля с одной краткой причиной.
  if (!info.valid) {
    const firstReason = info.reasons[0];
    const reasonText = firstReason
      ? t(`rules.reason.${firstReason.code}`, firstReason.params as Record<string, number> | undefined)
      : info.warnings[0]
        ? t(info.warnings[0].text)
        : t('ui.hover.invalid');
    if (targeting && !placed) {
      return <TargetingChip invalidReason={reasonText} />;
    }
    return (
      <>
        {targeting ? <TargetingChip /> : null}
        <aside
          ref={cardRef}
          className={`lp-hover lp-hover--invalid is-invalid ${anchorCls}`}
          data-hover-mode="invalid"
          style={style}
        >
          <Glyph name="warning" className="lp-hover__warnicon" />
          <span className="lp-hover__reason">{reasonText}</span>
        </aside>
      </>
    );
  }

  // 2. Движение по земле (без боевого действия) — сверхкомпактная пилюля «4,5 м» (+ OA только при угрозе).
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
          <span className="lp-hover__dist lp-num">{t('ui.common.meters', { m: info.path.cost })}</span>
          {firstOa ? (
            <span className="lp-hover__oa">
              <Glyph name="warning" />
              {t('ui.hover.oaShort')}
            </span>
          ) : null}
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
          {info.targetHp ? (
            <span className="lp-hover__hp lp-num">
              {info.targetHp.current}/{info.targetHp.max}
            </span>
          ) : null}
        </aside>
      </>
    );
  }

  // 4. Боевое действие / цель — компактный тактический бейдж (никогда не дублируем баннер AoE поверх TargetingChip).
  const criticalWarnings = info.warnings.filter((w) => w.kind === 'opportunityAttack' || w.kind === 'friendlyFire');
  const hasMods = info.modifiers.length > 0 || info.cover !== 'none' || info.highGround;
  const hasMetrics = info.hitChance !== undefined || !!info.save || !!info.expectedDamage || !!info.heal;
  if (targeting && !placed) {
    return <TargetingChip info={info} />;
  }
  // При наведении на точку AoE без имени цели и без цифр/модификаторов не дублируем название заклинания вторым баннером.
  if (targeting && !info.title && !hasMetrics && !hasMods && criticalWarnings.length === 0) {
    return <TargetingChip />;
  }
  const label = targeting && !info.title ? undefined : (info.title ?? info.action?.name);
  return (
    <>
      {targeting ? <TargetingChip /> : null}
      <aside
        ref={cardRef}
        className={`lp-hover lp-hover--combat is-valid ${anchorCls}`}
        data-hover-mode="combat"
        style={style}
      >
        <div className="lp-hover__top">
          {label ? <span className="lp-hover__label">{t(label)}</span> : null}
          <div className="lp-hover__metrics">
            {info.hitChance !== undefined ? <b className="lp-hover__pct lp-num">{t.pct(info.hitChance)}</b> : null}
            {info.save ? (
              <span className="lp-hover__save lp-num">
                {t('ui.hover.saveCompact', { dc: info.save.dc, pct: t.pct(info.save.failChance) })}
              </span>
            ) : null}
            {info.expectedDamage ? (
              <span
                className="lp-hover__dmg lp-dice"
                style={{ '--kw-color': `var(--dmg-${info.expectedDamage.type})` } as CSSProperties}
              >
                {info.expectedDamage.dice}
              </span>
            ) : null}
            {info.heal ? <span className="lp-hover__heal lp-dice">+{info.heal.dice}</span> : null}
          </div>
        </div>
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
            {info.modifiers.map((m, i) => {
              const modLabel = `${t(m.label)}${m.value !== undefined ? ` ${t.signed(m.value)}` : ''}${m.dice ? ` ${m.dice}` : ''}`;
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
                {w.kind === 'opportunityAttack' ? t('ui.hover.oaShort') : t(w.text)}
              </li>
            ))}
          </ul>
        ) : null}
        {pinnedHover ? <div className="lp-hover__hint">{t('ui.hover.pinned')}</div> : null}
      </aside>
    </>
  );
}

function TargetingChip(props: { info?: HoverInfoVM; invalidReason?: string }) {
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
  const info = props.info;
  return (
    <div className="lp-targeting lp-frame">
      {chip.name ? <span className="lp-targeting__name lp-title">{t(chip.name)}</span> : null}
      {chip.needed > 1 ? (
        <span className="lp-targeting__count">{t('ui.hud.targets', { picked: chip.picked, needed: chip.needed })}</span>
      ) : null}
      {info?.save ? (
        <span className="lp-targeting__metric lp-num">
          {t('ui.hover.saveCompact', { dc: info.save.dc, pct: t.pct(info.save.failChance) })}
        </span>
      ) : null}
      {info?.expectedDamage ? (
        <span
          className="lp-targeting__metric lp-dice"
          style={{ '--kw-color': `var(--dmg-${info.expectedDamage.type})` } as CSSProperties}
        >
          {info.expectedDamage.dice}
        </span>
      ) : null}
      {info?.heal ? <span className="lp-targeting__metric lp-hover__heal lp-dice">+{info.heal.dice}</span> : null}
      {props.invalidReason ? (
        <span className="lp-targeting__invalid">
          <Glyph name="warning" />
          {props.invalidReason}
        </span>
      ) : null}
      <button type="button" className="lp-btn lp-btn--ghost" onClick={() => session.input.cancel()}>
        {t('ui.hud.cancelTargeting')}
      </button>
    </div>
  );
}
