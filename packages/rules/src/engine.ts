import { encounterHandlers } from './combat/fieldClock';
import { advanceTurn, checkCombatEnd, endTurn, finishField20, switchTurnActor } from './combat/turns';
import { type ApplyOptions, type Draft, Rejected, reject } from './context';
import { DEFAULT_HOUSE_RULES } from './houseRules';
import { validateAction } from './pipeline/declare';
import { resolveAction, resumeAfterReaction, turnEndRules, validateReactionDecision } from './pipeline/resolve';
import { cloneState, parseResume } from './pipeline/session';
import { characterLevel } from './queries/creature';
import { createRng } from './rng/sfc32';
import { mapView } from './spatial/mapView';
import { dialogueCommand, startDialogue, triggerZone } from './story/dialogue';
import { continueEncounter } from './story/echoFlow';
import { spawnEntity } from './story/storyEffects';
import type { Command, CommandResult } from './types/commands';
import type { ContentBundle, HouseRules, ScenarioDef } from './types/content';
import type { CompiledMap } from './types/map';
import type { GameState } from './types/state';
import { campRest } from './world/camp';
import { moveTo, stop } from './world/exploration';
import { interact } from './world/interact';
import { createItem, equip, transferItem } from './world/items';
import { levelUp, rest, XP_FOR_LEVEL } from './world/progression';

export interface InitialStateParams {
  seed: string;
  scenario: ScenarioDef;
  content: ContentBundle;
  map: CompiledMap;
  houseRules?: Partial<HouseRules>;
}

export function createInitialState({ seed, scenario, content, map, houseRules }: InitialStateParams): GameState {
  if (scenario.mapId !== map.def.id) reject('invalidTarget');
  const members = scenario.party.map((p) => p.spawnId);
  const leader = members[0];
  if (!leader) reject('noActor');
  const defaults = { ...DEFAULT_HOUSE_RULES };
  for (const rule of Object.values(content.houseRules ?? {})) defaults[rule.id] = rule.default;
  const s: GameState = {
    version: 1,
    rng: createRng(seed),
    seq: 0,
    mode: 'exploration',
    houseRules: { ...defaults, ...scenario.houseRules, ...houseRules },
    mapId: scenario.mapId,
    scenarioId: scenario.id,
    props: {},
    hazards: [],
    entities: {},
    party: { members, leader, groups: [[...members]], gold: 0 },
    items: {},
    flags: {},
    xp: 0,
  };
  const d: Draft = { s, content, map, out: [] };
  for (const p of map.def.props) {
    const state = cloneState(p.state ?? {});
    const def = content.props?.[p.kind];
    if (def?.passableWhenOpen) state.passableWhenOpen = true;
    if (def?.breakable) state.hp ??= def.breakable.hp;
    const loot = state.lootIds ?? (p.lootTable ? content.lists[p.lootTable]?.items : undefined);
    if (loot) state.lootIds = loot.map((id) => createItem(s, content, id));
    s.props[p.id] = state;
  }
  for (const id of members) spawnEntity(d, id, scenario);
  for (const npc of scenario.npcs)
    if (!map.def.spawns.find((p) => p.id === npc.spawnId)?.hidden) spawnEntity(d, npc.spawnId, scenario);
  const first = s.entities[leader];
  if (first) s.xp = XP_FOR_LEVEL[characterLevel(first)] ?? 0;
  if (scenario.startDialogue) startDialogue(d, scenario.startDialogue, leader);
  return s;
}

