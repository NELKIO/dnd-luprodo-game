import type { GameEvent, RollBreakdown } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { createSession, decisiveBonus } from '../src';

const bless = 'content.core-srd521.status.bless.name';
const aura = 'content.core-srd521.feature.auraOfProtection.name';
const base = createSession({ checkpoint: 'combat', autoAi: false });
const state = base.debug.state();
base.dispose();

function roll(patch: Partial<RollBreakdown> = {}): RollBreakdown {
  return {
    id: 'hit',
    who: 'pim',
    kind: 'attack',
    mode: 'normal',
    d20: [14],
    kept: 14,
    total: 16,
    mods: [{ label: bless, value: 2, dice: '1d4' }],
    target: { kind: 'AC', value: 16 },
    outcome: 'success',
    ...patch,
  };
}

describe('decisive support', () => {
  it('proves 14 + 2 vs 16 without touching the event or RNG; 17 + 2 was already enough', () => {
    const original = roll();
    const before = JSON.stringify([original, state]);
    expect(decisiveBonus(state, original)).toEqual({
      withoutTotal: 14,
      withTotal: 16,
      target: 16,
      mods: [{ label: { key: bless }, value: 2, dice: '1d4' }],
    });
    expect(JSON.stringify([original, state])).toBe(before);
    expect(decisiveBonus(state, roll({ d20: [17], kept: 17, total: 19 }))).toBeUndefined();
  });

  it('skips natural 20, automatic, critical, failed or unknown results and non-support labels', () => {
    for (const patch of [
      { kind: 'save', d20: [20], kept: 20, total: 22, target: { kind: 'DC', value: 22 } },
      { auto: 'success' },
      { outcome: 'critSuccess' },
      { outcome: 'failure' },
      { target: undefined },
      { kind: 'check' },
      { critMin: 14 },
    ] satisfies Partial<RollBreakdown>[])
      expect(decisiveBonus(state, roll(patch))).toBeUndefined();
    for (const label of ['rules.roll.reaction', 'rules.roll.proficiency', 'other.status.bless.name', { text: bless }])
      expect(decisiveBonus(state, roll({ mods: [{ label, value: 2 }] }))).toBeUndefined();
  });

  it('removes by index, not label, and reports only individually necessary bonuses', () => {
    const mods = [
      { label: bless, value: 2 },
      { label: bless, value: 2 },
    ];
    expect(decisiveBonus(state, roll({ mods, total: 18 }))).toBeUndefined();
    const save = roll({
      kind: 'save',
      target: { kind: 'DC', value: 18 },
      total: 18,
      mods: [
        { label: bless, value: 2 },
        { label: aura, value: 2 },
      ],
    });
    expect(decisiveBonus(state, save)).toEqual({
      withoutTotal: 14,
      withTotal: 18,
      target: 18,
      allNeeded: true,
      mods: [
        { label: { key: bless }, value: 2 },
        { label: { key: aura }, value: 2 },
      ],
    });
  });

  it('uses only final, presented roll revisions and limits the ending to three highlights', () => {
    const events: GameEvent[] = [
      roll(),
      roll({ outcome: 'failure', target: { kind: 'AC', value: 21 } }),
      ...['second', 'third', 'fourth', 'fifth'].map((id) => roll({ id })),
    ].map((r, i) => ({ t: 'roll', roll: r, seq: i + 1 }));
    const s = createSession({
      saveState: { ...state, mode: 'ended', seq: events.length },
      initialEvents: events,
      autoAi: false,
    });
    try {
      const before = JSON.stringify(s.debug.events());
      expect(
        s.vm
          .combatLog()
          .filter((l) => l.decisiveBonus)
          .map((l) => l.roll?.id),
      ).toEqual(['second', 'third', 'fourth', 'fifth']);
      expect(s.vm.endScreen()?.decisiveHighlights?.map((h) => h.rollId)).toEqual(['second', 'third', 'fourth']);
      expect(JSON.stringify(s.debug.events())).toBe(before);
    } finally {
      s.dispose();
    }
    const pending = createSession({
      saveState: {
        ...state,
        pendingReaction: {
          id: 'window',
          who: 'pim',
          reaction: 'shield',
          window: 'afterRoll',
          trigger: { roll: roll() },
        },
      },
      initialEvents: [{ t: 'roll', seq: state.seq, roll: roll() }],
      autoAi: false,
    });
    expect(pending.vm.combatLog()[0]?.decisiveBonus).toBeUndefined();
    pending.dispose();
  });
});
