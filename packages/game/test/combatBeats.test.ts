import type { GameEvent } from '@luprodo/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalRolls, planBeats, splitActionGroup } from '../src/client/combatBeats';
import { createPresentationQueue } from '../src/client/presentation';
import { createMockContent } from '../src/mock/content';
import type { PresentationProgress } from '../src/types';

const declare = (seq: number, action = 'divineSmite', slotLevel?: number): GameEvent => ({
  t: 'actionDeclared',
  actor: 'a',
  targets: { entities: ['boss'] },
  seq,
  action,
  slotLevel,
});
const commit = (seq: number, action = 'divineSmite', level = 2): GameEvent => ({
  t: 'castCommitted',
  actor: 'a',
  seq,
  action,
  level,
  declaredSeq: seq - 1,
});
const damage = (seq: number, target = 'boss', hpLost = 8): Extract<GameEvent, { t: 'damage' }> => ({
  seq,
  t: 'damage',
  source: 'a',
  target,
  type: 'radiant',
  amount: 8,
  hpLost,
  parts: [],
  crit: false,
});
const roll = (seq: number): Extract<GameEvent, { t: 'roll' }> => ({
  seq,
  t: 'roll',
  roll: {
    id: 'r',
    kind: 'attack',
    who: 'a',
    against: 'boss',
    outcome: 'critSuccess',
    mode: 'normal',
    mods: [],
    kept: 20,
    d20: [20],
    total: 23,
  },
});
const dead: Extract<GameEvent, { t: 'life' }> = {
  seq: 8,
  t: 'life',
  who: 'boss',
  state: 'dead',
  finisher: { source: 'a', owner: true, damageSeq: 6 },
};
const defense: GameEvent = { seq: 4, t: 'reactionUsed', who: 'boss', reaction: 'shield' };

describe('one causal beat', () => {
  it('uses the final attack in its original position and never infers contact from a die', () => {
    const revision = roll(4);
    revision.roll.outcome = 'success';
    const hit = damage(3);
    expect(finalRolls([roll(2), hit, revision])).toEqual([revision, hit]);
    expect(planBeats([roll(2), { ...hit, crit: true }, revision])).toBeUndefined();
    expect(planBeats([roll(2)])).toBeUndefined();
    expect(planBeats([roll(2), damage(3, 'other')])).toBeUndefined();
    expect(planBeats([roll(2), hit])).toMatchObject({ profile: 'crit', priority: 100, anchorSeq: 3, target: 'boss' });
    for (const kind of ['initiative', 'save', 'check'] as const) {
      const test = roll(2);
      test.roll.kind = kind;
      expect(planBeats([test, hit])).toBeUndefined();
    }
  });
  it('does not join two declarations or a later hit after a movement boundary', () => {
    const group = [declare(1), commit(2), declare(3, 'sword'), damage(4)];
    expect(splitActionGroup(group, 0)).toBe(2);
    expect(planBeats(group)).toBeUndefined();
    expect(
      planBeats([roll(1), { seq: 2, t: 'moved', actor: 'a', kind: 'walk', path: [], cost: 0 }, damage(3)]),
    ).toBeUndefined();
    expect(planBeats([declare(1), damage(2)])).toBeUndefined();
    expect(planBeats([declare(1), commit(2)])).toBeUndefined();
    expect(planBeats([declare(1), commit(2), damage(3, 'other')])).toBeUndefined();
    expect(planBeats([declare(1), commit(2), damage(3)])).toMatchObject({
      profile: 'smite',
      priority: 115,
      anchorSeq: 3,
    });
  });
  it('high circle includes control, native spells, upgrades and committed continuations only', () => {
    const content = createMockContent();
    const spell = content.actions.burningHands?.spell;
    expect.assert(spell);
    spell.level = 8;
    expect(planBeats([declare(1, 'burningHands'), commit(2, 'burningHands', 8)], { content })).toMatchObject({
      profile: 'greatSpell',
      level: 8,
      anchorSeq: 2,
      priority: 110,
    });
    spell.level = 1;
    expect(
      planBeats([declare(1, 'burningHands', 5), commit(2, 'burningHands', 5), damage(3)], { content }),
    ).toMatchObject({ level: 5, anchorSeq: 3 });
    expect(planBeats([commit(9, 'burningHands', 6)], { content })).toMatchObject({ declaredSeq: 8, level: 6 });
    expect(planBeats([declare(1, 'burningHands', 8)], { content })).toBeUndefined();
    expect(planBeats([declare(1, 'burningHands', 8), commit(3, 'burningHands', 8)], { content })).toBeUndefined();
    expect(planBeats([commit(2, 'meteorSwarm', 9)])).toMatchObject({ profile: 'greatSpell', level: 9 });
    for (const level of [4, 10]) expect(planBeats([commit(2, 'spell', level)])).toBeUndefined();
  });
  it('key reaction beats a cast but an unanswered prompt never wins', () => {
    expect(planBeats([declare(1), commit(2), damage(3), defense])).toMatchObject({
      profile: 'reaction',
      priority: 120,
      anchorSeq: 4,
    });
    expect(planBeats([{ ...defense, reaction: 'opportunityAttack' }])).toBeUndefined();
    expect(planBeats([defense, { t: 'reactionPrompt', seq: 5 } as GameEvent])).toBeUndefined();
  });
  it('only a failed interruption followed by a confirmed release can finish the spell', () => {
    const decl = declare(1, 'sunburst', 8);
    const counter = { ...defense, seq: 2, reaction: 'counterspell' };
    const committed = { ...commit(3, 'sunburst', 8), declaredSeq: 1 };
    const hit = damage(6);
    expect(planBeats([decl, counter])?.profile).toBe('reaction');
    expect(planBeats([decl, counter, committed, hit, dead])).toMatchObject({ profile: 'bossFinish', anchorSeq: 6 });
    expect(planBeats([decl, committed, damage(4, 'minion'), hit])).toMatchObject({
      profile: 'greatSpell',
      anchorSeq: 4,
    });
    expect(planBeats([decl, committed, damage(4, 'minion'), hit, dead])).toMatchObject({
      profile: 'bossFinish',
      anchorSeq: 6,
    });
  });
  it('anchors on the exact component, with both accents and no live combat lookup', () => {
    const packet: GameEvent[] = [
      declare(1),
      commit(2),
      roll(3),
      defense,
      damage(5, 'minion'),
      damage(6),
      damage(7, 'boss', 0),
      dead,
      { seq: 9, t: 'combatEnded', result: 'victory' },
    ];
    expect(planBeats(packet)).toMatchObject({
      profile: 'bossFinish',
      priority: 130,
      anchorSeq: 6,
      crit: true,
      smite: true,
      target: 'boss',
      timing: { durationMs: 460 },
    });
    expect(planBeats([damage(6), dead])?.profile).toBe('bossFinish');
    for (const d of [
      damage(6, 'boss', 0),
      damage(6, 'other'),
      damage(5),
      { ...damage(6), source: 'b' },
      { ...damage(6), hpLost: undefined },
      { ...damage(6), source: undefined },
    ])
      expect(planBeats([d, dead])).toBeUndefined();
    for (const state of ['downed', 'stable', 'alive'] as const)
      expect(planBeats([damage(6), { ...dead, state }])).toBeUndefined();
    expect(planBeats([damage(6), { ...dead, finisher: undefined }])).toBeUndefined();
  });
});

