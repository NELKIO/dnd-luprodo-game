import type { ContentBundle, MapDef } from '@luprodo/rules';
import { type EditorMap, emptyTiles, newId, type Tile, validateCustomMap, validLayout, validName } from './editorModel';

export const CUSTOM_MAPS_KEY = 'luprodo:customMaps:v1';
export const MAX_JSON = 100_000;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

// Only the bounded editor vocabulary crosses the trust boundary, never arbitrary engine props, links or scripts.
function encode(map: EditorMap) {
  if (!validLayout(map) || !validName(map.name)) throw new Error('badMap');
  const { id, name, width, height, theme, time } = map;
  const cells = map.tiles.flatMap((t, i) =>
    t.terrain === 'flat' && !t.object && !t.spawn ? [] : [[i, t.terrain, t.object ?? null, t.spawn ?? null]],
  );
  return { v: 1, id, name, width, height, theme, time, cells };
}
function decode(raw: unknown): EditorMap {
  if (!raw || typeof raw !== 'object') throw new Error('invalidJson');
  const { v, id, name, width, height, theme, time, cells } = raw as ReturnType<typeof encode>;
  if (v !== 1 || !validName(name) || !Array.isArray(cells) || cells.length > 1024) throw new Error('invalidJson');
  const map: EditorMap = { name, width, height, id, theme, time, tiles: emptyTiles(width, height) };
  const seen = new Set<number>();
  for (const entry of cells) {
    if (!Array.isArray(entry) || entry.length !== 4) throw new Error('invalidJson');
    const [i, terrain, object, spawn] = entry as [number, Tile['terrain'], Tile['object'] | null, Tile['spawn'] | null];
    if (!Number.isInteger(i) || i < 0 || i >= map.tiles.length || seen.has(i)) throw new Error('invalidJson');
    seen.add(i);
    map.tiles[i] = { terrain, object: object ?? undefined, spawn: spawn ?? undefined };
  }
  if (!validLayout(map)) throw new Error('invalidJson');
  return map;
}
export function exportMapJson(map: EditorMap): string {
  return JSON.stringify(encode(map));
}
export function importMapJson(json: string): EditorMap {
  if (json.length > MAX_JSON) throw new Error('invalidJson');
  return decode(JSON.parse(json));
}
function read(store: Store): EditorMap[] {
  const data = JSON.parse(store.getItem(CUSTOM_MAPS_KEY) ?? '[]');
  if (!Array.isArray(data)) throw new Error('storageError');
  const maps = data.map(decode);
  if (new Set(maps.map((m) => m.id)).size !== maps.length) throw new Error('storageError');
  return maps;
}
/** null distinguishes unreadable data from an empty collection; never overwrite a damaged library. */
export function readCustomMaps(store?: Store): EditorMap[] | null {
  try {
    return read(store ?? localStorage);
  } catch {
    return null;
  }
}
export function saveCustomMap(map: EditorMap, store: Store = localStorage) {
  const maps = [map, ...read(store).filter((m) => m.id !== map.id)];
  store.setItem(CUSTOM_MAPS_KEY, JSON.stringify(maps.map(encode)));
  return maps;
}
export function deleteCustomMap(id: string, store: Store = localStorage) {
  const maps = read(store).filter((m) => m.id !== id);
  store.setItem(CUSTOM_MAPS_KEY, JSON.stringify(maps.map(encode)));
  return maps;
}
export function duplicateCustomMap(map: EditorMap, suffix: string, store: Store = localStorage) {
  const copy = { ...structuredClone(map), name: `${map.name.slice(0, 60 - suffix.length)} (${suffix})`, id: newId() };
  saveCustomMap(copy, store);
  return copy;
}
/** Battle integration: unfinished layouts remain editable in the library but cannot be launched. */
export function listCustomMaps(content?: ContentBundle, store?: Store): MapDef[] {
  return (readCustomMaps(store) ?? []).flatMap((map) => {
    const a = validateCustomMap(map, content);
    return a.ok && a.compiled ? [a.compiled.def] : [];
  });
}
