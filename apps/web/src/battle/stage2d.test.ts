import { buildBattleScenario, validateBattleConfig } from '@luprodo/game';
import { expect, it } from 'vitest';
import { appContent } from '../content';
import {
  autoMatchBetaTeam,
  createInitialBattleConfig,
  encounterBudget,
  includeSavedHero,
  makeArchetypeSlot,
  matchPartyLevel,
} from './lobbyModel';

const content = appContent();
it('gives the player the first turn and a moderate beginner battle', () => {
  const config = createInitialBattleConfig(content);
  const actor = buildBattleScenario(config).state.combat?.turn.actorId;
  expect(config.alpha.some((s) => s.slotId === actor)).toBe(true);
  const { xp, moderate } = encounterBudget(config, content);
  expect(xp).toBeLessThanOrEqual(moderate);
});
it('matches the party without mutating roster drafts or the manual enemy team', () => {
  const config = createInitialBattleConfig(content);
  const raised = matchPartyLevel(config, content, 20);
  expect(raised.alpha.map((s) => s.source.kind === 'custom' && s.source.draft.level)).toEqual([20, 20]);
  expect(validateBattleConfig(raised, content).errors).toEqual([]);
  const saved = raised.alpha[0]?.source;
  if (saved?.kind !== 'custom') throw Error('missing hero');
  const updated = includeSavedHero(raised, { ...saved.draft, name: 'Merlin' }, content, true);
  expect(updated.beta).toBe(raised.beta);
  expect(updated.alpha[0]?.slotId).toBe(raised.alpha[0]?.slotId);
  expect(updated.alpha[0]?.source).toMatchObject({ draft: { name: 'Merlin' } });
});
it('keeps auto enemies inside the high corridor for solo and four heroes L1–20', () => {
  for (let level = 1; level <= 20; level++) {
    const config = createInitialBattleConfig(content);
    config.alpha = [];
    for (const id of ['classWizard', 'classFighter', 'classCleric', 'classRogue'] as const)
      config.alpha.push(makeArchetypeSlot(config, 'alpha', id, content, undefined, level));
    for (const count of [1, 4]) {
      const team = autoMatchBetaTeam({ ...config, alpha: config.alpha.slice(0, count) }, content);
      const { xp, high } = encounterBudget(team, content);
      expect(xp, `${count} × L${level}`).toBeGreaterThan(0);
      expect(xp, `${count} × L${level}`).toBeLessThanOrEqual(high);
    }
  }
});
