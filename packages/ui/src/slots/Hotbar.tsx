/**
 * Хотбар (`09_ui_ux.md` §1.2–1.3): вкладки «Все / Общее / Класс / Заклинания / Предметы», номера клавиш 1–0,
 * значки стоимости в углу (● ▲ ◆, круг ячейки), заряды, недоступные — затемнены, причины — в тултипе.
 * Наведение подсвечивает траты в полосе ресурсов; у заклинаний с апкастом — «ящик» кругов. Справа — медальон
 * «Конец хода», слева (bg3) — компактный портрет активного персонажа.
 */
import type { GameSession, HotbarSlotVM, HotbarTabId, HotbarVM } from '@luprodo/game';
import { memo, useEffect, useRef, useState } from 'react';
import { ArtIcon, PortraitImg } from '../components/Art';
import { HpBar, TurnBadge } from '../components/Bits';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, useSessionValue, useUi } from '../context';
import { roman, useT } from '../i18n/useT';
import { LAYOUTS } from '../layout/layouts';
import { useTip } from '../tooltip/useTip';
import type { NpcSpeedMultiplier, SlotProps } from '../types';

const ECONOMY_GLYPH: Partial<Record<HotbarSlotVM['economy'], GlyphName>> = {
  action: 'action',
  bonus: 'bonus',
  reaction: 'reaction',
};

type TabSel = HotbarTabId | 'all';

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