function dispatch(d: Draft, cmd: Command) {
  const { s, content, map, out } = d;
  if (s.pendingReaction && cmd.t !== 'reaction') reject('reactionPending');
  if (cmd.t === 'reaction') {
    const v = validateReactionDecision(s, cmd);
    if (!v.ok) throw new Rejected(v.reasons);
    const rec = parseResume(s.pendingReaction?.resume);
    if (resumeAfterReaction(s, cmd, content, map, out, d.decideAiReaction) !== 'continue') return;
    if (rec.op.t === 'turnEnd') advanceTurn(d);
    if (rec.op.t === 'field20') finishField20(d, rec.op.continuation);
    return;
  }
  if (cmd.t === 'dialogueChoose' || cmd.t === 'dialogueContinue' || cmd.t === 'useInspiration')
    return dialogueCommand(d, cmd);
  // Campaign results can spend earned XP, but do not reopen exploration or combat.
  if (s.mode === 'dialogue' || (s.mode === 'ended' && cmd.t !== 'levelUp')) reject('busy');
  if ('actor' in cmd) {
    const c = s.entities[cmd.actor];
    if (!c) reject('noActor');
    if (
      s.combat &&
      cmd.t !== 'setReactionPolicy' &&
      cmd.t !== 'setLeader' &&
      cmd.t !== 'switchTurnActor' &&
      cmd.actor !== s.combat.turn.actorId
    )
      reject('notYourTurn');
    if (cmd.t !== 'endTurn' && cmd.t !== 'setReactionPolicy' && c.life.state !== 'alive')
      reject(c.life.state === 'dead' ? 'actorDead' : 'actorDown');
    if (!s.combat && !s.party.members.includes(c.id)) reject('notInParty');
  }
  const camp = typeof s.flags['w3.campReady'] === 'string';
  if (
    !s.combat &&
    (camp || typeof s.flags['w3.afterVictory'] === 'string') &&
    cmd.t !== 'continueEncounter' &&
    !(camp && cmd.t === 'rest')
  )
    reject('busy');
  switch (cmd.t) {
    case 'continueEncounter':
      if (s.combat) reject('inCombat');
      return (encounterHandlers(content).continueEncounter ?? continueEncounter)(d, cmd);
    case 'endTurn':
      return endTurn(d, cmd.actor);
    case 'switchTurnActor':
      return switchTurnActor(d, cmd.actor);
    case 'moveTo':
      return moveTo(d, cmd.actor, cmd.dest, cmd.group);
    case 'stop':
      return stop(d, cmd.actor, cmd.at);
    case 'useAction': {
      const v = validateAction(s, cmd.actor, cmd.action, cmd.targets ?? {}, cmd, content, map, 'submit');
      if (!v.ok) throw new Rejected(v.reasons);
      delete s.paths;
      return resolveAction(s, cmd, content, map, out, d.decideAiReaction);
    }
    case 'setReactionPolicy': {
      const c = s.entities[cmd.actor];
      if (
        !c ||
        (!content.reactions[cmd.reaction] &&
          !['boonOfCombatProwess', 'boonOfFate', 'strokeOfLuck', 'energyRedirection', 'boonOfRecovery'].includes(
            cmd.reaction,
          ))
      )
        reject('notKnown');
      c.reactionPolicy[cmd.reaction] = cmd.policy;
      return;
    }
    case 'setLeader':
      if (!s.party.members.includes(cmd.actor)) reject('notInParty');
      s.party.leader = cmd.actor;
      return;
    case 'setGroups': {
      const ids = cmd.groups.flat();
      if (
        cmd.groups.some((g) => !g.length) ||
        ids.length !== s.party.members.length ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !s.party.members.includes(id))
      )
        reject('invalidTarget');
      s.party.groups = cloneState(cmd.groups);
      return;
    }
    case 'equip':
    case 'unequip':
      return equip(d, cmd);
    case 'transferItem':
      return transferItem(d, cmd);
    case 'interact': {
      if (s.combat && cmd.verb === 'talk') reject('inCombat');
      return interact(d, cmd);
    }
    case 'setHouseRules':
      // ownActions/actionSource вычисляют swaps по текущим флагам, не переписывая шаблон и выдачи.
      s.houseRules = { ...s.houseRules, ...cmd.houseRules };
      return;
    case 'triggerZone':
      if (s.combat) reject('inCombat');
      return triggerZone(d, cmd.zoneId, cmd.actor);
    case 'rest':
      if (s.combat) reject('inCombat');
      if (camp || cmd.campId !== undefined) {
        if (!camp || cmd.kind !== 'short' || cmd.campId !== s.flags['w3.campReady']) reject('invalidTarget');
        return (encounterHandlers(content).campRest ?? campRest)(d, cmd);
      }
      delete s.paths;
      return rest(d, cmd.kind, cmd.replaceSpellMastery, cmd.replaceEnergyResistances);
    case 'levelUp':
      if (s.combat) reject('inCombat');
      return levelUp(d, cmd);
    default:
      reject('invalidCommand');
  }
}

function stripBias(state: GameState): void {
  const seen = new Set<object>();
  let cur: unknown = state;
  while (typeof cur === 'object' && cur !== null && !Array.isArray(cur) && !seen.has(cur)) {
    seen.add(cur);
    const rec = cur as Record<string, unknown>;
    if (typeof rec.rng === 'object' && rec.rng !== null && !Array.isArray(rec.rng)) {
      delete (rec.rng as Record<string, unknown>).bias;
    }
    const pending = rec.pendingReaction;
    if (typeof pending !== 'object' || pending === null || Array.isArray(pending)) break;
    const resume = (pending as Record<string, unknown>).resume;
    if (typeof resume !== 'object' || resume === null || Array.isArray(resume)) break;
    cur = (resume as Record<string, unknown>).snapshot;
  }
}

/** Команда транзакционна: при отказе ни события, ни черновик наружу не выходят. */
export function applyCommand(
  state: GameState,
  cmd: Command,
  content: ContentBundle,
  map: CompiledMap,
  opts?: ApplyOptions,
): CommandResult {
  const s = cloneState(state);
  stripBias(s);
  const d: Draft = {
    s,
    content,
    map: mapView(map, s),
    out: [],
    ...(opts?.decideAiReaction ? { decideAiReaction: opts.decideAiReaction } : {}),
    ...(opts?.onRoundEnd ? { onRoundEnd: opts.onRoundEnd } : {}),
  };
  try {
    dispatch(d, cmd);
    if (!s.pendingReaction) {
      const ended = checkCombatEnd(d);
      if (!ended && s.combat && cmd.t !== 'setReactionPolicy' && cmd.t !== 'setLeader' && cmd.t !== 'setHouseRules') {
        const actorId = s.combat.turn.actorId;
        const cur = s.entities[actorId];
        if (!cur || cur.fled || cur.life.state !== 'alive') {
          if (turnEndRules(s, actorId, content, d.map, d.out, d.decideAiReaction) === 'continue') advanceTurn(d);
        }
      }
    }
    return { ok: true, state: s, events: d.out };
  } catch (err) {
    if (err instanceof Rejected) return { ok: false, reasons: err.reasons };
    throw err;
  }
}
