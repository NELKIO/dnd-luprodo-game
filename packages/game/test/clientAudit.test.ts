import type { GameEvent, GameState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { createLivePositions, createSession } from '../src';

const base = createSession({ checkpoint: 'combat', autoAi: false });
base.dispose();

describe('combat movement clock', () => {
  it.each(['combat', 'exploration'] as const)('retimes player and AI continuously in %s', (mode) => {
    const state: GameState = { ...base.getState(), mode };
    let now = 0;
    const live = createLivePositions({ getState: () => state, clock: () => now, map: base.map, onZone: () => {} });
    const events: GameEvent[] = ['pim', 'bandit1'].map((actor, i) => ({
      t: 'moved',
      actor,
      seq: i + 1,
      cost: 18,
      kind: 'walk',
      path: [
        { x: 0, y: 0, z: 0 },
        { x: 18, y: 0, z: 0 },
      ],
    }));
    live.setNpcSpeed(1.5);
    live.add(events);
    live.begin(events);
    now = 1000;
    const distance = mode === 'combat' ? 6.75 : 4.5;
    expect(live.get('pim')?.pos.x).toBeCloseTo(distance);
    live.setNpcSpeed(2);
    for (const id of ['pim', 'bandit1']) {
      expect(live.get(id)?.pos.x).toBeCloseTo(distance);
      expect(live.remainingMs?.(id)).toBeCloseTo(mode === 'combat' ? 1250 : 3000);
    }
    now += 500;
    expect(live.get('pim')?.pos.x).toBeCloseTo(mode === 'combat' ? 11.25 : 6.75);
    live.setNpcSpeed(1);
    const remaining = mode === 'combat' ? 1500 : 2500;
    expect(live.remainingMs?.('pim')).toBeCloseTo(remaining);
    now += remaining - 1;
    expect(live.isMoving('pim')).toBe(true);
    now++;
    live.tick();
    expect(live.isMoving()).toBe(false);
    expect(live.remainingMs?.('pim')).toBe(0);
  });
});

it('sums rounds across encounters and counts only enemies, flagging incomplete history on load', () => {
  const events: GameEvent[] = [
    { seq: 1, t: 'combatStarted', order: [] },
    { seq: 2, t: 'roundStarted', round: 2 },
    { seq: 3, t: 'roundStarted', round: 3 },
    { seq: 4, t: 'life', state: 'dead', who: 'bandit1' },
    { seq: 5, t: 'combatEnded', result: 'victory' },
    { seq: 6, t: 'combatStarted', order: [] },
    { seq: 7, t: 'roundStarted', round: 2 },
    { seq: 8, t: 'life', state: 'dead', who: 'bandit2' },
    { seq: 9, t: 'life', state: 'dead', who: 'lissa' },
    { seq: 10, t: 'combatEnded', result: 'victory' },
    { seq: 11, t: 'sceneEnded', outcome: 'victory' },
  ];
  const state: GameState = { ...structuredClone(base.getState()), mode: 'ended', seq: events.length };
  delete state.combat;
  const { bandit2, lissa } = state.entities;
  if (!bandit2 || !lissa) throw Error('missing NPC');
  bandit2.faction = 'party';
  lissa.faction = 'neutral';
  const s = createSession({ saveState: state, initialEvents: events, autoAi: false });
  const end = s.vm.endScreen();
  expect(end?.partialStatsAfterLoad).toBeUndefined();
  expect(end?.stats).toContainEqual({ label: { key: 'ui.end.stat.rounds' }, value: 5 });
  expect(end?.stats).toContainEqual({ label: { key: 'ui.end.stat.enemiesDefeated' }, value: 1 });
  s.debug.load(state);
  expect(s.vm.endScreen()?.partialStatsAfterLoad).toBe(true);
  s.debug.jump('end');
  expect(s.vm.endScreen()?.partialStatsAfterLoad).toBeUndefined();
  s.dispose();
  const partial = createSession({ saveState: state, initialEvents: events.slice(5), autoAi: false });
  expect(partial.vm.endScreen()?.partialStatsAfterLoad).toBe(true);
  expect(partial.vm.endScreen()?.stats).toContainEqual({ label: { key: 'ui.end.stat.rounds' }, value: 2 });
  partial.dispose();
});