const SlotButton = memo(function SlotButton(props: { s: HotbarSlotVM; actor: string; compact?: boolean }) {
  const { session, setPreview } = useUi();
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
      onPointerEnter={() => {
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
        aria-label={label}
        aria-disabled={!s.enabled}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          session.input.beginAction(s.choice, props.actor);
        }}
        {...tip}
      >
        <ArtIcon icon={s.icon} kind={s.choice.action} label={name} />
        {!props.compact && s.hotkey ? <kbd className="lp-slot__key">{s.hotkey}</kbd> : null}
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
      {hasDrawer ? (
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
                  const isCur = s.active && (s.choice.variant ?? 'hp5') === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={`lp-slot__variant ${isCur ? 'is-active' : ''}`}
                      disabled={!v.enabled}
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
  const data = useSessionValue((vm, s) => {
    const p = vm.portrait(props.actor);
    const ent = s.getState().entities[props.actor];
    const isSummon = Boolean(
      ent?.summon ||
        (ent as { summonedBy?: string } | undefined)?.summonedBy ||
        ent?.templateId === 'spiritualWeaponToken',
    );
    const fallbackIcon =
      ent?.templateId === 'spiritualWeaponToken'
        ? 'spiritual-weapon'
        : (ent?.modelKey ?? (p?.portrait === 'spiritual-weapon' ? 'spiritual-weapon' : undefined));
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

function EndTurn(props: { endTurn: HotbarVM['endTurn'] }) {
  const { session } = useUi();
  const t = useT();
  const turn = useSessionValue((vm) => {
    const init = vm.initiative();
    return init.inCombat ? { cur: init.entries[init.currentIndex]?.name } : null;
  });
  if (!turn) return null;
  const mine = props.endTurn.visible && props.endTurn.enabled;
  const waitingReaction = Boolean(props.endTurn.waitingReaction);
  const spent = mine && Boolean(props.endTurn.allSpent);
  const label = mine ? t('ui.hud.endTurn') : waitingReaction ? t('ui.hud.waitingReaction') : t('ui.hud.enemyTurn');
  const title = mine
    ? t('ui.hud.endTurn')
    : waitingReaction
      ? t('ui.hud.waitingReaction')
      : turn.cur
        ? t('ui.hud.turnOf', { who: turn.cur })
        : undefined;
  return (
    <button
      type="button"
      className={`lp-endturn ${mine ? 'is-ready' : 'is-waiting'} ${spent ? 'is-spent' : ''}`}
      disabled={!mine}
      onClick={(e) => {
        e.currentTarget.blur();
        session.input.endTurn();
      }}
      title={title}
    >
      <span className="lp-endturn__icon">
        <Glyph name={mine ? 'arrow' : 'hourglass'} />
      </span>
      <span className="lp-endturn__label">{label}</span>
      {mine ? <kbd className="lp-kbd">Space</kbd> : null}
    </button>
  );
}

type LiveWithNpcSpeed = GameSession['live'] & {
  readonly npcSpeed?: NpcSpeedMultiplier;
  setNpcSpeed?(mult: NpcSpeedMultiplier): void;
};

function DockTools() {
  const { session, preset, onTogglePreset, npcSpeed, onCycleNpcSpeed } = useUi();
  const t = useT();
  const live = session.live as LiveWithNpcSpeed | undefined;
  const [localSpeed, setLocalSpeed] = useState<NpcSpeedMultiplier>(() => live?.npcSpeed ?? 1);
  const speed = npcSpeed ?? localSpeed;
  const speedText = `${speed}x`;
  const boosted = speed > 1;
  const presetLabel = t(preset === 'twilight' ? 'ui.hud.atmosphere.twilight' : 'ui.hud.atmosphere.sakura');
  const atmoTip = t('ui.hud.atmosphere.tooltip', { mode: presetLabel });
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

export function Hotbar(props: SlotProps) {
  const t = useT();
  const actor = useActor();
  const [tab, setTab] = useState<TabSel>('all');
  const bar = useSessionValue((vm) => (actor ? vm.hotbar(actor) : null));
  if (!actor || !bar) return null;
  const cfg = LAYOUTS[props.layout];
  const tabs = bar.tabs.map((x) => ({ ...x, slots: stackHotbarSlots(x.slots) }));
  const effectiveTab: TabSel = tab === 'all' || tabs.some((x) => x.id === tab) ? tab : 'all';
  const current = effectiveTab === 'all' ? null : tabs.find((x) => x.id === effectiveTab);
  const allSlots = tabs.flatMap((x) => x.slots);
  const primarySlots = current
    ? current.slots
    : stackHotbarSlots([
        ...allSlots.filter((x) => x.tier === 'urgent'),
        ...allSlots.filter((x) => x.tier !== 'urgent' && x.tier !== 'utility'),
      ]);
  const utilitySlots = current ? [] : stackHotbarSlots(allSlots.filter((x) => x.tier === 'utility'));
  const minCells = Math.min(cfg.hotbarCells, 10);
  const empty = Math.max(0, minCells - primarySlots.length);
  return (
    <div className="lp-hotbar-wrap">
      {cfg.actorCard ? <ActorCard actor={actor} compact={cfg.tacticalOrb} /> : null}
      <div className={`lp-hotbar lp-frame ${utilitySlots.length > 0 ? 'has-utility' : ''}`}>
        <div className="lp-hotbar__tabs" role="tablist">
          {(['all', ...tabs.map((x) => x.id)] as TabSel[]).map((id) => {
            const label = id === 'all' ? t('ui.hud.tab.all') : t(tabs.find((x) => x.id === id)?.label);
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={effectiveTab === id}
                className={`lp-tab ${effectiveTab === id ? 'is-active' : ''}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="lp-hotbar__grid lp-hotbar__primary">
          {primarySlots.map((s) => (
            <SlotButton key={s.id} s={s} actor={actor} />
          ))}
          {Array.from({ length: empty }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: пустые гнёзда без идентичности
            <span key={`e${i}`} className="lp-slot lp-slot--empty" />
          ))}
        </div>
        {utilitySlots.length > 0 ? (
          <fieldset className="lp-hotbar__utility" aria-label={t('ui.hud.utilityStrip')}>
            {utilitySlots.map((s) => (
              <SlotButton key={s.id} s={s} actor={actor} compact />
            ))}
          </fieldset>
        ) : null}
      </div>
      <div className="lp-dock-right">
        <EndTurn endTurn={bar.endTurn} />
        <DockTools />
      </div>
    </div>
  );
}
