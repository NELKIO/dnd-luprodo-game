/**
 * Строка локализации: язык бандла (`loadBundle({ locale })`, по умолчанию `ru`), затем другой язык, затем сам ключ.
 * Параметры подставляются в `{имя}`; неизвестные параметры остаются как есть.
 */
import type { ContentBundle } from '@luprodo/rules';
import { bundleMeta, type Locale } from './compiler/diagnostics';

export function t(
  bundle: ContentBundle,
  key: string,
  params?: Record<string, string | number>,
  locale?: Locale,
): string {
  const primary: Locale = locale ?? bundleMeta(bundle)?.locale ?? 'ru';
  const fallback: Locale = primary === 'ru' ? 'en' : 'ru';
  const raw = bundle.loc[primary][key] ?? bundle.loc[fallback][key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : m,
  );
}
