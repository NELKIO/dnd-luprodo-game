import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, type Command, type GameState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildBattleScenario, createDefaultDraft, evaluateAiReaction, relicKey } from '../src';
import { scoreCandidates } from '../src/ai/score';

const wizard = createDefaultDraft('wizard', loadBundle(STAGE0_PACKS), { level: 5 });
const relics = ['wandOfMagicMissiles', 'ringOfSpellStoring', 'spellScroll'];

function duel(relic: string) {
  const { state, content, map } = buildBattleScenario({
    arenaId: 'trialCourtyard',
    mode: 'pvp',
    seed: 'relic',
    preset: 'sakura',
    alpha: [
      {
        slotId: 'a',
        team: 'alpha',
        controller: 'p1',
        source: { kind: 'custom', draft: { ...wizard, magicItems: [relic] } },
      },
    ],
    beta: [
      { slotId: 'b', team: 'beta', controller: 'p2', source: { kind: 'custom', draft: wizard } },
      { slotId: 'c', team: 'beta', controller: 'p2', source: { kind: 'custom', draft: wizard } },
    ],
  });
  const { a, b, c } = state.entities;
  const action = relicKey(relic);
  const itemId = a?.inventory.find((id) => state.items[id]?.defId === action);
  if (!a || !b || !c || !itemId || !state.combat) throw Error(`Missing ${relic} duel`);
  state.combat.turn.actorId = a.id;
  for (const [i, target] of [b, c].entries()) {
    target.pos = { ...a.pos, x: a.pos.x + (i + 1) * 1.5 };
    target.reactions = ['shield'];
    target.reactionPolicy.shield = 'ask';
  }
  function send(s: GameState, cmd: Command) {
    const result = applyCommand(s, cmd, content, map);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    return result.state;
  }
  const cast = (...entities: string[]) =>
    send(state, { t: 'useAction', actor: 'a', action, itemId, targets: { entities } });
  const checkPayment = (after: GameState) => {
    expect(after.entities.a?.resources.spellSlot).toEqual(a.resources.spellSlot);
    if (relic === 'spellScroll') {
      expect(after.items[itemId]).toBeUndefined();
      expect(after.entities.a?.inventory).not.toContain(itemId);
    } else {
      expect(after.items[itemId]?.charges).toBe(relic === 'wandOfMagicMissiles' ? 6 : 4);
    }
  };
  return { state, content, map, action, b, c, cast, send, checkPayment };
}

describe.each(relics)('Shield against %s', (relic) => {
  it('negates all darts under an existing Shield without another prompt or slot', () => {
    const { b, cast, checkPayment } = duel(relic);
    b.statuses.push({
      id: 'existing',
      statusId: 'shieldSpell',
      sourceId: b.id,
      appliedSeq: 0,
      duration: { rounds: 1 },
    });
    const result = cast('b', 'b', 'b');
    expect(result.pendingReaction).toBeUndefined();
    expect(result.entities.b?.hp.current).toBe(b.hp.current);
    expect(result.entities.b?.resources.spellSlot).toEqual(b.resources.spellSlot);
    checkPayment(result);
  });

  it('asks each target once, including on decline, and only blocks the accepting target’s darts', () => {
    const { b, c, action, cast, send, checkPayment } = duel(relic);
    const first = cast('b', 'c', 'b');
    const prompt = first.pendingReaction;
    if (!prompt) throw Error('Missing Shield prompt');
    expect(prompt).toMatchObject({ who: 'b', reaction: 'shield', trigger: { action } });
    const next = send(first, { t: 'reaction', promptId: prompt.id, accept: false });
    expect(next.pendingReaction).toMatchObject({ who: 'c', reaction: 'shield', trigger: { action } });
    const result = send(next, { t: 'reaction', promptId: next.pendingReaction?.id ?? '', accept: true });
    expect(result.pendingReaction).toBeUndefined();
    expect(result.entities.b?.hp.current).toBeLessThan(b.hp.current);
    expect(result.entities.c?.hp.current).toBe(c.hp.current);
    expect(result.entities.c?.statuses.some((status) => status.statusId === 'shieldSpell')).toBe(true);
    checkPayment(result);
  });
});

it('AI accepts Shield against a wand and avoids firing one at shielded opponents', () => {
  const { state, content, map, action, b, c, cast } = duel('wandOfMagicMissiles');
  const attack = cast('b', 'b', 'b');
  if (!attack.pendingReaction) throw Error('Missing Shield prompt');
  expect(evaluateAiReaction(attack, attack.pendingReaction, content, map).accept).toBe(true);
  const scoresWand = () =>
    scoreCandidates(state, 'a', content, map).some(({ cmd }) => cmd.t === 'useAction' && cmd.action === action);
  expect(scoresWand()).toBe(true);
  for (const target of [b, c]) {
    target.statuses.push({
      id: `shield-${target.id}`,
      statusId: 'shieldSpell',
      sourceId: target.id,
      appliedSeq: 0,
      duration: { rounds: 1 },
    });
  }
  expect(scoresWand()).toBe(false);
});
