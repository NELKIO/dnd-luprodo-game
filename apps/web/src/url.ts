/**
 * URL-параметры хаба (контракты §10): `?skin=s2-stylized-3d&seed=42&cp=combat&lang=ru&ui=1`, `?gallery=1`.
 * Чистые функции без DOM — разбор и сборка строки запроса для трёх страниц: галерея UI, хаб, игра.
 *
 * - `skin` — id скина (`s2-stylized-3d`) или короткий (`s2`); есть `skin` или `cp` → игра.
 * - `cp` — контрольная точка (по умолчанию `start`); `seed` — зерно сессии (MockSession его не использует).
 * - `lang` — `ru` | `en`; `ui=0` — без HUD (чистый кадр рендера); `dev=1` — dev-оверлей сразу открыт.
 * - `credits=1` — хаб с открытым экраном «Авторы».
 */
import { CHECKPOINT_IDS, type CheckpointId } from '@luprodo/game';
import type { SkinId } from '@luprodo/render-core';

export type Lang = 'ru' | 'en';

export const SKIN_IDS: readonly SkinId[] = [
  's1-painted-iso',
  's2-stylized-3d',
  's3-manhwa',
  's4-pixel-3d',
  's5-tabletop',
] as const;

/** Скин по умолчанию, если в URL только `cp`: эталонная 3D-сцена. */
export const DEFAULT_SKIN: SkinId = 's2-stylized-3d';

export interface GameRoute {
  page: 'game';
  skin: SkinId;
  cp: CheckpointId;
  seed?: string;
  lang: Lang;
  ui: boolean;
  dev: boolean;
}
export interface HubRoute {
  page: 'hub';
  lang: Lang;
  credits: boolean;
}
export type Route = { page: 'gallery' } | HubRoute | GameRoute;

/** `s2`, `2`, `s2-stylized-3d` → `s2-stylized-3d`; неизвестное → `undefined`. */
export function normalizeSkinId(raw: string | null | undefined): SkinId | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  const full = SKIN_IDS.find((id) => id === v);
  if (full) return full;
  const short = /^s?([1-5])$/.exec(v);
  return short ? SKIN_IDS[Number(short[1]) - 1] : undefined;
}

export function isCheckpoint(v: string | null | undefined): v is CheckpointId {
  return !!v && (CHECKPOINT_IDS as readonly string[]).includes(v);
}

export const parseLang = (v: string | null | undefined): Lang => (v === 'en' ? 'en' : 'ru');

export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  if (q.has('gallery')) return { page: 'gallery' };
  const lang = parseLang(q.get('lang'));
  const skinRaw = q.get('skin');
  const cpRaw = q.get('cp');
  if (skinRaw === null && cpRaw === null) return { page: 'hub', lang, credits: q.get('credits') === '1' };
  const seed = q.get('seed');
  return {
    page: 'game',
    skin: normalizeSkinId(skinRaw) ?? DEFAULT_SKIN,
    cp: isCheckpoint(cpRaw) ? cpRaw : 'start',
    ...(seed ? { seed } : {}),
    lang,
    ui: q.get('ui') !== '0',
    dev: q.get('dev') === '1',
  };
}

/** Строка запроса для маршрута (с `?`). Значения по умолчанию (`ui=1`, `dev=0`) не пишутся. */
export function routeSearch(r: Route): string {
  const q = new URLSearchParams();
  if (r.page === 'gallery') q.set('gallery', '1');
  else if (r.page === 'hub') {
    q.set('lang', r.lang);
    if (r.credits) q.set('credits', '1');
  } else {
    q.set('skin', r.skin);
    q.set('cp', r.cp);
    if (r.seed) q.set('seed', r.seed);
    q.set('lang', r.lang);
    if (!r.ui) q.set('ui', '0');
    if (r.dev) q.set('dev', '1');
  }
  return `?${q.toString()}`;
}
