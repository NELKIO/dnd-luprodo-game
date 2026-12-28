import { relationOf } from '../conditions/predicates';
import { applyDamage } from '../effects/life';
import { emit } from '../events/emit';
import { abilityMod } from '../math/abilities';
import { abilityScore } from '../queries/abilities';
import { hasFeature } from '../queries/creature';
import { rollDice, rollDie } from '../rng/dice';
import { recomputeOutcome } from '../rolls/d20';
import { creatureDistance } from '../spatial/footprint';
import { removeStatusInstance } from '../statuses/apply';
import type { TargetSpec } from '../types/commands';
import type { ActionDef, ContentBundle, Reason } from '../types/content';
import type { GameEvent, RollBreakdown } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { chooseFeature } from './decisions';
import { addUsage, usageOf } from './economy';
import { pointInShadow } from './paths11';
import type { Session } from './session';

const metamagic = new Set([
  'quickenedSpell',
  'empoweredSpell',
  'heightenedSpell',
  'subtleSpell',
  'distantSpell',
  'extendedSpell',
  'transmutedSpell',
  'carefulSpell',
  'twinnedSpell',
  'seekingSpell',
]);
export function apexClass(c: Creature, id: string, feature: string) {
  return hasFeature(c, feature) || c.classes.some((cl) => cl.classId === id && cl.level === 20);
}
export function freeMetamagic(c: Creature, def: { id: string; apex?: ActionDef['apex'] }) {
  return (
    (def.apex === 'metamagic' || metamagic.has(def.id)) &&
    apexClass(c, 'sorcerer', 'arcaneApotheosis') &&
    c.statuses.some((s) => s.statusId === 'innateSorcery') &&
    !usageOf(c, 'turn', 'arcaneApotheosis')
  );
}
/** Stage 2 can attach an apex discriminator to any activation, including a variant patch. */
export function apexAction(def: ActionDef, c: Creature, slot?: number, variant?: string): ActionDef {
  if (def.id === 'handOfUltimateMercy' && def.targeting.type === 'creature')
    return {
      ...def,
      targeting: { ...def.targeting, targetLife: 'dead' },
      outcomes: {
        ...def.outcomes,
        always: def.outcomes.always?.map((e) =>
          e.e === 'heal' ? { e: 'revive', amount: { sum: [{ dice: '4d10' }, { abilityMod: 'wis' }] } } : e,
        ),
      },
    };
  if (
    (def.id === 'powerWordHeal' || def.id === 'powerWordKill') &&
    apexClass(c, 'bard', 'wordsOfCreation') &&
    def.targeting.type === 'creature'
  )
    return { ...def, targeting: { ...def.targeting, range: { ft: 60 }, count: 2, distinct: true } };
  if (freeMetamagic(c, def)) return { ...def, costs: def.costs?.filter((cost) => cost.res !== 'sorceryPoints') };
  switch (def.apex) {
    case 'dimensionalTravel':
      return {
        ...def,
        economy: 'free',
        targeting: { type: 'point', range: { ft: 30 } },
        outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }] },
      };
    case 'speedDisengage':
      return {
        ...def,
        economy: 'bonus',
        outcomes: {
          always: [
            {
              e: 'applyStatus',
              to: 'self',
              status: 'disengaged',
              duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
            },
          ],
        },
      };
    case 'nightSpirit':
      return {
        ...def,
        economy: 'bonus',
        outcomes: {
          always: [
            { e: 'applyStatus', to: 'self', status: 'invisible', duration: 'permanent', params: { nightSpirit: true } },
          ],
        },
      };
    case 'recovery':
      return {
        ...def,
        economy: 'bonus',
        limits: undefined,
        outcomes: { always: [{ e: 'heal', to: 'self', amount: { dice: `${recoveryDice(variant)}d10` } }] },
      };
    case 'natureMagician': {
      const level = slot ?? 2;
      return {
        ...def,
        economy: 'free',
        limits: { per: 'longRest', count: 1 },
        costs: [{ res: 'wildShape', amount: level / 2 }],
        outcomes: { always: [{ e: 'resource', who: 'self', res: 'spellSlot', level, delta: 1 }] },
      };
    }
    case 'paladinAvatar':
      return usageOf(c, 'longRest', `action:${def.id}`)
        ? { ...def, economy: 'bonus', limits: undefined, costs: [{ res: 'spellSlot', amount: 1, level: 5 }] }
        : { ...def, economy: 'bonus', limits: { per: 'longRest', count: 1 } };
    default:
      return def;
  }
}
/** Numeric activation variants choose how many of the ten long-rest dice to roll. */
function recoveryDice(variant?: string) {
  return variant && /^(?:[1-9]|10)$/.test(variant) ? Number(variant) : 1;
}

