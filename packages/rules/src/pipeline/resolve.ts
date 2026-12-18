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

import { firstAid, rollDeathSave } from '../combat/death';
import { damageProp, expireHazards, hazardTurn, igniteArea } from '../combat/hazards';
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds } from '../conditions/predicates';
import { type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { evaluateDc } from '../math/dc';
import { collectModifiers } from '../modifiers/collect';
import { requireCreature } from '../queries/creature';
import { saveBonus } from '../queries/save';
import { speedOf } from '../queries/speed';
import { rollDie } from '../rng/dice';
import { d20Test } from '../rolls/d20';
import { startConcentration } from '../statuses/concentration';
import type { ActionDef, CondResult, ContentBundle, Effect, PipelineWindow } from '../types/content';
import type { Ability, DamageType, EntityId, Vec3 } from '../types/core';
import type { GameEvent, RollMod } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import {
  type AttackRequest,
  attackRequestFor,
  chooseWithin,
  type DamageGroup,
  dealDamage,
  fromAction,
  performAttack,
} from './attack';
import {
  castLevel,
  effectiveAction,
  isAttackActionPart,
  isLightExtraAttack,
  lightExtraEconomy,
  unarmedLineage,
  validateAction,
  type WeaponUse,
  weaponFor,
} from './declare';
import { type ActionSource, actionSource, addUsage, attacksPerAction, resetUsage, spend } from './economy';
import { resolveMoveIn } from './reactions';
import { runEffects } from './run';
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
import { coverAgainst, coverBonus, creaturesInArea, pointInArea, type ResolvedArea, resolveArea } from './targets';
import { fireTriggers } from './triggers';
import { adjustRoll, afterRollWindow, openWindowIn } from './windows';

// ─── Сессия ─────────────────────────────────────────────────────────────────

/** Сессия конвейера с обработчиками эффектов `attack`, `useAction`, `adjustRoll` и розыгрышем взрывов объектов. */
export function makeSession(
  content: ContentBundle,
  map: CompiledMap | undefined,
  decisions: ReactionDecision[],
): Session {
  const session: Session = {
    content,
    map,
    decisions,
    cursor: 0,
    active: new Set(),
    attackUsage: new Map(),
    depth: 0,
    hooks: (extra) => ({
      attack: (d, effect, ctx, c, out) => {
        const self = ctx.roles.self;
        const attacker = self !== undefined ? d.entities[self] : undefined;
        if (!attacker) return;
        const target =
          effect.target === 'chooseWithin'
            ? chooseWithin(d, attacker, ctx.roles.target, effect.within ? toMeters(effect.within) : 1.5, c)
            : ctx.roles[effect.target];
        if (target === undefined || !d.entities[target]) return;
        const req = attackRequestFor(d, attacker, effect.with, target, c);
        if (!req) return;
        performAttack(
          d,
          session,
          {
            ...req,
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
        resolveActionIn(
          d,
          session,
          {
            t: 'useAction',
            actor: self,
            action: effect.action,
            targets: target !== undefined ? { entities: [target] } : {},
          },
          out,
          { free: effect.free },
        );
      },
      adjustRoll: (d, effect, ctx, c) => {
        if (extra?.roll) adjustRoll(d, extra.roll, effect, ctx.roles, c, ctx.slotLevel);
      },
    }),
    burst: (d, actionId, at, sourceId, out) => resolveBurst(d, session, actionId, at, sourceId, out),
    fork: () => makeSession(content, map, []),
  };
  return session;
}

// ─── Цели ───────────────────────────────────────────────────────────────────

interface ResolvedTargets {
  /** С повторами (дротики Magic Missile). */
  entities: EntityId[];
  props: string[];
  point?: Vec3;
  area?: ResolvedArea;
}

function propsInArea(state: GameState, session: Session, area: ResolvedArea): string[] {
  return (session.map?.def.props ?? [])
    .filter(
      (p) => session.content.props?.[p.kind]?.breakable && !state.props[p.id]?.destroyed && pointInArea(p.pos, area),
    )
    .map((p) => p.id)
    .sort();
}

function resolveTargets(
  draft: GameState,
  session: Session,
  actor: Creature,
  def: ActionDef,
  cmd: UseActionCommand,
): ResolvedTargets {
  const t = def.targeting;
  if (t.type === 'self') return { entities: [actor.id], props: [] };
  if (t.type === 'creature')
    return { entities: [...(cmd.targets.entities ?? [])], props: [...(cmd.targets.props ?? [])] };
  if (t.type === 'point')
    return { entities: [], props: [], ...(cmd.targets.point ? { point: { ...cmd.targets.point } } : {}) };
  const area = resolveArea(actor, t, cmd.targets.point, cmd.targets.direction);
  if (!area) return { entities: [], props: [] };
  let entities = creaturesInArea(draft, session.map, area);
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
    props: propsInArea(draft, session, area),
    area,
    ...(cmd.targets.point ? { point: { ...cmd.targets.point } } : {}),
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
): void {
  const turn = draft.combat?.turn;
  const mine = turn !== undefined && turn.actorId === actor.id;
  if (turn && mine) {
    const e = def.economy;
    if (e === 'action') {
      if (isAttackActionPart(def) && turn.attacksLeft > 0) turn.attacksLeft -= 1;
      else {
        turn.actionUsed += 1;
        if (isAttackActionPart(def)) turn.attacksLeft = Math.max(0, attacksPerAction(draft, actor.id, content) - 1);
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
    } else if (typeof e === 'object') {
      turn.movementLeft = Math.max(0, turn.movementLeft - toMeters(e.movement));
    }
  }
  for (const cost of def.costs ?? []) {
    const level = cost.level === 'chosenSlot' ? (cmd.slotLevel ?? def.spell?.level ?? 1) : cost.level;
    spend(draft, actor.id, cost.res, cost.amount, level, out);
    if (level !== undefined && turn && mine && def.spell) turn.spellSlotSpentThisTurn = true;
  }
  const l = def.limits;
  if (l) {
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
    const inst = draft.items[source.itemId];
    const idef = inst ? content.items[inst.defId] : undefined;
    if (idef?.use?.consume) {
      actor.inventory = actor.inventory.filter((x) => x !== source.itemId);
      for (const [slot, id] of Object.entries(actor.equipment)) {
        if (id === source.itemId) delete actor.equipment[slot as keyof typeof actor.equipment];
      }
      delete draft.items[source.itemId];
      emit(draft, out, { t: 'item', op: 'consumed', who: actor.id, itemId: source.itemId });
    }
  }
}

// ─── Розыгрыш ───────────────────────────────────────────────────────────────

function isTargetDamage(e: Effect): e is Extract<Effect, { e: 'damage' }> {
  return e.e === 'damage' && (e.to === undefined || e.to === 'target' || e.to === 'defender');
}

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

function hasTag(state: GameState, who: EntityId, content: ContentBundle, tag: string): boolean {
  return collectModifiers(state, who, content, { unconditionalOnly: true }).some(
    (a) => a.mod.m === 'tag' && a.mod.tags.includes(tag),
  );
}

/** Урон групп пополам (успешный спасбросок): ⌊x/2⌋ до сопротивлений. */
function halve(groups: DamageGroup[]): DamageGroup[] {
  return groups.map((g) => ({ ...g, amount: Math.floor(g.amount / 2) }));
}

function rollGroups(
  draft: GameState,
  content: ContentBundle,
  effects: readonly Extract<Effect, { e: 'damage' }>[],
  ctx: EffectContext,
): DamageGroup[] {
  const groups: DamageGroup[] = [];
  const vctx = valueContext(draft, content, ctx);
  for (const e of effects) {
    const type: DamageType | undefined = e.type === 'weapon' ? ctx.weaponDamageType : e.type;
    if (!type) throw new Error('rules.error.noWeaponDamageType');
    const r = rollDamage(e.amount, vctx, draft.rng, false, type);
    const g = groups.find((x) => x.type === type);
    if (g) {
      g.amount += r.total;
      g.parts.push(...r.parts);
    } else groups.push({ type, amount: r.total, parts: r.parts });
  }
  return groups;
}

interface SaveArgs {
  actor?: Creature;
  /** Источник урона без действующего (взрыв объекта). */
  sourceId?: EntityId;
  def: ActionDef;
  targets: ResolvedTargets;
  base: EffectContext;
  event: EvalEvent;
  origin: Vec3;
}

/** Спасбросок целей: урон бросается один раз на всех; успех — половина (`half`) или свои эффекты. */
function resolveSave(draft: GameState, session: Session, a: SaveArgs, out: GameEvent[]): void {
  const content = session.content;
  const res = a.def.resolution;
  if (res.kind !== 'save') return;
  const dc = evaluateDc(res.dc, {
    state: draft,
    content,
    roles: a.base.roles,
    ...(a.base.attackAbility ? { attackAbility: a.base.attackAbility } : {}),
  });
  const failFx = a.def.outcomes.onSaveFail ?? [];
  const dmgFx = failFx.filter(isTargetDamage);
  const otherFail = failFx.filter((e) => !isTargetDamage(e));
  const groups = rollGroups(draft, content, dmgFx, a.base);
  const success = a.def.outcomes.onSaveSuccess;
  const potent =
    a.actor !== undefined && a.def.spell?.level === 0 && hasTag(draft, a.actor.id, content, 'potentCantrip');
  const halfOnSuccess = success === 'half' || (potent && groups.length > 0);
  const source = a.actor?.id ?? a.sourceId;
  for (const id of [...new Set(a.targets.entities)]) {
    const t = draft.entities[id];
    if (!t || t.life.state === 'dead') continue;
    let ability: Ability = res.ability;
    if (res.orAbility && saveBonus(draft, id, content, res.orAbility) > saveBonus(draft, id, content, ability)) {
      ability = res.orAbility;
    }
    const mods: RollMod[] = [];
    if (ability === 'dex') {
      const cover = coverBonus(coverAgainst(draft, session.map, a.origin, t, a.actor ? [a.actor.id] : []));
      if (cover > 0) mods.push({ label: 'rules.roll.cover', value: cover });
    }
    const roll = d20Test(
      draft,
      { kind: 'save', who: id, ability, target: { kind: 'DC', value: dc }, mods, event: a.event },
      content,
    );
    emit(draft, out, { t: 'roll', roll: cloneState(roll) });
    const wctx: WindowContext = {
      ...(source !== undefined ? { actor: source } : {}),
      target: id,
      action: a.def.id,
      roll,
      event: a.event,
      ...(a.base.slotLevel !== undefined ? { slotLevel: a.base.slotLevel } : {}),
    };
    afterRollWindow(draft, session, wctx, out);
    const saved = roll.outcome === 'success' || roll.outcome === 'critSuccess';
    const event: EvalEvent = { ...a.event, outcome: saved ? 'saveSucceeded' : 'saveFailed' };
    const ctx: EffectContext = { ...a.base, roles: { ...a.base.roles, target: id }, event };
    const deal = (g: DamageGroup[]) => {
      if (g.length === 0) return;
      dealDamage(
        draft,
        session,
        {
          ...(source !== undefined ? { source } : {}),
          target: id,
          groups: cloneState(g),
          crit: false,
          event,
          action: a.def.id,
        },
        out,
      );
    };
    if (!saved) {
      deal(groups);
      if (draft.entities[id]?.life.state !== 'dead') runEffects(draft, session, otherFail, ctx, out);
    } else {
      if (halfOnSuccess) deal(halve(groups));
      if (Array.isArray(success)) runEffects(draft, session, success, ctx, out);
    }
  }
  for (const pid of a.targets.props) {
    for (const g of groups) if (damageProp(draft, session, pid, g.amount, g.type, source, out)) break;
  }
}

/** Проверка действующего против Сл (Hide, побег из захвата): один бросок → исходы по целям. */
function resolveAbilityCheck(
  draft: GameState,
  session: Session,
  actor: Creature,
  def: ActionDef,
  targets: ResolvedTargets,
  base: EffectContext,
  event: EvalEvent,
  out: GameEvent[],
): void {
  const content = session.content;
  const res = def.resolution;
  if (res.kind !== 'abilityCheck') return;
  const first = targets.entities[0];
  const mastery = typeof res.dc === 'object' && 'formula' in res.dc && res.dc.formula === 'weaponMastery';
  const dc = evaluateDc(res.dc, {
    state: draft,
    content,
    roles: { ...base.roles, ...(first !== undefined ? { target: first } : {}) },
    // Сл захвата 2024 — 8 + мод Силы + БМ схватившего (захват — безоружный удар Силой).
    ...(mastery ? { attackAbility: 'str' as Ability } : {}),
  });
  const roll = d20Test(
    draft,
    {
      kind: 'check',
      who: actor.id,
      ability: res.ability,
      ...(res.skill !== undefined ? { skill: res.skill } : {}),
      target: { kind: 'DC', value: dc },
      event,
    },
    content,
  );
  emit(draft, out, { t: 'roll', roll: cloneState(roll) });
  afterRollWindow(
    draft,
    session,
    { actor: actor.id, ...(first !== undefined ? { target: first } : {}), action: def.id, roll, event },
    out,
  );
  const ok = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  const fx = ok ? def.outcomes.onCheckSuccess : def.outcomes.onCheckFail;
  for (const id of [...new Set(targets.entities)])
    runEffects(draft, session, fx, { ...base, roles: { ...base.roles, target: id } }, out);
}

/**
 * Состязание (`check`): действующий и `vs.who` бросают проверку `vs.ability` (`vs.skill`); успех действующего —
 * строго больший итог (ничья — в пользу защищающегося, «статус-кво»).
 */
function resolveContest(
  draft: GameState,
  session: Session,
  actor: Creature,
  def: ActionDef,
  targets: ResolvedTargets,
  base: EffectContext,
  event: EvalEvent,
  out: GameEvent[],
): void {
  const content = session.content;
  const res = def.resolution;
  if (res.kind !== 'check') return;
  for (const id of [...new Set(targets.entities)]) {
    const roles = { ...base.roles, target: id };
    const other = roles[res.vs.who] ?? id;
    const skill = res.vs.skill !== undefined ? { skill: res.vs.skill } : {};
    const mine = d20Test(draft, { kind: 'check', who: actor.id, ability: res.vs.ability, ...skill, event }, content);
    emit(draft, out, { t: 'roll', roll: mine });
    const theirs = d20Test(draft, { kind: 'check', who: other, ability: res.vs.ability, ...skill, event }, content);
    emit(draft, out, { t: 'roll', roll: theirs });
    const fx = mine.total > theirs.total ? def.outcomes.onCheckSuccess : def.outcomes.onCheckFail;
    runEffects(draft, session, fx, { ...base, roles }, out);
  }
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
  return !!c && c.life.state === 'alive' && !activeStatusIds(c, content).has('incapacitated');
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
  const map = session.map;
  const opts = {
    ...(cmd.slotLevel !== undefined ? { slotLevel: cmd.slotLevel } : {}),
    ...(cmd.variant !== undefined ? { variant: cmd.variant } : {}),
    ...(cmd.itemId !== undefined ? { itemId: cmd.itemId } : {}),
  };
  const base = content.actions[cmd.action];
  if (!base) throw new Error(`rules.error.unknownAction: ${cmd.action}`);
  if (!mode.free) {
    const v = validateAction(draft, cmd.actor, cmd.action, cmd.targets, opts, content, map);
    if (!v.ok) throw new Error(`rules.error.invalidAction: ${v.reasons.map((r) => r.code).join(',')}`);
  }
  const actor = requireCreature(draft, cmd.actor);
  const def = effectiveAction(base, opts, actor);
  const weapon = weaponFor(draft, actor, def, content, cmd.itemId);
  const slotLevel = castLevel(def, cmd.slotLevel);
  const source = mode.free ? undefined : actionSource(draft, actor, cmd.action, content, cmd.itemId);
  const event: EvalEvent = { action: def.id, ...(slotLevel !== undefined ? { slotLevel } : {}) };
  const first = cmd.targets.entities?.[0];

  emit(draft, out, {
    t: 'actionDeclared',
    actor: actor.id,
    action: def.id,
    targets: cloneState(cmd.targets),
    ...(slotLevel !== undefined ? { slotLevel } : {}),
  });
  fireTriggers(
    draft,
    session,
    { on: 'actionDeclared', who: actor.id, as: 'actor', roles: first !== undefined ? { target: first } : {}, event },
    out,
  );
  openWindowIn(
    draft,
    session,
    'beforeAction',
    {
      actor: actor.id,
      ...(first !== undefined ? { target: first } : {}),
      action: def.id,
      event,
      ...(slotLevel !== undefined ? { slotLevel } : {}),
    },
    out,
  );
  if (!ableToAct(draft, actor.id, content)) return;

  const speedBefore = speedOf(draft, actor.id, content);
  if (!mode.free) payAction(draft, actor, def, weapon, cmd, source, content, out);
  const concentration = def.spell?.concentration === true;
  if (concentration) startConcentration(draft, actor.id, def.id, content, out);

  const targets = resolveTargets(draft, session, actor, def, cmd);
  const roles = { self: actor.id, caster: actor.id };
  const baseCtx: EffectContext = {
    roles,
    event,
    ...(slotLevel !== undefined ? { slotLevel } : {}),
    ...(unarmedLineage(def, content) ? { attackAbility: 'str' as Ability } : {}),
    ...(concentration ? { concentrationOf: actor.id } : {}),
    ...(weapon.def?.weapon ? { weaponDamageType: weapon.def.weapon.damageType } : {}),
  };
  const from = out.length;
  const point = targets.point ?? targets.area?.origin;
  runEffects(draft, session, def.outcomes.once, { ...baseCtx, ...(point ? { point } : {}) }, out);

  const res = def.resolution;
  if (res.kind === 'attack') {
    const light = isLightExtraAttack(def) && weapon.def?.weapon?.properties.includes('light') === true;
    for (const id of targets.entities) {
      const req = fromAction(draft, actor, def, id, content, cmd.itemId);
      if (!req) continue;
      const full: AttackRequest = {
        ...req,
        ...(slotLevel !== undefined ? { slotLevel } : {}),
        ...(light ? { noAbilityModToDamage: true } : {}),
        ...(unarmedLineage(def, content) && res.attack === 'unarmed' ? { ability: 'str' as Ability } : {}),
      };
      performAttack(draft, session, full, out);
    }
    for (const pid of targets.props) {
      const req = fromAction(draft, actor, def, actor.id, content, cmd.itemId);
      if (!req) continue;
      const { target: _t, ...rest } = req;
      performAttack(draft, session, { ...rest, prop: pid, ...(slotLevel !== undefined ? { slotLevel } : {}) }, out);
    }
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
        origin:
          targets.area?.origin &&
          targets.area.fromHeight === 0 &&
          def.targeting.type === 'area' &&
          def.targeting.origin === 'point'
            ? targets.area.origin
            : actor.pos,
      },
      out,
    );
  } else if (res.kind === 'abilityCheck') {
    resolveAbilityCheck(draft, session, actor, def, targets, baseCtx, event, out);
  } else if (res.kind === 'check') {
    resolveContest(draft, session, actor, def, targets, baseCtx, event, out);
  }

  for (const id of targets.entities) {
    const t = draft.entities[id];
    if (isFirstAid(def, cmd, content, t)) {
      firstAid(draft, actor.id, id, content, out);
      continue;
    }
    if (!t || t.life.state === 'dead') continue;
    runEffects(draft, session, def.outcomes.always, { ...baseCtx, roles: { ...roles, target: id } }, out);
  }
  if (res.kind === 'auto' && targets.props.length > 0) {
    const dmg = (def.outcomes.always ?? []).filter(isTargetDamage);
    for (const pid of targets.props) {
      for (const g of rollGroups(draft, content, dmg, baseCtx))
        if (damageProp(draft, session, pid, g.amount, g.type, actor.id, out)) break;
    }
  }
  if (targets.area && dealsFire(def)) igniteArea(draft, session, targets.area, out);

  // Триггеры лечения — только от эффектов самого действия (не от эффектов триггеров).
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
    const delta = speedOf(draft, actor.id, content) - speedBefore;
    if (delta !== 0) turn.movementLeft = Math.max(0, turn.movementLeft + delta);
  }
  fireTriggers(
    draft,
    session,
    { on: 'actionResolved', who: actor.id, as: 'actor', roles: first !== undefined ? { target: first } : {}, event },
    out,
  );
}

/** Розыгрыш действия разрушенного объекта (`PropDef.breakable.burst`) в точке `at` без действующего существа. */
function resolveBurst(
  draft: GameState,
  session: Session,
  actionId: string,
  at: Vec3,
  sourceId: EntityId | undefined,
  out: GameEvent[],
): void {
  const def = session.content.actions[actionId];
  if (!def) throw new Error(`rules.error.unknownAction: ${actionId}`);
  const t = def.targeting;
  if (t.type !== 'area') throw new Error(`rules.error.burstNeedsArea: ${actionId}`);
  const area: ResolvedArea = {
    shape: t.shape,
    origin: { ...at },
    size: toMeters(t.size),
    ...(t.width ? { width: toMeters(t.width) } : {}),
    fromHeight: 0.5,
  };
  const targets: ResolvedTargets = {
    entities: creaturesInArea(draft, session.map, area),
    props: propsInArea(draft, session, area),
    area,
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
      { ...(sourceId !== undefined ? { sourceId } : {}), def, targets, base, event, origin: { ...at } },
      out,
    );
  } else {
    for (const id of targets.entities)
      runEffects(draft, session, def.outcomes.always, { ...base, roles: { ...roles, target: id } }, out);
  }
  if (dealsFire(def)) igniteArea(draft, session, area, out);
}

