import { evaluateCondition } from '../conditions/evaluate';
import { type Draft, reject, scenarioOf } from '../context';
import { emit } from '../events/emit';
import { evaluateDc } from '../math/dc';
import { spend } from '../pipeline/economy';
import { runOp } from '../pipeline/resolve';
import { lineOfSightFn } from '../pipeline/targets';
import { checkBonus } from '../queries/save';
import type { Command } from '../types/commands';
import type { ContentBundle, DialogueDef, DialogueNode, DialogueOption } from '../types/content';
import type { GameEventBody, RollBreakdown } from '../types/events';
import type { DialogueState, GameState } from '../types/state';
import { canSpeak } from './echoFlow';
import { applyStoryEffects } from './storyEffects';

type DialogueOp = Extract<GameEventBody, { t: 'dialogue' }>['op'];
function event(d: Draft, dialogue: DialogueState, op: DialogueOp, payload?: unknown): void {
  const { dialogueId, nodeId } = dialogue;
  emit(d.s, d.out, { t: 'dialogue', op, dialogueId, nodeId, ...(payload !== undefined ? { payload } : {}) });
}
function visible(d: Draft, dialogue: DialogueState, option: DialogueOption): boolean {
  const { actor, npc } = dialogue;
  // As in the VM, evaluate the actual speaker, never a cached presence flag.
  const next = d.content.dialogues[dialogue.dialogueId]?.nodes[option.next];
  if (
    d.s.scenarioId?.startsWith('stage0-echo-') &&
    next?.kind === 'line' &&
    next.speaker.startsWith('teamA_') &&
    !canSpeak(d.s, next.speaker)
  )
    return false;
  const los = lineOfSightFn(d.s, d.map);
  return (
    !option.if ||
    evaluateCondition(
      option.if,
      {
        state: d.s,
        content: d.content,
        roles: { self: actor, ...(npc ? { target: npc } : {}) },
        ...(los ? { lineOfSight: los } : {}),
      },
      'fast',
    ).ok
  );
}
function success(roll: RollBreakdown): boolean {
  return roll.outcome === 'success' || roll.outcome === 'critSuccess';
}
/** Only group checks delegate. Prefer the speaker on ties, then stable party order. */
export function dialogueRoller(
  s: GameState,
  content: ContentBundle,
  actor: string,
  node: Extract<DialogueNode, { kind: 'check' }>,
) {
  if (node.who === 'leader') return s.party.leader;
  if (node.who !== 'bestParty') return actor;
  let best = actor;
  let highest = -Infinity;
  for (const id of new Set([actor, ...s.party.members])) {
    if (!canSpeak(s, id)) continue;
    const bonus = checkBonus(s, id, content, node.ability, node.skill);
    if (bonus > highest) {
      best = id;
      highest = bonus;
    }
  }
  return best;
}
function check(
  d: Draft,
  dialogue: DialogueState,
  node: Extract<DialogueNode, { kind: 'check' }>,
  rerolled: boolean,
): void {
  const { s, content, out, map } = d;
  const who =
    rerolled && dialogue.lastCheck ? dialogue.lastCheck.roll.who : dialogueRoller(s, content, dialogue.actor, node);
  const dc = evaluateDc(node.dc, {
    state: s,
    content,
    roles: { self: who, ...(dialogue.npc ? { target: dialogue.npc } : {}) },
  });
  runOp(
    s,
    { t: 'storyCheck', who, ability: node.ability, skill: node.skill, dc, thenDo: { rerolled } },
    content,
    map,
    [],
    out,
    undefined,
    d.decideAiReaction,
  );
}

/** Автоматически проходим служебные узлы effect. Цикл без ввода — ошибка данных. */
function enter(d: Draft, dialogue: DialogueState, next: string): void {
  const { s, content } = d;
  const def = content.dialogues[dialogue.dialogueId];
  if (!def) reject('unknownDialogue');
  const visited = new Set<string>();
  delete dialogue.lastCheck;
  while (s.dialogue === dialogue) {
    const node = def.nodes[next];
    if (!node || visited.has(next)) reject('unknownNode');
    visited.add(next);
    dialogue.nodeId = next;
    switch (node.kind) {
      case 'line':
        if (
          s.scenarioId?.startsWith('stage0-echo-') &&
          node.speaker.startsWith('teamA_') &&
          !canSpeak(s, node.speaker)
        ) {
          next = node.next;
          break;
        }
        event(d, dialogue, 'line', { speaker: node.speaker, text: node.text });
        return;
      case 'choice':
        event(d, dialogue, 'choices', {
          options: node.options.filter((o) => visible(d, dialogue, o)).map(({ id, text }) => ({ id, text })),
        });
        return;
      case 'check':
        check(d, dialogue, node, false);
        return;
      case 'effect':
        applyStoryEffects(d, dialogue.actor, node.effects);
        next = node.next;
        break;
      case 'end':
        event(d, dialogue, 'end');
        delete s.dialogue;
        s.mode = 'exploration';
        applyStoryEffects(d, dialogue.actor, node.effects ?? []);
        return;
    }
  }
}

