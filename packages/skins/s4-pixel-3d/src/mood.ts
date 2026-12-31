import { isBattleBoss } from '@luprodo/game';
import type { GameState, MapDef, WeatherId } from '@luprodo/rules';
import type { S4PresetId } from './palette';

export const SCENE_MOODS = ['auto', 'radiant', 'twilight', 'damp', 'storm', 'ominous', 'eclipse'] as const;
export type SceneMood = (typeof SCENE_MOODS)[number];
export type ResolvedMood = Exclude<SceneMood, 'auto'>;

export function readSceneMood(search = globalThis.location?.search): SceneMood {
  const value = new URLSearchParams(search).get('mood');
  return SCENE_MOODS.find((mood) => mood === value) ?? 'auto';
}

export interface MoodContext {
  weather: WeatherId;
  pressure: boolean;
}

/** A live clear field supersedes authored weather. Don't carry a dead lair owner or
 * a stale combat snapshot into exploration, and ignore bosses outside initiative. */
export function sceneMoodContext(map: Pick<MapDef, 'field' | 'lighting'>, state?: Readonly<GameState>): MoodContext {
  const combat = state?.mode === 'combat' ? state.combat : undefined;
  const field = combat?.field;
  const weather = field?.weather ?? map.field?.weather ?? 'clear';
  const arena = map.lighting?.mood;
  const pressure =
    arena === 'ominous' ||
    arena === 'indoor-forge' ||
    !!combat?.order.some(({ entityId }) => {
      const actor = state?.entities[entityId];
      if (actor?.faction !== 'hostile' || actor.fled || actor.life.state !== 'alive' || actor.hp.current <= 0)
        return false;
      return (
        entityId === field?.owner ||
        actor.templateId === map.field?.lair?.ownerTemplate ||
        (actor.resources.legendaryActions?.max ?? 0) > 0 ||
        isBattleBoss(actor.templateId)
      );
    });
  return { weather, pressure };
}

export function deriveSceneMood(preset: S4PresetId, context: MoodContext, override: SceneMood = 'auto'): ResolvedMood {
  if (override !== 'auto') return override;
  if (context.weather === 'eclipse' || context.weather === 'storm') return context.weather;
  if (context.weather === 'rain' || context.weather === 'fog') return 'damp';
  if (context.pressure) return 'ominous';
  return preset === 'sakura' ? 'radiant' : 'twilight';
}

export interface MoodProfile {
  mood: ResolvedMood;
  day: boolean;
  lights: {
    sun: string;
    sunIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    fill: string;
    fillIntensity: number;
    skyTop: string;
    skyMid: string;
    skyHorizon: string;
    background: string;
  };
  surface: { wetness: number; gouache: number; rim: [number, number, number] };
  masonry: string;
  ibl: number;
  exposure: number;
  density: number;
  mist: string;
  /** SSAO strength and radius, moonlit split tone, painted occlusion. */
  optics: [number, number, number, number];
  vignette: number;
  bloom: { threshold: number; intensity: number; radius: number };
}

/** Compose weather over the sun/moon rig, then apply threat contrast. Only an
 * eclipse extinguishes daylight. Explicit cues are independent of live events. */
