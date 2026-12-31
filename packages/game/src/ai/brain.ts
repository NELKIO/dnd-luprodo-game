/**
 * Тактический ИИ (`chooseAiCommand`, `chooseAiReaction`): чистый, детерминированный и независимый от ID существ.
 * Работает одинаково для врагов и автопилота отряда. Перед возвратом проверяет команду через `applyCommand`.
 */
import type {
  Command,
  CompiledMap,
  ContentBundle,
  Effect,
  EntityId,
  GameState,
  ReactionPrompt,
  ValueExpr,
} from '@luprodo/rules';
import {
  activeStatusIds,
  applyCommand,
  canSeeThroughHidden,
  isMagicMissileAction,
  queries,
  relationOf,
  validateReactionDecision,
} from '@luprodo/rules';
import { damageOf, healEffectOf } from '../client/common';
import { damageFactor, inAntimagic, spellBlocked } from './magic';
import { scoreCandidates } from './score';
import { type AiDifficulty, battleDifficulty, hasControlEffect } from './tactics';
import { trackWallProgress } from './walls';

export type { AiDifficulty } from './tactics';

/** Probes, checkpoints and live play must replay the same AI decisions before a player prompt. */
export function applyWithAiReactions(
  state: GameState,
  cmd: Command,
  content: ContentBundle,
  map: CompiledMap,
  difficulty: AiDifficulty = battleDifficulty(state),
) {
  const result = applyCommand(state, cmd, content, map, {
    decideAiReaction: (st, pr) => evaluateAiReaction(st, pr, content, map, difficulty),
  });
  if (result.ok) trackWallProgress(result.state, result.events);
  return result;
}

export interface AiReactionOptions {
  /** Разрешить принимать решение за персонажа игрока (для автопилота в сценариях и тестах). */
  anyController?: boolean;
  difficulty?: AiDifficulty;
}

/** Выбирает лучшую гарантированно валидную команду для существа `actorId` в его ход боя. */
export function chooseAiCommand(
  state: GameState,
  actorId: EntityId,
  content: ContentBundle,
  map: CompiledMap,
  difficulty: AiDifficulty = battleDifficulty(state),
): Command {
  const fallback: Command = { t: 'endTurn', actor: actorId };
  const actor = state.entities[actorId];
  // Eldritch Master is a one-minute rite, never a combat action. Save it for real Pact debt.
  const pact = actor?.resources.spellSlot;
  if (
    state.mode === 'exploration' &&
    !state.combat &&
    actor?.life.state === 'alive' &&
    actor.classes.some((cl) => cl.classId === 'warlock' && cl.level === 20) &&
    pact &&
    pact.current * 2 <= pact.max
  ) {
    const rite: Command = { t: 'useAction', actor: actorId, action: 'magicalCunning', targets: {} };
    if (applyWithAiReactions(state, rite, content, map, difficulty).ok) return rite;
  }
  if (state.mode !== 'combat' || !state.combat || state.combat.turn.actorId !== actorId) return fallback;
  if (actor?.life.state !== 'alive') return fallback;

  const ranked = scoreCandidates(state, actorId, content, map, difficulty);
  for (const cand of ranked) {
    if (cand.score <= 0) break;
    const probe = applyWithAiReactions(state, cand.cmd, content, map, difficulty);
    if (probe.ok) return cand.cmd;
  }

  return fallback;
}

/** Вычисляет бонус к КД, который даёт реакция (например, Shield +5). */
function reactionAcBonus(reactionId: string, content: ContentBundle): number {
  const def = content.reactions[reactionId];
  if (!def) return 0;
  let bonus = 0;
  for (const eff of def.do) {
    if (eff.e !== 'applyStatus') continue;
    const st = content.statuses[eff.status];
    for (const m of st?.modifiers ?? []) {
      if (m.m === 'ac' && typeof m.add === 'number') bonus += m.add;
    }
  }
  return bonus;
}

/** Рекурсивно проверяет, содержит ли список эффектов атаку или урон (включая ветки `save`, `if`, `chance`). */
function hasOffensiveEffect(effects: readonly Effect[] | undefined): boolean {
  if (!effects) return false;
  return effects.some((eff) => {
    if (eff.e === 'attack' || eff.e === 'damage' || eff.e === 'useAction') return true;
    if (eff.e === 'save') return hasOffensiveEffect(eff.onFail) || hasOffensiveEffect(eff.onSuccess);
    if (eff.e === 'if') return hasOffensiveEffect(eff.then) || hasOffensiveEffect(eff.else);
    if (eff.e === 'chance') return hasOffensiveEffect(eff.then);
    return false;
  });
}

