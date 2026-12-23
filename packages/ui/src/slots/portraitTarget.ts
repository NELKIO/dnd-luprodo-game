import type { InputController, PickResult } from '@luprodo/game';

/** Preview a portrait without selecting a turn actor. Once committed, the presentation
 * owns the shot; don't override it with an extra focus on the last picked portrait. */
export function targetPortrait(input: InputController, pick: PickResult, touch: boolean) {
  if (touch && input.tap) input.tap(pick);
  else input.pointerDown(pick, 'left');
  if (pick.entity && input.mode.kind === 'targeting' && (!touch || input.snapshot().touchPreview)) {
    input.focus?.(pick.entity);
  }
}
