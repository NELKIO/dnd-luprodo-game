import { DEFAULT_SETTINGS, type UiSettings } from './types';

const KEY = 'luprodo.uiSettings.v1';
const inRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;

/** Validate fields independently so one broken value never discards the other preferences. */
export function readUiSettings(): UiSettings {
  const settings = { ...DEFAULT_SETTINGS, volume: { ...DEFAULT_SETTINGS.volume } };
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    if (inRange(saved?.uiScale, 0.7, 1.4)) settings.uiScale = saved.uiScale;
    if (saved?.speed === 1 || saved?.speed === 1.5 || saved?.speed === 2) settings.speed = saved.speed;
    for (const key of ['confirmEndTurn', 'confirmRisk', 'reducedMotion', 'muted'] as const) {
      if (typeof saved?.[key] === 'boolean') settings[key] = saved[key];
    }
    for (const key of ['master', 'music', 'sfx'] as const) {
      const level = saved?.volume?.[key];
      if (inRange(level, 0, 1)) settings.volume[key] = level;
    }
  } catch {
    // SSR, blocked storage or damaged JSON.
  }
  return settings;
}

/** Speed is controlled by the host; a later HUD change must not undo a speed change. */
export function saveUiSettings(patch: Partial<UiSettings>) {
  try {
    const { lang: _lang, ...prefs } = { ...readUiSettings(), ...patch };
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Keep the live settings even when persistent storage is unavailable.
  }
}
