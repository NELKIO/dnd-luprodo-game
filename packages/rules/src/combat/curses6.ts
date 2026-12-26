/**
 * Tactical mechanics for Wave 2B 6th-level curse/control spells (`curses6`):
 * - Eyebite (`eyebite`, `eyebiteRepeat`, panicked out-of-sight end)
 * - Flesh to Stone (3-success / 3-failure end-of-turn Constitution save tracker)
 * - Otto's Irresistible Dance (`resistDance` action save retry)
 * - Mental Prison (`breakMentalPrison` 10d10 psychic shatter on move/melee/breach)
 * - True Seeing (`isIllusionBypassed` truesight bypass for `mirrorImage` AC bonus)
 * - Heroes' Feast (+2d10 max and current HP until long rest, reverted on removal)
 * - Tasha's Bubbling Cauldron (finite doses = spellcasting mod, min 1)
 * - Scatter (deterministic tactical multi-target teleportation: disperse / regroup)
 */

import { obscured, relationOf, senseRange } from '../conditions/predicates';
import { type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { isTeleportBlocked } from '../effects/handlers/move';
import { applyDamage } from '../effects/life';
import { emit } from '../events/emit';
import { abilityMod } from '../math/abilities';
import { evaluateDc } from '../math/dc';
import { abilityScore } from '../queries/abilities';
import { equippedItem, spellcastingAbility } from '../queries/creature';
import { rollDie } from '../rng/dice';
import { rollSave } from '../rolls/save';
import { creatureDistance, flatDistance, footprintRadius } from '../spatial/footprint';
import { groundHeightAt } from '../spatial/height';
import { hasLineOfSight } from '../spatial/los';
import { mapView } from '../spatial/mapView';
import { canLand } from '../spatial/nav';
import { wallBlocks } from '../spatial/walls';
import { applyStatus, removeStatusInstance } from '../statuses/apply';
import type { ContentBundle } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { GameEvent, RollOutcome } from '../types/events';
import type { Creature, GameState, StatusInstance } from '../types/state';
import { absentFromMap, suppressed } from './antimagic';
import { touchesHazard } from './hazards';

const EPS = 1e-6;

/** 32 deterministic unit directions on a normalized square perimeter (avoids trig variance across platforms). */
const DIRECTIONS: readonly { x: number; z: number }[] = (() => {
  const dirs: { x: number; z: number }[] = [];
  for (let k = -4; k < 4; k++) {
    dirs.push({ x: 4, z: k }, { x: -k, z: 4 }, { x: -4, z: -k }, { x: k, z: -4 });
  }
  return dirs.map((d) => {
    const n = Math.sqrt(d.x * d.x + d.z * d.z);
    return { x: d.x / n, z: d.z / n };
  });
})();

const FRONT_LINE_CLASSES = new Set(['barbarian', 'fighter', 'monk', 'paladin']);

function slotLevelOf(inst: StatusInstance): number | undefined {
  return typeof inst.params?.slotLevel === 'number' ? inst.params.slotLevel : undefined;
}

/**
 * Breaks `mentalPrison` when the trapped creature moves, is displaced, teleports,
 * makes a melee attack through the illusion, or deliberately breaches it.
 * Removes the status BEFORE dealing 10d10 psychic damage to avoid re-entrancy.
 */
export function breakMentalPrison(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectContext['hooks'],
): boolean {
  const c = draft.entities[who];
  if (!c || c.life.state === 'dead') return false;
  const inst = c.statuses.find((s) => s.statusId === 'mentalPrison' && !suppressed(draft, c, s, content));
  if (!inst) return false;

  const sourceId = inst.sourceId;
  const slotLevel = slotLevelOf(inst);
  removeStatusInstance(draft, who, inst.id, content, out);

  const event = { action: 'mentalPrison', ...(slotLevel !== undefined ? { slotLevel } : {}) };
  const ctx: EffectContext = {
    roles: { self: sourceId, source: sourceId, caster: sourceId, target: who },
    event,
    ...(slotLevel !== undefined ? { slotLevel } : {}),
    ...(hooks ? { hooks } : {}),
  };
  const rolled = rollDamage(
    { dice: '10d10' },
    valueContext(draft, content, ctx),
    draft.rng,
    false,
    'psychic',
    'mentalPrison',
  );
  if (hooks?.damage) {
    hooks.damage(
      draft,
      { target: who, source: sourceId, type: 'psychic', amount: rolled.total, crit: false, parts: rolled.parts },
      ctx,
      content,
      out,
    );
  } else {
    applyDamage(
      draft,
      who,
      { source: sourceId, type: 'psychic', amount: rolled.total, crit: false, parts: rolled.parts },
      content,
      out,
      event,
      hooks,
    );
  }
  return true;
}

/**
 * Resolves one end-of-turn Constitution save for `fleshToStone`.
 * 3 successes end the spell; 3 failures replace `fleshToStone` with `turnedToStone`
 * (keeping concentration alive so natural expiry turns it into permanent `petrified`).
 */
export function resolveFleshToStoneSave(
  draft: GameState,
  who: EntityId,
  inst: StatusInstance,
  outcome: RollOutcome,
  content: ContentBundle,
  out: GameEvent[],
): 'ended' | 'petrified' | 'pending' {
  const params: Record<string, string | number | boolean> = { ...(inst.params ?? {}) };
  const saved = outcome === 'success' || outcome === 'critSuccess';
  if (saved) {
    const successes = (typeof params.successes === 'number' ? params.successes : 0) + 1;
    params.successes = successes;
    inst.params = params;
    if (successes >= 3) {
      removeStatusInstance(draft, who, inst.id, content, out);
      return 'ended';
    }
    return 'pending';
  }
  const failures = (typeof params.failures === 'number' ? params.failures : 0) + 1;
  params.failures = failures;
  inst.params = params;
  if (failures >= 3) {
    const sourceId = inst.sourceId;
    const concHolder = inst.concentrationOf;
    const slotLevel = slotLevelOf(inst);
    const spellLevel = typeof params.spellLevel === 'number' ? params.spellLevel : undefined;
    const nextParams = {
      ...(slotLevel !== undefined ? { slotLevel } : {}),
      ...(spellLevel !== undefined ? { spellLevel } : {}),
    };
    // Apply turnedToStone BEFORE removing fleshToStone so untracking the latter does not drop concentration early.
    if (content.statuses.turnedToStone) {
      applyStatus(
        draft,
        who,
        'turnedToStone',
        {
          sourceId,
          ...(concHolder !== undefined
            ? { concentrationOf: concHolder, duration: 'concentration' as const }
            : { duration: 'permanent' as const }),
          ...(Object.keys(nextParams).length > 0 ? { params: nextParams } : {}),
        },
        content,
        out,
      );
    }
    removeStatusInstance(draft, who, inst.id, content, out);
    return 'petrified';
  }
  return 'pending';
}

/** Ends `eyebitePanicked` at the end of the panicked creature's turn when it cannot see the caster. */
export function checkEyebitePanickedEnd(
  draft: GameState,
  who: EntityId,
  inst: StatusInstance,
  content: ContentBundle,
  out: GameEvent[],
): boolean {
  if (inst.statusId !== 'eyebitePanicked') return false;
  const owner = draft.entities[who];
  if (!owner) return false;
  const src = draft.entities[inst.sourceId];
  const dist = src ? creatureDistance(owner, src) : Number.POSITIVE_INFINITY;
  if (!src || src.life.state === 'dead' || obscured(draft, content, owner, src.pos, dist)) {
    return removeStatusInstance(draft, who, inst.id, content, out);
  }
  return false;
}

/** Executes the `resistDance` action: a Wisdom save against the caster's spell save DC to end `ottoIrresistibleDance`. */
export function attemptResistDance(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectContext['hooks'],
): boolean {
  const c = draft.entities[who];
  if (!c) return false;
  const inst = c.statuses.find((s) => s.statusId === 'ottoIrresistibleDance');
  if (!inst) return false;
  const dc = evaluateDc(
    { spellSave: 'source' },
    { state: draft, content, roles: { self: who, target: who, source: inst.sourceId } },
  );
  const slotLevel = slotLevelOf(inst);
  const roll = rollSave(
    draft,
    {
      kind: 'save',
      who,
      source: inst.sourceId,
      ability: 'wis',
      target: { kind: 'DC', value: dc },
      event: { action: 'ottoIrresistibleDance', ...(slotLevel !== undefined ? { slotLevel } : {}) },
    },
    content,
    out,
    hooks,
  );
  if (roll.outcome === 'success' || roll.outcome === 'critSuccess') {
    removeStatusInstance(draft, who, inst.id, content, out);
    return true;
  }
  return false;
}

/** Applies the +2d10 max HP and current HP bonus when `heroesFeast` is first granted. */
export function applyHeroesFeastHp(draft: GameState, c: Creature, inst: StatusInstance, out: GameEvent[]): void {
  if (typeof inst.params?.hpBonus === 'number') return;
  const bonus = rollDie(draft.rng, 10) + rollDie(draft.rng, 10);
  inst.params = { ...(inst.params ?? {}), hpBonus: bonus };
  c.hp.max += bonus;
  if (c.life.state !== 'dead') {
    c.hp.current += bonus;
    if (c.life.state !== 'alive' && c.hp.current > 0) {
      c.life.state = 'alive';
      c.life.deathSaves = { s: 0, f: 0 };
    }
    emit(draft, out, { t: 'healed', target: c.id, amount: bonus });
  }
}

/** Reverts the max HP bonus when `heroesFeast` expires (e.g. on a long rest). */
export function revertHeroesFeastHp(c: Creature, inst: StatusInstance): void {
  if (typeof inst.params?.hpBonus !== 'number') return;
  c.hp.max = Math.max(1, c.hp.max - inst.params.hpBonus);
  c.hp.current = Math.min(c.hp.current, c.hp.max);
}

/** Initializes finite cauldron doses equal to the caster's spellcasting ability modifier (minimum 1). */
export function initCauldronDoses(state: GameState, c: Creature, inst: StatusInstance, content: ContentBundle): void {
  if (typeof inst.params?.doses === 'number') return;
  const ability = spellcastingAbility(c, content) ?? 'int';
  const doses = Math.max(1, abilityMod(abilityScore(state, c.id, content, ability)));
  inst.params = { ...(inst.params ?? {}), doses };
}

/** Consumes one cauldron dose; removes `tashaBubblingCauldron` when the last dose is drawn. */
export function consumeCauldronDose(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  out: GameEvent[],
): boolean {
  const c = draft.entities[who];
  if (!c) return false;
  const inst = c.statuses.find((s) => s.statusId === 'tashaBubblingCauldron');
  if (!inst) return false;
  const left = (typeof inst.params?.doses === 'number' ? inst.params.doses : 1) - 1;
  inst.params = { ...(inst.params ?? {}), doses: Math.max(0, left) };
  if (left <= 0) {
    removeStatusInstance(draft, who, inst.id, content, out);
  }
  return true;
}

/** True when `attackerId` has Truesight reaching `target`, bypassing illusory AC bonuses like `mirrorImage`. */
export function isIllusionBypassed(
  state: GameState,
  target: Creature,
  attackerId: EntityId | undefined,
  content: ContentBundle,
): boolean {
  if (attackerId === undefined) return false;
  const att = state.entities[attackerId];
  if (!att) return false;
  const truesight = senseRange(state, att, content, 'truesight');
  return truesight > 0 && creatureDistance(att, target) <= truesight + EPS;
}

function isFrontliner(state: GameState, c: Creature, content: ContentBundle): boolean {
  if (c.classes.some((cl) => FRONT_LINE_CLASSES.has(cl.classId))) return true;
  const main = equippedItem(state, c, 'mainHand', content)?.def.weapon;
  return main?.range === 'melee' && !equippedItem(state, c, 'ranged', content)?.def.weapon;
}

/**
 * Selects a deterministic, tactically useful landing position for `scatter` within `maxDist` of the caster.
 * - `disperse`: scatters enemies far from the caster and party, spread across distinct angles, preferring safe ground
 *   (or caster-owned damaging hazards when available) and avoiding enemy-owned hazards.
 * - `regroup`: gathers allies safely around the caster (frontliners slightly toward the nearest enemy, backliners behind),
 *   avoiding hazards and excessive clumping.
 */
export function scatterDestination(
  draft: GameState,
  target: Creature,
  caster: Creature | undefined,
  maxDist: number,
  mode: 'disperse' | 'regroup',
  ctx: EffectContext,
  content: ContentBundle,
): Vec3 | undefined {
  const origin = caster?.pos ?? target.pos;
  const radius = footprintRadius(target.size);
  const map = ctx.map ? mapView(ctx.map, draft) : undefined;
  const others = Object.values(draft.entities).filter(
    (o) => o.id !== target.id && o.life.state !== 'dead' && !absentFromMap(draft, o),
  );
  const allies = caster ? others.filter((o) => relationOf(caster, o) === 'ally') : [];
  const party = caster ? [caster, ...allies] : [target];
  const foes = caster ? others.filter((o) => relationOf(caster, o) === 'enemy') : [];

  const isValidSpot = (p: Vec3): boolean => {
    if (flatDistance(origin, p) > maxDist + EPS) return false;
    if (map) {
      if (p.x < radius || p.z < radius || p.x > map.def.size.w - radius || p.z > map.def.size.d - radius) return false;
      if (!canLand(map, p, radius)) return false;
      if (!hasLineOfSight(map, origin, p)) return false;
    }
    if (wallBlocks(draft, content, origin, p, 'blocksSight')) return false;
    if (caster && obscured(draft, content, caster, p, flatDistance(origin, p))) return false;
    if (isTeleportBlocked(draft, target, p, content)) return false;
    if (
      draft.hazards.some(
        (h) => content.hazards[h.hazard]?.blocksMovement === true && touchesHazard(target, p, h, content, draft),
      )
    ) {
      return false;
    }
    return !others.some(
      (o) => Math.abs(o.pos.y - p.y) < 1.5 && flatDistance(o.pos, p) < radius + footprintRadius(o.size) - EPS,
    );
  };

  if (ctx.point) {
    const manual = {
      x: ctx.point.x,
      z: ctx.point.z,
      y: map ? groundHeightAt(map, ctx.point.x, ctx.point.z) : ctx.point.y,
    };
    if (flatDistance(target.pos, manual) > EPS && isValidSpot(manual)) return manual;
  }

  const hazardScore = (p: Vec3): number => {
    let score = 0;
    for (const h of draft.hazards) {
      const def = content.hazards[h.hazard];
      if (!def || !touchesHazard(target, p, h, content, draft)) continue;
      const risky = Boolean(
        def.difficultTerrain || def.onEnter?.length || def.onTurnStart?.length || def.onTurnEnd?.length,
      );
      if (!risky) continue;
      if (mode === 'regroup') return -1000;
      const owner = h.ownerId !== undefined ? draft.entities[h.ownerId] : undefined;
      const damaging = Boolean(def.onEnter?.length || def.onTurnStart?.length || def.onTurnEnd?.length);
      if (caster && owner && (owner.id === caster.id || relationOf(caster, owner) === 'ally') && damaging) score += 4;
      else score -= 1000;
    }
    return score;
  };

  const radii =
    mode === 'disperse'
      ? (map ? [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, maxDist] : [6, 9, 12, 15, 18, 21, 24]).filter(
          (r) => r <= maxDist + EPS,
        )
      : [2, 3.5, 5, 7, 9, 12, 15, 18].filter((r) => r <= maxDist + EPS);

  const uniqueRadii = [...new Set(radii)];
  const frontliner = mode === 'regroup' && isFrontliner(draft, target, content);
  const nearestEnemy =
    mode === 'regroup' && foes.length > 0
      ? [...foes].sort((a, b) => flatDistance(origin, a.pos) - flatDistance(origin, b.pos))[0]
      : undefined;
  const casterEnemyDist = nearestEnemy ? flatDistance(origin, nearestEnemy.pos) : 0;

  let best: Vec3 | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const r of uniqueRadii) {
    for (const dir of DIRECTIONS) {
      const x = origin.x + dir.x * r;
      const z = origin.z + dir.z * r;
      const y = map ? groundHeightAt(map, x, z) : origin.y;
      const p: Vec3 = { x, y, z };
      if (flatDistance(target.pos, p) < EPS || !isValidSpot(p)) continue;

      let score = hazardScore(p);
      if (mode === 'disperse') {
        const minParty = Math.min(...party.map((m) => flatDistance(p, m.pos)));
        const minOtherFoe = foes.length > 0 ? Math.min(...foes.map((f) => flatDistance(p, f.pos))) : 0;
        const moveGain = flatDistance(p, target.pos);
        score += minParty + Math.min(minOtherFoe, 9) * 0.45 + Math.min(moveGain, 18) * 0.15;
        if (minParty < 3) score -= 50;
      } else {
        const distFromCaster = flatDistance(p, origin);
        const preferred = frontliner ? 3.5 : 4.5;
        score -= Math.abs(distFromCaster - preferred);
        if (nearestEnemy) {
          const dEnemy = flatDistance(p, nearestEnemy.pos);
          if (frontliner) {
            score += Math.max(-4, Math.min(4, casterEnemyDist - dEnemy)) * 0.6;
          } else {
            score += Math.max(-4, Math.min(6, dEnemy - casterEnemyDist)) * 0.8;
          }
        }
        if (allies.length > 0) {
          const minAlly = Math.min(...allies.map((a) => flatDistance(p, a.pos)));
          score += Math.min(minAlly, 4) * 0.25;
        }
      }

      if (score > bestScore + EPS) {
        bestScore = score;
        best = p;
      }
    }
  }
  return best;
}
