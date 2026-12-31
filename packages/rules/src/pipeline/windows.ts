/**
 * Окна реакций конвейера (документ 11 §8: beforeAction, afterRoll, onHit, beforeDamage, afterDamage, leftReach,
 * reducedToZero).
 *
 * Кандидаты: реакции существ (`reactionsOf`) с этим окном.
 * - `scope: 'self'` — только участники события: действующий (`actor`) и цель (`target`);
 * - `scope: { observerWithin }` — остальные существа не дальше `d` от действующего или цели (от края до края),
 *   при `canSee` — видящие действующего; окно `leftReach` берёт реагирующих из `ctx.candidates` (кого покинули —
 *   досягаемость уже проверена), без проверки дистанции.
 * Порядок (документ 11 §8): проходы по существам в порядке инициативы (`combat.order`, вне его — по id); проходы
 * повторяются, пока проход что-то принимает, — реакция, изменившая бросок (Precision Attack), открывает реакции
 * других (Parry защищающегося). Каждая реакция каждого существа предлагается в окне не больше раза (принята или
 * отклонена). В окне с броском сначала проходы по реакциям, меняющим исход (`usefulness: 'changesOutcome'`:
 * Shield, Parry, приёмы), и только когда они затихли — по откликам на итоговый исход (Riposte).
 * Роли условия и эффектов: `self` = `observer` = реагирующий; `attacker` = `source` = действующий;
 * `defender` = `target` = цель; урон эффектов реакции наносит реагирующий (`EffectContext.dealer`).
 *
 * Проверки: жив и может реагировать (если в цене есть `reaction`), `if`, `limit`, хватает ли ресурсов (для
 * `chosenSlot` варианты — круги доступных ячеек не ниже круга заклинания реакции, по возрастанию; в свой ход — не
 * после другой потраченной ячейки, 2024).
 * Полезность `changesOutcome`: реакция пробно исполняется на копии состояния, где кости не бросаются, а выпадают
 * максимумом, затем минимумом (`RngState.bias`): полезна, если хотя бы в одном случае класс исхода броска
 * (успех/провал) меняется в пользу реагирующего — «может изменить исход», без подсмотра будущих костей. Бросающий
 * и его союзники хотят успеха, остальные — провала (Shield на собственной атаке бесполезен). Без броска
 * (afterDamage, leftReach) — всегда полезна.
 * Политика: `Creature.reactionPolicy[id] ?? def.prompt`; `off` — пропуск; `ask` у существа игрока — запрос
 * (`ask`, пауза конвейера), у ИИ и при `auto` — принимается с наименьшим вариантом.
 * Исполнение: цена (реакция хода, ресурсы, ячейка выбранного круга), `limit`, событие `reactionUsed`, эффекты `do`.
 * После каждой реакции в `afterRoll` бросок пересчитывается: КД цели заново (+ укрытие), `recomputeOutcome`.
 */

import { inNullField } from '../combat/antimagic';
import { isTimeStoppedForOther } from '../combat/timeStop';
import type { EvalEvent } from '../conditions/evaluate';
import { evaluateCondition } from '../conditions/evaluate';
import { relationOf } from '../conditions/predicates';
import { valueContext } from '../effects/context';
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { evaluateValue, resourceDieEntry } from '../math/values';
import { collectModifiers } from '../modifiers/collect';
import { acOf } from '../queries/ac';
import { hasBeastSpells } from '../queries/creature';
import { rollDie } from '../rng/dice';
import { recomputeOutcome } from '../rolls/d20';
import { creatureDistance } from '../spatial/footprint';
import { globeBlocksSpell } from '../spatial/walls';
import type { ContentBundle, Effect, PipelineWindow, ReactionDef } from '../types/content';
import type { EntityId, ReactionId, Subject } from '../types/core';
import type { GameEvent, RollBreakdown } from '../types/events';
import type { Creature, GameState, ReactionPrompt } from '../types/state';
import { apexRoll, endNightSpirit, freeMetamagic, recallSlot, wishBacklash } from './apex';
import { capReaction } from './capstones14';
import { isMagicMissileAction } from './declare';
import { addUsage, canPay, ECONOMY, reactionsOf, spend, usageOf } from './economy';
import { isFlurryHarmFree } from './paths11';
import { runEffects } from './run';
import { ask, cloneState, PipelinePause, type Session, type WindowContext } from './session';
import { EPS, lineOfSightFn, reachOf } from './targets';
import { maneuverReaction } from './tier16';
import { fireTriggers } from './triggers';

