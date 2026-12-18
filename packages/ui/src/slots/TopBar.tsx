/**
 * Верхняя панель: режим сцены и раунд, чей ход, кнопки окон (C, I, журнал), смена стиля (F9) и меню (Esc).
 */
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, useSessionValue, useUi, useWindows } from '../context';
import { useT } from '../i18n/useT';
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

export function TopBar(_: SlotProps) {
  const { setWindows, hub } = useUi();
  const windows = useWindows();
  const t = useT();
  const actor = useActor();
  const head = useSessionValue((vm, s) => {
    const init = vm.initiative();
    return {
      mode: s.getState().mode,
      round: init.inCombat ? init.round : null,
      cur: init.inCombat ? init.entries[init.currentIndex]?.name : undefined,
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
    </div>
  );
}
