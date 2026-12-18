/**
 * Единственное место, где хаб создаёт игровую сессию и знает о моке (`createMockSession`, `loadFixture`).
 * A7: заменить тело `createGameSession` на `createSession({ cp, seed, houseRules })`; `script` — записанные шаги
 * сценария точки, если ядро их даёт (иначе `() => null`: `__luprodo.playScript` тогда ничего не играет).
 */
import { type CheckpointId, createMockSession, type GameSession, loadFixture } from '@luprodo/game';
import type { Command, HouseRules } from '@luprodo/rules';

export interface HubGame {
  session: GameSession;
  /** Записанные шаги контрольной точки (для `__luprodo.playScript`); `null` — записи нет. */
  script(cp: CheckpointId): readonly { cmd: Command }[] | null;
  /** Учитывает ли сессия `seed` из URL. MockSession — нет: зерно берётся из фикстуры точки. */
  readonly seeded: boolean;
}

export interface GameOptions {
  cp: CheckpointId;
  seed?: string;
  houseRules?: HouseRules;
}

export function createGameSession(opts: GameOptions): HubGame {
  const session = createMockSession(opts.cp);
  const st = session.getState();
  if (opts.houseRules && JSON.stringify(opts.houseRules) !== JSON.stringify(st.houseRules))
    session.debug.load({ ...st, houseRules: opts.houseRules });
  return { session, script: (cp) => loadFixture(cp).script, seeded: false };
}
