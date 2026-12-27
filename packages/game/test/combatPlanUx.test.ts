import { applyStatus, type ContentBundle, type GameState, type MapDef, type Vec3 } from '@luprodo/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSession, type GameSession } from '../src';

const base = createSession({ checkpoint: 'combat', autoAi: false });
base.dispose();
const pos = (x: number, z: number): Vec3 => ({ x, y: 0, z });
const sessions: GameSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose?.();
  vi.useRealTimers();
});

function setup(actor = 'pim') {
  const state: GameState = structuredClone(base.getState());
  const hero = state.entities[actor];
  const { bandit1, bandit2 } = state.entities;
  const combat = state.combat;
  const dodging = base.content.statuses.dodging;
  if (!hero || !bandit1 || !bandit2 || !combat || !dodging) throw Error('missing fixture');
  state.entities = { [actor]: hero, bandit1, bandit2 };
  state.party = { members: [actor], leader: actor, groups: [[actor]] };
  combat.order = combat.order.filter((o) => state.entities[o.entityId]);
  combat.index = combat.order.findIndex((o) => o.entityId === actor);
  Object.assign(combat.turn, { actorId: actor, movementLeft: 9, actionUsed: 0, bonusUsed: false, reactionUsed: {} });
  for (const c of [hero, bandit1, bandit2]) c.statuses = [];
  hero.pos = pos(4.25, 8.25);
  bandit1.pos = pos(43.25, 8.25);
  bandit2.pos = pos(38.25, 9.25);
  const map: MapDef = {
    id: state.mapId,
    name: 'arena',
    size: { w: 50, d: 22 },
    cell: 0.5,
    brushes: [],
    props: [],
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day' },
  };
  const content: ContentBundle = {
    ...base.content,
    maps: { ...base.content.maps, [state.mapId]: map },
    statuses: {
      ...base.content.statuses,
      immune: {
        ...dodging,
        id: 'immune',
        modifiers: [{ m: 'resistance', types: ['fire', 'force'], level: 'immune' }],
        endsOn: undefined,
      },
    },
  };
  const open = () => {
    const s = createSession({ saveState: state, content, autoAi: false });
    sessions.push(s);
    return s;
  };
  return { state, content, hero, bandit1, bandit2, map, open };
}

