/**
 * Единственное место, где хаб создаёт игровую сессию (`createSession` на реальном ядре `@luprodo/rules`,
 * контенте `STAGE0_PACKS` и модульном тактическом ИИ, либо `createBattleSession` для симулятора битв).
 */
import {
  type BattleConfig,
  type CheckpointId,
  createBattleSession,
  createSession,
  echoTransition,
  type GameSession,
  isEchoEpisode,
  type Transport,
} from '@luprodo/game';
import type { Command, GameState, HouseRules, MapDef } from '@luprodo/rules';
import { AUTOSAVE_SLOT, type SaveStorage, saveGame } from './saves';
import { defaultPresetForScenario } from './url';

export interface HubGame {
  session: GameSession;
  /** Записанные шаги контрольной точки (для `__luprodo.playScript`); `null` — записи нет. */
  script(cp: CheckpointId): readonly { cmd: Command }[] | null;
  /** Учитывает ли сессия `seed` из URL. Живая сессия A7 — да. */
  readonly seeded: boolean;
}

export interface GameOptions {
  cp: CheckpointId;
  scenarioId?: string;
  seed?: string;
  houseRules?: HouseRules;
  saveState?: GameState;
  autoAi?: boolean;
  battleConfig?: BattleConfig;
  customMap?: MapDef;
  transport?: Transport;
}

export function createGameSession(opts: GameOptions): HubGame {
  if (opts.battleConfig) {
    const session = createBattleSession(opts.battleConfig, {
      customMap: opts.customMap,
      ...(opts.transport
        ? { transport: opts.transport, autoAi: false }
        : opts.autoAi !== undefined
          ? { autoAi: opts.autoAi }
          : {}),
    });
    return { session, script: (cp) => session.script(cp), seeded: true };
  }
  const echo = isEchoEpisode(opts.saveState?.scenarioId ?? opts.scenarioId);
  const session = createSession({
    checkpoint: echo ? 'start' : opts.cp,
    ...(opts.scenarioId ? { scenarioId: opts.scenarioId } : {}),
    ...(opts.seed ? { seed: opts.seed } : {}),
    ...(opts.houseRules ? { houseRules: opts.houseRules } : {}),
    ...(opts.saveState ? { saveState: opts.saveState } : {}),
    ...(opts.autoAi !== undefined ? { autoAi: opts.autoAi } : {}),
  });
  return { session, script: (cp) => (echo ? null : session.script(cp)), seeded: true };
}

/** Prepare the new world first. A failed write must never replace the completed session. */
export function prepareNextEcho(session: GameSession, storage: SaveStorage, partyNames: string[]) {
  const saveState = echoTransition(session.getState(), session.content);
  const scenario = saveState.scenarioId;
  const preset = defaultPresetForScenario(scenario);
  const hub = createGameSession({ cp: 'start', scenarioId: scenario, saveState, autoAi: false });
  try {
    const result = saveGame(storage, AUTOSAVE_SLOT, saveState, { preset, partyNames });
    if (!result.ok) throw new Error('echo.saveFailed');
    return { hub, route: { scenario, preset, cp: 'start' as const, seed: saveState.rng.seed } };
  } catch (error) {
    hub.session.dispose?.();
    throw error;
  }
}
