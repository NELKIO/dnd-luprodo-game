import { describe, expect, it } from 'vitest';
import { createSession } from '../src';

const destination = { point: { x: 16.25, y: 0, z: 12.25 } };

describe('touch targeting', () => {
  it('previews without sending commands, retargets, and commits the reviewed point only once', () => {
    const s = createSession({ checkpoint: 'start', seed: '42', autoAi: false });
    try {
      const seq = s.getState().seq;
      s.input.tap?.({ point: { x: 20.25, y: 0, z: 8.25 } });
      s.input.tap?.(destination);
      expect(s.input.snapshot().touchPreview).toBe(true);
      expect(s.vm.hoverInfo()?.path?.cost).toBeGreaterThan(0);
      expect(s.getState().seq).toBe(seq);
      s.input.tap?.({ point: { ...destination.point, x: 16.3 } });
      const committed = s.getState().seq;
      expect(committed).toBeGreaterThan(seq);
      expect(s.input.snapshot().touchPreview).toBeFalsy();
      expect(s.input.hover).toBeUndefined();
      s.input.confirmTap?.();
      expect(s.getState().seq).toBe(committed);
    } finally {
      s.dispose();
    }
  });

  it('focus on the previewed portrait preserves the held tap until confirmation or retarget', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const actor = s.input.actor;
      expect.assert(actor);
      const seq = s.getState().seq;
      const pick = { entity: actor, point: s.getState().entities[actor]?.pos };
      s.input.beginAction({ action: 'dash' });
      s.input.tap?.(pick);
      s.input.focus?.(actor);
      expect(s.input.snapshot().touchPreview).toBe(true);
      expect(s.input.hover).toEqual(pick);
      expect(s.getState().seq).toBe(seq);
      const ally = s.getState().party.members.find((id) => id !== actor);
      expect.assert(ally);
      s.input.focus?.(ally);
      expect(s.input.snapshot().touchPreview).toBeFalsy();
    } finally {
      s.dispose();
    }
  });

  it('never applies a cancelled or stale tap to another action, or confirms a mouse hover', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const seq = s.getState().seq;
      s.input.tap?.(destination);
      s.input.clearHover?.();
      s.input.confirmTap?.();
      s.input.tap?.(destination);
      s.input.beginAction({ action: 'dash' });
      expect(s.input.mode.kind).toBe('targeting');
      expect(s.input.snapshot().touchPreview).toBeFalsy();
      s.input.pointerMove(destination);
      s.input.confirmTap?.();
      expect(s.getState().seq).toBe(seq);
    } finally {
      s.dispose();
    }
  });
});
