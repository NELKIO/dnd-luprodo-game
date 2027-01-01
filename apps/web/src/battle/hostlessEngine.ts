import {
  applySessionCommand,
  type BattleConfig,
  buildBattleScenario,
  type CombatantSlot,
  multiplayerChecksum,
  ownsCommand,
  type RoomLobbyState,
  type RoomMember,
  sanitizeCharacterName,
  stateHash,
  type TeamSide,
  validateBattleConfig,
  validateBattlePlacement,
  validCommand,
} from '@luprodo/game';
import type { Command, CompiledMap, GameEvent, GameState } from '@luprodo/rules';
import type { AuthorityEngine } from 'hostless';
import { appContent } from '../content';
import { parseChalkPacket } from './chalkMarks';
import { applyBattleMode, arenaCaps, createInitialBattleConfig, nextSlotId, resolveArenas } from './lobbyModel';

const MAX_MATCH_HISTORY = 240;

export interface OnlineRoomDoc {
  lobby: RoomLobbyState;
  offline: string[];
  matchId: number;
  match?: {
    state: GameState;
    step: number;
    lastBatch: GameEvent[];
    history?: GameEvent[];
    /** Hostless can reuse a released seat, but the live actors still belong to its original occupant. */
    released?: string[];
  };
}

export type OnlineRoomAction =
  | { t: 'updateConfig'; config: BattleConfig }
  | { t: 'setReady'; ready: boolean }
  | { t: 'setTeam'; team: TeamSide }
  | { t: 'submitSlot'; team: TeamSide; slot: CombatantSlot }
  | { t: 'removeOwnSlot'; slotId: string }
  | { t: 'presence'; offline: string[] }
  | { t: 'startMatch' | 'lobby' }
  | { t: 'rematch'; seed: string }
  | { t: 'command' | 'aiStep' | 'skip'; matchId: number; step: number; cmd: Command };

export const playerFor = (seat: number) => `seat:${seat}`;
/** Ephemeral channel only. Never accept this as a journalled OnlineRoomAction. */
export function chalkPlayer(doc: OnlineRoomDoc, seat: number) {
  const { config, members, status } = doc.lobby;
  const playerId = playerFor(seat);
  if (
    config.mode !== 'coop' ||
    status !== 'playing' ||
    doc.offline.includes(playerId) ||
    !config.alpha.some((s) => s.controller === playerId)
  )
    return;
  return members.find((m) => m.playerId === playerId && m.team === 'alpha');
}

export function validateChalk(doc: OnlineRoomDoc, seat: number, raw: unknown, map: CompiledMap) {
  const player = chalkPlayer(doc, seat);
  const round = doc.match?.state.combat?.round;
  if (!player || !round) return;
  const packet = parseChalkPacket(raw, doc.matchId, round, map);
  if (packet) return { packet, player };
}

export function activeOwner(state: GameState) {
  const id = state.pendingReaction?.who ?? state.combat?.turn.actorId;
  return id && state.entities[id]?.controller;
}

/** Local P1/P2 are not network identities. Preserve explicit assignments. */
export function assignControllers(config: BattleConfig, members: RoomMember[]): BattleConfig {
  function side(team: TeamSide) {
    const players = members.filter((m) => config.mode === 'coop' || m.team === team);
    return config[team].map((slot, i) => {
      if (config.mode === 'coop' && team === 'beta') return { ...slot, controller: 'ai' };
      if (slot.controller !== 'p1' && slot.controller !== 'p2') return slot;
      return { ...slot, controller: players[i % players.length]?.playerId ?? 'ai' };
    });
  }
  return { ...config, alpha: side('alpha'), beta: side('beta') };
}

export function controlsSlot(config: BattleConfig, playerId: string) {
  return config.alpha.some((s) => s.controller === playerId) || config.beta.some((s) => s.controller === playerId);
}

