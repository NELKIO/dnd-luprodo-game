import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  compileMap,
  createInitialState,
  type GameEvent,
  newTurnState,
  resolveAction,
  resumeAfterReaction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';

const content = loadBundle(STAGE0_PACKS);
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing strike fixture');
  return value;
}
const scenario = must(content.scenarios['stage0-trial']);
const map = compileMap(must(content.maps[scenario.mapId]));

function duel(monk: boolean) {
  const s = createInitialState({ seed: 'strike', scenario, content, map });
  const hero = must(s.entities.kairen);
  const target = must(s.entities.pim);
  s.entities = { kairen: hero, pim: target };
  delete s.dialogue;
  s.mode = 'combat';
  target.statuses.push({ id: 'held', statusId: 'paralyzed', sourceId: hero.id, appliedSeq: 0, duration: 'permanent' });
  hero.actions.push('unarmedStrike');
  hero.abilities.str = 30;
  hero.controller = 'p1';
  hero.features = [];
  hero.reactions = [];
  hero.weaponMasteries = [];
  hero.classes = [{ classId: monk ? 'monk' : 'fighter', subclassId: monk ? 'mercy' : 'psiWarrior', level: 7 }];
  hero.pos = { x: 1, y: 0, z: 1 };
  target.pos = { x: 2, y: 0, z: 1 };
  target.faction = 'hostile';
  target.controller = 'ai';
  target.hp = { current: 200, max: 200, temp: 0 };
  target.resources = {};
  const resource = monk ? 'focus' : 'psionicDice';
  hero.resources = { [resource]: { current: 3, max: 3 } };
  s.combat = {
    round: 1,
    index: 0,
    order: [hero, target].map((c) => ({ entityId: c.id, initiative: 1, tiebreak: 0 })),
    turn: newTurnState(s, hero.id, content),
  };
  const events: GameEvent[] = [];
  const strike = () =>
    resolveAction(
      s,
      {
        t: 'useAction',
        actor: hero.id,
        action: monk ? 'unarmedStrike' : 'meleeAttack',
        targets: { entities: [target.id] },
      },
      content,
      undefined,
      events,
    );
  const answer = (accept: boolean) =>
    resumeAfterReaction(s, { promptId: must(s.pendingReaction).id, accept }, content, undefined, events);
  const left = () => s.entities.kairen?.resources[resource]?.current;
  return { s, events, strike, answer, left };
}

for (const id of ['psionicStrike', 'handOfHarm'] as const) {
  const monk = id === 'handOfHarm';
  describe(id, () => {
    it('can decline, then accept once without spending a reaction; keeps critical dice and subclass riders', () => {
      const { s, events, strike, answer, left } = duel(monk);
      strike();
      expect(s.pendingReaction).toMatchObject({ who: 'kairen', reaction: id, window: 'onHit' });
      expect(left()).toBe(3);
      answer(false);
      expect(left()).toBe(3);
      expect(s.entities.pim?.statuses.some((x) => x.statusId === 'poisoned')).toBe(false);
      strike();
      answer(true);
      expect(left()).toBe(2);
      expect(s.combat?.turn.reactionUsed.kairen).toBeFalsy();
      expect(events.filter((e) => e.t === 'damage' && e.type === (monk ? 'necrotic' : 'force'))).toMatchObject([
        { crit: true, parts: [{ dice: '2d8' }] },
      ]);
      if (monk)
        expect(s.entities.pim?.statuses).toContainEqual(
          expect.objectContaining({
            statusId: 'poisoned',
            duration: { until: 'endOfTurn', whose: 'kairen', which: 'next' },
          }),
        );
      else expect(events.some((e) => e.t === 'roll' && e.roll.kind === 'save' && e.roll.ability === 'str')).toBe(true);
      must(s.combat).turn.actionUsed = 0;
      strike();
      expect(s.pendingReaction).toBeUndefined();
      expect(left()).toBe(2);
    });
    it('honors off and auto and provides both UI translations', () => {
      for (const lang of ['en', 'ru'] as const) {
        const feature = must(content.features[id]);
        expect(content.loc[lang][must(content.reactions[id]).name]).toBe(content.loc[lang][feature.name]);
        expect(content.loc[lang][feature.description]).toBeTruthy();
      }
      const { s, strike, left } = duel(monk);
      must(s.entities.kairen).reactionPolicy[id] = 'off';
      strike();
      expect(s.pendingReaction).toBeUndefined();
      expect(left()).toBe(3);
      must(s.entities.kairen).reactionPolicy[id] = 'auto';
      strike();
      expect(s.pendingReaction).toBeUndefined();
      expect(left()).toBe(2);
    });
  });
}
