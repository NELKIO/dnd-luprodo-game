import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildBattleScenario, createSession, fieldView } from '../src';
import type { InputImpl } from '../src/client/input';
import * as intent from '../src/client/intent';
import { rulesAdapter } from '../src/rulesAdapter';

afterEach(() => vi.restoreAllMocks());

const ground = (x: number) => ({ point: { x, y: 0, z: 8.25 } });

describe('client work per hover / state revision', () => {
  it('runs one analysis and one set of path probes for 200 moves, not per pixel or snapshot reader', () => {
    const s = createSession({ checkpoint: 'combat', autoAi: false });
    try {
      s.input.beginMove();
      const analyze = vi.spyOn(intent, 'analyze');
      const path = vi.spyOn(rulesAdapter, 'planPath');
      const notify = vi.fn();
      const off = s.input.subscribe(notify);
      s.input.pointerMove(ground(8.01));
      const first = s.input.snapshot();
      const probes = path.mock.calls.length;
      expect(probes).toBeGreaterThan(0);
      for (let i = 1; i < 200; i++) {
        s.input.pointerMove(ground(8.01 + i / 500));
        expect(s.input.snapshot()).toBe(first);
      }
      expect(analyze).toHaveBeenCalledOnce();
      expect(path).toHaveBeenCalledTimes(probes);
      expect(notify).toHaveBeenCalledOnce();
      (s.input as InputImpl).previewExact(ground(8.49));
      expect(s.input.snapshot().hover).toEqual(ground(8.49));
      expect(analyze).toHaveBeenCalledTimes(2);
      s.input.pointerMove(ground(8.48));
      expect(s.input.snapshot().hover).toEqual(ground(8.49));
      expect(analyze).toHaveBeenCalledTimes(2);
      s.input.pointerMove(ground(8.5));
      s.input.pointerMove({ ...ground(8.51), prop: 'column' });
      s.input.pointerMove({ ...ground(8.51), entity: 'bandit1' });
      s.input.pointerMove(ground(8.99));
      s.input.pointerMove(ground(8.25));
      s.input.pointerMove(ground(8.8));
      expect(analyze).toHaveBeenCalledTimes(5);
      s.input.cancel();
      s.input.pointerMove(ground(8.8));
      expect(analyze).toHaveBeenCalledTimes(7);
      off();
    } finally {
      s.dispose();
    }
  });

  it('keeps state VMs across hover, not across a reload with the same seq', () => {
    const s = createSession({ checkpoint: 'combat', autoAi: false });
    try {
      const actor = s.input.actor;
      if (!actor) throw Error('missing player turn');
      const read = () => [
        s.vm.party(),
        s.vm.portrait(actor),
        s.vm.hotbar(actor),
        s.vm.resources(actor),
        s.vm.initiative(),
        s.vm.combatLog(),
        s.vm.characterSheet(actor),
      ];
      const seq = s.getState().seq;
      const before = read();
      s.input.pointerMove({ entity: 'bandit1' });
      s.input.pointerMove(ground(9));
      for (const [i, value] of read().entries()) expect(value).toBe(before[i]);
      s.input.inspect?.('bandit1');
      expect(s.vm.initiative()).not.toBe(before[4]);
      expect(s.vm.combatLog()).toBe(before[5]);
      s.debug.jump('combat');
      expect(s.getState().seq).toBe(seq);
      for (const [i, value] of read().entries()) expect(value).not.toBe(before[i]);
    } finally {
      s.dispose();
    }
  });

  it('invalidates shown HP and the pending list when presentation drains without a state change', () => {
    const s = createSession({ checkpoint: 'combat', autoAi: false });
    try {
      const actor = s.input.actor;
      if (!actor) throw Error('missing actor');
      const before = s.vm.portrait(actor);
      const rev = s.getState();
      s.presentation.attach({ present: async () => {} });
      s.presentation.enqueue([{ seq: rev.seq + 1, t: 'healed', target: actor, amount: 1 }]);
      const pending = s.presentation.queued();
      expect(s.presentation.queued()).toBe(pending);
      expect(s.vm.portrait(actor)?.hp.shown).toBe((before?.hp.shown ?? 0) - 1);
      s.presentation.flush();
      expect(s.getState()).toBe(rev);
      expect(s.presentation.queued()).not.toBe(pending);
      expect(s.vm.portrait(actor)?.hp.shown).toBe(before?.hp.shown);
    } finally {
      s.dispose();
    }
  });

  it('reuses the shot search only for the same actor, state, action and target', () => {
    const base = createSession({ checkpoint: 'combat', autoAi: false });
    const state = structuredClone(base.getState());
    base.dispose();
    if (!state.combat) throw Error('missing combat');
    state.combat.index = state.combat.order.findIndex((e) => e.entityId === 'ilvera');
    Object.assign(state.combat.turn, { actorId: 'ilvera', movementLeft: 9, actionUsed: 0 });
    const s = createSession({ saveState: state, autoAi: false });
    try {
      s.input.beginAction({ action: 'rangedAttack' });
      const bar = s.vm.hotbar('ilvera');
      const compare = (entity: string) => {
        s.input.pointerMove({ entity });
        s.input.toggleShotAngles?.();
        const angles = s.vm.hoverInfo()?.shotAngles;
        expect(angles?.targetId).toBe(entity);
        s.input.toggleShotAngles?.();
        return angles;
      };
      const first = compare('bandit1');
      expect(compare('bandit1')).toBe(first);
      expect(compare('bandit2')).not.toBe(first);
      expect(s.vm.hotbar('ilvera')).toBe(bar);
      s.input.cancel();
      expect(s.vm.hotbar('ilvera')).not.toBe(bar);
    } finally {
      s.dispose();
    }
  });

  it('keeps the authoritative field forecast separate from candidate poses and invalidates on turn/seq', () => {
    const ctx = buildBattleScenario({
      arenaId: 'skyOrrery',
      mode: 'pve',
      preset: 'sakura',
      seed: 'perf',
      field: { weather: 'storm', lair: true },
      alpha: [{ slotId: 'scout', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'scout' } }],
      beta: [
        {
          slotId: 'boss',
          team: 'beta',
          controller: 'ai',
          source: { kind: 'template', templateId: 'stormTempestGiant' },
        },
      ],
    });
    const session = { ...ctx, getState: () => ctx.state };
    const first = fieldView(session);
    expect(first?.weather).toBe('storm');
    expect(fieldView(session, { id: 'scout', pos: ground(8).point })).not.toBe(first);
    expect(fieldView(session)).toBe(first);
    const turn = ctx.state.combat?.turn;
    if (!turn) throw Error('missing turn');
    turn.actorId = turn.actorId === 'scout' ? 'boss' : 'scout';
    const next = fieldView(session);
    expect(next).not.toBe(first);
    ctx.state.seq++;
    expect(fieldView(session)).not.toBe(next);
  });
});
