import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { type ActionDef, newTurnState, parseDice, type ValueExpr } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildBattleScenario, createDefaultDraft, rulesAdapter } from '../src';
import { scoreCandidates } from '../src/ai/score';
import { damageComponentsOf, damageOf, healOf, summarizeDice } from '../src/client/common';
import { analyze } from '../src/client/intent';

const bundle = loadBundle(STAGE0_PACKS);
const action = 'wholenessOfBody';

function battle(level: number) {
  const draft = createDefaultDraft('monk', bundle, { level, subclassId: 'openHand' });
  const { state, content, map } = buildBattleScenario({
    arenaId: 'academyHall',
    preset: 'sakura',
    mode: 'pve',
    seed: 'monk-hover',
    alpha: [{ slotId: 'monk', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
    beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'bandit' } }],
  });
  const combat = state.combat;
  const monk = state.entities.monk;
  const def = content.actions[action];
  if (!combat || !monk || !def) throw Error('missing Open Hand battle');
  // Ignore initiative prompts when arranging the monk's own turn.
  delete state.pendingReaction;
  combat.index = combat.order.findIndex((o) => o.entityId === monk.id);
  combat.turn = newTurnState(state, monk.id, content);
  monk.hp.current = 5;
  return { state, content, map, monk, def };
}

describe('clamped dice previews', () => {
  it.each([
    [6, 8],
    [9, 8],
    [12, 10],
    [20, 12],
  ] as const)('previews and scores a damaged L%i Open Hand monk (d%i)', (level, sides) => {
    const { state, content, map, monk, def } = battle(level);
    const rng = structuredClone(state.rng);
    for (const wis of [16, 6]) {
      // Body and Mind adds 4 to base Wisdom at level 20.
      monk.abilities.wis = level === 20 ? wis - 4 : wis;
      const bonus = wis === 16 ? 3 : -2;
      const outcomes = Array.from({ length: sides }, (_, i) => Math.max(1, i + 1 + bonus));
      const preview = healOf(state, content, monk.id, def);
      expect(preview).toMatchObject({
        min: outcomes[0],
        max: outcomes.at(-1),
        dice: `max(1, 1d${sides}${bonus > 0 ? '+' : ''}${bonus})`,
      });
      expect(preview?.avg).toBeCloseTo(outcomes.reduce((a, b) => a + b) / sides);
      const { hover } = analyze({
        s: state,
        ctx: { content, map, adapter: rulesAdapter },
        actor: monk.id,
        pick: { entity: monk.id },
        mode: { kind: 'targeting', targeting: 'self', actor: monk.id, choice: { action }, picked: [], needed: 1 },
      });
      expect(hover?.heal).toEqual(preview);
      const candidate = scoreCandidates(state, monk.id, content, map).find((c) => c.tag === `selfHeal:${action}`);
      expect(candidate?.score).toBeGreaterThan(0);
      expect(state.rng).toEqual(rng);
    }
  });

  it('handles nested min/max, half and scaling without re-parsing display text or doubling clamped dice on crit', () => {
    const { state, content, monk, def } = battle(9);
    const amount: ValueExpr = { min: [3, { max: [1, { half: { dice: '1d8' } }] }] };
    const damage: ActionDef = {
      ...def,
      outcomes: {
        always: [
          { e: 'damage', type: 'fire', amount: { sum: [amount, { dice: '1d4' }] } },
          { e: 'damage', type: 'cold', amount: { mul: [{ dice: '1d6' }, 0.5] } },
        ],
      },
    };
    expect(damageComponentsOf(state, content, monk.id, damage)).toMatchObject([
      { type: 'fire', min: 2, max: 7, avg: 4.5, critDiceAvg: 2.5 },
      { type: 'cold', min: 0.5, max: 3, avg: 1.75, critDiceAvg: 0 },
    ]);
    expect(damageOf(state, content, monk.id, damage)).toMatchObject({ min: 2.5, max: 10, avg: 6.25 });
    expect(summarizeDice(['1d6'], 0.5)).toEqual({ dice: '1d6+0.5', min: 1.5, max: 6.5, avg: 4 });
    expect(() => parseDice('6.5')).toThrow('rules.dice.badExpr');
  });
});
