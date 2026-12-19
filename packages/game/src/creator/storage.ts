import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import type { ContentBundle } from '@luprodo/rules';
import { type CharacterDraft, validateCharacterDraft } from './builder';

export const ROSTER_KEY = 'luprodo.roster.v1';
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
// An unreadable or newer roster is not an empty, writable roster.
function read(store: StorageLike): CharacterDraft[] | undefined {
  try {
    const json = store.getItem(ROSTER_KEY);
    if (!json) return [];
    const data = JSON.parse(json);
    if (data?.version !== 1 || !Array.isArray(data.roster)) return;
    const unique = new Map<string, CharacterDraft>();
    for (const draft of data.roster) {
      if (typeof draft?.id === 'string') unique.set(draft.id, draft);
      if (unique.size === MAX_ROSTER) break;
    }
    return [...unique.values()];
  } catch {
    return;
  }
}
function write(roster: CharacterDraft[], store?: StorageLike) {
  const value = JSON.stringify({ version: 1, roster });
  try {
    (store ?? storage()).setItem(ROSTER_KEY, value);
  } catch (err) {
    if (store) throw err;
    volatile = true;
    fallback.setItem(ROSTER_KEY, value);
  }
}
export function listCustomCharacters(
  store: StorageLike = storage(),
  content: ContentBundle = defaults(),
): CharacterDraft[] {
  return (read(store) ?? []).filter((d) => validateCharacterDraft(d, content).ok);
}
export function saveCustomCharacter(
  draft: CharacterDraft,
  store?: StorageLike,
  content: ContentBundle = defaults(),
): void {
  check(draft, content);
  const roster = read(store ?? storage());
  if (!roster) return;
  const others = roster.filter((d) => d.id !== draft.id);
  if (others.length >= MAX_ROSTER) throw new Error('creator.rosterFull');
  write([...others, draft], store);
}
export function deleteCustomCharacter(id: string, store?: StorageLike): boolean {
  const roster = read(store ?? storage());
  if (!roster) return false;
  const next = roster.filter((d) => d.id !== id);
  if (next.length === roster.length) return false;
  write(next, store);
  return true;
}
