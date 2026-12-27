import type { GameEvent, GameState, Vec3 } from '@luprodo/rules';
import { controllable } from '../control';
import type { TurnLineSummary } from '../types';

export interface TurnForkCheckpoint {
  state: GameState;
  eventsLength: number;
  startActor: string;
  round: number;
  startSeq: number;
  initialPartyHp: number;
  initialSlots: number[];
}

function resources(s: GameState, members: string[]) {
  const slots: number[] = [];
  let hp = 0;
  for (const id of members) {
    const c = s.entities[id];
    if (!c) continue;
    hp += c.hp.current;
    c.resources.spellSlot?.byLevel?.forEach((n, i) => {
      slots[i] = (slots[i] ?? 0) + n;
    });
  }
  return { hp, slots };
}

function checkpoint(s: GameState, eventsLength: number): TurnForkCheckpoint {
  if (!s.combat) throw new Error('game.notInCombat');
  const { hp, slots } = resources(s, s.party.members);
  return {
    state: structuredClone(s),
    eventsLength,
    startActor: s.combat.turn.actorId,
    round: s.combat.round,
    startSeq: s.seq,
    initialPartyHp: hp,
    initialSlots: slots,
  };
}

export function summarizeTurn(cp: TurnForkCheckpoint, s: GameState, history: readonly GameEvent[]): TurnLineSummary {
  const { startActor, initialPartyHp, initialSlots } = cp;
  const { hp, slots } = resources(s, cp.state.party.members);
  const before = cp.state.entities[startActor]?.concentration;
  const actor = s.entities[startActor];
  const heroPath: Vec3[] = [];
  let lost = false;
  const spent: number[] = [];
  for (const e of history.slice(cp.eventsLength)) {
    if (e.t === 'concentration' && e.who === startActor && e.op === 'end') lost = true;
    if (
      e.t === 'resource' &&
      e.res === 'spellSlot' &&
      e.level &&
      e.delta < 0 &&
      cp.state.party.members.includes(e.who)
    ) {
      spent[e.level - 1] = (spent[e.level - 1] ?? 0) - e.delta;
    }
    if (e.t !== 'moved' || e.actor !== startActor) continue;
    for (const p of e.path) {
      const prev = heroPath.at(-1);
      if (!prev || p.x !== prev.x || p.y !== prev.y || p.z !== prev.z) heroPath.push({ ...p });
    }
  }
  const outcome = s.flags['scene.outcome'];
  return {
    hpLost: Math.max(0, initialPartyHp - hp),
    partyHp: hp,
    slotsSpent: Array.from({ length: Math.max(initialSlots.length, spent.length) }, (_, i) =>
      Math.max(spent[i] ?? 0, (initialSlots[i] ?? 0) - (slots[i] ?? 0)),
    ),
    concentration: before
      ? lost || actor?.concentration?.actionId !== before.actionId
        ? 'lost'
        : 'kept'
      : actor?.concentration
        ? 'started'
        : 'none',
    ...(actor ? { position: { ...actor.pos } } : {}),
    heroPath,
    outcome:
      s.mode !== 'ended'
        ? 'nextRound'
        : outcome === 'victory' || outcome === 'draw' || outcome === 'fled'
          ? outcome
          : 'defeat',
  };
}

export interface ForkLine {
  checkpoint: TurnForkCheckpoint;
  summary: TurnLineSummary;
}

/** A bounded journal cursor: one completed round and the next open one, never an event-log copy per turn. */
export function createTurnFork(player?: string, original?: ForkLine) {
  let open = original?.checkpoint;
  let completed: ForkLine | undefined;
  let comparison: { before: TurnLineSummary; after: TurnLineSummary } | undefined;
  let visible = true;
  let closed = false;
  return {
    observe(s: GameState, history: readonly GameEvent[]) {
      if (closed || s.pendingReaction || comparison) return;
      const turn = s.mode === 'combat' && s.combat;
      const stable =
        turn &&
        controllable(s.entities[turn.turn.actorId], player, s) &&
        s.entities[turn.turn.actorId]?.life.state === 'alive';
      if (open && (s.mode === 'ended' || (stable && turn && turn.round > open.round))) {
        const summary = summarizeTurn(open, s, history);
        if (original) comparison = { before: original.summary, after: summary };
        else completed = { checkpoint: open, summary };
        open = undefined;
      }
      if (!original && !open && stable) open = checkpoint(s, history.length);
    },
    get completed() {
      return completed;
    },
    get comparison() {
      return comparison;
    },
    get ghostVisible() {
      return original && !comparison && original.summary.heroPath.length > 1 ? visible : undefined;
    },
    get path() {
      return this.ghostVisible ? original?.summary.heroPath : undefined;
    },
    toggleGhost() {
      visible = !visible;
    },
    clear() {
      closed = true;
      original = undefined;
      open = completed = comparison = undefined;
    },
  };
}
