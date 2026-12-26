import { createSession, type GameSession } from '@luprodo/game';
import type { GameEvent } from '@luprodo/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHRONICLE_KEY, caravanGoal, readReceipt, receiptOffer, takeReceipt, trialScenario } from './chronicle';
import { createMemoryStorage, createSaveRecord, exportSaveJson, importSaveJson } from './saves';

const advance = (s: GameSession) => expect(s.send({ t: 'dialogueContinue' }).ok).toBe(true);
const choose = (s: GameSession, optionId: string) => expect(s.send({ t: 'dialogueChoose', optionId }).ok).toBe(true);
const victory: GameEvent = { seq: 10, t: 'sceneEnded', outcome: 'victory' };
const caravan = () => createSession({ scenarioId: 'stage0-caravan', autoAi: false });

describe('Yas remembers', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('keeps the normal checkpoint and cached start unchanged without consent', () => {
    const storage = createMemoryStorage();
    const original = createSession({ scenarioId: trialScenario(readReceipt(storage)), autoAi: false });
    expect(original.getState()).toMatchObject({ scenarioId: 'stage0-trial', mode: 'exploration' });
    expect(original.content.dialogues.proctor_intro?.start).toBe('greet');
    takeReceipt('flourRuse', storage);
    const alternate = createSession({ scenarioId: trialScenario(readReceipt(storage)), autoAi: false });
    expect(alternate.getState().dialogue?.nodeId).toBe('receipt');
    const normal = createSession({ scenarioId: trialScenario(null), autoAi: false });
    expect(normal.getState()).toEqual(original.getState());
    expect(alternate.getState().party).toEqual(original.getState().party);
    expect(alternate.getState().houseRules).toEqual(original.getState().houseRules);
    expect(alternate.getState().xp).toBe(original.getState().xp);
    original.dispose?.();
    alternate.dispose?.();
    normal.dispose?.();
  });

  it.each(['standard', 'flourRuse'] as const)(
    'restores %s mid-line without external memory, and both answers rejoin the ordinary scene',
    (detail) => {
      const storage = createMemoryStorage();
      expect(takeReceipt(detail, storage).ok).toBe(true);
      const memory = readReceipt(storage);
      expect(memory).toEqual({
        revision: 1,
        source: 'stage0-caravan',
        event: 'yasReceipt',
        detail,
        savedAt: expect.any(Number),
      });
      const first = createSession({ scenarioId: trialScenario(memory), autoAi: false });
      const id = first.getState().dialogue?.dialogueId ?? '';
      const firstLine = first.content.dialogues[id]?.nodes.receipt;
      expect(firstLine).toMatchObject({ kind: 'line', text: `story.yas.${detail}` });
      const ru = first.content.loc.ru[`story.yas.${detail}`];
      expect(ru).toContain(detail === 'standard' ? 'Яс подписался' : 'Пошлина');
      if (detail === 'standard') expect(ru).not.toMatch(/пошлин|капитан|обман/i);
      const json = exportSaveJson(createSaveRecord('slot-1', first.getState(), { preset: 'sakura' }));
      storage.removeItem(CHRONICLE_KEY);
      first.dispose?.();
      expect(readReceipt(storage)).toBeNull();
      const saved = importSaveJson(json);
      if (!saved) throw Error('missing save');
      const run = (answer: string) => {
        const s = createSession({ saveState: saved.state, autoAi: false });
        expect(s.vm.dialogue()).toBeTruthy();
        advance(s);
        advance(s);
        choose(s, answer);
        if (answer === 'show') {
          expect(s.getState().flags.yasReceiptShown).toBe(true);
          advance(s);
          expect(s.getState().dialogue?.nodeId).toBe('cover');
          advance(s);
        } else expect(s.getState().flags.yasReceiptKept).toBe(true);
        expect(s.getState().dialogue?.nodeId).toBe('greet');
        advance(s);
        advance(s);
        choose(s, 'go');
        const state = structuredClone(s.getState());
        expect(state.mode).toBe('exploration');
        s.debug.load({ ...state, mode: 'ended', flags: { ...state.flags, 'scene.outcome': 'victory' } });
        expect(s.vm.endScreen()?.notes.some((n) => 'key' in n && n.key === 'ui.end.note.yasReceiptKept')).toBe(
          answer === 'silent',
        );
        s.dispose?.();
        const { seq, flags, ...playable } = state;
        return playable;
      };
      expect(run('show')).toEqual(run('silent'));
    },
  );

  it('offers only on a real scene victory; passing on a second offer leaves the first untouched', () => {
    const s = caravan();
    const storage = createMemoryStorage();
    const state = { ...s.getState(), mode: 'ended' as const };
    expect(receiptOffer(state, [{ seq: 5, t: 'combatEnded', result: 'victory' }])).toBeNull();
    expect(receiptOffer(state, [{ ...victory, outcome: 'defeat' }])).toBeNull();
    expect(receiptOffer({ ...state, scenarioId: 'stage0-trial' }, [victory])).toBeNull();
    expect(receiptOffer({ ...state, flags: { caravanSurprised: 'true' } }, [victory])).toBe('standard');
    const offer = receiptOffer({ ...state, flags: { caravanSurprised: true } }, [victory]);
    expect(offer).toBe('flourRuse');
    expect(readReceipt(storage)).toBeNull();
    if (offer) takeReceipt(offer, storage);
    const previous = readReceipt(storage);
    expect(receiptOffer(state, [victory])).toBe('standard');
    expect(readReceipt(storage)).toEqual(previous);
    s.dispose?.();
  });

  it('handles malformed records, quota and a blocked browser without claiming durability', () => {
    const storage = createMemoryStorage({ [CHRONICLE_KEY]: '{"revision":99}' });
    expect(readReceipt(storage)).toBeNull();
    takeReceipt('standard', storage);
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(takeReceipt('flourRuse', storage)).toMatchObject({ ok: false, reason: 'quotaExceeded' });
    expect(readReceipt(storage)?.detail).toBe('standard');
    vi.stubGlobal('window', {});
    expect(takeReceipt('standard')).toMatchObject({ storage: 'memory', reason: 'storageUnavailable' });
    expect(readReceipt()?.detail).toBe('standard');
  });

  it('waits for Yas’s call and finds the manifest on a non-leader after a save round-trip', () => {
    const s = caravan();
    const initial = structuredClone(s.getState());
    expect(caravanGoal(initial)).toBeNull();
    initial.flags['zone:caravanClear'] = true;
    expect(caravanGoal(initial)).toBeNull();
    const { dialogue: _dialogue, ...rest } = initial;
    const state = { ...rest, mode: 'exploration' as const };
    expect(caravanGoal(state)).toBe('manifest');
    const manifest = Object.keys(state.items).find((id) => state.items[id]?.defId === 'caravanManifest');
    if (!manifest) throw Error('manifest missing');
    state.entities.ilvera?.inventory.push(manifest);
    const saved = createSaveRecord('slot-1', state, { preset: 'twilight' });
    expect(caravanGoal(saved.state)).toBe('returnManifest');
    s.dispose?.();
  });
});
