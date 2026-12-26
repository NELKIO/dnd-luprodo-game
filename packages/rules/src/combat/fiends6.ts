import { activeStatusIds, charmedBy, relationOf } from '../conditions/predicates';
import type { EffectHooks } from '../effects/context';
import { applyDamage, isProtectedNeutralNpc } from '../effects/life';
import { toMeters } from '../math/abilities';
import { collectModifiers, isBanished, isEnclosedSphere } from '../modifiers/collect';
import { type AttackRequest, type AttackResult, performAttack } from '../pipeline/attack';
import type { Session } from '../pipeline/session';
import { templateOf } from '../queries/creature';
import { spellSaveDc } from '../queries/save';
import { rollDice } from '../rng/dice';
import { rollSave } from '../rolls/save';
import { creatureDistance, flatDistance } from '../spatial/footprint';
import { wallBlocks } from '../spatial/walls';
import { applyStatus } from '../statuses/apply';
import type { ContentBundle } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { DamagePart, GameEvent } from '../types/events';
import type { Creature, GameState, HazardInstance } from '../types/state';
import { inNullField } from './antimagic';
import { touchesHazard } from './hazards';

export const FIEND_DEMON_ID = 'fiendishSpirit';
export const FIEND_DEVIL_ID = 'fiendishSpiritDevil';
export const FIEND_YUGOLOTH_ID = 'fiendishSpiritYugoloth';

const FIENDISH_SPIRIT_IDS: ReadonlySet<string> = new Set([FIEND_DEMON_ID, FIEND_DEVIL_ID, FIEND_YUGOLOTH_ID]);

export interface DespawnSummonOptions {
  /** Suppresses death/expiry triggers (e.g. replacing Spiritual Weapon, combat-end cleanup, long-rest expiry). */
  silent?: boolean;
  hooks?: EffectHooks;
}

export interface FiendDeathThroesSnapshot {
  id: EntityId;
  templateId: string;
  features: readonly string[];
  pos: Vec3;
  size: Creature['size'];
  summon?: Creature['summon'];
  enclosed: boolean;
}

export function isFiendishSpirit(templateId: string): boolean {
  return FIENDISH_SPIRIT_IDS.has(templateId);
}

/** Ensures Devil spirits fly immediately on spawn (before their first turnStart trigger fires). */
export function applyFiendSpawnDefaults(
  draft: GameState,
  creature: Creature,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (
    (creature.templateId === FIEND_DEVIL_ID || creature.features.includes('fiendWingedFlight')) &&
    content.statuses.fiendAirborne &&
    !creature.statuses.some((s) => s.statusId === 'fiendAirborne')
  ) {
    applyStatus(draft, creature.id, 'fiendAirborne', { sourceId: creature.id, duration: 'permanent' }, content, out);
  }
}

function hasEvasion(state: GameState, target: Creature, content: ContentBundle): boolean {
  if (target.life.state !== 'alive' || activeStatusIds(target, content).has('incapacitated')) return false;
  if (templateOf(target, content)?.tags?.includes('evasion')) return true;
  return collectModifiers(state, target.id, content, { unconditionalOnly: true }).some(
    (a) => a.mod.m === 'tag' && a.mod.tags.includes('evasion'),
  );
}

/**
 * Demon Fiendish Spirit Death Throes (D&D 2024 / SRD 5.2.1):
 * When the spirit drops to 0 HP or the spell ends, creatures within a 10-foot Emanation make a DEX save
 * against the caster's spell save DC, taking `2d10 + slotLevel` fire damage (half on success).
 */
