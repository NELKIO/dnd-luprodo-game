/**
 * Запись события (контракты §4): `seq` — следующий номер в `draft.seq`. МУТИРУЕТ `draft.seq`.
 */
import type { GameEvent, GameEventBody } from '../types/events';
import type { GameState } from '../types/state';

export function emit(draft: GameState, out: GameEvent[], body: GameEventBody): GameEvent {
  draft.seq += 1;
  const event = { seq: draft.seq, ...body } as GameEvent;
  out.push(event);
  return event;
}
