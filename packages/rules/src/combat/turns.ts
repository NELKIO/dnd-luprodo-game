import { activeStatusIds } from '../conditions/predicates';
import { type AiReactionDecider, type Draft, reject } from '../context';
import { emit } from '../events/emit';
import { isBanished } from '../modifiers/collect';
import { newTurnState } from '../pipeline/economy';
import { roundStartRules, runOp, turnEndRules, turnStartRules } from '../pipeline/resolve';
import { cloneState } from '../pipeline/session';
import { removeStatuses } from '../statuses/apply';
import { endStatusesOnEvent } from '../statuses/tick';
import { queueAfterVictory } from '../story/echoFlow';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { Field20Continuation } from '../types/encounterField';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { CombatState, Creature, GameState } from '../types/state';
import { awardXp } from '../world/progression';
import { eligible, encounterHandlers, hasField20, planAdvance, type TurnDraft } from './fieldClock';
import { despawnSummon } from './summons';

const XP_BY_CR: Record<number, number> = {
  0: 10,
  0.125: 25,
  0.25: 50,
  0.5: 100,
  1: 200,
  2: 450,
  3: 700,
  4: 1100,
  5: 1800,
  6: 2300,
  7: 2900,
  8: 3900,
  9: 5000,
  10: 5900,
  11: 7200,
  12: 8400,
  13: 10000,
  14: 11500,
  15: 13000,
  16: 15000,
  17: 18000,
  18: 20000,
  19: 22000,
  20: 25000,
};

function originalFactionOf(c: Creature): Creature['faction'] {
  const dom = c.statuses.find((s) => typeof s.params?.origFaction === 'string');
  return (dom?.params?.origFaction as Creature['faction'] | undefined) ?? c.faction;
}

export function checkCombatEnd(d: TurnDraft): boolean {
  const { s, content, out } = d;
  const battle = s.combat;
  if (!battle || s.pendingReaction) return false;
  const combatants = battle.order
    .filter((e) => !e.thiefReflexesSlot)
    .flatMap(({ entityId }) => s.entities[entityId] ?? []);
  const enemies = combatants.filter((c) => !c.summon && originalFactionOf(c) === 'hostile');
  const allies = combatants.filter((c) => !c.summon && originalFactionOf(c) === 'party');
  const active = (c: Creature) => c.life.state === 'alive' && !c.fled;
  const anyAllies = allies.some(active);
  const anyEnemies = enemies.some(active);
  if (anyAllies && anyEnemies) return false;
  const result: 'victory' | 'defeat' | 'fled' = !anyAllies
    ? allies.some((c) => c.fled)
      ? 'fled'
      : 'defeat'
    : 'victory';
  for (const c of Object.values(s.entities))
    if (c.summon && c.summon.sourceAction !== 'fingerOfDeath') despawnSummon(s, c.id, content, out, { silent: true });
  for (const c of combatants) {
    if (!s.entities[c.id]) continue;
    removeStatuses(s, c.id, 'notYetActed', content, out);
    endStatusesOnEvent(s, c.id, 'combatEnd', {}, content, out);
    if (c.life.state === 'alive' && !activeStatusIds(c, content).has('unconscious'))
      removeStatuses(s, c.id, 'prone', content, out);
  }
  if (battle.field) battle.field.warnings = [];
  const id = battle.encounterId;
  const scenario = s.scenarioId ? content.scenarios[s.scenarioId] : undefined;
  if (result === 'victory' && id && scenario?.mapId === s.mapId && scenario.encounters[id]?.afterVictory) {
    (encounterHandlers(content).queueAfterVictory ?? queueAfterVictory)(d, id);
  }
  delete s.combat;
  delete s.paths;
  s.mode = result === 'defeat' ? 'ended' : 'exploration';
  if (result === 'defeat') s.flags['scene.outcome'] = 'defeat';
  emit(s, out, { t: 'combatEnded', result });
  if (result === 'victory') {
    let amount = 0;
    for (const c of enemies) {
      if (c.fled) continue;
      const def = content.creatures[c.templateId];
      amount += def?.xp ?? XP_BY_CR[def?.cr ?? -1] ?? 0;
    }
    if (amount) awardXp(d, amount);
  }
  return true;
}

