import { createContext, type RefObject, useCallback, useContext, useLayoutEffect } from 'react';

type Editor = 'creator' | 'map-editor';
export type LeaveGuard = () => boolean;
export const DirtyRoute = createContext<RefObject<LeaveGuard | null> | null>(null);

const key = (editor: Editor) => `luprodo.draft.${editor}.v1`;

/** Recovery is tab-local and independent of the roster, sheet and map libraries. */
export function readRecovery<T>(editor: Editor, decode: (raw: unknown) => T | undefined): T | undefined {
  try {
    const raw = window.sessionStorage.getItem(key(editor));
    if (!raw || raw.length > 256_000) return;
    const snapshot = JSON.parse(raw);
    if (snapshot?.version === 1) return decode(snapshot.draft);
  } catch {
    // Blocked storage or malformed draft: start the normal editor instead.
  }
}

function writeRecovery(editor: Editor, draft: unknown) {
  try {
    if (draft === undefined) window.sessionStorage.removeItem(key(editor));
    else window.sessionStorage.setItem(key(editor), JSON.stringify({ version: 1, draft }));
  } catch {
    // Quota and privacy settings must not disable the navigation guard.
  }
}

/** Register only while edited. Unmount alone is NOT permission to discard a draft. */
export function useDirtyRoute(editor: Editor, draft: unknown, prompt: string): LeaveGuard {
  const registry = useContext(DirtyRoute);
  const dirty = draft !== undefined;
  const discard = useCallback(() => {
    if (!dirty) return true;
    if (!window.confirm(prompt)) return false;
    writeRecovery(editor, undefined);
    return true;
  }, [dirty, editor, prompt]);

  useLayoutEffect(() => writeRecovery(editor, draft), [editor, draft]);
  useLayoutEffect(() => {
    if (!dirty) return;
    if (registry) registry.current = discard;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => {
      if (registry?.current === discard) registry.current = null;
      window.removeEventListener('beforeunload', warn);
    };
  }, [registry, dirty, discard]);
  return discard;
}