/** Проверяет, наносит ли реакция урон или совершает атаку (Opportunity Attack, Riposte, Hellish Rebuke и т.п.). */
function reactionIsOffensive(reactionId: string, content: ContentBundle): boolean {
  const def = content.reactions[reactionId];
  if (!def) return false;
  return hasOffensiveEffect(def.do);
}

/** Определяет знак числовой поправки к броску (`adjustRoll.add`), включая отрицательные `mul` выражения (Cutting Words). */
function adjustRollSign(expr: ValueExpr): number {
  if (typeof expr === 'number') return Math.sign(expr);
  if ('mul' in expr) return adjustRollSign(expr.mul[0]) * Math.sign(expr.mul[1]);
  if ('half' in expr) return adjustRollSign(expr.half);
  if ('sum' in expr) {
    let total = 0;
    for (const part of expr.sum) total += adjustRollSign(part);
    return Math.sign(total);
  }
  if ('max' in expr || 'min' in expr) {
    const items = 'max' in expr ? expr.max : expr.min;
    return items.length > 0 ? adjustRollSign(items[0] as ValueExpr) : 1;
  }
  return 1;
}

/** Чистая оценка решения ИИ по конкретному запросу реакции (без привязки к `state.pendingReaction`). */
export function evaluateAiReaction(
  state: GameState,
  prompt: ReactionPrompt,
  content: ContentBundle,
  _map: CompiledMap,
  difficulty: AiDifficulty = battleDifficulty(state),
): { accept: boolean; option?: string } {
  const reactor = state.entities[prompt.who];
  if (!reactor) return { accept: false };

  const def = content.reactions[prompt.reaction];
  const option = prompt.options?.[0];
  const acceptResult = (): { accept: boolean; option?: string } => ({
    accept: true,
    ...(option !== undefined ? { option } : {}),
  });
  const declineResult = (): { accept: boolean; option?: string } => ({ accept: false });

  // Apex roll decisions are features, not reaction definitions.
  const roll = prompt.trigger.roll;
  if (prompt.reaction === 'boonOfRecovery') return acceptResult();
  if (roll && !roll.auto && roll.target) {
    const success = roll.outcome === 'success' || roll.outcome === 'critSuccess';
    if (prompt.reaction === 'boonOfFate') {
      const who = state.entities[roll.who];
      if (!who) return declineResult();
      const enemy = relationOf(reactor, who) === 'enemy';
      const swing = enemy ? roll.total - roll.target.value + 1 : roll.target.value - roll.total;
      if (
        success !== enemy ||
        swing < 1 ||
        swing > 8 ||
        (roll.kind === 'attack' && (roll.kept === 1 || roll.kept === 20))
      )
        return declineResult();
      return { accept: true, option: enemy ? 'subtract' : 'add' };
    }
    if (
      roll.who === reactor.id &&
      !success &&
      (prompt.reaction === 'strokeOfLuck' || (prompt.reaction === 'boonOfCombatProwess' && roll.kind === 'attack'))
    )
      return acceptResult();
  }
  if (!def) return declineResult();
  if ((def.minSlotLevel || def.cost.some((c) => c.res === 'spellSlot')) && inAntimagic(state, reactor, content))
    return declineResult();
  const acBonus = reactionAcBonus(prompt.reaction, content);
  const hpRatio = reactor.hp.current / Math.max(1, reactor.hp.max);

  if (prompt.reaction === 'counterspell') {
    // НИКОГДА не тратим ячейку 3-го круга на заговоры (уровень 0) и не-боевые мелочи.
    const actionDef = prompt.trigger.action ? content.actions[prompt.trigger.action] : undefined;
    const spellLevel = prompt.trigger.slotLevel ?? actionDef?.spell?.level ?? 0;
    const caster = prompt.trigger.actor ? state.entities[prompt.trigger.actor] : undefined;
    if (!actionDef || spellLevel < 1) return declineResult();
    if (
      caster &&
      (relationOf(reactor, caster) !== 'enemy' || spellBlocked(state, reactor.pos, caster, def.minSlotLevel, content))
    )
      return declineResult();
    if (difficulty === 'master') {
      // В окне beforeAction точка области неизвестна: не читаем resume и не предсказываем бросок.
      const target = state.entities[prompt.trigger.target ?? ''];
      const rescue =
        healEffectOf(actionDef) && (!target || target.hp.current <= target.hp.max * 0.45 || spellLevel >= 5);
      const dangerous =
        hasControlEffect(actionDef) ||
        actionDef.spell?.concentration ||
        (actionDef.tags.includes('harmful') &&
          (spellLevel >= 3 ||
            actionDef.targeting.type === 'area' ||
            (target && (target.concentration || target.hp.current <= 12))));
      return rescue || dangerous || spellLevel >= 6 ? acceptResult() : declineResult();
    }
    const worthCountering =
      spellLevel >= 3 ||
      hasControlEffect(actionDef) ||
      Boolean(healEffectOf(actionDef)) ||
      (spellLevel >= 2 &&
        (actionDef.targeting.type === 'area' ||
          actionDef.spell?.concentration ||
          actionDef.tags.includes('harmful'))) ||
      (hpRatio <= 0.25 && prompt.trigger.target === reactor.id && actionDef.tags.includes('harmful'));
    return worthCountering ? acceptResult() : declineResult();
  }

  const shield = prompt.reaction === 'shield' || prompt.reaction === 'initiateShield';
  if (shield && activeStatusIds(reactor, content, state).has('shieldSpell')) return declineResult();
  if (shield && !roll && isMagicMissileAction(content.actions[prompt.trigger.action ?? ''])) {
    // Против Magic Missile броска атаки нет — Shield полностью блокирует все дротики.
    const attacker = prompt.trigger.actor ? state.entities[prompt.trigger.actor] : undefined;
    const targetsSelf = !prompt.trigger.target || prompt.trigger.target === reactor.id;
    const fromEnemy = !attacker || relationOf(reactor, attacker) === 'enemy';
    return targetsSelf && fromEnemy ? acceptResult() : declineResult();
  }

  if (
    prompt.reaction === 'absorbElements' ||
    prompt.reaction === 'maneuverParry' ||
    prompt.reaction === 'deflectAttacks' ||
    prompt.reaction === 'uncannyDodge' ||
    prompt.reaction === 'superiorHuntersDefense' ||
    prompt.reaction === 'shadowyDodge'
  ) {
    const attacker = prompt.trigger.actor ? state.entities[prompt.trigger.actor] : undefined;
    const targetsSelf = !prompt.trigger.target || prompt.trigger.target === reactor.id;
    if (!targetsSelf || (attacker && relationOf(reactor, attacker) !== 'enemy')) return declineResult();
    const damage = prompt.trigger.damage;
    if (damage !== undefined) {
      if (damage <= 0) return declineResult();
      const trivial = difficulty === 'master' || prompt.reaction === 'absorbElements' ? 5 : 2;
      if (damage <= trivial && damage < reactor.hp.current && hpRatio > 0.5 && !reactor.concentration)
        return declineResult();
    }
    return acceptResult();
  }

  if (
    prompt.reaction === 'projectedWard' ||
    prompt.reaction === 'chainMasterResistance' ||
    prompt.reaction === 'protectiveField' ||
    prompt.reaction === 'personalField' ||
    prompt.reaction.startsWith('bastionShield')
  ) {
    const attacker = prompt.trigger.actor ? state.entities[prompt.trigger.actor] : undefined;
    const target = prompt.trigger.target ? state.entities[prompt.trigger.target] : reactor;
    if (attacker && relationOf(reactor, attacker) !== 'enemy') return declineResult();
    const targetRel = target ? relationOf(reactor, target) : 'self';
    if (targetRel !== 'self' && targetRel !== 'ally') return declineResult();
    const targetHpRatio = target ? target.hp.current / Math.max(1, target.hp.max) : hpRatio;
    if (prompt.trigger.damage !== undefined && prompt.trigger.damage <= 3 && targetHpRatio > 0.5) {
      return declineResult();
    }
    return acceptResult();
  }

  if (prompt.reaction === 'mistyEscape') {
    const attacker = prompt.trigger.actor ? state.entities[prompt.trigger.actor] : undefined;
    if (attacker && relationOf(reactor, attacker) !== 'enemy') return declineResult();
    const damage = prompt.trigger.damage ?? 0;
    return damage >= 5 || hpRatio <= 0.65 ? acceptResult() : declineResult();
  }

  if (prompt.reaction === 'heroicResolve' || prompt.reaction === 'illusorySelf' || prompt.reaction === 'retaliation')
    return acceptResult();
  if (prompt.reaction === 'moonlightBlaze' || prompt.reaction === 'branchesOfTheTree') {
    const opponentId =
      prompt.trigger.actor && prompt.trigger.actor !== reactor.id ? prompt.trigger.actor : prompt.trigger.target;
    const opponent = opponentId ? state.entities[opponentId] : undefined;
    if (opponent?.life.state !== 'alive' || relationOf(reactor, opponent) !== 'enemy') {
      return declineResult();
    }
    return acceptResult();
  }

  if (
    prompt.reaction === 'countercharm' ||
    prompt.reaction === 'darkOnesOwnLuck' ||
    prompt.reaction === 'fanaticalFocus'
  ) {
    if (!roll) return acceptResult();
    const roller = state.entities[roll.who];
    const rel = roller ? relationOf(reactor, roller) : 'self';
    return (rel === 'self' || rel === 'ally') && roll.outcome === 'failure' ? acceptResult() : declineResult();
  }

  if (prompt.reaction === 'cosmicWeal' || prompt.reaction === 'cosmicWealSelf' || prompt.reaction === 'bendLuckBoon') {
    if (roll?.outcome !== 'failure' || roll.auto) return declineResult();
    const roller = state.entities[roll.who];
    const rel = roller ? relationOf(reactor, roller) : 'self';
    return rel === 'self' || rel === 'ally' ? acceptResult() : declineResult();
  }

  if (
    prompt.reaction === 'cosmicWoe' ||
    prompt.reaction === 'cosmicWoeCast' ||
    prompt.reaction === 'bendLuckBane' ||
    prompt.reaction === 'bendLuckCast'
  ) {
    if (roll?.outcome !== 'success' || roll.auto) return declineResult();
    const roller = state.entities[roll.who];
    return roller && relationOf(reactor, roller) === 'enemy' ? acceptResult() : declineResult();
  }

  if (prompt.reaction === 'beguilingTwist' || prompt.reaction === 'beguilingTwistSelf') {
    return acceptResult();
  }

  if (prompt.reaction === 'inspiringMovement') {
    const attacker = prompt.trigger.actor ? state.entities[prompt.trigger.actor] : undefined;
    if (attacker && relationOf(reactor, attacker) !== 'enemy') return declineResult();
    if (roll && roll.kind === 'attack' && roll.outcome !== 'success' && roll.outcome !== 'critSuccess') {
      return declineResult();
    }
    return acceptResult();
  }

  if (prompt.reaction === 'hellishRebuke') {
    const opponentId =
      prompt.trigger.actor && prompt.trigger.actor !== reactor.id
        ? prompt.trigger.actor
        : prompt.trigger.target && prompt.trigger.target !== reactor.id
          ? prompt.trigger.target
          : undefined;
    const opponent = opponentId ? state.entities[opponentId] : undefined;
    const validEnemy =
      !!opponent &&
      opponent.life.state === 'alive' &&
      relationOf(reactor, opponent) === 'enemy' &&
      (!activeStatusIds(opponent, content).has('hidden') || canSeeThroughHidden(state, content, reactor, opponent));
    if (!validEnemy || !opponent || spellBlocked(state, reactor.pos, opponent, def.minSlotLevel, content))
      return declineResult();
    if (!damageFactor(state, reactor, opponent, 'fire', prompt.reaction, content)) return declineResult();
    const damage = prompt.trigger.damage;
    const hasFreeCharge = (reactor.resources.hellishRebuke?.current ?? 0) >= 1;
    if (hasFreeCharge) {
      // Не жжём даже бесплатный заряд на 1–3 урона при почти полном здоровье (если враг не на грани смерти).
      if (damage !== undefined && damage <= 3 && hpRatio > 0.75 && opponent.hp.current > 11) return declineResult();
      return acceptResult();
    }
    // Из ячеек магии: никогда не тратим на мелкий урон (<= 3), только на серьёзную угрозу или добивание.
    if (damage === undefined || damage <= 3) return declineResult();
    const seriousDamage = damage >= Math.max(8, reactor.hp.max * 0.25);
    const lowHpThreat = hpRatio <= 0.5 && damage >= 5;
    const canFinish = opponent.hp.current <= 11;
    return seriousDamage || lowHpThreat || canFinish ? acceptResult() : declineResult();
  }

  let shouldAccept = false;

  // У Parry поправка к броску −2, а не статус +2 КД. Равенство с КД всё ещё попадание.
  const parry = def.do.find((e) => e.e === 'adjustRoll');
  const defense = prompt.reaction === 'parry' && typeof parry?.add === 'number' ? -parry.add : acBonus;
  if (defense > 0 && roll && roll.kind === 'attack') {
    // Shield и аналоги: принимаем только если атака врага попала в нас, не крит/автоуспех, и бонус КД реально превращает попадание в промах.
    const attacker = state.entities[roll.who];
    const isHit = roll.outcome === 'success';
    const targetAc = roll.target?.value ?? queries.ac(state, reactor.id, content);
    shouldAccept =
      roll.against === reactor.id &&
      roll.auto !== 'success' &&
      !!attacker &&
      relationOf(reactor, attacker) === 'enemy' &&
      isHit &&
      roll.kept !== 20 &&
      roll.total >= targetAc &&
      roll.total < targetAc + defense;
    if (shouldAccept && shield && difficulty === 'master' && !reactor.concentration && hpRatio > 0.5) {
      const action = content.actions[prompt.trigger.action ?? ''];
      const impact = action && damageOf(state, content, roll.who, action, reactor.id, prompt.trigger.slotLevel);
      if (impact && action && !hasControlEffect(action)) {
        const strikes = action.outcomes.always?.filter((e) => e.e === 'attack').length || 1;
        const damage = prompt.trigger.damage ?? impact.avg * strikes;
        const threshold = Math.min(reactor.hp.current * 0.2, Number(option) >= 3 ? 10 : 6);
        if (damage < threshold) return declineResult();
      }
    }
  } else if (shield || prompt.reaction === 'parry') {
    shouldAccept = false;
  } else if (reactionIsOffensive(prompt.reaction, content)) {
    // Opportunity Attack / Riposte: бьём только по живому видимому врагу.
    const opponentId =
      prompt.trigger.actor && prompt.trigger.actor !== reactor.id
        ? prompt.trigger.actor
        : prompt.trigger.target && prompt.trigger.target !== reactor.id
          ? prompt.trigger.target
          : undefined;
    const opponent = opponentId ? state.entities[opponentId] : undefined;
    shouldAccept =
      !!opponent &&
      opponent.life.state === 'alive' &&
      relationOf(reactor, opponent) === 'enemy' &&
      (!activeStatusIds(opponent, content).has('hidden') || canSeeThroughHidden(state, content, reactor, opponent));
  } else if (def.usefulness === 'changesOutcome' && roll) {
    // Precision Attack / Parry / Cutting Words и аналоги: принимаем, если исход не критический и правка выгодна стороне реактора.
    if (roll.outcome !== 'critSuccess' && roll.outcome !== 'critFailure' && !roll.auto) {
      const roller = state.entities[roll.who];
      const rollerRel = roller ? relationOf(reactor, roller) : undefined;
      const target = roll.against ? state.entities[roll.against] : undefined;
      const targetRel = target ? relationOf(reactor, target) : undefined;
      const wantsSuccess =
        (rollerRel === 'self' || rollerRel === 'ally') &&
        !(roll.kind === 'attack' && (targetRel === 'self' || targetRel === 'ally'));
      const wantsFailure = rollerRel === 'enemy' && !(roll.kind === 'attack' && targetRel === 'enemy');
      let adjustDelta = 0;
      let hasReroll = false;
      for (const eff of def.do) {
        if (eff.e !== 'adjustRoll') continue;
        if (eff.reroll || eff.setD20 !== undefined) hasReroll = true;
        if (eff.add !== undefined) adjustDelta += adjustRollSign(eff.add);
      }
      if (adjustDelta > 0) shouldAccept = wantsSuccess && roll.outcome === 'failure';
      else if (adjustDelta < 0) shouldAccept = wantsFailure && roll.outcome === 'success';
      else if (hasReroll) {
        shouldAccept = (wantsSuccess && roll.outcome === 'failure') || (wantsFailure && roll.outcome === 'success');
      } else {
        shouldAccept = wantsFailure && roll.outcome === 'success';
      }
    }
  } else {
    shouldAccept = true;
  }

  return shouldAccept ? acceptResult() : declineResult();
}

/**
 * Принимает решение по `state.pendingReaction` для существа под управлением ИИ (или любого при `anyController`).
 * Возвращает `null`, если реакции нет или она принадлежит игроку (при `anyController !== true`).
 */
export function chooseAiReaction(
  state: GameState,
  content: ContentBundle,
  map: CompiledMap,
  opts?: AiReactionOptions,
): Command | null {
  const prompt = state.pendingReaction;
  if (!prompt) return null;
  const reactor = state.entities[prompt.who];
  if (!reactor) return null;
  if (!opts?.anyController && reactor.controller !== 'ai') return null;

  const decision = evaluateAiReaction(state, prompt, content, map, opts?.difficulty);
  const decline: Command = { t: 'reaction', promptId: prompt.id, accept: false };
  const chosen: Command = decision.accept
    ? {
        t: 'reaction',
        promptId: prompt.id,
        accept: true,
        ...(decision.option !== undefined ? { option: decision.option } : {}),
      }
    : decline;

  if (chosen.t === 'reaction' && validateReactionDecision(state, chosen).ok) {
    if (prompt.resume === undefined) return chosen;
    const probe = applyWithAiReactions(state, chosen, content, map, opts?.difficulty);
    if (probe.ok) return chosen;
  }
  return decline;
}