interface BlockSpan {
  indices: number[];
  ids: EntityId[];
  doneIndices: number[];
}

/**
 * Внутренний расчёт границ текущего непрерывного блока инициативы вокруг `combat.index`
 * (строго в рамках одного раунда, без перескока через конец/начало массива).
 * Пропускает мёртвых и сбежавших между союзниками с тем же не-AI контроллером.
 */
function blockSpan(state: GameState): BlockSpan {
  const b = state.combat;
  if (!b || b.order.length === 0) return { indices: [], ids: [], doneIndices: [] };
  const curIdx =
    b.index >= 0 && b.index < b.order.length ? b.index : b.order.findIndex((o) => o.entityId === b.turn.actorId);
  if (curIdx < 0) return { indices: [], ids: [], doneIndices: [] };
  const curEntry = b.order[curIdx];
  const cur = curEntry ? state.entities[curEntry.entityId] : undefined;
  if (!cur || cur.controller === 'ai') return { indices: [], ids: [], doneIndices: [] };
  if (curEntry?.thiefReflexesSlot) return { indices: [curIdx], ids: [cur.id], doneIndices: [] };
  const ctrl = cur.controller;
  const doneSet = new Set(b.groupDone ?? []);
  // Нижняя граница блока: при входе в блок без истории переключений (`groupTurns`/`groupDone`)
  // бойцы левее `curIdx` уже отходили в этом раунде (и даже если враг между блоками умер, они не ходят повторно).
  let blockFloor = curIdx;
  if (b.groupTurns) {
    for (const id of Object.keys(b.groupTurns)) {
      const idx = b.order.findIndex((o) => o.entityId === id);
      if (idx >= 0 && idx < blockFloor) blockFloor = idx;
    }
  }
  for (const id of doneSet) {
    const idx = b.order.findIndex((o) => o.entityId === id);
    if (idx >= 0 && idx < blockFloor) blockFloor = idx;
  }

  const indices: number[] = [];
  const doneIndices: number[] = [];
  const divider = hasField20(b.field);
  const scan = (step: -1 | 1) => {
    const minI = step < 0 ? blockFloor : 0;
    for (let i = curIdx + step; i >= minI && i < b.order.length; i += step) {
      const entry = b.order[i];
      if (entry?.thiefReflexesSlot) break;
      if (divider && entry && curEntry && entry.initiative >= 20 !== curEntry.initiative >= 20) break;
      const e = entry ? state.entities[entry.entityId] : undefined;
      if (!e || e.fled || e.life.state === 'dead') {
        if (entry && doneSet.has(entry.entityId)) doneIndices.push(i);
        continue;
      }
      if (doneSet.has(e.id)) {
        if (e.controller === ctrl) {
          doneIndices.push(i);
          if (e.life.state === 'alive') indices.push(i);
          continue;
        }
        break;
      }
      if (e.controller === ctrl && e.life.state === 'alive') {
        indices.push(i);
        continue;
      }
      break;
    }
  };
  scan(-1);
  if (!cur.fled && cur.life.state === 'alive') indices.push(curIdx);
  if (doneSet.has(cur.id)) doneIndices.push(curIdx);
  scan(1);
  indices.sort((a, z) => a - z);
  return {
    indices,
    ids: indices.map((i) => (b.order[i] as CombatState['order'][number]).entityId),
    doneIndices,
  };
}

/**
 * Непрерывный блок инициативы (BG3 Shared Initiative Group) вокруг текущего `combat.index`:
 * все живые (`life.state === 'alive' && !fled`) бойцы с тем же не-AI `controller`, идущие подряд
 * в пределах текущего раунда (пропуская мёртвых/сбежавших между ними).
 */
export function sharedTurnGroup(state: GameState): EntityId[] {
  const b = state.combat;
  if (!b) return [];
  if (b.extraTurns) return [b.extraTurns.actorId];
  const cur = state.entities[b.turn.actorId];
  if (!cur || cur.controller === 'ai' || cur.life.state !== 'alive' || cur.fled) return [];
  return blockSpan(state).ids;
}

