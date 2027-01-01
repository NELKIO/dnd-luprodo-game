import { relationOf, SIZE_ORDER } from '../conditions/predicates';
import type { EffectContext } from '../effects/context';
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { featuresOf } from '../queries/creature';
import { halfSpeed } from '../queries/speed';
import { rollDie } from '../rng/dice';
import { creatureDistance } from '../spatial/footprint';
import { applyStatus, removeStatuses, removeStatusInstance } from '../statuses/apply';
import type { ActionDef, ContentBundle, Effect, ItemDef, Reason } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { chooseFeature } from './decisions';
import { spend } from './economy';
import { runEffects } from './run';
import type { Session } from './session';
import { EPS } from './targets';

/** Dice traded from Sneak Attack for each Cunning Strike / Devious Strike option (D&D 2024). */
export const CUNNING_STRIKE_COSTS: Readonly<Record<string, number>> = {
  cunningStrikeTrip: 1,
  cunningStrikePoison: 1,
  cunningStrikeWithdraw: 1,
  cunningStrikeDaze: 2,
  cunningStrikeObscure: 3,
  cunningStrikeKnockOut: 6,
};

/** Returns the number of Sneak Attack d6 dice granted by the creature's Rogue level. */
export function sneakAttackDiceCount(c: Creature, content: ContentBundle): number {
  const rogueLevel = c.classes.find((cl) => cl.classId === 'rogue')?.level ?? 0;
  if (rogueLevel <= 0) return 0;
  const table = content.scaleTables.sneakAttackDice;
  if (table) {
    let val: number | string | undefined;
    for (const p of table.points) if (p.at <= rogueLevel) val = p.value;
    if (typeof val === 'string') {
      const m = /^(\d+)d6$/i.exec(val.trim());
      if (m?.[1]) return Number(m[1]);
    }
  }
  return Math.ceil(rogueLevel / 2);
}

/** Validates count cap (Improved Cunning Strike) and Sneak Attack dice budget when preparing a Cunning Strike. */
export function cunningStrikePrepareReasons(c: Creature, actionId: string, content: ContentBundle): Reason[] {
  const cost = CUNNING_STRIKE_COSTS[actionId];
  if (cost === undefined) return [];
  const budget = sneakAttackDiceCount(c, content);
  const improved = featuresOf(c, content).includes('improvedCunningStrike');
  if (!improved) return cost > budget ? [{ code: 'noResource', params: { res: 'sneakAttack', atLeast: cost } }] : [];
  const prepared = c.statuses.filter((s) => content.statuses[s.statusId]?.groups?.includes('cunningStrike'));
  if (prepared.length >= 2) return [{ code: 'limitReached', params: { per: 'turn' } }];
  const already = prepared.reduce((sum, s) => sum + (CUNNING_STRIKE_COSTS[s.statusId] ?? 0), 0);
  if (already + cost > budget) return [{ code: 'noResource', params: { res: 'sneakAttack', atLeast: already + cost } }];
  return [];
}

export interface CunningStrikePacket {
  cost: number;
  remainingDice: number;
  eligibleIds: string[];
  selected?: string[];
  consumed?: boolean;
}

/** Computes eligible prepared Cunning Strikes and the resulting Sneak Attack dice remaining after trade-ins. */
export function prepareCunningStrikePacket(
  attacker: Creature,
  target: Creature,
  content: ContentBundle,
): CunningStrikePacket | undefined {
  const prepared = attacker.statuses.filter((s) => content.statuses[s.statusId]?.groups?.includes('cunningStrike'));
  if (prepared.length === 0) return undefined;
  const maxSize = SIZE_ORDER.indexOf('large');
  const budget = sneakAttackDiceCount(attacker, content);
  let cost = 0;
  const eligibleIds: string[] = [];
  for (const s of prepared) {
    if (s.statusId === 'cunningStrikeTrip' && SIZE_ORDER.indexOf(target.size) > maxSize) continue;
    const c = CUNNING_STRIKE_COSTS[s.statusId] ?? 1;
    if (cost + c > budget) continue;
    cost += c;
    eligibleIds.push(s.id);
  }
  if (eligibleIds.length === 0) return undefined;
  return { cost, remainingDice: Math.max(0, budget - cost), eligibleIds };
}