export function endNightSpirit(s: GameState, c: Creature, content: ContentBundle, out: GameEvent[]) {
  for (const instance of [...c.statuses])
    if (instance.params?.nightSpirit) removeStatusInstance(s, c.id, instance.id, content, out);
}

/** A Wish activation reuses the actual spell definition but pays for Divine Intervention only. */
export function divineWish(def: ActionDef, content: ContentBundle, variant?: string): ActionDef {
  if (def.apex !== 'greaterDivineIntervention' && !(def.id === 'divineIntervention' && variant === 'wish')) return def;
  const wish = content.actions.wish;
  if (!wish) return def;
  const patch = wish.variants?.find((v) => v.id === variant)?.patch;
  return {
    ...wish,
    ...patch,
    id: def.id,
    apex: 'greaterDivineIntervention',
    costs: [{ res: 'divineIntervention', amount: 1 }],
    economy: 'action',
  };
}

export function apexReasons(
  s: GameState,
  c: Creature,
  def: ActionDef,
  targets: TargetSpec,
  content: ContentBundle,
  variant?: string,
  slot?: number,
): Reason[] {
  const blocked: Reason[] = [{ code: 'actionUnavailable', params: { action: def.id } }];
  if (
    (def.id === 'wish' ||
      def.apex === 'greaterDivineIntervention' ||
      (def.id === 'divineIntervention' && variant === 'wish')) &&
    c.wishLost
  )
    return blocked;
  if ((def.id === 'divineIntervention' || def.apex === 'greaterDivineIntervention') && c.divineInterventionCooldown)
    return blocked;
  if (
    def.apex === 'greaterDivineIntervention' &&
    (!apexClass(c, 'cleric', 'greaterDivineIntervention') || !content.actions.wish || slot !== undefined)
  )
    return blocked;
  if (def.apex === 'recovery' && usageOf(c, 'longRest', 'recoverVitality') + recoveryDice(variant) > 10) return blocked;
  if (def.apex === 'dimensionalTravel' && (!s.combat || !usageOf(c, 'turn', 'dimensionalTravelReady'))) return blocked;
  if (def.apex === 'nightSpirit' && !pointInShadow(s, c, c.pos, content)) return blocked;
  if (def.apex === 'natureMagician') {
    const level = slot ?? 2;
    if (
      level % 2 !== 0 ||
      level > 8 ||
      !apexClass(c, 'druid', 'archdruid') ||
      !c.resources.spellSlot?.byLevelMax?.[level - 1]
    )
      return blocked;
  }
  if ((def.id === 'powerWordHeal' || def.id === 'powerWordKill') && targets.entities?.length === 2) {
    const [a, b] = targets.entities.map((id) => s.entities[id]);
    if (!a || !b || creatureDistance(a, b) > 3 + 1e-6) return [{ code: 'invalidTarget' }];
  }
  return [];
}
export function commitApex(c: Creature, def: ActionDef, level?: number, variant?: string) {
  if (def.apex === 'recovery') addUsage(c, 'longRest', 'recoverVitality', recoveryDice(variant));
  if (
    level === 3 &&
    def.spell?.level === 3 &&
    c.signatureSpells?.includes(def.id) &&
    !usageOf(c, 'shortRest', `signature:${def.id}`)
  )
    addUsage(c, 'shortRest', `signature:${def.id}`);
  if (freeMetamagic(c, def)) addUsage(c, 'turn', 'arcaneApotheosis');
}
export function updateBlinkSteps(c: Creature, eligible: boolean) {
  if (!hasFeature(c, 'boonOfDimensionalTravel')) return;
  const before = usageOf(c, 'turn', 'dimensionalTravelReady');
  if (before !== Number(eligible)) addUsage(c, 'turn', 'dimensionalTravelReady', Number(eligible) - before);
}
export function recallSlot(c: Creature, s: GameState, level: number) {
  return level >= 1 && level <= 4 && hasFeature(c, 'boonOfSpellRecall') && rollDie(s.rng, 4) === level;
}
export function wishBacklash(s: GameState, session: Session, c: Creature, level: number, out: GameEvent[]) {
  if (!c.wishStress?.backlash || !level) return;
  const dice = `${level}d10`;
  const { rolls, total } = rollDice(s.rng, dice);
  applyDamage(
    s,
    c.id,
    {
      source: c.id,
      amount: total,
      type: 'necrotic',
      crit: false,
      parts: [{ type: 'necrotic', dice, rolls, bonus: 0 }],
    },
    session.content,
    out,
    { action: 'wishBacklash' },
    session.hooks(),
  );
}
export function finishWish(s: GameState, c: Creature, def: ActionDef) {
  if (def.apex === 'greaterDivineIntervention') c.divineInterventionCooldown = rollDice(s.rng, '2d4').total;
  // Duplicates have already switched to their own action identity.
  if (def.id !== 'wish') return;
  c.wishStress = { backlash: true, strengthDays: rollDice(s.rng, '2d4').total };
  if (rollDie(s.rng, 100) <= 33) c.wishLost = true;
}

