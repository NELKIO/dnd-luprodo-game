import type { GameSession } from '@luprodo/game';
import type { GameState } from '@luprodo/rules';
import type { UiSettings } from '@luprodo/ui';
import type { SfxKind } from './effects';
import { DEFAULT_VOLUMES, GameAudio } from './gameAudio';
import type { MusicTheme } from './music';
import type { Atmosphere } from './synth';

// UiSettings has three sliders, not a mute checkbox. Keep the extra bit outside UiSettings.
export const AUDIO_SETTINGS_KEY = 'luprodo.audio.v1';
export function createAppAudio() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(AUDIO_SETTINGS_KEY) ?? 'null');
    const volume = saved?.volume ?? saved;
    const numeric = (k: keyof UiSettings['volume']) => (Number.isFinite(volume?.[k]) ? volume[k] : DEFAULT_VOLUMES[k]);
    return new GameAudio({
      volumes: {
        master: numeric('master'),
        music: numeric('music'),
        sfx: numeric('sfx'),
        muted: saved?.muted === true,
      },
    });
  } catch {
    return new GameAudio();
  }
}
export function saveAudioSettings(audio: GameAudio, settings: Pick<UiSettings, 'volume'>) {
  const prev = audio.getVolumes();
  const changed = (['master', 'music', 'sfx'] as const).some((k) => settings.volume[k] !== prev[k]);
  audio.applySettings(settings, prev.muted && !changed);
  try {
    const { muted, ...volume } = audio.getVolumes();
    window.localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify({ volume, muted }));
  } catch {
    /* private browsing: keep in memory */
  }
}

const CONTROL = 'button,[role="tab"],[role="button"],a[href],select,input[type="checkbox"],input[type="radio"]';
export function controlSound(control: Element): SfxKind {
  if (control.matches(':disabled,[aria-disabled="true"],.is-disabled')) return 'uiError';
  if (
    control.matches(
      '.lp-slot,.lp-slot__upcast,.lp-slot__variant,[data-creator-spell],[data-creator-cantrip],[data-spell],[data-ability]',
    )
  )
    return 'uiSpellSelect';
  if (
    control.matches('[role="tab"],.lp-tab,[data-preset-pick],[data-preset-toggle],[data-lang-btn],[data-battle-mode]')
  )
    return 'uiTab';
  return 'uiClick';
}
/** Capture before React changes screens. pointerdown also reaches native disabled buttons (no click). */
export function attachUiSounds(doc: Document, audio: GameAudio) {
  let hover = -Infinity;
  function handle(event: Event) {
    const el = event.target instanceof Element ? event.target.closest(CONTROL) : null;
    if (!el) return;
    if (event.type === 'pointerover') {
      const pointer = event as PointerEvent;
      if (
        pointer.pointerType === 'touch' ||
        pointer.buttons ||
        event.timeStamp - hover < 110 ||
        (pointer.relatedTarget instanceof Node && el.contains(pointer.relatedTarget))
      )
        return;
      if (controlSound(el) !== 'uiError') {
        audio.playSfx('uiHover');
        hover = event.timeStamp;
      }
      return;
    }
    if (event.type === 'pointerdown') {
      if (el.matches(':disabled')) audio.playSfx('uiError');
      return;
    }
    const kind = controlSound(el);
    const preset = el.getAttribute('data-preset-pick');
    if (kind !== 'uiError' && (preset === 'twilight' || preset === 'sakura')) audio.setScene(`hub-${preset}`, preset);
    audio.playSfx(kind);
  }
  const events = ['pointerover', 'pointerdown', 'click'];
  for (const type of events) doc.addEventListener(type, handle, true);
  return () => {
    for (const type of events) doc.removeEventListener(type, handle, true);
  };
}

