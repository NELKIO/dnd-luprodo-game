/**
 * `save`: вложенный спасбросок (Topple): событие `roll`, затем `onFail` / `onSuccess`.
 * В ветках `ctx.event.outcome` = `'saveFailed' | 'saveSucceeded'`.
 */
import { activeStatusIds } from '../../conditions/predicates';
import { emit } from '../../events/emit';
import { evaluateDc } from '../../math/dc';
import { collectModifiers, isBanished } from '../../modifiers/collect';
import { templateOf } from '../../queries/creature';
import { d20Test } from '../../rolls/d20';
import { endStatusesOnEvent } from '../../statuses/tick';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';
import { executeEffects } from '../execute';

export function saveEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'save' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const who = subjectOf(ctx, effect.who, 'target');
  const target = draft.entities[who];
  if (!target || target.life.state === 'dead' || isBanished(draft, target, content)) return;
  const dc = evaluateDc(effect.dc, {
    state: draft,
    content,
    roles: ctx.roles,
    ...(ctx.attackAbility ? { attackAbility: ctx.attackAbility } : {}),
  });
  const roll = d20Test(
    draft,
    {
      kind: 'save',
      who,
      ability: effect.ability,
      target: { kind: 'DC', value: dc },
      ...(ctx.event ? { event: ctx.event } : {}),
    },
    content,
  );
  emit(draft, out, { t: 'roll', roll });
  endStatusesOnEvent(
    draft,
    who,
    'saveRolled',
    { as: 'actor', ...(ctx.event ? { event: ctx.event } : {}) },
    content,
    out,
  );
  const success = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  const next: EffectContext = { ...ctx, event: { ...ctx.event, outcome: success ? 'saveSucceeded' : 'saveFailed' } };

  // Evasion (Rogue L7 / Monk L7) on nested DEX save-for-half effects (e.g. Wall of Fire / hazards).
  const hasHalfDamageSave =
    effect.ability === 'dex' &&
    effect.onFail.some((e) => e.e === 'damage') &&
    (effect.onSuccess ?? []).some((e) => e.e === 'damage');
  const evasion =
    hasHalfDamageSave &&
    target.life.state === 'alive' &&
    !activeStatusIds(target, content).has('incapacitated') &&
    (templateOf(target, content)?.tags?.includes('evasion') ||
      collectModifiers(draft, who, content, { unconditionalOnly: true }).some(
        (a) => a.mod.m === 'tag' && a.mod.tags.includes('evasion'),
      ));

  if (evasion) {
    const branch = success
      ? (effect.onSuccess ?? []).filter((e) => e.e !== 'damage')
      : effect.onFail.map((e): Effect => (e.e === 'damage' ? { ...e, amount: { half: e.amount } } : e));
    executeEffects(draft, branch, next, content, out);
    return;
  }
  executeEffects(draft, success ? (effect.onSuccess ?? []) : effect.onFail, next, content, out);
}