/** Исход броска для предиката `outcome`. */
export function rollOutcomeEvent(roll: RollBreakdown): EvalEvent['outcome'] {
  const ok = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  if (roll.kind === 'attack') return roll.outcome === 'critSuccess' ? 'crit' : ok ? 'hit' : 'miss';
  if (roll.kind === 'save' || roll.kind === 'concentration' || roll.kind === 'deathSave')
    return ok ? 'saveSucceeded' : 'saveFailed';
  return undefined;
}

function isSuccess(roll: RollBreakdown): boolean {
  return roll.outcome === 'success' || roll.outcome === 'critSuccess';
}

/** Событие окна для условий: данные действия + исход и режим текущего броска. */
export function windowEvent(ctx: WindowContext): EvalEvent {
  const ev: EvalEvent = { ...ctx.event };
  if (ctx.roll) {
    const o = rollOutcomeEvent(ctx.roll);
    if (o) ev.outcome = o;
    // An on-hit save is not an attack roll, even when its parent event was a hit.
    if (ctx.roll.kind !== 'attack') delete ev.attack;
    ev.rollMode = ctx.roll.mode;
  }
  if (ctx.action !== undefined && ev.action === undefined) ev.action = ctx.action;
  if (ctx.slotLevel !== undefined && ev.slotLevel === undefined) ev.slotLevel = ctx.slotLevel;
  return ev;
}

function rolesFor(reactor: EntityId, ctx: WindowContext): Partial<Record<Subject, EntityId>> {
  return {
    ...(ctx.actor !== undefined ? { attacker: ctx.actor, source: ctx.actor } : {}),
    ...(ctx.target !== undefined ? { target: ctx.target, defender: ctx.target } : {}),
    self: reactor,
    observer: reactor,
  };
}

/** Порядок реагирующих: явный список (`leftReach`), иначе порядок инициативы, затем остальные по id. */
function candidateOrder(state: GameState, ctx: WindowContext): EntityId[] {
  if (ctx.candidates) return [...ctx.candidates];
  const order = (state.combat?.order ?? []).map((o) => o.entityId).filter((id) => state.entities[id] !== undefined);
  const rest = Object.keys(state.entities)
    .filter((id) => !order.includes(id))
    .sort();
  return [...new Set([...order, ...rest])];
}

function inScope(state: GameState, session: Session, def: ReactionDef, c: Creature, ctx: WindowContext): boolean {
  if (ctx.candidates) return ctx.candidates.includes(c.id);
  if (def.scope === 'self') return c.id === ctx.actor || c.id === ctx.target;
  if (c.id === ctx.actor || (def.window !== 'beforeAction' && def.window !== 'afterRoll' && c.id === ctx.target))
    return false;
  const d = toMeters(def.scope.observerWithin);
  const isSaveRoll = ctx.roll?.kind === 'save' || ctx.roll?.kind === 'concentration' || ctx.roll?.kind === 'deathSave';
  const nearSubjects =
    def.window === 'beforeAction'
      ? [ctx.actor]
      : isSaveRoll && ctx.target !== undefined
        ? [ctx.target]
        : [ctx.actor, ctx.target];
  const near = nearSubjects.some((id) => {
    const o = id !== undefined ? state.entities[id] : undefined;
    return o !== undefined && creatureDistance(c, o) <= d + EPS;
  });
  if (!near) return false;
  if (def.scope.canSee) {
    const seeSubject =
      (def.window === 'beforeDamage' || def.window === 'afterDamage' || def.window === 'reducedToZero' || isSaveRoll) &&
      ctx.target !== undefined
        ? 'target'
        : ctx.actor !== undefined
          ? 'source'
          : undefined;
    if (seeSubject) {
      const los = lineOfSightFn(state, session.map);
      return evaluateCondition(
        { p: 'canSee', who: 'self', target: seeSubject },
        { state, content: session.content, roles: rolesFor(c.id, ctx), ...(los ? { lineOfSight: los } : {}) },
        'fast',
      ).ok;
    }
  }
  return true;
}

