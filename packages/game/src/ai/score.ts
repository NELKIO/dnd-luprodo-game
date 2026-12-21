/**
 * Генерация и оценка тактических кандидатов хода для одного существа.
 * Чистые детерминированные эвристики (без генератора случайностей, системных часов и зашитых ID существ).
 */
import type {
  ActionDef,
  Command,
  CompiledMap,
  ContentBundle,
  Creature,
  Effect,
  EntityId,
  GameState,
  TargetSpec,
  ValidateOptions,
  Vec3,
} from '@luprodo/rules';
import {
  actionsAllowed,
  activeStatusIds,
  canSeeThroughHidden,
  creatureDistance,
  effectiveAction,
  findPath,
  flatDistance,
  footprintRadius,
  groundHeightAt,
  HIGH_GROUND_MIN_DELTA,
  heightDelta,
  leavingReachProvokes,
  mapView,
  movementCost,
  queries,
  relationOf,
  targetCount,
  toMeters,
  touchesHazard,
  validateAction,
} from '@luprodo/rules';
import { damageOf, healOf, saveFailChance } from '../client/common';
import {
  actionIds,
  actionRange,
  actionReasons,
  approachPoint,
  areaTargets,
  atPosition,
  attackOf,
  attackPreview,
  type Context,
  dcOf,
  EPS,
  planPath,
  ring,
  usableItems,
} from '../rulesAdapter';
import {
  type ActionRole,
  allOutcomes,
  classifyAction,
  dealsFireDamage,
  hasControlEffect,
  inferProfile,
  isOffensiveRole,
  isRangedAction,
  type TacticalProfile,
} from './tactics';

const VALUABLE_CONCENTRATION = new Set([
  'haste',
  'spiritGuardians',
  'moonbeam',
  'callLightning',
  'hungerOfHadar',
  'hypnoticPattern',
  'holdPerson',
  'web',
  'entangle',
  'bless',
  'shieldOfFaith',
  'spiritualWeapon',
  'faerieFire',
]);

const NO_RECAST_STATUSES = new Set(['faerieFire', 'hypnotized', 'holdPerson', 'restrained', 'spiritGuardians']);

function hasActiveConcentrationValue(s: GameState, actor: Creature): 'neverBreak' | 'valuable' | 'none' {
  const conc = actor.concentration;
  if (!conc) return 'none';
  // Haste при срыве накладывает lethargic — НИКОГДА не перезаписываем концентрацию на haste.
  if (conc.actionId === 'haste') return 'neverBreak';
  if (conc.actionId === 'hex' || conc.actionId === 'huntersMark') {
    const liveTarget = Object.values(s.entities).some(
      (c) =>
        !c.fled &&
        c.life.state === 'alive' &&
        c.statuses.some(
          (st) => st.statusId === conc.actionId && (st.concentrationOf === actor.id || st.sourceId === actor.id),
        ),
    );
    return liveTarget ? 'valuable' : 'none';
  }
  if (VALUABLE_CONCENTRATION.has(conc.actionId)) {
    const activeStatus =
      conc.statusIds.length > 0 &&
      Object.values(s.entities).some(
        (c) =>
          !c.fled &&
          c.life.state === 'alive' &&
          c.statuses.some((st) => conc.statusIds.includes(st.statusId) && st.concentrationOf === actor.id),
      );
    const activeHazard = s.hazards.some((h) => h.concentrationOf === actor.id);
    const activeGrant = (actor.grantedActions ?? []).some((g) => g.concentrationOf === actor.id);
    const activeSummon = Object.values(s.entities).some(
      (c) => c.summon?.concentrationOf === actor.id && c.life.state === 'alive',
    );
    if (activeStatus || activeHazard || activeGrant || activeSummon) return 'valuable';
  }
  return 'none';
}

function nonDamageControlStatuses(def: ActionDef): string[] {
  const outcomes = allOutcomes(def);
  if (outcomes.some((e) => e.e === 'damage')) return [];
  return [
    ...new Set(
      outcomes
        .filter(
          (e): e is Extract<Effect, { e: 'applyStatus' }> => e.e === 'applyStatus' && NO_RECAST_STATUSES.has(e.status),
        )
        .map((e) => e.status),
    ),
  ];
}

export interface ScoredCandidate {
  cmd: Command;
  score: number;
  tag: string;
}

interface UsableAction {
  def: ActionDef;
  role: ActionRole;
  opts: ValidateOptions;
  slotLevel?: number;
  variant?: string;
  itemId?: string;
}

const MAX_APPROACH_TARGETS = 3;

const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function samePos(a: Vec3, b: Vec3): boolean {
  return Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.z - b.z) < 1e-4;
}

function lowestSlotLevel(c: Creature, minLevel: number): number | undefined {
  const slots = c.resources.spellSlot?.byLevel ?? [];
  for (let lvl = minLevel; lvl <= slots.length; lvl++) {
    if ((slots[lvl - 1] ?? 0) > 0) return lvl;
  }
  return undefined;
}

function makeActionCmd(actor: EntityId, u: UsableAction, targets: TargetSpec): Command {
  return {
    t: 'useAction',
    actor,
    action: u.def.id,
    targets,
    ...(u.variant !== undefined ? { variant: u.variant } : {}),
    ...(u.slotLevel !== undefined ? { slotLevel: u.slotLevel } : {}),
    ...(u.itemId !== undefined ? { itemId: u.itemId } : {}),
  };
}

function enumerateActions(s: GameState, actor: Creature, content: ContentBundle): UsableAction[] {
  const out: UsableAction[] = [];

  const tryPush = (raw: ActionDef, variant?: string, itemId?: string) => {
    const def = variant ? effectiveAction(raw, { variant }, actor) : raw;
    let slotLevel: number | undefined;
    if (def.costs?.some((c) => c.res === 'spellSlot')) {
      slotLevel = lowestSlotLevel(actor, def.spell?.level ?? 1);
      if (slotLevel === undefined) return;
    }
    const opts: ValidateOptions = {
      ...(variant !== undefined ? { variant } : {}),
      ...(slotLevel !== undefined ? { slotLevel } : {}),
      ...(itemId !== undefined ? { itemId } : {}),
    };
    if (actionReasons(s, actor.id, def.id, content, opts).length > 0) return;
    const role = classifyAction(s, actor, def, content, itemId);
    out.push({
      def,
      role,
      opts,
      ...(slotLevel !== undefined ? { slotLevel } : {}),
      ...(variant !== undefined ? { variant } : {}),
      ...(itemId !== undefined ? { itemId } : {}),
    });
  };

  for (const id of actionIds(s, actor, content)) {
    const raw = content.actions[id];
    if (!raw || raw.tags.includes('item')) continue;

    if (raw.variants && raw.variants.length > 0) {
      // Если действие снимает захват, выбираем вариант с наибольшим бонусом проверки.
      if (raw.resolution.kind === 'abilityCheck' && raw.outcomes.onCheckSuccess?.some((e) => e.e === 'removeStatus')) {
        let bestVar = raw.variants[0]?.id;
        let bestBonus = Number.NEGATIVE_INFINITY;
        for (const v of raw.variants) {
          const eff = effectiveAction(raw, { variant: v.id }, actor);
          if (eff.resolution.kind === 'abilityCheck') {
            const b = queries.checkBonus(s, actor.id, content, eff.resolution.ability, eff.resolution.skill);
            if (b > bestBonus) {
              bestBonus = b;
              bestVar = v.id;
            }
          }
        }
        if (bestVar) tryPush(raw, bestVar);
        continue;
      }

      // Паладин: перебираем базовый вариант (5 ХП) и все доступные варианты Lay on Hands для точного подбора лечения.
      if (raw.id === 'layOnHands') {
        tryPush(raw);
        for (const v of raw.variants) tryPush(raw, v.id);
        continue;
      }

      // Друид: Круг Луны выбирает Лютого волка, остальные — Волка.
      if (raw.id === 'wildShape') {
        if (actionReasons(s, actor.id, raw.id, content, { variant: 'direWolf' }).length === 0) {
          tryPush(raw, 'direWolf');
        } else {
          tryPush(raw, 'wolf');
        }
        continue;
      }

      // Дубинка: предпочитаем урон силовым полем, иначе дробящий.
      if (raw.id === 'shillelagh') {
        if (actionReasons(s, actor.id, raw.id, content, { variant: 'force' }).length === 0) {
          tryPush(raw, 'force');
        } else {
          tryPush(raw, 'bludgeoning');
        }
        continue;
      }

      // Проверяем варианты, если среди них есть лечение или урон (например, Divine Spark, Chromatic Orb).
      let addedHeal = false;
      let addedOffense = false;
      for (const v of raw.variants) {
        const eff = effectiveAction(raw, { variant: v.id }, actor);
        const role = classifyAction(s, actor, eff, content);
        if (role === 'heal' && !addedHeal) {
          tryPush(raw, v.id);
          addedHeal = true;
        } else if (isOffensiveRole(role) && !addedOffense) {
          tryPush(raw, v.id);
          addedOffense = true;
        }
      }
      if (!addedHeal && !addedOffense) {
        const baseRole = classifyAction(s, actor, raw, content);
        if (baseRole !== 'other') tryPush(raw);
      }
      continue;
    }

    tryPush(raw);
  }

  for (const { action, ids } of usableItems(s, actor, content)) {
    const raw = content.actions[action];
    const first = ids[0];
    if (raw && first) tryPush(raw, undefined, first);
  }

  return out;
}