export function resolveMoodProfile(
  preset: S4PresetId,
  context: MoodContext = { weather: 'clear', pressure: false },
  override: SceneMood = 'auto',
): MoodProfile {
  const mood = deriveSceneMood(preset, context, override);
  const day = mood === 'radiant' || (preset === 'sakura' && mood !== 'twilight' && mood !== 'eclipse');
  const profile: MoodProfile = {
    mood,
    day,
    lights: day
      ? {
          sun: '#ffe19f',
          sunIntensity: 3.78,
          hemiIntensity: 1.36,
          hemiSky: '#a9deef',
          hemiGround: '#a287bb',
          fill: '#8adbee',
          fillIntensity: 0.85,
          skyTop: '#396caa',
          skyMid: '#73c3d5',
          skyHorizon: '#ffe1ac',
          background: '#d2e7ee',
        }
      : {
          sun: '#afccfa',
          sunIntensity: 2.58,
          hemiIntensity: 0.57,
          hemiSky: '#839acb',
          hemiGround: '#392739',
          fill: '#ff9651',
          fillIntensity: 0.61,
          skyTop: '#0c132c',
          skyMid: '#273557',
          skyHorizon: '#96635b',
          background: '#12192c',
        },
    surface: day
      ? { wetness: 0, gouache: 0.66, rim: [0.82, 0.44, 0.13] }
      : { wetness: 0.95, gouache: 0, rim: [0.24, 0.34, 0.54] },
    masonry: day ? '#bdd9ef' : '#9eb3ce',
    ibl: day ? 0.61 : 0.43,
    exposure: day ? 1.04 : 0.99,
    density: day ? 0.009 : 0.016,
    mist: day ? '#abc2d7' : '#3c4964',
    optics: day ? [1.58, 0.74, 0, 0.58] : [2.72, 0.96, 1, 0],
    vignette: day ? 0.09 : 0.31,
    bloom: day
      ? { threshold: 1.16, intensity: 0.29, radius: 0.36 }
      : { threshold: 0.98, intensity: 0.49, radius: 0.51 },
  };
  const { lights, surface, optics, bloom } = profile;
  if (mood === 'eclipse') {
    Object.assign(lights, {
      sun: '#e1c0ff',
      sunIntensity: 2.48,
      hemiSky: '#887ab7',
      hemiGround: '#401e32',
      hemiIntensity: 0.49,
      fill: '#ff7336',
      fillIntensity: 0.84,
      skyTop: '#110d24',
      skyMid: '#422345',
      skyHorizon: '#e47145',
      background: '#1d1329',
    });
    surface.rim = [0.8, 0.28, 0.15];
    profile.mist = '#523651';
    profile.density = 0.021;
    profile.ibl = 0.36;
    profile.exposure = 0.96;
    profile.optics = [3.04, 1.02, 0.78, 0];
    profile.vignette = 0.4;
    profile.bloom = { threshold: 0.91, intensity: 0.58, radius: 0.56 };
    return profile;
  }
  if (mood === 'damp' || mood === 'storm') {
    const storm = mood === 'storm';
    const fog = override === 'auto' && context.weather === 'fog';
    surface.wetness = fog ? 0.56 : storm ? 1 : 0.86;
    surface.gouache = day ? (storm ? 0.2 : 0.42) : 0;
    surface.rim = day ? [0.54, 0.61, 0.78] : [0.32, 0.49, 0.82];
    lights.sun = day ? (storm ? '#d3e4ff' : '#ffebc5') : '#9ebff5';
    lights.sunIntensity = day ? (storm ? 3.12 : 3.38) : 2.51;
    lights.hemiSky = day ? '#b5cde4' : '#7790b9';
    lights.skyTop = day ? (storm ? '#465978' : '#6e91b0') : '#091223';
    lights.skyMid = day ? '#93aebe' : '#223143';
    lights.skyHorizon = day ? '#e5e0d7' : '#687796';
    profile.mist = day ? '#acbfd1' : '#39485c';
    profile.density = (day ? 0.012 : 0.018) + (fog ? 0.006 : storm ? 0.002 : 0);
    profile.exposure = day ? 1.1 : 0.98;
    optics[0] += storm ? 0.46 : 0.15;
    optics[3] = surface.gouache * 0.75;
    profile.vignette += storm ? 0.08 : 0.025;
    bloom.intensity += storm ? 0.06 : 0.025;
  }
  if (mood === 'ominous' || (override === 'auto' && context.pressure)) {
    lights.fill = day ? '#ffb376' : '#ff8945';
    lights.hemiIntensity *= 0.8;
    lights.hemiGround = day ? '#806252' : '#2c1f23';
    profile.ibl -= 0.06;
    profile.masonry = day ? '#afc5dd' : '#91a5bd';
    surface.gouache *= 0.52;
    optics[3] *= 0.52;
    optics[0] = mood === 'ominous' ? (day ? 2.24 : 2.9) : optics[0] + (day ? 0.54 : 0.18);
    optics[1] = day ? 0.86 : 0.98;
    profile.vignette += 0.08;
    bloom.threshold -= 0.03;
    bloom.intensity += 0.06;
    bloom.radius += 0.04;
    if (mood === 'ominous') {
      lights.sun = day ? '#ffd59b' : '#a7c8f2';
      lights.sunIntensity = day ? 4.3 : 2.45;
      profile.exposure = day ? 1.12 : 0.95;
      profile.density = day ? 0.012 : 0.019;
      surface.wetness = day ? 0.76 : 1;
    }
  }
  return profile;
}
