import type { CompiledMap, ContentBundle, GameEvent, GameState, Warning } from '@luprodo/rules';
import { previewWarning } from '@luprodo/rules';
import { canSpeak } from '@luprodo/rules/src/story/echoFlow';

export { canSpeak };

import { isEchoEpisode } from '../scenario/echoTransition';
import type { UiText } from '../types';

export interface BanterCue {
  id: string;
  speaker: string;
  replyBy?: string;
  line: UiText;
  reply?: UiText;
  anchorSeq: number;
  priority: number;
}
interface Mark {
  warning: Warning;
  threatened: string[];
  moved: string[];
}
export interface BanterMemory {
  last?: { round: number; ms: number };
  shown: Record<string, number>;
  marks: Record<string, Mark>;
}
export const emptyBanter = (): BanterMemory => ({ shown: {}, marks: {} });
export interface BanterInput {
  state: Readonly<GameState>;
  events: readonly GameEvent[];
  content: ContentBundle;
  map: CompiledMap;
  now: number;
  blocked?: boolean;
}
const friends: Record<string, string> = { teamA_2: 'riya', teamA_3: 'leon', teamA_4: 'selena' };
const riya = 'teamA_2',
  leon = 'teamA_3',
  selena = 'teamA_4';
export function bondTier(s: Readonly<GameState>, speaker: string) {
  const id = friends[speaker];
  if (!id) return 0;
  return Number(s.flags[`w3.heldLine.${id}`] === true) + Number(s.flags[`w3.heard.${id}`] === true);
}
const text = (name: string) => ({ key: `ui.echo.${name}` });
export function banterBlocked(s: Readonly<GameState>, events: readonly GameEvent[]) {
  return (
    !isEchoEpisode(s.scenarioId) ||
    s.mode !== 'combat' ||
    !s.combat ||
    !!s.pendingReaction ||
    !!s.dialogue ||
    events.some(
      (e) =>
        e.t === 'reactionPrompt' ||
        e.t === 'reactionUsed' ||
        e.t === 'dialogue' ||
        e.t === 'combatEnded' ||
        (e.t === 'life' && e.state === 'dead'),
    )
  );
}

/** A decision on a single presented packet; no deferred jokes, wall clock reads or game RNG. */
export function selectBanterCue(input: BanterInput, memory: BanterMemory = emptyBanter()): BanterCue | undefined {
  const { state: s, content, map, events, now, blocked } = input;
  const b = s.combat;
  if (!b || blocked || banterBlocked(s, events)) return;
  if (memory.last && (now - memory.last.ms < 12000 || b.round - memory.last.round < 2)) return;
  const cue = (
    e: GameEvent,
    trigger: string,
    priority: number,
    speaker: string,
    lines: string[],
    replyBy?: string,
    reply?: string,
  ): BanterCue | undefined => {
    if (!canSpeak(s, speaker) || !friends[speaker] || (replyBy && !canSpeak(s, replyBy))) return;
    const id = [s.scenarioId, b.encounterId, trigger, speaker, bondTier(s, speaker)].join(':');
    const count = memory.shown[id] ?? 0;
    const line = lines[count];
    if (!line) return;
    return {
      id,
      speaker,
      line: text(line),
      anchorSeq: e.seq,
      priority,
      ...(replyBy && reply ? { replyBy, reply: text(reply) } : {}),
    };
  };
  const candidates: BanterCue[] = [];
  const add = (c?: BanterCue) => {
    if (c) candidates.push(c);
  };
  const resolved = events.filter((e) => e.t === 'fieldResolved');
  const empty =
    resolved.length > 0 &&
    resolved.every((e) => {
      const mark = memory.marks[e.id];
      return (
        !!mark &&
        mark.warning.action === e.action &&
        mark.warning.kind === e.kind &&
        mark.warning.at.x === e.at.x &&
        mark.warning.at.y === e.at.y &&
        mark.warning.at.z === e.at.z &&
        mark.warning.dueRound === b.round &&
        previewWarning(s, content, map, mark.warning).targets.length === 0
      );
    }) &&
    !events.some((e) => e.t === 'damage');
  for (const [i, e] of events.entries()) {
    if (e.t === 'life' && e.state === 'alive') {
      const heal = events
        .slice(0, i)
        .findLast((x) => (x.t === 'healed' && x.target === e.who) || (x.t === 'life' && x.who === e.who));
      if (
        heal?.t !== 'healed' ||
        heal.amount <= 0 ||
        heal.source === e.who ||
        (heal.source !== undefined && !s.party.members.includes(heal.source))
      )
        continue;
      if (e.who === riya && heal.source === leon) add(cue(e, 'sleeve', 3, riya, ['sleeve'], leon, 'hand'));
      add(cue(e, 'revived', 1, e.who, ['back', 'count']));
    }
    if (e.t === 'fieldResolved' && e.kind === 'lair' && empty) {
      const mark = memory.marks[e.id];
      if (mark?.threatened.some((id) => mark.moved.includes(id) && canSpeak(s, id)))
        add(cue(e, 'clear', 2, selena, ['clear'], riya, 'math'));
    }
    if (e.t === 'fieldCancelled' && e.reason === 'quench' && s.flags['w3.heard.riya'] === true) {
      const mark = memory.marks[e.id];
      const device = content.maps[s.mapId]?.field?.devices.find(
        (d) => d.kind === 'quench' && d.anchor === mark?.warning.anchor,
      );
      if (device && events.some((x) => x.t === 'prop' && x.prop === device.prop && x.change.active))
        add(cue(e, 'cool', 2, riya, ['cool'], selena, 'reply'));
    }
  }
  return candidates.sort((a, b) => b.priority - a.priority)[0];
}

/** Kept by the overlay, scoped to a session/generation. Lost history is not proof of an escape. */
export function createBanterTracker() {
  let memory = emptyBanter();
  let encounter: string | undefined;
  return {
    reset() {
      memory = emptyBanter();
    },
    observe(input: BanterInput) {
      const { events, state: s, now, content, map } = input;
      if (!s.combat || encounter !== s.combat.encounterId || events.some((e) => e.t === 'combatStarted')) {
        encounter = s.combat?.encounterId;
        memory.marks = {};
        if (memory.last) memory.last = { round: -1, ms: memory.last.ms };
      }
      for (const e of events) {
        if (e.t === 'fieldWarning')
          memory.marks[e.warning.id] = {
            warning: e.warning,
            threatened: previewWarning(s, content, map, e.warning).targets.filter((id) => s.party.members.includes(id)),
            moved: [],
          };
        if (e.t === 'moved')
          for (const mark of Object.values(memory.marks))
            if (mark.threatened.includes(e.actor) && !mark.moved.includes(e.actor)) mark.moved.push(e.actor);
      }
      const cue = selectBanterCue(input, memory);
      for (const e of events) if (e.t === 'fieldResolved' || e.t === 'fieldCancelled') delete memory.marks[e.id];
      if (cue && s.combat) {
        memory.last = { round: s.combat.round, ms: now };
        memory.shown[cue.id] = (memory.shown[cue.id] ?? 0) + 1;
      }
      return cue;
    },
  };
}
