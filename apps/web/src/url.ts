/**
 * Меню и титры — по умолчанию. skin, cp или preset открывают игру; `page=creator` — редактор персонажей,
 * `page=battle` — лобби симулятора битв. `sim=1` у игры — бой из лобби (конфиг в `battle/lobbyModel`).
 */
import { CHECKPOINT_IDS, type CheckpointId, isEchoEpisode } from '@luprodo/game';
import type { SkinId } from '@luprodo/render-core';

export type Lang = 'ru' | 'en';
export const SKIN_IDS = ['s4-pixel-3d'] as const;
export const DEFAULT_SKIN: SkinId = SKIN_IDS[0];
export const PRESETS = ['sakura', 'twilight'] as const;
export type AtmospherePreset = (typeof PRESETS)[number];
export const DEFAULT_PRESET = PRESETS[0];
export const HUB_DEFAULT_PRESET: AtmospherePreset = 'twilight';

export const ATMOSPHERE_KEY = 'luprodo.atmosphere.v1';

export function savedAtmosphere(): AtmospherePreset | undefined {
  try {
    const value = globalThis.window?.localStorage?.getItem(ATMOSPHERE_KEY);
    return PRESETS.find((p) => p === value);
  } catch {
    return undefined;
  }
}

/** Only explicit toggles write this preference, never a URL, save or story default. */
export function selectAtmosphere(preset: AtmospherePreset) {
  try {
    window.localStorage.setItem(ATMOSPHERE_KEY, preset);
  } catch {
    // Still share the live choice with the mounted Hub router.
  }
  window.dispatchEvent?.(new CustomEvent(ATMOSPHERE_KEY, { detail: preset }));
}

/** Пресет атмосферы главного меню, соответствующий системной цветовой схеме. */
export function systemHubPreset(): AtmospherePreset {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (window.matchMedia('(prefers-color-scheme: light)').matches) return 'sakura';
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'twilight';
  }
  return HUB_DEFAULT_PRESET;
}

/** Пресет по умолчанию для конкретного сценария (сумеречные главы открываются в `twilight`). */
export function defaultPresetForScenario(scenario?: string): AtmospherePreset {
  if (isEchoEpisode(scenario)) return scenario === 'stage0-echo-forge' ? 'sakura' : 'twilight';
  if (scenario === 'stage0-tournament' || scenario === 'stage0-caravan') return 'twilight';
  return scenario ? DEFAULT_PRESET : (savedAtmosphere() ?? DEFAULT_PRESET);
}

export interface GameRoute {
  page: 'game';
  skin: SkinId;
  preset: AtmospherePreset;
  cp: CheckpointId;
  scenario?: string;
  seed?: string;
  lang: Lang;
  ui: boolean;
  dev: boolean;
  /** Бой симулятора: конфиг из лобби, выход — обратно в лобби. Поле есть только при `sim=1`. */
  sim?: true;
}
export interface HubRoute {
  page: 'hub';
  lang: Lang;
  credits: boolean;
}
export interface CreatorRoute {
  page: 'creator';
  lang: Lang;
}
export interface RoomInvite {
  room: string;
  host?: string;
}
export interface BattleLobbyRoute extends Partial<RoomInvite> {
  page: 'battle';
  lang: Lang;
}

/** Accept grouped short codes as well as hostless's default ten-character codes. */
export function parseInvite(input: string): RoomInvite | undefined {
  if (!input || input.length > 4096) return;
  const query = new URLSearchParams(
    input
      .trim()
      .split(/[?#]/)
      .find((s) => /(?:^|&)room=/.test(s)),
  );
  const room = (query.get('room') ?? input).replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8}(?:[A-Z0-9]{2})?$/.test(room)) return;
  const host = query.get('host')?.toLowerCase();
  return host && /^[a-f0-9]{8,64}$/.test(host) ? { room, host } : { room };
}

export function inviteUrl(
  { room, host }: RoomInvite,
  base: Pick<Location, 'origin' | 'pathname'> = window.location,
  lang?: Lang,
) {
  const query = new URLSearchParams({ page: 'battle', room });
  if (host) query.set('host', host);
  if (lang && lang !== 'ru') query.set('lang', lang);
  return `${base.origin}${base.pathname}?${query}`;
}
export type AcademyRoute = { page: 'exams' | 'tower' | 'map-editor' | 'dm'; lang: Lang };
export type Route = HubRoute | GameRoute | CreatorRoute | BattleLobbyRoute | AcademyRoute;

export function normalizeSkinId(raw: string | null | undefined): SkinId | undefined {
  const v = raw?.trim().toLowerCase();
  return v === '4' || v === 's4' || v === DEFAULT_SKIN ? DEFAULT_SKIN : undefined;
}

export function isCheckpoint(v: string | null | undefined): v is CheckpointId {
  return !!v && (CHECKPOINT_IDS as readonly string[]).includes(v);
}

export const parseLang = (v: string | null | undefined): Lang => (v === 'en' ? 'en' : 'ru');

export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  const lang = parseLang(q.get('lang'));
  const invite = q.get('room') && parseInvite(search);
  if (invite) return { page: 'battle', lang, ...invite };
  const page = q.get('page');
  if (
    page === 'creator' ||
    page === 'battle' ||
    page === 'tower' ||
    page === 'map-editor' ||
    page === 'exams' ||
    page === 'dm'
  )
    return { page, lang };
  const skin = q.get('skin');
  const cp = q.get('cp');
  const preset = q.get('preset');
  const scenario = q.get('scenario');
  if (skin === null && cp === null && preset === null && scenario === null)
    return { page: 'hub', lang, credits: q.get('credits') === '1' };
  const seed = q.get('seed');
  return {
    page: 'game',
    skin: normalizeSkinId(skin) ?? DEFAULT_SKIN,
    preset: preset === 'sakura' || preset === 'twilight' ? preset : defaultPresetForScenario(scenario ?? undefined),
    cp: !isEchoEpisode(scenario ?? undefined) && isCheckpoint(cp) ? cp : 'start',
    ...(scenario ? { scenario } : {}),
    ...(seed ? { seed } : {}),
    lang,
    ui: q.get('ui') !== '0',
    dev: import.meta.env.DEV && q.get('dev') === '1',
    ...(q.get('sim') === '1' ? { sim: true as const } : {}),
  };
}

export function routeSearch(r: Route): string {
  const q = new URLSearchParams();
  if (r.page === 'hub') {
    q.set('lang', r.lang);
    if (r.credits) q.set('credits', '1');
  } else if (r.page !== 'game') {
    q.set('page', r.page);
    if (r.page === 'battle' && r.room) {
      q.set('room', r.room);
      if (r.host) q.set('host', r.host);
    }
    q.set('lang', r.lang);
  } else {
    q.set('skin', r.skin);
    q.set('cp', r.cp);
    q.set('preset', r.preset);
    if (r.scenario) q.set('scenario', r.scenario);
    if (r.seed) q.set('seed', r.seed);
    q.set('lang', r.lang);
    if (!r.ui) q.set('ui', '0');
    if (import.meta.env.DEV && r.dev) q.set('dev', '1');
    if (r.sim) q.set('sim', '1');
  }
  return `?${q.toString()}`;
}
