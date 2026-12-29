import {
  activeStatusIds,
  type Command,
  type CommandResult,
  type CompiledMap,
  type ContentBundle,
  checkCombatEnd,
  type Draft,
  despawnSummon,
  emit,
  endStatusesOnEvent,
  type GameState,
  interact,
  isBanished,
  mapView,
  moveTo,
  newTurnState,
  removeStatuses,
  resolveAction,
  resumeAfterReaction,
  roundStartRules,
  sharedTurnGroup,
  turnEndRules,
  turnStartRules,
  validateReactionDecision,
} from '@luprodo/rules';
import { applyWithAiReactions, evaluateAiReaction } from '../ai/brain';
import { trackWallProgress } from '../ai/walls';
import { evaluateBellAtRoundEnd } from './bellObjective';

// The rules API exposes the two halves of a turn, but advanceTurn itself immediately
// starts the next round. Only the tournament needs a decision between these halves.
function closeRound({ s, content, out }: Draft) {
  s.flags = evaluateBellAtRoundEnd(s, content).flags;
  const outcome = s.flags['scene.outcome'];
  if (!outcome) return false;
  // Same combat-end effects as elimination, without declaring anyone dead or awarding XP.
  for (const c of Object.values(s.entities)) {
    if (c.summon && c.summon.sourceAction !== 'fingerOfDeath') despawnSummon(s, c.id, content, out, { silent: true });
  }
  for (const { entityId, thiefReflexesSlot } of s.combat?.order ?? []) {
    if (thiefReflexesSlot) continue;
    const c = s.entities[entityId];
    if (!c) continue;
    removeStatuses(s, c.id, 'notYetActed', content, out);
    endStatusesOnEvent(s, c.id, 'combatEnd', {}, content, out);
    if (c.life.state === 'alive' && !activeStatusIds(c, content).has('unconscious'))
      removeStatuses(s, c.id, 'prone', content, out);
  }
  delete s.combat;
  delete s.paths;
  s.mode = 'ended';
  // PHB combatEnded has no draw. Don't manufacture a defeat or a retreat.
  if (outcome === 'draw') emit(s, out, { t: 'sceneEnded', outcome });
  else emit(s, out, { t: 'combatEnded', result: outcome === 'victory' ? 'victory' : 'defeat' });
  return true;
}

// sharedTurnGroup normally refuses a fallen actor. An end-of-turn hazard may have
// downed a switched-in ally; the rest of that block must still finish their turns.
function remainingAlly(s: GameState, actor: string, done: Set<string>) {
  const c = s.entities[actor];
  if (!c || c.controller === 'ai') return;
  const view: GameState =
    c.life.state === 'alive' && !c.fled
      ? s
      : {
          ...s,
          entities: { ...s.entities, [actor]: { ...c, fled: false, life: { ...c.life, state: 'alive' } } },
        };
  return sharedTurnGroup(view).find((id) => !done.has(id));
}

function advance(d: Draft, skipGroup = false, hops = 0) {
  const { s, content, out } = d;
  const b = s.combat;
  if (!b || s.pendingReaction) return;
  const actor = b.turn.actorId;
  emit(s, out, { t: 'turnEnded', actor });
  if (checkCombatEnd(d)) return;
  // Time Stop repeats this very slot, including a suspended shared turn. Keep
  // the zero counter through the final stopped turn (reactions are still frozen).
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
      startSlot(d, actor, hops);
      return;
    }
    delete b.extraTurns;
  }
  // groupDone is the rules wire format for a contiguous block of NORMAL
  // slots. A Reflexes slot is a singleton, never a member of that block.
  const reflexes = b.order[b.index]?.thiefReflexesSlot;
  const done = new Set(b.groupDone);
  if (!reflexes && s.entities[actor]) done.add(actor);
  b.groupDone = [...done];
  if (b.groupTurns) {
    delete b.groupTurns[actor];
    if (!Object.keys(b.groupTurns).length) delete b.groupTurns;
  }
  const ally = !skipGroup && !reflexes && remainingAlly(s, actor, done);
  let wrapped = false;
  if (ally) {
    b.index = b.order.findIndex((o) => !o.thiefReflexesSlot && o.entityId === ally);
    const saved = b.groupTurns?.[ally];
    if (saved && b.groupTurns) {
      b.turn = { ...saved, reactionUsed: { ...b.turn.reactionUsed } };
      delete b.groupTurns[ally];
      if (!Object.keys(b.groupTurns).length) delete b.groupTurns;
      emit(s, out, { t: 'turnStarted', actor: ally });
      return;
    }
  } else {
    delete b.groupDone;
    delete b.groupTurns;
    // Switching back to an earlier ally must not give a later one another turn.
    if (!skipGroup && !reflexes) {
      for (let i = b.index + 1; i < b.order.length; i++) {
        const slot = b.order[i];
        if (!slot || slot.thiefReflexesSlot) break;
        if (done.has(slot.entityId)) b.index = i;
      }
    }
    for (let i = 0; i < b.order.length; i++) {
      b.index = (b.index + 1) % b.order.length;
      if (b.index === 0) {
        if (closeRound(d)) return;
        b.round++;
        if (b.round === 2) b.order = b.order.filter((entry) => !entry.thiefReflexesSlot);
        wrapped = true;
      }
      const entry = b.order[b.index];
      const c = entry && s.entities[entry.entityId];
      if (c && !c.fled && c.life.state !== 'dead') break;
    }
  }
  if (wrapped) {
    for (const c of Object.values(s.entities)) {
      if (c.life.state === 'dead') c.life.deadRounds = (c.life.deadRounds ?? 0) + 1;
      if (c.summon?.expiresAtRound !== undefined && c.summon.expiresAtRound <= b.round)
        despawnSummon(s, c.id, content, out);
    }
    // A summon expiring in the first slot leaves the cursor just before its successor.
    if (b.index < 0) b.index = 0;
  }
  const next = b.order[b.index]?.entityId;
  if (!next) throw new Error('battle.noCombatants');
  if (wrapped) {
    emit(s, out, { t: 'roundStarted', round: b.round });
    roundStartRules(s, out, content);
  }
  startSlot(d, next, hops);
}