/** Варианты ячеек для цены `chosenSlot` (круги по возрастанию) или `undefined`, если выбора нет. */
function freeSignature(def: ReactionDef, c: Creature, content: ContentBundle) {
  return (
    c.signatureSpells?.includes(String(def.id)) &&
    minSlotLevel(def, content) === 3 &&
    !usageOf(c, 'shortRest', `signature:${def.id}`)
  );
}
function slotOptions(def: ReactionDef, c: Creature, content: ContentBundle, spent = false): string[] | undefined {
  const cost = def.cost.find((x) => x.level === 'chosenSlot');
  const hellishSlotFallback = !cost && def.id === 'hellishRebuke' && (c.resources.hellishRebuke?.current ?? 0) < 1;
  if (!cost && !hellishSlotFallback) return undefined;
  const r = c.resources[cost?.res ?? 'spellSlot'];
  const min = minSlotLevel(def, content);
  const amount = cost?.amount ?? 1;
  const free = freeSignature(def, c, content);
  const out: string[] = free ? ['3'] : [];
  if (free && spent) return out;
  (r?.byLevel ?? []).forEach((n, i) => {
    if (i + 1 >= min && (!free || i + 1 !== 3) && n >= amount) out.push(String(i + 1));
  });
  return out;
}

/** Круг заклинания реакции (по одноимённому действию-заклинанию; нет — 1). */
function minSlotLevel(def: ReactionDef, content: ContentBundle): number {
  return def.minSlotLevel ?? content.actions[def.id]?.spell?.level ?? 1;
}

