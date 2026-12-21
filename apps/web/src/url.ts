/**
 * Меню и титры — по умолчанию. skin, cp или preset открывают игру; gallery — галерею UI; `page=creator` — редактор
 * персонажей, `page=battle` — лобби симулятора битв. `sim=1` у игры — бой из лобби (конфиг в `battle/lobbyModel`).
 */
import { CHECKPOINT_IDS, type CheckpointId } from '@luprodo/game';
import type { SkinId } from '@luprodo/render-core';

export type Lang = 'ru' | 'en';
export const SKIN_IDS = ['s4-pixel-3d'] as const;
export const DEFAULT_SKIN: SkinId = SKIN_IDS[0];
export const PRESETS = ['sakura', 'twilight'] as const;
export type AtmospherePreset = (typeof PRESETS)[number];
export const DEFAULT_PRESET = PRESETS[0];

/** Пресет по умолчанию для конкретного сценария (сумеречные главы открываются в `twilight`). */
export function defaultPresetForScenario(scenario?: string): AtmospherePreset {
  return scenario === 'stage0-tournament' || scenario === 'stage0-caravan' ? 'twilight' : DEFAULT_PRESET;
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
export interface BattleLobbyRoute {
  page: 'battle';
  lang: Lang;
}
export type Route = { page: 'gallery' } | HubRoute | GameRoute | CreatorRoute | BattleLobbyRoute;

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
  if (q.has('gallery')) return { page: 'gallery' };
  const lang = parseLang(q.get('lang'));
  const page = q.get('page');
  if (page === 'creator' || page === 'battle') return { page, lang };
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
    cp: isCheckpoint(cp) ? cp : 'start',
    ...(scenario ? { scenario } : {}),
    ...(seed ? { seed } : {}),
    lang,
    ui: q.get('ui') !== '0',
    dev: q.get('dev') === '1',
    ...(q.get('sim') === '1' ? { sim: true as const } : {}),
  };
}

export function routeSearch(r: Route): string {
  const q = new URLSearchParams();
  if (r.page === 'gallery') q.set('gallery', '1');
  else if (r.page === 'hub') {
    q.set('lang', r.lang);
    if (r.credits) q.set('credits', '1');
  } else if (r.page === 'creator' || r.page === 'battle') {
    q.set('page', r.page);
    q.set('lang', r.lang);
  } else {
    q.set('skin', r.skin);
    q.set('cp', r.cp);
    q.set('preset', r.preset);
    if (r.scenario) q.set('scenario', r.scenario);
    if (r.seed) q.set('seed', r.seed);
    q.set('lang', r.lang);
    if (!r.ui) q.set('ui', '0');
    if (r.dev) q.set('dev', '1');
    if (r.sim) q.set('sim', '1');
  }
  return `?${q.toString()}`;
}
