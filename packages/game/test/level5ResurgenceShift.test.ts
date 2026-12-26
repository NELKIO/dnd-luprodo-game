import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { type GameEvent, ownActions, queries, resolveAction, validateAction } from '@luprodo/rules';
import { expect, it } from 'vitest';
import { buildBattleScenario, createDefaultDraft } from '../src';

const bundle = loadBundle(STAGE0_PACKS);
function combat(classId: string, level = 5) {
  const draft = createDefaultDraft(classId, bundle, { level });
  const { state, content } = buildBattleScenario({
    arenaId: 'trialCourtyard',
    mode: 'pve',
    preset: 'sakura',
    seed: 'resurgence',
    alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
    beta: [{ slotId: 'wolf', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
  });
  const actor = 'hero';
  const hero = state.entities.hero;
  const turn = state.combat?.turn;
  if (!hero || !turn) throw Error('missing combatant');
  turn.actorId = actor;
  const events: GameEvent[] = [];
  const use = (action: string, distance?: number) =>
    resolveAction(
      state,
      {
        t: 'useAction',
        actor,
        action,
        targets: distance === undefined ? {} : { point: { ...hero.pos, x: hero.pos.x + distance } },
      },
      content,
      undefined,
      events,
    );
  const actions = () => ownActions(state, hero, content);
  const valid = (action: string) => validateAction(state, actor, action, {}, {}, content).ok;
  return { hero, turn, use, valid, actions, events, speed: queries.speed(state, actor, content) };
}

it('Wild Resurgence trades an available slot only when empty, then restores only a spent first-level slot', () => {
  expect(combat('druid', 4).actions()).not.toContain('wildResurgence');
  const { hero, turn, use, valid, actions } = combat('druid');
  expect([...actions()]).toEqual(expect.arrayContaining(['wildResurgence', 'wildResurgenceSlot']));
  const { wildShape, spellSlot } = hero.resources;
  if (!wildShape || !spellSlot?.byLevel) throw Error('missing pools');
  expect(valid('wildResurgence')).toBe(false);
  expect(valid('wildResurgenceSlot')).toBe(false);
  wildShape.current = 0;
  spellSlot.current -= spellSlot.byLevel[0] ?? 0;
  spellSlot.byLevel[0] = 0;
  const before = spellSlot.current;
  const second = spellSlot.byLevel[1] ?? 0;
  use('wildResurgence');
  expect(wildShape.current).toBe(1);
  expect(spellSlot.current).toBe(before - 1);
  expect(spellSlot.byLevel[1]).toBe(second - 1);
  use('wildResurgenceSlot');
  expect(wildShape.current).toBe(0);
  expect(spellSlot.current).toBe(before);
  expect(spellSlot.byLevel[0]).toBe(1);
  expect(valid('wildResurgence')).toBe(false);
  wildShape.current = 1;
  expect(valid('wildResurgenceSlot')).toBe(false);
  expect(turn).toMatchObject({ bonusUsed: false, actionUsed: 0, spellSlotSpentThisTurn: false });
});

it('Second Wind grants one optional half-speed shift without spending movement or granting blanket Disengage', () => {
  const lower = combat('fighter', 4);
  lower.use('secondWind');
  expect(lower.actions()).not.toContain('tacticalShift');
  const { hero, use, actions, turn, speed, events } = combat('fighter');
  expect(hero.features).toContain('extraAttack');
  expect(actions()).not.toContain('tacticalShift');
  hero.hp.current = 1;
  const wind = hero.resources.secondWind;
  if (!wind) throw Error('missing Second Wind');
  const before = wind.current;
  use('dash');
  turn.movementLeft = 0;
  use('secondWind');
  expect(wind.current).toBe(before - 1);
  expect(hero.hp.current).toBeGreaterThan(1);
  expect(actions()).toContain('tacticalShift');
  expect(() => use('tacticalShift', speed / 2 + 0.1)).toThrow();
  const x = hero.pos.x;
  use('tacticalShift', speed / 2);
  expect(hero.pos.x - x).toBeCloseTo(speed / 2);
  expect(turn.movementLeft).toBe(0);
  expect(events).toContainEqual(expect.objectContaining({ t: 'moved', cost: 0 }));
  expect(actions()).not.toContain('tacticalShift');
  expect(hero.statuses.some((s) => s.statusId === 'disengaged')).toBe(false);
});
