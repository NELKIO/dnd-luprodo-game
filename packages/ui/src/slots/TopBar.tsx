/**
 * Верхняя панель: компактная однострочная панель — режим сцены/хода + 3 кнопки окон (C, I, Esc),
 * и компактная карточка осматриваемой цели со статусами (если она вне полосы инициативы).
 */
import type { PortraitVM } from '@luprodo/game';
import { useState } from 'react';
import { PortraitImg } from '../components/Art';
import { HpBar } from '../components/Bits';
import { Glyph, type GlyphName } from '../components/Glyph';
import { StatusRow } from '../components/Status';
import { useActor, useHudValue, useUi, useWindows } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';
import { MobileBar } from './MobileBar';
// MobileBar owns the rail; keep its scrollport rules loaded even without a field HUD.
import './fieldHud.css';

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
  const { session, setWindows } = useUi();
  const t = useT();
  const p = props.p;
  const tip = useTip({ kind: 'entity', id: p.id });
  const concTip = useTip(p.concentration?.tooltip);
  const name = t(p.name);
  const hasMarks = Boolean(p.concentration || p.statuses.length > 0);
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
          {hasMarks ? (
            <span className="lp-inspected__marks">
              {p.concentration ? (
                <span
                  className="lp-conc"
                  {...concTip}
                  title={t('ui.hud.concentration', { action: p.concentration.name })}
                >
                  <Glyph name="concentration" />
                </span>
              ) : null}
              <StatusRow chips={p.statuses} max={5} />
            </span>
          ) : null}
        </span>
      </button>
      <div className="lp-inspected__actions">
        <button
          type="button"
          className="lp-inspected__examine"
          data-inspected-examine={p.id}
          aria-label={t('ui.sheet.examineTarget', { who: name })}
          title={t('ui.sheet.examineTarget', { who: name })}
          onClick={() => {
            session.input.inspect?.(p.id);
            setWindows((w) => ({ ...w, sheet: p.id }));
          }}
        >
          <Glyph name="eye" />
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
    </div>
  );
}

function AiPaused() {
  const { session } = useUi();
  const t = useT();
  const halted = useHudValue((vm, s) => {
    const error = s.aiHalted ?? vm.aiHalted;
    return error ? { ...error, name: vm.portrait(error.actorId)?.name } : null;
  });
  if (!halted) return null;
  return (
    <div className="lp-ai-paused lp-frame" role="alert">
      <Glyph name="warning" />
      <span>
        {t('ui.hud.aiPaused')}
        {halted.name && ` · ${t(halted.name)}`}
      </span>
      {session.retryAiStep && (
        <button type="button" className="lp-btn" onClick={() => session.retryAiStep?.()}>
          {t('ui.hud.retryAi')}
        </button>
      )}
    </div>
  );
}

function BattleTools() {
  const { hub, session, mobile } = useUi();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ghost = useHudValue((_, s) => s.turnFork?.ghostVisible);
  const combat = useHudValue((_, s) => s.getState().mode === 'combat');
  if (!combat || (ghost === undefined && !hub.onChalkMark)) return null;
  return (
    <div className="lp-battle-tools">
      {ghost !== undefined && (
        <button
          type="button"
          className="lp-btn"
          aria-pressed={ghost}
          aria-label={t('ui.fork.ghost')}
          title={t('ui.fork.ghost')}
          onClick={() => session.turnFork?.toggleGhost()}
        >
          {mobile ? <Glyph name="ghost" /> : t('ui.fork.ghost')}
        </button>
      )}
      {hub.onChalkMark && (
        <>
          <button
            type="button"
            className="lp-btn"
            aria-expanded={open}
            aria-label={t('ui.chalk.title')}
            title={t('ui.chalk.title')}
            onClick={() => {
              setOpen(!open);
              if (open) hub.onChalkMark?.(null);
            }}
          >
            {mobile ? <Glyph name="palette" /> : t('ui.chalk.title')}
          </button>
          {open && (
            <div className="lp-chalk lp-frame">
              {(['go', 'push', 'danger', 'ack'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="lp-btn"
                  aria-pressed={kind === hub.chalkKind}
                  onClick={() => hub.onChalkMark?.(kind)}
                >
                  {t(`ui.chalk.${kind}`)}
                </button>
              ))}
              {hub.chalkKind && (
                <>
                  <small>{t('ui.chalk.point')}</small>
                  <button
                    type="button"
                    className="lp-btn"
                    disabled={!hub.chalkReady}
                    onClick={() => {
                      hub.onShowChalk?.();
                      setOpen(false);
                    }}
                  >
                    {t('ui.chalk.send')}
                  </button>
                </>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={!!hub.chalkHidden}
                  disabled={!hub.onToggleChalk}
                  onChange={hub.onToggleChalk}
                />
                {t('ui.chalk.hide')}
              </label>
              <button
                type="button"
                className="lp-btn"
                onClick={() => {
                  hub.onChalkMark?.(null);
                  setOpen(false);
                }}
              >
                {t('ui.common.close')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function TopBar(props: SlotProps) {
  const { mobile } = useUi();
  return (
    <>
      {mobile ? <MobileBar {...props} tools={<BattleTools />} /> : <DesktopBar />}
      <AiPaused />
    </>
  );
}

function DesktopBar() {
  const { setWindows } = useUi();
  const windows = useWindows();
  const t = useT();
  const actor = useActor();
  const head = useHudValue((vm, s) => {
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
      <div className="lp-topbar__row">
        <div className={`lp-topbar__mode is-${head.mode}`}>
          <span className={`lp-topbar__badge is-${head.mode}`}>{t(`ui.hud.mode.${head.mode}`)}</span>
          {head.round !== null ? (
            <>
              <span className="lp-topbar__sep" aria-hidden="true">
                ·
              </span>
              <span className="lp-topbar__round">{t('ui.hud.round', { n: head.round })}</span>
            </>
          ) : null}
          {head.cur ? (
            <>
              <span className="lp-topbar__sep" aria-hidden="true">
                ·
              </span>
              <span className="lp-topbar__turn">{t('ui.hud.turnOf', { who: head.cur })}</span>
            </>
          ) : null}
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
            onClick={() =>
              actor && setWindows((w) => ({ ...w, inventory: w.inventory ? undefined : { owner: actor } }))
            }
          />
          <TopBtn
            glyph="menu"
            label={t('ui.hud.menu')}
            hotkey="Esc"
            onClick={() => setWindows((w) => ({ ...w, pause: true }))}
          />
        </div>
        <BattleTools />
      </div>
      {head.inspectedTarget ? <InspectedTargetCard p={head.inspectedTarget} /> : null}
    </div>
  );
}
