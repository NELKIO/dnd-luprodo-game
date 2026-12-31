import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { describe, expect, it } from 'vitest';
import { createDefaultDraft } from '../src/creator/builder';
import {
  applyTowerPostBattle,
  chooseTowerBoon,
  chooseTowerShrine,
  createTowerBattleSession,
  createTowerRun,
  loadTowerArchive,
  saveTowerArchive,
  type TowerRunState,
  towerBoonChoices,
} from '../src/tower';

const content = loadBundle(STAGE0_PACKS);
function start(level: number) {
  const draft = createDefaultDraft('wizard', content, { level, subclassId: 'diviner' });
  return createTowerRun({ party: [draft], seed: 'portent', startLevel: level }, content);
}
function snapshot(run: TowerRunState) {
  const battle = createTowerBattleSession(run, content, { autoAi: false });
  const state = structuredClone(battle.getState());
  battle.dispose();
  return state;
}
function reload(active: TowerRunState) {
  let value = '';
  const store = {
    getItem: () => value,
    setItem: (_: string, v: string) => {
      value = v;
    },
  };
  expect(saveTowerArchive({ active, records: [] }, store)).toBe(true);
  return loadTowerArchive(content, store).active;
}

describe('Tower Diviner Portent', () => {
  it.each([12, 14])('carries only unspent faces through shrine and archive at level %i', (level) => {
    const run = start(level);
    expect(reload(run)).toEqual(run);
    const state = snapshot(run);
    const actor = state.entities.spire_0;
    if (!actor?.portentDice || !actor.resources.portentDice || !actor.resources.spellSlot?.byLevel)
      throw Error('missing Diviner');
    const count = level < 14 ? 2 : 3;
    expect(actor.portentDice).toHaveLength(count);
    expect(actor.portentDice.slice(0, 2)).toEqual([16, 5]);
    expect(actor.portentDice).toEqual(run.party[0]?.portentDice);
    actor.portentDice.shift();
    actor.resources.portentDice.current--;
    actor.resources.spellSlot.byLevel[0] = 0;
    actor.resources.spellSlot.current -= 4;
    const remaining = [...actor.portentDice];
    const won = reload(applyTowerPostBattle(run, { state, result: 'victory', turns: 2 }));
    if (!won) throw Error('archive lost');
    expect(won.party[0]?.portentDice).toEqual(remaining);
    expect(run.party[0]?.portentDice).toHaveLength(count);
    const boon = towerBoonChoices(won).find((id) => !['wisdom', 'crown', 'recovery'].includes(id));
    if (!boon) throw Error('no neutral boon');
    const shrine = chooseTowerBoon(won, boon, content);
    for (const choice of ['rest', 'brew', 'ritual'] as const) {
      const ready = reload(chooseTowerShrine(shrine, choice, content));
      if (!ready) throw Error('next floor lost');
      expect(ready.party[0]?.portentDice).toEqual(remaining);
      const next = snapshot(ready).entities.spire_0;
      expect(next?.portentDice).toEqual(remaining);
      expect(next?.resources.portentDice).toEqual({ current: count - 1, max: count });
    }
  });

  it('adds only the new Greater Portent die when a boon crosses level 14', () => {
    const run = start(12);
    const hero = run.party[0];
    if (!hero?.resources.portentDice) throw Error('missing Diviner');
    hero.portentDice = [7];
    hero.resources.portentDice.current = 1;
    run.phase = 'boon';
    for (let i = 0; i < 100 && !towerBoonChoices(run).includes('crown'); i++) run.seed = `crown:${i}`;
    const shrine = chooseTowerBoon(run, 'crown', content);
    expect(shrine.party[0]?.portentDice?.[0]).toBe(7);
    expect(shrine.party[0]?.portentDice).toHaveLength(2);
    expect(shrine.party[0]?.resources.portentDice).toEqual({ current: 2, max: 3 });
    expect(reload(shrine)).toEqual(shrine);
  });

  it.each([0, 1, 2])('migrates only %i remaining faces deterministically, including exhausted dice', (count) => {
    const legacy = start(14);
    const hero = legacy.party[0];
    if (!hero?.resources.portentDice) throw Error('missing Diviner');
    delete hero.portentDice;
    hero.resources.portentDice.current = count;
    const migrated = reload(legacy);
    if (!migrated) throw Error('migration failed');
    const faces = migrated.party[0]?.portentDice;
    expect(faces).toHaveLength(count);
    expect(reload(legacy)).toEqual(migrated);
    expect(reload(migrated)).toEqual(migrated);
    expect(snapshot(migrated).entities.spire_0?.portentDice).toEqual(faces);
  });

  it('accepts duplicate faces but rejects malformed or mismatched archives', () => {
    const run = start(14);
    const hero = run.party[0];
    if (!hero?.resources.portentDice) throw Error('missing Diviner');
    hero.portentDice = [1, 20, 20];
    expect(reload(run)).toEqual(run);
    for (const faces of [null, '123', [], [1, 2], [1, 2, 3, 4], [1, 2, 0], [1, 2, 21], [1, 2, 2.5], [1, '2', 3]]) {
      expect(reload({ ...run, party: [{ ...hero, portentDice: faces as number[] }] })).toBeNull();
    }
    hero.resources.portentDice.current = 4;
    expect(reload(run)).toBeNull();
  });
});