function startSlot(d: Draft, next: string, hops: number) {
  const { s, content, map, out, decideAiReaction } = d;
  const b = s.combat;
  if (!b) return;
  const wasAlive = s.entities[next]?.life.state === 'alive' && !s.entities[next]?.fled;
  b.turn = newTurnState(s, next, content, b.turn);
  emit(s, out, { t: 'turnStarted', actor: next });
  if (turnStartRules(s, next, content, map, out, decideAiReaction) === 'paused') return;
  const cur = s.entities[next];
  if (cur && !cur.fled && cur.life.state === 'alive' && !isBanished(s, cur, content)) return;
  if (
    !checkCombatEnd(d) &&
    hops < b.order.length &&
    turnEndRules(s, next, content, map, out, decideAiReaction) === 'continue'
  )
    advance(d, !wasAlive, hops + 1);
}

export function applyBellCommand(
  state: GameState,
  cmd: Command,
  content: ContentBundle,
  map: CompiledMap,
): CommandResult {
  const actor = state.combat?.turn.actorId;
  if (!actor || (state.pendingReaction && cmd.t !== 'reaction') || (cmd.t === 'endTurn' && cmd.actor !== actor))
    return applyWithAiReactions(state, cmd, content, map);
  // Ordinary actions stay in the standard transactional engine. Only when one
  // causes automatic advancement (e.g. falling to an OA) replay its validated
  // operation from the original state. No probe events or RNG escape.
  if (cmd.t !== 'endTurn' && cmd.t !== 'reaction') {
    const result = applyWithAiReactions(state, cmd, content, map);
    if (!result.ok || !result.events.some((e) => e.t === 'roundStarted')) return result;
    if (cmd.t !== 'useAction' && cmd.t !== 'moveTo' && cmd.t !== 'interact' && cmd.t !== 'switchTurnActor')
      return result;
  }
  const s = structuredClone(state);
  delete s.rng.bias;
  const d: Draft = {
    s,
    content,
    map: mapView(map, s),
    out: [],
    decideAiReaction: (st, pr) => evaluateAiReaction(st, pr, content, map),
  };
  const { out, decideAiReaction } = d;
  let ended = false;
  if (cmd.t === 'reaction') {
    const valid = validateReactionDecision(s, cmd);
    if (!valid.ok) return { ok: false, reasons: valid.reasons };
    const resume = s.pendingReaction?.resume as { op?: { t?: string } } | undefined;
    ended = resume?.op?.t === 'turnEnd';
    resumeAfterReaction(s, cmd, content, d.map, out, decideAiReaction);
  } else if (cmd.t !== 'endTurn') {
    switch (cmd.t) {
      case 'useAction':
        delete s.paths;
        resolveAction(s, cmd, content, d.map, out, decideAiReaction);
        break;
      case 'moveTo':
        moveTo(d, cmd.actor, cmd.dest, cmd.group);
        break;
      case 'interact':
        interact(d, cmd);
        break;
      case 'switchTurnActor': {
        const b = s.combat;
        if (!b) return applyWithAiReactions(state, cmd, content, map);
        b.groupTurns = { ...b.groupTurns, [actor]: b.turn };
        b.index = b.order.findIndex((o) => !o.thiefReflexesSlot && o.entityId === cmd.actor);
        b.turn = newTurnState(s, cmd.actor, content, b.turn);
        emit(s, out, { t: 'turnStarted', actor: cmd.actor });
        turnStartRules(s, cmd.actor, content, d.map, out, decideAiReaction);
        break;
      }
    }
  }
  if (!s.pendingReaction && s.combat) {
    const id = s.combat.turn.actorId;
    const c = s.entities[id];
    if (ended) advance(d);
    else if (
      (cmd.t === 'endTurn' ||
        (!checkCombatEnd(d) && (!c || c.fled || c.life.state !== 'alive' || isBanished(s, c, content)))) &&
      turnEndRules(s, id, content, d.map, out, decideAiReaction) === 'continue'
    )
      advance(d);
    if (!s.pendingReaction) checkCombatEnd(d);
  }
  trackWallProgress(s, out);
  return { ok: true, state: s, events: out };
}
