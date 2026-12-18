/**
 * Конец захвата (SRD 5.2.1 «Grappled»): состояние кончается, если схвативший недееспособен (или выбыл), либо
 * расстояние между ними больше дальности захвата — досягаемости безоружного удара, 1,5 м (принудительное
 * перемещение, уход схватившего).
 * Схвативший — источник статуса `grappled` (соглашение паков). Перетаскивание схваченного — A5.
 */
import { activeStatusIds } from '../conditions/predicates';
import { BASE_REACH, EPS } from '../pipeline/targets';
import { creatureDistance } from '../spatial/footprint';
import { removeStatusInstance } from '../statuses/apply';
import type { ContentBundle } from '../types/content';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';

/** Статус захвата (соглашение паков контента). */
export const GRAPPLED = 'grappled';

/** Снимает захваты, которые больше не держатся. МУТИРУЕТ `draft`. */
export function releaseGrapples(draft: GameState, content: ContentBundle, out: GameEvent[]): void {
  for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    for (const inst of [...c.statuses]) {
      if (inst.statusId !== GRAPPLED || !c.statuses.includes(inst)) continue;
      const g = draft.entities[inst.sourceId];
      if (!g || g.id === c.id) continue;
      const holds =
        g.life.state === 'alive' &&
        !activeStatusIds(g, content).has('incapacitated') &&
        creatureDistance(g, c) <= BASE_REACH + EPS;
      if (!holds) removeStatusInstance(draft, c.id, inst.id, content, out);
    }
  }
}
