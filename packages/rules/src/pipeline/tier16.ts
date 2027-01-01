import { absentFromMap, inNullField } from '../combat/antimagic';
import { relationOf } from '../conditions/predicates';
import { toMeters } from '../math/abilities';
import { creatureDistance } from '../spatial/footprint';
import { globeBlocksSpell, wallBlocks } from '../spatial/walls';
import { applyStatus } from '../statuses/apply';
import type { ActionDef, Effect, ReactionDef } from '../types/content';
import type { ValueExpr } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { usageOf } from './economy';
import { bestialFuryOwner } from './paths11';
import { runEffects } from './run';
import type { Session } from './session';
import { EPS } from './targets';

// Replace the die on this maneuver only, including statuses that roll it later.
export function relentlessDie(expr: ValueExpr): ValueExpr {
  if (typeof expr === 'number') return expr;
  if ('resourceDie' in expr && expr.resourceDie === 'superiorityDice') return { dice: '1d8' };
  if ('sum' in expr) return { sum: expr.sum.map(relentlessDie) };
  if ('mul' in expr) return { mul: [relentlessDie(expr.mul[0]), expr.mul[1]] };
  return expr;
}
function maneuverEffect(e: Effect): Effect {
  switch (e.e) {
    case 'damage':
    case 'tempHp':
      return { ...e, amount: relentlessDie(e.amount) };
    case 'modifyWindow':
      return e.amount ? { ...e, amount: relentlessDie(e.amount) } : e;
    case 'attack':
      return e.extraDamage ? { ...e, extraDamage: relentlessDie(e.extraDamage) } : e;
    case 'adjustRoll':
      return e.add ? { ...e, add: relentlessDie(e.add) } : e;
    case 'applyStatus':
      return { ...e, params: { ...e.params, relentless: true } };
    default:
      return e;
  }
}
const freeDie = (c: Creature) => c.features.includes('relentless') && !usageOf(c, 'turn', 'relentless');
export function maneuverReaction(def: ReactionDef, c: Creature) {
  if (!freeDie(c) || !def.cost.some((cost) => cost.res === 'superiorityDice')) return def;
  return { ...def, cost: def.cost.filter((cost) => cost.res !== 'superiorityDice'), do: def.do.map(maneuverEffect) };
}
export function highAction(def: ActionDef, c: Creature, slot?: number): ActionDef {
  if (def.id === 'bulwarkOfForce' && !c.resources.bulwarkOfForce?.current)
    return { ...def, costs: [{ res: 'psionicDice', amount: 1 }] };
  if (
    def.id === 'mistyStep' &&
    c.resources.mistyWanderer?.current &&
    (slot ?? 2) === 2 &&
    !def.costs?.some((cost) => cost.res === 'innate_mistyStep')
  )
    return { ...def, costs: [{ res: 'mistyWanderer', amount: 1 }] };
  if (def.id === 'rage' && c.features.includes('persistentRage'))
    return {
      ...def,
      outcomes: {
        ...def.outcomes,
        always: def.outcomes.always?.map((e) =>
          e.e === 'applyStatus' && e.status === 'rage' ? { ...e, duration: { minutes: 10 } } : e,
        ),
      },
    };
  if (!freeDie(c) || def.id === 'knowYourEnemy') return def;
  const hitOnly =
    def.requires && 'p' in def.requires && def.requires.p === 'resource' && def.requires.res === 'superiorityDice';
  if (!hitOnly && !def.costs?.some((cost) => cost.res === 'superiorityDice')) return def;
  return {
    ...def,
    relentless: hitOnly ? 'hit' : 'use',
    requires: hitOnly ? undefined : def.requires,
    costs: def.costs?.filter((cost) => cost.res !== 'superiorityDice'),
    outcomes: {
      ...def.outcomes,
      onHit: def.outcomes.onHit?.filter((e) => e.e !== 'resource' || e.res !== 'superiorityDice').map(maneuverEffect),
      always: def.outcomes.always?.map(maneuverEffect),
    },
  };
}

export function finishHighAction(state: GameState, session: Session, c: Creature, def: ActionDef, out: GameEvent[]) {
  if (def.id === 'actionSurge' && c.features.includes('arcaneCharge'))
    runEffects(
      state,
      session,
      [
        {
          e: 'grantAction',
          action: 'arcaneCharge',
          uses: 1,
          until: { until: 'endOfTurn', whose: 'self', which: 'current' },
        },
      ],
      { roles: { self: c.id } },
      out,
    );
  if (def.id === 'divineSmite' && c.features.includes('smiteOfProtection')) {
    for (const x of Object.values(state.entities))
      if (
        x.life.state === 'alive' &&
        !x.fled &&
        !absentFromMap(state, x) &&
        (x.id === c.id || relationOf(c, x) === 'ally') &&
        creatureDistance(c, x) <= toMeters({ ft: 10 }) + EPS
      )
        applyStatus(
          state,
          x.id,
          'smiteOfProtection',
          { sourceId: c.id, duration: { until: 'startOfTurn', whose: 'self', which: 'next' } },
          session.content,
          out,
        );
  }
}
/** Redirect self effects, not their source: a shared concentration spell belongs to the ranger. */
export function shareSpell(
  state: GameState,
  session: Session,
  c: Creature,
  def: ActionDef,
  slotLevel: number | undefined,
  out: GameEvent[],
  targets: string[] = [],
) {
  const spell = def.spell;
  if (
    !spell ||
    !(
      def.targeting.type === 'self' ||
      (def.targeting.type === 'creature' && targets.length === 1 && targets[0] === c.id)
    ) ||
    !c.features.includes('shareSpells')
  )
    return;
  const beast = Object.values(state.entities).find(
    (x) =>
      x.life.state === 'alive' &&
      !x.fled &&
      bestialFuryOwner(state, x) === c &&
      !absentFromMap(state, x) &&
      !inNullField(state, x.pos, x.size) &&
      !globeBlocksSpell(state, c.pos, x.pos, spell.level) &&
      !wallBlocks(state, session.content, c.pos, x.pos, 'blocksProjectiles') &&
      creatureDistance(c, x) <= toMeters({ ft: 30 }) + EPS,
  );
  if (!beast) return;
  const effects = [...(def.outcomes.once ?? []), ...(def.outcomes.always ?? [])].map((e): Effect => {
    if ('to' in e && e.to === 'self') return { ...e, to: 'target' };
    if (e.e === 'removeStatus' && e.from === 'self') return { ...e, from: 'target' };
    return e;
  });
  runEffects(
    state,
    session,
    effects,
    {
      roles: { self: c.id, caster: c.id, target: beast.id },
      event: { action: def.id, slotLevel },
      slotLevel,
      ...(spell.concentration ? { concentrationOf: c.id } : {}),
    },
    out,
  );
}