function eligible(
  state: GameState,
  session: Session,
  def: ReactionDef,
  c: Creature,
  roles: Partial<Record<Subject, EntityId>>,
  ctx: WindowContext,
): boolean {
  const content = session.content;
  if (isTimeStoppedForOther(state, c.id)) return false;
  const inspiration = def.id === 'bardicInspiration';
  if (c.life.state !== 'alive' && !(inspiration && c.life.state === 'downed' && ctx.roll?.kind === 'deathSave'))
    return false;
  if (inspiration && (!ctx.roll || ctx.roll.who !== c.id || ctx.roll.auto || isSuccess(ctx.roll))) return false;
  if (def.id === 'valorDamage' && !ctx.weaponDamageType) return false;
  if (def.id === 'countercharm' && !ctx.event?.saveConditions?.some((id) => id === 'charmed' || id === 'frightened'))
    return false;
  if (def.id === 'heroicResolve' && (!ctx.roll || ctx.roll.who !== c.id || ctx.roll.auto || isSuccess(ctx.roll)))
    return false;
  if (def.id === 'peerlessSkill') {
    const roll = ctx.roll;
    if (!roll || roll.who !== c.id || (roll.kind !== 'attack' && roll.kind !== 'check') || isSuccess(roll))
      return false;
  }
  if (def.id === 'rageOfTheGods' && state.entities[ctx.target ?? '']?.life.state === 'dead') return false;
  if (def.id === 'psiBolsteredKnack' || def.id === 'tacticalMind') {
    const roll = ctx.roll;
    if (!roll || roll.who !== c.id || roll.kind !== 'check' || isSuccess(roll)) return false;
    if (def.id === 'psiBolsteredKnack' && (!roll.skill || !c.proficiencies.skills[roll.skill])) return false;
  }
  if (def.id === 'superiorHuntersDefense' && (!ctx.damage || !ctx.event?.damageTypes?.length)) return false;
  if (def.id === 'riposte' || def.id === 'soulOfVengeance') {
    const attacker = state.entities[roles.attacker ?? ''];
    if (!attacker || creatureDistance(c, attacker) > reachOf(state, c, content) + EPS) return false;
    if (
      def.id === 'soulOfVengeance' &&
      !attacker.statuses.some((s) => s.statusId === 'enmityMark' && s.sourceId === c.id)
    )
      return false;
  }
  const spellReaction =
    def.id !== 'hurlThroughHell' &&
    (def.minSlotLevel !== undefined ||
      def.cost.some((x) => x.res === 'spellSlot') ||
      content.actions[def.id]?.spell ||
      ['initiateShield', 'hellishRebuke', 'featherFall', 'absorbElements'].includes(def.id));
  const recipient = state.entities[def.id === 'counterspell' || def.id === 'hellishRebuke' ? (ctx.actor ?? '') : c.id];
  if (
    spellReaction &&
    (inNullField(state, c.pos, c.size) ||
      (recipient &&
        (inNullField(state, recipient.pos, recipient.size) ||
          globeBlocksSpell(state, c.pos, recipient.pos, minSlotLevel(def, content)))))
  )
    return false;
  const beastCasting = spellReaction && hasBeastSpells(c, content, content.actions[def.id]?.spell);
  if (
    spellReaction &&
    ((c.statuses.some((s) => s.statusId === 'wildShape') && !beastCasting) ||
      collectModifiers(state, c.id, content).some(
        (a) =>
          a.mod.m === 'block' &&
          a.mod.what === 'spellcasting' &&
          !(a.source.kind === 'status' && a.source.id === 'wildShape' && beastCasting),
      ))
  )
    return false;
  const usesReaction = def.cost.some((x) => x.res === ECONOMY.reaction);
  const los = lineOfSightFn(state, session.map);
  const ectx = { state, content, roles, event: windowEvent(ctx), ...(los ? { lineOfSight: los } : {}) };
  if (usesReaction && !evaluateCondition({ p: 'canReact', who: 'self' }, ectx, 'fast').ok) return false;
  if (def.limit) {
    const used =
      def.limit.per === 'attack'
        ? (session.attackUsage.get(`${ctx.roll?.id ?? ''}|${c.id}|reaction:${def.id}`) ?? 0)
        : usageOf(c, def.limit.per, `reaction:${def.id}`);
    if (used >= def.limit.count) return false;
  }
  const turn = state.combat?.turn;
  const hellishUseSlot =
    def.id === 'hellishRebuke' &&
    !canPay(state, c, 'hellishRebuke', 1) &&
    !(turn?.actorId === c.id && turn.spellSlotSpentThisTurn);
  for (const cost of def.cost) {
    if (cost.res === 'sorceryPoints' && turn?.actorId === c.id && freeMetamagic(c, def)) continue;
    if (cost.res === 'spellSlot' && freeSignature(def, c, content)) continue;
    if (hellishUseSlot && cost.res === 'hellishRebuke') continue;
    if (cost.res === 'focus' && isFlurryHarmFree(state, c, def, ctx)) continue;
    if (
      def.id !== 'hurlThroughHell' &&
      cost.level !== undefined &&
      turn?.actorId === c.id &&
      turn.spellSlotSpentThisTurn
    )
      return false;
    if (cost.level === 'chosenSlot') continue;
    if (!canPay(state, c, cost.res, cost.amount, cost.level)) return false;
  }
  return evaluateCondition(def.if, ectx, 'fast').ok;
}

/** Пересчёт броска атаки окна: КД цели (+ укрытие) и исход. */
export function refreshRoll(state: GameState, content: ContentBundle, ctx: WindowContext): void {
  const roll = ctx.roll;
  if (!roll) return;
  if (
    roll.kind === 'attack' &&
    roll.target?.kind === 'AC' &&
    roll.against !== undefined &&
    state.entities[roll.against]
  ) {
    roll.target = { kind: 'AC', value: acOf(state, roll.against, content, roll.who) + (ctx.acBonus ?? 0) };
  }
  recomputeOutcome(state, roll);
}

