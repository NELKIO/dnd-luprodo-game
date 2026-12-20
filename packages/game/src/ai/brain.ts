/**
 * Тактический ИИ (`chooseAiCommand`, `chooseAiReaction`): чистый, детерминированный и независимый от ID существ.
 * Работает одинаково для врагов и автопилота отряда. Перед возвратом проверяет команду через `applyCommand`.
 */
import type { Command, CompiledMap, ContentBundle, EntityId, GameState } from '@luprodo/rules';
import {
  activeStatusIds,
  applyCommand,
  canSeeThroughHidden,
  queries,
  relationOf,
  validateReactionDecision,
} from '@luprodo/rules';
import { scoreCandidates } from './score';

export interface AiReactionOptions {
  /** Разрешить принимать решение за персонажа игрока (для автопилота в сценариях и тестах). */
  anyController?: boolean;
}

/** Выбирает лучшую гарантированно валидную команду для существа `actorId` в его ход боя. */
export function chooseAiCommand(
  state: GameState,
  actorId: EntityId,
  content: ContentBundle,
  map: CompiledMap,
): Command {
  const fallback: Command = { t: 'endTurn', actor: actorId };
  if (state.mode !== 'combat' || !state.combat || state.combat.turn.actorId !== actorId) return fallback;
  const actor = state.entities[actorId];
  if (actor?.life.state !== 'alive') return fallback;

  const ranked = scoreCandidates(state, actorId, content, map);
  for (const cand of ranked) {
    if (cand.score <= 0) break;
    const probe = applyCommand(state, cand.cmd, content, map);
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

/** Проверяет, наносит ли реакция урон или совершает атаку (Opportunity Attack, Riposte, Hellish Rebuke и т.п.). */
function reactionIsOffensive(reactionId: string, content: ContentBundle): boolean {
  const def = content.reactions[reactionId];
  if (!def) return false;
  return def.do.some((eff) => eff.e === 'attack' || eff.e === 'damage' || eff.e === 'useAction');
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

  const def = content.reactions[prompt.reaction];
  const option = prompt.options?.[0];
  const decline: Command = { t: 'reaction', promptId: prompt.id, accept: false };
  const accept: Command = {
    t: 'reaction',
    promptId: prompt.id,
    accept: true,
    ...(option !== undefined ? { option } : {}),
  };

  let shouldAccept = false;

  if (def) {
    const acBonus = reactionAcBonus(prompt.reaction, content);
    const roll = prompt.trigger.roll;

    if (acBonus > 0 && roll && roll.kind === 'attack') {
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
        roll.total < targetAc + acBonus;
    } else if (reactionIsOffensive(prompt.reaction, content)) {
      // Opportunity Attack / Riposte / Hellish Rebuke: бьём только по врагу.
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
    } else if (prompt.reaction === 'counterspell') {
      // Не тратим ячейку 3-го круга на заговоры 0-го круга.
      const spell = prompt.trigger.action ? content.actions[prompt.trigger.action]?.spell : undefined;
      shouldAccept = (spell?.level ?? 0) >= 1;
    } else if (def.usefulness === 'changesOutcome' && roll) {
      // Precision Attack / Parry и аналоги: принимаем, если исход не критический и правка выгодна стороне реактора.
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
          if (eff.add !== undefined) adjustDelta += typeof eff.add === 'number' ? eff.add : 1;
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
  }

  const chosen = shouldAccept ? accept : decline;
  if (chosen.t === 'reaction' && validateReactionDecision(state, chosen).ok) {
    if (prompt.resume === undefined) return chosen;
    const probe = applyCommand(state, chosen, content, map);
    if (probe.ok) return chosen;
  }
  return decline;
}
