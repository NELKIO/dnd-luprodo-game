/**
 * Базовые URL приложения для корректной работы и в корне (`/`), и в подпапке GitHub Pages (`/luprodo_dnd/`).
 */
const rawBase = import.meta.env.BASE_URL || './';
export const BASE_URL = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

/** Строит URL статического файла из `public/` с учётом `import.meta.env.BASE_URL`. */
export function assetUrl(path: string): string {
  const clean = path.replace(/^\/+/, '');
  return `${BASE_URL}${clean}`;
}

/** Базовый путь к `public/assets` без завершающего слэша (совместимо с `GameUI` и `createAssetLoader`). */
export const ASSETS_BASE = `${BASE_URL}assets`;

/** Проставляет CSS-переменную фоновой иллюстрации для экранов хаба и лобби. */
export function initAssetCssVars(): void {
  if (typeof document === 'undefined') return;
  const href = new URL(assetUrl('assets/art/panels/panel-prologue-01.webp'), document.baseURI).href;
  document.documentElement.style.setProperty('--lp-bg-panel', `url("${href}")`);
}