function payAndRun(
  draft: GameState,
  session: Session,
  def: ReactionDef,
  c: Creature,
  roles: Partial<Record<Subject, EntityId>>,
  ctx: WindowContext,
  option: string | undefined,
  out: GameEvent[],
): void {
  const level =
    option !== undefined && Number.isFinite(Number(option))
      ? Number(option)
      : c.signatureSpells?.includes(String(def.id))
        ? 3
        : undefined;
  const turn = draft.combat?.turn;
  const hellishUseSlot = def.id === 'hellishRebuke' && !canPay(draft, c, 'hellishRebuke', 1);
  const payOnSuccess = def.id === 'psiBolsteredKnack' || def.id === 'tacticalMind' || def.id === 'peerlessSkill';
  const spellBreaker = def.id === 'counterspell' && c.features.includes('spellBreaker');
  const signature = level === 3 && freeSignature(def, c, session.content);
  if (signature) addUsage(c, 'shortRest', `signature:${def.id}`);
  const recalled =
    signature ||
    (def.cost.some((cost) => cost.res === 'spellSlot') &&
      def.id !== 'hurlThroughHell' &&
      recallSlot(c, draft, level ?? minSlotLevel(def, session.content)));
  const freeMeta = turn?.actorId === c.id && def.cost.some((x) => x.res === 'sorceryPoints') && freeMetamagic(c, def);
  if (freeMeta) addUsage(c, 'turn', 'arcaneApotheosis');
  for (const cost of def.cost) {
    if (freeMeta && cost.res === 'sorceryPoints') continue;
    if (payOnSuccess || ((spellBreaker || recalled) && cost.res === 'spellSlot')) continue;
    if (cost.res === 'focus' && isFlurryHarmFree(draft, c, def, ctx)) continue;
    if (hellishUseSlot && cost.res === 'hellishRebuke') {
      spend(draft, c.id, 'spellSlot', 1, level ?? minSlotLevel(def, session.content), out);
      if (turn?.actorId === c.id) turn.spellSlotSpentThisTurn = true;
      continue;
    }
    const lvl = cost.level === 'chosenSlot' ? level : cost.level;
    spend(draft, c.id, cost.res, cost.amount, lvl, out);
    // 2024: в свой ход — одна потраченная ячейка заклинания (реакции тоже).
    if (def.id !== 'hurlThroughHell' && lvl !== undefined && turn?.actorId === c.id) turn.spellSlotSpentThisTurn = true;
  }
  if (def.limit) {
    if (def.limit.per === 'attack') {
      const k = `${ctx.roll?.id ?? ''}|${c.id}|reaction:${def.id}`;
      session.attackUsage.set(k, (session.attackUsage.get(k) ?? 0) + 1);
    } else addUsage(c, def.limit.per, `reaction:${def.id}`);
  }
  if (
    session.content.reactions[def.id]?.cost.some((cost) => cost.res === 'superiorityDice') &&
    !def.cost.some((cost) => cost.res === 'superiorityDice')
  )
    addUsage(c, 'turn', 'relentless');
  emit(draft, out, { t: 'reactionUsed', who: c.id, reaction: def.id });
  // The granted die scales with the inspiring bard, not the recipient or the incoming attacker.
  const inspiration = ['bardicInspiration', 'valorDefense', 'valorDamage'].includes(def.id)
    ? c.statuses.find((st) => session.content.statuses[st.statusId]?.groups?.includes('inspirationDie'))
    : undefined;
  const die =
    inspiration &&
    resourceDieEntry('bardicInspiration', {
      state: draft,
      content: session.content,
      roles: { self: c.id, source: inspiration.sourceId },
    });
  const effects =
    typeof die === 'string'
      ? def.do.map((fx): Effect => {
          if (fx.e === 'adjustRoll')
            return { ...fx, add: def.id === 'valorDefense' ? { mul: [{ dice: die }, -1] } : { dice: die } };
          if (fx.e === 'damage') return { ...fx, amount: { dice: die } };
          return fx;
        })
      : def.do;
  runEffects(
    draft,
    session,
    effects,
    {
      ...(ctx.weaponDamageType ? { weaponDamageType: ctx.weaponDamageType } : {}),
      roles: def.id === 'superiorHuntersDefense' ? { ...roles, attacker: turn?.actorId ?? c.id } : roles,
      window: ctx,
      dealer: c.id,
      saveAction: def.id,
      // Only the attacker's own on-hit effects inherit this hit's critical damage, never a counterattack.
      crit: def.window === 'onHit' && c.id === ctx.actor && ctx.event?.outcome === 'crit',
      event: windowEvent(ctx),
      ...(level !== undefined ? { slotLevel: level } : def.id === 'hellishRebuke' ? { slotLevel: 2 } : {}),
    },
    out,
    ctx.roll ? { roll: ctx.roll } : undefined,
  );
  if (def.cost.some((x) => x.res === ECONOMY.reaction)) endNightSpirit(draft, c, session.content, out);
  if (def.id === 'deflectAttacks') ctx.deflected = true;
  if (spellBreaker && !recalled && ctx.interrupted) {
    spend(draft, c.id, 'spellSlot', 1, level ?? minSlotLevel(def, session.content), out);
    if (turn?.actorId === c.id) turn.spellSlotSpentThisTurn = true;
  }
  if (ctx.roll) refreshRoll(draft, session.content, ctx);
  const attacker = draft.entities[roles.attacker ?? ''];
  if (
    def.id === 'gloriousDefense' &&
    ctx.roll &&
    !isSuccess(ctx.roll) &&
    attacker &&
    creatureDistance(c, attacker) <= reachOf(draft, c, session.content) + EPS
  )
    runEffects(draft, session, [{ e: 'attack', with: 'main', target: 'attacker' }], { roles }, out);
  if (payOnSuccess && ctx.roll && isSuccess(ctx.roll)) {
    for (const cost of def.cost) spend(draft, c.id, cost.res, cost.amount, undefined, out);
  }
  const actionDef = session.content.actions[def.id];
  const isSpellReaction =
    actionDef?.spell !== undefined ||
    def.minSlotLevel !== undefined ||
    (def.id !== 'hurlThroughHell' && def.cost.some((x) => x.res === 'spellSlot')) ||
    def.id === 'shield' ||
    def.id === 'initiateShield' ||
    def.id === 'counterspell' ||
    def.id === 'absorbElements' ||
    def.id === 'hellishRebuke';
  if (isSpellReaction) {
    const usedSlot = level ?? (def.id === 'hellishRebuke' ? 2 : (actionDef?.spell?.level ?? def.minSlotLevel ?? 1));
    wishBacklash(draft, session, c, usedSlot, out);
    fireTriggers(
      draft,
      session,
      {
        on: 'actionResolved',
        who: c.id,
        as: 'actor',
        roles: {
          self: c.id,
          caster: c.id,
          ...(ctx.actor !== undefined && ctx.actor !== c.id ? { target: ctx.actor } : {}),
        },
        event: {
          action: actionDef?.id ?? String(def.id),
          slotLevel: usedSlot,
          spentSlot: hellishUseSlot || (!recalled && def.cost.some((cost) => cost.res === 'spellSlot')),
        },
        ctx: { slotLevel: usedSlot },
      },
      out,
    );
  }
}

