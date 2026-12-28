import { TOWER_STORAGE_KEY } from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import { appContent } from '../content';
import { persistTowerSlot, readTowerSlot } from './archiveGuard';

describe('Tower recovery', () => {
  it.each(['{', JSON.stringify({ version: 1, records: [], active: { party: [] } })])(
    'does not silently replace a rejected archive: %s',
    (raw) => {
      const values = new Map([[TOWER_STORAGE_KEY, raw]]);
      const store = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
          values.set(key, value);
        },
      };
      const content = appContent();
      const { archive, damaged } = readTowerSlot(content, store);
      expect(damaged).toBe(true);
      expect(
        persistTowerSlot(archive, content, {
          ...store,
          setItem() {
            throw Error('quota');
          },
        }),
      ).toBe(false);
      expect(values.get(TOWER_STORAGE_KEY)).toBe(raw);
      expect(persistTowerSlot(archive, content, store)).toBe(true);
      expect(readTowerSlot(content, store).damaged).toBe(false);
      expect([...values.values()]).toContain(raw);
    },
  );
});
