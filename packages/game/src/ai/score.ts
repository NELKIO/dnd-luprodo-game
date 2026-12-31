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
  DamageType,
  Effect,
  EntityId,
  GameState,
  HazardInstance,
  TargetSpec,
  ValidateOptions,
  Vec3,
} from '@luprodo/rules';
import {
  actionsAllowed,
  activeStatusIds,
  attacksPerAction,
  availableSpellLevels,
  canLand,
  canSeeThroughHidden,
  collectModifiers,
  coverAgainst,
  creatureDistance,
  effectiveAction,
  findPath,
  flatDistance,
  footprintRadius,
  groundHeightAt,
  HIGH_GROUND_MIN_DELTA,
  hasDirectTag,
  heightDelta,
  isAttackActionPart,
  isBanished,
  isMagicMissileAction,
  isPermanentBanish,
  leavingReachProvokes,
  mapView,
  movementBlockers,
  movementCost,
  queries,
  relationOf,
  resolveBeastForm,
  spellSlotCost,
  targetCount,
  toMeters,
  touchesHazard,
  usageOf,
  validateAction,
  wallBlocks,
  withModifierCache,
} from '@luprodo/rules';
import { insideCage, isCage } from '@luprodo/rules/src/combat/seventh';
import { coverBonus } from '@luprodo/rules/src/pipeline/targets';
import { canDisintegrateWall } from '@luprodo/rules/src/spatial/walls';
import { isImmune } from '@luprodo/rules/src/statuses/apply';
import { damageComponentsOf, damageOf, healOf, saveFailChance } from '../client/common';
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
import { fieldPlanner } from './fieldRisk';
import {
  antimagicConeScore,
  arcanumCost,
  damageFactor,
  divineWordTargetValue,
  eyeRayVolleyValue,
  inAntimagic,
  isCasterThreat,
  isFlyingOrAirborne,
  meteorPlan,
  ninthHealingPlan,
  PRISMATIC_ELEMENTS,
  powerWordFortifyPlan,
  prismaticSprayExpectedValue,
  spellBlocked,
  spellLevelOf,
  wardScore,
} from './magic';
import { aoeCandidatePoints, MAX_ANCHORS, shelter, terrainRisk } from './position';
import {
  type ActionRole,
  type AiDifficulty,
  allOutcomes,
  classifyAction,
  dealsFireDamage,
  hasControlEffect,
  inferProfile,
  isOffensiveRole,
  isRangedAction,
  type TacticalProfile,
} from './tactics';
import { blockingPanels, RELEASE_WALL, stalledBehindWall } from './walls';

const VALUABLE_CONCENTRATION = new Set([
  'bladeOfDisaster',
  'telekinesis',
  'mislead',
  'sunbeam',
  'globeOfInvulnerability',
  'wallOfIce',
  'bladeBarrier',
  'summonFiend',
  'conjureFey',
  'eyebite',
  'mentalPrison',
  'fleshToStone',
  'ottoIrresistibleDance',
  'arcaneGate',
  'holdMonster',
  'dominatePerson',
  'dominateMonster',
  'maze',
  'earthquake',
  'maddeningDarkness',
  'holyAura',
  'antimagicField',
  'incendiaryCloud',
  'wallOfForce',
  'wallOfStone',
  'cloudkill',
  'insectPlague',
  'bigbysHand',
  'summonDragon',
  'summonCelestial',
  'circleOfPower',
  'animateObjects',
  'holyWeapon',
  'conjureElemental',
  'dawn',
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
  'wallOfFire',
  'blackTentacles',
  'stormSphere',
  'waterySphere',
  'sickeningRadiance',
  'confusion',
  'compulsion',
  'banishment',
  'polymorph',
  'resilientSphere',
  'dominateBeast',
  'phantasmalKiller',
  'greaterInvisibility',
  'stoneskin',
  'shadowOfMoil',
  'auraOfLife',
  'auraOfPurity',
  'auraOfVitality',
  'fountOfMoonlight',
  'conjureMinorElementals',
  'conjureWoodlandBeings',
  'conjureAnimals',
  'graspingVine',
  'giantInsect',
  'summonAberration',
  'summonConstruct',
  'summonElemental',
  'summonBeast',
  'summonFey',
  'summonUndead',
  'controlWater',
  'slow',
  'fear',
  'stinkingCloud',
  'sleetStorm',
  'fly',
  'heatMetal',
  'spikeGrowth',
  'flamingSphere',
  'crusadersMantle',
  'beaconOfHope',
  'mantleOfMajesty',
  'clairvoyantCombatant',
  'forcecage',
  'delayedBlastFireball',
  'reverseGravity',
  'mordenkainenSword',
  'conjureCelestial',
  'whirlwind',
]);

const NO_RECAST_STATUSES = new Set([
  'faerieFire',
  'hypnotized',
  'holdPerson',
  'restrained',
  'spiritGuardians',
  'banished',
  'confused',
  'compelled',
  'dominated',
  'polymorph',
  'resilientSphere',
  'waterySphereEngulfed',
  'charmed',
  'frightened',
  'irrationalFear',
  'slow',
  'enemyAnalyzed',
  'clairvoyantLink',
  'gravitySuspended',
  'whirlwindCaught',
  'indigoRay',
  'violetRay',
  'petrified',
  'deafened',
  'eyeRayParalyzed',
  'eyeRayFrightened',
  'eyeRayRestrained',
  'crimsonFrightened',
]);

const AI_SKIP_SELF_BUFFS = new Set(['divination', 'locateCreature', 'arcaneEye', 'hallucinatoryTerrain']);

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
          c.statuses.some((st) => conc.statusIds.includes(st.id) && st.concentrationOf === actor.id),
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
const ELEMENTAL_RADIUS = 1.5;
const SIZE_RANK: Record<Creature['size'], number> = {
  tiny: 0,
  small: 1,
  medium: 2,
  large: 3,
  huge: 4,
  gargantuan: 5,
};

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