/** Called only after Sneak Attack passes its condition and once-per-turn limit, before rolling its dice. */
export function chooseCunningStrike(
  s: GameState,
  session: Session,
  attacker: Creature,
  target: Creature,
  out: GameEvent[],
): CunningStrikePacket | undefined {
  const content = session.content;
  const feats = featuresOf(attacker, content);
  if (!feats.includes('cunningStrike')) return;
  // Explicit preparations are binding, even when the target is too large for Trip.
  if (attacker.statuses.some((st) => content.statuses[st.statusId]?.groups?.includes('cunningStrike')))
    return prepareCunningStrikePacket(attacker, target, content);
  // Min/max damage probes are synchronous and must price the full unmodified Sneak Attack.
  if (s.rng.bias !== undefined && !attacker.reactionPolicy.cunningStrike) return;
  const selected: string[] = [];
  const budget = sneakAttackDiceCount(attacker, content);
  let remainingDice = budget;
  const kit = attacker.inventory.some((id) => s.items[id]?.defId === 'poisonersKit');
  while (selected.length < (feats.includes('improvedCunningStrike') ? 2 : 1)) {
    const options = Object.entries(CUNNING_STRIKE_COSTS)
      .filter(
        ([id, cost]) =>
          cost <= remainingDice &&
          !selected.includes(id) &&
          (cost === 1 || feats.includes('deviousStrikes')) &&
          (id !== 'cunningStrikePoison' || kit) &&
          (id !== 'cunningStrikeTrip' || SIZE_ORDER.indexOf(target.size) <= SIZE_ORDER.indexOf('large')) &&
          (id !== 'cunningStrikeWithdraw' || halfSpeed(s, attacker.id, content) > 0),
      )
      .map(([id]) => id);
    const pick = chooseFeature(
      s,
      session,
      attacker,
      out,
      {
        reaction: 'cunningStrike',
        window: 'onHit',
        trigger: { actor: attacker.id, target: target.id, action: 'sneakAttack', remainingDice },
      },
      options,
    );
    if (!pick) break;
    remainingDice -= CUNNING_STRIKE_COSTS[pick] ?? 0;
    selected.push(pick);
  }
  if (!selected.length) return;
  return { cost: budget - remainingDice, remainingDice, eligibleIds: [], selected };
}

/** Removes consumed Cunning Strike prep statuses after Sneak Attack fires and returns their statusIds. */
export function consumeCunningStrikePacket(
  draft: GameState,
  attacker: Creature,
  packet: CunningStrikePacket | undefined,
  content: ContentBundle,
  out: GameEvent[],
): string[] {
  if (!packet?.consumed) return [];
  const ids = new Set(packet.eligibleIds);
  const removed: string[] = [...(packet.selected ?? [])];
  for (const s of [...attacker.statuses]) {
    if (!ids.has(s.id)) continue;
    removed.push(s.statusId);
    removeStatusInstance(draft, attacker.id, s.id, content, out);
  }
  return removed;
}

function closestSecondTripTarget(
  state: GameState,
  attacker: Creature,
  primary: Creature,
  content: ContentBundle,
): EntityId | undefined {
  const maxDist = toMeters({ ft: 5 }) + EPS;
  const maxSize = SIZE_ORDER.indexOf('large');
  return Object.values(state.entities)
    .filter(
      (x) =>
        x.id !== attacker.id &&
        x.id !== primary.id &&
        x.life.state === 'alive' &&
        relationOf(attacker, x) === 'enemy' &&
        SIZE_ORDER.indexOf(x.size) <= maxSize &&
        !isBanished(state, x, content) &&
        !isEnclosedSphere(state, x, content) &&
        creatureDistance(primary, x) <= maxDist,
    )
    .sort((a, b) => creatureDistance(primary, a) - creatureDistance(primary, b) || (a.id < b.id ? -1 : 1))[0]?.id;
}