/** Приоритет цели для фокусировки огня: раненые, хрупкие, концентрирующиеся, заклинатели. */
function targetFocusBonus(s: GameState, target: Creature, expectedDmg: number, content: ContentBundle): number {
  const ac = queries.ac(s, target.id, content);
  const hpRatio = target.hp.current / Math.max(1, target.hp.max);
  let bonus = 0;
  if (expectedDmg >= target.hp.current * 0.85) bonus += 28;
  else if (target.hp.current <= 8) bonus += 14;
  bonus += (1 - hpRatio) * 22;
  bonus += Math.max(0, 17 - ac) * 1.4;
  bonus += Math.max(0, 28 - target.hp.max) * 0.55;
  if (target.concentration) bonus += 14;
  if ((target.resources.spellSlot?.max ?? 0) > 0) bonus += 7;
  return bonus;
}

function targetPriorityValue(s: GameState, actor: Creature, target: Creature, content: ContentBundle): number {
  const dist = creatureDistance(actor, target);
  return targetFocusBonus(s, target, 8, content) - dist * 1.1;
}

function isPinnedInMelee(actor: Creature, hostiles: Creature[]): boolean {
  return hostiles.some(
    (e) => e.life.state === 'alive' && Math.abs(actor.pos.y - e.pos.y) < 1.5 && creatureDistance(actor, e) <= 1.85,
  );
}

function hasHighGroundOver(pos: Vec3, hostiles: Creature[]): boolean {
  return hostiles.some((e) => heightDelta(pos, e.pos) >= HIGH_GROUND_MIN_DELTA - EPS);
}

/** Точки-цели для AoE-действий: позиции врагов, середины пар и сдвинутые углы для обхода союзников. */
function aoeCandidatePoints(
  origin: Vec3,
  t: Extract<ActionDef['targeting'], { type: 'area' }>,
  hostiles: Creature[],
  allies: Creature[],
  map: CompiledMap,
): Vec3[] {
  const size = toMeters(t.size);
  const maxDist = t.origin === 'self' ? size + 2.5 : toMeters(t.range ?? t.size) + 1;
  const near = hostiles.filter((e) => flatDistance(origin, e.pos) <= maxDist);
  if (near.length === 0) return [];

  const raw: Vec3[] = [];
  const push = (x: number, z: number, yHint: number) => {
    const y = groundHeightAt(map, x, z);
    raw.push({ x, y: Number.isFinite(y) ? y : yHint, z });
  };

  for (const e of near) push(e.pos.x, e.pos.z, e.pos.y);

  for (let i = 0; i < near.length; i++) {
    const a = near[i] as Creature;
    for (let j = i + 1; j < near.length; j++) {
      const b = near[j] as Creature;
      if (flatDistance(a.pos, b.pos) <= size * 1.45) {
        push((a.pos.x + b.pos.x) / 2, (a.pos.z + b.pos.z) / 2, (a.pos.y + b.pos.y) / 2);
      }
    }
  }

  // Дополнительные углы конуса/линии для аккуратного обхода союзников.
  if (t.origin === 'self' && allies.length > 0) {
    const angles = [-0.45, -0.25, 0.25, 0.45];
    for (const e of near) {
      const dx = e.pos.x - origin.x;
      const dz = e.pos.z - origin.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      for (const a of angles) {
        const c = Math.cos(a);
        const sn = Math.sin(a);
        push(origin.x + (dx * c - dz * sn), origin.z + (dx * sn + dz * c), e.pos.y);
      }
    }
  } else if (t.origin === 'point' && allies.length > 0) {
    for (const e of near) {
      for (const al of allies) {
        const d = flatDistance(e.pos, al.pos);
        if (d > 0.1 && d < size + 2) {
          const ux = (e.pos.x - al.pos.x) / d;
          const uz = (e.pos.z - al.pos.z) / d;
          const shift = Math.min(size * 0.65, 2.0);
          push(e.pos.x + ux * shift, e.pos.z + uz * shift, e.pos.y);
        }
      }
    }
  }

  // Грубая дедупликация по сетке 0.5 м.
  const seen = new Set<string>();
  const dedup: Vec3[] = [];
  for (const p of raw) {
    const k = `${Math.round(p.x * 2)},${Math.round(p.z * 2)}`;
    if (!seen.has(k)) {
      seen.add(k);
      dedup.push(p);
    }
  }
  return dedup;
}

interface BurstPropInfo {
  id: string;
  pos: Vec3;
  hostilesHit: number;
  alliesHit: number;
}

function findUsefulBurstProps(s: GameState, actor: Creature, ctx: Context): BurstPropInfo[] {
  const out: BurstPropInfo[] = [];
  for (const p of ctx.map.def.props) {
    if (s.props[p.id]?.destroyed) continue;
    const burstId = ctx.content.props?.[p.kind]?.breakable?.burst;
    if (!burstId) continue;
    const burstDef = ctx.content.actions[burstId];
    if (burstDef?.targeting.type !== 'area') continue;
    const area = areaTargets(s, actor, burstDef.targeting, { point: p.pos }, ctx, true);
    if (!area) continue;
    let hostilesHit = 0;
    let alliesHit = 0;
    for (const tid of area.targets) {
      const target = s.entities[tid];
      if (!target || target.life.state === 'dead') continue;
      const rel = relationOf(actor, target);
      if (rel === 'enemy') hostilesHit++;
      else if (rel === 'ally' || rel === 'self' || rel === 'neutral') alliesHit++;
    }
    if (hostilesHit > 0 && alliesHit === 0) {
      out.push({ id: p.id, pos: p.pos, hostilesHit, alliesHit });
    }
  }
  return out;
}