/** Активирует участника текущего блока инициативы: восстанавливает сохранённый ход или начинает новый. */
function activateGroupActor(
  s: GameState,
  content: ContentBundle,
  out: GameEvent[],
  map: CompiledMap | undefined,
  actor: EntityId,
  hops = 0,
  decideAiReaction?: AiReactionDecider,
): void {
  const b = s.combat;
  if (!b) return;
  const nextIdx = b.order.findIndex((o) => o.entityId === actor);
  if (nextIdx < 0) reject('noCombatants');
  b.index = nextIdx;

  const saved = b.groupTurns?.[actor];
  if (saved) {
    const currentReactions = { ...b.turn.reactionUsed };
    b.turn = { ...saved, reactionUsed: currentReactions };
    if (b.groupTurns) {
      delete b.groupTurns[actor];
      if (Object.keys(b.groupTurns).length === 0) delete b.groupTurns;
    }
    emit(s, out, { t: 'turnStarted', actor });
    return;
  }

  beginTurn(s, content, out, map, false, hops, decideAiReaction);
}

function runField20(d: TurnDraft, continuation: Field20Continuation): void {
  const op = { t: 'field20', round: continuation.round, continuation } as const;
  if (runOp(d.s, op, d.content, d.map, [], d.out, undefined, d.decideAiReaction) === 'continue')
    finishField20(d, continuation);
}

/** Re-read the live order after damage or replay. No turnEnd, legendary attack or round tick here. */
export function finishField20(d: TurnDraft, continuation: Field20Continuation): void {
  const b = d.s.combat;
  if (!b || d.s.pendingReaction || b.round !== continuation.round || b.field?.last20 !== b.round || checkCombatEnd(d))
    return;
  const low =
    continuation.next === 'low' ? b.order.findIndex((e) => e.initiative < 20 && eligible(d.s, e.entityId)) : -1;
  if (low >= 0) {
    b.index = low;
    beginTurn(d.s, d.content, d.out, d.map, false, continuation.hops, d.decideAiReaction);
    return;
  }
  b.round++;
  b.index = 0;
  openRound(d, continuation.hops);
}

/** First activation is outside the initiative replay boundary, including on an initiative resume. */
export function openRound(d: TurnDraft, hops = 0): void {
  const { s, content, out, map, decideAiReaction } = d;
  const b = s.combat;
  if (!b || s.pendingReaction) return;
  if (b.round === 2) b.order = b.order.filter((e) => !e.thiefReflexesSlot);
  if (b.round > 1)
    for (const c of Object.values(s.entities))
      if (c.life.state === 'dead') c.life.deadRounds = (c.life.deadRounds ?? 0) + 1;
  for (const c of Object.values(s.entities))
    if (c.summon?.expiresAtRound !== undefined && c.summon.expiresAtRound <= b.round)
      despawnSummon(s, c.id, content, out);
  emit(s, out, { t: 'roundStarted', round: b.round });
  roundStartRules(s, out, content);
  if (b.field) encounterHandlers(content).onRoundStart?.(d);
  if (hasField20(b.field)) {
    b.index = b.order.findIndex((e) => eligible(s, e.entityId));
    const first = b.order[b.index];
    if (!first) {
      if (checkCombatEnd(d)) return;
      reject('noCombatants');
    }
    if (first.initiative < 20 && b.field?.last20 !== b.round) {
      runField20(d, { round: b.round, phase: 'beforeFirst', next: 'low', hops });
      return;
    }
  }
  beginTurn(s, content, out, map, false, hops, decideAiReaction);
}

export function beginTurn(
  s: GameState,
  content: ContentBundle,
  out: GameEvent[],
  map?: CompiledMap,
  newRound = false,
  hops = 0,
  decideAiReaction?: AiReactionDecider,
): void {
  const b = s.combat;
  if (!b) return;
  if (newRound) {
    openRound({ s, content, out, ...(map ? { map } : {}), ...(decideAiReaction ? { decideAiReaction } : {}) }, hops);
    return;
  }
  const actor = b.order[b.index]?.entityId;
  if (!actor) reject('noCombatants');
  const startedAlive = s.entities[actor]?.life.state === 'alive' && !s.entities[actor]?.fled;
  b.turn = newTurnState(s, actor, content, b.turn);
  emit(s, out, { t: 'turnStarted', actor });
  const startStatus = turnStartRules(s, actor, content, map, out, decideAiReaction);
  if (startStatus === 'paused' || s.pendingReaction) return;
  const cur = s.entities[actor];
  if (!cur || cur.fled || cur.life.state !== 'alive' || isBanished(s, cur, content)) {
    const td: TurnDraft = {
      s,
      content,
      out,
      ...(map ? { map } : {}),
      ...(decideAiReaction ? { decideAiReaction } : {}),
    };
    if (checkCombatEnd(td)) return;
    if (hops < b.order.length && turnEndRules(s, actor, content, map, out, decideAiReaction) === 'continue') {
      advanceTurn(td, hops + 1, !startedAlive);
    }
  }
}

