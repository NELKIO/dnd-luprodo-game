import { expect, it, vi } from 'vitest';
import { previewDrag } from './CharacterPreviewCanvas';

it.each(['onPointerUp', 'onPointerCancel', 'onLostPointerCapture'] as const)(
  'ends the preview drag on %s, without waiting for any other event',
  (event) => {
    const rotate = vi.fn();
    const drag = previewDrag(rotate);
    const currentTarget = { setPointerCapture: vi.fn() };
    drag.onPointerDown({ pointerId: 1, clientX: 10, currentTarget });
    expect(currentTarget.setPointerCapture).toHaveBeenCalledWith(1);
    drag.onPointerMove({ pointerId: 2, clientX: 50 });
    drag[event]({ pointerId: 2 });
    drag.onPointerMove({ pointerId: 1, clientX: 20 });
    expect(rotate).toHaveBeenCalledWith(0.12);
    drag[event]({ pointerId: 1 });
    drag.onPointerMove({ pointerId: 1, clientX: 30 });
    expect(rotate).toHaveBeenCalledTimes(1);
    drag.onPointerDown({ pointerId: 2, clientX: 40, currentTarget });
    drag.onPointerMove({ pointerId: 2, clientX: 30 });
    expect(rotate).toHaveBeenLastCalledWith(-0.12);
  },
);