/** Оценивает все легальные атакующие/AoE/бочковые действия из конкретной позиции `pos`. */
function evaluateOffenseFrom(
  s: GameState,
  actor: Creature,
  pos: Vec3,
  actions: UsableAction[],
  hostiles: Creature[],
  allies: Creature[],
  burstProps: BurstPropInfo[],
  profile: TacticalProfile,
  ctx: Context,
): ScoredCandidate[] {
  const { content, map } = ctx;
  const atOrigin = samePos(pos, actor.pos);
  const simS = atOrigin ? s : atPosition(s, actor, pos);
  const simActor = simS.entities[actor.id] as Creature;
  const activeBurstProps = atOrigin ? burstProps : findUsefulBurstProps(simS, simActor, ctx);
  const isRangedOrCaster = profile === 'ranged' || profile === 'caster';
  const elevated = hasHighGroundOver(pos, hostiles);
  const concValue = hasActiveConcentrationValue(simS, simActor);
  const simActorStatuses = activeStatusIds(simActor, content);
  const out: ScoredCandidate[] = [];

  for (const u of actions) {
    if (!isOffensiveRole(u.role)) continue;
    const def = u.def;
    if (def.id === 'fogCloud') continue;
    if (def.spell?.concentration && concValue !== 'none') continue;
    if (def.id === 'spiritGuardians' && simActorStatuses.has('spiritGuardians')) continue;
    const controlStatuses = nonDamageControlStatuses(def);
    const t = def.targeting;
    const slotPenalty = (u.slotLevel ?? 0) * 3.5;
    const bonusBonus = def.economy === 'bonus' ? 6 : 0;

    if (t.type === 'area') {
      const specs: TargetSpec[] =
        t.origin === 'self' && t.shape === 'emanation'
          ? [{}]
          : aoeCandidatePoints(pos, t, hostiles, allies, map).map((point) => ({ point }));

      let bestAoe: ScoredCandidate | null = null;
      for (const spec of specs) {
        const area = areaTargets(simS, simActor, t, spec, ctx);
        if (!area || area.targets.length === 0) continue;
        const hTargets: Creature[] = [];
        let alliesHit = 0;
        let forbiddenHit = false;
        for (const tid of area.targets) {
          const target = simS.entities[tid];
          if (!target || target.life.state === 'dead') continue;
          const rel = relationOf(simActor, target);
          if (rel === 'enemy') hTargets.push(target);
          else if (rel === 'self' || rel === 'neutral') forbiddenHit = true;
          else if (rel === 'ally') {
            if (target.life.state === 'downed' || target.life.state === 'stable') forbiddenHit = true;
            else alliesHit++;
          }
        }
        if (forbiddenHit || hTargets.length === 0) continue;
        const freshTargets =
          controlStatuses.length > 0
            ? hTargets.filter((target) => {
                const stIds = activeStatusIds(target, content);
                return !controlStatuses.every((st) => stIds.has(st));
              })
            : hTargets;
        if (freshTargets.length === 0) continue;
        if (!validateAction(simS, actor.id, def.id, spec, u.opts, content, map).ok) continue;

        const dmg = damageOf(simS, content, actor.id, def, freshTargets[0]?.id, u.slotLevel);
        let score = 0;
        for (const target of freshTargets) {
          let expected = 0;
          if (def.resolution.kind === 'save') {
            const dc = dcOf(simS, actor.id, def.resolution.dc, content);
            const fail = saveFailChance(simS, target.id, content, def.resolution.ability, dc);
            if (dmg) expected = dmg.avg * (fail + (def.outcomes.onSaveSuccess === 'half' ? (1 - fail) * 0.5 : 0));
            if (hasControlEffect(def)) score += fail * 14;
          } else if (dmg) {
            expected = dmg.avg;
          }
          score += expected * 2.2 + targetFocusBonus(simS, target, expected, content) * 0.65;
        }
        score += (freshTargets.length - 1) * 20;
        const burstAllies = new Set<EntityId>();
        let hasSafeBurst = false;
        let forbiddenBurst = false;
        for (const p of area.props) {
          const burstId = content.props?.[p.kind]?.breakable?.burst;
          const burstDef = burstId ? content.actions[burstId] : undefined;
          if (burstDef?.targeting.type !== 'area') continue;
          const burstArea = areaTargets(simS, simActor, burstDef.targeting, { point: p.pos }, ctx, true);
          if (!burstArea) continue;
          let hitsAlly = false;
          for (const tid of burstArea.targets) {
            const target = simS.entities[tid];
            if (!target || target.life.state === 'dead') continue;
            const rel = relationOf(simActor, target);
            if (rel === 'self' || rel === 'neutral') {
              forbiddenBurst = true;
              hitsAlly = true;
            } else if (rel === 'ally') {
              if (target.life.state === 'downed' || target.life.state === 'stable') forbiddenBurst = true;
              else burstAllies.add(tid);
              hitsAlly = true;
            }
          }
          if (!hitsAlly) hasSafeBurst = true;
        }
        if (forbiddenBurst) continue;
        if (hasSafeBurst && alliesHit === 0 && burstAllies.size === 0) score += 12;
        const totalAlliesHit = alliesHit + burstAllies.size;
        const allyPenalty = Math.max(220, (dmg?.avg ?? 0) * 4);
        score -= totalAlliesHit * allyPenalty;
        score += bonusBonus - slotPenalty;
        if (totalAlliesHit > 0 && score <= 12) continue;

        if (!bestAoe || score > bestAoe.score) {
          bestAoe = { cmd: makeActionCmd(actor.id, u, spec), score, tag: `aoe:${def.id}` };
        }
      }
      if (bestAoe && bestAoe.score > 0) out.push(bestAoe);
      continue;
    }

    if (def.id === 'moveMoonbeam' && t.type === 'point') {
      const beam = simS.hazards.find((h) => h.hazard === 'moonbeam' && h.concentrationOf === actor.id);
      if (!beam) continue;
      const maxRange = toMeters({ ft: 60 }) + beam.radius + 1;
      const near = hostiles.filter((e) => flatDistance(beam.center, e.pos) <= maxRange);
      const pts: Vec3[] = [];
      const seenPts = new Set<string>();
      const pushPt = (x: number, z: number, yHint: number) => {
        const k = `${Math.round(x * 2)},${Math.round(z * 2)}`;
        if (seenPts.has(k)) return;
        seenPts.add(k);
        const y = groundHeightAt(map, x, z);
        pts.push({ x, y: Number.isFinite(y) ? y : yHint, z });
      };
      for (const e of near) pushPt(e.pos.x, e.pos.z, e.pos.y);
      for (let i = 0; i < near.length; i++) {
        const a = near[i] as Creature;
        for (let j = i + 1; j < near.length; j++) {
          const b = near[j] as Creature;
          if (flatDistance(a.pos, b.pos) <= beam.radius * 2) {
            pushPt((a.pos.x + b.pos.x) / 2, (a.pos.z + b.pos.z) / 2, (a.pos.y + b.pos.y) / 2);
          }
        }
      }
      const dc = queries.spellSaveDc(simS, actor.id, content) ?? 13;
      const avgDice = (beam.slotLevel ?? 2) * 5.5;
      let bestBeam: ScoredCandidate | null = null;
      for (const point of pts) {
        if (!validateAction(simS, actor.id, def.id, { point }, u.opts, content, map).ok) continue;
        const moved = { ...beam, center: point };
        const enemiesHit: Creature[] = [];
        let forbidden = false;
        for (const c of Object.values(simS.entities)) {
          if (c.fled || c.life.state === 'dead') continue;
          if (!touchesHazard(c, c.pos, moved, content)) continue;
          const rel = relationOf(simActor, c);
          if (rel === 'enemy') enemiesHit.push(c);
          else forbidden = true;
        }
        if (forbidden || enemiesHit.length === 0) continue;
        let score = 0;
        let hitsNewEnemy = 0;
        for (const target of enemiesHit) {
          if (touchesHazard(target, target.pos, beam, content)) continue;
          hitsNewEnemy++;
          const fail = saveFailChance(simS, target.id, content, 'con', dc);
          const expected = avgDice * (fail + (1 - fail) * 0.5);
          score += expected * 2.2 + targetFocusBonus(simS, target, expected, content) * 0.65;
        }
        if (hitsNewEnemy === 0) continue;
        score += (hitsNewEnemy - 1) * 18 + 10;
        if (!bestBeam || score > bestBeam.score) {
          bestBeam = { cmd: makeActionCmd(actor.id, u, { point }), score, tag: 'moveMoonbeam' };
        }
      }
      if (bestBeam && bestBeam.score > 0) out.push(bestBeam);
      continue;
    }

    if (t.type !== 'creature') continue;

    const count = targetCount(simS, def, actor.id, content);
    const dmgBase = damageOf(simS, content, actor.id, def, undefined, u.slotLevel);
    const ranged = isRangedAction(simS, simActor, def, content, u.itemId);

    // 1. Взрывные бочки рядом с врагами.
    if (activeBurstProps.length > 0 && (ranged || def.tags.includes('attack'))) {
      const fire = dealsFireDamage(def);
      for (const bp of activeBurstProps) {
        if (!validateAction(simS, actor.id, def.id, { props: [bp.id] }, u.opts, content, map).ok) continue;
        let score = bp.hostilesHit * 26 + (fire ? 14 : 0) + bonusBonus - slotPenalty;
        if (isRangedOrCaster && elevated && ranged) score += 20;
        out.push({
          cmd: makeActionCmd(actor.id, u, { props: [bp.id] }),
          score,
          tag: `barrel:${def.id}:${bp.id}`,
        });
      }
    }

    // 2. Атаки и заклинания по существам.
    for (const target of hostiles) {
      if (controlStatuses.length > 0) {
        const targetStatuses = activeStatusIds(target, content);
        if (controlStatuses.every((st) => targetStatuses.has(st))) continue;
      }
      let entities: EntityId[];
      if (count <= 1) {
        entities = [target.id];
      } else if (t.distinct) {
        entities = [target.id];
        for (const other of hostiles) {
          if (entities.length >= count) break;
          if (other.id === target.id) continue;
          if (validateAction(simS, actor.id, def.id, { entities: [...entities, other.id] }, u.opts, content, map).ok) {
            entities.push(other.id);
          }
        }
      } else {
        // Например, Magic Missile / Scorching Ray: фокусируемся, но лишние заряды не тратим впустую.
        const singleAvg = dmgBase?.avg ?? 3.5;
        const neededToKill = Math.max(1, Math.ceil((target.hp.current + 1) / Math.max(1, singleAvg)));
        const onPrimary = Math.min(count, neededToKill);
        entities = Array.from({ length: onPrimary }, () => target.id);
        if (entities.length < count) {
          const secondary = hostiles.find(
            (o) =>
              o.id !== target.id &&
              validateAction(simS, actor.id, def.id, { entities: [o.id] }, u.opts, content, map).ok,
          );
          while (entities.length < count) entities.push(secondary ? secondary.id : target.id);
        }
      }

      if (!validateAction(simS, actor.id, def.id, { entities }, u.opts, content, map).ok) continue;

      const dmg = damageOf(simS, content, actor.id, def, target.id, u.slotLevel) ?? dmgBase;
      const preview = attackPreview(simS, simActor, target, def, ctx, u.itemId);
      let expectedDmg = 0;
      let extraScore = 0;

      if (preview) {
        const hits = count > 1 ? entities.length : preview.count;
        expectedDmg = (dmg?.avg ?? 4) * preview.chance * hits;
        if (preview.elevation > 0) extraScore += 10;
        if (preview.pinned && ranged) extraScore -= 4;
      } else if (def.resolution.kind === 'save') {
        const dc = dcOf(simS, actor.id, def.resolution.dc, content);
        const fail = saveFailChance(simS, target.id, content, def.resolution.ability, dc);
        if (dmg) expectedDmg = dmg.avg * (fail + (def.outcomes.onSaveSuccess === 'half' ? (1 - fail) * 0.5 : 0));
        if (hasControlEffect(def)) extraScore += fail * 20;
      } else if (dmg) {
        expectedDmg = dmg.avg * entities.length;
      } else if (def.id === 'hex' || def.id === 'huntersMark') {
        const moveId = def.id === 'hex' ? 'moveHex' : 'moveHuntersMark';
        if (
          concValue !== 'none' ||
          actions.some((x) => x.def.id === moveId) ||
          target.statuses.some((st) => st.statusId === def.id && st.sourceId === actor.id)
        ) {
          continue;
        }
        extraScore += 18;
      } else if (def.id === 'moveHex' || def.id === 'moveHuntersMark') {
        const markStatus = def.id === 'moveHex' ? 'hex' : 'huntersMark';
        if (target.statuses.some((st) => st.statusId === markStatus && st.sourceId === actor.id)) {
          continue;
        }
        extraScore += 32;
      }

      if (hasControlEffect(def) && preview) extraScore += 4 * preview.chance;

      let score =
        expectedDmg * 2.2 +
        targetFocusBonus(simS, target, expectedDmg, content) +
        extraScore +
        bonusBonus -
        slotPenalty;
      if (isRangedOrCaster && elevated && ranged) score += 26;
      if (profile === 'ranged' && ranged) score += 4;
      if (profile === 'melee' && !ranged && def.tags.includes('weapon')) score += 2;

      out.push({
        cmd: makeActionCmd(actor.id, u, { entities }),
        score,
        tag: `off:${def.id}:${target.id}`,
      });
    }
  }

  return out;
}

