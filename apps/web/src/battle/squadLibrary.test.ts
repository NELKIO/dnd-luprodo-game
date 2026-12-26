import { createArchetypeDraft, validateBattleConfig } from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import { appContent } from '../content';
import { createMemoryStorage } from '../saves';
import { createInitialBattleConfig, makeArchetypeSlot, makeCustomSlot, nextBattleSeed } from './lobbyModel';
import { readSquads, restoreSquad, SQUADS_KEY, snapshotSquad, updateSquad } from './squadLibrary';

const content = appContent();
const config = createInitialBattleConfig(content);
const hero = { ...createArchetypeDraft('vanguard', content), id: 'my-hero', name: 'Not for publication' };
const squad = snapshotSquad('  Dawn  ', [
  makeArchetypeSlot(config, 'alpha', 'classWizard', content, undefined, 12),
  { ...makeCustomSlot(config, 'alpha', hero), controller: 'p2' },
]);

describe('local squad library', () => {
  it('saves versioned references and rebinds controllers and levels on either side', () => {
    const storage = createMemoryStorage();
    expect(updateSquad(squad, storage)?.ok).toBe(true);
    expect(readSquads(storage)).toEqual([squad]);
    expect(squad).toMatchObject({ revision: 1, name: 'Dawn', savedAt: expect.any(Number) });
    expect(storage.getItem(SQUADS_KEY)).not.toMatch(/publication|appearance|seed|houseRules/);
    const restored = restoreSquad(squad, { ...config, mode: 'pvp' }, 'beta', [hero], content);
    expect(restored?.config.beta[0]).toMatchObject({
      team: 'beta',
      source: { kind: 'custom', draft: { level: 12, id: 'classwizard' } },
    });
    expect(restored?.config.beta[1]).toMatchObject({ controller: 'p2', source: { draft: { id: hero.id } } });
    expect(restored?.config.alpha).toBe(config.alpha);
    const templates = snapshotSquad('Beta', config.beta);
    expect(updateSquad(templates, storage)?.ok).toBe(true);
    expect(restoreSquad(templates, config, 'beta', [], content)?.config.beta.map((s) => s.source)).toEqual(
      config.beta.map((s) => s.source),
    );
    expect(updateSquad('Dawn', storage)?.ok).toBe(true);
    expect(readSquads(storage)).toEqual([templates]);
  });

  it('uses a current draft, never a deleted one, and handles an empty roster and stale IDs', () => {
    const live = { ...hero, id: 'survivor', name: 'Alice' };
    const result = restoreSquad(squad, config, 'alpha', [live], content);
    expect(result?.missing).toEqual(['my-hero']);
    expect(result?.config.alpha[1]?.source).toMatchObject({ kind: 'custom', draft: { id: 'survivor' } });
    const stale = snapshotSquad('Other', config.alpha);
    if (stale.slots[0]) stale.slots[0].id = '__proto__';
    for (const snapshot of [squad, stale]) {
      const restored = restoreSquad(
        snapshot,
        { ...config, mode: 'spectate', beta: config.beta.map((s) => ({ ...s, controller: 'ai' })) },
        'alpha',
        [],
        content,
      );
      if (!restored) throw Error('failed to replace member');
      expect(restored.missing).toHaveLength(1);
      expect(validateBattleConfig(restored.config, content).ok).toBe(true);
    }
  });

  it('preserves unreadable or quota-blocked libraries and rejects unknown revisions', () => {
    const storage = createMemoryStorage({ [SQUADS_KEY]: '[{"revision":2}]' });
    expect(readSquads(storage)).toBeNull();
    expect(updateSquad(squad, storage)).toBeNull();
    expect(storage.getItem(SQUADS_KEY)).toBe('[{"revision":2}]');
    storage.clear();
    updateSquad(squad, storage);
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(updateSquad('Dawn', storage)).toMatchObject({ ok: false, reason: 'quotaExceeded' });
    expect(readSquads(storage)).toEqual([squad]);
  });

  it('gives a fresh rematch seed even when the generator repeats', () => {
    expect(nextBattleSeed('sakura-1000', () => 0)).not.toBe('sakura-1000');
  });
});