/** Ищет первого не-партийного NPC-спикера в графе диалога (если диалог начинается с рассказчика). */
function findDialogueNpcPartner(d: Draft, def: DialogueDef): string | undefined {
  const { s } = d;
  const visited = new Set<string>();
  const queue: string[] = [def.start];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id || visited.has(id)) continue;
    visited.add(id);
    const node = def.nodes[id];
    if (!node) continue;
    if (
      'speaker' in node &&
      node.speaker &&
      node.speaker !== 'narrator' &&
      !s.party.members.includes(node.speaker) &&
      s.entities[node.speaker]
    ) {
      return node.speaker;
    }
    if (node.kind === 'line' || node.kind === 'effect') queue.push(node.next);
    else if (node.kind === 'choice') {
      for (const opt of node.options) queue.push(opt.next);
    } else if (node.kind === 'check') {
      queue.push(node.onSuccess, node.onFail);
    }
  }
  return undefined;
}

export function startDialogue(d: Draft, dialogueId: string, actor: string, npc?: string): void {
  const { s, content } = d;
  if (s.mode !== 'exploration') reject('busy');
  const def = content.dialogues[dialogueId];
  if (!def) reject('unknownDialogue');
  const first = def.nodes[def.start];
  const speaker = first && 'speaker' in first ? first.speaker : undefined;
  const partner =
    npc ??
    (speaker && s.entities[speaker] ? speaker : speaker === 'narrator' ? findDialogueNpcPartner(d, def) : undefined);
  s.mode = 'dialogue';
  s.dialogue = { dialogueId, actor, nodeId: def.start, ...(partner ? { npc: partner } : {}) };
  delete s.paths;
  event(d, s.dialogue, 'start');
  enter(d, s.dialogue, def.start);
}

export function triggerZone(d: Draft, zone: string, actor: string): void {
  const trigger = scenarioOf(d)?.zoneTriggers?.find((t) => t.zone === zone);
  if (!trigger) reject('cannotInteract');
  const key = `zone:${zone}`;
  if (trigger.once && d.s.flags[key]) reject('alreadyTriggered');
  if (trigger.once) applyStoryEffects(d, actor, [{ e: 'setFlag', flag: key, value: true }]);
  applyStoryEffects(d, actor, trigger.effects ?? []);
  if (d.s.mode === 'exploration') startDialogue(d, trigger.dialogue, actor);
}

export function dialogueCommand(
  d: Draft,
  cmd: Extract<Command, { t: 'dialogueChoose' | 'dialogueContinue' | 'useInspiration' }>,
): void {
  const { s, content, out } = d;
  const dlg = s.dialogue;
  if (!dlg) reject('notInDialogue');
  const node = content.dialogues[dlg.dialogueId]?.nodes[dlg.nodeId];
  if (!node) reject('unknownNode');
  const result = dlg.lastCheck;
  if (cmd.t === 'dialogueChoose') {
    const option = node.kind === 'choice' && node.options.find((o) => o.id === cmd.optionId);
    if (!option || !visible(d, dlg, option)) reject('noOption');
    enter(d, dlg, option.next);
    return;
  }
  if (cmd.t === 'useInspiration') {
    if (node.kind !== 'check' || !result || result.nodeId !== dlg.nodeId) reject('noRollToReroll');
    if (result.rerolled) reject('alreadyRerolled');
    if (success(result.roll)) reject('alreadySucceeded');
    const who = result.roll.who;
    if (!s.entities[who]?.resources.heroicInspiration?.current) reject('noInspiration');
    spend(s, who, 'heroicInspiration', 1, undefined, out);
    check(d, dlg, node, true);
    return;
  }
  if (node.kind === 'line') enter(d, dlg, node.next);
  else if (node.kind === 'check' && result) enter(d, dlg, success(result.roll) ? node.onSuccess : node.onFail);
  else reject('nothingToContinue');
}
