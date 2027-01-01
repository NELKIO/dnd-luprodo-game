import { createSession } from '@luprodo/game';
import { describe, expect, it, vi } from 'vitest';
import { syncAnchorNode } from '../src/slots/FloatingText';
import { hoverDefense } from '../src/slots/HoverPreview';
import { type FrameScheduler, SessionTicker } from '../src/store';

function scheduler() {
  const pending = new Map<number, () => void>();
  let id = 0;
  const frames: FrameScheduler = {
    request(fn) {
      pending.set(++id, fn);
      return id;
    },
    cancel(id) {
      pending.delete(id);
    },
  };
  return {
    frames,
    pending,
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const fn of callbacks) fn();
    },
  };
}

describe('frame and HUD isolation', () => {
  it('coalesces world input without waking control or combat-log readers', () => {
    const session = createSession({ checkpoint: 'combat', autoAi: false });
    const { frames, pending, flush } = scheduler();
    const ticker = new SessionTicker(session, frames);
    const log = vi.spyOn(session.vm, 'combatLog');
    const bar = vi.spyOn(session.vm, 'hotbar');
    const actor = session.input.actor;
    if (!actor) throw Error('missing player turn');
    const hover = vi.fn(() => ticker.vm.hoverInfo());
    const hud = vi.fn(() => ticker.vm.hotbar(actor));
    const state = vi.fn(() => ticker.vm.combatLog());
    const off = [ticker.subscribe(hover), ticker.subscribeHud(hud), ticker.subscribeState(state)];
    try {
      const lines = ticker.vm.combatLog();
      const actions = ticker.vm.hotbar(actor);
      for (let frame = 0; frame < 20; frame++) {
        session.input.pointerMove({ entity: 'bandit1' });
        session.input.pointerMove({ entity: 'bandit2' });
        expect(pending.size).toBe(1);
        flush();
        expect(ticker.vm.hotbar(actor)).toBe(actions);
        expect(ticker.vm.combatLog()).toBe(lines);
      }
      expect(hover).toHaveBeenCalledTimes(20);
      expect(hud).not.toHaveBeenCalled();
      expect(state).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledOnce();
      expect(bar).toHaveBeenCalledOnce();
      session.input.beginMove();
      session.input.pointerMove({ entity: 'bandit1' });
      flush();
      expect(hud).toHaveBeenCalledOnce();
      expect(state).not.toHaveBeenCalled();
      session.input.cancel();
      expect(pending.size).toBe(1);
      session.debug.jump('combat');
      expect(pending.size).toBe(0);
      expect(state).toHaveBeenCalled();
      expect(ticker.vm.combatLog()).not.toBe(lines);
    } finally {
      for (const detach of off) detach();
      session.dispose();
    }
  });

  it('does not queue hover-only frames for a HUD subscriber and cancels outstanding frames on detach', () => {
    const session = createSession({ checkpoint: 'combat', autoAi: false });
    const { frames, pending, flush } = scheduler();
    const ticker = new SessionTicker(session, frames);
    const notify = vi.fn();
    try {
      for (let i = 0; i < 10; i++) {
        const off = ticker.subscribeHud(notify);
        session.input.pointerMove({ entity: 'bandit1' });
        expect(pending.size).toBe(0);
        session.input.inspect?.(i % 2 ? 'bandit1' : 'bandit2');
        expect(pending.size).toBe(1);
        off();
        expect(pending.size).toBe(0);
      }
      flush();
      expect(notify).not.toHaveBeenCalled();
    } finally {
      session.dispose();
    }
  });

  it('reads target defenses without constructing a character sheet', () => {
    const session = createSession({ checkpoint: 'combat', autoAi: false });
    const sheet = vi.spyOn(session.vm, 'characterSheet');
    try {
      const target = Object.values(session.getState().entities)[0];
      expect.assert(target);
      target.features.push('undeadNature', 'infernalLegacy');
      const defenses = vi.spyOn(session.vm, 'defenses');
      const ticker = new SessionTicker(session);
      expect(hoverDefense(ticker.vm, target.id, 'poison')).toBe('immune');
      expect(hoverDefense(ticker.vm, target.id, 'bludgeoning')).toBe('vulnerable');
      expect(hoverDefense(ticker.vm, target.id, 'fire')).toBe('resist');
      expect(defenses).toHaveBeenCalledOnce();
      expect(hoverDefense(ticker.vm, 'absent', 'cold')).toBeUndefined();
      expect(sheet).not.toHaveBeenCalled();
    } finally {
      session.dispose();
    }
  });

  it('writes a compositor transform only when the projected half-pixel changes', () => {
    const writes: string[] = [];
    const style = new Proxy(
      {},
      {
        set(_, key, value) {
          writes.push(`${String(key)}:${value}`);
          return true;
        },
      },
    );
    const node = { el: { style } as HTMLElement, entity: 'scout', yOff: 1, translate3d: true };
    const screen = { x: 100, y: 80, visible: true };
    syncAnchorNode(node, screen, 2);
    for (let i = 0; i < 500; i++) syncAnchorNode(node, { ...screen, x: 100 + i / 2000 }, 2);
    expect(writes).toEqual(['transform:translate3d(50px, 40px, 0)', 'visibility:visible']);
    syncAnchorNode(node, { ...screen, x: 101 }, 2);
    syncAnchorNode(node, null, 2);
    syncAnchorNode(node, null, 2);
    expect(writes.slice(2)).toEqual(['transform:translate3d(50.5px, 40px, 0)', 'visibility:hidden']);
  });
});
