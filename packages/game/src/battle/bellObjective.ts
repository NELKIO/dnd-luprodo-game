import {
  activeStatusIds,
  type CompiledMap,
  type ContentBundle,
  type GameState,
  groundHeightAt,
  isBanished,
} from '@luprodo/rules';
import { matchSide } from '../control';
import type { BattleConfig } from './config';

export function bellFlags(objective: NonNullable<BattleConfig['objective']>, map: CompiledMap): GameState['flags'] {
  const { x, z } = objective.center ?? { x: 22, z: 17 };
  return {
    'bell.active': true,
    'bell.scoreAlpha': 0,
    'bell.scoreBeta': 0,
    'bell.target': objective.targetScore ?? 3,
    'bell.maxRounds': objective.maxRounds ?? 5,
    'bell.lastScoredRound': 0,
    'bell.centerX': x,
    'bell.centerY': groundHeightAt(map, x, z),
    'bell.centerZ': z,
    'bell.radius': objective.radius ?? 3,
    'bell.controller': 'empty',
  };
}

// The scenario roster, unlike current initiative, never grows when a creature joins mid-match.
function occupancy(state: GameState, content: ContentBundle) {
  const { flags } = state;
  const scenario = content.scenarios[state.scenarioId ?? ''];
  const roster = scenario ? [...scenario.party, ...scenario.npcs].map((s) => s.spawnId) : [];
  let alpha = false;
  let beta = false;
  let hidden = false;
  for (const id of roster) {
    const c = state.entities[id];
    if (!c || c.summon || c.fled || c.life.state !== 'alive' || isBanished(state, c, content)) continue;
    const statuses = activeStatusIds(c, content, state);
    if (statuses.has('incapacitated')) continue;
    const faction = matchSide(c).faction;
    if (faction !== 'party' && faction !== 'hostile') continue;
    // Do not turn the public ring into a detector when an unseen combatant crosses its edge.
    hidden ||= statuses.has('invisible') || statuses.has('hidden');
    if (
      Math.abs(c.pos.y - Number(flags['bell.centerY'] ?? 0)) > 0.6 ||
      Math.hypot(c.pos.x - Number(flags['bell.centerX']), c.pos.z - Number(flags['bell.centerZ'])) >
        Number(flags['bell.radius']) + 1e-6
    )
      continue;
    if (faction === 'party') alpha = true;
    else beta = true;
  }
  const control = alpha && beta ? 'contested' : alpha ? 'alpha' : beta ? 'beta' : 'empty';
  return { control, controller: hidden ? 'hidden' : control };
}

export function bellController(state: GameState, content: ContentBundle) {
  return occupancy(state, content).controller;
}

/** Pure round reduction. No event or RNG work: the transport owns combat cleanup and publication. */
export function evaluateBellAtRoundEnd(state: GameState, content: ContentBundle): GameState {
  const round = state.combat?.round;
  const f = state.flags;
  if (
    !round ||
    !f['bell.active'] ||
    state.pendingReaction ||
    f['scene.outcome'] ||
    Number(f['bell.lastScoredRound']) >= round
  )
    return state;
  const { control, controller } = occupancy(state, content);
  const alpha = Number(f['bell.scoreAlpha']) + Number(control === 'alpha');
  const beta = Number(f['bell.scoreBeta']) + Number(control === 'beta');
  const max = Number(f['bell.maxRounds']);
  const flags = {
    ...f,
    'bell.lastScoredRound': round,
    'bell.controller': controller,
    'bell.scoreAlpha': alpha,
    'bell.scoreBeta': beta,
  };
  if (Math.max(alpha, beta) >= Number(f['bell.target']) || (round >= max && alpha !== beta) || round > max) {
    return {
      ...state,
      flags: { ...flags, 'scene.outcome': alpha === beta ? 'draw' : alpha > beta ? 'victory' : 'betaVictory' },
    };
  }
  return { ...state, flags };
}
