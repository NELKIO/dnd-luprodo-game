/**
 * Конвейер действия (документ 11 §8): declare → validate → beforeAction → оплата → `once` → розыгрыш по виду
 * (атака / спасбросок / проверка / авто) → `always` → триггеры лечения → поправка движения хода.
 * Публичный API: `resolveAction`, `resumeAfterReaction`, `openWindow`, `resolveMove`, правила границ хода.
 *
 * Пауза на решении игрока — переигрывание операции из копии состояния (`session.ts`). Пока висит
 * `state.pendingReaction`, допустима только команда `reaction` (A5); после паузы A5 не должен делать
 * пост-обработку команды (конец боя и т.п.) — она случится при продолжении.
 *
 * Экономия: `action` — действие (часть действия «Атака» тратит атаку начатого действия, Extra Attack —
 * `resourceMax attack`); `bonus` — бонусное действие (атака свойства Light — раз в ход после атаки лёгким оружием
 * в действии «Атака»; с мастерством Nick этого оружия — без бонусного действия; урон без положительного мода);
 * `{ movement }` — метры движения; `free` — без траты. Цены (`costs`): ресурсы, ячейки (`chosenSlot` — выбранный
 * круг; 2024: одна ячейка на заклинание за ход), встроенная реакция.
 */

import { absentFromMap, spellCircle, suppressed } from '../combat/antimagic';
import { auraTurn, markInitialEmanationHits } from '../combat/auras';
import { firstAid, rollDeathSave } from '../combat/death';
import { attemptMazeExit } from '../combat/eighth';
import { encounterHandlers, hasField20 } from '../combat/fieldClock';
import { useFieldDevice } from '../combat/fieldDevices';
import { resolveField20 } from '../combat/fieldPatterns';
import { resolveFeyGuardianStrike } from '../combat/fiends6';
import { pulseGuardians } from '../combat/guardians';
import { damageProp, disintegrateWall, expireHazards, hazardTurn, igniteArea, moveMoonbeam } from '../combat/hazards';
import { initiativeIn } from '../combat/initiative';
import { disperseCloudkill, holyWeaponBearer, rememberHazardMagic } from '../combat/qa5';
import { raiseZombie, spendStar, spray } from '../combat/seventh';
import { summonEffect } from '../combat/summons';
import { interruptTimeStop, isTimeStoppedForOther } from '../combat/timeStop';
import { openRound } from '../combat/turns';
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds, relationOf, withShadowSight } from '../conditions/predicates';
import { type AiReactionDecider, reject } from '../context';
import { type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { emit } from '../events/emit';
import { validEncounterState } from '../guards';
import { toMeters } from '../math/abilities';
import { evaluateValue } from '../math/values';
import { collectModifiers, hasDirectTag, isBanished, isEnclosedSphere, levelFactor } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import { defaultSpellSlotLevel, hasMartialArts, requireCreature } from '../queries/creature';
import { halfSpeed, speedOf, standUpCost } from '../queries/speed';
import { rollDie } from '../rng/dice';
import { creatureDistance, distanceToPoint, flatDistance, footprintRadius } from '../spatial/footprint';
import { groundHeightAt } from '../spatial/height';
import { hasLineOfSight, TARGET_CENTER_HEIGHT } from '../spatial/los';
import { mapView } from '../spatial/mapView';
import { canLand } from '../spatial/nav';
import { detAtan2, facingBetween } from '../spatial/vision';
import { filterGlobeTargets, solidWallBlocks, stonePanel, wallBlocks } from '../spatial/walls';
import { endEmptyConcentration, removeStatuses, removeStatusInstance } from '../statuses/apply';
import { endConcentration, startConcentration } from '../statuses/concentration';
import { endStatusesOnEvent, tickStatuses } from '../statuses/tick';
import type { ActionDef, CondResult, ContentBundle, PipelineWindow } from '../types/content';
import type { Ability, ActionId, EntityId, ValueExpr, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { dropThrown } from '../world/items';
import { commitApex, divineWish, endNightSpirit, finishWish, recallSlot, updateBlinkSteps, wishBacklash } from './apex';
import { type AttackRequest, attackRequestFor, chooseWithin, fromAction, performAttack } from './attack';
import { finishCapCast, searingVengeance, startChannel, travelParty } from './capstones14';
import { addGroup, type DamageGroup, damageHook, dealDamage, isTargetDamage, rollGroups } from './damage';
import {
  actionRange,
  areaPoints,
  canUseHaste,
  canUseSurge,
  castLevel,
  declaredAction,
  isAttackActionPart,
  isCantripAttackAction,
  isLightExtraAttack,
  isMagicMissileAction,
  lightExtraEconomy,
  markForMove,
  quickened,
  SMITE_ACTION_IDS,
  steelLanding,
  targetCount,
  unarmedLineage,
  usesChosenSlot,
  validateAction,
  variantAction,
  type WeaponUse,
  weaponFor,
} from './declare';
import {
  type ActionSource,
  actionSource,
  actionsAllowed,
  addUsage,
  attacksPerAction,
  canPay,
  featuresOf,
  resetUsage,
  spend,
} from './economy';
import { pickLegendaryAction } from './legendary';
import { resolveMoveIn } from './reactions';
import { consumeMagicItemCharge, isMagicItemChargeOrScroll, payPsychicVeil } from './rogue14';
import { runEffects } from './run';
import { type ResolvedTargets, resolveAbilityCheck, resolveContest, resolveSave, storyCheck } from './saves';
import {
  cloneState,
  type MoveSpec,
  type PipelineOp,
  PipelinePause,
  parseResume,
  type ReactionCommand,
  type ReactionDecision,
  type ResumeRecord,
  type Session,
  toJson,
  type UseActionCommand,
  type WindowContext,
} from './session';
import { checkStealthRevealByObserver } from './stealth';
import { BASE_REACH, creaturesInArea, EPS, pointInArea, type ResolvedArea, reachOf, resolveArea } from './targets';
import { finishHighAction, shareSpell } from './tier16';
import { fireTriggers } from './triggers';
import { adjustRoll, afterRollWindow, openWindowIn } from './windows';

// ─── Сессия ─────────────────────────────────────────────────────────────────

/**
 * Сессия конвейера с обработчиками эффектов `damage` (окна урона), `attack`, `useAction`, `adjustRoll` и розыгрышем
 * взрывов объектов.
 */
export function makeSession(
  content: ContentBundle,
  map: CompiledMap | undefined,
  decisions: ReactionDecision[],
  decideAiReaction?: AiReactionDecider,
): Session {
  const session: Session = {
    content,
    map,
    decisions,
    cursor: 0,
    active: new Set(),
    attackUsage: new Map(),
    depth: 0,
    handled: new Set(),
    ...(decideAiReaction ? { decideAiReaction } : {}),
    hooks: (extra) => ({
      session,
      afterRoll: (d, ctx, out) => afterRollWindow(d, session, ctx, out),
      damage: damageHook(session),
      summon: summonEffect,
      attack: (d, effect, ctx, c, out) => {
        const self = ctx.roles.self;
        const attacker = self !== undefined ? d.entities[self] : undefined;
        if (!attacker) return;
        const target =
          effect.target === 'chooseWithin'
            ? chooseWithin(d, attacker, ctx.roles.target, effect.within ? toMeters(effect.within) : 1.5, c)
            : ctx.roles[effect.target];
        if (target === undefined || !d.entities[target]) return;
        // A previous Open Hand push may have moved this target out of reach mid-Flurry.
        const victim = d.entities[target];
        if (ctx.event?.action === 'flurryOfBlows' && victim && creatureDistance(attacker, victim) > BASE_REACH + EPS)
          return;
        const req = attackRequestFor(d, attacker, effect.with, target, c);
        if (!req) return;
        performAttack(
          d,
          session,
          {
            ...req,
            parentAction: ctx.saveAction ?? ctx.event?.action,
            ...(effect.noAbilityModToDamage ? { noAbilityModToDamage: true } : {}),
            ...(effect.extraDamage !== undefined ? { extraDamage: effect.extraDamage } : {}),
          },
          out,
        );
      },
      useAction: (d, effect, ctx, _c, out) => {
        const self = ctx.roles.self;
        if (self === undefined) return;
        const target = effect.target !== undefined ? ctx.roles[effect.target] : undefined;
        const cmd: UseActionCommand = {
          t: 'useAction',
          actor: self,
          action: effect.action,
          targets: target !== undefined ? { entities: [target] } : {},
        };
        if (effect.legendaryCost !== undefined) {
          if (!validateAction(d, self, cmd.action, cmd.targets, {}, content, session.map, 'legendary').ok) return;
          resolveLegendaryAction(d, session, cmd, effect.legendaryCost, out);
        } else resolveActionIn(d, session, cmd, out, { free: effect.free });
      },
      adjustRoll: (d, effect, ctx, c) => {
        if (extra?.roll) adjustRoll(d, extra.roll, effect, ctx.roles, c, ctx.slotLevel);
      },
    }),
    burst: (d, action, at, sourceId, out) =>
      resolveAreaEffects(
        d,
        session,
        { action, centers: [{ anchor: '', at }], ...(sourceId !== undefined ? { sourceId } : {}) },
        out,
      ),
    fork: () => makeSession(content, map, []),
  };
  return session;
}

// ─── Цели ───────────────────────────────────────────────────────────────────

function propsInArea(state: GameState, session: Session, area: ResolvedArea): string[] {
  const view = session.map ? mapView(session.map, state) : undefined;
  return (view?.def.props ?? state.hazards.flatMap((h) => stonePanel(h) ?? []))
    .filter(
      (p) =>
        session.content.props?.[p.kind]?.breakable &&
        !state.props[p.id]?.destroyed &&
        pointInArea(p.pos, area) &&
        !wallBlocks(state, session.content, area.origin, p.pos, 'blocksProjectiles', p.id) &&
        (!view ||
          hasLineOfSight({ ...view, blockers: view.blockers.filter((b) => b.propId !== p.id) }, area.origin, p.pos, {
            fromHeight: area.fromHeight,
            toHeight: 0.5,
          })),
    )
    .map((p) => p.id)
    .sort();
}

function unionAreas(
  draft: GameState,
  session: Session,
  areas: ResolvedArea[],
  excludeNeutral: boolean,
  sourceId?: EntityId,
  exclude?: EntityId,
) {
  const originByTarget = new Map<EntityId, Vec3>();
  const props = new Set<string>();
  for (const area of areas) {
    const ids = creaturesInArea(draft, session.map, area, { excludeNeutral, content: session.content, sourceId });
    for (const id of ids) {
      const c = draft.entities[id];
      if (!c || id === exclude) continue;
      const prev = originByTarget.get(id);
      if (!prev || distanceToPoint(c, area.origin) < distanceToPoint(c, prev)) originByTarget.set(id, area.origin);
    }
    for (const prop of propsInArea(draft, session, area)) props.add(prop);
  }
  return { originByTarget, props };
}

function resolveTargets(
  draft: GameState,
  session: Session,
  actor: Creature,
  def: ActionDef,
  cmd: UseActionCommand,
): ResolvedTargets {
  const t = def.targeting;
  const spec = cmd.targets ?? {};
  if (t.type === 'self') return { entities: [actor.id], props: [] };
  if (t.type === 'creature') {
    const entities = [...(spec.entities ?? [])];
    const props = [...(spec.props ?? [])];
    const first = draft.entities[entities[0] ?? ''];
    if (def.id === 'hailOfThorns' && first) {
      const area: ResolvedArea = {
        shape: 'sphere',
        origin: { ...first.pos },
        size: toMeters({ ft: 5 }),
        fromHeight: TARGET_CENTER_HEIGHT,
      };
      return {
        area,
        entities: creaturesInArea(draft, session.map, area, {
          excludeNeutral: true,
          content: session.content,
          sourceId: actor.id,
        }),
        props: propsInArea(draft, session, area),
      };
    }
    if ((def.id === 'eldritchBlast' || def.id === 'flurryOfBlows') && first && entities.length === 1 && !props.length)
      while (entities.length < targetCount(draft, def, actor.id, session.content)) entities.push(first.id);
    return { entities, props };
  }
  if (t.type === 'point') return { entities: [], props: [], ...(spec.point ? { point: { ...spec.point } } : {}) };
  const center = def.id === 'holyBurst' ? holyWeaponBearer(draft, actor.id) : actor;
  if (!center) return { entities: [], props: [] };
  const points = t.maxPoints && t.origin === 'point' ? areaPoints(spec) : undefined;
  const area = resolveArea(center, t, points?.[0] ?? spec.point, spec.direction);
  if (!area) return { entities: [], props: [] };
  const excludeNeutral =
    def.tags.includes('harmful') ||
    def.resolution.kind === 'attack' ||
    def.resolution.kind === 'save' ||
    def.resolution.kind === 'check';
  const areas = points?.map((origin) => ({ ...area, origin })) ?? [area];
  const { originByTarget, props } = unionAreas(draft, session, areas, excludeNeutral, actor.id);
  let entities = [...originByTarget.keys()];
  if (t.origin === 'self' && def.outcomes.always?.some((e) => e.e === 'massHeal' || e.e === 'partyRestoration'))
    entities.unshift(actor.id);
  if (t.filter) {
    const filter = t.filter;
    entities = entities.filter(
      (id) =>
        evaluateCondition(
          filter,
          { state: draft, content: session.content, roles: { self: actor.id, target: id } },
          'fast',
        ).ok,
    );
  }
  return {
    entities,
    props: def.id === 'holyBurst' ? [] : [...props],
    area,
    ...(points ? { areas, originByTarget, point: area.origin } : spec.point ? { point: { ...spec.point } } : {}),
  };
}

// ─── Оплата ─────────────────────────────────────────────────────────────────

function payAction(
  draft: GameState,
  actor: Creature,
  def: ActionDef,
  weapon: WeaponUse,
  cmd: UseActionCommand,
  source: ActionSource | undefined,
  content: ContentBundle,
  out: GameEvent[],
): number {
  const turn = draft.combat?.turn;
  const mine = turn !== undefined && turn.actorId === actor.id;
  let unpaidMovement = 0;
  if (turn && mine) {
    const e = def.economy;
    if (e === 'action') {
      const cantripPart = isCantripAttackAction(draft, actor, def, content);
      const attacks = attacksPerAction(draft, actor.id, content, def.id);
      if (quickened(actor, def)) removeStatuses(draft, actor.id, 'quickenedSpellReady', content, out);
      else if ((isAttackActionPart(def) || cantripPart) && attacks > 1 && turn.attacksLeft > 0) {
        turn.attacksLeft -= 1;
        if (cantripPart) turn.cantripAttackUsed = true;
      } else if (canUseSurge(draft, def)) {
        turn.surgeActionsLeft = Math.max(0, (turn.surgeActionsLeft ?? 0) - 1);
        if (isAttackActionPart(def)) {
          turn.attacksLeft = attacks - 1;
          turn.cantripAttackUsed = false;
        }
      } else if (
        canUseHaste(draft, actor, def) &&
        (turn.actionUsed >= actionsAllowed(draft, actor.id, content) || !isAttackActionPart(def) || attacks === 1)
      )
        turn.hasteUsed = true;
      else {
        turn.actionUsed += 1;
        if (isAttackActionPart(def)) {
          turn.attacksLeft = attacks - 1;
          turn.cantripAttackUsed = false;
        } else if (cantripPart) {
          turn.attacksLeft = attacks - 1;
          turn.cantripAttackUsed = true;
        }
      }
      if (
        isAttackActionPart(def) &&
        weapon.def?.weapon?.properties.includes('light') &&
        turn.lightAttackItem === undefined
      ) {
        if (weapon.itemId !== undefined) turn.lightAttackItem = weapon.itemId;
      }
    } else if (e === 'bonus') {
      if (isLightExtraAttack(def) && weapon.def?.weapon?.properties.includes('light')) {
        const light = lightExtraEconomy(draft, actor, weapon, content);
        turn.lightExtraUsed = true;
        if (!light.nick) turn.bonusUsed = true;
      } else turn.bonusUsed = true;
    } else if (typeof e === 'object' || def.id === 'standUp') {
      const cost = typeof e === 'object' ? toMeters(e.movement) : (standUpCost(draft, actor.id, content) ?? 0);
      unpaidMovement = Math.max(0, cost - turn.movementLeft);
      turn.movementLeft = Math.max(0, turn.movementLeft - cost);
    }
  }
  const usedItemDef = source?.via === 'item' ? content.items[draft.items[source.itemId]?.defId ?? ''] : undefined;
  const freeSpellSlot = source?.via === 'item' && isMagicItemChargeOrScroll(usedItemDef, def);
  if (def.relentless === 'use') addUsage(actor, 'turn', 'relentless');
  if (def.id === 'psychicVeil') payPsychicVeil(draft, actor, out);
  for (const cost of def.costs ?? []) {
    if (freeSpellSlot && cost.res === 'spellSlot') continue;
    const level = cost.level === 'chosenSlot' ? defaultSpellSlotLevel(actor, def, content, cmd.slotLevel) : cost.level;
    spend(draft, actor.id, cost.res, cost.amount, level, out);
    if (cost.res === 'spellSlot' && level !== undefined && turn && mine && def.spell)
      turn.spellSlotSpentThisTurn = true;
  }
  const l = def.limits;
  // Stunning Strike uses its once-per-turn limit on a hit, not the attempt.
  if (l && def.id !== 'stunningStrike') {
    if ('recharge' in l) addUsage(actor, 'recharge', def.id);
    else addUsage(actor, l.per, `action:${def.id}`);
  }
  if (source?.via === 'granted' && source.grant.uses !== undefined) {
    const g = (actor.grantedActions ?? []).find((x) => x.id === source.grant.id);
    if (g && g.uses !== undefined) {
      g.uses -= 1;
      if (g.uses <= 0) {
        actor.grantedActions = (actor.grantedActions ?? []).filter((x) => x.id !== g.id);
        emit(draft, out, { t: 'actionRevoked', who: actor.id, action: g.action, grantId: g.id });
      }
    }
  }
  if (source?.via === 'item') {
    consumeMagicItemCharge(draft, actor, source.itemId, def, content, out);
  }
  return unpaidMovement;
}

// ─── Розыгрыш ───────────────────────────────────────────────────────────────

function dealsFire(def: ActionDef): boolean {
  const o = def.outcomes;
  const lists = [
    o.once,
    o.always,
    o.onHit,
    o.onCrit,
    o.onSaveFail,
    Array.isArray(o.onSaveSuccess) ? o.onSaveSuccess : [],
  ];
  return lists.some((l) => (l ?? []).some((e) => e.e === 'damage' && e.type === 'fire'));
}

function isFirstAid(
  def: ActionDef,
  cmd: UseActionCommand,
  content: ContentBundle,
  target: Creature | undefined,
): boolean {
  if (cmd.variant !== undefined || !target || target.life.state !== 'downed') return false;
  return def.id === 'help' || content.actions[def.id]?.extends === 'help';
}

/** Можно ли ещё действовать (не выбыл, не недееспособен). */
function ableToAct(state: GameState, who: EntityId, content: ContentBundle): boolean {
  const c = state.entities[who];
  return !!c && c.life.state === 'alive' && !activeStatusIds(c, content, state).has('incapacitated');
}

/**
 * Розыгрыш действия на черновике. `free` — без проверки и оплаты (эффект `useAction` с `free`). МУТИРУЕТ `draft`.
 * Нарушение условий — ошибка ядра `rules.error.invalidAction` (A5 проверяет `validateAction` заранее).
 */
export function resolveActionIn(
  draft: GameState,
  session: Session,
  cmd: UseActionCommand,
  out: GameEvent[],
  mode: { free?: boolean } = {},
): void {
  const content = session.content;
  if (isTimeStoppedForOther(draft, cmd.actor)) return;
  const map = session.map;
  const opts = {
    ...(cmd.slotLevel !== undefined ? { slotLevel: cmd.slotLevel } : {}),
    ...(cmd.variant !== undefined ? { variant: cmd.variant } : {}),
    ...(cmd.itemId !== undefined ? { itemId: cmd.itemId } : {}),
  };
  const base = content.actions[cmd.action];
  if (!base) throw new Error(`rules.error.unknownAction: ${cmd.action}`);
  const cmdTargets = cmd.targets ?? {};
  if (!mode.free) {
    const v = validateAction(draft, cmd.actor, cmd.action, cmdTargets, opts, content, map, 'submit');
    if (!v.ok) throw new Error(`rules.error.invalidAction: ${v.reasons.map((r) => r.code).join(',')}`);
  }
  const actor = requireCreature(draft, cmd.actor);
  const targetId = cmdTargets.entities?.[0];
  const target = targetId !== undefined ? draft.entities[targetId] : undefined;
  const selected = variantAction(base, cmd.variant);
  const resolvedSlot =
    cmd.slotLevel ??
    (usesChosenSlot(selected) && (!selected.spell || selected.spell.level > 0)
      ? defaultSpellSlotLevel(actor, selected, content)
      : undefined);
  const resolvedOpts = {
    ...opts,
    ...(resolvedSlot !== undefined ? { slotLevel: resolvedSlot } : {}),
  };
  let def = divineWish(declaredAction(base, resolvedOpts, actor, target), content, cmd.variant);
  const weapon = weaponFor(draft, actor, def, content, cmd.itemId);
  const slotLevel = castLevel(def, resolvedSlot) ?? actor.summon?.slotLevel;
  const source = mode.free ? undefined : actionSource(draft, actor, cmd.action, content, cmd.itemId);
  let event: EvalEvent = { action: def.id, ...(slotLevel !== undefined ? { slotLevel } : {}) };
  if (def.apex === 'natureMagician') event.createsSlot = true;
  if (def.apex === 'greaterDivineIntervention') event.action = 'wish';
  const ambush =
    !!def.spell &&
    actor.features.includes('magicalAmbush') &&
    ['hidden', 'invisible'].some((id) => activeStatusIds(actor, content, draft).has(id));
  const first = cmdTargets.entities?.[0];

  const declared = emit(draft, out, {
    t: 'actionDeclared',
    actor: actor.id,
    action: def.id,
    targets: cloneState(cmdTargets),
    ...(slotLevel !== undefined ? { slotLevel } : {}),
    ...(opts.variant !== undefined ? { variant: opts.variant } : {}),
  });
  // Concentration breaks when casting starts, before an interrupt can cancel the new spell.
  if (def.spell?.concentration) {
    endConcentration(draft, actor.id, content, out, { session });
    if (!ableToAct(draft, actor.id, content)) return;
  }
  // `endsOn actionDeclared` (Hidden кончается, когда носитель творит заклинание).
  endStatusesOnEvent(
    draft,
    actor.id,
    'actionDeclared',
    { as: 'actor', roles: first !== undefined ? { target: first } : {}, event },
    content,
    out,
  );
  fireTriggers(
    draft,
    session,
    {
      on: 'actionDeclared',
      who: actor.id,
      as: 'actor',
      roles: first !== undefined ? { target: first } : {},
      event,
      ...(slotLevel !== undefined ? { ctx: { slotLevel } } : {}),
    },
    out,
  );
  const before: WindowContext = {
    actor: actor.id,
    ...(first !== undefined ? { target: first } : {}),
    action: def.id,
    event,
    ...(slotLevel !== undefined ? { slotLevel } : {}),
  };
  const declaredAt = { ...actor.pos };
  const aim = target && { ...target.pos };
  openWindowIn(draft, session, 'beforeAction', before, out);
  if (!ableToAct(draft, actor.id, content)) return;
  // Forced displacement during a reaction can invalidate an otherwise legal declaration.
  const moved =
    declaredAt.x !== actor.pos.x ||
    declaredAt.z !== actor.pos.z ||
    aim?.x !== target?.pos.x ||
    aim?.z !== target?.pos.z;
  const lostTarget =
    !mode.free && moved && !validateAction(draft, cmd.actor, cmd.action, cmdTargets, opts, content, map).ok;
  if (before.interrupted || lostTarget) {
    if (!mode.free) {
      if (before.interrupted && def.spell) {
        const costs = def.costs?.filter((cost) => cost.res !== 'spellSlot') ?? [];
        payAction(draft, actor, { ...def, costs }, weapon, cmd, source, content, out);
      } else {
        const { limits: _l, ...noLimits } = def;
        payAction(draft, actor, { ...noLimits, costs: [] }, weapon, cmd, undefined, content, out);
      }
    }
    return;
  }

  const speedBefore = speedOf(draft, actor.id, content);
  const alreadyDashing = activeStatusIds(actor, content).has('dashing');
  const wasBonusUsed = draft.combat?.turn.bonusUsed;
  const hadSteadyAim = activeStatusIds(actor, content).has('steadyAim');
  const level = slotLevel ?? def.spell?.level;
  if (!mode.free && source?.via !== 'item') {
    commitApex(actor, def, level, cmd.variant);
    if (def.spell && level && def.costs?.some((cost) => cost.res === 'spellSlot') && recallSlot(actor, draft, level))
      def = { ...def, costs: def.costs.filter((cost) => cost.res !== 'spellSlot') };
  }
  const unpaidMovement = mode.free ? 0 : payAction(draft, actor, def, weapon, cmd, source, content, out);
  if (def.spell && level) wishBacklash(draft, session, actor, level, out);
  if (def.spell && level !== undefined && ((level >= 5 && level <= 9) || def.id === 'divineSmite'))
    emit(draft, out, { t: 'castCommitted', actor: actor.id, action: def.id, declaredSeq: declared.seq, level });
  if (
    def.id === 'steadyAim' &&
    !actor.features.includes('infiltrationExpertise') &&
    draft.combat?.turn.actorId === actor.id
  ) {
    draft.combat.turn.steadyAimUsed = true;
    draft.combat.turn.movementLeft = 0;
  }
  if (!mode.free && def.spell && def.costs?.some((cost) => cost.res === 'spellSlot')) event.spentSlot = true;
  // Wish has one declaration, Counterspell window and payment. Resolve the duplicate under
  // its own identity so status duration, concentration, Shield and spell-specific effects work.
  if (def.apex === 'greaterDivineIntervention') def = { ...def, id: 'wish' };
  if (def.id === 'wish' && cmd.variant && cmd.variant !== 'wish' && content.actions[cmd.variant]?.spell) {
    def = { ...def, id: cmd.variant };
    event = { ...event, action: def.id };
  }
  const channel = startChannel(actor, def, slotLevel);
  const concentration = def.spell?.concentration === true;
  if (concentration) {
    startConcentration(
      draft,
      actor.id,
      def.id === 'divineIntervention' && cmd.variant && content.actions[cmd.variant]?.spell ? cmd.variant : def.id,
      content,
      out,
      session,
    );
    const conc = actor.concentration;
    if (!conc) return; // A prior delayed blast can incapacitate the caster during replacement.
    if (slotLevel !== undefined) conc.slotLevel = slotLevel;
    if (draft.combat && slotLevel && (def.id === 'hex' || def.id === 'huntersMark')) {
      const hours = slotLevel >= 5 ? 24 : slotLevel >= 3 ? 8 : def.id === 'hex' && slotLevel === 2 ? 4 : 1;
      conc.expiresAtRound = draft.combat.round + hours * 600;
    }
    if (cmd.variant) conc.variant = cmd.variant;
    rememberHazardMagic(actor);
    if (def.id === 'callLightning' && cmdTargets.point) conc.point = { ...cmdTargets.point };
    if ((def.id === 'hex' || def.id === 'huntersMark') && first) conc.markedId = first;
  }
  const mark = markForMove(def.id);
  if (mark && first && actor.concentration) {
    const previous = draft.entities[actor.concentration.markedId ?? ''];
    actor.concentration.markedId = first;
    for (const inst of [...(previous?.statuses ?? [])])
      if (previous && inst.statusId === mark && inst.sourceId === actor.id)
        removeStatusInstance(draft, previous.id, inst.id, content, out);
  }
  if (def.id === 'wildShape') removeStatuses(draft, actor.id, 'wildShape', content, out);

  const targets = resolveTargets(draft, session, actor, def, { ...cmd, targets: cmdTargets });
  const printedLevel = spellCircle(def);
  if (printedLevel !== undefined) filterGlobeTargets(draft, actor.pos, printedLevel, targets, session.map);
  if (def.id === 'psychicScream')
    targets.entities = targets.entities.filter((id) => abilityScore(draft, id, content, 'int') > 2);
  if (draft.combat?.extraTurns) {
    const other = targets.entities.find((id) => id !== actor.id);
    if (other) interruptTimeStop(draft, actor.id, other);
  }
  if (def.id === 'disintegrate')
    targets.entities = targets.entities.filter((id) => {
      const victim = draft.entities[id];
      if (!victim || !isEnclosedSphere(draft, victim, content)) return true;
      removeStatuses(draft, id, 'resilientSphere', content, out);
      return false;
    });
  if (def.id === 'heal' || def.id === 'greaterRestoration')
    for (const id of targets.entities) removeStatuses(draft, id, 'befuddlement', content, out);
  if (def.id === 'disintegrate')
    targets.props = targets.props.filter((id) => !disintegrateWall(draft, session, id, actor.id, out));
  // Поворачиваем действующего лицом к выбранной цели / точке / направлению (если не self).
  if (def.targeting.type !== 'self') {
    const aimPoint =
      (first !== undefined && first !== actor.id ? draft.entities[first]?.pos : undefined) ??
      cmdTargets.point ??
      targets.area?.origin;
    let newFacing = aimPoint ? facingBetween(actor.pos, aimPoint) : undefined;
    if (
      newFacing === undefined &&
      cmdTargets.direction &&
      cmdTargets.direction.x * cmdTargets.direction.x + cmdTargets.direction.z * cmdTargets.direction.z > 1e-12
    ) {
      newFacing = detAtan2(cmdTargets.direction.x, cmdTargets.direction.z);
    }
    if (newFacing !== undefined) {
      actor.facing = newFacing;
      checkStealthRevealByObserver(draft, actor.id, content, session.map, out);
    }
  }
  const roles = { self: actor.id, caster: actor.id };
  const unarmedAbility: Ability =
    hasMartialArts(draft, actor, content) &&
    abilityScore(draft, actor.id, content, 'dex') > abilityScore(draft, actor.id, content, 'str')
      ? 'dex'
      : 'str';
  const massHeal = def.outcomes.always?.find((e) => e.e === 'massHeal');
  const baseCtx: EffectContext = {
    roles,
    event,
    ...(massHeal ? { healingPool: { remaining: massHeal.pool ?? 700, allocation: cmdTargets.healing } } : {}),
    ...(SMITE_ACTION_IDS.has(def.id)
      ? {
          crit:
            target?.statuses.some(
              (s) =>
                (s.statusId === 'smiteOpening' ||
                  (def.id === 'eldritchSmite' && s.statusId === 'eldritchSmiteOpening') ||
                  (def.id === 'banishingSmite' && s.statusId === 'banishingSmiteOpening')) &&
                s.sourceId === actor.id &&
                s.params?.crit === true,
            ) === true,
        }
      : {}),
    ...(slotLevel !== undefined ? { slotLevel } : {}),
    ...(unarmedLineage(def, content) ? { attackAbility: unarmedAbility } : {}),
    ...(concentration || mark || def.id === 'eyebiteRepeat' ? { concentrationOf: actor.id } : {}),
    ...(weapon.def?.weapon ? { weaponDamageType: weapon.def.weapon.damageType } : {}),
  };
  const from = out.length;
  const point = def.id === 'mordenkainenSword' ? target?.pos : (targets.point ?? targets.area?.origin);
  let direction = targets.area?.dir ?? cmdTargets.direction;
  if (!direction && point) {
    const dx = point.x - actor.pos.x;
    const dz = point.z - actor.pos.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    direction = len > EPS ? { x: -dz / len, y: 0, z: dx / len } : { x: 1, y: 0, z: 0 };
  }
  const pointCtx: EffectContext = {
    ...baseCtx,
    ...(def.targeting.type === 'point' ? { pointRange: actionRange(draft, actor, def, weapon, content) } : {}),
    ...(cmdTargets.points ? { points: cmdTargets.points } : {}),
    ...(point ? { point } : {}),
    ...(direction ? { direction } : {}),
  };
  const carry = travelParty(draft, session, actor, def.id, cmdTargets, cmd.variant);
  runEffects(draft, session, def.outcomes.once, pointCtx, out);
  if (def.id === 'shadowDarkness') {
    // The effect creates ordinary darkness. Mark only instances created by this declaration,
    // including the independent event snapshot, never older Darkness by the same caster.
    for (const ev of out.slice(from)) {
      if (ev.t !== 'hazard' || ev.op !== 'created' || ev.hazard.hazard !== 'darkness' || ev.hazard.ownerId !== actor.id)
        continue;
      ev.hazard.ownerShadowSight = true;
      const h = draft.hazards.find((h) => h.id === ev.hazard.id);
      if (h) h.ownerShadowSight = true;
    }
  }
  carry?.(out);
  if (targets.area && (def.id === 'gustOfWind' || def.id === 'redirectWind'))
    disperseCloudkill(draft, session, targets.area, out);
  if (
    !wasBonusUsed &&
    draft.combat?.turn.actorId === actor.id &&
    draft.combat.turn.bonusUsed &&
    def.id !== 'stepOfTheWind' &&
    def.id !== 'fleetStep' &&
    actor.features.includes('fleetStep')
  )
    runEffects(
      draft,
      session,
      [
        {
          e: 'grantAction',
          action: 'fleetStep',
          uses: 1,
          until: { until: 'endOfTurn', whose: 'self', which: 'current' },
        },
      ],
      baseCtx,
      out,
    );
  if ((def.id === 'stepOfTheWind' || def.id === 'fleetStep') && actor.features.includes('heightenedFocus')) {
    const ally = Object.values(draft.entities)
      .filter(
        (c) =>
          relationOf(actor, c) === 'ally' &&
          c.hp.current > 0 &&
          creatureDistance(actor, c) <= 1.5 + EPS &&
          !wallBlocks(draft, content, actor.pos, c.pos, 'blocksMovement'),
      )
      .sort((a, b) => flatDistance(a.pos, actor.pos) - flatDistance(b.pos, actor.pos))[0];
    if (ally)
      runEffects(
        draft,
        session,
        [{ e: 'applyStatus', status: 'windStride', duration: { until: 'endOfTurn', whose: 'target', which: 'next' } }],
        { ...baseCtx, roles: { ...roles, target: ally.id } },
        out,
      );
  }

  if (def.targeting.type === 'point' && point) runEffects(draft, session, def.outcomes.always, pointCtx, out);
  if ((def.id === 'conjureFey' || def.id === 'feyGuardianStrike') && point)
    resolveFeyGuardianStrike(draft, session, actor, out, {
      slotLevel: def.id === 'conjureFey' ? slotLevel : undefined,
      targetId: first,
    });
  if (def.id === 'moveMoonbeam' && point) moveMoonbeam(draft, session, actor.id, point, out);
  if (def.id === 'spiritGuardians') for (const id of targets.entities) addUsage(actor, 'turn', `guardians:${id}`);
  if (def.targeting.type === 'area' && def.targeting.shape === 'emanation' && def.resolution.kind === 'save') {
    markInitialEmanationHits(draft, actor, targets.entities, content);
  }
  const res = def.resolution;
  if (ambush && res.kind === 'save')
    for (const target of targets.entities)
      runEffects(
        draft,
        session,
        [
          {
            e: 'applyStatus',
            status: 'eldritchWeakness',
            duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
          },
        ],
        { ...baseCtx, roles: { ...roles, target } },
        out,
      );
  if (res.kind === 'attack') {
    if (def.id === 'launchStar') spendStar(draft, actor, content, out);
    if (def.id === 'strikeMordenkainenSword' && target)
      runEffects(
        draft,
        session,
        [{ e: 'hazard', op: 'move', hazard: 'mordenkainenSword', maxDistance: { ft: 30 } }],
        { ...baseCtx, point: target.pos },
        out,
      );
    const light =
      (def.id === 'enhancedDualWielding' ||
        (isLightExtraAttack(def) && weapon.def?.weapon?.properties.includes('light') === true)) &&
      !featuresOf(actor, content).includes('twoWeaponFighting');
    const propId = targets.props[0];
    const aim = first !== undefined ? draft.entities[first]?.pos : map?.def.props.find((p) => p.id === propId)?.pos;
    const castBonuses = def.spell ? new Set<string>() : undefined;
    for (const id of targets.entities) {
      const req = fromAction(draft, actor, def, id, content, cmd.itemId);
      if (!req) continue;
      const full: AttackRequest = {
        ...req,
        withdrawTo: cmdTargets.withdrawTo,
        ...(castBonuses ? { castBonuses } : {}),
        ...(slotLevel !== undefined ? { slotLevel } : {}),
        ...(light ? { noAbilityModToDamage: true } : {}),
        ...(unarmedLineage(def, content) && res.attack === 'unarmed' ? { ability: unarmedAbility } : {}),
      };
      performAttack(draft, session, full, out);
    }
    for (const pid of targets.props) {
      const req = fromAction(draft, actor, def, actor.id, content, cmd.itemId);
      if (!req) continue;
      const { target: _t, ...rest } = req;
      performAttack(
        draft,
        session,
        {
          ...rest,
          prop: pid,
          ...(castBonuses ? { castBonuses } : {}),
          ...(slotLevel !== undefined ? { slotLevel } : {}),
        },
        out,
      );
    }
    const landing = cmdTargets.point;
    if (
      def.id === 'steelWindStrike' &&
      landing &&
      actor.life.state === 'alive' &&
      steelLanding(draft, actor, landing, targets.entities, content, map)
    )
      runEffects(
        draft,
        session,
        [{ e: 'move', who: 'self', kind: 'teleport', d: { m: flatDistance(actor.pos, landing) } }],
        { ...baseCtx, point: landing },
        out,
      );
    if (aim && res.attack === 'rangedWeapon' && weapon.slot && weapon.def?.weapon?.properties.includes('thrown'))
      dropThrown(draft, actor, weapon.slot, aim, out);
  } else if (def.id === 'prismaticSpray') {
    spray(draft, session, { actor, def, targets, base: baseCtx, event, origin: actor.pos }, out);
  } else if (res.kind === 'save') {
    resolveSave(
      draft,
      session,
      {
        actor,
        def,
        targets,
        base: baseCtx,
        event,
        originByTarget: targets.originByTarget,
        origin:
          targets.area?.origin &&
          (def.id === 'hailOfThorns' ||
            def.id === 'holyBurst' ||
            (def.targeting.type === 'area' && def.targeting.origin === 'point'))
            ? targets.area.origin
            : actor.pos,
      },
      out,
    );
    if (def.id === 'fingerOfDeath' && target && targets.entities.includes(target.id))
      raiseZombie(draft, session, actor, target, out);
  } else if (res.kind === 'abilityCheck') {
    resolveAbilityCheck(draft, session, actor, def, targets, baseCtx, event, out);
  } else if (res.kind === 'check') {
    resolveContest(draft, session, actor, def, targets, baseCtx, event, out);
  }

  // Preserve Life shares one pool, healing in the order selected, capped per creature.
  const pool = def.id === 'preserveLife' ? def.outcomes.always?.find((e) => e.e === 'heal') : undefined;
  let healingLeft = pool ? evaluateValue(pool.amount, valueContext(draft, content, baseCtx)) : 0;
  const missileTargets = new Set<EntityId>();
  let autoSpellBonusApplied = false;
  const autoHasDamage =
    res.kind === 'auto' && def.spell !== undefined && (def.outcomes.always ?? []).some(isTargetDamage);
  for (const id of targets.entities) {
    const t = draft.entities[id];
    if (isMagicMissileAction(def) && t && t.life.state !== 'dead') {
      if (!missileTargets.has(id) && !activeStatusIds(t, content, draft).has('shieldSpell'))
        openWindowIn(
          draft,
          session,
          'afterRoll',
          { actor: actor.id, target: id, candidates: [id], action: def.id, event },
          out,
        );
      missileTargets.add(id);
      if (activeStatusIds(t, content, draft).has('shieldSpell')) continue;
    }
    if (isFirstAid(def, cmd, content, t)) {
      firstAid(draft, actor.id, id, content, out, session);
      continue;
    }
    if (!t || (t.life.state === 'dead' && !(def.targeting.type === 'creature' && def.targeting.targetLife === 'dead')))
      continue;
    const targetCtx = { ...baseCtx, roles: { ...roles, target: id } };
    if (pool) {
      const before = t.hp.current;
      runEffects(draft, session, [{ ...pool, amount: healingLeft }], targetCtx, out);
      healingLeft -= t.hp.current - before;
      if (healingLeft <= 0) break;
      continue;
    }
    const effects =
      def.id === 'powerWordFortify'
        ? def.outcomes.always?.map((e) =>
            e.e === 'tempHp' ? { ...e, amount: Math.floor(120 / targets.entities.length) } : e,
          )
        : def.outcomes.always;
    runEffects(draft, session, effects, targetCtx, out);
    if (autoHasDamage && !autoSpellBonusApplied && draft.entities[id] && draft.entities[id]?.life.state !== 'dead') {
      autoSpellBonusApplied = true;
      const firstDmg = (def.outcomes.always ?? []).find(isTargetDamage);
      const firstType = firstDmg && firstDmg.type !== 'weapon' ? firstDmg.type : undefined;
      const autoBonusEvent: EvalEvent = { ...event, ...(firstType ? { damageTypes: [firstType] } : {}) };
      const spellMods = collectModifiers(draft, actor.id, content, { roles: { target: id }, event: autoBonusEvent });
      const bonusGroups: DamageGroup[] = [];
      const vctx = valueContext(draft, content, { ...baseCtx, roles: { ...roles, self: actor.id, target: id } });
      for (const m of spellMods) {
        if (m.mod.m !== 'damageBonus' || m.mod.on.attack !== 'spell') continue;
        const type = m.mod.type ?? firstType;
        if (!type) continue;
        const f = levelFactor(m);
        const value: ValueExpr = f === 1 ? m.mod.value : { mul: [m.mod.value, f] };
        const bonusCtx =
          m.source.entity !== undefined ? { ...vctx, roles: { ...vctx.roles, source: m.source.entity } } : vctx;
        const bonus = rollDamage(value, bonusCtx, draft.rng, false, type, def.id);
        for (const part of bonus.parts) part.label = m.label;
        addGroup(bonusGroups, type, bonus);
      }
      if (bonusGroups.length > 0) {
        dealDamage(
          draft,
          session,
          { source: actor.id, target: id, groups: bonusGroups, crit: false, event, action: def.id },
          out,
        );
      }
    }
  }
  if (concentration && actor.concentration?.actionId === def.id) endEmptyConcentration(draft, actor.id, content, out);
  if (res.kind === 'auto' && targets.props.length > 0) {
    const dmg = (def.outcomes.always ?? []).filter(isTargetDamage);
    for (const pid of targets.props) {
      for (const g of rollGroups(draft, content, dmg, baseCtx))
        if (damageProp(draft, session, pid, g.amount, g.type, actor.id, out)) break;
    }
  }
  if (targets.area && dealsFire(def))
    for (const area of targets.areas ?? [targets.area]) igniteArea(draft, session, area, out);

  // Триггеры лечения — только от эффектов самого действия (не от эффектов триггеров).
  shareSpell(draft, session, actor, def, slotLevel, out, targets.entities);
  finishWish(draft, actor, def);
  if (!mode.free) {
    updateBlinkSteps(actor, isAttackActionPart(def) || (def.economy === 'action' && !!def.spell));
    if (def.apex !== 'nightSpirit' && (def.economy === 'action' || def.economy === 'bonus'))
      endNightSpirit(draft, actor, content, out);
  }
  finishHighAction(draft, session, actor, def, out);
  finishCapCast(draft, session, actor, def, slotLevel, channel, out);
  const to = out.length;
  for (let i = from; i < to; i++) {
    const ev = out[i];
    if (ev?.t !== 'healed') continue;
    fireTriggers(
      draft,
      session,
      {
        on: 'healed',
        who: actor.id,
        as: 'actor',
        roles: { target: ev.target },
        event,
        ...(slotLevel !== undefined ? { ctx: { slotLevel } } : {}),
      },
      out,
    );
  }

  const turn = draft.combat?.turn;
  if (turn && turn.actorId === actor.id && draft.entities[actor.id]?.life.state === 'alive') {
    const speed = speedOf(draft, actor.id, content);
    if (
      turn.steadyAimUsed ||
      (hadSteadyAim &&
        !actor.features.includes('infiltrationExpertise') &&
        !activeStatusIds(actor, content).has('steadyAim'))
    ) {
      // Снятие `steadyAim` после атаки не возвращает движение в этом же ходу (D&D 2024: скорость 0 до конца хода).
      turn.movementLeft = 0;
    } else {
      // Повторный рывок (например, Cunning Action) обновляет статус, но также даёт ещё одну базовую скорость.
      const repeatDash =
        alreadyDashing &&
        out.slice(from, to).some((e) => e.t === 'statusApplied' && e.target === actor.id && e.statusId === 'dashing');
      const pounce = out
        .slice(from, to)
        .some((e) => e.t === 'statusApplied' && e.target === actor.id && e.statusId === 'instinctivePounce');
      const delta =
        speed -
        speedBefore +
        (repeatDash ? speed / 2 : 0) +
        (pounce ? halfSpeed(draft, actor.id, content) : 0) -
        unpaidMovement;
      if (delta !== 0) turn.movementLeft = Math.max(0, turn.movementLeft + delta);
    }
  }
  endStatusesOnEvent(
    draft,
    actor.id,
    'actionResolved',
    { as: 'actor', roles: first !== undefined ? { target: first } : {}, event },
    content,
    out,
  );
  fireTriggers(
    draft,
    session,
    {
      on: 'actionResolved',
      who: actor.id,
      as: 'actor',
      roles: first !== undefined ? { target: first } : {},
      event,
      ...(slotLevel !== undefined ? { ctx: { slotLevel } } : {}),
    },
    out,
  );
}

export interface AreaEffects {
  action: ActionId;
  centers: readonly { anchor: string; at: Vec3 }[];
  sourceId?: EntityId;
  /** Lair owner, not the instigator of an ordinary prop burst. */
  exclude?: EntityId;
}

/** One shared save/damage packet. No new operation, turn, actor economy or Counterspell window. */
export function resolveAreaEffects(draft: GameState, session: Session, spec: AreaEffects, out: GameEvent[]): void {
  const { action: actionId, sourceId } = spec;
  const centers = [...spec.centers].sort((a, b) => (a.anchor < b.anchor ? -1 : a.anchor > b.anchor ? 1 : 0));
  const first = centers[0];
  if (!first) return;
  const at = first.at;
  const def = session.content.actions[actionId];
  if (!def) throw new Error(`rules.error.unknownAction: ${actionId}`);
  const t = def.targeting;
  if (t.type !== 'area') throw new Error(`rules.error.burstNeedsArea: ${actionId}`);
  const areas = centers.map(
    ({ at }): ResolvedArea => ({
      shape: t.shape,
      origin: { ...at },
      size: toMeters(t.size),
      ...(t.width ? { width: toMeters(t.width) } : {}),
      fromHeight: TARGET_CENTER_HEIGHT,
    }),
  );
  const { originByTarget, props } = unionAreas(draft, session, areas, true, sourceId, spec.exclude);
  const targets: ResolvedTargets = {
    entities: [...originByTarget.keys()],
    props: [...props],
    ...(areas[0] ? { area: areas[0] } : {}),
    point: { ...at },
  };
  const roles = sourceId !== undefined ? { source: sourceId } : {};
  const event: EvalEvent = { action: def.id };
  const base: EffectContext = { roles, event, point: { ...at } };
  runEffects(draft, session, def.outcomes.once, base, out);
  if (def.resolution.kind === 'save') {
    resolveSave(
      draft,
      session,
      { ...(sourceId !== undefined ? { sourceId } : {}), def, targets, base, event, origin: { ...at }, originByTarget },
      out,
    );
  } else {
    for (const id of targets.entities)
      runEffects(draft, session, def.outcomes.always, { ...base, roles: { ...roles, target: id } }, out);
  }
  if (dealsFire(def)) for (const area of areas) igniteArea(draft, session, area, out);
}

// Both AI choices and turn-end auras pay before opening reaction windows, inside the replayable operation.
function resolveLegendaryAction(
  draft: GameState,
  session: Session,
  cmd: UseActionCommand,
  cost: number,
  out: GameEvent[],
): void {
  const boss = requireCreature(draft, cmd.actor);
  if (isTimeStoppedForOther(draft, boss.id) || !canPay(draft, boss, 'legendaryActions', cost)) return;
  spend(draft, boss.id, 'legendaryActions', cost, undefined, out);
  emit(draft, out, { t: 'legendaryAction', who: boss.id, actionId: cmd.action, cost });
  resolveActionIn(draft, session, cmd, out, { free: true });
}

// ─── Исполнитель операций и пауза ───────────────────────────────────────────

function dispatch(draft: GameState, session: Session, op: PipelineOp, out: GameEvent[]): void {
  switch (op.t) {
    case 'storyCheck':
      storyCheck(draft, session, op, out);
      return;
    case 'field20': {
      const b = draft.combat;
      const field = b?.field;
      if (!b || !field || !hasField20(field) || b.round !== op.round || op.continuation.round !== op.round)
        reject('invalidTarget');
      if (field.last20 === op.round) return;
      field.last20 = op.round;
      const resolve = encounterHandlers(session.content).resolveField20 ?? resolveField20;
      resolve(draft, session, out, resolveAreaEffects);
      return;
    }
    case 'device':
      if (
        !draft.combat?.field ||
        draft.combat.turn.actorId !== op.actor ||
        !session.content.maps[draft.mapId]?.field?.devices.some((d) => d.prop === op.prop)
      )
        reject('invalidTarget');
      (encounterHandlers(session.content).useFieldDevice ?? useFieldDevice)(draft, session, op, out);
      return;
    case 'initiative':
      initiativeIn(draft, session, op, out);
      return;
    case 'useAction':
      resolveActionIn(draft, session, op.cmd, out);
      return;
    case 'move':
      resolveMoveIn(draft, session, op.move, out);
      return;
    case 'window':
      openWindowIn(draft, session, op.window, cloneState(op.ctx), out);
      return;
    case 'turnStart':
      // Ticks can prompt too; keep both boundaries inside the replayable operation.
      tickStatuses(draft, { phase: 'turnStart', actor: op.who }, session.content, out, session.hooks());
      if (draft.combat?.turn.actorId === op.who && draft.entities[op.who])
        draft.combat.turn.movementLeft = speedOf(draft, op.who, session.content);
      turnStartIn(draft, session, op.who, out);
      return;
    case 'turnEnd': {
      const ended = draft.entities[op.who];
      const activeTurn =
        ended && !ended.fled && ended.life.state === 'alive' && !isBanished(draft, ended, session.content);
      pulseGuardians(draft, session, op.who, out);
      auraTurn(draft, session, op.who, 'turnEnd', out);
      hazardTurn(draft, session, op.who, 'turnEnd', out);
      tickStatuses(draft, { phase: 'turnEnd', actor: op.who }, session.content, out, session.hooks());
      fireTriggers(draft, session, { on: 'turnEnd', who: op.who, as: 'actor', roles: { target: op.who } }, out);
      // Inside the replay boundary: a reaction to a legendary attack must not double-spend.
      // Zero means no future starts. The current turn stays frozen until advanceTurn clears it.
      if (!activeTurn || draft.combat?.extraTurns) return;
      for (const boss of Object.values(draft.entities)) {
        const pool = boss.resources.legendaryActions;
        if (
          !pool ||
          pool.current < 1 ||
          boss.id === op.who ||
          isTimeStoppedForOther(draft, boss.id) ||
          boss.fled ||
          isBanished(draft, boss, session.content) ||
          isEnclosedSphere(draft, boss, session.content) ||
          boss.controller !== 'ai' ||
          boss.life.state !== 'alive' ||
          activeStatusIds(boss, session.content, draft).has('incapacitated')
        )
          continue;
        const choice = pickLegendaryAction(draft, session, boss);
        if (choice) resolveLegendaryAction(draft, session, choice, 1, out);
      }
      return;
    }
  }
}

/** Восстанавливает копию состояния в тот же объект черновика. */
function restore(draft: GameState, snapshot: GameState): void {
  const copy = cloneState(snapshot) as unknown as Record<string, unknown>;
  const d = draft as unknown as Record<string, unknown>;
  for (const k of Object.keys(d)) if (!(k in copy)) delete d[k];
  for (const [k, v] of Object.entries(copy)) d[k] = v;
}

export function runOp(
  draft: GameState,
  op: PipelineOp,
  content: ContentBundle,
  map: CompiledMap | undefined,
  decisions: ReactionDecision[],
  out: GameEvent[],
  resume?: { snapshot: GameState; seq: number },
  decideAiReaction?: AiReactionDecider,
): 'continue' | 'paused' {
  if (resume) {
    restore(draft, resume.snapshot);
    delete draft.rng.bias;
  }
  const snapshot = resume?.snapshot ?? cloneState(draft);
  const skip = resume?.seq ?? Number.NEGATIVE_INFINITY;
  const sight =
    draft.hazards.some((h) => h.ownerShadowSight) || (op.t === 'useAction' && op.cmd.action === 'shadowDarkness');
  const session = makeSession(
    sight ? withShadowSight(content) : content,
    map ? mapView(map, draft) : undefined,
    decisions,
    decideAiReaction,
  );
  const local: GameEvent[] = [];
  const flush = () => {
    for (const ev of local) if (ev.seq > skip) out.push(ev);
  };
  try {
    dispatch(draft, session, op, local);
  } catch (e) {
    if (!(e instanceof PipelinePause)) throw e;
    const rec: ResumeRecord = { op: cloneState(op), snapshot, decisions, seq: draft.seq };
    draft.pendingReaction = { ...e.prompt, resume: toJson(rec) };
    flush();
    return 'paused';
  }
  flush();
  if (op.t === 'initiative') {
    openRound({ s: draft, content, out, ...(map ? { map } : {}), ...(decideAiReaction ? { decideAiReaction } : {}) });
    if (draft.pendingReaction) return 'paused';
  }
  return 'continue';
}

/** Розыгрыш команды `useAction`. МУТИРУЕТ `draft`; при паузе — `draft.pendingReaction` (A5: не делать пост-обработку). */
export function resolveAction(
  draft: GameState,
  cmd: UseActionCommand,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
  decideAiReaction?: AiReactionDecider,
): void {
  runOp(draft, { t: 'useAction', cmd }, content, map, [], out, undefined, decideAiReaction);
}

/** Перемещение своим ходом (атаки по возможности, поверхности). */
export function resolveMove(
  draft: GameState,
  move: MoveSpec,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
  decideAiReaction?: AiReactionDecider,
): 'continue' | 'paused' {
  return runOp(draft, { t: 'move', move }, content, map, [], out, undefined, decideAiReaction);
}

/** Окно реакций вне действия (A5: начало хода, свои события). */
export function openWindow(
  draft: GameState,
  window: PipelineWindow,
  ctx: WindowContext,
  content: ContentBundle,
  out: GameEvent[],
  map?: CompiledMap,
  decideAiReaction?: AiReactionDecider,
): 'continue' | 'paused' {
  return runOp(
    draft,
    { t: 'window', window, ctx: cloneState(ctx) },
    content,
    map,
    [],
    out,
    undefined,
    decideAiReaction,
  );
}

/** Проверка решения по `pendingReaction`: есть запрос, тот же id, вариант из предложенных. */
export function validateReactionDecision(state: GameState, decision: ReactionDecision | ReactionCommand): CondResult {
  const p = state.pendingReaction;
  if (!p) return { ok: false, reasons: [{ code: 'noPendingReaction' }] };
  if (p.id !== decision.promptId) return { ok: false, reasons: [{ code: 'wrongPrompt', params: { expected: p.id } }] };
  if (decision.nextPolicy !== undefined && !['ask', 'auto', 'off'].includes(decision.nextPolicy))
    return { ok: false, reasons: [{ code: 'badReactionOption', params: { option: decision.nextPolicy } }] };
  if (decision.accept && decision.option !== undefined && !(p.options ?? []).includes(decision.option)) {
    return { ok: false, reasons: [{ code: 'badReactionOption', params: { option: decision.option } }] };
  }
  return { ok: true, reasons: [] };
}

/** Продолжение конвейера после решения игрока. Может снова встать на паузу (следующий запрос). */
export function resumeAfterReaction(
  draft: GameState,
  decision: ReactionCommand | ReactionDecision,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
  decideAiReaction?: AiReactionDecider,
): 'continue' | 'paused' {
  const v = validateReactionDecision(draft, decision);
  if (!v.ok) throw new Error(`rules.error.badReaction: ${v.reasons.map((r) => r.code).join(',')}`);
  if (!validEncounterState(draft, content)) reject('invalidTarget');
  const pending = draft.pendingReaction;
  const rec = parseResume(pending?.resume);
  const d: ReactionDecision = {
    promptId: decision.promptId,
    accept: decision.accept,
    ...(decision.option !== undefined ? { option: decision.option } : {}),
    ...(decision.nextPolicy !== undefined ? { nextPolicy: decision.nextPolicy } : {}),
  };
  return runOp(
    draft,
    rec.op,
    content,
    map,
    [...rec.decisions, d],
    out,
    { snapshot: rec.snapshot, seq: rec.seq },
    decideAiReaction,
  );
}

// ─── Границы хода и раунда (A5) ─────────────────────────────────────────────

const CONFUSION_DIRS: readonly (readonly [number, number])[] = [
  [0, 1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [1, 0],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [0, -1],
  [-Math.SQRT1_2, -Math.SQRT1_2],
  [-1, 0],
  [-Math.SQRT1_2, Math.SQRT1_2],
];

function forcedWalkDestination(
  draft: GameState,
  c: Creature,
  dirX: number,
  dirZ: number,
  maxDist: number,
  map?: CompiledMap,
): Vec3 {
  const start = { ...c.pos };
  if (maxDist <= EPS) return start;
  const r = footprintRadius(c.size);
  const others = Object.values(draft.entities).filter(
    (o) => o.id !== c.id && o.life.state !== 'dead' && !absentFromMap(draft, o),
  );
  let last = start;
  const step = 0.5;
  const n = Math.max(1, Math.ceil(maxDist / step));
  for (let k = 1; k <= n; k++) {
    const d = Math.min(maxDist, k * step);
    const x = start.x + dirX * d;
    const z = start.z + dirZ * d;
    const y = map ? groundHeightAt(map, x, z) : start.y;
    const p: Vec3 = { x, y, z };
    if (solidWallBlocks(draft, last, p, r) || (map && !canLand(map, p, r))) break;
    const blocked = others.some(
      (o) => Math.abs(o.pos.y - y) < 1.5 && flatDistance(p, o.pos) < r + footprintRadius(o.size) - EPS,
    );
    if (blocked) break;
    last = p;
  }
  return last;
}

function turnStartIn(draft: GameState, session: Session, who: EntityId, out: GameEvent[]): void {
  const inSharedGroup =
    (draft.combat?.groupTurns !== undefined && Object.keys(draft.combat.groupTurns).length > 0) ||
    (draft.combat?.groupDone !== undefined && draft.combat.groupDone.length > 0);
  if (inSharedGroup) {
    resetUsage(draft, ['turn'], [who]);
    const doneSet = new Set(draft.combat?.groupDone ?? []);
    const victimSuffix = `:${who}`;
    for (const e of Object.values(draft.entities)) {
      if (e.id === who || !e.usage) continue;
      const doneCaster = doneSet.has(e.id);
      const next: Record<string, number> = {};
      let changed = false;
      for (const [k, v] of Object.entries(e.usage)) {
        const isAuraOrGuard = k.startsWith('turn|aura:') || k.startsWith('turn|guardians:');
        const clearForVictim = isAuraOrGuard && k.endsWith(victimSuffix);
        const clearForDoneCaster = doneCaster && isAuraOrGuard;
        if (clearForVictim || clearForDoneCaster || k.startsWith('turn|hazard:')) {
          changed = true;
          continue;
        }
        next[k] = v;
      }
      if (changed) {
        if (Object.keys(next).length > 0) e.usage = next;
        else delete e.usage;
      }
    }
  } else {
    resetUsage(draft, ['turn']);
  }
  const c = draft.entities[who];
  if (!c) return;
  if (c.usage) delete c.usage['combat|boonOfCombatProwess'];
  if (c.concentration?.expiresAtRound !== undefined && (draft.combat?.round ?? 0) >= c.concentration.expiresAtRound)
    endConcentration(draft, who, session.content, out, { expiredNaturally: true, session });
  attemptMazeExit(draft, session, c, out);
  if (isBanished(draft, c, session.content)) return;
  const speedBefore = speedOf(draft, who, session.content);
  // Перезарядка способностей монстра (`limits.recharge`): к6 в начале его хода.
  for (const key of Object.keys(c.usage ?? {})) {
    if (!key.startsWith('recharge|')) continue;
    const def = session.content.actions[key.slice('recharge|'.length)];
    const l = def?.limits;
    if (!l || !('recharge' in l)) continue;
    const r = rollDie(draft.rng, 6);
    if (r >= l.recharge[0] && r <= l.recharge[1] && c.usage) {
      const next = { ...c.usage };
      delete next[key];
      c.usage = next;
    }
  }
  // Start-of-turn auras run BEFORE death saves so Aura of Life heals a 0-HP ally to 1 HP before rolling death saves.
  const legendary = c.resources.legendaryActions;
  if (legendary && legendary.current < legendary.max) {
    emit(draft, out, { t: 'resource', who, res: 'legendaryActions', delta: legendary.max - legendary.current });
    legendary.current = legendary.max;
  }
  fireTriggers(draft, session, { on: 'turnStart', who, as: 'actor', roles: { target: who } }, out);
  auraTurn(draft, session, who, 'turnStart', out);
  if (c.life.state === 'downed') searingVengeance(draft, session, c, out);
  if (draft.entities[who]?.life.state === 'downed') rollDeathSave(draft, who, session.content, out, session);
  // Ongoing spell damage needs a replayable session for reaction windows and afterEvents.
  for (const burn of c.statuses.filter((s) => s.statusId === 'searing' && !suppressed(draft, c, s, session.content))) {
    const level = Number(burn.params?.slotLevel ?? 1);
    runEffects(
      draft,
      session,
      [{ e: 'damage', type: 'fire', amount: { dice: `${level}d6` } }],
      { roles: { self: burn.sourceId, target: who }, event: { action: 'searingSmite' }, slotLevel: level },
      out,
    );
  }
  hazardTurn(draft, session, who, 'turnStart', out);
  if (c.life.state === 'alive' && !isBanished(draft, c, session.content))
    openWindowIn(draft, session, 'turnStart', { actor: who }, out);
  // Движение хода считалось при `newTurnState` (без сознания — 0): очнувшийся (натуральная 20 / Aura of Life) и прочие
  // перемены скорости в начале хода — как после действия.
  const turn = draft.combat?.turn;
  if (turn && turn.actorId === who && draft.entities[who]?.life.state === 'alive') {
    const delta = speedOf(draft, who, session.content) - speedBefore;
    if (delta !== 0) turn.movementLeft = Math.max(0, turn.movementLeft + delta);
  }

  // Confusion (L4): roll 1d10 at the start of turn (1 = wander, 2-6 = do nothing, 7-8 = melee random in reach, 9-10 = normal).
  const cur = draft.entities[who];
  let confusedLocked = false;
  if (
    cur &&
    cur.life.state === 'alive' &&
    !activeStatusIds(cur, session.content, draft).has('incapacitated') &&
    (activeStatusIds(cur, session.content, draft).has('confused') ||
      hasDirectTag(draft, cur, session.content, 'confused'))
  ) {
    const d10 = rollDie(draft.rng, 10);
    draft.flags[`confusion:${who}`] = d10;
    emit(draft, out, { t: 'flag', key: `confusion:${who}`, value: d10 });
    const lockTurn = () => {
      confusedLocked = true;
      if (turn && turn.actorId === who) {
        turn.actionUsed = Math.max(turn.actionUsed, actionsAllowed(draft, who, session.content));
        turn.bonusUsed = true;
        turn.hasteUsed = true;
        turn.surgeActionsLeft = 0;
        turn.confusedLocked = true;
        turn.movementLeft = 0;
      }
    };
    if (d10 === 1) {
      const dirIdx = rollDie(draft.rng, 8) - 1;
      const [dx, dz] = CONFUSION_DIRS[dirIdx] ?? [0, 1];
      const budget = turn?.actorId === who ? turn.movementLeft : speedOf(draft, who, session.content);
      const dest = forcedWalkDestination(draft, cur, dx, dz, budget, session.map);
      if (flatDistance(cur.pos, dest) > EPS) {
        resolveMoveIn(draft, session, { actor: who, path: [{ ...cur.pos }, dest], kind: 'walk' }, out);
      }
      lockTurn();
    } else if (d10 >= 2 && d10 <= 6) {
      lockTurn();
    } else if (d10 === 7 || d10 === 8) {
      const reach = reachOf(draft, cur, session.content);
      const curEnclosed = isEnclosedSphere(draft, cur, session.content);
      const inReach = Object.values(draft.entities)
        .filter(
          (x) =>
            x.id !== who &&
            x.life.state === 'alive' &&
            !x.fled &&
            !isBanished(draft, x, session.content) &&
            !curEnclosed &&
            !isEnclosedSphere(draft, x, session.content) &&
            creatureDistance(cur, x) <= reach + EPS,
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      if (inReach.length > 0) {
        const pick = inReach.length === 1 ? inReach[0] : inReach[rollDie(draft.rng, inReach.length) - 1];
        const req = pick ? attackRequestFor(draft, cur, 'main', pick.id, session.content) : undefined;
        if (req) performAttack(draft, session, req, out);
      }
      lockTurn();
    }
  }

  // Compulsion (L4): compelled creature uses its movement in the chosen/away direction (action remains free).
  const compelled = !confusedLocked
    ? draft.entities[who]?.statuses.find(
        (s) =>
          !suppressed(draft, c, s, session.content) &&
          ['compelled', 'eyebitePanicked', 'suggestRetreat'].includes(s.statusId),
      )
    : undefined;
  const curAfter = draft.entities[who];
  if (
    compelled &&
    curAfter &&
    curAfter.life.state === 'alive' &&
    !activeStatusIds(curAfter, session.content, draft).has('incapacitated')
  ) {
    let dx = typeof compelled.params?.dirX === 'number' ? compelled.params.dirX : 0;
    let dz = typeof compelled.params?.dirZ === 'number' ? compelled.params.dirZ : 0;
    if (dx * dx + dz * dz <= EPS) {
      const src = draft.entities[compelled.sourceId];
      if (src && src.id !== who) {
        dx = curAfter.pos.x - src.pos.x;
        dz = curAfter.pos.z - src.pos.z;
      }
    }
    const len = Math.sqrt(dx * dx + dz * dz);
    const ux = len > EPS ? dx / len : 1;
    const uz = len > EPS ? dz / len : 0;
    if (compelled.statusId === 'eyebitePanicked' && turn?.actorId === who)
      turn.movementLeft += speedOf(draft, who, session.content);
    const budget = turn?.actorId === who ? turn.movementLeft : speedOf(draft, who, session.content);
    const dest = forcedWalkDestination(draft, curAfter, ux, uz, budget, session.map);
    if (flatDistance(curAfter.pos, dest) > EPS) {
      resolveMoveIn(draft, session, { actor: who, path: [{ ...curAfter.pos }, dest], kind: 'walk' }, out);
    }
    if (turn && turn.actorId === who) turn.movementLeft = 0;
  }
}

/**
 * Начало хода существа (после `newTurnState` и `tickStatuses`): сброс счётчиков «раз в ход», перезарядка,
 * спасбросок от смерти, поверхности `onTurnStart`; перемена скорости за это время (очнулся на натуральной 20)
 * добавляется к движению хода. Может встать на паузу (реакция на урон поверхности).
 */
export function turnStartRules(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
  decideAiReaction?: AiReactionDecider,
): 'continue' | 'paused' {
  return runOp(draft, { t: 'turnStart', who }, content, map, [], out, undefined, decideAiReaction);
}

/** Конец хода существа: поверхности `onTurnEnd`. */
export function turnEndRules(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
  decideAiReaction?: AiReactionDecider,
): 'continue' | 'paused' {
  return runOp(draft, { t: 'turnEnd', who }, content, map, [], out, undefined, decideAiReaction);
}

/** Начало раунда: сброс счётчиков «раз в раунд», истечение поверхностей. */
export function roundStartRules(draft: GameState, out: GameEvent[], content?: ContentBundle): void {
  resetUsage(draft, ['round']);
  expireHazards(draft, out, content);
}
