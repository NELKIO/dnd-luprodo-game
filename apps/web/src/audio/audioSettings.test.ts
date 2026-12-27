import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_PRESETS,
  AUDIO_SETTINGS_KEY,
  createAppAudio,
  DEFAULT_VOLUMES,
  getAudioSettings,
  setAudioSettings,
  subscribeAudioSettings,
} from './index';

afterEach(() => vi.unstubAllGlobals());

describe('audio settings snapshots', () => {
  it('reads legacy sliders, stores the nested v1 format and emits immutable changes only once', () => {
    const storage = new Map([[AUDIO_SETTINGS_KEY, JSON.stringify({ master: 1.9, music: 0.21, muted: true })]]);
    const localStorage = {
      getItem: (key: string) => storage.get(key),
      setItem: (key: string, value: string) => storage.set(key, value),
    };
    vi.stubGlobal('window', { localStorage });
    const prev = getAudioSettings();
    expect(prev).toEqual({ master: 1, music: 0.21, sfx: 0.8, muted: true });
    const listener = vi.fn();
    const off = subscribeAudioSettings(listener);
    try {
      const next = setAudioSettings({ music: 0.63, sfx: -4, master: NaN });
      expect(next).toEqual({ master: 1, music: 0.63, sfx: 0, muted: true });
      expect(Object.isFrozen(next)).toBe(true);
      expect(prev.music).toBe(0.21);
      expect(setAudioSettings({ music: 0.63 })).toBe(next);
      expect(listener).toHaveBeenCalledExactlyOnceWith(next);
      expect(JSON.parse(storage.get(AUDIO_SETTINGS_KEY) ?? 'null')).toEqual({
        volume: { master: 1, music: 0.63, sfx: 0 },
        muted: true,
      });
      vi.stubGlobal('window', { localStorage });
      expect(getAudioSettings()).toEqual(next);
    } finally {
      off();
    }
    setAudioSettings(AUDIO_PRESETS.night);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getAudioSettings()).toEqual(AUDIO_PRESETS.night);
  });

  it('keeps in-memory changes when a corrupt save cannot be overwritten', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => '{',
        setItem() {
          throw Error('QuotaExceededError');
        },
      },
    });
    expect(getAudioSettings()).toEqual(DEFAULT_VOLUMES);
    setAudioSettings({ music: 0, muted: true });
    const app = createAppAudio();
    expect(app.getVolumes()).toEqual({ ...DEFAULT_VOLUMES, music: 0, muted: true });
    app.dispose();
  });

  it('is safe on a server with no window, storage, AudioContext or webkitAudioContext', async () => {
    for (const key of ['window', 'AudioContext', 'webkitAudioContext']) vi.stubGlobal(key, undefined);
    const app = createAppAudio();
    setAudioSettings(AUDIO_PRESETS.story);
    expect(app.getVolumes()).toEqual(AUDIO_PRESETS.story);
    app.setMood('academy_day');
    await expect(app.unlock()).resolves.toBe(false);
    expect(app.state).toBe('unavailable');
    expect(app.playSfx('decisiveBonus')).toBe(false);
    app.stop();
    app.dispose();
  });
});
