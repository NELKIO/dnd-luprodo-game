/**
 * Исполнение эффектов внутри конвейера: эффекты A2 (`executeEffects`) с обработчиками конвейера (`attack`,
 * `useAction`, `adjustRoll`) и разбор новых событий (`afterEvents`): вход в поверхности при принудительном
 * перемещении, поджог от урона огнём, сроки поверхностей, окончание статусов `endsOn statusApplied`, атаки по
 * возможности на прыжке (`move` с `provokes`).
 */

import { afterEvents } from '../combat/hazards';
import type { EffectContext } from '../effects/context';
import { executeEffects } from '../effects/execute';
import type { Effect } from '../types/content';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import type { HookExtra, Session } from './session';

/** Контекст эффекта с картой и обработчиками сессии. */
export function withSession(session: Session, ctx: EffectContext, extra?: HookExtra): EffectContext {
  return {
    ...ctx,
    ...(session.map ? { map: session.map } : {}),
    hooks: ctx.hooks ?? session.hooks(extra),
  };
}

/** Исполняет эффекты и разбирает их события. МУТИРУЕТ `draft`. */
export function runEffects(
  draft: GameState,
  session: Session,
  effects: readonly Effect[] | undefined,
  ctx: EffectContext,
  out: GameEvent[],
  extra?: HookExtra,
): void {
  if (!effects || effects.length === 0) return;
  const from = out.length;
  const provoking = effects.some((e) => e.e === 'move' && e.provokes === true);
  executeEffects(draft, effects, withSession(session, ctx, extra), session.content, out);
  afterEvents(draft, session, from, out.length, out, { provoking });
}