/** No reaction cost: use the same replay cursor as Portent, with explicit per-turn/rest usage. */
export function apexRoll(s: GameState, session: Session, roll: RollBreakdown, out: GameEvent[]) {
  const actor = s.entities[roll.who];
  if (!actor || roll.auto || !roll.target || roll.kind === 'initiative') return;
  const success = () => roll.outcome === 'success' || roll.outcome === 'critSuccess';
  function use(c: Creature, reaction: string, per: 'shortRest' | 'combat', options: string[], auto = options[0]) {
    if (usageOf(c, per, reaction)) return;
    const choice = chooseFeature(
      s,
      session,
      c,
      out,
      { window: 'afterRoll', reaction, trigger: { actor: roll.who, roll } },
      options,
      auto,
    );
    if (choice) {
      addUsage(c, per, reaction);
      emit(s, out, { t: 'reactionUsed', who: c.id, reaction });
    }
    return choice;
  }
  for (const c of Object.values(s.entities)) {
    if (!hasFeature(c, 'boonOfFate') || c.life.state !== 'alive' || c.fled || creatureDistance(c, actor) > 18) continue;
    const ally = c === actor || relationOf(c, actor) === 'ally';
    if (ally === success() && (c.controller === 'ai' || c.reactionPolicy.boonOfFate === 'auto')) continue;
    const choice = use(c, 'boonOfFate', 'shortRest', ['add', 'subtract'], ally ? 'add' : 'subtract');
    if (choice) {
      roll.mods.push({
        label: 'boonOfFate',
        value: (choice === 'add' ? 1 : -1) * rollDice(s.rng, '2d4').total,
        dice: '2d4',
      });
      recomputeOutcome(s, roll);
    }
  }
  if (success()) return;
  if (
    roll.kind === 'attack' &&
    hasFeature(actor, 'boonOfCombatProwess') &&
    use(actor, 'boonOfCombatProwess', 'combat', ['hit'])
  ) {
    roll.auto = 'success';
    recomputeOutcome(s, roll);
  } else if (apexClass(actor, 'rogue', 'strokeOfLuck') && use(actor, 'strokeOfLuck', 'shortRest', ['twenty'])) {
    roll.kept = 20;
    recomputeOutcome(s, roll);
  }
}
export function irresistibleBonus(s: GameState, c: Creature, roll: RollBreakdown, content: ContentBundle) {
  return roll.kept === 20 && hasFeature(c, 'boonOfIrresistibleOffense')
    ? abilityScore(s, c.id, content, c.irresistibleAbility ?? (roll.ability === 'dex' ? 'dex' : 'str'))
    : 0;
}
export function fortitudeBonus(s: GameState, c: Creature, content: ContentBundle) {
  return hasFeature(c, 'boonOfFortitude') ? Math.max(1, abilityMod(abilityScore(s, c.id, content, 'con'))) : 0;
}
