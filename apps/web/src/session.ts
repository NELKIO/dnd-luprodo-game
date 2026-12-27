/**
 * Единственное место, где хаб создаёт игровую сессию (`createSession` на реальном ядре `@luprodo/rules`,
 * контенте `STAGE0_PACKS` и модульном тактическом ИИ, либо `createBattleSession` для симулятора битв).
 */
import {
  type BattleConfig,
  type CheckpointId,
  createBattleSession,
  createSession,
  type GameSession,
  type Transport,
} from '@luprodo/game';
import type { Command, GameState, HouseRules, MapDef } from '@luprodo/rules';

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
  const session = createSession({
    checkpoint: opts.cp,
    ...(opts.scenarioId ? { scenarioId: opts.scenarioId } : {}),
    ...(opts.seed ? { seed: opts.seed } : {}),
    ...(opts.houseRules ? { houseRules: opts.houseRules } : {}),
    ...(opts.saveState ? { saveState: opts.saveState } : {}),
    ...(opts.autoAi !== undefined ? { autoAi: opts.autoAi } : {}),
  });
  return { session, script: (cp) => session.script(cp), seeded: true };
}