/** Resolves all consumed Cunning Strike / Devious Strike effects, including Envenom Weapons and Versatile Trickster. */
export function applyCunningStrikeEffects(
  draft: GameState,
  session: Session,
  attacker: Creature,
  targetId: EntityId,
  strikes: readonly string[],
  ctx: EffectContext,
  out: GameEvent[],
): void {
  const content = session.content;
  const feats = featuresOf(attacker, content);
  const envenom = feats.includes('envenomWeapons');
  const versatile = feats.includes('versatileTrickster');
  const dexCtx: EffectContext = { ...ctx, attackAbility: 'dex' };
  const targetNextTurn = { until: 'endOfTurn', whose: 'target', which: 'next' } as const;
  const selfTurnEnd = { until: 'endOfTurn', whose: 'self', which: 'current' } as const;

  for (const strike of strikes) {
    // Players normally choose Withdraw in the on-hit window, after declaring the attack.
    // Use the existing free point picker rather than forcing them straight backwards.
    if (strike === 'cunningStrikeWithdraw' && !ctx.point && attacker.controller !== 'ai') {
      runEffects(draft, session, [{ e: 'grantAction', action: 'withdrawStep', uses: 1, until: selfTurnEnd }], ctx, out);
      continue;
    }
    if (strike === 'cunningStrikeWithdraw') {
      const foe = draft.entities[targetId];
      const d = halfSpeed(draft, attacker.id, content);
      if (!foe || d <= 0 || attacker.life.state !== 'alive') continue;
      const { x, y, z } = attacker.pos;
      const dx = x - foe.pos.x,
        dz = z - foe.pos.z;
      const len = Math.sqrt(dx * dx + dz * dz) || 1;
      const point = ctx.point ?? { x: x + (dx * d) / len, y, z: z + (dz * d) / len };
      runEffects(
        draft,
        session,
        [{ e: 'move', who: 'self', kind: 'shift', d: { m: d }, provokes: false }],
        { ...ctx, point },
        out,
      );
      continue;
    }
    const primary = draft.entities[targetId];
    if (primary?.life.state !== 'alive') continue;

    if (strike === 'cunningStrikeTrip') {
      if (versatile && content.statuses.versatileDistracted) {
        applyStatus(
          draft,
          targetId,
          'versatileDistracted',
          { sourceId: attacker.id, duration: selfTurnEnd, roles: { self: attacker.id, target: targetId } },
          content,
          out,
        );
      }
      const secondId = versatile ? closestSecondTripTarget(draft, attacker, primary, content) : undefined;
      const tripSave: Effect = {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { formula: 'dexterity' },
        onFail: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
      };
      runEffects(draft, session, [tripSave], dexCtx, out);
      if (secondId && draft.entities[secondId]?.life.state === 'alive') {
        runEffects(
          draft,
          session,
          [tripSave],
          { ...dexCtx, roles: { ...dexCtx.roles, target: secondId, defender: secondId } },
          out,
        );
      }
      continue;
    }

    if (strike === 'cunningStrikePoison') {
      const onFail: Effect[] = [{ e: 'applyStatus', to: 'target', status: 'cunningPoison', duration: { minutes: 1 } }];
      if (envenom) onFail.push({ e: 'damage', to: 'target', amount: { dice: '2d6' }, type: 'poison', crit: 'none' });
      runEffects(
        draft,
        session,
        [{ e: 'save', who: 'target', ability: 'con', dc: { formula: 'dexterity' }, onFail }],
        { ...dexCtx, event: { ...dexCtx.event, action: envenom ? 'envenomWeapons' : dexCtx.event?.action } },
        out,
      );
      continue;
    }

    if (strike === 'cunningStrikeDaze') {
      runEffects(
        draft,
        session,
        [
          {
            e: 'save',
            who: 'target',
            ability: 'con',
            dc: { formula: 'dexterity' },
            onFail: [{ e: 'applyStatus', to: 'target', status: 'cunningDaze', duration: targetNextTurn }],
          },
        ],
        dexCtx,
        out,
      );
      continue;
    }

    if (strike === 'cunningStrikeObscure') {
      runEffects(
        draft,
        session,
        [
          {
            e: 'save',
            who: 'target',
            ability: 'dex',
            dc: { formula: 'dexterity' },
            onFail: [{ e: 'applyStatus', to: 'target', status: 'cunningObscure', duration: targetNextTurn }],
          },
        ],
        dexCtx,
        out,
      );
      continue;
    }

    if (strike === 'cunningStrikeKnockOut') {
      runEffects(
        draft,
        session,
        [
          {
            e: 'save',
            who: 'target',
            ability: 'con',
            dc: { formula: 'dexterity' },
            onFail: [{ e: 'applyStatus', to: 'target', status: 'cunningKnockOut', duration: { minutes: 1 } }],
          },
        ],
        dexCtx,
        out,
      );
    }
  }
}

