/**
 * Верхняя панель: режим сцены и раунд, чей ход, компактная карточка осматриваемой цели (если она вне полосы
 * инициативы), кнопки окон (C, I, журнал), смена стиля (F9) и меню (Esc).
 */
import type { PortraitVM } from '@luprodo/game';
import { PortraitImg } from '../components/Art';
import { HpBar } from '../components/Bits';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, useSessionValue, useUi, useWindows } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

function TopBtn(props: { glyph: GlyphName; label: string; hotkey?: string; onClick(): void; active?: boolean }) {
  return (
    <button
      type="button"
      className={`lp-topbtn ${props.active ? 'is-active' : ''}`}
      onClick={props.onClick}
      title={props.hotkey ? `${props.label} (${props.hotkey})` : props.label}
      aria-pressed={props.active}
    >
      <Glyph name={props.glyph} />
      <span className="lp-topbtn__label">{props.label}</span>
      {props.hotkey ? <kbd className="lp-kbd">{props.hotkey}</kbd> : null}
    </button>
  );
}

function InspectedTargetCard(props: { p: PortraitVM }) {
  const { session } = useUi();
  const t = useT();
  const p = props.p;
  const tip = useTip({ kind: 'entity', id: p.id });
  const name = t(p.name);
  return (
    <div className={`lp-inspected lp-frame is-${p.faction}`} data-inspected-card={p.id}>
      <button
        type="button"
        className="lp-inspected__main"
        onClick={() => session.input.focus?.(p.id)}
        title={t('ui.hud.focusTarget', { who: name })}
        {...tip}
      >
        <span className="lp-inspected__portrait lp-portrait-frame">
          <PortraitImg portrait={p.portrait} name={name} />
        </span>
        <span className="lp-inspected__body">
          <span className="lp-inspected__head">
            <span className="lp-inspected__name lp-title">{name}</span>
            <span className="lp-inspected__ac lp-num" title={t('ui.hud.acValue', { n: p.ac })}>
              <Glyph name="shield" />
              {p.ac}
            </span>
          </span>
          <HpBar current={p.hp.current} max={p.hp.max} temp={p.hp.temp} shown={p.hp.shown} bloodied={p.bloodied} />
        </span>
      </button>
      <button
        type="button"
        className="lp-inspected__close"
        aria-label={t('ui.hud.inspectedDismiss')}
        title={t('ui.hud.inspectedDismiss')}
        onClick={() => session.input.inspect?.(null)}
      >
        <Glyph name="close" />
      </button>
    </div>
  );
}

export function TopBar(_: SlotProps) {
  const { setWindows, hub } = useUi();
  const windows = useWindows();
  const t = useT();
  const actor = useActor();
  const head = useSessionValue((vm, s) => {
    const init = vm.initiative();
    const inspectedId = s.input.snapshot().inspected;
    const inInit = init.inCombat && !!inspectedId && init.entries.some((e) => e.entityId === inspectedId);
    const inspectedTarget = inspectedId && !inInit ? vm.portrait(inspectedId) : null;
    return {
      mode: s.getState().mode,
      round: init.inCombat ? init.round : null,
      cur: init.inCombat ? init.entries[init.currentIndex]?.name : undefined,
      inspectedTarget,
    };
  });
  return (
    <div className="lp-topbar">
      <div className="lp-topbar__mode">
        <span className={`lp-topbar__badge is-${head.mode}`}>{t(`ui.hud.mode.${head.mode}`)}</span>
        {head.round !== null ? <span className="lp-topbar__round">{t('ui.hud.round', { n: head.round })}</span> : null}
        {head.cur ? <span className="lp-topbar__turn">{t('ui.hud.turnOf', { who: head.cur })}</span> : null}
      </div>
      <div className="lp-topbar__btns">
        <TopBtn
          glyph="book"
          label={t('ui.hud.sheet')}
          hotkey="C"
          active={!!windows.sheet}
          onClick={() => actor && setWindows((w) => ({ ...w, sheet: w.sheet ? undefined : actor }))}
        />
        <TopBtn
          glyph="bag"
          label={t('ui.hud.inventory')}
          hotkey="I"
          active={!!windows.inventory}
          onClick={() => actor && setWindows((w) => ({ ...w, inventory: w.inventory ? undefined : { owner: actor } }))}
        />
        <TopBtn
          glyph="scroll"
          label={t('ui.hud.log')}
          active={!!windows.logExpanded}
          onClick={() => setWindows((w) => ({ ...w, logExpanded: !w.logExpanded }))}
        />
        {hub.onNextSkin ? (
          <TopBtn glyph="palette" label={t('ui.hud.style')} hotkey="F9" onClick={() => hub.onNextSkin?.()} />
        ) : null}
        <TopBtn
          glyph="menu"
          label={t('ui.hud.menu')}
          hotkey="Esc"
          onClick={() => setWindows((w) => ({ ...w, pause: true }))}
        />
      </div>
      {head.inspectedTarget ? <InspectedTargetCard p={head.inspectedTarget} /> : null}
    </div>
  );
}