// ─── Исполнитель операций и пауза ───────────────────────────────────────────

function dispatch(draft: GameState, session: Session, op: PipelineOp, out: GameEvent[]): void {
  switch (op.t) {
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
      turnStartIn(draft, session, op.who, out);
      return;
    case 'turnEnd':
      hazardTurn(draft, session, op.who, 'turnEnd', out);
      return;
  }
}

/** Восстанавливает копию состояния в тот же объект черновика. */
function restore(draft: GameState, snapshot: GameState): void {
  const copy = cloneState(snapshot) as unknown as Record<string, unknown>;
  const d = draft as unknown as Record<string, unknown>;
  for (const k of Object.keys(d)) if (!(k in copy)) delete d[k];
  for (const [k, v] of Object.entries(copy)) d[k] = v;
}

function runOp(
  draft: GameState,
  op: PipelineOp,
  content: ContentBundle,
  map: CompiledMap | undefined,
  decisions: ReactionDecision[],
  out: GameEvent[],
  resume?: { snapshot: GameState; seq: number },
): 'continue' | 'paused' {
  if (resume) restore(draft, resume.snapshot);
  const snapshot = resume?.snapshot ?? cloneState(draft);
  const skip = resume?.seq ?? Number.NEGATIVE_INFINITY;
  const session = makeSession(content, map, decisions);
  const local: GameEvent[] = [];
  const flush = () => {
    for (const ev of local) if (ev.seq > skip) out.push(ev);
  };
  try {
    dispatch(draft, session, op, local);
    flush();
    return 'continue';
  } catch (e) {
    if (!(e instanceof PipelinePause)) throw e;
    const rec: ResumeRecord = { op, snapshot, decisions, seq: draft.seq };
    draft.pendingReaction = { ...e.prompt, resume: toJson(rec) };
    flush();
    return 'paused';
  }
}

