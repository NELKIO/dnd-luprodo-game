import {
  loadTowerArchive,
  type StorageLike,
  saveTowerArchive,
  TOWER_STORAGE_KEY,
  type TowerArchive,
} from '@luprodo/game';
import type { ContentBundle } from '@luprodo/rules';

// A rejected active run is not an empty slot. Keep the original bytes until a
// recovery copy has actually been written, even if a new run is started.
export function readTowerSlot(content: ContentBundle, store?: StorageLike) {
  const archive = loadTowerArchive(content, store);
  let raw: string | null = null;
  try {
    raw = (store ?? globalThis.localStorage).getItem(TOWER_STORAGE_KEY);
    if (!raw) return { archive, damaged: false };
    const data = JSON.parse(raw);
    return {
      archive,
      damaged:
        data?.version !== 1 ||
        !Array.isArray(data.records) ||
        (!!data.active && !archive.active) ||
        data.records.length > archive.records.length,
    };
  } catch {
    return { archive, damaged: raw !== null };
  }
}

export function persistTowerSlot(next: TowerArchive, content: ContentBundle, store?: StorageLike) {
  try {
    const target = store ?? globalThis.localStorage;
    const raw = target.getItem(TOWER_STORAGE_KEY);
    if (raw && readTowerSlot(content, target).damaged) {
      target.setItem(`${TOWER_STORAGE_KEY}.recovery.${Date.now()}`, raw);
    }
    return saveTowerArchive(next, target);
  } catch {
    return false;
  }
}