/** Свободное переключение активного бойца внутри общего блока инициативы (BG3 Shared Initiative Group). */
export function switchTurnActor(d: Draft, actor: EntityId): void {
  const { s, content, out, map, decideAiReaction } = d;
  const b = s.combat;
  if (!b) reject('notInCombat');
  if (s.pendingReaction) reject('reactionPending');
  const curId = b.turn.actorId;
  if (b.extraTurns) reject('notYourTurn');
  if (actor === curId) reject('invalidTarget');
  const group = sharedTurnGroup(s);
  if (!group.includes(actor)) reject('notYourTurn');
  if (b.groupDone?.includes(actor)) reject('notYourTurn');

  b.groupTurns = { ...(b.groupTurns ?? {}), [curId]: cloneState(b.turn) };
  activateGroupActor(s, content, out, map, actor, 0, decideAiReaction);
}

/** Продолжение после onTurnEnd, в том числе при паузе на реакции на урон поверхности. */
export function advanceTurn(d: TurnDraft, hops = 0, skipGroup = false): void {
  const { s, content, out, map, decideAiReaction } = d;
  const b = s.combat;
  if (!b || s.pendingReaction) return;
  const actor = b.turn.actorId;
  emit(s, out, { t: 'turnEnded', actor });
  if (checkCombatEnd(d)) return;

  const extra = b.extraTurns;
  if (extra) {
    const caster = s.entities[actor];
    if (
      extra.actorId === actor &&
      extra.remaining > 0 &&
      caster?.life.state === 'alive' &&
      !caster.fled &&
      !isBanished(s, caster, content)
    ) {
      extra.remaining--;
      beginTurn(s, content, out, map, false, hops, decideAiReaction);
      return;
    }
    delete b.extraTurns;
  }
  if (!skipGroup) {
    const done = new Set(b.groupDone ?? []);
    if (s.entities[actor]) done.add(actor);
    b.groupDone = [...done];
    if (b.groupTurns) {
      delete b.groupTurns[actor];
      if (Object.keys(b.groupTurns).length === 0) delete b.groupTurns;
    }

    const span = blockSpan(s);
    const remaining = span.ids.filter((id) => !done.has(id));
    if (remaining.length > 0) {
      activateGroupActor(s, content, out, map, remaining[0] as EntityId, hops, decideAiReaction);
      return;
    }

    // Весь блок завершён: очищаем состояние блока и переходим к первому живому бойцу ПОСЛЕ конца блока.
    const blockEnd = Math.max(b.index, ...span.indices, ...span.doneIndices);
    delete b.groupTurns;
    delete b.groupDone;
    b.index = blockEnd;
  } else {
    delete b.groupTurns;
    delete b.groupDone;
  }

  const plan = planAdvance(s);
  if (!plan) reject('noCombatants');
  if (plan.field20) {
    runField20(d, { round: b.round, phase: 'afterHigh', next: plan.field20, hops });
    return;
  }
  b.index = plan.index;
  if (plan.wrapped) {
    b.round++;
    openRound(d, hops);
    return;
  }
  beginTurn(s, content, out, map, false, hops, decideAiReaction);
}

export function endTurn(d: Draft, actor: string): void {
  const { s, content, out, map, decideAiReaction } = d;
  if (!s.combat) reject('notInCombat');
  if (s.combat.turn.actorId !== actor) reject('notYourTurn');
  if (turnEndRules(s, actor, content, map, out, decideAiReaction) === 'continue') advanceTurn(d);
}