/** Находит самую дальнюю достижимую точку вдоль пути в пределах `budget`, без наложения на существ. */
function partialDestination(s: GameState, actor: Creature, points: Vec3[], budget: number, ctx: Context): Vec3 | null {
  if (points.length < 2) return null;
  const others = Object.values(s.entities).filter((o) => o.id !== actor.id && !o.fled && o.life.state !== 'dead');
  const rad = footprintRadius(actor.size);
  const fits = (p: Vec3) =>
    !others.some((o) => Math.abs(o.pos.y - p.y) < 1.5 && flatDistance(o.pos, p) + EPS < rad + footprintRadius(o.size));

  // Проверяем с конца к началу узлы пути и середины сегментов.
  const samples: Vec3[] = [];
  for (let i = points.length - 1; i >= 1; i--) {
    const b = points[i] as Vec3;
    const a = points[i - 1] as Vec3;
    samples.push(b);
    const segLen = flatDistance(a, b);
    if (segLen > 1.2) {
      const steps = Math.min(4, Math.ceil(segLen / 1.5));
      for (let k = steps - 1; k >= 1; k--) {
        const f = k / steps;
        const x = a.x + (b.x - a.x) * f;
        const z = a.z + (b.z - a.z) * f;
        samples.push({ x, y: groundHeightAt(ctx.map, x, z), z });
      }
    }
  }

  for (const p of samples) {
    if (flatDistance(actor.pos, p) < 0.75 || !fits(p)) continue;
    const plan = planPath(s, actor.id, p, ctx);
    if (plan && plan.cost <= budget + EPS) {
      const dest = plan.points.at(-1);
      if (dest && flatDistance(actor.pos, dest) >= 0.75) return dest;
    }
  }
  return null;
}

/** Ищет безопасную точку отхода для стрелка/мага, прижатого в ближнем бою. */
function findRetreatPoint(
  s: GameState,
  actor: Creature,
  hostiles: Creature[],
  budget: number,
  ctx: Context,
): Vec3 | null {
  let bestDest: Vec3 | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  const radii = [Math.min(budget - 0.5, 6), Math.min(budget - 0.5, 3.5)].filter((r) => r >= 2);
  for (const r of radii) {
    for (const pt of ring(actor.pos, r)) {
      const destCandidate = { x: pt.x, y: groundHeightAt(ctx.map, pt.x, pt.z), z: pt.z };
      const plan = planPath(s, actor.id, destCandidate, ctx);
      if (!plan || plan.cost > budget + EPS) continue;
      const dest = plan.points.at(-1);
      if (!dest) continue;
      const minEnemyDist = Math.min(...hostiles.map((e) => flatDistance(dest, e.pos)));
      if (minEnemyDist <= 2.2) continue;
      const oa = leavingReachProvokes(s, actor.id, plan.points, ctx.content, ctx.map).length;
      const elevBonus = (dest.y - actor.pos.y) * 6;
      const score = Math.min(minEnemyDist, 10) * 3 + elevBonus - oa * 30 - plan.cost * 0.2;
      if (score > bestScore) {
        bestScore = score;
        bestDest = dest;
      }
    }
  }
  return bestDest;
}