/** Assassin L13 Envenom Weapons ignores poison resistance (but not poison immunity). */
export function ignoresPoisonResistance(
  state: GameState,
  sourceId: EntityId | undefined,
  content: ContentBundle,
): boolean {
  if (!sourceId) return false;
  const src = state.entities[sourceId];
  return src !== undefined && featuresOf(src, content).includes('envenomWeapons');
}

/** Soulknife L13 Psychic Veil: free 1/LR use, recharged by spending 1 Psionic Energy Die. */
export function psychicVeilCostReasons(c: Creature): Reason[] {
  if ((c.resources.psychicVeil?.current ?? 0) >= 1) return [];
  if ((c.resources.psionicDice?.current ?? 0) >= 1) return [];
  return [{ code: 'noResource', params: { res: 'psychicVeil' } }];
}

export function payPsychicVeil(draft: GameState, actor: Creature, out: GameEvent[]): void {
  if ((actor.resources.psychicVeil?.current ?? 0) >= 1) spend(draft, actor.id, 'psychicVeil', 1, undefined, out);
  else if ((actor.resources.psionicDice?.current ?? 0) >= 1) spend(draft, actor.id, 'psionicDice', 1, undefined, out);
}

/** Ends Psychic Veil immediately when its bearer forces another creature to make a saving throw. */
export function breakPsychicVeilOnForcedSave(
  draft: GameState,
  sourceId: EntityId | undefined,
  targetId: EntityId,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (!sourceId || sourceId === targetId) return;
  const src = draft.entities[sourceId];
  if (!src?.statuses.some((s) => s.statusId === 'psychicVeil')) return;
  removeStatuses(draft, sourceId, 'psychicVeil', content, out);
}

/** Thief L13 Use Magic Device raises attunement limit from 3 to 4. */
export function maxAttunementSlots(c: Creature, content: ContentBundle): number {
  return featuresOf(c, content).includes('useMagicDevice') ? 4 : 3;
}

/** Thief L13 Use Magic Device ignores class and species restrictions on magic items and scrolls. */
export function canUseMagicItem(c: Creature, itemDef: ItemDef | undefined, content: ContentBundle): boolean {
  if (!itemDef) return false;
  if (featuresOf(c, content).includes('useMagicDevice')) return true;
  return true;
}

/** True for Spell Scrolls, spell-casting items, and magic items with charges. */
export function isMagicItemChargeOrScroll(itemDef: ItemDef | undefined, actionDef: ActionDef | undefined): boolean {
  if (!itemDef) return false;
  return itemDef.charges !== undefined || Boolean(actionDef?.spell) || itemDef.id.toLowerCase().includes('scroll');
}

export function itemChargeReasons(state: GameState, itemId: string | undefined, content: ContentBundle): Reason[] {
  if (!itemId) return [];
  const inst = state.items[itemId];
  const idef = inst ? content.items[inst.defId] : undefined;
  if (idef?.charges && inst && (inst.charges ?? 0) <= 0) return [{ code: 'noResource', params: { res: idef.id } }];
  return [];
}

/** Decrements an item charge or consumes a consumable; Use Magic Device preserves on d6 = 6 (1/6 chance). */
export function consumeMagicItemCharge(
  draft: GameState,
  actor: Creature,
  itemId: string,
  actionDef: ActionDef,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const inst = draft.items[itemId];
  const idef = inst ? content.items[inst.defId] : undefined;
  if (!inst || !idef) return;
  const saved =
    featuresOf(actor, content).includes('useMagicDevice') &&
    isMagicItemChargeOrScroll(idef, actionDef) &&
    rollDie(draft.rng, 6) === 6;
  if (saved) return;
  if (idef.charges && inst.charges !== undefined && inst.charges > 0) inst.charges -= 1;
  if (idef.use?.consume && (idef.charges === undefined || (inst.charges ?? 0) <= 0)) {
    actor.inventory = actor.inventory.filter((x) => x !== itemId);
    for (const [slot, id] of Object.entries(actor.equipment)) {
      if (id === itemId) delete actor.equipment[slot as keyof typeof actor.equipment];
    }
    delete draft.items[itemId];
    emit(draft, out, { t: 'item', op: 'consumed', who: actor.id, itemId, defId: inst?.defId });
  }
}
