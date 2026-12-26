/**
 * `save`: вложенный спасбросок (Topple): событие `roll`, затем `onFail` / `onSuccess`.
 * В ветках `ctx.event.outcome` = `'saveFailed' | 'saveSucceeded'`.
 */
import { activeStatusIds, relationOf } from '../../conditions/predicates';
import { evaluateDc } from '../../math/dc';
import { collectModifiers, hasDirectTag, isBanished } from '../../modifiers/collect';
import { templateOf } from '../../queries/creature';
import { rollSave } from '../../rolls/save';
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
  const dcSource =
    typeof effect.dc === 'object' && 'spellSave' in effect.dc ? ctx.roles[effect.dc.spellSave] : undefined;
  const source = dcSource ?? ctx.dealer ?? ctx.roles.source ?? ctx.roles.self;
  const actor = source !== undefined ? draft.entities[source] : undefined;
  const action = ctx.saveAction ?? ctx.event?.action;
  const spell = action ? content.actions[action]?.spell : undefined;
  const sculpted =
    actor &&
    spell &&
    relationOf(actor, target) === 'ally' &&
    ((spell.school === 'evocation' && hasDirectTag(draft, actor, content, 'sculptSpells')) ||
      hasDirectTag(draft, actor, content, 'carefulSpell'));
  const roll = rollSave(
    draft,
    {
      kind: 'save',
      who,
      source,
      ability: effect.ability,
      target: { kind: 'DC', value: dc },
      event: { action, slotLevel: ctx.slotLevel ?? ctx.event?.slotLevel },
      ...(sculpted ? { auto: 'success' } : {}),
    },
    content,
    out,
    ctx.hooks,
  );
  const success = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  const next: EffectContext = {
    ...ctx,
    event: { ...ctx.event, action, outcome: success ? 'saveSucceeded' : 'saveFailed' },
  };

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

  if (evasion || (success && sculpted)) {
    const branch = success
      ? (effect.onSuccess ?? []).filter((e) => e.e !== 'damage')
      : effect.onFail.map((e): Effect => (e.e === 'damage' ? { ...e, amount: { half: e.amount } } : e));
    executeEffects(draft, branch, next, content, out);
    return;
  }
  executeEffects(draft, success ? (effect.onSuccess ?? []) : effect.onFail, next, content, out);
}
