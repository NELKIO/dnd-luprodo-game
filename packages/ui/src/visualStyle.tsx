import { useLayoutEffect, useSyncExternalStore } from 'react';
import { createT, type Lang } from './i18n/useT';

const styles = ['astral', 'ink', 'monolith', 'hd2d', 'classic'] as const;
export type VisualStyleId = (typeof styles)[number];
const KEY = 'luprodo.visualStyle.v1';
const valid = (value: unknown) => styles.find((id) => id === value);
const listeners = new Set<() => void>();

export function readVisualStyle(search = globalThis.location?.search): VisualStyleId {
  const override = valid(new URLSearchParams(search).get('style'));
  if (override) return override;
  try {
    return valid(window.localStorage.getItem(KEY)) ?? 'astral';
  } catch {
    return 'astral';
  }
}

// The document retains previews across SPA navigation, including in storage-restricted windows.
export function currentVisualStyle() {
  return valid(globalThis.document?.documentElement.dataset.visualStyle) ?? readVisualStyle();
}

export function subscribeVisualStyle(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

export function applyVisualStyle(id: VisualStyleId) {
  const root = document.documentElement;
  if (root.dataset.visualStyle === id) return;
  root.dataset.visualStyle = id;
  for (const notify of listeners) notify();
}

/** URL previews are non-destructive; only an explicit selection changes the saved preference. */
export function selectVisualStyle(id: VisualStyleId) {
  applyVisualStyle(id);
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    // The document still holds the live choice.
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('style')) {
    url.searchParams.set('style', id);
    window.history.replaceState(window.history.state, '', url);
  }
}

export function useVisualStyle() {
  const style = useSyncExternalStore(subscribeVisualStyle, currentVisualStyle, readVisualStyle);
  useLayoutEffect(() => applyVisualStyle(style), [style]);
  return style;
}

export function VisualStylePicker({ lang }: { lang: Lang }) {
  const style = useVisualStyle();
  const t = createT(lang);
  return (
    <fieldset className="lp-style-picker" aria-label={t('ui.settings.visualStyle')}>
      {styles.map((id) => (
        <button
          type="button"
          data-style-choice={id}
          key={id}
          aria-pressed={style === id}
          title={t(`ui.style.${id}.title`)}
          onClick={() => selectVisualStyle(id)}
        >
          {t(`ui.style.${id}`)}
        </button>
      ))}
    </fieldset>
  );
}
