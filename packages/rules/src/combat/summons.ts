import { type PipelineHandler, valueContext } from '../effects/context';
import { emit } from '../events/emit';
import { abilityMod, toMeters } from '../math/abilities';
import { evaluateValue } from '../math/values';
import { isEnclosedSphere } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import { characterLevel, creaturePb, spellcastingAbility } from '../queries/creature';
import { distanceToPoint, flatDistance, footprintRadius } from '../spatial/footprint';
import { hasLineOfSight } from '../spatial/los';
import { canLand } from '../spatial/nav';
import { globeBlocksSpell, solidWallBlocks } from '../spatial/walls';
import { removeStatusInstance } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import { resolveDuration } from '../statuses/duration';
import { instantiateCreature } from '../story/storyEffects';
import type { ContentBundle } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { CombatState, Creature, GameState } from '../types/state';
import { absentFromMap, inNullField } from './antimagic';
import { applyFiendSpawnDefaults, type DespawnSummonOptions, triggerFiendDeathThroes } from './fiends6';

// Deterministic nearest-first grid around the click. No RNG consumed by placement.
const offsets = Array.from({ length: 17 * 17 }, (_, i) => ({ x: (i % 17) - 8, z: Math.floor(i / 17) - 8 })).sort(
  (a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z,
);
export function summonLanding(
  state: GameState,
  map: CompiledMap | undefined,
  center: Vec3,
  size: Creature['size'],
  caster: Creature,
  range: number,
  level?: number,
) {
  const r = footprintRadius(size);
  for (const off of offsets) {
    const p = { x: center.x + off.x * 1.5, y: center.y, z: center.z + off.z * 1.5 };
    if (distanceToPoint(caster, p) > range + 1e-6) continue;
    if (
      inNullField(state, p, size) ||
      (level !== undefined && globeBlocksSpell(state, caster.pos, p, level)) ||
      solidWallBlocks(state, p, p, r)
    )
      continue;
    if (map && (!canLand(map, p, r) || !hasLineOfSight(map, caster.pos, p, { toHeight: 0.9 }))) continue;
    if (
      !Object.values(state.entities).some(
        (c) =>
          !c.fled &&
          c.life.state !== 'dead' &&
          !absentFromMap(state, c) &&
          Math.abs(c.pos.y - p.y) < 1.5 &&
          flatDistance(c.pos, p) < r + footprintRadius(c.size) - 1e-6,
      )
    )
      return p;
  }
}

export function insertSummon(b: CombatState, c: Creature) {
  if (!c.summon || c.life.state === 'dead' || c.fled) return;
  if (b.order.some((x) => x.entityId === c.id)) return;
  const i = b.order.findIndex((x) => x.entityId === c.summon?.ownerId);
  const owner = b.order[i];
  if (!owner) return;
  b.order.splice(i + 1, 0, { ...owner, entityId: c.id });
  if (i < b.index) b.index++;
}

export const summonEffect: PipelineHandler<'summon'> = (draft, e, ctx, content, out) => {
  const actor = draft.entities[ctx.roles.self ?? ''];
  const controller = draft.entities[ctx.roles[e.controlledBy] ?? ''] ?? actor;
  const t = content.creatures[e.creature];
  if (!actor || !controller || !t || actor.life.state === 'dead') return;
  const sourceAction = ctx.event?.action ?? 'summon';
  const singleSpiritualWeapon = sourceAction === 'spiritualWeapon' || sourceAction === 'warBlessingWeapon';
  if (singleSpiritualWeapon)
    for (const c of Object.values(draft.entities)) {
      if (
        c.summon?.ownerId === actor.id &&
        (c.summon.sourceAction === 'spiritualWeapon' || c.summon.sourceAction === 'warBlessingWeapon')
      )
        despawnSummon(draft, c.id, content, out, { silent: true });
    }
  const count = Math.floor(evaluateValue(e.count ?? 1, valueContext(draft, content, ctx), draft.rng));
  const duration = resolveDuration(e.duration ?? 'permanent', ctx.roles, draft);
  const rounds =
    typeof duration === 'object'
      ? 'rounds' in duration
        ? duration.rounds
        : 'hours' in duration
          ? duration.hours * 600
          : undefined
      : undefined;
  const ability = spellcastingAbility(actor, content);
  const targeting = content.actions[sourceAction]?.targeting;
  const range = ctx.pointRange ?? (targeting?.type === 'point' ? toMeters(targeting.range) : Number.POSITIVE_INFINITY);
  for (let i = 0; i < count; i++) {
    const pos = summonLanding(
      draft,
      ctx.map,
      ctx.point ?? actor.pos,
      t.size,
      actor,
      range,
      ctx.slotLevel ?? content.actions[sourceAction]?.spell?.level,
    );
    if (!pos) break;
    // Recheck placement before replacing a reinforcement: the board may have changed since declaration.
    if (draft.combat && sourceAction === 'summonFey' && !ctx.concentrationOf) {
      for (const previous of Object.values(draft.entities)) {
        const summon = previous.summon;
        if (summon?.ownerId === actor.id && summon.sourceAction === sourceAction && !summon.concentrationOf)
          despawnSummon(draft, previous.id, content, out, { silent: true });
      }
    }
    const id = `summon:${actor.id}:${t.id}:${draft.seq}`;
    const c = instantiateCreature(draft, content, t, {
      id,
      pos,
      facing: actor.facing,
      faction: actor.faction,
      controller: controller.controller,
      summon: {
        ownerId: actor.id,
        sourceAction,
        ephemeral: sourceAction !== 'fingerOfDeath',
        ...(ctx.concentrationOf ? { concentrationOf: ctx.concentrationOf } : {}),
        ...(rounds !== undefined ? { expiresAtRound: (draft.combat?.round ?? 1) + rounds } : {}),
        ...(ctx.slotLevel !== undefined ? { slotLevel: ctx.slotLevel } : {}),
        spellMod: ability ? abilityMod(abilityScore(draft, actor.id, content, ability)) : 0,
        proficiency: creaturePb(actor, content),
        ...(t.id === 'guardianOfFaith' || sourceAction === 'guardianOfFaith' ? { damagePool: 60 } : {}),
      },
    });
    if (t.id === 'arcaneHand') c.hp.current = c.hp.max = actor.hp.max;
    if (
      sourceAction === 'summonAberration' &&
      !ctx.concentrationOf &&
      actor.statuses.some((s) => s.statusId === 'createThrall')
    )
      c.hp.temp = Math.max(
        c.hp.temp,
        (actor.classes.find((cl) => cl.classId === 'warlock')?.level ?? 0) +
          abilityMod(abilityScore(draft, actor.id, content, 'cha')),
      );
    if (sourceAction === 'summonTrainedBeast') {
      const bonusHp = 4 * Math.max(0, characterLevel(actor) - 7);
      c.hp.max += bonusHp;
      c.hp.current += bonusHp;
    }
    if (ctx.slotLevel !== undefined && t.summonScaling?.hpPerSlotAbove) {
      const extraSlots = Math.max(0, ctx.slotLevel - t.summonScaling.baseSlotLevel);
      const bonusHp = t.summonScaling.hpPerSlotAbove * extraSlots;
      if (bonusHp > 0) {
        c.hp.max += bonusHp;
        c.hp.current += bonusHp;
      }
    }
    applyFiendSpawnDefaults(draft, c, content, out);
    if (draft.combat) insertSummon(draft.combat, c);
    emit(draft, out, { t: 'spawned', who: id });
    emit(draft, out, { t: 'flag', key: `spawn:spawn:${id}`, value: true });
  }
};

export function despawnSummon(
  draft: GameState,
  id: EntityId,
  content: ContentBundle,
  out: GameEvent[],
  opts?: DespawnSummonOptions,
) {
  const c = draft.entities[id];
  if (!c?.summon) return;
  const summon = { ...c.summon };
  const holder = summon.concentrationOf;
  const deathThroesTarget = {
    id: c.id,
    templateId: c.templateId,
    features: [...c.features],
    pos: { ...c.pos },
    size: c.size,
    summon,
    enclosed: isEnclosedSphere(draft, c, content),
  };
  delete c.summon;
  endConcentration(draft, id, content, out);
  for (const other of Object.values(draft.entities)) {
    if (other.summon?.ownerId === id && other.summon.sourceAction !== 'fingerOfDeath')
      despawnSummon(draft, other.id, content, out, opts);
    for (const inst of [...other.statuses])
      if (other === c || inst.sourceId === id) removeStatusInstance(draft, other.id, inst.id, content, out);
  }
  for (const item of [...c.inventory, ...Object.values(c.equipment)]) delete draft.items[item];
  delete draft.entities[id];
  if (draft.paths) delete draft.paths[id];
  const b = draft.combat;
  if (b) {
    const i = b.order.findIndex((x) => x.entityId === id);
    if (i >= 0) {
      b.order.splice(i, 1);
      // For a removed active actor advanceTurn resumes immediately after its predecessor.
      if (i <= b.index) b.index--;
    }
    if (b.groupDone) b.groupDone = b.groupDone.filter((x) => x !== id);
    if (b.groupTurns) delete b.groupTurns[id];
    delete b.turn.reactionUsed[id];
    for (const turn of Object.values(b.groupTurns ?? {})) delete turn.reactionUsed[id];
  }
  emit(draft, out, { t: 'despawned', who: id });
  emit(draft, out, { t: 'flag', key: `spawn:despawn:${id}`, value: true });
  triggerFiendDeathThroes(draft, deathThroesTarget, content, out, opts);
  if (holder && !Object.values(draft.entities).some((x) => x.summon?.concentrationOf === holder))
    endConcentration(draft, holder, content, out);
}
