import { describe, expect, it } from 'vitest';
import { applyCommand, applyDamage, type GameState, startConcentration } from '../src';
import type { Command } from '../src/types/commands';
import { duelContent, duelMap, duelState, eventsOf, fighter, seedWhere, v } from './fixtures/duel';

const map = duelMap();
function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing fixture or reaction prompt');
  return value;
}
function setup() {
  const content = duelContent();
  content.reactions.luck = {
    ...required(content.reactions.precision),
    id: 'luck',
    if: {
      all: [
        { not: { p: 'attack' } },
        { p: 'outcome', is: 'saveFailed' },
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
      ],
    },
    do: [{ e: 'adjustRoll', add: { dice: '1d10' } }],
  };
  const hero = fighter('hero', 'duel.fighter', v(1.5, 0, 0), {
    reactions: ['luck'],
    resources: { superiorityDice: { current: 2, max: 2 } },
  });
  const foe = fighter('foe', 'duel.brute', v(0, 0, 0), { actions: ['bite'] });
  const seed = seedWhere([20, 10], ([roll, add]) => roll === 6 && add === 9);
  const state = duelState([foe, hero], content, seed);
  function run(s: GameState, cmd: Command) {
    const r = applyCommand(s, cmd, content, map);
    if (!r.ok) throw new Error(JSON.stringify(r.reasons));
    return r;
  }
  function resume(s: GameState, accept = true) {
    const cmd: Command = { t: 'reaction', promptId: required(s.pendingReaction).id, accept };
    const resumed = run(s, cmd);
    expect(run(JSON.parse(JSON.stringify(s)), cmd)).toEqual(resumed);
    expect(resumed.events.every((e) => e.seq > s.seq)).toBe(true);
    return resumed;
  }
  return { content, hero, foe, state, run, resume };
}

const bite: Command = { t: 'useAction', actor: 'foe', action: 'bite', targets: { entities: ['hero'] } };

