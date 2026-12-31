import type { GameSession } from '@luprodo/game';
import type { GameState } from '@luprodo/rules';
import type { UiSettings } from '@luprodo/ui';
import { setAudioSettings } from './audioSettings';
import type { SfxKind } from './effects';
import { GameAudio, redundantFeedback } from './gameAudio';
import type { MusicTheme } from './music';
import type { Atmosphere } from './synth';

export { AUDIO_SETTINGS_KEY } from './audioSettings';
export function createAppAudio() {
  return new GameAudio({ followSettings: true });
}
export function saveAudioSettings(audio: GameAudio, settings: Pick<UiSettings, 'volume' | 'muted'>) {
  const prev = audio.getVolumes();
  const changed = (['master', 'music', 'sfx'] as const).some((k) => settings.volume[k] !== prev[k]);
  // Older hosts have no mute switch and unmute on slider changes.
  audio.applySettings(settings, settings.muted ?? (prev.muted && !changed));
  setAudioSettings(audio.getVolumes());
}

const DISABLED = ':disabled,[aria-disabled="true"],.is-disabled';
const CONTROL = `button,[role="tab"],[role="button"],a[href],select,input[type="checkbox"],input[type="radio"],${DISABLED}`;
export function controlSound(control: Element): SfxKind {
  if (control.matches(DISABLED)) return 'uiError';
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
  let preview: ReturnType<typeof setTimeout> | undefined;
  function handle(event: Event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (event.type === 'input') {
      if (!target.matches('[data-sfx-preview],[data-hub-volume="sfx"]')) return;
      clearTimeout(preview);
      preview = setTimeout(() => {
        if (target.isConnected) audio.playSfx('uiClick');
      }, 120);
      return;
    }
    const el = target.closest(CONTROL);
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
      if (el.matches(DISABLED)) audio.playSfx('uiError');
      return;
    }
    const kind = controlSound(el);
    // Pointer activation already sounded on press. Retain keyboard/synthetic clicks.
    if (kind === 'uiError' && (event as MouseEvent).detail > 0) return;
    const preset = el.getAttribute('data-preset-pick');
    if (kind !== 'uiError' && (preset === 'twilight' || preset === 'sakura')) audio.setScene(`hub-${preset}`, preset);
    audio.playSfx(kind);
  }
  const events = ['pointerover', 'pointerdown', 'click', 'input'];
  for (const type of events) doc.addEventListener(type, handle, true);
  return () => {
    clearTimeout(preview);
    for (const type of events) doc.removeEventListener(type, handle, true);
  };
}

export interface GameScore {
  theme: MusicTheme;
  intensity: number;
}

/** Boss orchestration is independent of danger: a party can be in trouble even against goblins. */
function classifyScore(
  state: Readonly<GameState>,
  cr: (template: string) => number,
  outcome?: string,
  legacy = false,
): GameScore {
  if (state.mode === 'ended')
    return { theme: (outcome ?? state.flags['scene.outcome']) === 'defeat' ? 'defeat' : 'victory', intensity: 0 };
  if (!state.combat) return { theme: 'exploration', intensity: 0 };
  let hp = 0;
  let max = 0;
  let threats = 0;
  let weakest = 1;
  let boss =
    state.scenarioId === 'stage0-tournament' ||
    state.flags?.['scene.phase'] === 'final' ||
    state.flags?.['boss.phase'] === 'final';
  for (const { entityId } of state.combat.order) {
    const c = state.entities[entityId];
    if (!c || c.fled || c.summon) continue;
    if (c.faction === 'hostile' && c.life.state === 'alive') {
      const rank = cr(c.templateId);
      if (/usurperKing|eclipseArchmage|caravanCaptain|rivalCaptain/i.test(c.templateId) || rank >= (legacy ? 3 : 10))
        boss = true;
      threats += 1 + Math.min(rank, 10) * 0.15;
    }
    if (c.faction === 'party' && c.hp.max > 0) {
      hp += c.hp.current;
      max += c.hp.max;
      weakest = Math.min(weakest, c.hp.current / c.hp.max);
    }
  }
  const health = max > 0 ? hp / max : 1;
  const danger = Math.max(1 - health, (1 - weakest) * 0.64);
  const pressure = Math.min(0.38, threats * 0.045 + Math.max(0, (state.combat.round ?? 1) - 1) * 0.04);
  return {
    theme: boss || (legacy && health <= 0.3) ? 'combat-boss' : 'combat',
    intensity: Math.min(1, danger * 1.24 + pressure),
  };
}

