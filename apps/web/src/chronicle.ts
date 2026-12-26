import type { GameEvent, GameState } from '@luprodo/rules';
import { defaultSaveStorage, type SaveStorage, type SaveWriteResult, writeLocalValue } from './saves';

export const CHRONICLE_KEY = 'luprodo.chronicle.v1.yasReceipt';
export interface MemoryV1 {
  revision: 1;
  source: 'stage0-caravan';
  event: 'yasReceipt';
  detail: 'flourRuse' | 'standard';
  savedAt: number;
}

export function readReceipt(storage = defaultSaveStorage()): MemoryV1 | null {
  try {
    const r = JSON.parse(storage.getItem(CHRONICLE_KEY) ?? 'null');
    if (
      r?.revision !== 1 ||
      r.source !== 'stage0-caravan' ||
      r.event !== 'yasReceipt' ||
      (r.detail !== 'flourRuse' && r.detail !== 'standard') ||
      !Number.isSafeInteger(r.savedAt) ||
      r.savedAt < 0
    )
      return null;
    return { revision: 1, source: r.source, event: r.event, detail: r.detail, savedAt: r.savedAt };
  } catch {
    return null;
  }
}

/** A combat victory, a debug-loaded ending or an outcome flag alone is not a receipt. */
export function receiptOffer(state: Readonly<GameState>, events: readonly GameEvent[]): MemoryV1['detail'] | null {
  if (
    state.scenarioId !== 'stage0-caravan' ||
    state.mode !== 'ended' ||
    !events.some((e) => e.t === 'sceneEnded' && e.outcome === 'victory')
  )
    return null;
  return state.flags.caravanSurprised === true ? 'flourRuse' : 'standard';
}

/** Called only by the explicit “take receipt” action. No writes on victory or exit. */
export function takeReceipt(detail: MemoryV1['detail'], storage: SaveStorage = defaultSaveStorage()): SaveWriteResult {
  const memory: MemoryV1 = { revision: 1, source: 'stage0-caravan', event: 'yasReceipt', detail, savedAt: Date.now() };
  return writeLocalValue(storage, CHRONICLE_KEY, JSON.stringify(memory));
}

/** The scenario ID is the entire immutable launch snapshot; loads never consult the profile. */
export function trialScenario(memory: MemoryV1 | null): string {
  return memory ? `stage0-trial-${memory.detail}` : 'stage0-trial';
}

export function caravanGoal(state: Readonly<GameState>): 'manifest' | 'returnManifest' | null {
  if (state.scenarioId !== 'stage0-caravan' || state.mode !== 'exploration' || !state.flags['zone:caravanClear'])
    return null;
  const held = state.party.members.some((id) =>
    state.entities[id]?.inventory.some((item) => state.items[item]?.defId === 'caravanManifest'),
  );
  return held ? 'returnManifest' : 'manifest';
}
