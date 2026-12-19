import { loadFixture } from '@luprodo/game';
import type { GameState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  AUTOSAVE_SLOT,
  createMemoryStorage,
  defaultSaveStorage,
  deleteSave,
  exportSaveJson,
  hasSaves,
  importSaveJson,
  latestSave,
  listSaves,
  loadGame,
  QUICKSAVE_SLOT,
  SAVE_INDEX_KEY,
  SaveError,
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
    expect(loaded).toEqual(saved);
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
    expect(() => saveGame(broken, 'slot-1', combatState(), { preset: 'sakura' })).toThrow(SaveError);
    try {
      saveGame(broken, 'slot-1', combatState(), { preset: 'sakura' });
    } catch (e) {
      expect((e as SaveError).code).toBe('storageFailed');
    }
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
    expect(imported).toEqual(record);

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
});