export function gameScore(state: Readonly<GameState>, cr: (template: string) => number, outcome?: string): GameScore {
  return classifyScore(state, cr, outcome);
}

/** Preserve the original coarse CR 3 / last-stand classifier for existing consumers. */
export function gameTheme(state: Readonly<GameState>, cr: (template: string) => number, outcome?: string): MusicTheme {
  return classifyScore(state, cr, outcome, true).theme;
}

/** Subscribe to presented impacts, not just authoritative state (which can run ahead of animations). */
export function bindSessionAudio(audio: GameAudio, session: GameSession, preset: Atmosphere, localPlayerId?: string) {
  const cr = (id: string) => session.content.creatures[id]?.cr ?? 0;
  let returnTimer: ReturnType<typeof setTimeout> | undefined;
  let strideTimer: ReturnType<typeof setTimeout> | undefined;
  // A contact can arrive separately from its cleanup events, older roll revisions
  // and repeated area feedback when the presentation queue drains.
  let suppressed = new Set<number>();
  // One pair of boots for the party, even if several paths are being interpolated.
  const visibility = typeof document === 'undefined' ? undefined : document;
  function syncStride() {
    if (visibility?.hidden) {
      clearTimeout(strideTimer);
      strideTimer = undefined;
    } else if (strideTimer === undefined && session.live.isMoving()) {
      strideTimer = setTimeout(stride, 535);
    }
  }
  visibility?.addEventListener('visibilitychange', syncStride);
  function stride() {
    strideTimer = undefined;
    if (visibility?.hidden || !session.live.isMoving()) return;
    audio.playSfx('step');
    strideTimer = setTimeout(stride, 535);
  }
  function outcome(state: Readonly<GameState>) {
    return state.mode === 'ended' ? session.vm.endScreen()?.outcome : undefined;
  }
  function score(s: Readonly<GameState>, atmosphere: Atmosphere | null) {
    const { theme, intensity } = gameScore(s, cr, outcome(s));
    audio.setIntensity(intensity);
    audio.setScene(theme, atmosphere, s.mapId);
  }
  function sync() {
    const s = session.getState();
    if (s.combat || s.mode === 'ended') {
      clearTimeout(returnTimer);
      returnTimer = undefined;
    }
    if (returnTimer === undefined) score(s, audio.getAtmosphere());
  }
  const initial = session.getState();
  score(initial, preset);
  // Simulator initiative is in initial history, not in the presentation queue.
  if (initial.combat?.round === 1 && initial.scenarioId?.startsWith('battle-sim:')) audio.playSfx('combatStart');
  const offState = session.subscribe(() => {
    if (session.presentation.isIdle()) sync();
  });
  const offPresentation = session.presentation.subscribe((p) => {
    if (p.phase !== 'start' && p.phase !== 'impact') {
      suppressed.clear();
      if (session.presentation.isIdle()) sync();
      return;
    }
    const state = session.getState();
    if (p.phase === 'start') {
      suppressed = redundantFeedback(p.events);
      const revisions = new Map<string, number>();
      for (const e of p.events) {
        if (e.t !== 'roll' || !e.roll.id) continue;
        const previous = revisions.get(e.roll.id);
        if (previous !== undefined) suppressed.add(previous);
        revisions.set(e.roll.id, e.seq);
      }
      if (state.combat) sync();
      if (
        strideTimer === undefined &&
        !visibility?.hidden &&
        p.events.some((e) => e.t === 'moved' && (e.kind === 'walk' || e.kind === 'dash'))
      ) {
        strideTimer = setTimeout(stride, 535);
      }
    }
    const end = p.phase === 'impact' && p.events.some((e) => e.t === 'combatEnded' || e.t === 'sceneEnded');
    const result = end ? outcome(state) : undefined;
    const fresh = p.phase === 'impact' && suppressed.size ? p.events.filter((e) => !suppressed.has(e.seq)) : p.events;
    audio.onEvents(fresh, {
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
  const offStop = audio.onStop(detach);
  let detached = false;
  function detach() {
    if (detached) return;
    detached = true;
    offStop();
    offState();
    offPresentation();
    offIntent();
    offInput();
    visibility?.removeEventListener('visibilitychange', syncStride);
    clearTimeout(returnTimer);
    clearTimeout(strideTimer);
  }
  return detach;
}
