/** Процедурный звук LUPRODO (D8): синтезатор без аудиофайлов + контроллер, подписанный на события ядра. */

export {
  attachUiSounds,
  bindSessionAudio,
  createAppAudio,
  type GameScore,
  gameScore,
  saveAudioSettings,
} from './appAudio';
export {
  AUDIO_PRESETS,
  AUDIO_SETTINGS_KEY,
  type AudioSettings,
  getAudioSettings,
  setAudioSettings,
  subscribeAudioSettings,
} from './audioSettings';
export { type ImpactFlavor, isSfxKind, SFX_KINDS, type SfxDetail, type SfxKind } from './effects';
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
export { MUSIC_THEMES, type MusicMood, type MusicTheme, themeForMood } from './music';
export { ATMOSPHERES, type Atmosphere, type AudioTimers, DEFAULT_MAX_SFX_VOICES } from './synth';