export function triggerFiendDeathThroes(
  draft: GameState,
  demon: FiendDeathThroesSnapshot,
  content: ContentBundle,
  out: GameEvent[],
  opts?: DespawnSummonOptions,
): void {
  if (opts?.silent || inNullField(draft, demon.pos, demon.size)) return;
  if (demon.templateId !== FIEND_DEMON_ID && !demon.features.includes('fiendDeathThroes')) return;
  const slotLevel = demon.summon?.slotLevel ?? 6;
  const ownerId = demon.summon?.ownerId;
  const owner = ownerId !== undefined ? draft.entities[ownerId] : undefined;
  const dc =
    (owner ? spellSaveDc(draft, owner.id, content) : undefined) ??
    8 + (demon.summon?.spellMod ?? 0) + (demon.summon?.proficiency ?? 2);
  const radius = toMeters({ ft: 10 });
  const victimIds = Object.values(draft.entities)
    .filter(
      (target) =>
        target.id !== demon.id &&
        target.life.state !== 'dead' &&
        !target.fled &&
        !isProtectedNeutralNpc(target, content) &&
        !inNullField(draft, target.pos, target.size) &&
        !isBanished(draft, target, content) &&
        isEnclosedSphere(draft, target, content) === demon.enclosed &&
        creatureDistance(demon, target) <= radius + 1e-6 &&
        !wallBlocks(draft, content, demon.pos, target.pos, 'blocksProjectiles'),
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((target) => target.id);
  if (victimIds.length === 0) return;

  const rolled = rollDice(draft.rng, '2d10');
  const fullAmount = rolled.total + slotLevel;
  const parts: DamagePart[] = [{ dice: '2d10', rolls: rolled.rolls, bonus: slotLevel, type: 'fire' }];
  const event = { action: 'summonFiend', slotLevel };

  for (const vid of victimIds) {
    const victim = draft.entities[vid];
    if (!victim || victim.life.state === 'dead' || isBanished(draft, victim, content)) continue;
    const roll = rollSave(
      draft,
      {
        kind: 'save',
        who: vid,
        ...(ownerId !== undefined ? { source: ownerId } : {}),
        ability: 'dex',
        target: { kind: 'DC', value: dc },
        event,
      },
      content,
      out,
      opts?.hooks,
    );
    const liveVictim = draft.entities[vid];
    if (!liveVictim || liveVictim.life.state === 'dead') continue;
    const evasion = hasEvasion(draft, liveVictim, content);
    const success = roll.outcome === 'success' || roll.outcome === 'critSuccess';
    const amount = success
      ? evasion
        ? 0
        : Math.floor(fullAmount / 2)
      : evasion
        ? Math.floor(fullAmount / 2)
        : fullAmount;
    if (amount <= 0) continue;
    const liveOwner =
      ownerId !== undefined &&
      draft.entities[ownerId] &&
      isEnclosedSphere(draft, draft.entities[ownerId], content) === demon.enclosed
        ? ownerId
        : undefined;
    if (opts?.hooks?.damage) {
      opts.hooks.damage(
        draft,
        {
          target: vid,
          ...(liveOwner !== undefined ? { source: liveOwner } : {}),
          type: 'fire',
          amount,
          crit: false,
          parts,
        },
        {
          roles: { ...(liveOwner !== undefined ? { self: liveOwner, source: liveOwner } : {}), target: vid },
          event,
          slotLevel,
        },
        content,
        out,
      );
    } else {
      applyDamage(
        draft,
        vid,
        {
          ...(liveOwner !== undefined ? { source: liveOwner } : {}),
          amount,
          type: 'fire',
          crit: false,
          parts,
        },
        content,
        out,
        event,
        opts?.hooks,
      );
    }
  }
}

export function feyGuardianHazardOf(state: GameState, ownerId: EntityId): HazardInstance | undefined {
  return state.hazards.find(
    (h) => h.hazard === 'conjureFey' && (h.concentrationOf === ownerId || h.ownerId === ownerId),
  );
}

export function feyGuardianSlotLevel(actor: Creature, hazard: HazardInstance, explicit?: number): number {
  return explicit ?? actor.concentration?.slotLevel ?? hazard.slotLevel ?? 6;
}

/** Living, visible-from-spirit enemies within 5 feet of the Conjure Fey hazard, deterministically sorted. */
export function feyGuardianTargets(
  state: GameState,
  actor: Creature,
  hazard: HazardInstance,
  content: ContentBundle,
): Creature[] {
  return Object.values(state.entities)
    .filter(
      (target) =>
        target.id !== actor.id &&
        target.life.state === 'alive' &&
        !target.fled &&
        !isProtectedNeutralNpc(target, content) &&
        !isBanished(state, target, content) &&
        !isEnclosedSphere(state, target, content) &&
        relationOf(actor, target) === 'enemy' &&
        !charmedBy(actor, target.id, content) &&
        touchesHazard(target, target.pos, hazard, content, state) &&
        !wallBlocks(state, content, hazard.center, target.pos, 'blocksProjectiles'),
    )
    .sort(
      (a, b) =>
        flatDistance(a.pos, hazard.center) - flatDistance(b.pos, hazard.center) ||
        a.hp.current - b.hp.current ||
        (a.id < b.id ? -1 : 1),
    );
}

export function feyGuardianAttackRequest(
  _state: GameState,
  actor: Creature,
  hazard: HazardInstance,
  targetId: EntityId,
  _content: ContentBundle,
  explicitSlotLevel?: number,
): AttackRequest {
  const slotLevel = feyGuardianSlotLevel(actor, hazard, explicitSlotLevel);
  const dice = `${3 + Math.max(0, slotLevel - 6)}d12`;
  return {
    attacker: actor.id,
    target: targetId,
    action: 'feyGuardianStrike',
    kind: 'meleeSpell',
    weapon: { hand: 'main' },
    slotLevel,
    mastery: false,
    onHit: [
      {
        e: 'damage',
        type: 'psychic',
        amount: { sum: [{ dice }, { abilityMod: 'spellcasting' }] },
      },
      {
        e: 'applyStatus',
        to: 'target',
        status: 'conjureFeyFrightened',
        duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
      },
    ],
  };
}

/**
 * Executes the Conjure Fey spirit's melee spell attack against a target within 5 feet of its hazard.
 * Called on initial cast of `conjureFey` and after moving the hazard via `feyGuardianStrike`.
 */
export function resolveFeyGuardianStrike(
  draft: GameState,
  session: Session,
  actor: Creature,
  out: GameEvent[],
  opts?: { slotLevel?: number; targetId?: EntityId },
): AttackResult | undefined {
  if (actor.life.state !== 'alive') return undefined;
  const hazard = feyGuardianHazardOf(draft, actor.id);
  if (!hazard) return undefined;
  const candidates = feyGuardianTargets(draft, actor, hazard, session.content);
  const target =
    (opts?.targetId !== undefined ? candidates.find((c) => c.id === opts.targetId) : undefined) ?? candidates[0];
  if (!target) return undefined;
  const req = feyGuardianAttackRequest(draft, actor, hazard, target.id, session.content, opts?.slotLevel);
  return performAttack(draft, session, req, out);
}
