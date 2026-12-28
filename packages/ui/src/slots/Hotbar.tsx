/**
 * Хотбар (`09_ui_ux.md` §1.2–1.3): вкладки «Все / Общее / Класс / Заклинания / Предметы», номера клавиш 1–0,
 * значки стоимости в углу (● ▲ ◆, круг ячейки), заряды, недоступные — затемнены, причины — в тултипе.
 * Наведение подсвечивает траты в полосе ресурсов; у заклинаний с апкастом — «ящик» кругов. Справа — медальон
 * «Конец хода», слева (bg3) — компактный портрет активного персонажа.
 */
import type { GameSession, HotbarSlotVM, HotbarTabId, HotbarVM } from '@luprodo/game';
import {
  type CSSProperties,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { summonIconFor } from '../art';
import { allowEndTurn } from '../combatSafety';
import { ArtIcon, PortraitImg } from '../components/Art';
import { HpBar, TurnBadge } from '../components/Bits';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, useHudValue, useUi, useUiState } from '../context';
import { roman, useT } from '../i18n/useT';
import { LAYOUTS } from '../layout/layouts';
import { anchorOf, TipStoreContext, useTip } from '../tooltip/useTip';
import type { NpcSpeedMultiplier, SlotProps } from '../types';
import { HotbarEditor } from './HotbarEditor';
import {
  arrangeBar,
  type BarEdit,
  barKey,
  barPage,
  editBar,
  HOTKEYS,
  loadBar,
  MAX_ROWS,
  MIN_ROWS,
  resolveBarRows,
  saveBar,
} from './hotbarLayout';

const ECONOMY_GLYPH: Partial<Record<HotbarSlotVM['economy'], GlyphName>> = {
  action: 'action',
  bonus: 'bonus',
  reaction: 'reaction',
};

type TabSel = HotbarTabId | 'all' | 'core';

type UsesWithLeft = { current?: number; max?: number; left?: number };

export function nextNpcSpeed(cur: NpcSpeedMultiplier): NpcSpeedMultiplier {
  if (cur === 1) return 1.5;
  if (cur === 1.5) return 2;
  return 1;
}

function slotNameKey(name: HotbarSlotVM['name']): string {
  return 'key' in name ? `k:${name.key}:${JSON.stringify(name.params ?? null)}` : `t:${name.text}`;
}

function slotUsesCount(slot: HotbarSlotVM): number {
  const u = slot.uses as UsesWithLeft | undefined;
  if (!u) return 1;
  return u.current ?? u.left ?? 1;
}

function slotUsesMax(slot: HotbarSlotVM): number {
  const u = slot.uses as UsesWithLeft | undefined;
  if (!u) return 1;
  return u.max ?? u.current ?? u.left ?? 1;
}

/**
 * Схлопывает одинаковые расходники/зелья (один `action`, `icon`, `name` и разные `itemId`) в один стек `×N`.
 * Сохраняет раздельные `altAction` (выпить vs бросить) и выбирает первый доступный `itemId` при клике.
 */
export function stackHotbarSlots(slots: readonly HotbarSlotVM[]): HotbarSlotVM[] {
  const order: (HotbarSlotVM | string)[] = [];
  const groups = new Map<string, HotbarSlotVM[]>();
  for (const s of slots) {
    if (!s.choice.itemId) {
      order.push(s);
      continue;
    }
    const key = [
      s.choice.action,
      s.icon ?? '',
      slotNameKey(s.name),
      s.tier ?? 'primary',
      s.choice.variant ?? '',
      s.choice.slotLevel ?? '',
    ].join('|');
    const existing = groups.get(key);
    if (existing) {
      existing.push(s);
    } else {
      groups.set(key, [s]);
      order.push(key);
    }
  }
  return order.map((entry) => {
    if (typeof entry !== 'string') return entry;
    const group = groups.get(entry);
    if (!group || group.length <= 1) return group?.[0] as HotbarSlotVM;
    const rep = group.find((x) => x.enabled) ?? (group[0] as HotbarSlotVM);
    const hotkey = group[0]?.hotkey ?? group.find((x) => x.hotkey)?.hotkey;
    const totalCurrent = group.reduce((sum, x) => sum + slotUsesCount(x), 0);
    const totalMax = group.reduce((sum, x) => sum + slotUsesMax(x), 0);
    return {
      ...rep,
      ...(hotkey ? { hotkey } : {}),
      active: group.some((x) => x.active),
      ...(group.some((x) => x.urgentGlow) ? { urgentGlow: true } : {}),
      uses: { current: totalCurrent, max: totalMax },
      usesDisplay: 'count',
    };
  });
}

