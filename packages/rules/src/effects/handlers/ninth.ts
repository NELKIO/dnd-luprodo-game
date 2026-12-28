import { interruptTimeStop } from '../../combat/timeStop';
import { evaluateCondition } from '../../conditions/evaluate';
import { activeStatusIds, relationOf } from '../../conditions/predicates';
import { emit } from '../../events/emit';
import { evaluateValue } from '../../math/values';
import { hasDirectTag } from '../../modifiers/collect';
import { chooseFeature } from '../../pipeline/decisions';
import { spend } from '../../pipeline/economy';
import { removeStatuses } from '../../statuses/apply';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf, valueContext } from '../context';
import { applyHealing, killCreature } from '../life';
import { damageEffect } from './damage';

type NinthEffect = Extract<
  Effect,
  { e: 'extraTurns' | 'powerWordKill' | 'powerWordHeal' | 'massHeal' | 'partyRestoration' }
>;

const wordConditions = ['charmed', 'frightened', 'paralyzed', 'poisoned', 'stunned'];
const massConditions = ['blinded', 'deafened', 'poisoned'];
const partyConditions = [
  ...wordConditions,
  ...massConditions,
  'prone',
  'diseased',
  'incapacitated',
  'unconscious',
  'restrained',
  'grappled',
  'petrified',
  'exhaustion',
  'befuddlement',
];

export function ninthEffect(
  draft: GameState,
  effect: NinthEffect,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const source = subjectOf(ctx, 'self', 'self');
  if (effect.e === 'extraTurns') {
    const combat = draft.combat;
    if (!combat || combat.turn.actorId !== source) return;
    const remaining = Math.floor(
      evaluateValue(effect.amount ?? { dice: '1d4+1' }, valueContext(draft, content, ctx), draft.rng),
    );
    const actor = draft.entities[source];
    if (actor && Number.isSafeInteger(remaining) && remaining > 0)
      combat.extraTurns = { actorId: source, remaining, origin: { ...actor.pos } };
    return;
  }
  const target = subjectOf(ctx, undefined, 'target');
  const c = draft.entities[target];
  if (!c || c.life.state === 'dead') return;
  if (effect.e === 'powerWordKill') {
    interruptTimeStop(draft, source, target);
    if (c.hp.current > 100)
      damageEffect(draft, { e: 'damage', type: 'psychic', amount: { dice: '12d12' }, crit: 'none' }, ctx, content, out);
    else if (
      !hasDirectTag(draft, c, content, 'deathImmunity') &&
      !hasDirectTag(draft, c, content, 'powerWordKillImmunity')
    )
      killCreature(draft, target, content, out, 'powerWordKill');
    return;
  }
  const caster = draft.entities[source];
  const mass = effect.e === 'massHeal';
  const autoParty =
    effect.e === 'partyRestoration' ||
    (mass && ctx.event?.action && content.actions[ctx.event.action]?.targeting.type === 'area');
  if (autoParty && (!caster || (source !== target && relationOf(caster, c) !== 'ally'))) return;
  if (mass) ctx.healingPool ??= { remaining: effect.pool ?? 700 };
  const budget = mass ? ctx.healingPool : undefined;
  const allocation = budget?.allocation;
  const amount = allocation
    ? Object.hasOwn(allocation, target)
      ? allocation[target]
      : 0
    : (budget?.remaining ?? c.hp.max);
  if (!amount || amount <= 0) return;
  interruptTimeStop(draft, source, target);
  const healed = applyHealing(draft, target, amount, content, out, source);
  if (budget) {
    if (!healed) return;
    budget.remaining -= healed;
  }
  const conditions = mass ? massConditions : effect.e === 'partyRestoration' ? partyConditions : wordConditions;
  for (const id of conditions) removeStatuses(draft, target, id, content, out);
  if (effect.e === 'partyRestoration') removeStatuses(draft, target, { group: 'disease' }, content, out);
  if (effect.e !== 'powerWordHeal' || !activeStatusIds(c, content, draft).has('prone')) return;
  if (draft.combat) {
    const session = ctx.hooks?.session;
    const reaction = 'powerWordHealStand';
    if (
      !session ||
      !evaluateCondition({ p: 'canReact', who: 'self' }, { state: draft, content, roles: { self: target } }, 'fast').ok
    )
      return;
    if (
      !chooseFeature(
        draft,
        session,
        c,
        out,
        { reaction, window: 'beforeAction', trigger: { actor: source, target, action: ctx.event?.action } },
        ['standUp'],
      )
    )
      return;
    spend(draft, target, 'reaction', 1, undefined, out);
    emit(draft, out, { t: 'reactionUsed', who: target, reaction });
  }
  removeStatuses(draft, target, 'prone', content, out);
}
