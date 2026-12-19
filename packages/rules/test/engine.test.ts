import { expect, it } from 'vitest';
import { applyCommand, type Command, isGameState } from '../src';
import { campaign, meta, required } from './fixtures/campaign';
import { duelContent, seedWhere } from './fixtures/duel';

it('resumes a saved turn-end reaction once, without re-emitting the prompt', () => {
  const { s, content, map, start, play } = campaign(seedWhere([20, 20], ([a, b]) => required(a) > required(b) + 1));
  content.reactions.brace = required(duelContent().reactions.brace);
  const actor = required(s.entities.a);
  actor.reactions.push('brace');
  actor.reactionPolicy.brace = 'ask';
  content.hazards.fire = {
    ...meta,
    id: 'fire',
    layer: 'ground',
    onTurnEnd: [{ e: 'damage', to: 'target', amount: 3, type: 'fire' }],
  };
  s.hazards.push({ id: 'h', hazard: 'fire', ownerId: 'x', center: actor.pos, radius: 1 });
  start();
  const cmd = { t: 'endTurn', actor: 'a' } as const;
  const pause = play(cmd);
  const saved: unknown = JSON.parse(JSON.stringify(pause.state));
  if (!isGameState(saved)) throw Error('invalid saved reaction');
  const promptId = required(saved.pendingReaction).id;
  expect(applyCommand(saved, cmd, content, map)).toEqual({ ok: false, reasons: [{ code: 'reactionPending' }] });
  const result = applyCommand(saved, { t: 'reaction', promptId, accept: true }, content, map);
  if (!result.ok) throw Error(JSON.stringify(result.reasons));
  expect(result.state.pendingReaction).toBeUndefined();
  expect(result.state.combat?.turn.actorId).toBe('x');
  expect(result.state.entities.a?.hp.temp).toBe(2);
  expect(result.events.map((e) => e.seq)).toEqual(result.events.map((_, i) => saved.seq + i + 1));
  expect(result.events.filter((e) => e.t === 'turnEnded')).toHaveLength(1);
  expect(result.events.filter((e) => e.t === 'reactionPrompt')).toHaveLength(0);
  expect(saved.pendingReaction?.id).toBe(promptId);
});

it('identical 40-command JSON replay', () => {
  const commands: Command[] = [];
  function run() {
    const f = campaign();
    let state = f.s;
    const events = f.start();
    for (let i = 0; i < 40; i++) {
      const cmd = commands[i] ?? ({ t: 'endTurn', actor: required(state.combat).turn.actorId } as const);
      commands[i] = cmd;
      const r = applyCommand(state, cmd, f.content, f.map);
      if (!r.ok) throw Error();
      events.push(...r.events);
      state = r.state;
    }
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    return JSON.stringify({ state, events });
  }
  expect(run()).toBe(run());
});
it('rejects save with bias, removes it on command without changing input', () => {
  const { s, play } = campaign();
  s.rng.bias = 'max';
  expect(isGameState(s)).toBe(false);
  const r = play({ t: 'setLeader', actor: 'b' });
  expect(r.state.rng.bias).toBeUndefined();
  expect(s.rng.bias).toBe('max');
  expect(s.party.leader).toBe('a');
});