/**
 * Полезна ли реакция: пробный прогон на копии с костями «максимум», затем «минимум» меняет исход броска в пользу
 * реагирующего. Настоящий `rng` не трогается (копия, кости без броска).
 */
function useful(
  draft: GameState,
  session: Session,
  def: ReactionDef,
  c: Creature,
  roles: Partial<Record<Subject, EntityId>>,
  ctx: WindowContext,
  option: string | undefined,
): boolean {
  const roll = ctx.roll;
  if (!roll) return true;
  const roller = draft.entities[roll.who];
  const wantsSuccess = roller !== undefined && (roller.id === c.id || relationOf(c, roller) === 'ally');
  if (isSuccess(roll) === wantsSuccess) return false;
  for (const bias of ['max', 'min'] as const) {
    const sim = cloneState(draft);
    sim.rng = { ...sim.rng, bias };
    const simCtx: WindowContext = { ...ctx, roll: cloneState(roll) };
    const simC = sim.entities[c.id];
    if (!simC) return false;
    try {
      payAndRun(sim, session.fork(), def, simC, roles, simCtx, option, []);
    } catch (e) {
      if (e instanceof PipelinePause) return true;
      throw e;
    }
    if (simCtx.roll !== undefined && isSuccess(simCtx.roll) === wantsSuccess) return true;
  }
  return false;
}