describe('replayable save windows', () => {
  it('on-hit saves use the saver, not the attack roll, and only the adjusted result drives effects', () => {
    const { content, state, hero, run, resume } = setup();
    content.actions.bite = {
      ...required(content.actions.bite),
      outcomes: {
        onHit: [
          {
            e: 'save',
            who: 'target',
            ability: 'wis',
            dc: 13,
            onFail: [{ e: 'applyStatus', status: 'prone' }],
          },
        ],
      },
    };
    const seeded = duelState(
      Object.values(state.entities),
      content,
      seedWhere([20, 20, 10], ([a, b, c]) => a === 18 && b === 6 && c === 9),
    );
    const paused = run(seeded, bite);
    expect(paused.state.pendingReaction?.trigger).toMatchObject({
      actor: 'foe',
      target: 'hero',
      action: 'bite',
      roll: { kind: 'save', outcome: 'failure' },
    });
    const accepted = resume(paused.state);
    const rolls = eventsOf([...paused.events, ...accepted.events], 'roll').filter((e) => e.roll.kind === 'save');
    expect(rolls.map((e) => e.roll.outcome)).toEqual(['failure', 'success']);
    expect(rolls[0]?.roll.id).toBe(rolls[1]?.roll.id);
    expect(accepted.state.entities.hero?.statuses).toEqual([]);
    expect(resume(paused.state, false).state.entities.hero?.statuses).toMatchObject([{ statusId: 'prone' }]);
    hero.reactionPolicy.luck = 'auto';
    const auto = run(seeded, bite);
    expect(auto.state.rng).toEqual(accepted.state.rng);
    expect(auto.state.entities.hero?.resources).toEqual(accepted.state.entities.hero?.resources);
  });

  it.each(['startOfTurn', 'endOfTurn'] as const)(
    'repeat save at %s keeps its originating action and ticks exactly once',
    (saveAt) => {
      const { content, state, run, resume } = setup();
      content.statuses.hexed = {
        ...required(content.statuses.prone),
        id: 'hexed',
        modifiers: [],
        endsOn: [{ saveAt, ability: 'wis', dc: 13 }],
      };
      content.actions.bite = {
        ...required(content.actions.bite),
        resolution: { kind: 'auto' },
        outcomes: { always: [{ e: 'applyStatus', status: 'hexed' }] },
      };
      content.reactions.luck = {
        ...required(content.reactions.luck),
        if: {
          all: [
            { p: 'action', id: 'bite' },
            { p: 'outcome', is: 'saveFailed' },
          ],
        },
      };
      const cast = run(state, bite);
      const start = run(cast.state, { t: 'endTurn', actor: 'foe' });
      const paused = saveAt === 'startOfTurn' ? start : run(start.state, { t: 'endTurn', actor: 'hero' });
      expect(paused.state.pendingReaction?.trigger).toMatchObject({ actor: 'foe', target: 'hero', action: 'bite' });
      const accepted = resume(paused.state);
      expect(accepted.state.entities.hero?.statuses).toEqual([]);
      expect(eventsOf(accepted.events, 'statusRemoved')).toHaveLength(1);
      expect(eventsOf(accepted.events, 'turnEnded')).toHaveLength(saveAt === 'endOfTurn' ? 1 : 0);
      expect(accepted.state.combat?.turn.actorId).toBe(saveAt === 'endOfTurn' ? 'foe' : 'hero');
    },
  );

  it('replays a hazard save followed by a concentration prompt without duplicate damage or prompts', () => {
    const { content, state, hero, run, resume } = setup();
    content.hazards.fire = {
      ...required(content.hazards.fire),
      onTurnStart: [
        { e: 'save', who: 'target', ability: 'dex', dc: 13, onFail: [{ e: 'damage', amount: 4, type: 'fire' }] },
      ],
    };
    startConcentration(state, hero.id, 'grease', content, []);
    const battle = duelState(
      Object.values(state.entities),
      content,
      seedWhere([20, 20, 10], ([a, b, c]) => a === 6 && b === 6 && c === 9),
    );
    battle.hazards.push({ id: 'h1', hazard: 'fire', ownerId: 'foe', center: hero.pos, radius: 1 });
    const first = run(battle, { t: 'endTurn', actor: 'foe' });
    expect(first.state.pendingReaction?.trigger).toMatchObject({ action: 'fire', roll: { kind: 'save' } });
    const second = resume(first.state, false);
    expect(second.state.pendingReaction?.trigger.roll?.kind).toBe('concentration');
    const finished = resume(second.state);
    const events = [...first.events, ...second.events, ...finished.events];
    expect(eventsOf(events, 'reactionPrompt')).toHaveLength(2);
    expect(eventsOf(events, 'damage')).toHaveLength(1);
    expect(finished.state.entities.hero?.concentration?.actionId).toBe('grease');
    expect(finished.state.entities.hero?.resources.superiorityDice?.current).toBe(1);
    expect(finished.state.entities.hero?.hp.current).toBe(hero.hp.current - 4);
  });

  it('combined damage pauses once before concentration ends and never reapplies HP loss', () => {
    const { content, state, hero, run, resume } = setup();
    startConcentration(state, 'hero', 'grease', content, []);
    content.actions.bite = {
      ...required(content.actions.bite),
      resolution: { kind: 'save', ability: 'wis', dc: 40 },
      outcomes: {
        onSaveFail: [
          { e: 'damage', amount: 12, type: 'cold' },
          { e: 'damage', amount: 12, type: 'fire' },
        ],
      },
    };
    const seeded = duelState(
      Object.values(state.entities),
      content,
      seedWhere([20, 20, 10], ([, b, c]) => b === 6 && c === 9),
    );
    const paused = run(seeded, bite);
    expect(paused.state.pendingReaction?.trigger.roll).toMatchObject({ kind: 'concentration', target: { value: 12 } });
    expect(paused.state.entities.hero?.hp.current).toBe(hero.hp.current - 24);
    const accepted = resume(paused.state);
    expect(eventsOf(accepted.events, 'damage')).toHaveLength(0);
    expect(accepted.state.entities.hero?.hp.current).toBe(hero.hp.current - 24);
    expect(accepted.state.entities.hero?.concentration?.actionId).toBe('grease');
    expect(resume(paused.state, false).state.entities.hero?.concentration).toBeUndefined();
  });

  it('uses the adjusted defender total for contests and gives ties to the defender', () => {
    const { content, state, run, resume } = setup();
    content.actions.bite = {
      ...required(content.actions.bite),
      resolution: { kind: 'check', vs: { who: 'target', ability: 'str' } },
      outcomes: { onCheckSuccess: [{ e: 'applyStatus', status: 'prone' }] },
    };
    content.reactions.luck = {
      ...required(content.reactions.luck),
      if: { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
      do: [{ e: 'adjustRoll', add: 2 }],
    };
    const battle = duelState(
      Object.values(state.entities),
      content,
      seedWhere([20, 20], ([a, b]) => a === 12 && b === 9),
    );
    const paused = run(battle, bite);
    expect(paused.state.pendingReaction?.trigger.roll).toMatchObject({ kind: 'check', who: 'hero', total: 12 });
    expect(resume(paused.state).state.entities.hero?.statuses).toEqual([]);
    expect(resume(paused.state, false).state.entities.hero?.statuses).toMatchObject([{ statusId: 'prone' }]);
  });

  it('an observer can change a death save before counters and turn advancement', () => {
    const { content, state, hero, foe, run, resume } = setup();
    const ally = fighter('ally', 'duel.fighter', v(3, 0, 0), { reactions: ['aid'] });
    content.reactions.aid = {
      ...required(content.reactions.luck),
      id: 'aid',
      scope: { observerWithin: { ft: 30 } },
      if: { p: 'outcome', is: 'saveFailed' },
      cost: [],
      do: [{ e: 'adjustRoll', setD20: 20 }],
    };
    const battle = duelState([foe, hero, ally], content, state.rng.seed);
    applyDamage(battle, hero.id, { amount: hero.hp.current, type: 'cold', crit: false, parts: [] }, content, []);
    const paused = run(battle, { t: 'endTurn', actor: 'foe' });
    expect(paused.state.pendingReaction).toMatchObject({
      who: 'ally',
      trigger: { target: 'hero', roll: { kind: 'deathSave' } },
    });
    const accepted = resume(paused.state);
    expect(accepted.state.entities.hero?.hp.current).toBe(1);
    expect(accepted.state.combat?.turn.actorId).toBe('hero');
    expect(resume(paused.state, false).state.entities.hero?.life.deathSaves.f).toBe(1);
  });
});
