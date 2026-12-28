/**
 * `resource`: изменение ресурса (по умолчанию у `self`) в пределах 0..max; `level` — ячейка этого круга
 * (`byLevel[level − 1]` и общий `current` меняются вместе). Нет ресурса — ничего. Событие — с фактическим `delta`.
 *
 * (A4) Встроенные ресурсы хода без `ResourceDef` (у существа нет записи в `resources`), только в бою:
 * - `'action'` — `+n` даёт ещё `n` действий в текущем ходу (Action Surge): `turn.actionUsed −= n` (может стать
 *   отрицательным — действие получено до основного); только в свой ход;
 * - `'reaction'` — `−1` тратит реакцию (`turn.reactionUsed`), `+1` возвращает.
 */

import { emit } from '../../events/emit';
import { evaluateValue } from '../../math/values';
import { requireCreature } from '../../queries/creature';
import type { ContentBundle, Effect } from '../../types/content';
import type { EntityId } from '../../types/core';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf, valueContext } from '../context';

export function resourceEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'resource' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const who = subjectOf(ctx, effect.who, 'self');
  const r = requireCreature(draft, who).resources[effect.res];
  if (!r) {
    if (effect.res === 'action' || effect.res === 'reaction') turnResource(draft, effect, who, ctx, content, out);
    return;
  }
  const want = evaluateValue(effect.delta, valueContext(draft, content, ctx), draft.rng);
  let delta = Math.min(r.max - r.current, Math.max(-r.current, want));
  let resolvedLevel: number | undefined;
  if (effect.level === 'belowSlot') {
    const capLvl = Math.min(5, (ctx.slotLevel ?? 2) - 1);
    const maxArr = r.byLevelMax ?? [];
    for (let lvl = Math.min(capLvl, maxArr.length); lvl >= 1; lvl--) {
      const cur = r.byLevel?.[lvl - 1] ?? 0;
      const max = maxArr[lvl - 1] ?? 0;
      if (want > 0 ? cur < max : cur > 0) {
        resolvedLevel = lvl;
        break;
      }
    }
    if (resolvedLevel === undefined) return;
  } else {
    resolvedLevel = effect.level;
  }
  const i = resolvedLevel !== undefined ? resolvedLevel - 1 : -1;
  if (i >= 0) {
    if (r.byLevelMax && i >= r.byLevelMax.length) return;
    const slots = r.byLevel ?? [];
    while (slots.length <= i) slots.push(0);
    if (
      (ctx.event?.action === 'createSlot' || ctx.event?.createsSlot) &&
      effect.res === 'spellSlot' &&
      r.byLevelMax &&
      want === 1
    ) {
      r.createdSlots ??= r.byLevelMax.map(() => 0);
      const created = r.createdSlots;
      created[i] = (created[i] ?? 0) + 1;
      r.byLevelMax[i] = (r.byLevelMax[i] ?? 0) + 1;
      r.max++;
      delta = 1;
    }
    const available = slots[i] ?? 0;
    delta = Math.max(-available, Math.min(delta, (r.byLevelMax?.[i] ?? r.max) - available));
    slots[i] = (slots[i] ?? 0) + delta;
    r.byLevel = slots;
  }
  if (delta === 0) return;
  r.current += delta;
  emit(draft, out, {
    t: 'resource',
    who,
    res: effect.res,
    delta,
    ...(resolvedLevel !== undefined ? { level: resolvedLevel } : {}),
  });
}

/** Встроенные ресурсы хода `'action'` и `'reaction'` (см. описание модуля). */
function turnResource(
  draft: GameState,
  effect: Extract<Effect, { e: 'resource' }>,
  who: EntityId,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const turn = draft.combat?.turn;
  if (!turn) return;
  const want = evaluateValue(effect.delta, valueContext(draft, content, ctx), draft.rng);
  let delta = 0;
  if (effect.res === 'action') {
    if (turn.actorId !== who || want === 0) return;
    if (ctx.event?.action === 'actionSurge' && want > 0) {
      turn.surgeActionsLeft = (turn.surgeActionsLeft ?? 0) + want;
    } else {
      turn.actionUsed -= want;
    }
    delta = want;
  } else if (want < 0 && !turn.reactionUsed[who]) {
    turn.reactionUsed = { ...turn.reactionUsed, [who]: true };
    delta = -1;
  } else if (want > 0 && turn.reactionUsed[who]) {
    const next = { ...turn.reactionUsed };
    delete next[who];
    turn.reactionUsed = next;
    delta = 1;
  }
  if (delta === 0) return;
  emit(draft, out, { t: 'resource', who, res: effect.res, delta });
}