/** Генерирует и ранжирует все легальные тактические команды для существа `actorId`. */
export function scoreCandidates(
  state: GameState,
  actorId: EntityId,
  content: ContentBundle,
  map: CompiledMap,
): ScoredCandidate[] {
  const actor = state.entities[actorId];
  const turn = state.combat?.turn;
  if (!actor || !turn || turn.actorId !== actorId || actor.life.state !== 'alive') return [];

  const view = mapView(map, state);
  const ctx: Context = { content, map: view };
  const allCreatures = Object.values(state.entities).filter((c) => !c.fled && c.life.state !== 'dead');
  const allHostiles = allCreatures.filter((c) => c.life.state === 'alive' && relationOf(actor, c) === 'enemy');
  const isVisibleHostile = (c: Creature): boolean =>
    !activeStatusIds(c, content).has('hidden') || canSeeThroughHidden(state, content, actor, c);
  const hostiles = allHostiles.filter(isVisibleHostile).sort((a, b) => {
    const diff = targetPriorityValue(state, actor, b, content) - targetPriorityValue(state, actor, a, content);
    return Math.abs(diff) > 1e-9 ? diff : cmpStr(a.id, b.id);
  });
  const hasHiddenHostiles = allHostiles.length > hostiles.length;

  if (allHostiles.length === 0) return [];

  const allies = allCreatures.filter((c) => c.id === actor.id || relationOf(actor, c) === 'ally');
  const otherAllies = allies.filter((c) => c.id !== actor.id && c.life.state === 'alive');
  const profile = inferProfile(state, actor, content);
  const isRangedOrCaster = profile === 'ranged' || profile === 'caster';
  const actions = enumerateActions(state, actor, content);
  const movementLeft = turn.movementLeft;
  const speed = queries.speed(state, actorId, content);
  const statuses = activeStatusIds(actor, content);
  // Сначала встаём, затем заново оцениваем атаки и пути уже без помехи и с новым запасом движения.
  if (statuses.has('prone') && validateAction(state, actorId, 'standUp', {}, {}, content, view).ok) {
    return [{ cmd: { t: 'useAction', actor: actorId, action: 'standUp', targets: {} }, score: 100, tag: 'standUp' }];
  }
  const pinned = isPinnedInMelee(actor, hostiles);
  const onHighGround = hasHighGroundOver(actor.pos, hostiles);
  const burstProps = findUsefulBurstProps(state, actor, ctx);

  const candidates: ScoredCandidate[] = [];

  // 1. Лечение и подъём павших союзников / самолечение при критическом HP (<= 45%).
  const healActions = actions.filter((u) => u.role === 'heal' || u.def.id === 'helpRevive' || u.def.id === 'help');
  for (const u of healActions) {
    const def = u.def;
    const isReviveOnly = def.id === 'helpRevive' || def.id === 'help';
    const isBonus = def.economy === 'bonus';
    const slotPenalty = (u.slotLevel ?? 0) * 3;

    if (def.targeting.type === 'self') {
      const hpRatio = actor.hp.current / Math.max(1, actor.hp.max);
      if (hpRatio <= 0.45 && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok) {
        const healAvg = healOf(state, content, actorId, def, u.slotLevel)?.avg ?? 6;
        candidates.push({
          cmd: makeActionCmd(actorId, u, {}),
          score: 72 + (1 - hpRatio) * 30 + (isBonus ? 12 : 0) + healAvg * 0.5 - slotPenalty,
          tag: `selfHeal:${def.id}`,
        });
      }
      continue;
    }

    if (def.targeting.type === 'area' && def.targeting.origin === 'point') {
      // Бросок зелья лечения (`throwPotion`): выбираем точку на павшем или раненом союзнике, избегая лечения врагов.
      const healAvg = healOf(state, content, actorId, def, u.slotLevel)?.avg ?? 7;
      for (const ally of allies) {
        const downed = ally.life.state === 'downed';
        const hpRatio = ally.hp.current / Math.max(1, ally.hp.max);
        if (!downed && hpRatio > 0.45) continue;
        if (!validateAction(state, actorId, def.id, { point: ally.pos }, u.opts, content, view).ok) continue;
        const splash = areaTargets(state, actor, def.targeting, { point: ally.pos }, ctx);
        if (!splash) continue;
        let areaScore = 0;
        let useful = false;
        for (const tid of splash.targets) {
          const tc = state.entities[tid];
          if (!tc || tc.life.state === 'dead') continue;
          const rel = relationOf(actor, tc);
          if (rel === 'ally' || rel === 'self') {
            if (tc.life.state === 'downed') {
              areaScore += 116;
              useful = true;
            } else if (tc.hp.current < tc.hp.max) {
              const r = tc.hp.current / Math.max(1, tc.hp.max);
              areaScore += (r <= 0.5 ? 64 : 20) + (1 - r) * 28 + Math.min(tc.hp.max - tc.hp.current, healAvg) * 0.6;
              if (r <= 0.5) useful = true;
            }
          } else if (rel === 'enemy' && tc.hp.current < tc.hp.max) {
            areaScore -= 42;
          }
        }
        if (useful && areaScore > 0) {
          candidates.push({
            cmd: makeActionCmd(actorId, u, { point: ally.pos }),
            score: areaScore - slotPenalty,
            tag: `areaHeal:${def.id}:${ally.id}`,
          });
        }
      }
      continue;
    }

    if (def.targeting.type !== 'creature') continue;

    for (const ally of allies) {
      const downed = ally.life.state === 'downed';
      const hpRatio = ally.hp.current / Math.max(1, ally.hp.max);
      if (isReviveOnly && !downed) continue;
      if (!downed && hpRatio > 0.45) continue;

      let layBonus = 0;
      if (def.id === 'layOnHands') {
        const healAmt = healOf(state, content, actorId, def, u.slotLevel)?.avg ?? 5;
        if (downed) {
          layBonus = (healAmt <= 1 ? 14 : 0) - healAmt * 0.6;
        } else {
          const missing = Math.max(1, ally.hp.max - ally.hp.current);
          const effective = Math.min(missing, healAmt);
          const waste = Math.max(0, healAmt - missing);
          layBonus = effective * 1.4 - waste * 0.8;
        }
      }

      const baseScore = downed
        ? 112 + (isBonus ? 10 : 0) - slotPenalty + layBonus
        : 68 + (1 - hpRatio) * 32 + (isBonus ? 12 : 0) + (ally.id === actorId ? 8 : 0) - slotPenalty + layBonus;

      if (validateAction(state, actorId, def.id, { entities: [ally.id] }, u.opts, content, view).ok) {
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: [ally.id] }),
          score: baseScore,
          tag: `heal:${def.id}:${ally.id}`,
        });
      } else if (movementLeft >= 1 && ally.id !== actorId) {
        const r =
          actionRange(state, actor, def, content).long + footprintRadius(actor.size) + footprintRadius(ally.size);
        const walk = approachPoint(
          state,
          actor,
          ally.pos,
          Math.min(r, flatDistance(actor.pos, ally.pos)),
          ctx,
          (dest) =>
            validateAction(
              atPosition(state, actor, dest),
              actorId,
              def.id,
              { entities: [ally.id] },
              u.opts,
              content,
              view,
            ).ok,
        );
        if (walk && walk.cost <= movementLeft + EPS) {
          const oa = leavingReachProvokes(state, actorId, walk.points, content, view).length;
          candidates.push({
            cmd: { t: 'moveTo', actor: actorId, dest: walk.dest },
            score: baseScore - walk.cost * 0.5 - oa * 12,
            tag: `moveHeal:${def.id}:${ally.id}`,
          });
        }
      }
    }
  }

  // 2. Если все противники скрыты — ищем (`search`) или патрулируем/поворачиваемся (без читерства по их координатам и без зацикливания).
  if (hostiles.length === 0 && hasHiddenHostiles) {
    const searchAct = actions.find((u) => u.def.id === 'search');
    if (searchAct && validateAction(state, actorId, searchAct.def.id, {}, searchAct.opts, content, view).ok) {
      candidates.push({
        cmd: makeActionCmd(actorId, searchAct, {}),
        score: 24,
        tag: 'search:hidden',
      });
    }
    if (!turn.moved && movementLeft >= 2.0) {
      const stepDist = Math.min(movementLeft - 0.5, 4.5);
      let bestPatrol: { dest: Vec3; score: number } | null = null;
      const fx = Math.sin(actor.facing);
      const fz = Math.cos(actor.facing);
      for (const r of [stepDist, Math.min(stepDist, 2.5)]) {
        if (r < 1.5) continue;
        for (const pt of ring(actor.pos, r)) {
          const destCand = { x: pt.x, y: groundHeightAt(view, pt.x, pt.z), z: pt.z };
          const plan = planPath(state, actorId, destCand, ctx);
          if (!plan || plan.cost > movementLeft + EPS) continue;
          const dest = plan.points.at(-1);
          if (!dest || flatDistance(actor.pos, dest) < 1.2) continue;
          const dx = dest.x - actor.pos.x;
          const dz = dest.z - actor.pos.z;
          const len = Math.hypot(dx, dz) || 1;
          // Предпочитаем повернуть обзор в сторону (осмотр флангов/тыла), а не упираться в стену.
          const align = (dx * fx + dz * fz) / len;
          const turnBonus = 1 - Math.abs(align);
          const sc = 18 + turnBonus * 2 - plan.cost * 0.1;
          if (!bestPatrol || sc > bestPatrol.score) bestPatrol = { dest, score: sc };
        }
        if (bestPatrol) break;
      }
      if (bestPatrol) {
        candidates.push({
          cmd: { t: 'moveTo', actor: actorId, dest: bestPatrol.dest },
          score: bestPatrol.score,
          tag: 'patrol:hidden',
        });
      }
    }
    if (candidates.length === 0) {
      const dodge = actions.find((u) => u.role === 'dodge');
      if (dodge && validateAction(state, actorId, dodge.def.id, {}, dodge.opts, content, view).ok) {
        candidates.push({ cmd: makeActionCmd(actorId, dodge, {}), score: 4, tag: 'dodge' });
      }
    }
    candidates.sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
      return cmpStr(JSON.stringify(a.cmd), JSON.stringify(b.cmd));
    });
    return candidates;
  }

  // 2. Атакующие действия (включая AoE и бочки) из текущей позиции.
  const staticOffense = evaluateOffenseFrom(
    state,
    actor,
    actor.pos,
    actions,
    hostiles,
    otherAllies,
    burstProps,
    profile,
    ctx,
  );
  candidates.push(...staticOffense);
  const bestStaticOffense = staticOffense.reduce((m, c) => Math.max(m, c.score), 0);

  // 3. Баффы и экономия (Action Surge, Bless, Steady Aim).
  for (const u of actions) {
    if (u.role !== 'buff') continue;
    const def = u.def;
    const always = def.outcomes.always ?? [];
    if (always.some((e) => e.e === 'resource' && e.res === 'action' && Number(e.delta) > 0)) {
      if (turn.actionUsed > 0 && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 52, tag: `buff:${def.id}` });
      }
      continue;
    }
    if (def.spell?.concentration && !actor.concentration && def.targeting.type === 'creature') {
      const count = targetCount(state, def, actorId, content);
      const appliedStatuses = always.flatMap((e) => (e.e === 'applyStatus' ? [e.status] : []));
      const eligible = allies
        .filter((a) => a.life.state === 'alive')
        .filter((a) => {
          const stIds = activeStatusIds(a, content);
          if (appliedStatuses.length > 0 && appliedStatuses.every((st) => stIds.has(st))) return false;
          return validateAction(state, actorId, def.id, { entities: [a.id] }, u.opts, content, view).ok;
        })
        .sort((a, b) => {
          if (def.id === 'haste' || def.id === 'shieldOfFaith') {
            const rank = (c: Creature) => {
              const p = inferProfile(state, c, content);
              if (p === 'melee') return 3;
              if (p === 'ranged') return 2;
              if (p === 'beast') return 1;
              return 0;
            };
            const diff = rank(b) - rank(a);
            if (diff !== 0) return diff;
          }
          const hpDiff = b.hp.max - a.hp.max;
          if (hpDiff !== 0) return hpDiff;
          return cmpStr(a.id, b.id);
        });
      const picked = eligible.slice(0, count).map((a) => a.id);
      if (
        picked.length >= 1 &&
        picked.length >= Math.min(count, eligible.length) &&
        validateAction(state, actorId, def.id, { entities: picked }, u.opts, content, view).ok
      ) {
        const spellLevel = def.spell.level ?? 0;
        let buffScore: number;
        if (def.id === 'haste') buffScore = 56;
        else if (def.id === 'bless') buffScore = 46;
        else if (def.id === 'shieldOfFaith') buffScore = 40;
        else if (def.id === 'guidance' || def.id === 'resistance' || spellLevel === 0) buffScore = 18;
        else buffScore = 38 + spellLevel * 4 - (u.slotLevel ?? spellLevel) * 1.5;
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: picked }),
          score: buffScore,
          tag: `buff:${def.id}`,
        });
      }
      continue;
    }
    // Steady Aim: бонус на преимущество, если ещё не ходили и уже есть выстрел из этой точки.
    if (
      def.targeting.type === 'self' &&
      def.economy === 'bonus' &&
      !pinned &&
      movementLeft >= speed - EPS &&
      bestStaticOffense > 0 &&
      always.some((e) => e.e === 'applyStatus' && e.status === 'steadyAim') &&
      validateAction(state, actorId, def.id, {}, u.opts, content, view).ok
    ) {
      candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: bestStaticOffense + 5, tag: `buff:${def.id}` });
      continue;
    }
    // Призывы в точку рядом с врагом (например, Духовное оружие).
    if (
      def.targeting.type === 'point' &&
      always.some((e) => e.e === 'summon') &&
      (!def.spell?.concentration || hasActiveConcentrationValue(state, actor) === 'none')
    ) {
      const alreadySummoned = Object.values(state.entities).some(
        (c) => c.summon?.ownerId === actor.id && c.summon.sourceAction === def.id && c.life.state === 'alive',
      );
      if (!alreadySummoned) {
        let bestSummonPoint: Vec3 | undefined;
        for (const target of hostiles.slice(0, 3)) {
          const probes = [
            ...ring(target.pos, 1.5).map((pt) => ({
              x: pt.x,
              y: groundHeightAt(view, pt.x, pt.z),
              z: pt.z,
            })),
            target.pos,
          ].sort((a, b) => flatDistance(a, actor.pos) - flatDistance(b, actor.pos));
          for (const point of probes) {
            if (validateAction(state, actorId, def.id, { point }, u.opts, content, view).ok) {
              bestSummonPoint = point;
              break;
            }
          }
          if (bestSummonPoint) break;
        }
        if (bestSummonPoint) {
          const slotPenalty = (u.slotLevel ?? def.spell?.level ?? 2) * 3;
          candidates.push({
            cmd: makeActionCmd(actorId, u, { point: bestSummonPoint }),
            score: 56 - slotPenalty,
            tag: `summon:${def.id}`,
          });
        }
      }
      continue;
    }
    // Баффы 6 новых классов: Ярость, Безрассудная атака, Дикий облик, Врождённое чародейство, Ледяной доспех,
    // Усиленное заклинание, Дубинка, Вдохновение барда.
    if (def.targeting.type === 'self' && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok) {
      const applies = (st: string) => always.some((e) => e.e === 'applyStatus' && e.status === st);
      if (applies('rage') && !statuses.has('rage')) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 58, tag: `buff:${def.id}` });
      } else if (applies('reckless') && !statuses.has('reckless') && bestStaticOffense > 0) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: bestStaticOffense + 6, tag: `buff:${def.id}` });
      } else if (
        applies('wildShape') &&
        !statuses.has('wildShape') &&
        (u.variant === 'direWolf' || pinned || actor.hp.current <= actor.hp.max * 0.75)
      ) {
        const hasRangedConcSpell =
          !actor.concentration &&
          actions.some(
            (a) =>
              (a.def.id === 'moonbeam' ||
                a.def.id === 'callLightning' ||
                a.def.id === 'faerieFire' ||
                a.def.id === 'entangle') &&
              a.slotLevel !== undefined &&
              staticOffense.some((cand) => cand.tag === `aoe:${a.def.id}`),
          );
        const lowHp = actor.hp.current <= actor.hp.max * 0.75;
        let wsScore = u.variant === 'direWolf' ? 58 : 54;
        if (hasRangedConcSpell && !pinned && !lowHp) wsScore = 14;
        else if (actor.concentration || pinned || lowHp) wsScore = u.variant === 'direWolf' ? 62 : 56;
        candidates.push({
          cmd: makeActionCmd(actorId, u, {}),
          score: wsScore,
          tag: `buff:${def.id}`,
        });
      } else if (applies('innateSorcery') && !statuses.has('innateSorcery')) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 56, tag: `buff:${def.id}` });
      } else if (applies('armorOfAgathys') && actor.hp.temp === 0 && !statuses.has('armorOfAgathys')) {
        candidates.push({
          cmd: makeActionCmd(actorId, u, {}),
          score: 52 - (u.slotLevel ?? 0) * 2,
          tag: `buff:${def.id}`,
        });
      } else if (applies('empoweredSpell') && !statuses.has('empoweredSpell') && bestStaticOffense > 0) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: bestStaticOffense + 4, tag: `buff:${def.id}` });
      } else if (applies('shillelagh') && !statuses.has('shillelagh') && pinned) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 44, tag: `buff:${def.id}` });
      }
      continue;
    }
    if (def.id === 'bardicInspiration' && def.targeting.type === 'creature' && otherAllies.length > 0) {
      const ally = otherAllies.find(
        (a) =>
          !activeStatusIds(a, content).has('bardicInspiration') &&
          validateAction(state, actorId, def.id, { entities: [a.id] }, u.opts, content, view).ok,
      );
      if (ally) {
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: [ally.id] }),
          score: 44,
          tag: `buff:${def.id}:${ally.id}`,
        });
      }
    }
  }

  // 3b. Выход из Дикого облика, если союзник при смерти или нужен дальний AoE, недоступный в форме зверя.
  if (statuses.has('wildShape')) {
    const revert = actions.find((u) => u.def.id === 'revertWildShape');
    if (revert && validateAction(state, actorId, revert.def.id, {}, revert.opts, content, view).ok) {
      const downedAlly = allies.some((a) => a.life.state === 'downed');
      const blockedSpellMatch = (pred: (aDef: ActionDef) => boolean) =>
        actionIds(state, actor, content).some((id) => {
          const aDef = content.actions[id];
          if (!aDef || (!aDef.spell && !aDef.tags.includes('spell')) || !pred(aDef)) return false;
          const minLvl = aDef.spell?.level ?? 0;
          const slotLevel = minLvl > 0 ? lowestSlotLevel(actor, minLvl) : undefined;
          if (minLvl > 0 && slotLevel === undefined) return false;
          return actionReasons(state, actorId, id, content, slotLevel !== undefined ? { slotLevel } : {}).some(
            (r) => r.code === 'spellcastingBlocked',
          );
        });
      const hasBlockedHeal =
        downedAlly && blockedSpellMatch((d) => classifyAction(state, actor, d, content) === 'heal');
      const hasBlockedRangedAoe =
        !downedAlly &&
        !pinned &&
        !actor.concentration &&
        actor.hp.current >= actor.hp.max * 0.6 &&
        bestStaticOffense < 20 &&
        hostiles.length >= 2 &&
        blockedSpellMatch(
          (d) => d.targeting.type === 'area' && isOffensiveRole(classifyAction(state, actor, d, content)),
        );
      if (hasBlockedHeal) {
        candidates.push({ cmd: makeActionCmd(actorId, revert, {}), score: 96, tag: 'revertWildShape:heal' });
      } else if (hasBlockedRangedAoe) {
        candidates.push({ cmd: makeActionCmd(actorId, revert, {}), score: 26, tag: 'revertWildShape:aoe' });
      }
    }
  }

  // 4. Отход прижатого хрупкого стрелка/мага (Disengage / Cunning Disengage + отступление).
  if (isRangedOrCaster && pinned && movementLeft >= 2.2) {
    const retreatDest = findRetreatPoint(state, actor, hostiles, movementLeft, ctx);
    if (retreatDest) {
      if (statuses.has('disengaged')) {
        candidates.push({
          cmd: { t: 'moveTo', actor: actorId, dest: retreatDest },
          score: 58,
          tag: 'retreat:disengaged',
        });
      } else {
        const disengageAct =
          actions.find((u) => u.role === 'disengage' && u.def.economy === 'bonus') ??
          actions.find((u) => u.role === 'disengage');
        if (disengageAct) {
          const isBonus = disengageAct.def.economy === 'bonus';
          const fragile = queries.ac(state, actorId, content) <= 14 && actor.hp.current <= actor.hp.max * 0.7;
          if (isBonus || (fragile && bestStaticOffense < 42)) {
            candidates.push({
              cmd: makeActionCmd(actorId, disengageAct, {}),
              score: isBonus ? 46 : 40,
              tag: `disengage:${disengageAct.def.id}`,
            });
          }
        }
      }
    }
  }

  // 5. Перемещение для атаки/заклинания (или для лучшей позиции AoE).
  const hasActionLeft = turn.actionUsed < actionsAllowed(state, actorId, content) || turn.attacksLeft > 0;
  const offensiveActions = actions.filter((u) => isOffensiveRole(u.role));
  let bestMoveOffense = 0;

  if (movementLeft >= 1.0 && offensiveActions.length > 0 && (hasActionLeft || !turn.bonusUsed)) {
    const primaryMelee =
      offensiveActions.find(
        (u) => u.role === 'meleeAttack' && (attackOf(state, actor, u.def, content)?.count ?? 1) > 1,
      ) ?? offensiveActions.find((u) => u.role === 'meleeAttack');
    const primaryRanged = offensiveActions.find(
      (u) =>
        u.role === 'rangedAttack' ||
        (u.role === 'singleHarmful' && actionRange(state, actor, u.def, content).long > 3.5),
    );
    const primaryForApproach =
      isRangedOrCaster && primaryRanged ? primaryRanged : (primaryMelee ?? primaryRanged ?? offensiveActions[0]);

    const testedDests: Vec3[] = [];
    const tryMoveOffense = (dest: Vec3, cost: number, points: Vec3[], tag: string) => {
      if (flatDistance(actor.pos, dest) < 0.75) return;
      if (testedDests.some((p) => flatDistance(p, dest) < 0.6 && Math.abs(p.y - dest.y) < 0.5)) return;
      testedDests.push(dest);

      const moveOff = evaluateOffenseFrom(
        state,
        actor,
        dest,
        offensiveActions,
        hostiles,
        otherAllies,
        burstProps,
        profile,
        ctx,
      );
      const best = moveOff.reduce((m, c) => Math.max(m, c.score), 0);
      if (best <= 0) return;

      const oa = leavingReachProvokes(state, actorId, points, content, view).length;
      let penalty = cost * 0.45 + oa * 16;
      // Стрелок/маг на возвышенности не спускается вниз, если уже может стрелять сверху.
      if (isRangedOrCaster && onHighGround && bestStaticOffense > 0 && dest.y < actor.pos.y - 0.5) {
        penalty += 50;
      }
      const adjusted = best - penalty;
      if (bestStaticOffense > 0 && adjusted <= bestStaticOffense + 5) return;

      bestMoveOffense = Math.max(bestMoveOffense, adjusted);
      candidates.push({
        cmd: { t: 'moveTo', actor: actorId, dest },
        score: adjusted,
        tag,
      });
    };

    if (primaryForApproach) {
      const targetsToApproach = hostiles.slice(0, MAX_APPROACH_TARGETS);
      for (const target of targetsToApproach) {
        const range =
          actionRange(state, actor, primaryForApproach.def, content).long +
          footprintRadius(actor.size) +
          footprintRadius(target.size);
        const desired = Math.min(range, flatDistance(actor.pos, target.pos));
        const walk = approachPoint(
          state,
          actor,
          target.pos,
          desired,
          ctx,
          (dest) =>
            validateAction(
              atPosition(state, actor, dest),
              actorId,
              primaryForApproach.def.id,
              { entities: [target.id] },
              primaryForApproach.opts,
              content,
              view,
            ).ok,
        );
        if (walk && walk.cost <= movementLeft + EPS) {
          tryMoveOffense(walk.dest, walk.cost, walk.points, `moveAtk:${target.id}`);
        }
      }
    }

    // Проверяем шаг для конусного/ближнего AoE, если рядом есть пара врагов.
    const selfAoe = offensiveActions.find(
      (u) => u.role === 'aoeHarmful' && u.def.targeting.type === 'area' && u.def.targeting.origin === 'self',
    );
    if (selfAoe && hostiles.length >= 2) {
      const size = selfAoe.def.targeting.type === 'area' ? toMeters(selfAoe.def.targeting.size) : 4.5;
      let pairMid: Vec3 | undefined;
      let bestPairDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < Math.min(hostiles.length, 4); i++) {
        const a = hostiles[i] as Creature;
        for (let j = i + 1; j < Math.min(hostiles.length, 4); j++) {
          const b = hostiles[j] as Creature;
          if (Math.abs(a.pos.y - b.pos.y) > 1.5) continue;
          const d = flatDistance(a.pos, b.pos);
          if (d <= size * 1.1) {
            const mid = { x: (a.pos.x + b.pos.x) / 2, y: a.pos.y, z: (a.pos.z + b.pos.z) / 2 };
            const distToActor = flatDistance(actor.pos, mid);
            if (distToActor < bestPairDist) {
              bestPairDist = distToActor;
              pairMid = mid;
            }
          }
        }
      }
      if (pairMid && bestPairDist <= movementLeft + size) {
        const walk = approachPoint(state, actor, pairMid, Math.min(size * 0.65, 3.0), ctx, () => true);
        if (walk && walk.cost <= movementLeft + EPS) {
          tryMoveOffense(walk.dest, walk.cost, walk.points, `moveAoe:${selfAoe.def.id}`);
        }
      }
    }
  }

  // 6. Сближение и Dash, если враги вне досягаемости в этом ходу (не тратить ход впустую!).
  if (bestStaticOffense <= 0 && bestMoveOffense <= 0) {
    const nearest = [...hostiles].sort((a, b) => {
      const diff = flatDistance(actor.pos, a.pos) - flatDistance(actor.pos, b.pos);
      return Math.abs(diff) > 1e-9 ? diff : cmpStr(a.id, b.id);
    });
    const dashAction =
      actions.find((u) => u.role === 'dash' && u.def.economy === 'bonus') ?? actions.find((u) => u.role === 'dash');

    let bestPathToEnemy: { points: Vec3[]; cost: number; targetId: EntityId } | undefined;
    for (const target of nearest.slice(0, 2)) {
      const others = allCreatures.filter((o) => o.id !== actorId && o.id !== target.id);
      const rad = footprintRadius(actor.size);
      const probePoints = ring(target.pos, rad + footprintRadius(target.size) + 0.35)
        .map((pt, idx) => ({ pt, idx, dist: flatDistance(pt, actor.pos) }))
        .sort((a, b) => {
          if (Math.abs(a.dist - b.dist) > 1e-9) return a.dist - b.dist;
          if (a.pt.x !== b.pt.x) return a.pt.x - b.pt.x;
          if (a.pt.z !== b.pt.z) return a.pt.z - b.pt.z;
          return a.idx - b.idx;
        })
        .map((entry) => entry.pt);
      for (const pt of probePoints.slice(0, 4)) {
        const path = findPath(
          view,
          actor.pos,
          { x: pt.x, y: target.pos.y, z: pt.z },
          {
            radius: rad,
            blockedBy: others.map((o) => o.pos),
          },
        );
        if (!path || path.points.length < 2) continue;
        const cost = movementCost(state, content, view, actorId, path.points);
        if (!bestPathToEnemy || cost < bestPathToEnemy.cost) {
          bestPathToEnemy = { points: path.points, cost, targetId: target.id };
        }
      }
      if (bestPathToEnemy) break;
    }

    if (bestPathToEnemy) {
      if (dashAction && speed > 0 && !statuses.has('dashing') && bestPathToEnemy.cost > movementLeft + EPS) {
        candidates.push({
          cmd: makeActionCmd(actorId, dashAction, {}),
          score: dashAction.def.economy === 'bonus' ? 24 : 20,
          tag: `dash:${dashAction.def.id}`,
        });
      }
      if (movementLeft >= 1.0) {
        const dest = partialDestination(state, actor, bestPathToEnemy.points, movementLeft, ctx);
        if (dest) {
          candidates.push({
            cmd: { t: 'moveTo', actor: actorId, dest },
            score: 15,
            tag: `advance:${bestPathToEnemy.targetId}`,
          });
        }
      }
    } else if (dashAction && speed > 0 && !statuses.has('dashing') && hasActionLeft) {
      candidates.push({
        cmd: makeActionCmd(actorId, dashAction, {}),
        score: 10,
        tag: `dashFallback:${dashAction.def.id}`,
      });
    }
  }

  // 7. Освобождение из захвата или Dodge как последний полезный вариант вместо пустого хода.
  if (statuses.has('grappled')) {
    const esc = actions.find((u) =>
      u.def.outcomes.onCheckSuccess?.some((e) => e.e === 'removeStatus' && e.status === 'grappled'),
    );
    if (esc) {
      for (const h of hostiles) {
        if (validateAction(state, actorId, esc.def.id, { entities: [h.id] }, esc.opts, content, view).ok) {
          candidates.push({
            cmd: makeActionCmd(actorId, esc, { entities: [h.id] }),
            score: 18,
            tag: `escape:${h.id}`,
          });
          break;
        }
      }
    }
  }

  if (candidates.length === 0) {
    const dodge = actions.find((u) => u.role === 'dodge');
    if (dodge && validateAction(state, actorId, dodge.def.id, {}, dodge.opts, content, view).ok) {
      candidates.push({ cmd: makeActionCmd(actorId, dodge, {}), score: 4, tag: 'dodge' });
    }
  }

  // Детерминированная сортировка: по убыванию оценки, при равенстве — по каноническому JSON команды.
  candidates.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
    return cmpStr(JSON.stringify(a.cmd), JSON.stringify(b.cmd));
  });

  return candidates;
}