export function gameTheme(state: Readonly<GameState>, cr: (template: string) => number, outcome?: string): MusicTheme {
  if (state.mode === 'ended') return (outcome ?? state.flags['scene.outcome']) === 'defeat' ? 'defeat' : 'victory';
  if (!state.combat) return 'exploration';
  let hp = 0;
  let max = 0;
  for (const { entityId } of state.combat.order) {
    const c = state.entities[entityId];
    if (!c || c.fled || c.summon) continue;
    if (
      c.faction === 'hostile' &&
      c.life.state === 'alive' &&
      (/usurperKing|eclipseArchmage|caravanCaptain|rivalCaptain/i.test(c.templateId) || cr(c.templateId) >= 3)
    )
      return 'combat-boss';
    if (c.faction === 'party') {
      hp += c.hp.current;
      max += c.hp.max;
    }
  }
  return max > 0 && hp / max <= 0.3 ? 'combat-boss' : 'combat';
}

/** Subscribe to presented impacts, not just authoritative state (which can run ahead of animations). */
export function bindSessionAudio(audio: GameAudio, session: GameSession, preset: Atmosphere, localPlayerId?: string) {
  const cr = (id: string) => session.content.creatures[id]?.cr ?? 0;
  let returnTimer: ReturnType<typeof setTimeout> | undefined;
  let strideTimer: ReturnType<typeof setTimeout> | undefined;
  // One pair of boots for the party, even if several paths are being interpolated.
  function stride() {
    strideTimer = undefined;
    if (!session.live.isMoving()) return;
    audio.playSfx('step');
    strideTimer = setTimeout(stride, 535);
  }
  function outcome(state: Readonly<GameState>) {
    return state.mode === 'ended' ? session.vm.endScreen()?.outcome : undefined;
  }
  function sync() {
    const s = session.getState();
    if (s.combat || s.mode === 'ended') {
      clearTimeout(returnTimer);
      returnTimer = undefined;
    }
    if (returnTimer === undefined) audio.setScene(gameTheme(s, cr, outcome(s)), audio.getAtmosphere(), s.mapId);
  }
  const initial = session.getState();
  audio.setScene(gameTheme(initial, cr, outcome(initial)), preset, initial.mapId);
  // Simulator initiative is in initial history, not in the presentation queue.
  if (initial.combat?.round === 1 && initial.scenarioId?.startsWith('battle-sim:')) audio.playSfx('combatStart');
  const offState = session.subscribe(() => {
    if (session.presentation.isIdle()) sync();
  });
  const offPresentation = session.presentation.subscribe((p) => {
    if (p.phase !== 'start' && p.phase !== 'impact') {
      if (session.presentation.isIdle()) sync();
      return;
    }
    const state = session.getState();
    if (p.phase === 'start') {
      if (state.combat) sync();
      if (
        strideTimer === undefined &&
        p.events.some((e) => e.t === 'moved' && (e.kind === 'walk' || e.kind === 'dash'))
      ) {
        strideTimer = setTimeout(stride, 535);
      }
    }
    const end = p.phase === 'impact' && p.events.some((e) => e.t === 'combatEnded' || e.t === 'sceneEnded');
    const result = end ? outcome(state) : undefined;
    audio.onEvents(p.events, {
      phase: p.phase,
      state,
      localPlayerId,
      propKind: (id) => session.content.maps[state.mapId]?.props.find((prop) => prop.id === id)?.kind,
      outcome: result === 'victory' || result === 'defeat' ? result : undefined,
    });
    if (end && state.mode !== 'ended' && audio.getMusic() === 'victory') {
      clearTimeout(returnTimer);
      returnTimer = setTimeout(() => {
        returnTimer = undefined;
        sync();
      }, 3550);
    }
  });
  const offIntent = session.input.onIntent((i) => {
    if (i.t === 'rejected') audio.playSfx('uiError');
    else if (i.t === 'toggleInventory' || i.t === 'toggleCharacterSheet') audio.playSfx('uiTab');
  });
  let armed: string | undefined;
  const offInput = session.input.subscribe((s) => {
    const next = s.mode.kind === 'targeting' ? s.mode.choice.action : undefined;
    if (next && next !== armed) audio.playSfx('uiSpellSelect');
    armed = next;
  });
  return () => {
    offState();
    offPresentation();
    offIntent();
    offInput();
    clearTimeout(returnTimer);
    clearTimeout(strideTimer);
  };
}
