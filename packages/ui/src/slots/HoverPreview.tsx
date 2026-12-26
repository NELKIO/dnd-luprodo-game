/**
 * Компактный тактический бейдж наведения у курсора (UX-2):
 * — Движение по земле: мини-пилюля с дистанцией (`4,5 м`) и меткой провокации только при OA.
 * — Цель атаки/умения: компактный бейдж с крупным шансом попадания/СЛ, костями урона/лечения и чипами модификаторов.
 * — Недоступная цель: красная пилюля с иконкой предупреждения и ровно первой краткой причиной.
 */
import type { GameSession, HoverInfoVM, UiText } from '@luprodo/game';
import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { Glyph, type GlyphName } from '../components/Glyph';
import { usePinnedHover, useScale, useSessionValue, useUi, useUiState } from '../context';
import { roman, useT } from '../i18n/useT';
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

function weaponGlyph(kind?: 'melee' | 'ranged' | 'spell'): GlyphName {
  if (kind === 'ranged') return 'crosshair';
  if (kind === 'spell') return 'sparkles';
  return 'sword';
}

export function HoverPreview(props: SlotProps) {
  const { session, worldToScreen, mobile } = useUi();
  const held = useSessionValue((_, s) => !!s.input.snapshot().touchPreview);
  const pinnedHover = usePinnedHover();
  const scale = useScale();
  const t = useT();
  const live = useSessionValue((vm) => vm.hoverInfo());
  const hoverSuppressed = useUiState((s) => !!s.hoverSuppressed);
  const targetingKind = useSessionValue((_vm, s) =>
    s.input.mode.kind === 'targeting' ? s.input.mode.targeting : null,
  );
  const targeting = targetingKind !== null;
  const rawInfo = pinnedHover ?? (hoverSuppressed ? null : live);
  const info = isHoverRenderable(rawInfo) ? rawInfo : null;
  const hoveredEntityId = info?.target.entity;
  const liveTargetHp = useSessionValue((vm) => {
    const hp = hoveredEntityId ? vm.portrait(hoveredEntityId)?.hp : undefined;
    return hp ? `${hp.shown}/${hp.max}` : null;
  });
  const damageType = info?.expectedDamage?.type;
  const defense = useSessionValue((vm) =>
    hoveredEntityId && damageType
      ? vm.characterSheet(hoveredEntityId)?.defenses.find((d) => d.type === damageType)?.level
      : undefined,
  );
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
  const [box, setBox] = useState<{ w: number; h: number; vw: number; vh: number; partyRight: number } | null>(null);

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
    const party = !mobile && el.closest('.lp-ui')?.querySelector('.lp-party')?.getBoundingClientRect();
    const partyRight =
      party && atY + h / 2 > (party.top - pr.top) / s && atY - h / 2 < (party.bottom - pr.top) / s
        ? (party.right - pr.left) / s + HOVER_PAD
        : 0;
    setBox((prev) =>
      prev && prev.w === w && prev.h === h && prev.vw === vw && prev.vh === vh && prev.partyRight === partyRight
        ? prev
        : { w, h, vw, vh, partyRight },
    );
  }, [atX, atY, scale, props.layout, mode, info, pinnedHover]);

  if (held) return <TapPreview info={live} />;
  if (mobile && targeting && !live?.reasons.length) return <TargetingChip info={live ?? undefined} />;
  if (!info) {
    return targeting ? <TargetingChip info={live ?? undefined} /> : null;
  }

  const view = box ? { w: box.vw, h: box.vh } : LAYOUTS[props.layout].canvas;
  const size = box ? { w: box.w, h: box.h } : FALLBACK_HOVER_SIZE[mode === 'none' ? 'simple' : mode];
  const placed = at ? placeHover(at, size, view) : null;
  if (placed && box && box.partyRight + size.w <= view.w - HOVER_PAD) placed.x = Math.max(placed.x, box.partyRight);
  const style = placed ? ({ '--hover-x': `${placed.x}px`, '--hover-y': `${placed.y}px` } as CSSProperties) : undefined;
  const anchorCls = `${placed ? 'is-anchored' : ''} ${pinnedHover ? 'is-pinned' : ''}`;
  const firstOa = info.warnings.find((w) => w.kind === 'opportunityAttack');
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
      return <TargetingChip info={info} invalidReason={reasonText} />;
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
          {liveTargetHp ? <span className="lp-hover__hp lp-num">{liveTargetHp}</span> : null}
          {info.target.entity ? <span className="lp-hover__pinbadge">{t('ui.hover.examineHint')}</span> : null}
        </aside>
      </>
    );
  }

  // 4. Боевое действие / цель — компактный тактический бейдж (никогда не дублируем баннер AoE / self поверх TargetingChip).
  const criticalWarnings = info.warnings.filter(
    (w) =>
      w.kind === 'opportunityAttack' ||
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
    return <TargetingChip info={info} />;
  }
  // При наведении на точку AoE без имени цели и без цифр/модификаторов не дублируем название заклинания вторым баннером.
  if (targeting && !info.title && !hasMetrics && !hasMods && criticalWarnings.length === 0) {
    return <TargetingChip info={info} />;
  }
  const label = targeting && !info.title ? undefined : (info.title ?? info.action?.name);
  const showWeaponLine = Boolean((info.weapon || info.action) && (info.title || (info.path && info.path.cost > 0)));
  const weaponLabel = info.weapon ? info.weapon.name : info.action?.name;
  const stEntities = session.getState().entities;
  const warningText = (w: HoverInfoVM['warnings'][number]) => {
    if (w.kind === 'opportunityAttack') return t('ui.hover.oaShort');
    if (w.kind === 'friendlyFire' && w.entities?.length) {
      const names = w.entities
        .map((id) => {
          const ent = stEntities[id];
          if (!ent) return id;
          return t(typeof ent.name === 'string' ? { key: ent.name } : { text: ent.name.text });
        })
        .join(', ');
      return t('ui.hover.friendlyFireList', { names });
    }
    return t(w.text);
  };
  return (
    <>
      {targeting ? <TargetingChip info={info} /> : null}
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
        {showWeaponLine && weaponLabel ? (
          <div className="lp-hover__weapon">
            {info.path && info.path.cost > 0 ? (
              <span className="lp-hover__walk">
                <Glyph name="boot" />
                {t('ui.hover.walkShort', { m: Math.round(info.path.cost * 10) / 10 })}
                <span className="lp-hover__arrow">→</span>
              </span>
            ) : null}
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
                {warningText(w)}
              </li>
            ))}
          </ul>
        ) : null}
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
  const defense =
    target && damage
      ? session.vm.characterSheet(target)?.defenses.find((d) => d.type === damage.type)?.level
      : undefined;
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
  const allies = affected.filter((id) => session.getState().party.members.includes(id));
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
        {info?.path && (
          <strong>
            <Glyph name="boot" /> {t('ui.common.meters', { m: Math.round(info.path.cost * 10) / 10 })}
          </strong>
        )}
        {info?.hitChance !== undefined && <strong>{t.pct(info.hitChance)}</strong>}
        {info?.save && (
          <strong>{t('ui.hover.saveCompact', { dc: info.save.dc, pct: t.pct(info.save.failChance) })}</strong>
        )}
        {damage && (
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
        {info?.warnings.map((w) => (
          <em key={w.kind}>
            <Glyph name="warning" />
            {w.kind === 'opportunityAttack'
              ? t('ui.hover.oaShort')
              : w.kind === 'friendlyFire' && allies.length
                ? t('ui.hover.friendlyFireList', {
                    names: allies.map((id) => t(session.vm.portrait(id)?.name)).join(', '),
                  })
                : t(w.text)}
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
        {scene.kind === 'targeting' && snap.upcast && snap.upcast.length > 1 && (
          <fieldset className="lp-targeting__upcast" aria-label={t('ui.hud.circle')}>
            {snap.upcast.map((lv) => (
              <button
                key={lv}
                type="button"
                className="lp-targeting__circle"
                aria-pressed={lv === snap.slotLevel}
                onClick={() => input.beginAction({ ...scene.choice, slotLevel: lv }, scene.actor)}
              >
                {roman(lv)}
              </button>
            ))}
          </fieldset>
        )}
        {scene.kind === 'targeting' &&
          snap.variants?.map((v) => (
            <button
              key={v.id}
              type="button"
              className="lp-targeting__variant"
              aria-pressed={v.id === snap.variant}
              onClick={() => input.beginAction(v.choice, scene.actor)}
            >
              {t(v.name)}
            </button>
          ))}
      </div>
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

function TargetingChip(props: { info?: HoverInfoVM; invalidReason?: string }) {
  const { session, mobile } = useUi();
  const t = useT();
  const chip = useSessionValue((vm, s) => {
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
      choice: mode.choice,
      name: slot?.name ?? { key: s.content.actions[mode.choice.action]?.name ?? mode.choice.action },
      picked: mode.picked.length,
      needed: mode.needed,
      fillLast: mode.fillLast,
      grouped,
      upcast: snap.upcast,
      slotLevel: snap.slotLevel,
      upcastHints: slot?.upcastHints,
      variant: snap.variant,
      variants: snap.variants,
      canConfirm: Boolean(snap.canConfirm),
    };
  });
  if (!chip) return null;
  const info = props.info;
  const concWarn = info?.warnings.find((w) => w.kind === 'breaksConcentration');
  const ffWarn = info?.warnings.find((w) => w.kind === 'friendlyFire');
  return (
    <div className="lp-targeting lp-frame">
      {chip.name ? <span className="lp-targeting__name lp-title">{t(chip.name)}</span> : null}
      {mobile && !chip.canConfirm && chip.needed === 1 && (
        <span className="lp-targeting__count">{t('ui.touch.target')}</span>
      )}
      {chip.upcast && chip.upcast.length > 1 ? (
        <fieldset className="lp-targeting__upcast" aria-label={t('ui.hud.circle')}>
          <span className="lp-targeting__sub">{t('ui.hud.circle')}:</span>
          {chip.upcast.map((lv) => {
            const hint = chip.upcastHints?.[lv];
            const active = (chip.slotLevel ?? chip.upcast?.[0]) === lv;
            return (
              <button
                key={lv}
                type="button"
                className={`lp-targeting__circle ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                disabled={mobile && active}
                title={hint ? t(hint) : undefined}
                onClick={(e) => {
                  e.currentTarget.blur();
                  session.input.beginAction({ ...chip.choice, slotLevel: lv }, chip.actor);
                }}
              >
                <span>{roman(lv)}</span>
                {hint ? <small>{t(hint)}</small> : null}
              </button>
            );
          })}
        </fieldset>
      ) : null}
      {chip.variants && chip.variants.length > 0 ? (
        <div className="lp-targeting__variants">
          {chip.variants.map((v) => {
            const active = (chip.variant ?? chip.variants?.[0]?.id) === v.id;
            return (
              <button
                key={v.id}
                type="button"
                className={`lp-targeting__variant ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                disabled={!v.enabled || (mobile && active)}
                onClick={(e) => {
                  e.currentTarget.blur();
                  session.input.beginAction(v.choice, chip.actor);
                }}
              >
                {t(v.name)}
              </button>
            );
          })}
        </div>
      ) : null}
      {chip.needed > 1 ? (
        <span className="lp-targeting__count">{t('ui.hud.targets', { picked: chip.picked, needed: chip.needed })}</span>
      ) : null}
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
          {chip.needed > 1 ? `${chip.needed}× ` : ''}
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
          {t(ffWarn.text)}
        </span>
      ) : null}
      {props.invalidReason ? (
        <span className="lp-targeting__invalid">
          <Glyph name="warning" />
          {props.invalidReason}
        </span>
      ) : null}
      {chip.canConfirm && !props.invalidReason ? (
        <button
          type="button"
          className="lp-btn lp-btn--primary lp-targeting__confirm"
          onClick={(e) => {
            e.currentTarget.blur();
            session.input.confirmTargeting?.();
          }}
        >
          {chip.fillLast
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