/** Розыгрыш команды `useAction`. МУТИРУЕТ `draft`; при паузе — `draft.pendingReaction` (A5: не делать пост-обработку). */
export function resolveAction(
  draft: GameState,
  cmd: UseActionCommand,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
): void {
  runOp(draft, { t: 'useAction', cmd }, content, map, [], out);
}

/** Перемещение своим ходом (атаки по возможности, поверхности). */
export function resolveMove(
  draft: GameState,
  move: MoveSpec,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
): 'continue' | 'paused' {
  return runOp(draft, { t: 'move', move }, content, map, [], out);
}

/** Окно реакций вне действия (A5: начало хода, свои события). */
export function openWindow(
  draft: GameState,
  window: PipelineWindow,
  ctx: WindowContext,
  content: ContentBundle,
  out: GameEvent[],
  map?: CompiledMap,
): 'continue' | 'paused' {
  return runOp(draft, { t: 'window', window, ctx: cloneState(ctx) }, content, map, [], out);
}

/** Проверка решения по `pendingReaction`: есть запрос, тот же id, вариант из предложенных. */
export function validateReactionDecision(state: GameState, decision: ReactionDecision | ReactionCommand): CondResult {
  const p = state.pendingReaction;
  if (!p) return { ok: false, reasons: [{ code: 'noPendingReaction' }] };
  if (p.id !== decision.promptId) return { ok: false, reasons: [{ code: 'wrongPrompt', params: { expected: p.id } }] };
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
): 'continue' | 'paused' {
  const v = validateReactionDecision(draft, decision);
  if (!v.ok) throw new Error(`rules.error.badReaction: ${v.reasons.map((r) => r.code).join(',')}`);
  const pending = draft.pendingReaction;
  const rec = parseResume(pending?.resume);
  const d: ReactionDecision = {
    promptId: decision.promptId,
    accept: decision.accept,
    ...(decision.option !== undefined ? { option: decision.option } : {}),
  };
  return runOp(draft, rec.op, content, map, [...rec.decisions, d], out, { snapshot: rec.snapshot, seq: rec.seq });
}

