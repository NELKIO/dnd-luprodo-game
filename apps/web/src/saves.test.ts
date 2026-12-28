import { loadFixture } from '@luprodo/game';
import type { GameState } from '@luprodo/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOSAVE_SLOT,
  cleanState,
  createMemoryStorage,
  createSaveRecord,
  defaultSaveStorage,
  deleteSave,
  exportSaveJson,
  getSaveStorageStatus,
  hasSaves,
  importSaveJson,
  isSaveSlotId,
  latestChapterSave,
  latestSave,
  listSaves,
  loadGame,
  QUICKSAVE_SLOT,
  SAVE_INDEX_KEY,
  SAVE_KEY_PREFIX,
  SaveError,
  type SaveRecord,
  type SaveStorage,
  saveGame,
  saveKey,
  storeSaveRecord,
} from './saves';

const combatState = (): GameState => loadFixture('combat').state;
const exploreState = (): GameState => loadFixture('start').state;

describe('saves', () => {
  it('round-trips save/load with derived metadata and an independent copy', () => {
    const storage = createMemoryStorage();
    const state = combatState();
    const saved = saveGame(storage, QUICKSAVE_SLOT, state, {
      preset: 'twilight',
      title: 'Двор испытаний',
      savedAt: 1000,
    });
    expect(saved).toMatchObject({
      schemaVersion: 1,
      slot: 'quicksave',
      savedAt: 1000,
      title: 'Двор испытаний',
      preset: 'twilight',
      mode: 'combat',
      round: state.combat?.round,
    });
    expect(saved.partyNames).toHaveLength(state.party.members.length);

    state.xp = 9999; // мутация исходника не трогает сохранение
    const loaded = loadGame(storage, QUICKSAVE_SLOT);
    expect(loaded).not.toBeNull();
    expect(loaded?.state).toEqual(combatState());
    expect(loaded?.state).not.toBe(saved.state);
    expect(saved).toMatchObject({ ...loaded, ok: true });
    expect(loadGame(storage, 'slot-2')).toBeNull();
  });

  it('defaults title to mapId and omits round outside combat', () => {
    const storage = createMemoryStorage();
    const state = exploreState();
    const saved = saveGame(storage, AUTOSAVE_SLOT, state, { preset: 'sakura' });
    expect(saved.title).toBe(state.mapId);
    expect(saved.mode).toBe(state.mode);
    expect('round' in saved).toBe(state.combat !== undefined);
    expect(saved.savedAt).toBeGreaterThan(0);
  });

  it('strips rng.bias on save and on load', () => {
    const storage = createMemoryStorage();
    const state = combatState();
    state.rng.bias = 'max';
    const saved = saveGame(storage, 'slot-1', state, { preset: 'sakura', savedAt: 1 });
    expect(saved.state.rng.bias).toBeUndefined();
    expect(state.rng.bias).toBe('max'); // исходник не мутирован
    expect(storage.getItem(saveKey('slot-1'))).not.toContain('"bias"');

    // Запись с bias, попавшая в хранилище в обход saveGame.
    const tampered = JSON.parse(storage.getItem(saveKey('slot-1')) as string);
    tampered.state.rng.bias = 'min';
    storage.setItem(saveKey('slot-1'), JSON.stringify(tampered));
    const loaded = loadGame(storage, 'slot-1');
    expect(loaded?.state.rng).not.toHaveProperty('bias');
    expect(loaded?.state.rng.s).toEqual(state.rng.s);
  });

  it('strips bias from a pending reaction resume snapshot', () => {
    const storage = createMemoryStorage();
    const state = combatState();
    const snapshotRng = { ...state.rng, bias: 'max' };
    state.pendingReaction = {
      id: 'p1',
      who: 'ilvera',
      reaction: 'shield',
      window: 'afterRoll' as NonNullable<GameState['pendingReaction']>['window'],
      trigger: {},
      resume: { snapshot: { rng: snapshotRng } },
    };
    const saved = saveGame(storage, 'slot-1', state, { preset: 'sakura', savedAt: 1 });
    expect(JSON.stringify(saved.state)).not.toContain('"bias"');
    expect(loadGame(storage, 'slot-1')?.state.pendingReaction?.resume).toEqual({ snapshot: { rng: state.rng } });
  });

  it('lists saves newest first and latestSave picks the freshest valid one', () => {
    const storage = createMemoryStorage();
    expect(listSaves(storage)).toEqual([]);
    expect(latestSave(storage)).toBeNull();
    expect(hasSaves(storage)).toBe(false);

    saveGame(storage, AUTOSAVE_SLOT, exploreState(), { preset: 'sakura', savedAt: 100 });
    saveGame(storage, 'slot-1', combatState(), { preset: 'twilight', savedAt: 300 });
    saveGame(storage, QUICKSAVE_SLOT, combatState(), { preset: 'sakura', savedAt: 200 });
    expect(listSaves(storage).map((m) => m.slot)).toEqual(['slot-1', 'quicksave', 'autosave']);
    expect(listSaves(storage)[0]).not.toHaveProperty('state');
    expect(latestSave(storage)?.slot).toBe('slot-1');

    // Перезапись слота обновляет индекс без дублей.
    saveGame(storage, AUTOSAVE_SLOT, exploreState(), { preset: 'sakura', savedAt: 400 });
    expect(listSaves(storage).map((m) => m.slot)).toEqual(['autosave', 'slot-1', 'quicksave']);

    // Свежайшая запись повреждена — «Продолжить» берёт следующую валидную.
    storage.setItem(saveKey(AUTOSAVE_SLOT), '{"schemaVersion":1,');
    expect(latestSave(storage)?.slot).toBe('slot-1');
    expect(hasSaves(storage)).toBe(true);
  });

  it('never throws on corrupt JSON, wrong schema or invalid state', () => {
    const storage = createMemoryStorage();
    saveGame(storage, 'slot-1', combatState(), { preset: 'sakura', savedAt: 5 });
    const good = JSON.parse(storage.getItem(saveKey('slot-1')) as string);

    storage.setItem(saveKey('slot-2'), 'not json at all {');
    expect(loadGame(storage, 'slot-2')).toBeNull();
    storage.setItem(saveKey('slot-2'), JSON.stringify({ ...good, schemaVersion: 2 }));
    expect(loadGame(storage, 'slot-2')).toBeNull();
    storage.setItem(saveKey('slot-2'), JSON.stringify({ ...good, state: { ...good.state, entities: 42 } }));
    expect(loadGame(storage, 'slot-2')).toBeNull();
    storage.setItem(saveKey('slot-2'), 'null');
    expect(loadGame(storage, 'slot-2')).toBeNull();
    expect(loadGame(storage, '../../etc')).toBeNull();

    // Битый индекс восстанавливается по записям.
    storage.setItem(SAVE_INDEX_KEY, '[[[');
    expect(listSaves(storage).map((m) => m.slot)).toEqual(['slot-1']);
    expect(JSON.parse(storage.getItem(SAVE_INDEX_KEY) as string)).toHaveLength(1);
  });

  it('works when storage access throws', () => {
    const broken: SaveStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(loadGame(broken, 'slot-1')).toBeNull();
    expect(listSaves(broken)).toEqual([]);
    expect(latestSave(broken)).toBeNull();
    expect(deleteSave(broken, 'slot-1')).toBe(false);
    expect(saveGame(broken, 'slot-1', combatState(), { preset: 'sakura' })).toMatchObject({
      ok: false,
      reason: 'storageUnavailable',
    });
  });

  it('rejects invalid slots and states', () => {
    const storage = createMemoryStorage();
    expect(() => saveGame(storage, 'bad slot!', combatState(), { preset: 'sakura' })).toThrow(/invalidSlot/);
    const broken = { ...combatState(), entities: null } as unknown as GameState;
    expect(() => saveGame(storage, 'slot-1', broken, { preset: 'sakura' })).toThrow(/invalidState/);
    expect(listSaves(storage)).toEqual([]);
  });

  it('deletes slots and updates the index', () => {
    const storage = createMemoryStorage();
    saveGame(storage, 'slot-1', combatState(), { preset: 'sakura', savedAt: 1 });
    saveGame(storage, 'slot-2', combatState(), { preset: 'sakura', savedAt: 2 });
    expect(deleteSave(storage, 'slot-2')).toBe(true);
    expect(deleteSave(storage, 'slot-2')).toBe(false);
    expect(loadGame(storage, 'slot-2')).toBeNull();
    expect(listSaves(storage).map((m) => m.slot)).toEqual(['slot-1']);
    expect(latestSave(storage)?.slot).toBe('slot-1');
  });

  it('exports and imports JSON', () => {
    const storage = createMemoryStorage();
    const state = combatState();
    state.rng.bias = 'min';
    const record = saveGame(storage, QUICKSAVE_SLOT, state, { preset: 'twilight', savedAt: 77 });
    const dirty = { ...record, state: { ...record.state, rng: { ...record.state.rng, bias: 'max' as const } } };
    const json = exportSaveJson(dirty);
    expect(json).not.toContain('"bias"');
    const imported = importSaveJson(json);
    expect(imported).toEqual(loadGame(storage, QUICKSAVE_SLOT));
    expect(imported).not.toHaveProperty('storage');

    const bad = JSON.parse(json);
    bad.state.mapId = 'no-such-map';
    expect(importSaveJson(JSON.stringify(bad))).toBeNull();
    bad.state.mapId = 'academyHall';
    expect(importSaveJson(JSON.stringify(bad))).toBeNull();
    expect(importSaveJson('')).toBeNull();
    expect(importSaveJson('{"schemaVersion":1}')).toBeNull();
    expect(importSaveJson('[1,2,3]')).toBeNull();

    // Импорт в другой слот.
    const other = createMemoryStorage();
    storeSaveRecord(other, imported as NonNullable<typeof imported>, 'slot-3');
    expect(loadGame(other, 'slot-3')?.state).toEqual(record.state);
    expect(listSaves(other).map((m) => m.slot)).toEqual(['slot-3']);
  });

  it('defaultSaveStorage falls back to memory without localStorage', () => {
    const s = defaultSaveStorage();
    s.setItem('k', 'v');
    expect(s.getItem('k')).toBe('v');
    expect(defaultSaveStorage()).toBe(s);
    s.removeItem('k');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports a blocked browser, exports the transient copy and imports it after recovery', () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    const storage = defaultSaveStorage();
    expect(getSaveStorageStatus()).toEqual({ storage: 'memory', reason: 'storageUnavailable' });
    const result = saveGame(storage, 'slot-3', combatState(), { preset: 'sakura', savedAt: 5 });
    expect(result).toMatchObject({ ok: true, storage: 'memory', reason: 'storageUnavailable', savedAt: 5 });
    const exported = exportSaveJson(result);
    deleteSave(storage, 'slot-3');
    const localStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage });
    expect(getSaveStorageStatus()).toEqual({ storage: 'persistent' });
    expect(loadGame(defaultSaveStorage(), 'slot-3')).toBeNull();
    const imported = importSaveJson(exported);
    if (!imported) throw Error('export lost');
    expect(storeSaveRecord(defaultSaveStorage(), imported)).toEqual({ ok: true, storage: 'persistent', savedAt: 5 });
    expect(loadGame(localStorage, 'slot-3')).toEqual(imported);
  });

  it('keeps the previous autosave and index when a full-sized write fails, not just the probe', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    saveGame(storage, AUTOSAVE_SLOT, exploreState(), { preset: 'sakura', savedAt: 100 });
    const before = storage.getItem(SAVE_INDEX_KEY);
    const set = storage.setItem;
    storage.setItem = (key, value) => {
      if (key.startsWith(SAVE_KEY_PREFIX)) throw new DOMException('full', 'QuotaExceededError');
      set(key, value);
    };
    const result = saveGame(defaultSaveStorage(), AUTOSAVE_SLOT, combatState(), { preset: 'twilight', savedAt: 200 });
    expect(result).toMatchObject({ ok: false, storage: 'persistent', reason: 'quotaExceeded' });
    expect(getSaveStorageStatus(storage).reason).toBe('quotaExceeded');
    expect(loadGame(storage, AUTOSAVE_SLOT)?.savedAt).toBe(100);
    expect(storage.getItem(SAVE_INDEX_KEY)).toBe(before);
    const backup = importSaveJson(exportSaveJson(result));
    if (!backup) throw Error('missing backup');
    expect(backup.state).toEqual(combatState());
    expect(storeSaveRecord(storage, backup)).toEqual({ ok: false, storage: 'persistent', reason: 'quotaExceeded' });
    storage.setItem = set;
    expect(storeSaveRecord(storage, backup)).toEqual({ ok: true, storage: 'persistent', savedAt: 200 });
    expect(getSaveStorageStatus(storage)).toEqual({ storage: 'persistent' });
    expect(latestSave(storage)).toEqual(backup);
  });

  it('prefers the freshest playable save in this chapter, not F8 or a corrupt record', () => {
    const storage = createMemoryStorage();
    const save = (slot: string, scenarioId: string, savedAt: number) =>
      saveGame(storage, slot, { ...combatState(), scenarioId }, { preset: 'twilight', savedAt });
    save(QUICKSAVE_SLOT, 'stage0-tournament', 10);
    save(AUTOSAVE_SLOT, 'stage0-caravan', 12);
    save('slot-1', 'stage0-caravan', 11);
    save('slot-2', 'stage0-caravan', 13);
    storage.setItem(saveKey('slot-2'), '{');
    save('slot-3', 'stage0-tournament', 14);
    expect(latestChapterSave(storage, 'stage0-caravan')?.slot).toBe(AUTOSAVE_SLOT);
    expect(latestChapterSave(storage, 'stage0-trial')).toBeNull();
    save('slot-3', 'stage0-trial-flourRuse', 15);
    expect(latestChapterSave(storage, 'stage0-trial-standard')?.slot).toBe('slot-3');
    const ended = createSaveRecord(
      'slot-1',
      { ...exploreState(), scenarioId: 'stage0-caravan', mode: 'ended' },
      { preset: 'twilight', savedAt: 16 },
    );
    storeSaveRecord(storage, ended);
    expect(latestChapterSave(storage, 'stage0-caravan')?.slot).toBe(AUTOSAVE_SLOT);
  });

  it('defaultSaveStorage uses a probe key outside SAVE_KEY_PREFIX and survives QuotaExceededError', () => {
    for (const errName of ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED']) {
      const seenKeys: string[] = [];
      const data = new Map<string, string>([[saveKey('slot-1'), '{"ok":true}']]);
      const fullStorage = {
        get length() {
          return data.size;
        },
        key: (i: number) => [...data.keys()][i] ?? null,
        getItem: (k: string) => {
          seenKeys.push(k);
          return data.get(k) ?? null;
        },
        setItem: (k: string) => {
          seenKeys.push(k);
          const err = new Error('full');
          err.name = errName;
          throw err;
        },
        removeItem: (k: string) => {
          seenKeys.push(k);
          data.delete(k);
        },
      };
      vi.stubGlobal('window', { localStorage: fullStorage });
      const s = defaultSaveStorage();
      expect(s).toBe(fullStorage);
      expect(seenKeys.length).toBeGreaterThan(0);
      expect(seenKeys.every((k) => !k.startsWith(SAVE_KEY_PREFIX))).toBe(true);
      expect(s.getItem(saveKey('slot-1'))).toBe('{"ok":true}');
      s.removeItem(saveKey('slot-1'));
      expect(s.getItem(saveKey('slot-1'))).toBeNull();
    }

    // SecurityError на getItem возвращает memory fallback.
    const blocked = {
      getItem: () => {
        const err = new Error('blocked');
        err.name = 'SecurityError';
        throw err;
      },
      setItem: () => {},
      removeItem: () => {},
    };
    vi.stubGlobal('window', { localStorage: blocked });
    expect(defaultSaveStorage()).not.toBe(blocked);
  });

  it('reconciles stale index against enumerated keys across tabs or failed writeIndex', () => {
    const storage = createMemoryStorage();
    saveGame(storage, 'slot-1', exploreState(), { preset: 'sakura', savedAt: 100 });
    // Записываем slot-2 напрямую без обновления индекса (как из другой вкладки или при сбое writeIndex).
    const otherTab = createMemoryStorage();
    const rec2 = saveGame(otherTab, 'slot-2', combatState(), { preset: 'twilight', savedAt: 500 });
    storage.setItem(saveKey('slot-2'), otherTab.getItem(saveKey('slot-2')) as string);
    // Также добавляем в индекс удалённый слот и дубль.
    const staleIndex = JSON.parse(storage.getItem(SAVE_INDEX_KEY) as string);
    staleIndex.push(staleIndex[0]);
    staleIndex.push({ ...staleIndex[0], slot: 'slot-3', savedAt: 999 });
    storage.setItem(SAVE_INDEX_KEY, JSON.stringify(staleIndex));

    const listed = listSaves(storage);
    expect(listed.map((m) => m.slot)).toEqual(['slot-2', 'slot-1']);
    expect(latestSave(storage)?.slot).toBe('slot-2');
    expect(latestSave(storage)?.savedAt).toBe(rec2.savedAt);
    expect(JSON.parse(storage.getItem(SAVE_INDEX_KEY) as string).map((m: { slot: string }) => m.slot)).toEqual([
      'slot-2',
      'slot-1',
    ]);
  });

  it('strips rng.bias recursively through nested pendingReaction snapshots', () => {
    const storage = createMemoryStorage();
    const state = combatState();
    const innerRng = { ...state.rng, bias: 'min' as const };
    const midRng = { ...state.rng, bias: 'max' as const };
    state.pendingReaction = {
      id: 'p1',
      who: 'ilvera',
      reaction: 'shield',
      window: 'afterRoll' as NonNullable<GameState['pendingReaction']>['window'],
      trigger: {},
      resume: {
        snapshot: {
          rng: midRng,
          pendingReaction: {
            id: 'p2',
            who: 'kairen',
            reaction: 'parry',
            window: 'afterRoll',
            trigger: {},
            resume: { snapshot: { rng: innerRng } },
          },
        },
      },
    };
    const saved = saveGame(storage, 'slot-1', state, { preset: 'sakura', savedAt: 1 });
    expect(JSON.stringify(saved.state)).not.toContain('"bias"');
    expect(innerRng.bias).toBe('min'); // исходник не мутирован
    expect(midRng.bias).toBe('max');
  });

  it('rejects non-JSON-serializable states with invalidState (not storageFailed)', () => {
    const storage = createMemoryStorage();
    const withBigInt = combatState() as unknown as Record<string, unknown>;
    withBigInt.flags = { big: 1n };
    expect(cleanState(withBigInt)).toBeNull();
    for (const run of [
      () => saveGame(storage, 'slot-1', withBigInt as unknown as GameState, { preset: 'sakura' }),
      () =>
        storeSaveRecord(storage, {
          schemaVersion: 1,
          slot: 'slot-1',
          savedAt: 1,
          title: 'bad',
          preset: 'sakura',
          mode: 'combat',
          partyNames: [],
          state: withBigInt as unknown as GameState,
        }),
    ]) {
      try {
        run();
        expect.unreachable('should throw SaveError');
      } catch (e) {
        expect(e).toBeInstanceOf(SaveError);
        expect((e as SaveError).code).toBe('invalidState');
      }
    }

    const circular = combatState() as unknown as Record<string, unknown>;
    circular.flags = { self: circular };
    expect(cleanState(circular)).toBeNull();
    try {
      storeSaveRecord(storage, {
        schemaVersion: 1,
        slot: 'slot-2',
        savedAt: 1,
        title: 'circ',
        preset: 'sakura',
        mode: 'combat',
        partyNames: [],
        state: circular as unknown as GameState,
      });
      expect.unreachable('should throw SaveError');
    } catch (e) {
      expect(e).toBeInstanceOf(SaveError);
      expect((e as SaveError).code).toBe('invalidState');
    }
  });

  it('validates exportSaveJson and throws SaveError(invalidState) on invalid records', () => {
    const withBigInt = combatState() as unknown as Record<string, unknown>;
    withBigInt.flags = { big: 1n };
    const badRecords: SaveRecord[] = [
      { schemaVersion: 2, slot: 'slot-1' } as unknown as SaveRecord,
      {
        schemaVersion: 1,
        slot: 'slot-1',
        savedAt: 1,
        title: 'big',
        preset: 'sakura',
        mode: 'combat',
        partyNames: [],
        state: withBigInt as unknown as GameState,
      },
    ];
    for (const bad of badRecords) {
      try {
        exportSaveJson(bad);
        expect.unreachable('should throw SaveError');
      } catch (e) {
        expect(e).toBeInstanceOf(SaveError);
        expect((e as SaveError).code).toBe('invalidState');
      }
    }
  });

  it('derives round strictly from state.combat?.round in parseSaveRecord', () => {
    const storage = createMemoryStorage();
    const exploreRec = saveGame(storage, 'slot-1', exploreState(), { preset: 'sakura', savedAt: 1 });
    const importedExplore = importSaveJson(JSON.stringify({ ...exploreRec, mode: 'combat', round: 42 }));
    expect(importedExplore?.mode).toBe('exploration');
    expect(importedExplore && 'round' in importedExplore).toBe(false);

    const combatRec = saveGame(storage, 'slot-2', combatState(), { preset: 'twilight', savedAt: 2 });
    const importedCombat = importSaveJson(JSON.stringify({ ...combatRec, round: 999 }));
    expect(importedCombat?.round).toBe(combatRec.state.combat?.round);
  });

  it('rejects prototype-polluting slot IDs', () => {
    const storage = createMemoryStorage();
    for (const slot of ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']) {
      expect(isSaveSlotId(slot)).toBe(false);
      expect(() => saveGame(storage, slot, combatState(), { preset: 'sakura' })).toThrow(/invalidSlot/);
      expect(loadGame(storage, slot)).toBeNull();
    }
  });

  it('persists scenarioId in SaveRecord and SaveSlotMeta index', () => {
    const storage = createMemoryStorage();
    const state = { ...exploreState(), scenarioId: 'stage0-caravan' };
    const saved = saveGame(storage, QUICKSAVE_SLOT, state, { preset: 'sakura', savedAt: 500 });
    expect(saved.scenarioId).toBe('stage0-caravan');
    expect(listSaves(storage)[0]?.scenarioId).toBe('stage0-caravan');
    expect(loadGame(storage, QUICKSAVE_SLOT)?.scenarioId).toBe('stage0-caravan');
  });
});