function enumerateActions(s: GameState, actor: Creature, content: ContentBundle, map: CompiledMap): UsableAction[] {
  const out: UsableAction[] = [];
  const suppressed = inAntimagic(s, actor, content);

  const tryPush = (raw: ActionDef, variant?: string, itemId?: string) => {
    let def = effectiveAction(raw, { variant }, actor);
    if (suppressed && spellLevelOf(actor, def, content) !== undefined) return;
    const arcanum = arcanumCost(actor, def);
    let slotLevel: number | undefined;
    if (arcanum) {
      if (!actor.resources[arcanum]?.current) return;
    } else if (def.costs?.some((c) => c.res === 'spellSlot')) {
      const fixed = def.costs.find((c) => c.res === 'spellSlot')?.level;
      slotLevel =
        typeof fixed === 'number'
          ? fixed
          : def.spell?.level
            ? availableSpellLevels(actor, def)[0]
            : lowestSlotLevel(actor, 1);
      if (slotLevel === undefined) return;
      def = effectiveAction(raw, { variant, slotLevel }, actor);
    }
    const opts: ValidateOptions = {
      ...(variant !== undefined ? { variant } : {}),
      ...(slotLevel !== undefined ? { slotLevel } : {}),
      ...(itemId !== undefined ? { itemId } : {}),
    };
    if (actionReasons(s, actor.id, def.id, content, opts, map).length) return;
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
      // Avoid exploring every duplicated spell at every movement sample.
      if (raw.apex === 'recovery') {
        const remaining = 10 - usageOf(actor, 'longRest', 'recoverVitality');
        const dice = Math.min(remaining, Math.ceil((actor.hp.max - actor.hp.current) / 5.5));
        if (dice > 0) tryPush(raw, String(dice));
        continue;
      }
      if (raw.id === 'clockworkCavalcade') {
        tryPush(raw, actor.resources.clockworkCavalcade?.current ? 'daily' : 'repeat');
        continue;
      }
      if (raw.id === 'wish' || raw.apex === 'greaterDivineIntervention') {
        for (const id of ['restore', 'sunburst', 'disintegrate']) {
          if (raw.variants.some((v) => v.id === id)) tryPush(raw, id);
        }
        continue;
      }
      // Каждый режим снимает свой статус, меняет тип урона, форму зоны или цель контроля.
      if (
        raw.id === 'greaterRestoration' ||
        raw.id === 'brutalStrike' ||
        raw.id === 'battleMagic' ||
        raw.id === 'powerOfTheWilds' ||
        raw.id === 'conjureElemental' ||
        raw.id === 'eyebiteRepeat' ||
        (raw.spell?.level ?? 0) >= 6
      ) {
        for (const v of raw.variants) tryPush(raw, v.id);
        continue;
      }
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

      // Друид: Круг Луны выбирает Полярного медведя (6+ ур.) или Лютого волка, остальные — Волка.
      if (raw.id === 'wildShape') {
        if (actionReasons(s, actor.id, raw.id, content, { variant: 'polarBear' }, map).length === 0) {
          tryPush(raw, 'polarBear');
        } else if (actionReasons(s, actor.id, raw.id, content, { variant: 'direWolf' }, map).length === 0) {
          tryPush(raw, 'direWolf');
        } else {
          tryPush(raw, 'wolf');
        }
        continue;
      }

      // Стена огня: рассматриваем и линию, и кольцо.
      if (raw.id === 'wallOfFire') {
        tryPush(raw, 'line');
        tryPush(raw, 'ring');
        continue;
      }

      // Полиморф: овца по врагу ИЛИ гигантская обезьяна/полярный медведь по раненому союзнику.
      if (raw.id === 'polymorph') {
        tryPush(raw, 'sheep');
        tryPush(raw, 'giantApe');
        continue;
      }

      // Упругая сфера: ловушка по врагу ИЛИ защита критически раненого союзника.
      if (raw.id === 'resilientSphere') {
        tryPush(raw, 'trap');
        tryPush(raw, 'protect');
        continue;
      }

      // Огненный щит: тёплый или холодный вариант.
      if (raw.id === 'fireShield') {
        tryPush(raw, 'warm');
        continue;
      }

      // Приоритет бесплатного ресурса над платным (Знай своего врага, Мантия величия, Псионический прыжок).
      if (raw.id === 'knowYourEnemy' || raw.id === 'mantleOfMajesty' || raw.id === 'psiPoweredLeap') {
        const freeVariant = raw.variants.find((v) => v.id === 'free');
        const fallbackVariant = raw.variants.find((v) => v.id !== 'free');
        if (freeVariant && actionReasons(s, actor.id, raw.id, content, { variant: freeVariant.id }, map).length === 0) {
          tryPush(raw, freeVariant.id);
        } else if (fallbackVariant) {
          tryPush(raw, fallbackVariant.id);
        }
        continue;
      }

      // Оплот закона: выбираем разумный уровень защиты (2–3 очка чародейства, иначе 1).
      if (raw.id === 'bastionOfLaw') {
        for (const vid of ['sp3', 'sp2', 'sp1']) {
          if (actionReasons(s, actor.id, raw.id, content, { variant: vid }, map).length === 0) {
            tryPush(raw, vid);
            break;
          }
        }
        continue;
      }

      // Дубинка: предпочитаем урон силовым полем, иначе дробящий.
      if (raw.id === 'shillelagh') {
        if (actionReasons(s, actor.id, raw.id, content, { variant: 'force' }, map).length === 0) {
          tryPush(raw, 'force');
        } else {
          tryPush(raw, 'bludgeoning');
        }
        continue;
      }

      // Проверяем варианты, если среди них есть лечение, урон или бафф (Divine Spark, Chromatic Orb, Environmental Burst и т.д.).
      const expandAllOffense =
        raw.id === 'psionicSorcery' ||
        raw.id === 'elementalSlam' ||
        raw.id === 'naturalRecoveryCircle' ||
        raw.id === 'environmentalBurst';
      let addedHeal = false;
      let addedOffense = false;
      let addedBuff = false;
      for (const v of raw.variants) {
        const eff = effectiveAction(raw, { variant: v.id }, actor);
        const role = classifyAction(s, actor, eff, content);
        if (role === 'heal' && !addedHeal) {
          tryPush(raw, v.id);
          addedHeal = true;
        } else if (isOffensiveRole(role) && (expandAllOffense || !addedOffense)) {
          tryPush(raw, v.id);
          addedOffense = true;
        } else if (role === 'buff' && !addedBuff) {
          tryPush(raw, v.id);
          addedBuff = true;
        }
      }
      if (!addedHeal && !addedOffense && !addedBuff) {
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

const DISRUPT_FIRST = new Set([
  'holdPerson',
  'holdMonster',
  'hypnoticPattern',
  'wallOfForce',
  'spiritGuardians',
  'haste',
  'web',
  'dominatePerson',
  'dominateMonster',
  'maze',
  'holyAura',
]);

function disruption(target: Creature, difficulty: AiDifficulty): number {
  const spell = target.concentration?.actionId;
  if (!spell || difficulty === 'novice') return 0;
  const value = DISRUPT_FIRST.has(spell) ? 26 : VALUABLE_CONCENTRATION.has(spell) ? 16 : 9;
  return difficulty === 'master' ? value * 2 : value;
}

/** Кэш только на одну оценку позиции: ауры и КД могут меняться при перемещении. */
function focusEvaluator(s: GameState, content: ContentBundle, difficulty: AiDifficulty) {
  const base = new Map<EntityId, number>();
  return (target: Creature, damage: number) => {
    if (difficulty === 'novice') return 0;
    let value = base.get(target.id);
    if (value === undefined) {
      const wounded = 1 - target.hp.current / Math.max(1, target.hp.max);
      value = wounded * (difficulty === 'master' ? 32 : 22) + disruption(target, difficulty);
      value += Math.max(0, 17 - queries.ac(s, target.id, content)) * 1.4;
      value += Math.max(0, 28 - target.hp.max) * 0.55;
      if ((target.resources.spellSlot?.max ?? 0) > 0) value += 7;
      base.set(target.id, value);
    }
    if (damage >= target.hp.current * 0.85) return value + (difficulty === 'master' ? 36 : 28);
    return value + (target.hp.current <= 8 ? 14 : 0);
  };
}

function isSingleTargetControl(def: ActionDef, variant?: string): boolean {
  return (
    [
      'eyebite',
      'eyebiteRepeat',
      'ottoIrresistibleDance',
      'fleshToStone',
      'massSuggestion',
      'eyeRayParalyzing',
      'eyeRayFear',
      'eyeRayTelekinetic',
    ].includes(def.id) ||
    def.id === 'banishment' ||
    ['powerWordStun', 'dominateMonster', 'maze'].includes(def.id) ||
    (['polymorph', 'truePolymorph'].includes(def.id) && variant === 'sheep') ||
    (def.id === 'resilientSphere' && variant === 'trap') ||
    def.id === 'dominateBeast' ||
    def.id === 'charmMonster'
  );
}

/** Оценка угрозы для безуронного одноцелевого контроля (целимся в здоровые, опасные и концентрирующиеся цели). */
function controlThreatBonus(s: GameState, target: Creature, content: ContentBundle, difficulty: AiDifficulty): number {
  let bonus = Math.min(30, target.hp.current * 0.35 + target.hp.max * 0.15);
  bonus += disruption(target, difficulty);
  if ((target.resources.spellSlot?.max ?? 0) > 0) bonus += 10;
  const ac = queries.ac(s, target.id, content);
  bonus += Math.max(0, ac - 12) * 1.2;
  return bonus;
}

function isPinnedInMelee(actor: Creature, hostiles: Creature[]): boolean {
  return hostiles.some(
    (e) => e.life.state === 'alive' && Math.abs(actor.pos.y - e.pos.y) < 1.5 && creatureDistance(actor, e) <= 1.85,
  );
}

function hasHighGroundOver(pos: Vec3, hostiles: Creature[]): boolean {
  return hostiles.some((e) => heightDelta(pos, e.pos) >= HIGH_GROUND_MIN_DELTA - EPS);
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
      if (rel === 'enemy') {
        if (
          !activeStatusIds(target, ctx.content, s).has('hidden') ||
          canSeeThroughHidden(s, ctx.content, actor, target)
        )
          hostilesHit++;
      } else if (rel === 'ally' || rel === 'self' || rel === 'neutral') alliesHit++;
    }
    if (hostilesHit > 0 && alliesHit === 0) {
      out.push({ id: p.id, pos: p.pos, hostilesHit, alliesHit });
    }
  }
  return out;
}

/** Находит свободную точку (радиус существа 1.5 м) рядом с целью в пределах зоны `conjureElemental`. */
function findElementalPoint(
  s: GameState,
  actorId: EntityId,
  target: Creature,
  hostiles: Creature[],
  opts: ValidateOptions,
  radius: number,
  dmgType: DamageType,
  blocked: (c: Creature) => boolean,
  ctx: Context,
): { point: Vec3; value: number } | null {
  const { content, map } = ctx;
  const actor = s.entities[actorId];
  if (!actor) return null;
  const occupants = Object.values(s.entities).filter(
    (o) => !o.fled && o.life.state !== 'dead' && !isBanished(s, o, content),
  );
  const clearanceFrom = (o: Creature) => ELEMENTAL_RADIUS + footprintRadius(o.size) + 0.05;
  const radii = [...new Set([clearanceFrom(target), 2.05, 2.55, Math.min(3.0, radius)])].filter(
    (r) => r <= radius + footprintRadius(target.size) + EPS,
  );
  let best: { point: Vec3; value: number; targetDist: number; actorDist: number } | null = null;
  for (const r of radii) {
    for (const rawPt of ring(target.pos, r)) {
      const y = groundHeightAt(map, rawPt.x, rawPt.z);
      if (!Number.isFinite(y)) continue;
      const point: Vec3 = { x: rawPt.x, y, z: rawPt.z };
      if (!canLand(map, point, ELEMENTAL_RADIUS)) continue;
      if (
        occupants.some((o) => Math.abs(o.pos.y - point.y) < 2 && flatDistance(o.pos, point) < clearanceFrom(o) - EPS)
      ) {
        continue;
      }
      if (!validateAction(s, actorId, 'conjureElemental', { point }, opts, content, map).ok) continue;
      const victims = hostiles.filter(
        (e) => flatDistance(e.pos, point) <= radius + footprintRadius(e.size) && !blocked(e),
      );
      const value = victims.reduce(
        (sum, e) => sum + damageFactor(s, actor, e, dmgType, 'conjureElemental', content),
        0,
      );
      if (!value) continue;
      const targetDist = flatDistance(point, target.pos);
      const actorDist = flatDistance(point, actor.pos);
      if (
        !best ||
        value > best.value + EPS ||
        (Math.abs(value - best.value) <= EPS && targetDist < best.targetDist - EPS) ||
        (Math.abs(value - best.value) <= EPS &&
          Math.abs(targetDist - best.targetDist) <= EPS &&
          actorDist < best.actorDist - EPS)
      ) {
        best = { point, value, targetDist, actorDist };
      }
    }
  }
  return best ? { point: best.point, value: best.value } : null;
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
  difficulty: AiDifficulty,
): ScoredCandidate[] {
  const { content, map } = ctx;
  const atOrigin = samePos(pos, actor.pos);
  const simS = atOrigin ? s : atPosition(s, actor, pos);
  const simActor = simS.entities[actor.id] as Creature;
  const focus = focusEvaluator(simS, content, difficulty);
  const visible = new Set(hostiles.map((e) => e.id));
  const statuses = new Map<EntityId, ReturnType<typeof activeStatusIds>>();
  const statusOf = (c: Creature) => {
    const cached = statuses.get(c.id);
    if (cached) return cached;
    const ids = activeStatusIds(c, content, simS);
    statuses.set(c.id, ids);
    return ids;
  };
  const activeOpposition = difficulty !== 'novice' && hostiles.some((e) => !statusOf(e).has('incapacitated'));
  // Одинаковый порядок суммирования дробных оценок даже после пересборки словаря сущностей.
  const bodies = Object.values(simS.entities)
    .filter((c) => !c.fled && c.life.state !== 'dead')
    .sort((a, b) => cmpStr(a.id, b.id));
  const protectedBodies = bodies.filter((c) => relationOf(simActor, c) !== 'enemy');
  const sleeping = (target: Creature) =>
    activeOpposition && target.statuses.some((st) => content.statuses[st.statusId]?.groups?.includes('shakeAwake'));
  const activeBurstProps = atOrigin ? burstProps : findUsefulBurstProps(simS, simActor, ctx);
  const isRangedOrCaster = profile === 'ranged' || profile === 'caster' || profile === 'support';
  const elevated = hasHighGroundOver(pos, hostiles);
  const concValue = hasActiveConcentrationValue(simS, simActor);
  const simActorStatuses = activeStatusIds(simActor, content, simS);
  const suppressed = inAntimagic(simS, simActor, content);
  const attacks = simS.combat?.turn.attacksLeft || attacksPerAction(simS, actor.id, content);
  const out: ScoredCandidate[] = [];
  const blockedByLevel = new Map<number, Map<EntityId, boolean>>();

  for (const u of actions) {
    if (!isOffensiveRole(u.role)) continue;
    const def = u.def;
    if (def.id === 'fogCloud') continue;
    const level = spellLevelOf(simActor, def, content);
    if (level !== undefined && suppressed) continue;
    const blocked = (target: Creature) => {
      if (level === undefined) return false;
      let blockedCache = blockedByLevel.get(level);
      if (!blockedCache) {
        blockedCache = new Map();
        blockedByLevel.set(level, blockedCache);
      }
      let value = blockedCache.get(target.id);
      if (value === undefined) {
        value = spellBlocked(simS, pos, target, level, content);
        blockedCache.set(target.id, value);
      }
      return value;
    };
    if (def.spell?.concentration && concValue !== 'none') continue;
    if (def.id === 'spiritGuardians' && simActorStatuses.has('spiritGuardians')) continue;
    if (def.id === 'conjureWoodlandBeings' && simActorStatuses.has('conjureWoodlandBeings')) continue;
    const controlStatuses = nonDamageControlStatuses(def);
    const t = def.targeting;
    const slotPenalty =
      actor.signatureSpells?.includes(def.id) && !spellSlotCost(actor, def, u.slotLevel)
        ? -3
        : (u.slotLevel ?? (arcanumCost(actor, def) ? (def.spell?.level ?? 0) : 0)) * 3.5;
    const bonusBonus = def.economy === 'bonus' ? 6 : 0;
    const createsHazard = allOutcomes(def).some((e) => e.e === 'hazard' && e.op === 'create');
    const protectedCount =
      t.type === 'area' && !createsHazard ? queries.protectedAllyCount(simS, actor.id, content, def, u.slotLevel) : 0;

    if (def.id === 'detonateFireball') {
      const bomb = simS.hazards.find((h) => h.hazard === 'delayedBlastFireball' && h.ownerId === actor.id);
      if (!bomb || !validateAction(simS, actor.id, def.id, {}, u.opts, content, map).ok) continue;
      const bombStatus = simActor.statuses.find((st) => st.statusId === 'delayedBlastFireball');
      const bonusRoundsRaw = bombStatus?.params?.rounds ?? bombStatus?.params?.bonusDice;
      const bonusRounds = typeof bonusRoundsRaw === 'number' && bonusRoundsRaw > 0 ? bonusRoundsRaw : 0;
      const baseDice = 12 + Math.max(0, (bomb.slotLevel ?? 7) - 7) + bonusRounds;
      const avgFire = baseDice * 3.5;
      const dc = queries.spellSaveDc(simS, actor.id, content) ?? 17;
      let score = 0;
      let enemiesHit = 0;
      let alliesHit = 0;
      let forbidden = false;
      for (const c of bodies) {
        const cst = statusOf(c);
        if (
          isBanished(simS, c, content) ||
          !touchesHazard(c, c.pos, bomb, content, simS) ||
          wallBlocks(simS, content, bomb.center, c.pos, 'blocksProjectiles')
        )
          continue;
        const rel = relationOf(simActor, c);
        if (rel === 'enemy') {
          if (!visible.has(c.id) || cst.has('resilientSphere') || blocked(c)) continue;
          const factor = damageFactor(simS, simActor, c, 'fire', 'delayedBlastFireball', content);
          if (!factor) continue;
          enemiesHit++;
          const cover = coverBonus(coverAgainst(simS, map, bomb.center, c, [actor.id]));
          const fail = queries.saveFailureChance(
            simS,
            c.id,
            content,
            'dex',
            dc,
            cover,
            'delayedBlastFireball',
            actor.id,
          );
          const expected = Math.min(c.hp.current, avgFire * factor * (fail + (1 - fail) * 0.5));
          score += expected * 2.2 + focus(c, expected) * 0.65;
        } else if (rel === 'self' || rel === 'neutral') {
          forbidden = true;
        } else if (rel === 'ally') {
          if (c.life.state === 'downed' || c.life.state === 'stable') forbidden = true;
          else alliesHit++;
        }
      }
      if (!forbidden && !alliesHit && enemiesHit > 0) {
        score += (enemiesHit - 1) * 20;
        if (bonusRounds >= 2 || simActor.hp.current <= simActor.hp.max * 0.45) score += 18;
        if (score > 0) out.push({ cmd: makeActionCmd(actor.id, u, {}), score, tag: 'detonateFireball' });
      }
      continue;
    }

    if (t.type === 'area') {
      const specs: TargetSpec[] =
        t.origin === 'self' && t.shape === 'emanation'
          ? [{}]
          : aoeCandidatePoints(pos, t, hostiles, map, difficulty).map((point) => ({ point }));

      const center =
        def.id === 'holyBurst'
          ? bodies.find((c) => c.statuses.some((st) => st.statusId === 'holyWeapon' && st.sourceId === actor.id))
          : simActor;
      if (!center) continue;
      let bestAoe: ScoredCandidate | null = null;
      const meteors: Parameters<typeof meteorPlan>[0] = [];
      const parts = damageComponentsOf(simS, content, actor.id, def, undefined, u.slotLevel);
      const seenAreas = new Set<string>();
      const hasControl = hasControlEffect(def);
      const dmg = damageOf(simS, content, actor.id, def, undefined, u.slotLevel);
      const dc = def.resolution.kind === 'save' ? dcOf(simS, actor.id, def.resolution.dc, content) : 0;
      for (const spec of specs) {
        const area = areaTargets(simS, center, t, spec, ctx, false, level);
        if (!area || area.targets.length === 0) continue;
        // Повторная проверка каждого заклинания для одинаковых групп существенно дороже геометрии.
        const key = JSON.stringify([area.targets, area.props.map((p) => p.id)]);
        if (seenAreas.has(key)) continue;
        if (def.id === 'antimagicConeSweep') {
          if (!validateAction(simS, actor.id, def.id, spec, u.opts, content, map).ok) continue;
          seenAreas.add(key);
          const inCone = area.targets
            .filter((id) => visible.has(id) || allies.some((a) => a.id === id))
            .map((tid) => simS.entities[tid])
            .filter((c): c is Creature => !!c && !c.fled && c.life.state === 'alive');
          const sc = antimagicConeScore(simS, simActor, inCone, content) + bonusBonus - slotPenalty;
          if (sc > 0 && (!bestAoe || sc > bestAoe.score)) {
            bestAoe = { cmd: makeActionCmd(actor.id, u, spec), score: sc, tag: `aoe:${def.id}` };
          }
          continue;
        }
        const hTargets: Creature[] = [];
        let protectedLeft = def.id === 'meteorSwarm' ? 0 : protectedCount;
        let alliesHit = 0;
        let forbiddenHit = false;
        for (const tid of area.targets) {
          const target = simS.entities[tid];
          if (!target || target.life.state === 'dead' || blocked(target)) continue;
          const targetSt = statusOf(target);
          const rel = relationOf(simActor, target);
          if (rel === 'enemy') {
            if (!visible.has(tid) || targetSt.has('resilientSphere')) continue;
            if (def.id === 'divineWord' && targetSt.has('deafened')) continue;
            if (
              def.id === 'frightfulPresence' &&
              (targetSt.has('frightfulImmune') || targetSt.has('crimsonFrightened'))
            )
              continue;
            hTargets.push(target);
          } else if (rel === 'self' || rel === 'neutral') forbiddenHit = true;
          else if (rel === 'ally') {
            if (protectedLeft > 0) protectedLeft--;
            else {
              if (target.life.state === 'downed' || target.life.state === 'stable') forbiddenHit = true;
              else alliesHit++;
            }
          }
        }
        if (forbiddenHit || alliesHit || hTargets.length === 0) {
          // Invalid composition cannot improve at another center with the same victims.
          // In contrast, a failed range/LOS check must never discard alternate centers.
          seenAreas.add(key);
          continue;
        }
        const freshTargets =
          controlStatuses.length > 0 && def.id !== 'divineWord'
            ? hTargets.filter((target) => {
                const stIds = statusOf(target);
                return !controlStatuses.every((st) => stIds.has(st));
              })
            : hTargets;
        if (freshTargets.length === 0) continue;
        if (!validateAction(simS, actor.id, def.id, spec, u.opts, content, map, 'preview').ok) continue;

        seenAreas.add(key);
        const zoneControlBonus =
          def.id === 'sunburst' ||
          def.id === 'blackTentacles' ||
          def.id === 'sickeningRadiance' ||
          def.id === 'stormSphere' ||
          def.id === 'waterySphere' ||
          def.id === 'confusion' ||
          def.id === 'controlWater' ||
          def.id === 'conjureWoodlandBeings'
            ? 14
            : 0;
        // Стая наносит урон, но не удерживает цель. Преимущество от Faerie Fire,
        // напротив, работает на всю группу и особенно ценно в начале боя.
        const advantageValue =
          def.id === 'faerieFire' && simS.combat?.round === 1 && difficulty !== 'novice'
            ? Math.min(3, allies.length) * 10
            : 0;
        let score = 0;
        let affected = 0;

        const impact = new Map<string, number>();
        for (const target of freshTargets) {
          if (def.id === 'divineWord' && def.resolution.kind === 'save') {
            const hasLr = (target.resources.legendaryResistance?.current ?? 0) > 0;
            const outsider = ['celestial', 'elemental', 'fey', 'fiend'].includes(
              content.creatures[target.templateId]?.creatureType ?? '',
            );
            const dw = divineWordTargetValue(outsider ? 0 : target.hp.current, hasLr);
            if (dw.tier === 'none') continue;
            const fail = saveFailChance(simS, target.id, content, def.resolution.ability, dc) * dw.lrMult;
            affected++;
            score += fail * (dw.base + focus(target, dw.tier === 'kill' ? target.hp.current : 0) * 0.65);
            continue;
          }
          if (def.id === 'prismaticSpray' && def.resolution.kind === 'save') {
            const dexFail = saveFailChance(simS, target.id, content, 'dex', dc);
            const conFail = saveFailChance(simS, target.id, content, 'con', dc);
            const wisFail = saveFailChance(simS, target.id, content, 'wis', dc);
            const avgFactor =
              PRISMATIC_ELEMENTS.reduce(
                (sum, el) => sum + damageFactor(simS, simActor, target, el, def.id, content),
                0,
              ) / PRISMATIC_ELEMENTS.length;
            const stIds = activeStatusIds(target, content);
            const restrainedSt = content.statuses.restrained;
            const blindedSt = content.statuses.blinded;
            const canIndigo =
              !stIds.has('indigoRay') &&
              !stIds.has('petrified') &&
              !(restrainedSt && isImmune(simS, target.id, restrainedSt, content));
            const canViolet =
              !stIds.has('violetRay') &&
              !stIds.has('blinded') &&
              !(blindedSt && isImmune(simS, target.id, blindedSt, content));
            const ps = prismaticSprayExpectedValue(avgFactor, dexFail, conFail, wisFail, canIndigo, canViolet);
            if (ps.expectedDmg <= 0 && ps.controlScore <= 0) continue;
            const clampedDmg = Math.min(target.hp.current, ps.expectedDmg);
            affected++;
            score += clampedDmg * 2.2 + ps.controlScore + focus(target, clampedDmg) * 0.65;
            continue;
          }
          const factor =
            dmg && parts && parts.length > 1 && dmg.avg > 0
              ? parts.reduce(
                  (sum, p) => sum + p.avg * damageFactor(simS, simActor, target, p.type, def.id, content),
                  0,
                ) / dmg.avg
              : dmg
                ? damageFactor(simS, simActor, target, dmg.type, def.id, content)
                : 1;
          if (!factor && !hasControl) continue;
          if (dmg && sleeping(target)) score -= 65;
          affected++;
          let expected = 0;
          if (def.resolution.kind === 'save') {
            const cover =
              def.resolution.ability === 'dex'
                ? coverBonus(coverAgainst(simS, map, area.origin, target, [actor.id]))
                : 0;
            const fail = queries.saveFailureChance(
              simS,
              target.id,
              content,
              def.resolution.ability,
              dc,
              cover,
              def.id,
              actor.id,
            );
            if (dmg) expected = dmg.avg * (fail + (def.outcomes.onSaveSuccess === 'half' ? (1 - fail) * 0.5 : 0));
            if (hasControl) {
              const ctrlWeight =
                def.id === 'confusion' || def.id === 'waterySphere' ? 24 : def.id === 'frightfulPresence' ? 30 : 16;
              score += fail * (def.id === 'hypnoticPattern' ? 48 : ctrlWeight + advantageValue);
            }
          } else if (dmg) {
            expected = dmg.avg;
          } else if (def.id === 'sickeningRadiance') {
            const dc = queries.spellSaveDc(simS, actor.id, content) ?? 15;
            const fail = saveFailChance(simS, target.id, content, 'con', dc);
            expected = 22 * fail;
          }
          expected *= factor;
          if ((level ?? 0) >= 6) expected = Math.min(expected, target.hp.current);
          const value = expected * 2.2 + zoneControlBonus + focus(target, expected) * 0.65;
          score += value;
          if (def.id === 'meteorSwarm') impact.set(target.id, value - (sleeping(target) ? 65 : 0));
        }
        if (!affected) continue;
        if (def.id === 'sunbeam') score += 20;
        if (def.id === 'spiritGuardians' && affected >= 2) score += 18;
        if (def.id === 'thunderwave' && isPinnedInMelee(simActor, hostiles)) score += 22;
        if (['cataclysmBreath', 'constellationNova', 'abyssalFirestorm'].includes(def.id))
          score += affected >= 2 ? 35 : 5;
        if (def.id === 'crimsonFireBreath') score += affected >= 2 ? 24 : 14;
        if (def.id === 'lightningStrike') score += 12;
        if (
          def.id === 'crimsonWingAttack' &&
          (isPinnedInMelee(simActor, hostiles) || simActor.hp.current < simActor.hp.max * 0.6)
        ) {
          score += 16;
        }
        score += (affected - 1) * (difficulty === 'novice' ? 4 : 20);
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
        if (forbiddenBurst || burstAllies.size) continue;
        if (def.id === 'meteorSwarm' && spec.point) {
          meteors.push({ point: spec.point, values: impact });
          continue;
        }
        if (hasSafeBurst) score += 12;
        score += bonusBonus - slotPenalty;
        if (difficulty === 'novice') score *= 0.65;

        if (!bestAoe || score > bestAoe.score) {
          bestAoe = { cmd: makeActionCmd(actor.id, u, spec), score, tag: `aoe:${def.id}` };
        }
      }
      if (meteors.length) {
        const plan = meteorPlan(meteors, t.maxPoints ?? 1);
        const targets = { points: plan.points };
        // Complete overlapping salvos without counting a victim twice. Only
        // reuse a footprint already scored as safe, including nearby props.
        const minimum = t.minPoints ?? 1;
        for (const center of [...plan.points]) {
          if (plan.points.length >= minimum) break;
          const original = areaTargets(simS, simActor, t, { point: center }, ctx, false, level);
          if (!original) continue;
          for (const point of ring(center, 0.15)) {
            if (plan.points.length >= minimum) break;
            if (plan.points.some((p) => samePos(p, point))) continue;
            const area = areaTargets(simS, simActor, t, { point }, ctx, false, level);
            if (
              !area ||
              area.targets.some((id) => !original.targets.includes(id)) ||
              area.props.some((p) => !original.props.some((o) => o.id === p.id))
            )
              continue;
            if (validateAction(simS, actor.id, def.id, { point }, u.opts, content, map, 'preview').ok)
              plan.points.push(point);
          }
        }
        if (
          plan.count &&
          plan.points.length >= minimum &&
          validateAction(simS, actor.id, def.id, targets, u.opts, content, map, 'submit').ok
        ) {
          bestAoe = {
            cmd: makeActionCmd(actor.id, u, targets),
            score: plan.score + (plan.count - 1) * 20 - slotPenalty,
            tag: `aoe:${def.id}`,
          };
        }
      }
      if (bestAoe && bestAoe.score > 0) out.push(bestAoe);
      continue;
    }

    if (def.id === 'conjureFey' || def.id === 'feyGuardianStrike') {
      for (const enemy of hostiles) {
        const spec = { point: enemy.pos };
        if (blocked(enemy) || !validateAction(simS, actor.id, def.id, spec, u.opts, content, map).ok) continue;
        const factor = damageFactor(simS, simActor, enemy, 'psychic', def.id, content);
        if (factor > 0)
          out.push({
            cmd: makeActionCmd(actor.id, u, spec),
            score: (def.id === 'conjureFey' ? 70 : 32) * factor - slotPenalty + bonusBonus,
            tag: `guardian:${def.id}`,
          });
      }
      continue;
    }
    if (t.type === 'point' && ['incendiaryCloud', 'earthquake', 'maddeningDarkness'].includes(def.id)) {
      const quake = def.id === 'earthquake',
        fire = def.id === 'incendiaryCloud';
      const radius = toMeters({ ft: quake ? 40 : fire ? 20 : 60 });
      const type = fire ? 'fire' : 'psychic';
      const quakeDc = quake ? (queries.spellSaveDc(simS, actor.id, content) ?? 17) : 0;
      const inReach = (c: Creature, p: Vec3) =>
        !blocked(c) &&
        flatDistance(c.pos, p) <= radius + footprintRadius(c.size) &&
        (!quake || !isFlyingOrAirborne(c, content));
      for (const enemy of hostiles.slice(0, MAX_ANCHORS)) {
        const d = flatDistance(pos, enemy.pos);
        if (d <= 1) continue;
        // Aim beyond a frontliner to catch them at the near edge without covering the party.
        for (const offset of [0, radius * 0.68]) {
          const x = enemy.pos.x + ((enemy.pos.x - pos.x) * offset) / d,
            z = enemy.pos.z + ((enemy.pos.z - pos.z) * offset) / d;
          const point = { x, z, y: groundHeightAt(map, x, z) };
          if (
            protectedBodies.some((a) => inReach(a, point)) ||
            !validateAction(simS, actor.id, def.id, { point }, u.opts, content, map).ok
          )
            continue;
          const victims = hostiles.filter((e) => inReach(e, point));
          const value = victims.reduce((sum, e) => {
            if (!quake) return sum + (fire ? 90 : 68) * damageFactor(simS, simActor, e, type, def.id, content);
            const cover = coverBonus(coverAgainst(simS, map, point, e, [actor.id]));
            const fail = queries.saveFailureChance(simS, e.id, content, 'dex', quakeDc, cover, def.id, actor.id);
            const prone = content.statuses.prone;
            const canKnockDown =
              prone && !isImmune(simS, e.id, prone, content) && !activeStatusIds(e, content, simS).has('prone');
            return sum + fail * ((canKnockDown ? 40 : 0) + (e.concentration && difficulty !== 'novice' ? 58 : 0));
          }, 0);
          if (value > slotPenalty)
            out.push({ cmd: makeActionCmd(actor.id, u, { point }), score: value - slotPenalty, tag: `aoe:${def.id}` });
        }
      }
      continue;
    }
    if (t.type === 'point' && ['cloudkill', 'insectPlague', 'conjureElemental', 'dawn'].includes(def.id)) {
      const radius = toMeters({ ft: def.id === 'dawn' ? 30 : def.id === 'conjureElemental' ? 10 : 20 });
      const type: DamageType =
        def.id === 'cloudkill'
          ? 'poison'
          : def.id === 'dawn'
            ? 'radiant'
            : def.id === 'insectPlague'
              ? 'piercing'
              : u.variant === 'air'
                ? 'thunder'
                : u.variant === 'earth'
                  ? 'bludgeoning'
                  : u.variant === 'water'
                    ? 'cold'
                    : 'fire';
      for (const enemy of hostiles.slice(0, MAX_ANCHORS)) {
        if (def.id === 'conjureElemental') {
          const placed = findElementalPoint(simS, actor.id, enemy, hostiles, u.opts, radius, type, blocked, ctx);
          if (!placed) continue;
          out.push({
            cmd: makeActionCmd(actor.id, u, { point: placed.point }),
            score: 38 * placed.value - slotPenalty,
            tag: `aoe:${def.id}`,
          });
          continue;
        }
        const point = enemy.pos;
        if (protectedBodies.some((a) => flatDistance(a.pos, point) <= radius + footprintRadius(a.size))) continue;
        if (!validateAction(simS, actor.id, def.id, { point }, u.opts, content, map).ok) continue;
        const victims = hostiles.filter((e) => flatDistance(e.pos, point) <= radius && !blocked(e));
        const value = victims.reduce((sum, e) => sum + damageFactor(simS, simActor, e, type, def.id, content), 0);
        if (!value) continue;
        out.push({
          cmd: makeActionCmd(actor.id, u, { point }),
          score: 38 * value - slotPenalty,
          tag: `aoe:${def.id}`,
        });
      }
      continue;
    }
    if (t.type === 'point' && ['wallOfForce', 'wallOfStone', 'illusoryReality'].includes(def.id)) {
      // Cut off a distant group, without walling the party off from its current target.
      const sorted = [...hostiles].sort((a, b) => flatDistance(a.pos, pos) - flatDistance(b.pos, pos));
      const front = sorted[0],
        back = sorted.at(-1);
      if (!front || !back || sorted.length < 3 || flatDistance(back.pos, pos) - flatDistance(front.pos, pos) < 6)
        continue;
      const dx = back.pos.x - pos.x,
        dz = back.pos.z - pos.z,
        d = flatDistance(pos, back.pos);
      const x = back.pos.x - (3 * dx) / d,
        z = back.pos.z - (3 * dz) / d;
      const spec = {
        point: { x, z, y: groundHeightAt(map, x, z) },
        direction: { x: -dz / d, y: 0, z: dx / d },
      };
      const behind = (c: Creature) => (c.pos.x - spec.point.x) * dx + (c.pos.z - spec.point.z) * dz > 0;
      if (allies.some(behind) || !validateAction(simS, actor.id, def.id, spec, u.opts, content, map).ok) continue;
      const cut = hostiles.filter(behind).length;
      if (cut > 1)
        out.push({ cmd: makeActionCmd(actor.id, u, spec), score: 20 * cut - slotPenalty, tag: `aoe:${def.id}` });
      continue;
    }
    if (['wallOfFire', 'bladeBarrier', 'wallOfIce'].includes(def.id) && t.type === 'point') {
      const maxRange = toMeters(t.range) + 1;
      const near = hostiles.filter((e) => flatDistance(pos, e.pos) <= maxRange).slice(0, MAX_ANCHORS);
      if (near.length === 0) continue;
      const isRing = u.variant === 'ring';
      const hazEff = def.outcomes.once?.find(
        (e): e is Extract<Effect, { e: 'hazard'; op: 'create' }> => e.e === 'hazard' && e.op === 'create',
      );
      const hazRadius = toMeters(hazEff?.radius ?? { ft: isRing ? 30 : 100 });
      const hazWidth = toMeters(hazEff?.width ?? { ft: def.id === 'wallOfIce' ? 1 : 5 });
      const placements: { point: Vec3; direction?: Vec3 }[] = [];
      const seenPts = new Set<string>();
      const pushPlace = (x: number, z: number, yHint: number, direction?: Vec3) => {
        const dk = direction ? `${Math.round(direction.x * 10)},${Math.round(direction.z * 10)}` : '';
        const k = `${Math.round(x * 2)},${Math.round(z * 2)}:${dk}`;
        if (seenPts.has(k)) return;
        seenPts.add(k);
        const y = groundHeightAt(map, x, z);
        placements.push({ point: { x, y: Number.isFinite(y) ? y : yHint, z }, ...(direction ? { direction } : {}) });
      };
      for (const e of near) {
        if (isRing) {
          for (const pt of ring(e.pos, hazRadius)) {
            pushPlace(pt.x, pt.z, e.pos.y);
          }
        } else {
          const dx = e.pos.x - pos.x;
          const dz = e.pos.z - pos.z;
          const len = Math.hypot(dx, dz) || 1;
          const d1 = { x: -dz / len, y: 0, z: dx / len };
          const d2 = { x: dz / len, y: 0, z: -dx / len };
          pushPlace(e.pos.x, e.pos.z, e.pos.y, d1);
          pushPlace(e.pos.x, e.pos.z, e.pos.y, d2);
          pushPlace(e.pos.x - d1.x * hazRadius * 0.5, e.pos.z - d1.z * hazRadius * 0.5, e.pos.y, d1);
          pushPlace(e.pos.x - d2.x * hazRadius * 0.5, e.pos.z - d2.z * hazRadius * 0.5, e.pos.y, d2);
        }
      }
      for (let i = 0; i < near.length; i++) {
        const a = near[i] as Creature;
        for (let j = i + 1; j < near.length; j++) {
          const b = near[j] as Creature;
          const d = flatDistance(a.pos, b.pos);
          if (isRing) {
            if (Math.abs(d - hazRadius * 2) <= hazWidth * 2) {
              pushPlace((a.pos.x + b.pos.x) / 2, (a.pos.z + b.pos.z) / 2, (a.pos.y + b.pos.y) / 2);
            }
          } else if (d > 0.2 && d <= hazRadius) {
            pushPlace(a.pos.x, a.pos.z, a.pos.y, { x: (b.pos.x - a.pos.x) / d, y: 0, z: (b.pos.z - a.pos.z) / d });
          }
        }
      }
      const dc = queries.spellSaveDc(simS, actor.id, content) ?? 15;
      const type = def.id === 'wallOfIce' ? 'cold' : def.id === 'bladeBarrier' ? 'force' : 'fire';
      const avgDamage = type === 'cold' ? 35 : type === 'force' ? 33 : (5 + Math.max(0, (u.slotLevel ?? 4) - 4)) * 4.5;
      let bestWall: ScoredCandidate | null = null;
      for (const { point, direction } of placements) {
        const spec: TargetSpec = direction ? { point, direction } : { point };
        if (!validateAction(simS, actor.id, def.id, spec, u.opts, content, map).ok) continue;
        const dir = direction ?? { x: 1, y: 0, z: 0 };
        const dirLen = Math.hypot(dir.x, dir.z) || 1;
        const tempHaz: HazardInstance = {
          id: '__preview_wof__',
          hazard: hazEff?.hazard ?? String(def.id),
          ownerId: actor.id,
          center: point,
          radius: hazRadius,
          shape: isRing ? 'ring' : 'line',
          width: hazWidth,
          ...(!isRing
            ? {
                end: {
                  x: point.x + (dir.x / dirLen) * hazRadius,
                  y: point.y,
                  z: point.z + (dir.z / dirLen) * hazRadius,
                },
              }
            : {}),
          slotLevel: u.slotLevel ?? def.spell?.level ?? 4,
        };
        const enemiesHit: Creature[] = [];
        let alliesHit = 0;
        let forbidden = false;
        for (const c of bodies) {
          const cst = statusOf(c);
          if (cst.has('banished')) continue;
          if (!touchesHazard(c, c.pos, tempHaz, content) || blocked(c)) continue;
          const rel = relationOf(simActor, c);
          if (rel === 'enemy') {
            if (
              visible.has(c.id) &&
              !cst.has('resilientSphere') &&
              damageFactor(simS, simActor, c, type, def.id, content)
            )
              enemiesHit.push(c);
          } else if (rel === 'self' || rel === 'neutral' || type !== 'fire') {
            forbidden = true;
          } else if (rel === 'ally') {
            if (c.life.state === 'downed' || c.life.state === 'stable') forbidden = true;
            else alliesHit++;
          }
        }
        if (forbidden || enemiesHit.length === 0) continue;
        let score = 0;
        for (const target of enemiesHit) {
          const fail = saveFailChance(simS, target.id, content, 'dex', dc);
          const expected =
            avgDamage * damageFactor(simS, simActor, target, type, def.id, content) * (fail + (1 - fail) * 0.5);
          score += expected * 2.2 + 12 + focus(target, expected) * 0.65;
        }
        if (alliesHit) continue;
        score += (enemiesHit.length - 1) * 20 - slotPenalty;
        if (!bestWall || score > bestWall.score) {
          bestWall = { cmd: makeActionCmd(actor.id, u, spec), score, tag: `aoe:${def.id}:${u.variant ?? 'line'}` };
        }
      }
      if (bestWall && bestWall.score > 0) out.push(bestWall);
      continue;
    }

    if (
      (def.id === 'moveDawn' ||
        def.id === 'moveMoonbeam' ||
        def.id === 'moveWaterySphere' ||
        def.id === 'moveConjureAnimals') &&
      t.type === 'point'
    ) {
      const hazardName =
        def.id === 'moveDawn'
          ? 'dawn'
          : def.id === 'moveMoonbeam'
            ? 'moonbeam'
            : def.id === 'moveWaterySphere'
              ? 'waterySphere'
              : 'conjureAnimalsPack';
      const beam = simS.hazards.find((h) => h.hazard === hazardName && h.concentrationOf === actor.id);
      if (!beam) continue;
      const moveFt = def.id === 'moveMoonbeam' || def.id === 'moveDawn' ? 60 : 30;
      const maxRange = toMeters({ ft: moveFt }) + beam.radius + 1;
      const near = hostiles.filter((e) => flatDistance(beam.center, e.pos) <= maxRange).slice(0, MAX_ANCHORS);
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
      const dc = queries.spellSaveDc(simS, actor.id, content) ?? 14;
      const saveAb =
        def.id === 'moveMoonbeam' || def.id === 'moveDawn' ? 'con' : def.id === 'moveWaterySphere' ? 'str' : 'dex';
      const avgDice =
        def.id === 'moveDawn'
          ? 22
          : def.id === 'moveMoonbeam'
            ? (beam.slotLevel ?? 2) * 5.5
            : def.id === 'moveConjureAnimals'
              ? (beam.slotLevel ?? 3) * 5.5
              : 0;
      let bestBeam: ScoredCandidate | null = null;
      for (const point of pts) {
        if (!validateAction(simS, actor.id, def.id, { point }, u.opts, content, map).ok) continue;
        const moved = { ...beam, center: point };
        const enemiesHit: Creature[] = [];
        let forbidden = false;
        for (const c of bodies) {
          const cst = statusOf(c);
          if (cst.has('banished')) continue;
          if (!touchesHazard(c, c.pos, moved, content) || blocked(c)) continue;
          const rel = relationOf(simActor, c);
          if (rel === 'enemy') {
            if (visible.has(c.id) && !cst.has('resilientSphere')) enemiesHit.push(c);
          } else if (def.id !== 'moveConjureAnimals') {
            forbidden = true;
          }
        }
        if (forbidden || enemiesHit.length === 0) continue;
        let score = 0;
        let hitsNewEnemy = 0;
        for (const target of enemiesHit) {
          if (touchesHazard(target, target.pos, beam, content)) continue;
          hitsNewEnemy++;
          const fail = saveFailChance(simS, target.id, content, saveAb, dc);
          const factor =
            def.id === 'moveDawn'
              ? damageFactor(simS, simActor, target, 'radiant', def.id, content)
              : def.id === 'moveMoonbeam'
                ? damageFactor(simS, simActor, target, 'radiant', def.id, content)
                : 1;
          const expected = avgDice > 0 ? avgDice * factor * (fail + (1 - fail) * 0.5) : 0;
          const ctrl = def.id === 'moveWaterySphere' ? fail * 26 : 0;
          score += expected * 2.2 + ctrl + focus(target, expected) * 0.65;
        }
        if (hitsNewEnemy === 0) continue;
        score += (hitsNewEnemy - 1) * 18 + 10 + bonusBonus;
        if (!bestBeam || score > bestBeam.score) {
          bestBeam = { cmd: makeActionCmd(actor.id, u, { point }), score, tag: def.id };
        }
      }
      if (bestBeam && bestBeam.score > 0) out.push(bestBeam);
      continue;
    }

    if (
      t.type === 'point' &&
      ['forcecage', 'delayedBlastFireball', 'reverseGravity', 'whirlwind', 'moveWhirlwind'].includes(def.id)
    ) {
      const isMove = def.id === 'moveWhirlwind';
      const existing = isMove
        ? simS.hazards.find((h) => h.hazard === 'whirlwind' && h.concentrationOf === actor.id)
        : undefined;
      if (isMove && !existing) continue;
      const isBox = def.id === 'forcecage' && u.variant === 'box';
      const radius = isMove
        ? (existing?.radius ?? toMeters({ ft: 10 }))
        : toMeters({
            ft:
              def.id === 'forcecage'
                ? isBox
                  ? 5
                  : 10
                : def.id === 'reverseGravity'
                  ? 50
                  : def.id === 'delayedBlastFireball'
                    ? 20
                    : 10,
          });
      const shape: HazardInstance['shape'] = def.id === 'forcecage' ? 'cube' : 'circle';
      const rangeM = isMove ? toMeters({ ft: 30 }) + radius + 1 : toMeters(t.range) + radius + 1;
      const originPt = isMove && existing ? existing.center : pos;
      const near = hostiles.filter((e) => flatDistance(originPt, e.pos) <= rangeM).slice(0, MAX_ANCHORS);
      if (near.length === 0) continue;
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
          if (flatDistance(a.pos, b.pos) <= radius * 2) {
            pushPt((a.pos.x + b.pos.x) / 2, (a.pos.z + b.pos.z) / 2, (a.pos.y + b.pos.y) / 2);
          }
        }
      }
      const dc = queries.spellSaveDc(simS, actor.id, content) ?? 17;
      let bestHaz: ScoredCandidate | null = null;
      for (const point of pts) {
        if (!validateAction(simS, actor.id, def.id, { point }, u.opts, content, map).ok) continue;
        const preview: HazardInstance = {
          id: `__preview_${def.id}__`,
          hazard: isBox ? 'forcecageBox' : def.id === 'moveWhirlwind' ? 'whirlwind' : String(def.id),
          ownerId: actor.id,
          center: point,
          radius,
          shape,
          spellLevel: level,
          castFrom: existing?.castFrom ?? pos,
          slotLevel: u.slotLevel ?? existing?.slotLevel ?? 7,
        };
        let enemiesHit = 0;
        let alliesHit = 0;
        let forbidden = false;
        let score = 0;
        for (const c of bodies) {
          const cst = statusOf(c);
          if (
            isBanished(simS, c, content) ||
            cst.has('resilientSphere') ||
            !touchesHazard(c, c.pos, preview, content, simS)
          )
            continue;
          if (def.id === 'reverseGravity' && isFlyingOrAirborne(c, content)) continue;
          const rel = relationOf(simActor, c);
          if (rel === 'enemy') {
            if (!visible.has(c.id) || blocked(c)) continue;
            if (isMove && existing && touchesHazard(c, c.pos, existing, content, simS)) continue;
            if (def.id === 'forcecage') {
              if (
                simS.hazards.some(
                  (h) =>
                    (h.hazard === 'forcecage' || h.hazard === 'forcecageBox') && touchesHazard(c, c.pos, h, content),
                )
              ) {
                continue;
              }
              enemiesHit++;
              const threat = controlThreatBonus(simS, c, content, difficulty);
              const casterTarget = isCasterThreat(simS, c, content);
              if (isBox) {
                score += (casterTarget ? 48 : 30) + threat;
              } else {
                score += (casterTarget ? 34 : 46) + threat;
              }
            } else if (def.id === 'delayedBlastFireball') {
              const factor = damageFactor(simS, simActor, c, 'fire', def.id, content);
              if (!factor) continue;
              enemiesHit++;
              const fail = saveFailChance(simS, c.id, content, 'dex', dc);
              const avgFire = (12 + Math.max(0, (u.slotLevel ?? 7) - 7)) * 3.5;
              const expected = Math.min(c.hp.current, avgFire * factor * (fail + (1 - fail) * 0.5));
              score += expected * 2.2 + 8 + focus(c, expected) * 0.65;
            } else if (def.id === 'reverseGravity') {
              enemiesHit++;
              const cover = coverBonus(coverAgainst(simS, map, point, c, [actor.id]));
              const fail = queries.saveFailureChance(simS, c.id, content, 'dex', dc, cover, def.id, actor.id);
              const fall = 35 * damageFactor(simS, simActor, c, 'bludgeoning', def.id, content);
              const p = inferProfile(simS, c, content);
              const meleePenalty = p === 'melee' || p === 'beast' ? 16 : 0;
              score += fail * (42 + fall * 1.4 + meleePenalty + controlThreatBonus(simS, c, content, difficulty) * 0.4);
            } else {
              // whirlwind / moveWhirlwind: 10d6 bludgeoning DEX half + STR save whirlwindCaught (size <= large)
              const factor = damageFactor(simS, simActor, c, 'bludgeoning', 'whirlwind', content);
              const dexFail = saveFailChance(simS, c.id, content, 'dex', dc);
              const canCatch = SIZE_RANK[c.size] <= SIZE_RANK.large && !cst.has('whirlwindCaught');
              const strFail = canCatch ? saveFailChance(simS, c.id, content, 'str', dc) : 0;
              if (!factor && !canCatch) continue;
              enemiesHit++;
              const expected = Math.min(c.hp.current, 35 * factor * (dexFail + (1 - dexFail) * 0.5));
              score += expected * 2.2 + strFail * 28 + focus(c, expected) * 0.65;
            }
          } else {
            if (rel === 'self' || rel === 'neutral') forbidden = true;
            else if (rel === 'ally') {
              if (def.id === 'forcecage' || c.life.state === 'downed' || c.life.state === 'stable') forbidden = true;
              else alliesHit++;
            }
          }
        }
        if (forbidden || alliesHit || enemiesHit === 0) continue;
        // Avoid sealing the sole remaining enemy inside an impenetrable box that stalls combat.
        if (isBox && enemiesHit >= hostiles.length) score -= 55;
        score += (enemiesHit - 1) * 18 + bonusBonus - slotPenalty;
        if (score > 0 && (!bestHaz || score > bestHaz.score)) {
          bestHaz = {
            cmd: makeActionCmd(actor.id, u, { point }),
            score,
            tag: `aoe:${def.id}${u.variant ? `:${u.variant}` : ''}`,
          };
        }
      }
      if (bestHaz) out.push(bestHaz);
      continue;
    }

    if (t.type === 'point' && (def.id === 'conjureCelestial' || def.id === 'moveCelestial')) {
      const isMove = def.id === 'moveCelestial';
      const existing = isMove
        ? simS.hazards.find((h) => h.hazard === 'conjureCelestial' && h.concentrationOf === actor.id)
        : undefined;
      if (isMove && !existing) continue;
      const radius = existing?.radius ?? toMeters({ ft: 10 });
      const slot = u.slotLevel ?? existing?.slotLevel ?? 7;
      const extra = Math.max(0, slot - 7);
      const dc = queries.spellSaveDc(simS, actor.id, content) ?? 17;
      const pb = queries.pb(simS, actor.id, content);
      const spellMod = Math.max(0, Math.min(8, dc - 8 - pb));
      const avgHeal = (4 + extra) * 6.5 + spellMod;
      const avgDmg = (6 + extra) * 6.5;
      const rangeM = isMove ? toMeters({ ft: 30 }) + radius + 1 : toMeters(t.range) + radius + 1;
      const originPt = isMove && existing ? existing.center : pos;
      const woundedAllies = allies.filter(
        (a) => a.life.state === 'downed' || (a.life.state === 'alive' && a.hp.current < a.hp.max * 0.8),
      );
      const anchorList = [...woundedAllies, ...hostiles, simActor]
        .filter((c) => flatDistance(originPt, c.pos) <= rangeM)
        .slice(0, MAX_ANCHORS);
      const pts: Vec3[] = [];
      const seenPts = new Set<string>();
      const pushPt = (x: number, z: number, yHint: number) => {
        const k = `${Math.round(x * 2)},${Math.round(z * 2)}`;
        if (seenPts.has(k)) return;
        seenPts.add(k);
        const y = groundHeightAt(map, x, z);
        pts.push({ x, y: Number.isFinite(y) ? y : yHint, z });
      };
      for (const c of anchorList) pushPt(c.pos.x, c.pos.z, c.pos.y);
      for (let i = 0; i < anchorList.length; i++) {
        const a = anchorList[i] as Creature;
        for (let j = i + 1; j < anchorList.length; j++) {
          const b = anchorList[j] as Creature;
          if (flatDistance(a.pos, b.pos) <= radius * 2) {
            pushPt((a.pos.x + b.pos.x) / 2, (a.pos.z + b.pos.z) / 2, (a.pos.y + b.pos.y) / 2);
          }
        }
      }
      let bestCel: ScoredCandidate | null = null;
      for (const point of pts) {
        if (!validateAction(simS, actor.id, def.id, { point }, u.opts, content, map).ok) continue;
        const preview: HazardInstance = {
          id: '__preview_celestial__',
          hazard: 'conjureCelestial',
          ownerId: actor.id,
          center: point,
          radius,
          shape: 'circle',
          spellLevel: 7,
          castFrom: existing?.castFrom ?? pos,
          slotLevel: slot,
        };
        let score = 0;
        let useful = 0;
        for (const c of bodies) {
          if (
            isBanished(simS, c, content) ||
            statusOf(c).has('resilientSphere') ||
            !touchesHazard(c, c.pos, preview, content, simS)
          )
            continue;
          if (isMove && existing && touchesHazard(c, c.pos, existing, content, simS)) continue;
          const rel = relationOf(simActor, c);
          if (rel === 'enemy') {
            if (!visible.has(c.id) || blocked(c)) continue;
            const factor = damageFactor(simS, simActor, c, 'radiant', 'conjureCelestial', content);
            if (!factor) continue;
            useful++;
            const fail = saveFailChance(simS, c.id, content, 'dex', dc);
            const expected = Math.min(c.hp.current, avgDmg * factor * (fail + (1 - fail) * 0.5));
            score += expected * 2.2 + focus(c, expected) * 0.65;
          } else if (rel === 'ally' || rel === 'self') {
            if (
              collectModifiers(simS, c.id, content).some(({ mod }) => mod.m === 'tag' && mod.tags.includes('noHealing'))
            )
              continue;
            if (c.life.state === 'downed') {
              useful++;
              score += 110;
            } else if (c.life.state === 'alive' && c.hp.current < c.hp.max * 0.85) {
              useful++;
              const missing = c.hp.max - c.hp.current;
              const ratio = c.hp.current / Math.max(1, c.hp.max);
              score += Math.min(missing, avgHeal) * 1.4 + (ratio <= 0.45 ? 36 : 12);
            }
          }
        }
        if (!useful) continue;
        score += (useful - 1) * 16 + bonusBonus - slotPenalty;
        if (score > 0 && (!bestCel || score > bestCel.score)) {
          bestCel = { cmd: makeActionCmd(actor.id, u, { point }), score, tag: `aoe:${def.id}` };
        }
      }
      if (bestCel) out.push(bestCel);
      continue;
    }

    if (t.type === 'point' && def.id === 'antimagicConeSweep') {
      const rangeM = toMeters(t.range) + 1;
      const coneLen = toMeters({ ft: 60 });
      const cosHalf = Math.cos(Math.PI / 6);
      let bestSweep: ScoredCandidate | null = null;
      for (const enemy of hostiles.slice(0, MAX_ANCHORS)) {
        if (flatDistance(pos, enemy.pos) > rangeM) continue;
        const spec = { point: enemy.pos };
        if (!validateAction(simS, actor.id, def.id, spec, u.opts, content, map).ok) continue;
        const dx = enemy.pos.x - pos.x;
        const dz = enemy.pos.z - pos.z;
        const len = Math.hypot(dx, dz) || 1;
        const ux = dx / len;
        const uz = dz / len;
        const inCone = [...hostiles, ...allies].filter((c) => {
          if (c.id === actor.id || c.fled || c.life.state !== 'alive') return false;
          const cx = c.pos.x - pos.x;
          const cz = c.pos.z - pos.z;
          const d = Math.hypot(cx, cz);
          return d <= coneLen + footprintRadius(c.size) && (d < 0.2 || (cx * ux + cz * uz) / d >= cosHalf);
        });
        const sc = antimagicConeScore(simS, simActor, inCone, content) + bonusBonus - slotPenalty;
        if (sc > 0 && (!bestSweep || sc > bestSweep.score)) {
          bestSweep = { cmd: makeActionCmd(actor.id, u, spec), score: sc, tag: 'aoe:antimagicConeSweep' };
        }
      }
      if (bestSweep) out.push(bestSweep);
      continue;
    }

    if (t.type === 'point' && def.id === 'bonesOfTheEarth') {
      const points: Vec3[] = [];
      for (const enemy of hostiles) {
        if (blocked(enemy) || points.length >= 6) continue;
        const point = enemy.pos;
        if (protectedBodies.some((a) => flatDistance(a.pos, point) <= 0.75 + footprintRadius(a.size))) continue;
        const test = [...points, point];
        if (validateAction(simS, actor.id, def.id, { point: test[0], points: test.slice(1) }, u.opts, content, map).ok)
          points.push(point);
      }
      if (points[0])
        out.push({
          cmd: makeActionCmd(actor.id, u, { point: points[0], points: points.slice(1) }),
          score: points.length * 40 - slotPenalty,
          tag: `aoe:${def.id}`,
        });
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

    // Break only the panel actually separating us from a visible enemy, not an arbitrary wall.
    if (def.id === 'disintegrate') {
      for (const wall of simS.hazards) {
        if (!canDisintegrateWall(wall)) continue;
        const owner = wall.ownerId ? simS.entities[wall.ownerId] : undefined;
        if (owner && (owner.id === actor.id || relationOf(simActor, owner) === 'ally')) continue;
        const spec = { props: [wall.id] };
        if (!validateAction(simS, actor.id, def.id, spec, u.opts, content, map).ok) continue;
        const opened = hostiles.filter(
          (e) =>
            (isCage(wall) && insideCage(wall, pos) && !insideCage(wall, e.pos)) ||
            (wallBlocks(simS, content, pos, e.pos, 'blocksProjectiles') &&
              !wallBlocks(simS, content, pos, e.pos, 'blocksProjectiles', wall.id)),
        );
        if (opened.length) {
          out.push({
            cmd: makeActionCmd(actor.id, u, spec),
            score: 48 + Math.min(opened.length, 3) * 10 - slotPenalty,
            tag: `breach:${wall.id}`,
          });
        }
      }
    }
    // 2. Атаки и заклинания по существам. Ветви цепи проверяются от первой цели, а не от предыдущей.
    const singleControl = isSingleTargetControl(def, u.variant);
    const control = hasControlEffect(def);
    const inflicted = allOutcomes(def).flatMap((e) => (e.e === 'applyStatus' && e.to !== 'self' ? [e.status] : []));
    const eligible = hostiles.filter((target) => {
      if (blocked(target)) return false;
      const ids = statusOf(target);
      if (ids.has('resilientSphere') || ids.has('banished')) return false;
      if (isMagicMissileAction(def) && ids.has('shieldSpell')) return false;
      if (
        def.id === 'powerWordStun' &&
        (target.hp.current > 150 ||
          ids.has('incapacitated') ||
          (content.statuses.stunned && isImmune(simS, target.id, content.statuses.stunned, content)))
      )
        return false;
      if (def.id === 'maze' && hostiles.length === 1) return false;
      if (def.id === 'dominateMonster' && (target.resources.legendaryResistance?.current ?? 0) > 0) return false;
      if (dmgBase && !control && !damageFactor(simS, simActor, target, dmgBase.type, def.id, content)) {
        return false;
      }
      if (
        (singleControl || !dmgBase) &&
        inflicted.length &&
        inflicted.every((id) => {
          const status = content.statuses[id];
          return ids.has(id) || (status && isImmune(simS, target.id, status, content));
        })
      )
        return false;
      return true;
    });
    if (def.id === 'powerWordKill' && count === 2) {
      const words = eligible
        .map((c) => {
          const execution = c.hp.current <= 100;
          const immune =
            execution &&
            (hasDirectTag(simS, c, content, 'deathImmunity') ||
              hasDirectTag(simS, c, content, 'powerWordKillImmunity'));
          const damage = execution
            ? c.hp.current
            : Math.min(c.hp.current, 78 * damageFactor(simS, simActor, c, 'psychic', def.id, content));
          return { id: c.id, value: immune || !damage ? 0 : damage * 2.2 + focus(c, damage) + (execution ? 225 : 0) };
        })
        .filter((w) => w.value > 0);
      for (const [i, first] of words.entries())
        for (const second of words.slice(i + 1)) {
          const targets = { entities: [first.id, second.id] };
          if (validateAction(simS, actor.id, def.id, targets, u.opts, content, map).ok)
            out.push({
              cmd: makeActionCmd(actor.id, u, targets),
              score: first.value + second.value - slotPenalty,
              tag: `off:${def.id}:${first.id}:${second.id}`,
            });
        }
    }
    if (def.id === 'psychicScream' && def.resolution.kind === 'save') {
      const dc = dcOf(simS, actor.id, def.resolution.dc, content);
      const entities: EntityId[] = [];
      let score = -slotPenalty;
      for (const c of eligible) {
        if (entities.length >= count) break;
        const fail = queries.saveFailureChance(simS, c.id, content, 'int', dc, 0, def.id, actor.id);
        const damage = Math.min(
          c.hp.current,
          (dmgBase?.avg ?? 49) * (0.5 + 0.5 * fail) * damageFactor(simS, simActor, c, 'psychic', def.id, content),
        );
        const stun = content.statuses.stunned;
        const control =
          statusOf(c).has('stunned') || (stun && isImmune(simS, c.id, stun, content))
            ? 0
            : fail * (c.resources.legendaryResistance?.current ? 10 : 52);
        if (
          !(damage || control) ||
          !validateAction(simS, actor.id, def.id, { entities: [...entities, c.id] }, u.opts, content, map).ok
        )
          continue;
        entities.push(c.id);
        score += damage * 2.2 + control + focus(c, damage) * 0.5;
      }
      if (entities.length && score > 0)
        out.push({ cmd: makeActionCmd(actor.id, u, { entities }), score, tag: `aoe:${def.id}` });
      continue;
    }
    const jumpValue = (c: Creature) => {
      if (def.resolution.kind !== 'save') return 0;
      const fail = saveFailChance(
        simS,
        c.id,
        content,
        def.resolution.ability,
        dcOf(simS, actor.id, def.resolution.dc, content),
      );
      if (def.id === 'massSuggestion') return fail * (35 + controlThreatBonus(simS, c, content, difficulty));
      if (def.id !== 'chainLightning' || !dmgBase) return 0;
      const avg = dmgBase.avg * (0.5 + 0.5 * fail) * damageFactor(simS, simActor, c, dmgBase.type, def.id, content);
      return Math.min(c.hp.current, avg) * 2.2 + focus(c, avg) * 0.5;
    };
    const jumps = new Map<Creature, number>();
    if (def.id === 'chainLightning' || def.id === 'massSuggestion') {
      for (const c of eligible) jumps.set(c, jumpValue(c));
      eligible.sort((a, b) => (jumps.get(b) ?? 0) - (jumps.get(a) ?? 0));
    }
    // Для каждой основной цели валидатор просматривает вторичные и карту. Ограничиваем
    // только число стартовых точек составной атаки, не число доступных прыжков.
    const primaries = count > 1 ? eligible.slice(0, MAX_ANCHORS) : eligible;
    for (const target of primaries) {
      const targetStatuses = statusOf(target);
      if (singleControl && (target.hp.current <= 8 || target.hp.current / Math.max(1, target.hp.max) < 0.25)) continue;
      if (controlStatuses.length > 0 && controlStatuses.every((st) => targetStatuses.has(st))) continue;
      let entities: EntityId[];
      if (count <= 1 || def.id === 'powerWordKill') {
        entities = [target.id];
      } else if (t.distinct !== false) {
        entities = [target.id];
        for (const other of eligible) {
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
          const secondary = eligible.find(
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
      let hitsOnTarget = entities.filter((id) => id === target.id).length;

      if (def.id === 'eyeRayVolley') {
        const rays = eyeRayVolleyValue(
          simS,
          simActor,
          target,
          content,
          coverBonus(coverAgainst(simS, map, pos, target, [actor.id])),
        );
        if (!rays.damage && !rays.control) continue;
        expectedDmg = rays.damage;
        extraScore += rays.control;
      } else if (preview) {
        // Extra Attack is a sequence of separate commands, not repeated targets in one command.
        const pactOnly = actor.features.includes('thirstingBlade') && def.id !== 'pactBladeStrike';
        const sequence = isAttackActionPart(def) && !pactOnly ? attacks : 1;
        const hits = count > 1 ? entities.length : preview.count * sequence;
        if (count <= 1) hitsOnTarget = hits;
        expectedDmg = (dmg?.avg ?? 4) * preview.chance * hits;
        // Only one miss can be converted, even in a four-attack sequence.
        const prowess =
          actor.features.includes('boonOfCombatProwess') && !usageOf(actor, 'combat', 'boonOfCombatProwess');
        const lucky =
          actor.classes.some((cl) => cl.classId === 'rogue' && cl.level === 20) &&
          !usageOf(actor, 'shortRest', 'strokeOfLuck');
        if (prowess || lucky)
          expectedDmg += (dmg?.avg ?? 4) * (1 - preview.chance ** hits) * (lucky && !prowess ? 1.5 : 1);
        if (preview.elevation > 0) extraScore += 10;
        if (preview.pinned && ranged) extraScore -= 4;
      } else if (def.resolution.kind === 'save') {
        const dc = dcOf(simS, actor.id, def.resolution.dc, content);
        const { ability, orAbility } = def.resolution;
        const best =
          orAbility &&
          queries.saveBonus(simS, target.id, content, orAbility) > queries.saveBonus(simS, target.id, content, ability)
            ? orAbility
            : ability;
        const cover =
          best === 'dex' && def.id !== 'sacredFlame' ? coverBonus(coverAgainst(simS, map, pos, target, [actor.id])) : 0;
        let fail = queries.saveFailureChance(simS, target.id, content, best, dc, cover, def.id, actor.id);
        const hasLr = (target.resources.legendaryResistance?.current ?? 0) > 0;
        if (def.id === 'fingerOfDeath' && hasLr) fail *= 0.35;
        if (dmg) expectedDmg = dmg.avg * (fail + (def.outcomes.onSaveSuccess === 'half' ? (1 - fail) * 0.5 : 0));
        if (def.id === 'chainLightning' || def.id === 'massSuggestion') {
          for (const id of entities.slice(1)) {
            const other = simS.entities[id];
            if (other) extraScore += jumps.get(other) ?? 0;
          }
          if (def.id === 'massSuggestion') extraScore += jumps.get(target) ?? 0;
        } else if (def.id === 'dominateMonster') extraScore += 155 * fail;
        else if (def.id === 'befuddlement' && !hasLr && isCasterThreat(simS, target, content)) extraScore += 65 * fail;
        else if (def.id === 'ottoIrresistibleDance') extraScore += 42 + fail * 30;
        else if (def.id === 'eyebite' || def.id === 'eyebiteRepeat')
          extraScore += fail * (u.variant === 'asleep' ? 65 : 48) + (def.id === 'eyebite' ? 25 : 0);
        else if (def.id === 'fleshToStone' || def.id === 'mentalPrison') extraScore += fail * 60;
        else if (def.id === 'eyeRayParalyzing') extraScore += fail * (hasLr ? 34 : 68);
        else if (def.id === 'eyeRayTelekinetic') extraScore += fail * (hasLr ? 21 : 42);
        else if (def.id === 'eyeRayFear') extraScore += fail * (hasLr ? 18 : 36);
        else if (def.id === 'banishment') {
          extraScore += fail * (36 + Math.min(20, target.hp.max * 0.25) + (disruption(target, difficulty) ? 14 : 0));
        } else if (['polymorph', 'truePolymorph'].includes(def.id) && u.variant === 'sheep') {
          extraScore += fail * (40 + Math.min(24, target.hp.max * 0.3));
        } else if (def.id === 'resilientSphere' && u.variant === 'trap') {
          extraScore += fail * (32 + Math.min(18, target.hp.max * 0.2));
        } else if (def.id === 'phantasmalKiller') {
          extraScore += fail * 28;
        } else if (def.id === 'dominateBeast' || def.id === 'charmMonster' || def.id === 'compulsion') {
          extraScore += fail * 30;
        } else if (def.id === 'psychicLance') {
          extraScore += fail * 26;
        } else if (def.id === 'staggeringSmite') {
          extraScore += fail * 28;
        } else if (def.id === 'beguilingTwistStrike' || def.id === 'clairvoyantCombatant') {
          extraScore += fail * (def.id === 'clairvoyantCombatant' ? 24 : 28);
        } else if (def.id === 'holdPerson' || def.id === 'holdMonster' || def.id === 'dominatePerson') {
          const followUp = allies.some((a) => creatureDistance(a, target) <= 1.5);
          extraScore += fail * (hasLr ? 18 : followUp ? 80 : 54);
        } else if (control) {
          extraScore += fail * 20;
        }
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
      } else if (def.id === 'knowYourEnemy') {
        extraScore += 24;
      } else if (def.id === 'majestyCommand') {
        const dc = queries.spellSaveDc(simS, actor.id, content) ?? 15;
        const fail = targetStatuses.has('charmed') ? 1 : saveFailChance(simS, target.id, content, 'wis', dc);
        extraScore += fail * 28;
      } else if (def.id === 'redirectCompulsion') {
        extraScore += 26;
      }

      if (dmg && def.id !== 'eyeRayVolley') {
        expectedDmg *= damageFactor(simS, simActor, target, dmg.type, def.id, content);
        if (def.id === 'disintegrate' || def.id === 'eyeRayDisintegration') {
          if (target.resources.legendaryResistance?.current) expectedDmg *= 0.35;
          if (target.hp.current <= dmg.avg) extraScore += 12;
        }
        if (def.id === 'fingerOfDeath') {
          const isHumanoid = content.creatures[target.templateId]?.creatureType === 'humanoid';
          if (isHumanoid && expectedDmg >= target.hp.current * 0.75) extraScore += 22;
        }
        // Avoid burning the sole VI/VII slot on overkill when a cheaper attack would finish the job.
        if ((level ?? 0) >= 6) expectedDmg = Math.min(expectedDmg, target.hp.current);
      }
      if (def.id === 'powerWordKill') {
        if (target.hp.current <= 100) {
          if (
            hasDirectTag(simS, target, content, 'deathImmunity') ||
            hasDirectTag(simS, target, content, 'powerWordKillImmunity')
          )
            continue;
          expectedDmg = target.hp.current;
          extraScore += 225;
        } else {
          expectedDmg = Math.min(
            target.hp.current,
            78 * damageFactor(simS, simActor, target, 'psychic', def.id, content),
          );
          if (!expectedDmg) continue;
        }
      }
      if (def.id === 'phylacteryDrain')
        extraScore += Math.min(simActor.hp.max - simActor.hp.current, expectedDmg) * 1.5;
      if (def.id === 'powerWordStun') extraScore += 95;
      if (def.id === 'maze') extraScore += Math.max(30, 105 - 3 * target.abilities.int);
      if (def.id === 'mordenkainenSword') extraScore += 22;
      if ((def.id === 'vampireBite' || def.id === 'vampireCombo') && simActor.hp.current < simActor.hp.max * 0.85) {
        extraScore += Math.min(14, (simActor.hp.max - simActor.hp.current) * 0.25);
      }
      if (def.id === 'minotaurGore' && preview && !targetStatuses.has('prone')) {
        const save = def.outcomes.onHit?.find((e) => e.e === 'save');
        const push = save?.onFail?.find((e) => e.e === 'move' && e.kind === 'push');
        const prone = content.statuses.prone;
        if (save && push?.e === 'move' && prone && !isImmune(simS, target.id, prone, content)) {
          const fail = queries.saveFailureChance(
            simS,
            target.id,
            content,
            save.ability,
            dcOf(simS, actor.id, save.dc, content),
            0,
            def.id,
            actor.id,
          );
          const distance = toMeters(push.d);
          const scale = distance / Math.max(EPS, flatDistance(pos, target.pos));
          const landing = {
            x: target.pos.x + (target.pos.x - pos.x) * scale,
            z: target.pos.z + (target.pos.z - pos.z) * scale,
            y: target.pos.y,
          };
          const drop = target.pos.y - groundHeightAt(map, landing.x, landing.z);
          const danger = terrainRisk(simS, target, [simActor, ...allies], ctx).path([target.pos, landing]);
          const followUp = allies.some(
            (a) =>
              a.id !== actor.id &&
              a.life.state === 'alive' &&
              creatureDistance(a, { ...target, pos: landing }) <= 1.5 &&
              ['melee', 'beast'].includes(inferProfile(simS, a, content)),
          );
          extraScore +=
            preview.chance *
            fail *
            (13 + distance * 2 + (danger || drop >= 3 ? 24 : 0) + (target.concentration ? 8 : 0) + (followUp ? 12 : 0));
        }
      }
      if (control && preview) extraScore += 4 * preview.chance;

      if (expectedDmg > 0) {
        if (sleeping(target)) extraScore -= 75;
        if (hitsOnTarget > 1)
          extraScore += disruption(target, difficulty) * Math.min(3, hitsOnTarget - 1) * 0.22 * (preview?.chance ?? 1);
      }
      if (u.variant === 'shovePush' && bonusBonus && isRangedOrCaster && creatureDistance(simActor, target) <= 1.5)
        extraScore += 42;
      if (difficulty === 'novice') extraScore += Math.max(0, 10 - creatureDistance(simActor, target));
      const focusScore = singleControl
        ? controlThreatBonus(simS, target, content, difficulty)
        : focus(target, expectedDmg);
      let score = expectedDmg * 2.2 + focusScore + extraScore + bonusBonus - slotPenalty;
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
  risk: ReturnType<typeof terrainRisk>,
  difficulty: AiDifficulty,
): { dest: Vec3; oa: number } | null {
  let bestDest: { dest: Vec3; oa: number } | null = null;
  const safety = (dest: Vec3) => {
    const gap = Math.min(...hostiles.map((e) => creatureDistance({ pos: dest, size: actor.size }, e)));
    const cover = shelter(s, actor, dest, hostiles, ctx);
    return Math.min(gap, 10) * 3 + (dest.y - actor.pos.y) * 6 + cover * (difficulty === 'master' ? 5 : 2);
  };
  let bestScore = isPinnedInMelee(actor, hostiles)
    ? Number.NEGATIVE_INFINITY
    : safety(actor.pos) - risk.at(actor.pos) + 3;
  const radii = [Math.min(budget - 0.5, 6), Math.min(budget - 0.5, 3.5)].filter((r) => r >= 2);
  for (const r of radii) {
    for (const pt of ring(actor.pos, r)) {
      const destCandidate = { x: pt.x, y: groundHeightAt(ctx.map, pt.x, pt.z), z: pt.z };
      const plan = planPath(s, actor.id, destCandidate, ctx);
      if (!plan || plan.cost > budget + EPS) continue;
      const dest = plan.points.at(-1);
      if (!dest || plan.cost < 1 || risk.path(plan.points)) continue;
      if (hostiles.some((e) => creatureDistance({ pos: dest, size: actor.size }, e) <= 1.85)) continue;
      const oa = leavingReachProvokes(s, actor.id, plan.points, ctx.content, ctx.map).length;
      const score = safety(dest) - oa * 50 - plan.cost * 0.2;
      if (score > bestScore) {
        bestScore = score;
        bestDest = { dest, oa };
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
  difficulty: AiDifficulty = 'tactician',
): ScoredCandidate[] {
  return withModifierCache(content, () => rankCandidates(state, actorId, content, map, difficulty));
}

function rankCandidates(
  state: GameState,
  actorId: EntityId,
  content: ContentBundle,
  map: CompiledMap,
  difficulty: AiDifficulty,
): ScoredCandidate[] {
  const actor = state.entities[actorId];
  const turn = state.combat?.turn;
  if (!actor || !turn || turn.actorId !== actorId || actor.life.state !== 'alive') return [];

  const statuses = activeStatusIds(actor, content, state);
  const confusionRoll = state.flags[`confusion:${actorId}`];
  if (
    isBanished(state, actor, content) ||
    statuses.has('incapacitated') ||
    statuses.has('stunned') ||
    statuses.has('paralyzed') ||
    statuses.has('unconscious') ||
    (statuses.has('confused') && typeof confusionRoll === 'number' && confusionRoll >= 1 && confusionRoll <= 8)
  ) {
    return [];
  }
  const isResilientSphere = statuses.has('resilientSphere');
  const polyInst = statuses.has('polymorph') ? actor.statuses.find((st) => st.statusId === 'polymorph') : undefined;
  const isHarmlessForm = polyInst !== undefined && resolveBeastForm(polyInst.params).harmless === true;

  const view = mapView(map, state);
  const ctx: Context = { content, map: view };
  const allCreatures = Object.values(state.entities)
    .filter((c) => !c.fled && c.life.state !== 'dead' && !isBanished(state, c, content))
    .sort((a, b) => cmpStr(a.id, b.id));
  const allHostiles = allCreatures.filter((c) => c.life.state === 'alive' && relationOf(actor, c) === 'enemy');
  const isVisibleHostile = (c: Creature): boolean =>
    !activeStatusIds(c, content).has('hidden') || canSeeThroughHidden(state, content, actor, c);
  const focus = focusEvaluator(state, content, difficulty);
  const priority = (c: Creature) => focus(c, 8) - creatureDistance(actor, c) * (difficulty === 'novice' ? 3 : 1.1);
  const hostiles = allHostiles.filter(isVisibleHostile).sort((a, b) => {
    const diff = priority(b) - priority(a);
    return Math.abs(diff) > 1e-9 ? diff : cmpStr(a.id, b.id);
  });
  const hasHiddenHostiles = allHostiles.length > hostiles.length;

  if (allHostiles.length === 0) return [];

  const allies = allCreatures.filter((c) => c.id === actor.id || relationOf(actor, c) === 'ally');
  const otherAllies = allies.filter((c) => c.id !== actor.id && c.life.state === 'alive');
  const profile = inferProfile(state, actor, content);
  const risk = terrainRisk(state, actor, hostiles, ctx);
  const field = fieldPlanner(state, actor, ctx, risk, difficulty === 'master' ? 32 : 20);
  let dashDest: Vec3 | undefined;
  const isRangedOrCaster = profile === 'ranged' || profile === 'caster' || profile === 'support';
  // With no opposition on the map this planner ends the turn (no recovery or
  // setup plan). Never spend ten rounds waiting for the only enemy to return.
  const solo = allHostiles.length === 1 ? allHostiles[0] : undefined;
  const actions = enumerateActions(state, actor, content, view).filter(
    ({ def }) => def.id !== 'banishment' || !solo || isPermanentBanish({ statusId: 'banished' }, solo, content),
  );
  const cages = state.hazards.filter((h) => isCage(h) && insideCage(h, actor.pos));
  const movementLeft = turn.movementLeft;
  const speed = queries.speed(state, actorId, content);
  // Сначала встаём, затем заново оцениваем атаки и пути уже без помехи и с новым запасом движения.
  if (statuses.has('prone') && validateAction(state, actorId, 'standUp', {}, {}, content, view).ok) {
    return [{ cmd: { t: 'useAction', actor: actorId, action: 'standUp', targets: {} }, score: 100, tag: 'standUp' }];
  }
  const pinned = isPinnedInMelee(
    actor,
    hostiles.filter((e) => !activeStatusIds(e, content, state).has('incapacitated')),
  );
  const hasActionLeft = turn.actionUsed < actionsAllowed(state, actorId, content) || turn.attacksLeft > 0;
  const defending = difficulty !== 'novice' && profile === 'melee' && queries.ac(state, actor.id, content) >= 16;
  const exposed = defending
    ? otherAllies.filter((a) => a.concentration || a.hp.current < a.hp.max / 2 || a.resources.spellSlot?.max)
    : [];
  const onHighGround = hasHighGroundOver(actor.pos, hostiles);
  const burstProps = isHarmlessForm || isResilientSphere ? [] : findUsefulBurstProps(state, actor, ctx);

  const candidates: ScoredCandidate[] = [];
  if (
    movementLeft >= 1 &&
    !statuses.has('antimagicField') &&
    !statuses.has('befuddlement') &&
    inAntimagic(state, actor, content) &&
    actionIds(state, actor, content).some((id) => content.actions[id]?.spell)
  ) {
    let best: { dest: Vec3; cost: number } | undefined;
    for (const r of [1.5, 3, 4.5, 6, movementLeft]) {
      if (r > movementLeft + EPS) continue;
      for (const p of ring(actor.pos, r)) {
        const dest = { ...p, y: groundHeightAt(view, p.x, p.z) };
        if (inAntimagic(state, actor, content, dest)) continue;
        const path = planPath(state, actorId, dest, ctx);
        if (!path || path.cost > movementLeft + EPS || path.cost <= EPS || (best && path.cost >= best.cost)) continue;
        if (risk.path(path.points)) continue;
        // Выйти из поля иногда можно только ценой OA: предпочитаем безопасный путь, но не теряем вариант.
        const cost = path.cost + 32 * leavingReachProvokes(state, actorId, path.points, content, view).length;
        if (best && cost >= best.cost) continue;
        const sim = atPosition(state, actor, dest);
        if (!enumerateActions(sim, sim.entities[actorId] ?? actor, content, view).some((u) => u.def.spell)) continue;
        best = { dest, cost };
      }
      if (best && best.cost <= movementLeft) break;
    }
    if (best)
      candidates.push({
        cmd: { t: 'moveTo', actor: actorId, dest: best.dest },
        score: 105 - best.cost,
        tag: 'exitAntimagic',
      });
  }

  if (statuses.has('ottoIrresistibleDance')) {
    const resist = actions.find((u) => u.def.id === 'resistDance');
    if (resist && validateAction(state, actorId, resist.def.id, {}, resist.opts, content, view).ok)
      candidates.push({ cmd: makeActionCmd(actorId, resist, {}), score: 95, tag: 'resistDance' });
  }
  // Бесплатное освобождение из захвата/путов (`freedomOfMovement` -> `freeEscape`) имеет высший приоритет.
  if (statuses.has('grappled') || statuses.has('restrained')) {
    const freeEsc = actions.find((u) => u.def.id === 'freeEscape');
    if (freeEsc && validateAction(state, actorId, freeEsc.def.id, {}, freeEsc.opts, content, view).ok) {
      candidates.push({
        cmd: makeActionCmd(actorId, freeEsc, {}),
        score: 95,
        tag: 'freeEscape',
      });
    }
  }

  // 1. Лечение и подъём павших союзников / самолечение при критическом HP (<= 45%).
  const rescue = difficulty === 'novice' ? 112 : 155;
  const healable = allies.filter(
    (x) => !collectModifiers(state, x.id, content).some(({ mod }) => mod.m === 'tag' && mod.tags.includes('noHealing')),
  );
  const healActions = actions.filter((u) => u.role === 'heal' || u.def.id === 'helpRevive' || u.def.id === 'help');
  for (const u of healActions) {
    const def = u.def;
    const slotPenalty = (u.slotLevel ?? 0) * 3;
    if ((def.id === 'wish' || def.apex === 'greaterDivineIntervention') && u.variant === 'restore') {
      const patients = healable.filter(
        (c) => creatureDistance(actor, c) <= 18 && !spellBlocked(state, actor.pos, c, 9, content),
      );
      const { score } = ninthHealingPlan(state, content, patients, Infinity);
      if (score > 120 && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok)
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: score - slotPenalty, tag: 'heal:wish' });
      continue;
    }
    if (def.id === 'massHeal' || def.id === 'clockworkCavalcade' || def.id === 'powerWordHeal') {
      const patients = healable.filter(
        (c) =>
          (!def.spell || !spellBlocked(state, actor.pos, c, 9, content)) &&
          validateAction(state, actorId, def.id, { entities: [c.id] }, u.opts, content, view).ok,
      );
      const mass = def.outcomes.always?.find((e) => e.e === 'massHeal');
      let { targets, score } = ninthHealingPlan(state, content, patients, mass ? (mass.pool ?? 700) : undefined);
      if (!mass && targetCount(state, def, actorId, content) === 2) {
        for (const [i, a] of patients.entries())
          for (const b of patients.slice(i + 1)) {
            const pair = ninthHealingPlan(state, content, [a, b], undefined, 2);
            if (pair.score > score && validateAction(state, actorId, def.id, pair.targets, u.opts, content, view).ok)
              ({ targets, score } = pair);
          }
      }
      if (score >= 80 && validateAction(state, actorId, def.id, targets, u.opts, content, view).ok)
        candidates.push({ cmd: makeActionCmd(actorId, u, targets), score: score - slotPenalty, tag: `heal:${def.id}` });
      continue;
    }
    const isReviveOnly = def.id === 'helpRevive' || def.id === 'help';
    const isBonus = def.economy === 'bonus';

    if (def.targeting.type === 'self') {
      const hpRatio = actor.hp.current / Math.max(1, actor.hp.max);
      if (
        healable.includes(actor) &&
        hpRatio <= 0.45 &&
        validateAction(state, actorId, def.id, {}, u.opts, content, view).ok
      ) {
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
      for (const ally of healable) {
        const downed = ally.life.state === 'downed';
        const hpRatio = ally.hp.current / Math.max(1, ally.hp.max);
        if (!downed && hpRatio > 0.45) continue;
        if (!validateAction(state, actorId, def.id, { point: ally.pos }, u.opts, content, view).ok) continue;
        const splash = areaTargets(
          state,
          actor,
          def.targeting,
          { point: ally.pos },
          ctx,
          false,
          spellLevelOf(actor, def, ctx.content),
        );
        if (!splash) continue;
        let areaScore = 0;
        let useful = false;
        for (const tid of splash.targets) {
          const tc = state.entities[tid];
          if (!tc || tc.life.state === 'dead') continue;
          const rel = relationOf(actor, tc);
          if (rel === 'ally' || rel === 'self') {
            if (!healable.includes(tc)) continue;
            if (tc.life.state === 'downed') {
              areaScore += rescue;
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

    const maxTargets = targetCount(state, def, actorId, content);
    if (maxTargets > 1) {
      const healAvg = healOf(state, content, actorId, def, u.slotLevel)?.avg ?? 10;
      const eligibleAllies = healable
        .filter((a) => {
          const downed = a.life.state === 'downed';
          const hpRatio = a.hp.current / Math.max(1, a.hp.max);
          return (
            (downed || (!isReviveOnly && hpRatio <= 0.65)) &&
            validateAction(state, actorId, def.id, { entities: [a.id] }, u.opts, content, view).ok
          );
        })
        .sort((a, b) => {
          const ad = a.life.state === 'downed' ? 0 : 1;
          const bd = b.life.state === 'downed' ? 0 : 1;
          if (ad !== bd) return ad - bd;
          const diff = a.hp.current / Math.max(1, a.hp.max) - b.hp.current / Math.max(1, b.hp.max);
          return Math.abs(diff) > 1e-9 ? diff : cmpStr(a.id, b.id);
        });
      const picked: EntityId[] = [];
      for (const a of eligibleAllies) {
        if (picked.length >= maxTargets) break;
        if (validateAction(state, actorId, def.id, { entities: [...picked, a.id] }, u.opts, content, view).ok) {
          picked.push(a.id);
        }
      }
      if (
        picked.length > 0 &&
        (picked.length >= 2 ||
          eligibleAllies.some((a) => a.life.state === 'downed' || a.hp.current / Math.max(1, a.hp.max) <= 0.45))
      ) {
        let multiScore = 0;
        for (const id of picked) {
          const a = state.entities[id];
          if (!a) continue;
          if (a.life.state === 'downed') {
            multiScore += rescue;
          } else {
            const r = a.hp.current / Math.max(1, a.hp.max);
            const missing = Math.max(0, a.hp.max - a.hp.current);
            multiScore += (r <= 0.45 ? 64 : 26) + (1 - r) * 24 + Math.min(missing, healAvg) * 0.45;
          }
        }
        multiScore += (isBonus ? 12 : 0) - slotPenalty;
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: picked }),
          score: multiScore,
          tag: `multiHeal:${def.id}`,
        });
      }
      continue;
    }

    for (const ally of healable) {
      const downed = ally.life.state === 'downed';
      const hpRatio = ally.hp.current / Math.max(1, ally.hp.max);
      if (isReviveOnly && !downed) continue;
      const cure = def.id === 'heal' && activeStatusIds(ally, content, state).has('befuddlement');
      const isRegen = def.id === 'regenerate';
      if (!downed && !cure && hpRatio > (isRegen ? 0.6 : 0.45)) continue;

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
      const missing = Math.max(0, ally.hp.max - ally.hp.current);
      const healAvg = healOf(state, content, actorId, def, u.slotLevel)?.avg ?? 0;
      if (isRegen && !downed && activeStatusIds(ally, content, state).has('regenerate') && hpRatio > 0.35) continue;
      const sizeBonus = !downed && def.id !== 'layOnHands' ? Math.min(missing, healAvg) * 0.6 : 0;
      const regenBonus = isRegen && !activeStatusIds(ally, content, state).has('regenerate') ? 10 : 0;

      const baseScore = downed
        ? rescue + (isBonus ? 12 : 0) - slotPenalty + layBonus + regenBonus
        : 68 +
          (1 - hpRatio) * 32 +
          (isBonus ? 12 : 0) +
          (ally.id === actorId ? 8 : 0) -
          slotPenalty +
          layBonus +
          sizeBonus +
          regenBonus;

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
            score: baseScore - walk.cost * 0.5 - oa * 20 - risk.path(walk.points),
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
          if (!dest || flatDistance(actor.pos, dest) < 1.2 || risk.path(plan.points)) continue;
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
    field.finish(candidates);
    candidates.sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
      return cmpStr(JSON.stringify(a.cmd), JSON.stringify(b.cmd));
    });
    return candidates;
  }

  // 2. Атакующие действия (включая AoE и бочки) из текущей позиции.
  const staticOffense =
    isHarmlessForm || isResilientSphere
      ? []
      : evaluateOffenseFrom(
          state,
          actor,
          actor.pos,
          actions,
          hostiles,
          otherAllies,
          burstProps,
          profile,
          ctx,
          difficulty,
        );
  candidates.push(...staticOffense);
  const bestStaticOffense = staticOffense.reduce((m, c) => Math.max(m, c.score), 0);
  const pinnedShot =
    pinned &&
    staticOffense.some(
      ({ cmd, score }) =>
        cmd.t === 'useAction' &&
        score === bestStaticOffense &&
        actions.some((u) => u.def.id === cmd.action && u.role === 'rangedAttack'),
    );
  // Спасение союзника от сна/гипноза вместо атаки, которая не изменит численное преимущество.
  const wake = actions.find((a) => a.def.id === 'shakeAwake');
  if (wake && difficulty !== 'novice') {
    for (const ally of otherAllies) {
      const spec = { entities: [ally.id] };
      if (validateAction(state, actorId, wake.def.id, spec, wake.opts, content, view).ok)
        candidates.push({
          cmd: makeActionCmd(actorId, wake, spec),
          score: 60 + Math.min(20, ally.hp.current / 4),
          tag: `wake:${ally.id}`,
        });
    }
  }

  // 3. Баффы и экономия (Action Surge, Bless, Steady Aim, L4 баффы/ауры/призывы/телепорты и L6–8 умения).
  for (const u of isHarmlessForm ? [] : actions) {
    const def = u.def;
    if (def.apex === 'nightSpirit' || def.apex === 'paladinAvatar') {
      const active =
        def.apex === 'nightSpirit'
          ? statuses.has('invisible')
          : def.outcomes.always?.some((e) => e.e === 'applyStatus' && statuses.has(e.status));
      if (!active && hostiles.length && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok) {
        const score =
          def.apex === 'nightSpirit'
            ? bestStaticOffense
              ? 10
              : 55
            : u.slotLevel
              ? 65
              : Math.max(85, bestStaticOffense + 6);
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score, tag: `buff:${def.id}` });
      }
      continue;
    }
    if (u.role !== 'buff') continue;
    const always = def.outcomes.always ?? [];
    const outcomes = allOutcomes(def);
    if (AI_SKIP_SELF_BUFFS.has(def.id)) continue;

    // В Упругой сфере не жжём атакующие/ауральные селф-баффы, призывы и ресурсы.
    if (isResilientSphere) continue;

    if (
      def.id === 'improvedBlessedStrikes' ||
      (def.id === 'layOnHands' && always.some((e) => e.e === 'removeStatus'))
    ) {
      const shelter = def.id === 'improvedBlessedStrikes';
      for (const ally of allies) {
        if (ally.life.state !== 'alive' || (shelter && ally.hp.temp > 0)) continue;
        const targets = { entities: [ally.id] };
        if (!validateAction(state, actorId, def.id, targets, u.opts, content, view).ok) continue;
        const priority = shelter ? 72 : u.variant === 'paralyzed' || u.variant === 'stunned' ? 100 : 65;
        candidates.push({
          cmd: makeActionCmd(actorId, u, targets),
          score: priority + 10 * (1 - ally.hp.current / ally.hp.max),
          tag: `buff:${def.id}:${ally.id}`,
        });
      }
      continue;
    }
    if (def.id === 'foresight') {
      for (const ally of allies) {
        const targets = { entities: [ally.id] };
        if (
          ally.life.state !== 'alive' ||
          activeStatusIds(ally, content, state).has('foresight') ||
          spellBlocked(state, actor.pos, ally, 9, content) ||
          !validateAction(state, actorId, def.id, targets, u.opts, content, view).ok
        )
          continue;
        const score =
          55 +
          attacksPerAction(state, ally.id, content) * 16 +
          (ally.concentration ? 10 : 0) -
          (turn.actionUsed ? 8 : 0);
        candidates.push({ cmd: makeActionCmd(actorId, u, targets), score, tag: `buff:${def.id}:${ally.id}` });
      }
      continue;
    }
    if (
      def.id === 'mindBlank' &&
      hostiles.some((c) =>
        isCasterThreat(state, c, content, (spell) => ['enchantment', 'divination'].includes(spell.spell?.school ?? '')),
      )
    ) {
      for (const ally of allies) {
        const targets = { entities: [ally.id] };
        if (
          activeStatusIds(ally, content, state).has('mindBlank') ||
          !validateAction(state, actorId, def.id, targets, u.opts, content, view).ok
        )
          continue;
        candidates.push({
          cmd: makeActionCmd(actorId, u, targets),
          score: ally.concentration ? 80 : 47,
          tag: `buff:${def.id}:${ally.id}`,
        });
      }
      continue;
    }
    if (def.targeting.type === 'self' && hostiles.length) {
      const setup = always.find((e) => e.e === 'applyStatus');
      const active = setup && statuses.has(setup.status);
      let prep = 0;
      if (!active) {
        switch (def.id) {
          case 'naturesVeil':
          case 'unbreakableMajesty':
          case 'tranceOfOrder':
          case 'rageOfTheGods':
            prep = 70;
            break;
          case 'dragonWings':
          case 'revelationInFlesh':
            if (!statuses.has('flying')) prep = 47;
            break;
          case 'powerOfTheWilds':
            if (!['wildLion', 'wildRam', 'wildFalcon'].some((id) => statuses.has(id)))
              prep = u.variant === 'wildLion' && otherAllies.length ? 82 : 75;
            break;
          case 'brutalStrike':
            if (u.variant === 'staggering' && bestStaticOffense > 0) prep = bestStaticOffense + 5;
            break;
          case 'recklessAttack':
            if (
              actor.features.includes('improvedBrutalStrike') &&
              hostiles.some((t) => creatureDistance(actor, t) <= 1.5)
            )
              prep = bestStaticOffense + 4;
            break;
          case 'cunningStrikeDaze':
            if (bestStaticOffense > 0 && hostiles.some((t) => t.hp.current > 35)) prep = bestStaticOffense + 2;
            break;
          case 'psychicVeil':
            if (!statuses.has('invisible') && actor.hp.current < actor.hp.max / 3) prep = 55;
            break;
          case 'createThrall':
            if (actions.some((a) => a.def.id === 'summonAberration')) prep = bestStaticOffense + 3;
            break;
          case 'overchannel':
            if (
              !usageOf(actor, 'longRest', 'overchannel') &&
              staticOffense.some((c) => {
                if (c.cmd.t !== 'useAction' || c.score < bestStaticOffense) return false;
                const sl = c.cmd.slotLevel ?? content.actions[c.cmd.action]?.spell?.level;
                return sl && sl <= 5;
              })
            )
              prep = bestStaticOffense + 3;
            break;
        }
      }
      if (prep > 0 && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: prep, tag: `buff:${def.id}` });
        continue;
      }
    }
    if (always.some((e) => e.e === 'resource' && e.res === 'action' && Number(e.delta) > 0)) {
      if (turn.actionUsed > 0 && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 52, tag: `buff:${def.id}` });
      }
      continue;
    }

    // Дружелюбный Полиморф (гигантская обезьяна / медведь): спасаем раненого союзника (HP <= 55%).
    if (
      ['polymorph', 'truePolymorph'].includes(def.id) &&
      u.variant &&
      u.variant !== 'sheep' &&
      def.targeting.type === 'creature'
    ) {
      if (hasActiveConcentrationValue(state, actor) !== 'none') continue;
      const wounded = allies
        .filter(
          (a) =>
            !a.summon &&
            a.life.state === 'alive' &&
            a.hp.current / Math.max(1, a.hp.max) <= 0.55 &&
            !activeStatusIds(a, content).has('polymorph') &&
            validateAction(state, actorId, def.id, { entities: [a.id] }, u.opts, content, view).ok,
        )
        .sort((a, b) => a.hp.current / Math.max(1, a.hp.max) - b.hp.current / Math.max(1, b.hp.max));
      const targetAlly = wounded[0];
      if (targetAlly) {
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: [targetAlly.id] }),
          score:
            def.id === 'truePolymorph'
              ? u.variant === 'adultRedDragon'
                ? 155
                : u.variant === 'stormGiant'
                  ? 130
                  : 110
              : 74,
          tag: `buff:${def.id}:${u.variant}:${targetAlly.id}`,
        });
      }
      continue;
    }

    // Защитная Упругая сфера: только при критическом HP (<= 25%) у прижатого союзника.
    if (def.id === 'resilientSphere' && u.variant === 'protect' && def.targeting.type === 'creature') {
      if (hasActiveConcentrationValue(state, actor) !== 'none') continue;
      const critical = allies
        .filter(
          (a) =>
            a.life.state === 'alive' &&
            a.hp.current / Math.max(1, a.hp.max) <= 0.25 &&
            isPinnedInMelee(a, hostiles) &&
            !activeStatusIds(a, content).has('resilientSphere') &&
            validateAction(state, actorId, def.id, { entities: [a.id] }, u.opts, content, view).ok,
        )
        .sort((a, b) => a.hp.current - b.hp.current);
      const targetAlly = critical[0];
      if (targetAlly) {
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: [targetAlly.id] }),
          score: 66,
          tag: `buff:resilientSphere:protect:${targetAlly.id}`,
        });
      }
      continue;
    }

    if (def.id === 'naturesSanctuary' || def.id === 'moveSanctuary') {
      // Move the vines only when it increases cover for the group.
      const zone = state.hazards.find((h) => h.hazard === 'naturesSanctuary' && h.ownerId === actorId);
      if ((def.id === 'moveSanctuary') !== Boolean(zone)) continue;
      const living = allies.filter((a) => a.life.state === 'alive');
      const covered = (p: Vec3) =>
        living.filter((a) => Math.max(Math.abs(a.pos.x - p.x), Math.abs(a.pos.z - p.z)) <= 2.25 + EPS).length;
      const current = zone ? covered(zone.center) : 0;
      for (const a of living) {
        const count = covered(a.pos);
        if (count <= current || (!zone && count < 2)) continue;
        const targets = { point: a.pos };
        if (validateAction(state, actorId, def.id, targets, u.opts, content, view).ok)
          candidates.push({
            cmd: makeActionCmd(actorId, u, targets),
            score: 24 + count * 15,
            tag: `buff:${def.id}:${a.id}`,
          });
      }
      continue;
    }
    if (def.id === 'powerWordFortify' && def.targeting.type === 'creature') {
      const eligible = allies.filter(
        (a) =>
          a.life.state === 'alive' &&
          validateAction(state, actorId, def.id, { entities: [a.id] }, u.opts, content, view).ok,
      );
      const plan = powerWordFortifyPlan(eligible);
      const pickedIds = plan.picked.map((a) => a.id);
      if (
        pickedIds.length >= 1 &&
        plan.netTempHp >= 30 &&
        validateAction(state, actorId, def.id, { entities: pickedIds }, u.opts, content, view).ok
      ) {
        const urgent = plan.picked.some((a) => a.hp.current / Math.max(1, a.hp.max) <= 0.7) ? 14 : 0;
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: pickedIds }),
          score: 30 + plan.netTempHp * 0.35 + urgent - (u.slotLevel ?? 7) * 1.5,
          tag: `buff:${def.id}`,
        });
      }
      continue;
    }

    // Точечные баффы на союзника (как с концентрацией: Haste, Bless, Greater Invisibility, Stoneskin, так и без: Death Ward, Freedom of Movement, Bastion of Law).
    if (
      def.targeting.type === 'creature' &&
      def.id !== 'bardicInspiration' &&
      (!def.spell?.concentration || !actor.concentration) &&
      (def.spell?.concentration ||
        def.id === 'deathWard' ||
        def.id === 'freedomOfMovement' ||
        def.id === 'bastionOfLaw' ||
        def.id === 'bulwarkOfForce' ||
        def.id === 'oceanicGift' ||
        def.id === 'greaterRestoration' ||
        def.id === 'trueSeeing' ||
        def.id === 'interposingHand')
    ) {
      if (
        def.id === 'trueSeeing' &&
        !hasHiddenHostiles &&
        !hostiles.some((e) => {
          const es = activeStatusIds(e, content);
          return es.has('invisible') || es.has('mirrorImage') || es.has('misled');
        })
      ) {
        continue;
      }
      const count = targetCount(state, def, actorId, content);
      const appliedStatuses = outcomes.flatMap((e) => (e.e === 'applyStatus' ? [e.status] : []));
      const eligible = allies
        .filter((a) => a.life.state === 'alive')
        .filter((a) => {
          const stIds = activeStatusIds(a, content);
          if (appliedStatuses.length > 0 && appliedStatuses.every((st) => stIds.has(st))) return false;
          if (def.id === 'oceanicGift' && !hostiles.some((t) => creatureDistance(a, t) <= 3 + EPS)) return false;
          if (
            def.id === 'bastionOfLaw' &&
            ['bastionWard1', 'bastionWard2', 'bastionWard3', 'bastionWard4', 'bastionWard5'].some((k) => stIds.has(k))
          ) {
            return false;
          }
          return validateAction(state, actorId, def.id, { entities: [a.id] }, u.opts, content, view).ok;
        })
        .sort((a, b) => {
          if (
            def.id === 'haste' ||
            def.id === 'shieldOfFaith' ||
            def.id === 'greaterInvisibility' ||
            def.id === 'stoneskin' ||
            def.id === 'bastionOfLaw' ||
            def.id === 'holyWeapon'
          ) {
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
          if (def.id === 'deathWard' || def.id === 'interposingHand') {
            const ratioDiff = a.hp.current / Math.max(1, a.hp.max) - b.hp.current / Math.max(1, b.hp.max);
            if (Math.abs(ratioDiff) > 0.05) return ratioDiff;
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
        const spellLevel = def.spell?.level ?? 0;
        let buffScore: number;
        if (def.id === 'haste') buffScore = 56;
        else if (def.id === 'greaterInvisibility') buffScore = 58;
        else if (def.id === 'greaterRestoration') buffScore = 54;
        else if (def.id === 'trueSeeing') buffScore = 52;
        else if (def.id === 'holyWeapon' || def.id === 'oceanicGift') buffScore = 52;
        else if (def.id === 'interposingHand') buffScore = 36;
        else if (def.id === 'stoneskin') buffScore = 48;
        else if (def.id === 'deathWard') buffScore = 46;
        else if (def.id === 'freedomOfMovement') buffScore = 40;
        else if (def.id === 'bastionOfLaw') buffScore = 44;
        else if (def.id === 'bulwarkOfForce') buffScore = 24 + 12 * picked.length;
        else if (def.id === 'bless') buffScore = 46;
        else if (def.id === 'shieldOfFaith') buffScore = 40;
        else if (def.id === 'guidance' || def.id === 'resistance' || spellLevel === 0) buffScore = 18;
        else buffScore = 38 + spellLevel * 4 - (u.slotLevel ?? spellLevel) * 1.5;
        candidates.push({
          cmd: makeActionCmd(actorId, u, { entities: picked }),
          score:
            buffScore +
            (difficulty !== 'novice' && state.combat?.round === 1 && otherAllies.length && spellLevel >= 3 ? 12 : 0),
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
    // Тактические телепорты (Dimension Door, Shadow Step, Misty Step): выход из окружения или рывок к цели.
    if (def.targeting.type === 'point' && outcomes.some((e) => e.e === 'move' && e.kind === 'teleport')) {
      const rangeM = actionRange(state, actor, def, content).long;
      const isBonus = def.economy === 'bonus' || def.economy === 'free';
      const isShadowDash = def.id === 'shadowDash';
      const hpRatio = actor.hp.current / Math.max(1, actor.hp.max);
      const radiantBurn = statuses.has('vampireRadiantBurn');
      if (
        cages.length ||
        ((isRangedOrCaster || (isShadowDash && radiantBurn)) &&
          pinned &&
          (isBonus || hpRatio <= 0.5 || radiantBurn || pinnedShot))
      ) {
        let bestEscape: { pt: Vec3; score: number } | null = null;
        for (const r of [Math.min(rangeM, 9), Math.min(rangeM, 6), Math.min(rangeM, 4)]) {
          for (const rawPt of ring(actor.pos, r)) {
            const pt = { x: rawPt.x, y: groundHeightAt(view, rawPt.x, rawPt.z), z: rawPt.z };
            if (!validateAction(state, actorId, def.id, { point: pt }, u.opts, content, view).ok) continue;
            const minEnemy = Math.min(...hostiles.map((e) => flatDistance(pt, e.pos)));
            if (risk.at(pt) || cages.some((h) => insideCage(h, pt)) || (!cages.length && minEnemy < 4)) continue;
            const sc =
              (cages.length ? 95 : isBonus ? 56 : 48) +
              (def.apex === 'dimensionalTravel' ? 15 : 0) +
              (isShadowDash && radiantBurn ? 18 : 0) +
              Math.min(minEnemy, 12) +
              shelter(state, actor, pt, hostiles, ctx) * (difficulty === 'master' ? 3 : 1) +
              (pt.y - actor.pos.y) * 4 -
              (u.slotLevel ?? 0) * 3;
            if (!bestEscape || sc > bestEscape.score) bestEscape = { pt, score: sc };
          }
          if (bestEscape && difficulty !== 'master') break;
        }
        if (bestEscape) {
          candidates.push({
            cmd: makeActionCmd(actorId, u, { point: bestEscape.pt }),
            score:
              pinnedShot && isBonus && difficulty !== 'novice'
                ? Math.max(bestEscape.score, bestStaticOffense + 8)
                : bestEscape.score,
            tag: `teleportEscape:${def.id}`,
          });
        }
      } else if (
        (profile === 'melee' || profile === 'beast' || isShadowDash) &&
        bestStaticOffense <= 0 &&
        (isBonus || isShadowDash) &&
        hostiles[0]
      ) {
        const target = hostiles[0];
        if (flatDistance(actor.pos, target.pos) > 3.5) {
          for (const rawPt of ring(target.pos, 1.5)) {
            const pt = { x: rawPt.x, y: groundHeightAt(view, rawPt.x, rawPt.z), z: rawPt.z };
            if (!risk.at(pt) && validateAction(state, actorId, def.id, { point: pt }, u.opts, content, view).ok) {
              candidates.push({
                cmd: makeActionCmd(actorId, u, { point: pt }),
                score: 48 - (u.slotLevel ?? 0) * 3,
                tag: `teleportEngage:${def.id}:${target.id}`,
              });
              break;
            }
          }
        }
      }
      continue;
    }
    // Призывы в точку рядом с врагом (Spiritual Weapon, Guardian of Faith, Faithful Hound, Giant Insect, Summon Elemental/Aberration/Construct/Beast/Fey/Undead и т.п.).
    if (
      def.targeting.type === 'point' &&
      outcomes.some((e) => e.e === 'summon') &&
      (!def.spell?.concentration || hasActiveConcentrationValue(state, actor) === 'none')
    ) {
      const alreadySummoned = Object.values(state.entities).some(
        (c) => c.summon?.ownerId === actor.id && c.summon.sourceAction === def.id && c.life.state === 'alive',
      );
      if (!alreadySummoned) {
        let bestSummonPoint: Vec3 | undefined;
        for (const target of hostiles.slice(0, 3)) {
          const probes = [
            ...[1.5, 2.2, 3.0].flatMap((r) =>
              ring(target.pos, r).map((pt) => ({
                x: pt.x,
                y: groundHeightAt(view, pt.x, pt.z),
                z: pt.z,
              })),
            ),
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
          const slotLvl = u.slotLevel ?? def.spell?.level ?? 2;
          const summonBase =
            def.id === 'bladeOfDisaster'
              ? 140
              : slotLvl >= 6
                ? 82
                : slotLvl >= 5
                  ? 74
                  : slotLvl >= 4
                    ? 66
                    : slotLvl >= 3
                      ? 60
                      : 56;
          candidates.push({
            cmd: makeActionCmd(actorId, u, { point: bestSummonPoint }),
            score: summonBase - slotLvl * 2.5,
            tag: `summon:${def.id}`,
          });
        }
      }
      continue;
    }
    // Баффы классов, L4 само-баффы/ауры и L6–8 стойки.
    if (def.targeting.type === 'self' && validateAction(state, actorId, def.id, {}, u.opts, content, view).ok) {
      const applies = (st: string) => outcomes.some((e) => e.e === 'applyStatus' && e.status === st);
      if (def.spell?.concentration && hasActiveConcentrationValue(state, actor) !== 'none') continue;
      if (def.id === 'timeStop') {
        if (!state.combat?.extraTurns && hostiles.length)
          candidates.push({
            cmd: makeActionCmd(actorId, u, {}),
            score: pinned || actor.hp.current < actor.hp.max * 0.45 ? 150 : 78,
            tag: `buff:${def.id}`,
          });
      } else if (def.id === 'antimagicField') {
        const nearby = [...hostiles, ...otherAllies].filter((t) => creatureDistance(actor, t) <= 3 + EPS);
        const score =
          antimagicConeScore(state, actor, nearby, content) * 2 -
          (profile === 'caster' || profile === 'support' ? 45 : 0);
        if (score > 10) candidates.push({ cmd: makeActionCmd(actorId, u, {}), score, tag: `buff:${def.id}` });
      } else if (def.id === 'holyAura') {
        const protectedCount = allies.filter(
          (a) => a.life.state === 'alive' && creatureDistance(a, actor) <= 9 + EPS && !inAntimagic(state, a, content),
        ).length;
        const score = 22 + 24 * protectedCount + Math.min(3, hostiles.length) * 11;
        if (!statuses.has('holyAura'))
          candidates.push({ cmd: makeActionCmd(actorId, u, {}), score, tag: `buff:${def.id}` });
      } else if (applies('crownOfStars') && !statuses.has('crownOfStars') && actor.hp.current > actor.hp.max * 0.25) {
        candidates.push({
          cmd: makeActionCmd(actorId, u, {}),
          score: 76 - (u.slotLevel ?? 7) * 1.5,
          tag: `buff:${def.id}`,
        });
      } else if (
        applies('rage') &&
        !statuses.has('rage') &&
        hostiles.some(
          (t) =>
            creatureDistance(actor, t) <= movementLeft + 1.5 + EPS &&
            !wallBlocks(state, content, actor.pos, t.pos, 'blocksMovement'),
        )
      ) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 58, tag: `buff:${def.id}` });
      } else if (def.id === 'globeOfInvulnerability') {
        const sc = wardScore(state, actor, allies, hostiles, content, true, u.slotLevel ?? def.spell?.level ?? 6);
        if (sc > 0) candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: sc, tag: `buff:${def.id}` });
      } else if (applies('circleOfPower')) {
        const sc = wardScore(state, actor, allies, hostiles, content, false, u.slotLevel ?? def.spell?.level ?? 5);
        if (sc > 0) candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: sc, tag: `buff:${def.id}` });
      } else if (applies('misled') && !statuses.has('misled') && (pinned || actor.hp.current <= actor.hp.max * 0.75)) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 54, tag: `buff:${def.id}` });
      } else if (applies('reckless') && !statuses.has('reckless') && bestStaticOffense > 0) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: bestStaticOffense + 6, tag: `buff:${def.id}` });
      } else if (
        applies('wildShape') &&
        !statuses.has('wildShape') &&
        (u.variant === 'polarBear' || u.variant === 'direWolf' || pinned || actor.hp.current <= actor.hp.max * 0.75)
      ) {
        const hasRangedConcSpell =
          !actor.concentration &&
          actions.some(
            (a) =>
              (a.def.id === 'moonbeam' ||
                a.def.id === 'callLightning' ||
                a.def.id === 'faerieFire' ||
                a.def.id === 'entangle' ||
                a.def.id === 'wallOfFire') &&
              a.slotLevel !== undefined &&
              staticOffense.some((cand) => cand.tag.startsWith(`aoe:${a.def.id}`)),
          );
        const lowHp = actor.hp.current <= actor.hp.max * 0.75;
        let wsScore = u.variant === 'polarBear' ? 62 : u.variant === 'direWolf' ? 58 : 54;
        if (hasRangedConcSpell && !pinned && !lowHp) wsScore = 14;
        else if (actor.concentration || pinned || lowHp)
          wsScore = u.variant === 'polarBear' ? 66 : u.variant === 'direWolf' ? 62 : 56;
        candidates.push({
          cmd: makeActionCmd(actorId, u, {}),
          score: wsScore,
          tag: `buff:${def.id}`,
        });
      } else if (applies('innateSorcery') && !statuses.has('innateSorcery')) {
        const apotheosis = actor.classes.some((cl) => cl.classId === 'sorcerer' && cl.level === 20);
        candidates.push({
          cmd: makeActionCmd(actorId, u, {}),
          score: apotheosis && bestStaticOffense ? bestStaticOffense + 8 : 56,
          tag: `buff:${def.id}`,
        });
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
      } else if (
        (applies('fireShieldWarm') || applies('fireShieldChill')) &&
        !statuses.has('fireShieldWarm') &&
        !statuses.has('fireShieldChill')
      ) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 50, tag: `buff:${def.id}` });
      } else if (applies('shadowOfMoil') && !statuses.has('shadowOfMoil')) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 56, tag: `buff:${def.id}` });
      } else if (applies('fountOfMoonlight') && !statuses.has('fountOfMoonlight')) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 54, tag: `buff:${def.id}` });
      } else if (applies('conjureMinorElementals') && !statuses.has('conjureMinorElementals')) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 56, tag: `buff:${def.id}` });
      } else if (applies('mantleOfMajesty') && !statuses.has('mantleOfMajesty')) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 54, tag: `buff:${def.id}` });
      } else if (
        applies('auraOfVitality') &&
        !statuses.has('auraOfVitality') &&
        allies.some((a) => a.hp.current < a.hp.max * 0.75)
      ) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 58, tag: `buff:${def.id}` });
      } else if (
        applies('auraOfLife') &&
        !statuses.has('auraOfLife') &&
        allies.some((a) => a.life.state === 'downed' || a.hp.current < a.hp.max * 0.65)
      ) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 60, tag: `buff:${def.id}` });
      } else if (applies('auraOfPurity') && !statuses.has('auraOfPurity') && allies.length >= 2) {
        candidates.push({ cmd: makeActionCmd(actorId, u, {}), score: 44, tag: `buff:${def.id}` });
      } else if (
        applies('psiPoweredLeap') &&
        !statuses.has('psiPoweredLeap') &&
        !isRangedOrCaster &&
        bestStaticOffense <= 0
      ) {
        candidates.push({
          cmd: makeActionCmd(actorId, u, {}),
          score: u.variant === 'free' ? 48 : 38,
          tag: `buff:${def.id}`,
        });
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
          const slotLevel = minLvl > 0 ? availableSpellLevels(actor, aDef)[0] : undefined;
          if (minLvl > 0 && slotLevel === undefined) return false;
          return actionReasons(state, actorId, id, content, slotLevel !== undefined ? { slotLevel } : {}, view).some(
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

  // 4. Отход прижатого хрупкого стрелка/мага/саппорта или безвредной формы (овцы).
  const kite = !turn.moved && !hasActionLeft && (difficulty === 'master' || risk.at(actor.pos) > 0);
  if ((isRangedOrCaster || isHarmlessForm) && (pinned || kite) && speed > 0 && movementLeft >= 2.2) {
    const retreat = findRetreatPoint(state, actor, hostiles, movementLeft, ctx, risk, difficulty);
    if (retreat) {
      if (!retreat.oa) {
        candidates.push({
          cmd: { t: 'moveTo', actor: actorId, dest: retreat.dest },
          score: pinned ? Math.max(58, pinnedShot ? bestStaticOffense + 12 : 0) : 14,
          tag: pinned ? 'retreat:safe' : 'kite',
        });
      } else {
        const disengageAct =
          actions.find((u) => u.def.apex === 'speedDisengage') ??
          actions.find((u) => u.role === 'disengage' && u.def.economy === 'bonus') ??
          actions.find((u) => u.role === 'disengage');
        if (disengageAct) {
          const isBonus = disengageAct.def.economy === 'bonus';
          const fragile = queries.ac(state, actorId, content) <= 14 && actor.hp.current <= actor.hp.max * 0.7;
          if (
            isBonus ||
            (difficulty !== 'novice' && profile === 'ranged' && bestStaticOffense < 55) ||
            (fragile && bestStaticOffense < 42)
          ) {
            candidates.push({
              cmd: makeActionCmd(actorId, disengageAct, {}),
              score: isBonus ? Math.max(60, pinnedShot ? bestStaticOffense + 9 : 0) : 55,
              tag: `disengage:${disengageAct.def.id}`,
            });
          }
        }
      }
    }
  }

  // 5. Перемещение для атаки/заклинания (или для лучшей позиции AoE).
  const offensiveActions = actions.filter((u) => isOffensiveRole(u.role));
  let bestMoveOffense = 0;

  if (
    !isHarmlessForm &&
    !isResilientSphere &&
    movementLeft >= 1.0 &&
    speed > 0 &&
    offensiveActions.length > 0 &&
    (hasActionLeft || !turn.bonusUsed)
  ) {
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
    const tryMoveOffense = (dest: Vec3, cost: number, points: Vec3[], tag: string, positioning = 0) => {
      if (flatDistance(actor.pos, dest) < 0.75) return;
      if (testedDests.some((p) => flatDistance(p, dest) < 0.6 && Math.abs(p.y - dest.y) < 0.5)) return;
      testedDests.push(dest);

      const oa = leavingReachProvokes(state, actorId, points, content, view).length;
      const exposure = risk.path(points);
      if (bestStaticOffense > 0 && (exposure || (oa && isRangedOrCaster))) return;
      // Шаг для конуса не требует повторного перебора всех сфер, стен и цепных заклинаний.
      const moveActions = tag.startsWith('moveAoe:')
        ? offensiveActions.filter((a) => a.def.targeting.type === 'area' && a.def.targeting.origin === 'self')
        : offensiveActions;
      const moveOff = evaluateOffenseFrom(
        state,
        actor,
        dest,
        moveActions,
        hostiles,
        otherAllies,
        burstProps,
        profile,
        ctx,
        difficulty,
      );
      const best = moveOff.reduce((m, c) => Math.max(m, c.score), 0);
      if (best <= 0) return;

      let penalty = cost * 0.45 + oa * (difficulty === 'master' ? 32 : 20) + exposure - positioning;
      // Стрелок/маг на возвышенности не спускается вниз, если уже может стрелять сверху.
      if (isRangedOrCaster && onHighGround && bestStaticOffense > 0 && dest.y < actor.pos.y - 0.5) {
        penalty += 50;
      }
      const adjusted = best - penalty;
      if (bestStaticOffense > 0 && adjusted - field.at(dest) <= bestStaticOffense + 5 - field.here) return;

      bestMoveOffense = Math.max(bestMoveOffense, adjusted);
      candidates.push({
        cmd: { t: 'moveTo', actor: actorId, dest },
        score: adjusted,
        tag,
      });
    };

    if (primaryForApproach && primaryForApproach.def.targeting.type === 'creature') {
      const threatening = new Set(hostiles.filter((enemy) => exposed.some((a) => creatureDistance(a, enemy) <= 1.5)));
      const intercept = (enemy: Creature) => threatening.has(enemy);
      const targetsToApproach = (
        defending ? [...hostiles].sort((a, b) => Number(intercept(b)) - Number(intercept(a))) : hostiles
      ).slice(0, MAX_APPROACH_TARGETS);
      for (const target of targetsToApproach) {
        const range =
          actionRange(state, actor, primaryForApproach.def, content).long +
          footprintRadius(actor.size) +
          footprintRadius(target.size);
        const distance = flatDistance(actor.pos, target.pos);
        if (distance > movementLeft + range + EPS) continue;
        if (distance <= range && staticOffense.some((c) => c.tag === `off:${primaryForApproach.def.id}:${target.id}`))
          continue;
        const desired = Math.min(range, distance);
        if (primaryForApproach.role === 'meleeAttack' && difficulty !== 'novice' && !turn.moved) {
          const partner = otherAllies.find((a) => creatureDistance(a, target) <= 1.5);
          if (partner) {
            const k = (range - 0.1) / Math.max(0.1, flatDistance(partner.pos, target.pos));
            const x = target.pos.x + (target.pos.x - partner.pos.x) * k;
            const z = target.pos.z + (target.pos.z - partner.pos.z) * k;
            const flank = planPath(state, actor.id, { x, z, y: groundHeightAt(view, x, z) }, ctx);
            const end = flank?.points.at(-1);
            if (flank && end && flank.cost <= movementLeft + EPS && !risk.path(flank.points))
              tryMoveOffense(end, flank.cost, flank.points, `flank:${target.id}`, 10);
          }
        }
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
          tryMoveOffense(walk.dest, walk.cost, walk.points, `moveAtk:${target.id}`, intercept(target) ? 18 : 0);
        }
      }
    }

    // Проверяем шаг для конусного/ближнего AoE, если рядом есть пара врагов.
    const selfAoe = offensiveActions.find(
      (u) => u.role === 'aoeHarmful' && u.def.targeting.type === 'area' && u.def.targeting.origin === 'self',
    );
    if (selfAoe && hostiles.length >= 2 && !turn.moved && difficulty !== 'novice') {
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

  let detourCost = Infinity;
  // 6. Сближение и Dash, если враги вне досягаемости в этом ходу (не тратить ход впустую!).
  if (
    !isHarmlessForm &&
    !isResilientSphere &&
    speed > 0 &&
    bestStaticOffense <= 0 &&
    bestMoveOffense <= 0 &&
    (hasActionLeft || statuses.has('dashing')) &&
    !pinned &&
    !statuses.has('disengaged')
  ) {
    const nearest = [...hostiles].sort((a, b) => {
      const diff = flatDistance(actor.pos, a.pos) - flatDistance(actor.pos, b.pos);
      return Math.abs(diff) > 1e-9 ? diff : cmpStr(a.id, b.id);
    });
    const dashAction =
      actions.find((u) => u.role === 'dash' && u.def.economy === 'bonus') ?? actions.find((u) => u.role === 'dash');

    const rad = footprintRadius(actor.size);
    const pathOptions = { radius: rad, ...movementBlockers(state, actor) };
    const approach = (target: Creature, clearance: number, start: number, end: number) => {
      let best: { points: Vec3[]; cost: number; targetId: EntityId } | undefined;
      const probePoints = ring(target.pos, rad + footprintRadius(target.size) + clearance)
        .map((pt, idx) => ({ pt, idx, dist: flatDistance(pt, actor.pos) }))
        .sort((a, b) => {
          if (Math.abs(a.dist - b.dist) > 1e-9) return a.dist - b.dist;
          if (a.pt.x !== b.pt.x) return a.pt.x - b.pt.x;
          if (a.pt.z !== b.pt.z) return a.pt.z - b.pt.z;
          return a.idx - b.idx;
        })
        .map((entry) => entry.pt);
      for (const pt of probePoints.slice(start, end)) {
        const path = findPath(view, actor.pos, pt, pathOptions);
        if (!path || path.points.length < 2) continue;
        const cost = movementCost(state, content, view, actorId, path.points);
        if (!best || cost < best.cost) best = { points: path.points, cost, targetId: target.id };
      }
      return best;
    };
    // Try the usual near-side cells first, then the far side, other targets and
    // a wider melee ring for crowded bridges. Never repeat a failed probe.
    let bestPathToEnemy: ReturnType<typeof approach>;
    for (const target of nearest.slice(0, 2)) {
      bestPathToEnemy = approach(target, 0.35, 0, 4);
      if (bestPathToEnemy) break;
    }
    if (!bestPathToEnemy) {
      for (const [i, target] of nearest.entries()) {
        bestPathToEnemy = approach(target, 0.35, i < 2 ? 4 : 0, 8) ?? approach(target, 1.5, 0, 8);
        if (bestPathToEnemy) break;
      }
    }

    if (bestPathToEnemy) {
      if (!risk.path(bestPathToEnemy.points)) detourCost = bestPathToEnemy.cost;
      if (dashAction && speed > 0 && !statuses.has('dashing') && bestPathToEnemy.cost > movementLeft + EPS) {
        if (state.combat?.field?.warnings.length)
          dashDest = partialDestination(state, actor, bestPathToEnemy.points, movementLeft + speed, ctx) ?? actor.pos;
        candidates.push({
          cmd: makeActionCmd(actorId, dashAction, {}),
          score: dashAction.def.economy === 'bonus' ? 24 : 20,
          tag: `dash:${dashAction.def.id}`,
        });
      }
      if (movementLeft >= 1.0) {
        const dest = partialDestination(state, actor, bestPathToEnemy.points, movementLeft, ctx);
        const path = dest && planPath(state, actorId, dest, ctx);
        if (
          dest &&
          path &&
          !risk.path(path.points) &&
          !leavingReachProvokes(state, actorId, path.points, content, view).length
        ) {
          candidates.push({
            cmd: { t: 'moveTo', actor: actorId, dest },
            score: 15,
            tag: `advance:${bestPathToEnemy.targetId}`,
          });
        }
      }
    }
  }

  if (
    hasActionLeft &&
    bestStaticOffense <= 0 &&
    bestMoveOffense <= 0 &&
    !isHarmlessForm &&
    !isResilientSphere &&
    state.hazards.length
  ) {
    if (
      detourCost > movementLeft &&
      actions.some((u) => u.def.id === RELEASE_WALL) &&
      stalledBehindWall(state, actor, hostiles, content)
    ) {
      candidates.push({
        cmd: { t: 'useAction', actor: actorId, action: RELEASE_WALL, targets: {} },
        score: 80,
        tag: 'releaseWall',
      });
    }
    // Compare the cost of the available detour with time to open a hole.
    // Don't shoot arbitrary scenery or use saves that only resolve on creatures.
    for (const { panel, hp, ac, remaining, enemies } of blockingPanels(state, actor, hostiles, content)) {
      const spec = { props: [panel.id] };
      const distance = flatDistance(actor.pos, panel.pos);
      let approach: UsableAction | undefined;
      for (const u of offensiveActions) {
        const { def } = u;
        if (
          def.targeting.type !== 'creature' ||
          !(
            def.resolution.kind === 'attack' ||
            (def.resolution.kind === 'auto' && def.outcomes.always?.some((e) => e.e === 'damage'))
          )
        )
          continue;
        const damage = damageOf(state, content, actorId, def, undefined, u.slotLevel, u.itemId);
        if (!damage || ['poison', 'psychic'].includes(damage.type)) continue;
        const check = validateAction(state, actorId, def.id, spec, u.opts, content, view);
        if (!check.ok) {
          if (check.reasons.some((r) => r.code === 'tooFar')) approach ??= u;
          continue;
        }
        const req = attackOf(state, actor, def, content, '', u.itemId);
        const chance = req
          ? queries.attackOdds(
              state,
              actorId,
              panel.id,
              content,
              { kind: req.kind, ability: req.ability, itemId: req.weapon.itemId },
              { ac, action: def.id },
            ).chance
          : 1;
        const attacks = isAttackActionPart(def) ? turn.attacksLeft || attacksPerAction(state, actorId, content) : 1;
        const amount = damage.avg * (panel.kind === 'icePanel' && damage.type === 'fire' ? 2 : 1);
        const rounds = Math.ceil(hp / Math.max(1, amount * attacks * chance));
        if (remaining <= rounds) continue;
        const direct = Math.min(...enemies.map((e) => flatDistance(actor.pos, e.pos)));
        const saved = (detourCost - direct) / Math.max(1, speed) - rounds;
        if (saved < 0) continue;
        const score =
          22 + Math.min(3, saved) * 6 + Math.min(hp, amount) * chance * 0.6 - (u.slotLevel ?? 0) * 3 - distance * 0.1;
        if (score > 0) candidates.push({ cmd: makeActionCmd(actorId, u, spec), score, tag: `breach:${panel.id}` });
      }
      if (
        approach &&
        !Number.isFinite(detourCost) &&
        movementLeft >= 1 &&
        remaining > 1 &&
        !candidates.some((c) => c.tag.startsWith('breach:'))
      ) {
        const attack = approach;
        const walk = approachPoint(
          state,
          actor,
          panel.pos,
          1.5,
          ctx,
          (p) =>
            validateAction(atPosition(state, actor, p), actorId, attack.def.id, spec, attack.opts, content, view).ok,
        );
        const dest = walk && partialDestination(state, actor, walk.points, movementLeft, ctx);
        if (walk && dest && !risk.path(walk.points) && flatDistance(dest, actor.pos) > 0.5)
          candidates.push({ cmd: { t: 'moveTo', actor: actorId, dest }, score: 16, tag: `approachWall:${panel.id}` });
      }
    }
  }

  // 7. Освобождение из захвата или пут, либо Dodge как последний полезный вариант вместо пустого хода.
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
  if (statuses.has('restrained')) {
    const escRestraint = actions.find((u) =>
      u.def.outcomes.onCheckSuccess?.some(
        (e) =>
          e.e === 'removeStatus' &&
          (e.status === 'restrained' ||
            (typeof e.status === 'string' && content.statuses[e.status]?.implies?.includes('restrained') === true)),
      ),
    );
    if (escRestraint && validateAction(state, actorId, escRestraint.def.id, {}, escRestraint.opts, content, view).ok) {
      candidates.push({
        cmd: makeActionCmd(actorId, escRestraint, {}),
        score: 20,
        tag: `escapeRestraint:${escRestraint.def.id}`,
      });
    }
  }

  if (candidates.length === 0) {
    const dodge = actions.find((u) => u.role === 'dodge');
    if (dodge && validateAction(state, actorId, dodge.def.id, {}, dodge.opts, content, view).ok) {
      candidates.push({ cmd: makeActionCmd(actorId, dodge, {}), score: 4, tag: 'dodge' });
    }
  }

  field.finish(candidates, dashDest);
  // Детерминированная сортировка: по убыванию оценки, при равенстве — по каноническому JSON команды.
  candidates.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
    return cmpStr(JSON.stringify(a.cmd), JSON.stringify(b.cmd));
  });

  return candidates;
}
