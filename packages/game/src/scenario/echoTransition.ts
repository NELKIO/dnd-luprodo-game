import { type ContentBundle, compileMap, createInitialState, type GameState } from '@luprodo/rules';

export const ECHO_EPISODES = ['stage0-echo-archive', 'stage0-echo-orrery', 'stage0-echo-forge'] as const;
export type EchoEpisode = (typeof ECHO_EPISODES)[number];
export function isEchoEpisode(id?: string): id is EchoEpisode {
  return ECHO_EPISODES.some((x) => x === id);
}
const memories = [
  'savedLedger',
  'savedLens',
  'decoded',
  ...['riya', 'leon', 'selena'].flatMap((id) => [`heldLine.${id}`, `heard.${id}`]),
].map((id) => `w3.${id}`);
export function nextEchoEpisode(s: Readonly<GameState>): EchoEpisode | undefined {
  if (
    s.mode !== 'ended' ||
    s.flags['scene.outcome'] !== 'victory' ||
    s.pendingReaction ||
    s.combat ||
    s.dialogue ||
    s.flags['w3.afterVictory'] ||
    s.flags['w3.campReady']
  )
    return;
  const ledger = s.flags['w3.savedLedger'] === true,
    lens = s.flags['w3.savedLens'] === true;
  if (ledger && lens) return;
  if (
    s.scenarioId === ECHO_EPISODES[0] &&
    s.mapId === 'floodedArchive' &&
    s.flags['w3.campClosed.archive'] === true &&
    (ledger || lens)
  )
    return ECHO_EPISODES[1];
  if (s.scenarioId === ECHO_EPISODES[1] && s.mapId === 'skyOrrery' && s.flags['w3.relayRead'] === true)
    return ECHO_EPISODES[2];
}

/** A new date, not a level-up or a cross-map session.load. Never touch the checkpoint cache. */
export function echoTransition(s: Readonly<GameState>, content: ContentBundle, to = nextEchoEpisode(s)): GameState {
  if (!to || to !== nextEchoEpisode(s)) throw new Error('game.invalidEchoTransition');
  const scenario = content.scenarios[to];
  const map = scenario && content.maps[scenario.mapId];
  if (!scenario || !map) throw new Error('game.unknownScenario');
  const state = createInitialState({
    content,
    map: compileMap(map),
    scenario,
    seed: `${s.rng.seed}:${to}`,
    houseRules: s.houseRules,
  });
  for (const key of memories) if (s.flags[key] === true) state.flags[key] = true;
  return state;
}
