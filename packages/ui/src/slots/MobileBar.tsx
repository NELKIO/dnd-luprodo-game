import { type ReactNode, useEffect } from 'react';
import { PortraitImg } from '../components/Art';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, useHudValue, useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';
import { DockTools } from './Hotbar';
import { InitiativeBar } from './InitiativeBar';
import { PartyPanel } from './PartyPanel';

function Tool({ icon, label, active, onClick }: { icon: GlyphName; label: string; active?: boolean; onClick(): void }) {
  return (
    <button type="button" className="lp-hand-tool" aria-pressed={active} onClick={onClick}>
      <Glyph name={icon} />
      {label}
    </button>
  );
}

/** A single rail for both exploration and combat. Only the roster sheet expands over the map. */
export function MobileBar({ tools, ...props }: SlotProps & { tools?: ReactNode }) {
  const t = useT();
  const { session, setWindows } = useUi();
  const { input } = session;
  const actor = useActor();
  const open = !!useUiState((s) => s.windows.mobileParty);
  const setOpen = (mobileParty: boolean) => setWindows((w) => ({ ...w, mobileParty }));
  useEffect(() => () => setWindows((w) => (w.mobileParty ? { ...w, mobileParty: false } : w)), [setWindows]);
  const { combat, member, vision, objects, linked, level } = useHudValue(
    (vm, s) => {
      const snap = s.input.snapshot();
      const party = vm.party();
      return {
        combat: s.getState().mode === 'combat',
        member: actor ? vm.portrait(actor) : null,
        vision: !!snap.visionOverlay,
        objects: snap.showInteractables,
        linked: !!actor && party.groups.some((g) => g.includes(actor) && g.length > 1),
        level: party.members.some((m) => m.levelUp),
      };
    },
    undefined,
    [actor],
  );
  const close = () => setOpen(false);
  const sight = (
    <Tool icon="eye" label={t('ui.touch.vision')} active={vision} onClick={() => input.setVisionOverlay?.(!vision)} />
  );
  const lights = <Tool icon="search" label={t('ui.touch.objects')} active={objects} onClick={() => input.key('Tab')} />;
  return (
    <>
      <div className="lp-hand-rail">
        <button
          type="button"
          className="lp-hand-party lp-portrait-frame"
          aria-label={t('ui.hud.party')}
          aria-expanded={open}
          onClick={() => {
            input.clearHover?.();
            setOpen(true);
          }}
        >
          {member && <PortraitImg portrait={member.portrait} name={t(member.name)} />}
          <Glyph name={level ? 'star' : 'chevron'} />
        </button>
        {combat ? (
          <InitiativeBar {...props} slot="InitiativeBar" />
        ) : (
          <div className="lp-hand-explore">
            {sight}
            {lights}
          </div>
        )}
        {combat && tools}
        {combat && (
          <button
            type="button"
            className="lp-hand-icon lp-hand-vision"
            aria-label={t('ui.touch.vision')}
            aria-pressed={vision}
            onClick={() => input.setVisionOverlay?.(!vision)}
          >
            <Glyph name="eye" />
          </button>
        )}
        <button
          type="button"
          className="lp-hand-icon"
          aria-label={t('ui.hud.menu')}
          onClick={() => setWindows((w) => ({ ...w, pause: true }))}
        >
          <Glyph name="menu" />
        </button>
      </div>
      {open && (
        <div className="lp-hand-overlay">
          <button type="button" aria-label={t('ui.common.close')} className="lp-hand-scrim" onClick={close} />
          <section className="lp-hand-sheet" aria-label={t('ui.hud.party')}>
            <header>
              <span className="lp-title">{t('ui.hud.party')}</span>
              <DockTools />
              <button className="lp-hand-icon" type="button" onClick={close} aria-label={t('ui.common.close')}>
                <Glyph name="close" />
              </button>
            </header>
            <div className="lp-hand-scroll">
              <div className="lp-hand-options">
                <Tool
                  icon="book"
                  label={t('ui.hud.sheet')}
                  onClick={() => {
                    close();
                    input.key('KeyC');
                    if (!input.actor && actor) setWindows((w) => ({ ...w, sheet: actor }));
                  }}
                />
                <Tool
                  icon="bag"
                  label={t('ui.hud.inventory')}
                  onClick={() => {
                    close();
                    if (actor) setWindows((w) => ({ ...w, inventory: { owner: actor } }));
                  }}
                />
                <Tool
                  icon="scroll"
                  label={t('ui.hud.log')}
                  onClick={() => {
                    close();
                    input.clearHover?.();
                    setWindows((w) => ({ ...w, logExpanded: true }));
                  }}
                />
                {!combat && (
                  <Tool icon="chain" label={t('ui.touch.group')} active={linked} onClick={() => input.toggleGroup()} />
                )}
                {combat ? (
                  lights
                ) : (
                  <Tool
                    icon="hand"
                    label={t('ui.touch.stop')}
                    onClick={() => {
                      close();
                      input.cancel();
                    }}
                  />
                )}
                <Tool
                  icon="target"
                  label={t('ui.touch.center')}
                  onClick={() => {
                    close();
                    if (actor) input.focus?.(actor);
                  }}
                />
              </div>
              <PartyPanel {...props} slot="PartyPanel" onPick={close} />
              <p>{t('ui.touch.hint')}</p>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
