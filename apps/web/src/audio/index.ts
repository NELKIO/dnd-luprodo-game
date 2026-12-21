/** Процедурный звук LUPRODO (D8): синтезатор без аудиофайлов + контроллер, подписанный на события ядра. */

export { attachUiSounds, bindSessionAudio, createAppAudio, saveAudioSettings } from './appAudio';
export { isSfxKind, SFX_KINDS, type SfxKind } from './effects';
export {
  type AudioPhase,
  type AudioVolumes,
  attachUnlock,
  audioPhaseOfEvent,
  DEFAULT_MAX_SAME_SOUND_PER_BATCH,
  DEFAULT_MAX_SOUNDS_PER_BATCH,
  DEFAULT_VOLUMES,
  defaultContextFactory,
  GameAudio,
  type GameAudioOptions,
  type GameAudioState,
  perceptualGain,
  type SoundsForEventsOptions,
  soundForAction,
  soundForReaction,
  soundsForEvent,
  soundsForEvents,
  volumesFromSettings,
} from './gameAudio';
export { MUSIC_THEMES, type MusicTheme } from './music';
export { ATMOSPHERES, type Atmosphere, type AudioTimers } from './synth';