/** Starts and rematches require a present, ready participant for every seat, not just an owner for every slot. */
export function canLaunch({ config, members }: RoomLobbyState, offline: readonly string[]) {
  return (
    offline.length === 0 &&
    members.length > 0 &&
    config.alpha.length > 0 &&
    config.beta.length > 0 &&
    members.every((m) => m.ready && controlsSlot(config, m.playerId)) &&
    [...config.alpha, ...config.beta].every(
      (s) => s.controller === 'ai' || members.some((m) => m.playerId === s.controller),
    )
  );
}

export function canStart(lobby: RoomLobbyState, offline: readonly string[] = []) {
  return lobby.status === 'lobby' && canLaunch(lobby, offline);
}

export function matchOffline(offline: string[], released: string[] = []) {
  return [...new Set([...offline, ...released])].sort();
}

function withoutReleased({ match, offline }: OnlineRoomDoc) {
  const released = match?.released;
  return released ? offline.filter((id) => !released.includes(id)) : offline;
}

const unready = (m: RoomMember) => ({ ...m, ready: false });
function releaseSlots(config: BattleConfig, id: string) {
  const clear = (s: CombatantSlot) => (s.controller === id ? { ...s, controller: 'ai' } : s);
  return { ...config, alpha: config.alpha.map(clear), beta: config.beta.map(clear) };
}

function claim(config: BattleConfig, { team, playerId }: RoomMember): BattleConfig {
  if (config.mode === 'pvp' && team === 'beta' && config.beta.every((s) => s.controller === 'ai')) {
    return { ...config, beta: config.beta.map((s) => ({ ...s, controller: playerId })) };
  }
  const free = config[team].find((s) => s.controller === 'ai');
  // In co-op share the starter pair even when the host picked the mode before inviting.
  const slot =
    free ??
    (config.mode === 'coop' &&
    config.alpha.length > 1 &&
    config.alpha.filter((s) => s.controller === playerFor(0)).length > 1
      ? config.alpha.findLast((s) => s.controller === playerFor(0))
      : undefined);
  return { ...config, [team]: config[team].map((s) => (s === slot ? { ...s, controller: playerId } : s)) };
}

function configure(doc: OnlineRoomDoc, config: BattleConfig, members = doc.lobby.members): OnlineRoomDoc | null {
  const content = appContent();
  const arena = resolveArenas(content).find((a) => a.id === config.arenaId);
  const caps = arenaCaps(arena);
  if (
    !arena ||
    config.localPlayerId !== undefined ||
    config.objective !== undefined ||
    !['pvp', 'coop'].includes(config.mode) ||
    config.alpha.length > caps.alpha ||
    config.beta.length > caps.beta
  )
    return null;
  // validateBattleConfig includes validateCharacterDraft. Empty teams are OK while editing, never at launch.
  if (
    validateBattleConfig(config, content).errors.some((e) => e.code !== 'empty' || !['alpha', 'beta'].includes(e.field))
  )
    return null;
  if (
    [...config.alpha, ...config.beta].some(
      (s) =>
        s.controller !== 'ai' &&
        (!members.some((m) => m.playerId === s.controller) || (config.mode === 'coop' && s.team === 'beta')),
    )
  )
    return null;
  return { ...doc, lobby: { ...doc.lobby, config, members: members.map(unready) } };
}

