import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import type { ContentBundle } from '@luprodo/rules';
import { type CharacterDraft, MAX_PLAYABLE_LEVEL, validateCharacterDraft } from './builder';

// Missing v1 choices are resolved by levelOptions at validation/build time.
// Keep the stored shape intact: an omitted choice can follow class/level edits.
export const ROSTER_KEY = 'luprodo.roster.v1';

export type RosterErrorCode = 'creator.quotaExceeded' | 'creator.rosterCorrupt' | 'creator.rosterFull';

export class RosterStorageError extends Error {
  readonly code: RosterErrorCode;
  constructor(code: RosterErrorCode, cause?: unknown) {
    super(code);
    this.name = 'RosterStorageError';
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

export type RosterStatus =
  { ok: true; count: number; volatile: boolean } | { ok: false; code: 'creator.rosterCorrupt'; volatile: boolean };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const memory = new Map<string, string>();
const fallback: StorageLike = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, value);
  },
};
let volatile = false;
let bundle: ContentBundle | undefined;
function defaults() {
  bundle ??= loadBundle(STAGE0_PACKS);
  return bundle;
}
function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; message?: unknown };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === 'string' && /quota/i.test(e.message))
  );
}
function storage(): StorageLike {
  if (!volatile) {
    try {
      const local = globalThis.window?.localStorage;
      if (local) {
        local.getItem(ROSTER_KEY);
        return local;
      }
    } catch {
      volatile = true;
    }
  }
  return fallback;
}
function check(draft: CharacterDraft, content: ContentBundle) {
  if (draft?.level > MAX_PLAYABLE_LEVEL) throw new Error('creator.invalidDraft: level');
  const result = validateCharacterDraft(draft, content);
  if (!result.ok) throw new Error(`creator.invalidDraft: ${JSON.stringify(result.errors)}`);
  return draft;
}
export function exportCharacterJson(draft: CharacterDraft): string {
  return JSON.stringify({ version: 1, draft });
}
export function importCharacterJson(json: string, content: ContentBundle = defaults()): CharacterDraft {
  const data = JSON.parse(json);
  if (data?.version !== 1) throw new Error('creator.unsupportedVersion');
  return check(data.draft, content);
}
const MAX_ROSTER = 50;
type ReadResult = { ok: true; roster: CharacterDraft[] } | { ok: false; error: unknown };
// An unreadable or newer roster is not an empty, writable roster.
function read(store: StorageLike): ReadResult {
  try {
    const json = store.getItem(ROSTER_KEY);
    if (!json) return { ok: true, roster: [] };
    const data = JSON.parse(json);
    if (data?.version !== 1 || !Array.isArray(data.roster)) {
      return { ok: false, error: new Error('creator.rosterCorrupt') };
    }
    const unique = new Map<string, CharacterDraft>();
    for (const draft of data.roster) {
      if (typeof draft?.id === 'string') unique.set(draft.id, draft);
      if (unique.size === MAX_ROSTER) break;
    }
    return { ok: true, roster: [...unique.values()] };
  } catch (error) {
    return { ok: false, error };
  }
}
function write(roster: CharacterDraft[], store?: StorageLike) {
  const value = JSON.stringify({ version: 1, roster });
  const target = store ?? storage();
  try {
    target.setItem(ROSTER_KEY, value);
  } catch (err) {
    if (isQuotaError(err)) throw new RosterStorageError('creator.quotaExceeded', err);
    throw err;
  }
}
export function isMemoryFallback(store: StorageLike = storage()): boolean {
  return store === fallback;
}
export function getRosterStatus(store: StorageLike = storage()): RosterStatus {
  const volatile = isMemoryFallback(store);
  const res = read(store);
  if (!res.ok) return { ok: false, code: 'creator.rosterCorrupt', volatile };
  return { ok: true, count: res.roster.length, volatile };
}
export function listCustomCharacters(
  store: StorageLike = storage(),
  content: ContentBundle = defaults(),
): CharacterDraft[] {
  const res = read(store);
  if (!res.ok) return [];
  return res.roster.filter((d) => validateCharacterDraft(d, content).ok && d.level <= MAX_PLAYABLE_LEVEL);
}
export function saveCustomCharacter(
  draft: CharacterDraft,
  store?: StorageLike,
  content: ContentBundle = defaults(),
): { saved: true; persisted: boolean } {
  check(draft, content);
  const target = store ?? storage();
  const res = read(target);
  if (!res.ok) throw new RosterStorageError('creator.rosterCorrupt', res.error);
  const others = res.roster.filter((d) => d.id !== draft.id);
  if (others.length >= MAX_ROSTER) throw new RosterStorageError('creator.rosterFull');
  write([...others, draft], target);
  return { saved: true, persisted: !isMemoryFallback(target) };
}
export function deleteCustomCharacter(id: string, store?: StorageLike): boolean {
  const target = store ?? storage();
  const res = read(target);
  if (!res.ok) return false;
  const next = res.roster.filter((d) => d.id !== id);
  if (next.length === res.roster.length) return false;
  write(next, target);
  return true;
}
