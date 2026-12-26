/**
 * `save`: вложенный спасбросок (Topple): событие `roll`, затем `onFail` / `onSuccess`.
 * В ветках `ctx.event.outcome` = `'saveFailed' | 'saveSucceeded'`.
 */

import { spellCircle } from '../../combat/antimagic';
import { conjureElementalDamageType, ELEMENTAL_DAMAGE_TYPES } from '../../combat/qa5';
import { activeStatusIds, relationOf } from '../../conditions/predicates';
import { abilityMod } from '../../math/abilities';
import { evaluateDc } from '../../math/dc';
import { collectModifiers, hasDirectTag, isBanished } from '../../modifiers/collect';
import { breakPsychicVeilOnForcedSave } from '../../pipeline/rogue14';
import { coverAgainst, coverBonus } from '../../pipeline/targets';
import { abilityScore } from '../../queries/abilities';
import { featuresOf, templateOf } from '../../queries/creature';
import { rollSave, saveConditions } from '../../rolls/save';
import type { ContentBundle, Effect } from '../../types/content';
import type { EntityId } from '../../types/core';
import type { GameEvent, RollMod } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';
import { executeEffects } from '../execute';

function hasTag(state: GameState, who: EntityId, content: ContentBundle, tag: string): boolean {
  const c = state.entities[who];
  if (c && templateOf(c, content)?.tags?.includes(tag)) return true;
  return collectModifiers(state, who, content, { unconditionalOnly: true }).some(
    (a) => a.mod.m === 'tag' && a.mod.tags.includes(tag),
  );
}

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
  const rawAction = ctx.saveAction ?? ctx.event?.action;
  const action = rawAction === 'moveDawn' ? 'dawn' : rawAction;
  const actionDef = action ? content.actions[action] : undefined;
  const spell = actionDef?.spell;
  const sculpted =
    actor &&
    spell &&
    relationOf(actor, target) === 'ally' &&
    ((spell.school === 'evocation' && hasDirectTag(draft, actor, content, 'sculptSpells')) ||
      hasDirectTag(draft, actor, content, 'carefulSpell'));
  const mods: RollMod[] = [];
  if (
    effect.ability === 'dex' &&
    action !== 'sacredFlame' &&
    action !== 'bladeBarrier' &&
    action !== 'wallOfIce' &&
    ctx.point
  ) {
    const cover = coverBonus(coverAgainst(draft, ctx.hooks?.session?.map, ctx.point, target, actor ? [actor.id] : []));
    if (cover > 0) mods.push({ label: 'rules.roll.cover', value: cover });
  }
  const roll = rollSave(
    draft,
    {
      kind: 'save',
      who,
      source,
      ability: effect.ability,
      target: { kind: 'DC', value: dc },
      mods,
      event: {
        action,
        slotLevel: ctx.slotLevel ?? ctx.event?.slotLevel,
        saveConditions: saveConditions(content, effect.onFail),
      },
      ...(sculpted ? { auto: 'success' } : {}),
    },
    content,
    out,
    ctx.hooks,
  );
  breakPsychicVeilOnForcedSave(draft, source, who, content, out);
  const success = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  const next: EffectContext = {
    ...ctx,
    event: { ...ctx.event, action, outcome: success ? 'saveSucceeded' : 'saveFailed' },
  };

  // Evasion (Rogue L7 / Monk L7) and Circle Ward (Circle of Power aura) on nested save-for-half effects.
  const hasHalfDamageSave =
    effect.onFail.some((e) => e.e === 'damage') && (effect.onSuccess ?? []).some((e) => e.e === 'damage');
  const evasion =
    effect.ability === 'dex' &&
    hasHalfDamageSave &&
    target.life.state === 'alive' &&
    !activeStatusIds(target, content, draft).has('incapacitated') &&
    hasTag(draft, who, content, 'evasion');
  const warded = actionDef && (spellCircle(actionDef) !== undefined || actionDef.tags.includes('spell'));
  const circleWarded = hasHalfDamageSave && warded && hasTag(draft, who, content, 'circleWard');

  const elemType = action === 'conjureElemental' ? conjureElementalDamageType(draft, source) : undefined;
  const transmuteTo =
    actor?.concentration &&
    actor.concentration.actionId === action &&
    actor.concentration.transmutedType &&
    ELEMENTAL_DAMAGE_TYPES.has(actor.concentration.transmutedType)
      ? actor.concentration.transmutedType
      : undefined;
  const empowerBonus =
    actor &&
    spell?.school === 'evocation' &&
    actor.concentration &&
    actor.concentration.actionId === action &&
    !actor.concentration.empoweredUsed &&
    featuresOf(actor, content).includes('empoweredEvocation')
      ? abilityMod(abilityScore(draft, actor.id, content, 'int'))
      : 0;

  const transformDamage = (fx: readonly Effect[]): Effect[] => {
    let empowerLeft = empowerBonus > 0;
    return fx.map((e): Effect => {
      if (e.e !== 'damage') return e;
      let type = e.type;
      if (elemType && type !== 'weapon') type = elemType;
      if (transmuteTo && type !== 'weapon' && ELEMENTAL_DAMAGE_TYPES.has(type)) type = transmuteTo;
      let amount = e.amount;
      if (empowerLeft && type !== 'weapon') {
        empowerLeft = false;
        if (actor?.concentration) actor.concentration.empoweredUsed = true;
        amount =
          typeof amount === 'object' && 'half' in amount
            ? { half: { sum: [amount.half, empowerBonus] } }
            : { sum: [amount, empowerBonus] };
      }
      return type === e.type && amount === e.amount ? e : { ...e, type, amount };
    });
  };

  let branch: readonly Effect[];
  if (success && (evasion || sculpted || circleWarded)) {
    branch = (effect.onSuccess ?? []).filter((e) => e.e !== 'damage');
  } else if (!success && evasion) {
    branch = effect.onFail.map((e): Effect => (e.e === 'damage' ? { ...e, amount: { half: e.amount } } : e));
  } else {
    branch = success ? (effect.onSuccess ?? []) : effect.onFail;
  }
  executeEffects(draft, transformDamage(branch), next, content, out);
}