/** Only JSON belongs in the journal. Compiled navigation, content and custom templates are derived locally. */
export function roomEngine(roomId: string): AuthorityEngine<OnlineRoomDoc, OnlineRoomAction> {
  let cache: { key: string; scenario: ReturnType<typeof buildBattleScenario> } | undefined;
  function scenarioFor(config: BattleConfig) {
    const key = JSON.stringify(config);
    if (cache?.key !== key) cache = { key, scenario: buildBattleScenario(config) };
    return cache.scenario;
  }
  return {
    init() {
      const config = applyBattleMode({ ...createInitialBattleConfig(appContent()), seed: 'academy-1024' }, 'pvp');
      // A playable hero duel out of the box, rather than a guest piloting one low-level bandit.
      config.beta = config.alpha.map((s, i) => ({ ...s, slotId: `beta_${i + 1}`, team: 'beta', controller: 'ai' }));
      return { lobby: { roomId, hostId: playerFor(0), members: [], status: 'lobby', config }, offline: [], matchId: 0 };
    },
    join(doc, seat, meta) {
      const { lobby } = doc;
      const playerId = playerFor(seat);
      if (lobby.members.some((m) => m.playerId === playerId)) return doc;
      const team = seat === 0 || lobby.config.mode === 'coop' ? 'alpha' : 'beta';
      const name = (typeof meta.name === 'string' ? sanitizeCharacterName(meta.name) : '') || 'Player';
      const display = lobby.members.some((m) => m.name === name) ? `${name} #${seat + 1}` : name;
      const member: RoomMember = { playerId, team, name: display, ready: false };
      const members = [...lobby.members, member];
      if (lobby.status !== 'lobby') return { ...doc, lobby: { ...lobby, members } };
      const config = seat === 0 ? assignControllers(lobby.config, members) : claim(lobby.config, member);
      return { ...doc, lobby: { ...lobby, members: members.map(unready), config } };
    },
    leave(doc, seat) {
      const id = playerFor(seat);
      const { lobby, match } = doc;
      const nextMatch =
        match && lobby.status === 'playing' && controlsSlot(lobby.config, id)
          ? { ...match, released: [...(match.released ?? []), id] }
          : match;
      return {
        ...doc,
        offline: matchOffline(
          doc.offline.filter((p) => p !== id),
          nextMatch?.released,
        ),
        match: nextMatch,
        lobby: {
          ...lobby,
          members: lobby.members.filter((p) => p.playerId !== id).map(unready),
          config: releaseSlots(lobby.config, id),
        },
      };
    },
    validateAction(a) {
      if (typeof a !== 'object' || a === null || Array.isArray(a) || !('t' in a) || typeof a.t !== 'string')
        return false;
      try {
        return a.t !== 'chalkMark' && JSON.stringify(a).length <= 128000;
      } catch {
        return false;
      }
    },
    apply(doc, seat, action) {
      const { lobby, match } = doc;
      const { config, members } = lobby;
      const player = members.find((m) => m.playerId === playerFor(seat));
      if (!player) return null;
      const host = seat === 0;
      if (action.t === 'presence') {
        if (!host || !Array.isArray(action.offline) || !action.offline.every((x) => typeof x === 'string')) return null;
        return { ...doc, offline: matchOffline(action.offline, match?.released) };
      }
      if (action.t === 'lobby') {
        if (!host || !match) return null;
        return {
          matchId: doc.matchId,
          offline: withoutReleased(doc),
          lobby: { ...lobby, status: 'lobby', members: members.map(unready) },
        };
      }
      if (action.t === 'startMatch' || action.t === 'rematch') {
        if (!host || !canLaunch(lobby, doc.offline)) return null;
        if (action.t === 'startMatch' ? lobby.status !== 'lobby' : !match) return null;
        if (
          action.t === 'rematch' &&
          (typeof action.seed !== 'string' || action.seed.trim().length === 0 || action.seed.length > 256)
        )
          return null;
        const next = action.t === 'rematch' ? { ...config, seed: action.seed } : config;
        // Recheck the journalled snapshot, including field overrides, after reconnect/rematch.
        if (!validateBattlePlacement(next).ok) return null;
        const { state, events } = scenarioFor(next);
        const initialEvents = structuredClone(events);
        return {
          ...doc,
          lobby: { ...lobby, config: next, status: 'playing' },
          matchId: doc.matchId + 1,
          match: {
            state: structuredClone(state),
            step: 0,
            lastBatch: initialEvents,
            history: initialEvents.slice(-MAX_MATCH_HISTORY),
          },
        };
      }
      if (action.t === 'command' || action.t === 'aiStep' || action.t === 'skip') {
        if (lobby.status !== 'playing' || !match || action.matchId !== doc.matchId || action.step !== match.step)
          return null;
        const { state } = match;
        const { cmd } = action;
        const { content, map } = scenarioFor(config);
        if (!validCommand(cmd, content)) return null;
        const owner = activeOwner(state);
        if (action.t === 'command') {
          if (match.released?.includes(player.playerId) || !ownsCommand(state, cmd, player.playerId)) return null;
        } else if (action.t === 'aiStep') {
          if (!host || owner !== 'ai') return null;
        } else if (
          !host ||
          !owner ||
          !doc.offline.includes(owner) ||
          !ownsCommand(state, cmd, owner) ||
          !(cmd.t === 'endTurn' || (cmd.t === 'reaction' && !cmd.accept))
        )
          return null;
        const result = applySessionCommand(state, cmd, content, map);
        if (!result.ok) return null;
        const prevHistory = match.history ?? match.lastBatch;
        const playing = result.state.mode === 'combat';
        return {
          ...doc,
          offline: playing ? doc.offline : withoutReleased(doc),
          lobby: { ...lobby, status: playing ? 'playing' : 'ended' },
          match: {
            released: playing ? match.released : undefined,
            state: result.state,
            step: match.step + 1,
            lastBatch: result.events,
            history: [...prevHistory, ...result.events].slice(-MAX_MATCH_HISTORY),
          },
        };
      }
      if (lobby.status !== 'lobby') return null;
      const { team, playerId } = player;
      switch (action.t) {
        case 'setReady':
          if (typeof action.ready !== 'boolean') return null;
          if (action.ready && (!controlsSlot(config, playerId) || doc.offline.includes(playerId))) return null;
          return {
            ...doc,
            lobby: { ...lobby, members: members.map((m) => (m === player ? { ...m, ready: action.ready } : m)) },
          };
        case 'updateConfig': {
          if (!host) return null;
          const next = action.config;
          if (!Array.isArray(next?.alpha) || !Array.isArray(next.beta)) return null;
          return configure(
            doc,
            next,
            members.map((m) => ({
              ...m,
              team:
                next.mode === 'coop'
                  ? 'alpha'
                  : next.beta.some((s) => s.controller === m.playerId)
                    ? 'beta'
                    : next.alpha.some((s) => s.controller === m.playerId)
                      ? 'alpha'
                      : m.team,
            })),
          );
        }
        case 'setTeam': {
          if (config.mode !== 'pvp' || !['alpha', 'beta'].includes(action.team) || team === action.team) return null;
          const moved = { ...player, team: action.team };
          return configure(
            doc,
            claim(releaseSlots(config, playerId), moved),
            members.map((m) => (m === player ? moved : m)),
          );
        }
        case 'submitSlot': {
          const slot = action.slot;
          const content = appContent();
          if (
            team !== action.team ||
            slot?.team !== team ||
            !slot.source ||
            JSON.stringify(slot).length > 12000 ||
            (slot.source.kind === 'template' &&
              (slot.source.templateId === 'spiritualWeaponToken' ||
                !Object.hasOwn(content.creatures, slot.source.templateId) ||
                content.creatures[slot.source.templateId]?.tags?.includes('summon') ||
                (!host && content.creatures[slot.source.templateId]?.kind !== 'character')))
          )
            return null;
          return configure(doc, {
            ...config,
            [team]: [...config[team], { ...slot, slotId: nextSlotId(config, team), controller: playerId }],
          });
        }
        case 'removeOwnSlot': {
          const slot = config[team].find((s) => s.slotId === action.slotId);
          if (slot?.controller !== playerId) return null;
          return configure(doc, { ...config, [team]: config[team].filter((s) => s !== slot) });
        }
        default:
          return null;
      }
    },
    hash({ lobby, offline, matchId, match }) {
      // Heartbeats must not broadcast the roster (including custom drafts).
      const text = JSON.stringify([lobby, offline, matchId, match?.step, match?.lastBatch, ...(match?.released ?? [])]);
      return `${multiplayerChecksum(text)}:${match ? stateHash(match.state) : '-'}`;
    },
  };
}