describe('presentation provenance', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const trace = (queue: ReturnType<typeof createPresentationQueue>) => {
    const impacts: PresentationProgress[] = [];
    queue.subscribe((p) => {
      if (p.phase === 'impact') impacts.push(p);
    });
    return impacts;
  };
  it('headless, contact, drain and flush are distinct and only a live packet can report contact', async () => {
    const q = createPresentationQueue(0);
    const impacts = trace(q);
    q.enqueue([damage(1)]);
    q.attach({
      async present(events) {
        q.notifyImpact([damage(99)]);
        q.notifyImpact(events.slice(0, 1));
        q.notifyImpact(events.slice(0, 1));
      },
    });
    q.enqueue([damage(2), damage(3)]);
    await q.idle();
    q.enqueue([damage(4)]);
    q.flush();
    await Promise.resolve();
    expect(impacts.map((p) => [p.events[0]?.seq, p.impactOrigin, p.quick, p.generation])).toEqual([
      [1, 'headless', false, 0],
      [2, 'contact', false, 0],
      [3, 'drain', false, 0],
      [4, 'skip', false, 1],
    ]);
  });
  it('same-seq replay rejects old callbacks, settled promises and even a queued microtask', async () => {
    const q = createPresentationQueue(0);
    const impacts = trace(q);
    const releases: Array<() => void> = [];
    q.attach({
      present: (events) =>
        new Promise<void>((resolve) =>
          releases.push(() => {
            q.notifyImpact(events);
            resolve();
          }),
        ),
    });
    const batch = [damage(1)];
    q.enqueue(batch);
    q.reset(0);
    q.enqueue(batch);
    await Promise.resolve();
    expect(releases).toHaveLength(1);
    q.reset(0);
    q.enqueue(batch);
    await Promise.resolve();
    releases[0]?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(impacts).toEqual([]);
    expect(q.isIdle()).toBe(false);
    releases[1]?.();
    await q.idle();
    expect(impacts).toHaveLength(1);
    expect(impacts[0]).toMatchObject({ generation: 2, impactOrigin: 'contact' });
  });
  it('marks quick contacts and sends timeout before snap; does not extend the budget', async () => {
    vi.useFakeTimers();
    const snap = vi.fn();
    const q = createPresentationQueue(0, 4000, { allowed: () => true, snap, changed: vi.fn() });
    const impacts = trace(q);
    q.attach({
      present: (events) => {
        q.notifyImpact(events.slice(0, 1));
        return new Promise(() => {});
      },
    });
    q.fastForwardToDecision?.();
    q.enqueue([damage(1), damage(2)]);
    await vi.advanceTimersByTimeAsync(240);
    expect(impacts.map((p) => [p.impactOrigin, p.quick])).toEqual([
      ['contact', true],
      ['timeout', true],
    ]);
    expect(snap).toHaveBeenCalledOnce();
    expect(q.isIdle()).toBe(true);
  });
});