/** Clamp the open picker in viewport pixels, then convert the correction back to HUD coordinates. */
function fitDrawer(slot: HTMLElement) {
  const drawer = slot.querySelector<HTMLElement>('.lp-slot__drawer');
  if (!drawer) return;
  drawer.style.removeProperty('--drawer-shift');
  const box = drawer.getBoundingClientRect();
  if (!box.width || !drawer.offsetWidth) return;
  const shift = Math.max(8 - box.left, Math.min(0, document.documentElement.clientWidth - 8 - box.right));
  if (shift) drawer.style.setProperty('--drawer-shift', `${(shift * drawer.offsetWidth) / box.width}px`);
}

const SlotButton = memo(function SlotButton(props: {
  s: HotbarSlotVM;
  actor: string;
  compact?: boolean;
  hotkey?: string;
  row?: number;
  onChoose?: () => void;
}) {
  const { session, setPreview, mobile } = useUi();
  const tips = useContext(TipStoreContext);
  const hoverRef = useRef(false);
  useEffect(
    () => () => {
      if (hoverRef.current) setPreview(null);
    },
    [setPreview],
  );
  const t = useT();
  const s = props.s;
  const tip = useTip(s.tooltip);
  const name = t(s.name);
  const label = s.weaponName ? `${name} (${t(s.weaponName)})` : name;
  const arcanumCost = s.costs.find((c) => c.resource?.startsWith('mysticArcanum'));
  const arcanum = arcanumCost?.resource && session.content.resources[arcanumCost.resource];
  const usesLabel = arcanum && s.uses ? t('ui.hud.arcanumUses', { name: { key: arcanum.name }, ...s.uses }) : undefined;
  const cls = [
    'lp-slot',
    `is-${s.economy}`,
    s.enabled ? '' : 'is-disabled',
    s.active ? 'is-active' : '',
    s.urgentGlow ? 'is-urgent' : '',
    props.compact ? 'is-compact' : '',
    s.spellLevel === 0 ? 'is-cantrip' : '',
    s.spellLevel ? 'is-spell' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const eco = ECONOMY_GLYPH[s.economy];
  const upcast = s.upcast && s.upcast.length > 1 ? s.upcast : null;
  const variants = s.variants && s.variants.length > 0 ? s.variants : null;
  const hasDrawer = Boolean(upcast || variants);
  const shownSpellLevel = s.spellLevel ? (s.choice.slotLevel ?? s.spellLevel) : 0;
  return (
    <div
      className={`lp-slot-wrap ${props.compact ? 'is-compact' : ''}`}
      data-has-drawer={hasDrawer ? 'true' : undefined}
      data-slot-row={props.row}
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return;
        if (hasDrawer && !mobile) fitDrawer(event.currentTarget);
        hoverRef.current = true;
        setPreview(s.costs);
      }}
      onPointerLeave={() => {
        hoverRef.current = false;
        setPreview(null);
      }}
    >
      <button
        type="button"
        className={cls}
        data-action={s.choice.action}
        aria-label={usesLabel ? `${label} · ${usesLabel}` : label}
        title={usesLabel}
        aria-disabled={!s.enabled}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          if (!s.enabled) {
            if (mobile) {
              tips.openNow(0, s.tooltip, anchorOf(e.currentTarget));
              tips.pin();
            } else {
              e.currentTarget.classList.remove('is-rejected');
              void e.currentTarget.offsetWidth;
              e.currentTarget.classList.add('is-rejected');
              tips.openNow(0, s.tooltip, anchorOf(e.currentTarget));
            }
            return;
          }
          props.onChoose?.();
          session.input.beginAction(s.choice, props.actor);
        }}
        {...tip}
        onFocus={(event) => {
          if (hasDrawer && !mobile && event.currentTarget.parentElement) fitDrawer(event.currentTarget.parentElement);
          tip.onFocus?.(event);
        }}
      >
        <ArtIcon icon={s.icon} kind={s.choice.action} label={name} />
        {props.hotkey && <kbd className="lp-slot__key">{props.hotkey}</kbd>}
        {eco ? (
          <span className={`lp-slot__eco lp-pip--${s.economy}`}>
            <Glyph name={eco} />
          </span>
        ) : null}
        {shownSpellLevel ? <span className="lp-slot__level">{roman(shownSpellLevel)}</span> : null}
        {s.concentration ? (
          <span
            className={`lp-slot__conc ${s.breaksConcentration ? 'is-breaks' : ''}`}
            title={s.breaksConcentration ? t(s.breaksConcentration) : undefined}
          >
            <Glyph name="concentration" />
          </span>
        ) : null}
        {s.uses ? (
          <span className={`lp-slot__uses ${shownSpellLevel ? 'has-level' : ''}`}>
            {s.usesDisplay === 'count' ? `×${s.uses.current}` : t('ui.hud.uses', s.uses)}
          </span>
        ) : null}
      </button>
      {hasDrawer && !mobile ? (
        <div className="lp-slot__drawer">
          <div className="lp-slot__drawer-inner">
            {upcast ? (
              <div className="lp-slot__upcasts">
                {upcast.map((lv) => {
                  const hint = s.upcastHints?.[lv];
                  const isCur = (s.choice.slotLevel ?? upcast[0]) === lv;
                  return (
                    <button
                      key={lv}
                      type="button"
                      className={`lp-slot__upcast ${isCur ? 'is-active' : ''}`}
                      disabled={s.active && isCur}
                      onClick={(e) => {
                        if (e.detail > 0) e.currentTarget.blur();
                        session.input.beginAction({ ...s.choice, slotLevel: lv }, props.actor);
                      }}
                    >
                      <span className="lp-slot__upcast-lv">{roman(lv)}</span>
                      {hint ? <span className="lp-slot__upcast-hint">{t(hint)}</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {variants ? (
              <div className="lp-slot__variants">
                {variants.map((v) => {
                  const isCur = s.active && (s.choice.variant ?? s.variants?.[0]?.id) === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={`lp-slot__variant ${isCur ? 'is-active' : ''}`}
                      disabled={!v.enabled || isCur}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        session.input.beginAction(v.choice, props.actor);
                      }}
                    >
                      {t(v.name)}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
});

function ActorCard(props: { actor: string; compact: boolean }) {
  const t = useT();
  const data = useHudValue((vm, s) => {
    const p = vm.portrait(props.actor);
    const ent = s.getState().entities[props.actor];
    const isSummon = Boolean(
      ent?.summon ||
        (ent as { summonedBy?: string } | undefined)?.summonedBy ||
        ent?.templateId === 'spiritualWeaponToken',
    );
    const fallbackIcon = summonIconFor(
      ent?.templateId,
      ent?.modelKey ?? (p?.portrait === 'spiritual-weapon' ? 'spiritual-weapon' : undefined),
    );
    return { p, isSummon, fallbackIcon };
  });
  const tip = useTip({ kind: 'entity', id: props.actor });
  const p = data.p;
  if (!p) return null;
  const name = t(p.name);
  return (
    <div className={`lp-actorcard ${props.compact ? 'is-compact' : ''} ${p.isTurn ? 'is-turn' : ''}`} {...tip}>
      <div className="lp-actorcard__frame lp-portrait-frame">
        <PortraitImg
          portrait={p.portrait}
          name={name}
          isSummon={data.isSummon}
          fallbackIcon={data.isSummon ? data.fallbackIcon : undefined}
        />
        {p.isTurn ? <TurnBadge className="lp-actorcard__turn" title={t('ui.hud.yourTurn')} /> : null}
      </div>
      {!props.compact ? (
        <div className="lp-actorcard__ac" title={t('ui.hud.acValue', { n: p.ac })}>
          <Glyph name="shield" />
          <span>{p.ac}</span>
        </div>
      ) : null}
      <div className="lp-actorcard__name">{name}</div>
      {!props.compact ? (
        <HpBar current={p.hp.current} max={p.hp.max} temp={p.hp.temp} shown={p.hp.shown} bloodied={p.bloodied} />
      ) : null}
    </div>
  );
}

export function EndTurnBanner() {
  const { mobile } = useUi();
  const unused = useUiState((s) => (s.confirmation?.kind === 'endTurn' ? s.confirmation.unused : undefined));
  const t = useT();
  const [before, after] = t(mobile ? 'ui.hud.endTurn.tap' : 'ui.hud.endTurn.repeat').split('{key}');
  // Keep the live region mounted so screen readers announce the inserted message.
  return (
    <div className="lp-endturn-status" role="status" aria-live="assertive" aria-atomic="true">
      {unused && (
        <div className="lp-endturn-banner">
          <Glyph name="warning" />
          <span>
            <strong>
              {unused.action ? t('ui.hud.endTurn.action') : t('ui.hud.endTurn.attacks', { n: unused.attacks })}
            </strong>
            {' — '}
            {before}
            {after !== undefined && <kbd className="lp-kbd">Space</kbd>}
            {after}
          </span>
        </div>
      )}
    </div>
  );
}

function EndTurn(props: { endTurn: HotbarVM['endTurn'] }) {
  const { session, store } = useUi();
  const confirming = useUiState((s) => s.confirmation?.kind === 'endTurn');
  const t = useT();
  const turn = useHudValue((vm) => {
    const init = vm.initiative();
    return init.inCombat ? { cur: init.entries[init.currentIndex]?.name } : null;
  });
  if (!turn) return null;
  const mine = props.endTurn.visible && props.endTurn.enabled;
  const waitingReaction = Boolean(props.endTurn.waitingReaction);
  const spent = mine && Boolean(props.endTurn.allSpent);
  const label = mine
    ? t(confirming ? 'ui.hud.confirmEndTurn' : 'ui.hud.endTurn')
    : waitingReaction
      ? t('ui.hud.waitingReaction')
      : turn.cur
        ? t('ui.hud.turnOf', { who: turn.cur })
        : t('ui.hud.enemyTurn');
  return (
    <button
      type="button"
      className={`lp-endturn ${mine ? 'is-ready' : 'is-waiting'}${spent ? ' is-spent' : ''}${confirming ? ' is-confirming' : ''}`}
      disabled={!mine}
      onClick={(e) => {
        e.currentTarget.blur();
        if (allowEndTurn(session, store)) session.input.endTurn();
      }}
      title={label}
    >
      <span className="lp-endturn__icon">
        <Glyph name={confirming ? 'warning' : mine ? 'arrow' : 'hourglass'} />
      </span>
      <span className="lp-endturn__label" aria-live={confirming ? 'off' : 'polite'}>
        {label}
      </span>
      {mine ? <kbd className="lp-kbd">Space</kbd> : null}
    </button>
  );
}

type LiveWithNpcSpeed = GameSession['live'] & {
  readonly npcSpeed?: NpcSpeedMultiplier;
  setNpcSpeed?(mult: NpcSpeedMultiplier): void;
};

export function DockTools() {
  const { session, preset, onTogglePreset, npcSpeed, onCycleNpcSpeed, mobile } = useUi();
  const t = useT();
  const live = session.live as LiveWithNpcSpeed | undefined;
  const [localSpeed, setLocalSpeed] = useState<NpcSpeedMultiplier>(() => live?.npcSpeed ?? 1);
  const speed = npcSpeed ?? localSpeed;
  const speedText = `${speed}x`;
  const boosted = speed > 1;
  const presetLabel = t(preset === 'twilight' ? 'ui.hud.atmosphere.twilight' : 'ui.hud.atmosphere.sakura');
  const atmoTip = mobile
    ? `${t('ui.hud.style')}: ${presetLabel}`
    : t('ui.hud.atmosphere.tooltip', { mode: presetLabel });
  const speedTip = t('ui.hud.npcSpeed.tooltip');
  const speedAria = t('ui.hud.npcSpeed.label', { speed: speedText });
  return (
    <div className="lp-dock-tools">
      <button
        type="button"
        className="lp-dock-tool lp-dock-tool--atmosphere"
        data-dock-atmosphere={preset}
        title={atmoTip}
        aria-label={atmoTip}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          onTogglePreset?.();
        }}
      >
        <Glyph name={preset === 'twilight' ? 'moon' : 'sun'} />
      </button>
      <button
        type="button"
        className={`lp-dock-tool lp-dock-tool--speed ${boosted ? 'is-boosted' : ''}`}
        data-dock-npc-speed={String(speed)}
        title={speedTip}
        aria-label={speedAria}
        aria-pressed={boosted}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          if (onCycleNpcSpeed) {
            onCycleNpcSpeed();
          } else {
            const next = nextNpcSpeed(speed);
            setLocalSpeed(next);
            live?.setNpcSpeed?.(next);
          }
        }}
      >
        <Glyph name="fastForward" />
        <span className="lp-dock-tool__text">{speedText}</span>
      </button>
    </div>
  );
}

function ActionGrid({
  identity,
  actor,
  bar,
  columns,
}: {
  identity: string;
  actor: string;
  bar: HotbarVM;
  columns: number;
}) {
  const { store, mobile, pushToast } = useUi();
  const storageWarning = useRef(false);
  const persist = useCallback(
    (next: ReturnType<typeof loadBar>) => {
      const saved = saveBar(identity, next);
      if (!saved && !storageWarning.current) pushToast({ tone: 'warn', text: { key: 'ui.hud.layoutTemporary' } });
      storageWarning.current = !saved;
    },
    [identity, pushToast],
  );
  const [expanded, expand] = useState(false);
  const t = useT();
  const [layout, setLayout] = useState(() => loadBar(identity));
  const [tab, setTab] = useState<TabSel>(() => (layout.order ? 'all' : 'core'));
  const [requested, setPage] = useState(0);
  const editing = !layout.locked && (!mobile || expanded);
  const tabs = useMemo(
    () =>
      bar.tabs.map((x) => {
        const slots = stackHotbarSlots(x.slots);
        // Keep cantrips together, then highest circles first. Explicit player layouts still win in arrangeBar.
        if (x.id === 'spells') {
          const rank = (slot: HotbarSlotVM) =>
            slot.spellLevel === 0 ? Number.MAX_SAFE_INTEGER : (slot.spellLevel ?? -1);
          slots.sort((a, b) => rank(b) - rank(a));
        }
        return { ...x, slots };
      }),
    [bar],
  );
  const hasCore = tabs.some((group) => group.slots.some((slot) => slot.core));
  const categories: TabSel[] = [...(hasCore ? ['core' as const] : []), 'all', ...tabs.map((x) => x.id)];
  const selected = !editing && categories.includes(tab) ? tab : 'all';
  const labelFor = (id: TabSel) =>
    id === 'core' ? t('ui.hud.tab.core') : id === 'all' ? t('ui.hud.tab.all') : t(tabs.find((x) => x.id === id)?.label);
  const current = tabs.find((x) => x.id === selected);
  const { page, pages, main, utility, order, displayRows } = useMemo(() => {
    const all = tabs.flatMap((x) => x.slots);
    const order = arrangeBar(
      [...all.filter((x) => x.tier === 'urgent'), ...all.filter((x) => x.tier !== 'urgent')],
      layout.order,
    );
    const coreIds = new Set(all.filter((s) => s.core || s.tier === 'urgent').map((s) => s.id));
    const visible =
      selected === 'core'
        ? { main: [...order.main, ...order.utility].filter((id): id is string => !!id && coreIds.has(id)), utility: [] }
        : current
          ? { main: current.slots.map((s) => s.id), utility: [] }
          : order;
    const displayRows = resolveBarRows(layout, all, visible, columns);
    const size = mobile ? Math.max(visible.main.length, 1) : columns * displayRows;
    return { ...barPage(all, visible, size, requested), order, displayRows };
  }, [columns, current, layout, requested, tabs, mobile, selected]);

  // Remember new actions once slotted, without writing on hover, charge or targeting updates.
  useEffect(() => {
    if (!layout.order || layout.order === order) return;
    const next = { ...layout, order };
    setLayout(next);
    persist(next);
  }, [persist, layout, order]);

  useLayoutEffect(() => {
    store.hotbar = { actor, cells: main };
    return () => {
      store.hotbar = undefined;
    };
  }, [actor, main, store]);

  function edit(change: BarEdit) {
    const next = editBar(layout, change);
    if (next === layout) return;
    setLayout(next);
    persist(next);
    if (change.type === 'reset' || tab !== 'all') {
      setTab(change.type === 'reset' ? 'core' : 'all');
      setPage(0);
    } else if (change.type === 'rows' && next.rows !== null) {
      setPage(Math.floor((page * displayRows) / next.rows));
    }
  }
  if (mobile) {
    const close = () => {
      expand(false);
    };
    return (
      <div className={`lp-hand-actions ${expanded ? 'is-open' : ''}`}>
        {expanded ? (
          <div className="lp-hand-action-head">
            {editing ? (
              <>
                <span>{t('ui.touch.edit')}</span>
                <button
                  type="button"
                  className="lp-hand-icon"
                  aria-label={t('ui.bar.reset')}
                  onClick={() => edit({ type: 'reset' })}
                >
                  <Glyph name="restore" />
                </button>
              </>
            ) : (
              <div className="lp-hotbar__tabs" role="tablist">
                {categories.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    className={`lp-tab ${selected === id ? 'is-active' : ''}`}
                    data-hud-tab={id}
                    aria-selected={selected === id}
                    onClick={() => setTab(id)}
                  >
                    {labelFor(id)}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="lp-hand-icon"
              aria-pressed={editing}
              aria-label={editing ? t('ui.touch.done') : t('ui.touch.edit')}
              onClick={() => edit({ type: 'toggle' })}
            >
              <Glyph name={editing ? 'unlock' : 'lock'} />
            </button>
            <button type="button" className="lp-hand-icon" aria-label={t('ui.common.close')} onClick={close}>
              <Glyph name="close" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="lp-hand-icon lp-hand-expand"
            aria-label={t('ui.touch.actions')}
            onClick={() => expand(true)}
          >
            <Glyph name="chevron" />
          </button>
        )}
        {editing ? (
          <HotbarEditor main={main} utility={utility} move={(from, to) => edit({ type: 'move', order, from, to })} />
        ) : (
          <div key={tab} className="lp-hand-ribbon">
            {[...main, ...utility].map(
              ({ slot }) => slot && <SlotButton key={slot.id} s={slot} actor={actor} onChoose={close} />,
            )}
          </div>
        )}
      </div>
    );
  }
  const lockTip = t(editing ? 'ui.bar.lock' : 'ui.bar.unlock');
  // Preserve interior gaps: their indices are also keyboard bindings.
  const visibleMain = main.slice(
    0,
    main.reduce((last, cell, i) => (cell.slot ? i + 1 : last), 0),
  );
  return (
    <div
      className={`lp-hotbar lp-frame ${utility.length ? 'has-utility' : ''} ${editing ? 'is-editing' : ''}`}
      style={
        { '--hotbar-cols': editing ? columns : Math.min(columns, Math.max(1, visibleMain.length)) } as CSSProperties
      }
    >
      <div className="lp-hotbar__head">
        {editing ? (
          <div className="lp-hotbar__tools">
            <span className="lp-hotbar__hint" title={t('ui.bar.move')}>
              <Glyph name="hand" />
              {t('ui.bar.move')}
            </span>
            <button
              type="button"
              title={t('ui.bar.reset')}
              aria-label={t('ui.bar.reset')}
              onClick={() => edit({ type: 'reset' })}
            >
              <Glyph name="restore" />
            </button>
            <button
              type="button"
              title={t('ui.bar.less')}
              aria-label={t('ui.bar.less')}
              disabled={displayRows <= MIN_ROWS}
              onClick={() => edit({ type: 'rows', delta: -1, current: displayRows })}
            >
              −
            </button>
            <span title={t('ui.bar.rows', { n: displayRows })}>{displayRows}</span>
            <button
              type="button"
              title={t('ui.bar.more')}
              aria-label={t('ui.bar.more')}
              disabled={displayRows >= MAX_ROWS}
              onClick={() => edit({ type: 'rows', delta: 1, current: displayRows })}
            >
              +
            </button>
          </div>
        ) : (
          <div className="lp-hotbar__tabs" role="tablist">
            {categories.map((id) => {
              const active = selected === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  data-hud-tab={id}
                  aria-selected={active}
                  className={`lp-tab ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    setTab(id);
                    setPage(0);
                  }}
                >
                  {labelFor(id)}
                </button>
              );
            })}
          </div>
        )}
        {pages > 1 && (
          <div className="lp-hotbar__tools">
            <button
              type="button"
              title={t('ui.bar.prev')}
              aria-label={t('ui.bar.prev')}
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              <Glyph name="chevron" />
            </button>
            <span aria-live="polite">
              {page + 1}/{pages}
            </span>
            <button
              type="button"
              title={t('ui.bar.next')}
              aria-label={t('ui.bar.next')}
              disabled={page === pages - 1}
              onClick={() => setPage(page + 1)}
            >
              <Glyph name="chevron" />
            </button>
          </div>
        )}
        <button
          type="button"
          className="lp-hotbar__lock"
          title={lockTip}
          aria-label={lockTip}
          aria-pressed={editing}
          onClick={(e) => {
            if (e.detail) e.currentTarget.blur();
            edit({ type: 'toggle' });
          }}
        >
          <Glyph name={editing ? 'unlock' : 'lock'} />
        </button>
      </div>
      {editing ? (
        <HotbarEditor main={main} utility={utility} move={(from, to) => edit({ type: 'move', order, from, to })} />
      ) : (
        <>
          <div className="lp-hotbar__grid lp-hotbar__primary">
            {visibleMain.map(({ slot, index }, i) =>
              slot ? (
                <SlotButton key={slot.id} s={slot} actor={actor} hotkey={HOTKEYS[i]} row={Math.floor(i / columns)} />
              ) : (
                <span key={`empty-${index}`} className="lp-slot lp-slot--empty" />
              ),
            )}
          </div>
          {utility.length > 0 && (
            <fieldset className="lp-hotbar__utility" aria-label={t('ui.hud.utilityStrip')}>
              {utility.map(({ slot, index }) =>
                slot ? (
                  <SlotButton key={slot.id} s={slot} actor={actor} compact />
                ) : (
                  <span key={`empty-${index}`} className="lp-slot lp-slot--empty is-compact" />
                ),
              )}
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}

export function FastAiButton() {
  const { session } = useUi();
  const t = useT();
  const visible = useHudValue((_, s) => {
    const st = s.getState();
    const id = st.pendingReaction?.who ?? st.combat?.turn.actorId;
    return (
      !!s.presentation.fastForwardToDecision &&
      st.mode === 'combat' &&
      !s.aiHalted &&
      !!id &&
      st.entities[id]?.controller === 'ai' &&
      Object.values(st.entities).some((c) => c.controller !== 'ai')
    );
  });
  const active = useHudValue((_, s) => s.presentation.fastForwarding);
  return visible ? (
    <button
      type="button"
      className="lp-btn lp-fast-ai"
      disabled={active}
      onClick={() => session.presentation.fastForwardToDecision?.()}
    >
      {t('ui.hud.fastAi')}
    </button>
  ) : null;
}

export function Hotbar(props: SlotProps) {
  const { mobile } = useUi();
  const actor = useActor();
  const bar = useHudValue((vm) => (actor ? vm.hotbar(actor) : null));
  const identity = useHudValue((_, s) => {
    if (!actor) return null;
    const entity = s.getState().entities[actor];
    const template = entity?.templateId;
    // Battle templates can be named after the seat rather than the imported character.
    const name = entity?.name;
    const battleName = template?.startsWith('battle:')
      ? typeof name === 'string'
        ? (s.content.loc.ru?.[name] ?? name)
        : name?.text
      : undefined;
    return barKey(actor, template, battleName);
  });
  if (!actor || !bar || !identity) return <FastAiButton />;
  const cfg = LAYOUTS[props.layout];
  return (
    <div className="lp-hotbar-wrap">
      <FastAiButton />
      {!mobile && cfg.actorCard ? <ActorCard actor={actor} compact={cfg.tacticalOrb} /> : null}
      <ActionGrid key={identity} identity={identity} actor={actor} bar={bar} columns={cfg.hotbarCells} />
      <div className="lp-dock-right">
        <EndTurn endTurn={bar.endTurn} />
        {!mobile && <DockTools />}
      </div>
    </div>
  );
}
