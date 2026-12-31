import { readUiSettings, saveUiSettings } from '@luprodo/ui';

/** Shared by the UI and app-owned audio engines. Standalone GameAudio instances stay isolated. */
export interface AudioVolumes {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
}
export type AudioSettings = Readonly<AudioVolumes>;
export const AUDIO_SETTINGS_KEY = 'luprodo.audio.v1';
export const DEFAULT_VOLUMES: AudioVolumes = { master: 0.8, sfx: 0.8, music: 0.6, muted: false };
export const AUDIO_PRESETS = {
  balanced: { ...DEFAULT_VOLUMES },
  story: { master: 0.78, music: 0.8, sfx: 0.62, muted: false },
  tactical: { master: 0.8, music: 0.42, sfx: 0.85, muted: false },
  night: { master: 0.46, music: 0.55, sfx: 0.57, muted: false },
} as const satisfies Record<string, AudioSettings>;

export const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

function normalize(patch: Partial<AudioVolumes>, base: AudioSettings): AudioSettings {
  function level(key: 'master' | 'music' | 'sfx') {
    const n = patch[key];
    return typeof n === 'number' && Number.isFinite(n) ? clamp01(n) : base[key];
  }
  return Object.freeze({
    master: level('master'),
    music: level('music'),
    sfx: level('sfx'),
    muted: typeof patch.muted === 'boolean' ? patch.muted : base.muted,
  });
}

function load(): AudioSettings {
  try {
    const saved = JSON.parse(globalThis.window.localStorage.getItem(AUDIO_SETTINGS_KEY) ?? 'null');
    // Both the original flat format and the UI's nested three-slider format are in use.
    if (saved && typeof saved === 'object')
      return normalize({ ...(saved.volume ?? saved), muted: saved.muted }, DEFAULT_VOLUMES);
  } catch {
    // SSR, invalid JSON, sandboxed iframe or disabled storage.
  }
  return normalize(readUiSettings().volume, DEFAULT_VOLUMES);
}

type Listener = (settings: AudioSettings) => void;
const listeners = new Set<Listener>();
let owner: Window | undefined;
let snapshot: AudioSettings | undefined;

/** Stable immutable snapshot, suitable for useSyncExternalStore. Lazy on first access, not at import. */
export function getAudioSettings(): AudioSettings {
  if (!snapshot || owner !== globalThis.window) {
    owner = globalThis.window;
    snapshot = load();
  }
  return snapshot;
}

export function setAudioSettings(patch: Partial<AudioVolumes>): AudioSettings {
  const prev = getAudioSettings();
  const next = normalize(patch, prev);
  if (next.master === prev.master && next.music === prev.music && next.sfx === prev.sfx && next.muted === prev.muted)
    return prev;
  snapshot = next;
  try {
    const { muted, ...volume } = next;
    saveUiSettings({ volume });
    owner?.localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify({ volume, muted }));
  } catch {
    // The in-memory snapshot remains authoritative if storage is read-only or full.
  }
  for (const listener of [...listeners]) listener(getAudioSettings());
  return getAudioSettings();
}

export function subscribeAudioSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