/** Реакции, меняющие исход броска (Shield, Parry, приёмы), — раньше откликов на исход (Riposte). */
function changesRoll(def: ReactionDef): boolean {
  return def.usefulness === 'changesOutcome';
}

/**
 * Открывает окно реакций на черновике. МУТИРУЕТ `draft`, `ctx.roll`. Решение игрока по `ask` — из сессии или
 * пауза (`PipelinePause`). Проходы повторяются, пока проход что-то принимает (см. описание модуля).
 */
export function openWindowIn(
  draft: GameState,
  session: Session,
  window: PipelineWindow,
  ctx: WindowContext,
  out: GameEvent[],
): void {
  const offered = new Set<string>();
  const phases: ((def: ReactionDef) => boolean)[] = ctx.roll ? [changesRoll, (def) => !changesRoll(def)] : [() => true];
  // Каждый принимающий проход добавляет в `offered` хотя бы одну реакцию — цикл конечен.
  for (;;) {
    let accepted = false;
    for (const phase of phases) {
      if (windowPass(draft, session, window, ctx, phase, offered, out)) {
        accepted = true;
        break;
      }
    }
    if (!accepted || ctx.interrupted) return;
  }
}

/** Один проход окна по существам в порядке инициативы. Возвращает, была ли принята хоть одна реакция. */
function windowPass(
  draft: GameState,
  session: Session,
  window: PipelineWindow,
  ctx: WindowContext,
  phase: (def: ReactionDef) => boolean,
  offered: Set<string>,
  out: GameEvent[],
): boolean {
  const content = session.content;
  const missile =
    window === 'afterRoll' &&
    !ctx.roll &&
    ctx.action !== undefined &&
    isMagicMissileAction(content.actions[ctx.action]);
  let accepted = false;
  for (const id of candidateOrder(draft, ctx)) {
    const c0 = draft.entities[id];
    if (!c0) continue;
    for (const rid of reactionsOf(draft, c0, content)) {
      if (missile && rid !== 'shield' && rid !== 'initiateShield') continue;
      const baseReaction = content.reactions[rid];
      const reaction = baseReaction && maneuverReaction(capReaction(baseReaction, c0, content), c0);
      const def: ReactionDef | undefined =
        missile && reaction ? { ...reaction, if: { p: 'relation', a: 'self', b: 'target', is: 'self' } } : reaction;
      const c = draft.entities[id];
      const key = `${id}|${rid}`;
      if (!def || def.window !== window || !c || !phase(def) || offered.has(key)) continue;
      if (!inScope(draft, session, def, c, ctx)) continue;
      const policy = c.reactionPolicy[rid] ?? def.prompt;
      if (policy === 'off') continue;
      const roles = rolesFor(c.id, ctx);
      if (!eligible(draft, session, def, c, roles, ctx)) continue;
      const turn = draft.combat?.turn;
      const options = slotOptions(def, c, content, turn?.actorId === id && turn.spellSlotSpentThisTurn);
      if (options && options.length === 0) continue;
      let option = options?.[0];
      if (!missile && def.usefulness === 'changesOutcome' && !useful(draft, session, def, c, roles, ctx, option))
        continue;
      offered.add(key);
      if (policy === 'ask') {
        const promptBody = {
          who: c.id,
          reaction: rid as ReactionId,
          window,
          trigger: {
            ...(ctx.actor !== undefined ? { actor: ctx.actor } : {}),
            ...(ctx.target !== undefined ? { target: ctx.target } : {}),
            ...(ctx.action !== undefined ? { action: ctx.action } : {}),
            ...(ctx.slotLevel !== undefined ? { slotLevel: ctx.slotLevel } : {}),
            ...(ctx.roll ? { roll: cloneState(ctx.roll) } : {}),
            ...(ctx.damage !== undefined ? { damage: ctx.damage } : {}),
          },
          ...(options ? { options } : {}),
        };
        if (c.controller !== 'ai') {
          const d = ask(draft, session, promptBody, out);
          if (!d.accept) continue;
          if (d.option !== undefined && options?.includes(d.option)) option = d.option;
        } else {
          // An unanswered AI prompt is not an automatic reaction (which would advance replay seq).
          if (!session.decideAiReaction) continue;
          const full: ReactionPrompt = { id: `rp${draft.seq + 1}`, ...promptBody };
          const d = session.decideAiReaction(draft, full);
          if (d !== undefined) {
            if (!d.accept) continue;
            if (d.option !== undefined && options?.includes(d.option)) option = d.option;
          }
        }
      }
      payAndRun(draft, session, def, c, roles, ctx, option, out);
      if (ctx.interrupted) return true;
      accepted = true;
    }
  }
  return accepted;
}