describe('planning an action', () => {
  it('plans one cast point, spends nothing on the first pick or Escape and only walks on confirmation', () => {
    const { open } = setup();
    const s = open();
    const initial = structuredClone(s.getState());
    const pick = () => {
      s.input.beginAction({ action: 'magicMissile' });
      s.input.pointerDown({ entity: 'bandit1' }, 'left');
    };
    pick();
    expect(s.input.mode).toMatchObject({ kind: 'targeting', picked: ['bandit1'], castFrom: expect.anything() });
    expect(s.input.snapshot().canConfirm).toBe(true);
    expect(s.getState()).toEqual(initial);
    s.input.key('Escape');
    expect(s.getState()).toEqual(initial);
    expect(s.debug.events()).toEqual([]);
    pick();
    s.input.pointerDown({ entity: 'bandit2' }, 'left');
    expect(s.getState()).toEqual(initial);
    expect(s.input.confirmTargeting?.()).toBe(true);
    expect(s.debug.events().filter((e) => e.t === 'moved')).toHaveLength(1);
    expect(s.debug.events().find((e) => e.t === 'actionDeclared')).toMatchObject({
      targets: { entities: ['bandit1', 'bandit2', 'bandit2'] },
    });
    expect(s.getState().combat?.turn.movementLeft).toBeLessThan(9);
  });
  it('refuses a second approach from a different cast point and releases the plan on undo', () => {
    const { open, bandit2 } = setup();
    bandit2.pos = pos(48.25, 8.25);
    const s = open();
    s.input.beginAction({ action: 'magicMissile' });
    s.input.pointerDown({ entity: 'bandit1' }, 'left');
    s.input.pointerDown({ entity: 'bandit2' }, 'left');
    expect(s.input.mode).toMatchObject({ picked: ['bandit1'] });
    expect(s.vm.hoverInfo()?.valid).toBe(false);
    s.input.pointerDown({}, 'right');
    expect(s.input.mode).toMatchObject({ picked: [] });
    expect(s.input.mode).not.toHaveProperty('castFrom', expect.anything());
    expect(s.debug.events()).toEqual([]);
  });
  it('tracks the first point inside vision on a single edge with both endpoints outside', () => {
    const { open, bandit1 } = setup();
    bandit1.pos = pos(8.25, 6.25);
    bandit1.facing = 0;
    const s = open();
    s.input.setVisionOverlay?.(true);
    s.input.pointerMove({ point: pos(12.25, 8.25) });
    expect(s.input.overlay.path?.points).toHaveLength(2);
    expect(s.input.overlay.visionCones?.find((c) => c.entityId === bandit1.id)?.alert).toBe(true);
    const first = s.vm.hoverInfo()?.warnings.find((w) => w.kind === 'visionRisk')?.at?.[0];
    expect(first?.x).toBeGreaterThan(4.25);
    expect(first?.x).toBeLessThan(8.25);
    expect(s.input.overlay.markers).toContainEqual({ at: first, kind: 'invalid' });
  });
  it('forecasts the actual victims and aggregates assigned missiles per defense, independent of order', () => {
    const { open, bandit1, bandit2, content, state } = setup();
    bandit1.pos = pos(7.25, 7.25);
    bandit2.pos = pos(7.25, 9.25);
    bandit2.abilities.dex = 22;
    applyStatus(state, bandit1.id, 'immune', { sourceId: bandit1.id }, content, []);
    const s = open();
    s.input.beginAction({ action: 'burningHands' });
    s.input.pointerMove({ point: pos(8.25, 8.25) });
    const area = s.vm.hoverInfo()?.forecast;
    expect(area?.rows).toHaveLength(2);
    const one = area?.rows.find((r) => r.id === 'bandit1');
    const two = area?.rows.find((r) => r.id === 'bandit2');
    expect(one?.chance).not.toEqual(two?.chance);
    expect(one?.expected).toBe(0);
    expect(two?.expected).toBeGreaterThan(0);
    expect(area?.total).toBe(two?.expected);
    for (const [a, b, c] of [
      ['bandit1', 'bandit2', 'bandit2'],
      ['bandit2', 'bandit2', 'bandit1'],
    ] as const) {
      s.input.cancel();
      s.input.beginAction({ action: 'magicMissile' });
      s.input.pointerDown({ entity: a }, 'left');
      s.input.pointerDown({ entity: b }, 'left');
      s.input.pointerMove({ entity: c });
      const volley = s.vm.hoverInfo()?.forecast;
      expect(volley?.rows.find((r) => r.id === 'bandit1')).toMatchObject({ count: 1, expected: 0 });
      expect(volley?.rows.find((r) => r.id === 'bandit2')).toMatchObject({ count: 2, expected: 7 });
      expect(volley?.total).toBe(7);
      expect(s.vm.hoverInfo()?.expectedDamage?.expected).toBe(7);
    }
  });
  it('keeps chalk outside the game state, preserving targeting and masking hidden bell control', () => {
    const { open, state } = setup();
    Object.assign(state.flags, {
      'bell.active': true,
      'bell.controller': 'hidden',
      'bell.centerX': 12,
      'bell.centerZ': 9,
      'bell.radius': 3,
    });
    const s = open();
    s.input.beginAction({ action: 'magicMissile' });
    s.input.pointerDown({ entity: 'bandit1' }, 'left');
    const before = structuredClone(s.input.snapshot());
    const untouched = structuredClone(s.getState());
    expect(before.overlay.bellZone).toEqual({ center: pos(12, 9), radius: 3, controller: 'unknown' });
    const marks = [{ kind: 'push' as const, from: pos(4, 6), to: pos(6, 7), initial: 'A' }];
    s.input.setChalkMarks?.(marks);
    expect(s.input.snapshot().overlay.chalkMarks).toEqual(marks);
    s.input.setChalkMarks?.([]);
    expect(s.input.snapshot()).toEqual(before);
    expect(s.getState()).toEqual(untouched);
  });
  it('shortens only AI presentation, keeping packet order, HP, log and the human turn intact', async () => {
    vi.useFakeTimers();
    const { open, bandit1, bandit2 } = setup('kairen');
    bandit1.pos = pos(8.25, 8.25);
    bandit2.pos = pos(16.25, 8.25);
    const play = async (quick: boolean) => {
      const s = open();
      s.input.endTurn();
      const bot = s.getState().combat?.turn.actorId;
      expect.assert(bot);
      expect(s.getState().entities[bot]?.controller).toBe('ai');
      const seq = s.getState().seq;
      const finished: number[] = [];
      s.presentation.subscribe((p) => {
        if (p.phase === 'done' || p.phase === 'timeout') finished.push(p.presentedSeq);
      });
      s.presentation.attach({ present: () => new Promise((resolve) => setTimeout(resolve, 900)) });
      if (quick) s.presentation.fastForwardToDecision?.();
      expect(s.send({ t: 'endTurn', actor: bot }).ok).toBe(true);
      const end = s.getState().seq;
      expect(end).toBeGreaterThan(seq);
      await vi.advanceTimersByTimeAsync(250);
      expect(s.presentation.presentedSeq).toBe(quick ? end : seq);
      await vi.advanceTimersByTimeAsync(700);
      for (let i = 0; i < 2; i++) {
        const actor = s.getState().combat?.turn.actorId;
        if (!actor || actor === 'kairen') break;
        expect(s.send({ t: 'endTurn', actor }).ok).toBe(true);
        if (s.getState().combat?.turn.actorId === 'kairen') {
          expect(s.presentation.fastForwarding).toBe(false);
          await vi.advanceTimersByTimeAsync(250);
          expect(s.presentation.isIdle()).toBe(false);
        }
        await vi.advanceTimersByTimeAsync(1000);
      }
      expect(s.getState().combat?.turn.actorId).toBe('kairen');
      expect(s.presentation.presentedSeq).toBe(s.getState().seq);
      return { events: s.debug.events(), hp: s.getState().entities.kairen?.hp, finished };
    };
    expect(await play(true)).toEqual(await play(false));
  });
  it('retains the melee strike through a real OA prompt; no attack until the second decision', () => {
    const { open, bandit1, bandit2 } = setup('kairen');
    bandit1.pos = pos(11.25, 8.25);
    bandit2.pos = pos(2.25, 8.25);
    bandit2.controller = 'p2';
    bandit2.reactions = ['opportunityAttack'];
    bandit2.reactionPolicy.opportunityAttack = 'ask';
    const s = open();
    s.input.beginAction({ action: 'meleeAttack' });
    s.input.pointerDown({ entity: bandit1.id }, 'left');
    const prompt = s.getState().pendingReaction;
    expect.assert(prompt);
    expect(s.input.snapshot().continuation).toBeUndefined();
    expect(s.send({ t: 'reaction', promptId: prompt.id, accept: false }).ok).toBe(true);
    expect(s.input.snapshot().continuation?.action).toBeDefined();
    expect(s.input.snapshot().continuation?.reason).toBeUndefined();
    expect(s.debug.events().some((e) => e.t === 'actionDeclared')).toBe(false);
    s.input.continueStrike?.();
    s.input.continueStrike?.();
    expect(s.debug.events().filter((e) => e.t === 'actionDeclared' && e.actor === 'kairen')).toHaveLength(1);
  });
});