// ─── Границы хода и раунда (A5) ─────────────────────────────────────────────

function turnStartIn(draft: GameState, session: Session, who: EntityId, out: GameEvent[]): void {
  resetUsage(draft, ['turn']);
  const c = draft.entities[who];
  if (!c) return;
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
  if (c.life.state === 'downed') rollDeathSave(draft, who, session.content, out);
  hazardTurn(draft, session, who, 'turnStart', out);
}

/**
 * Начало хода существа (после `newTurnState` и `tickStatuses`): сброс счётчиков «раз в ход», перезарядка,
 * спасбросок от смерти, поверхности `onTurnStart`. Может встать на паузу (реакция на урон поверхности).
 */
export function turnStartRules(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
): 'continue' | 'paused' {
  return runOp(draft, { t: 'turnStart', who }, content, map, [], out);
}

/** Конец хода существа: поверхности `onTurnEnd`. */
export function turnEndRules(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  map: CompiledMap | undefined,
  out: GameEvent[],
): 'continue' | 'paused' {
  return runOp(draft, { t: 'turnEnd', who }, content, map, [], out);
}

/** Начало раунда: сброс счётчиков «раз в раунд», истечение поверхностей. */
export function roundStartRules(draft: GameState, out: GameEvent[]): void {
  resetUsage(draft, ['round']);
  expireHazards(draft, out);
}
