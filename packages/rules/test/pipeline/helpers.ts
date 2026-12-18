import type { CompiledMap, ContentBundle, GameEvent, GameState, TargetSpec } from '../../src';
import { resolveAction, validateAction } from '../../src';

export interface Act {
  actor: string;
  action: string;
  targets?: TargetSpec;
  slotLevel?: number;
  variant?: string;
  itemId?: string;
}

/** Проверяет и разыгрывает действие; возвращает события. Отказ проверки — исключение с кодами причин. */
export function act(state: GameState, content: ContentBundle, a: Act, map?: CompiledMap): GameEvent[] {
  const targets = a.targets ?? {};
  const opts = {
    ...(a.slotLevel !== undefined ? { slotLevel: a.slotLevel } : {}),
    ...(a.variant !== undefined ? { variant: a.variant } : {}),
    ...(a.itemId !== undefined ? { itemId: a.itemId } : {}),
  };
  const v = validateAction(state, a.actor, a.action, targets, opts, content, map);
  if (!v.ok) throw new Error(`invalid: ${v.reasons.map((r) => r.code).join(',')}`);
  const out: GameEvent[] = [];
  resolveAction(state, { t: 'useAction', actor: a.actor, action: a.action, targets, ...opts }, content, map, out);
  return out;
}

/** Коды причин отказа. */
export function reasons(state: GameState, content: ContentBundle, a: Act, map?: CompiledMap): string[] {
  const opts = {
    ...(a.slotLevel !== undefined ? { slotLevel: a.slotLevel } : {}),
    ...(a.variant !== undefined ? { variant: a.variant } : {}),
  };
  return validateAction(state, a.actor, a.action, a.targets ?? {}, opts, content, map).reasons.map((r) => r.code);
}