// ─── Правка броска (`adjustRoll`) ────────────────────────────────────────────

/**
 * Обработчик `adjustRoll` для текущего броска окна: `add` — слагаемое (кости бросаются), `setD20` — выбранный d20,
 * `reroll` — переброс одного (выбранного) или всех d20 (`keep: 'best'` — лучший из старого и нового, иначе новый).
 * Исход пересчитывается (`recomputeOutcome`).
 */
export function adjustRoll(
  draft: GameState,
  roll: RollBreakdown,
  effect: Extract<Effect, { e: 'adjustRoll' }>,
  vctxRoles: Partial<Record<Subject, EntityId>>,
  content: ContentBundle,
  slotLevel?: number,
): void {
  if (effect.reroll) {
    const count = effect.reroll === 'one' || roll.mode === 'normal' ? 1 : 2;
    const fresh = Array.from({ length: count }, () => rollDie(draft.rng, 20));
    const best = roll.mode === 'disadvantage' ? Math.min(...fresh) : Math.max(...fresh);
    const next =
      effect.reroll === 'one' ? (fresh[0] ?? roll.kept) : roll.mode === 'normal' ? (fresh[0] ?? roll.kept) : best;
    roll.d20 = [...roll.d20, ...(effect.reroll === 'one' ? fresh.slice(0, 1) : fresh)];
    roll.kept = effect.keep === 'best' ? Math.max(roll.kept, next) : next;
  }
  if (effect.setD20 !== undefined) roll.kept = effect.setD20;
  if (draft.entities[roll.who]?.statuses.some((s) => s.statusId === 'tranceOfOrder'))
    roll.kept = Math.max(10, roll.kept);
  if (effect.add !== undefined) {
    const value = evaluateValue(
      effect.add,
      valueContext(draft, content, { roles: vctxRoles, ...(slotLevel !== undefined ? { slotLevel } : {}) }),
      draft.rng,
    );
    const dice = typeof effect.add === 'object' && 'dice' in effect.add ? effect.add.dice : undefined;
    roll.mods.push({ label: 'rules.roll.reaction', value, ...(dice !== undefined ? { dice } : {}) });
  }
  recomputeOutcome(draft, roll);
}

/**
 * Окно `afterRoll` для текущего броска: если реакции изменили бросок (Shield, Parry, приёмы), пишется повторное
 * событие `roll` с тем же `id` — обновлённая раскладка (событие при броске — снимок до реакций).
 */
export function afterRollWindow(draft: GameState, session: Session, ctx: WindowContext, out: GameEvent[]): void {
  const before = JSON.stringify(ctx.roll);
  openWindowIn(draft, session, 'afterRoll', ctx, out);
  if (ctx.roll) apexRoll(draft, session, ctx.roll, out);
  if (ctx.roll && JSON.stringify(ctx.roll) !== before) emit(draft, out, { t: 'roll', roll: cloneState(ctx.roll) });
}
