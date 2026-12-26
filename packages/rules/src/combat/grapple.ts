/**
 * Конец захвата (SRD 5.2.1 «Grappled»): состояние кончается, если схвативший недееспособен (или выбыл), либо
 * расстояние между ними больше дальности захвата — досягаемости безоружного удара, 1,5 м (принудительное
 * перемещение, уход схватившего).
 * Схвативший — источник статуса `grappled` (соглашение паков).
 */
import { activeStatusIds, SIZE_ORDER } from '../conditions/predicates';
import { BASE_REACH, EPS } from '../pipeline/targets';
import { creatureDistance } from '../spatial/footprint';
import { removeStatusInstance } from '../statuses/apply';
import type { ContentBundle } from '../types/content';
import type { Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';

/** Статус захвата (соглашение паков контента). */
export const GRAPPLED = 'grappled';

export function heldBy(c: Creature, actor: string): boolean {
  return (
    c.id !== actor &&
    c.life.state !== 'dead' &&
    c.statuses.some((st) => st.statusId === GRAPPLED && st.sourceId === actor)
  );
}

export function grappleHands(state: GameState, actor: string): Set<string> {
  const hands = new Set<string>();
  for (const c of Object.values(state.entities)) {
    if (!heldBy(c, actor)) continue;
    for (const st of c.statuses)
      if (st.statusId === GRAPPLED && st.sourceId === actor && typeof st.params?.hand === 'string')
        hands.add(st.params.hand);
  }
  return hands;
}

export function freeGrappleHand(state: GameState, c: Creature) {
  const occupied = grappleHands(state, c.id);
  return (['offHand', 'mainHand'] as const).find((hand) => !c.equipment[hand] && !occupied.has(hand));
}

/** Tiny или на два размера меньше можно нести без доплаты за движение. */
export function dragFactor(s: GameState, actor: Creature, ids: readonly string[] = []): number {
  return ids.some((id) => {
    const c = s.entities[id];
    return (
      c && heldBy(c, actor.id) && c.size !== 'tiny' && SIZE_ORDER.indexOf(actor.size) - SIZE_ORDER.indexOf(c.size) < 2
    );
  })
    ? 2
    : 1;
}

/** Перенос цели с сохранением смещения относительно схватившего. */
export function dragPath(c: Creature, path: Vec3[]): Vec3[] {
  const first = path[0];
  if (!first) return [];
  return path.map((p) => ({
    x: c.pos.x + (p.x - first.x),
    y: c.pos.y + (p.y - first.y),
    z: c.pos.z + (p.z - first.z),
  }));
}

/** Снимает захваты, которые больше не держатся. МУТИРУЕТ `draft`. */
export function releaseGrapples(draft: GameState, content: ContentBundle, out: GameEvent[]): void {
  for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    for (const inst of [...c.statuses]) {
      if (inst.statusId !== GRAPPLED || !c.statuses.includes(inst)) continue;
      const g = draft.entities[inst.sourceId];
      if (g?.id === c.id) continue;
      const maxReach =
        typeof inst.params?.reach === 'number' && Number.isFinite(inst.params.reach) ? inst.params.reach : BASE_REACH;
      const holds =
        !!g &&
        g.life.state === 'alive' &&
        !activeStatusIds(g, content).has('incapacitated') &&
        creatureDistance(g, c) <= maxReach + EPS;
      if (!holds) removeStatusInstance(draft, c.id, inst.id, content, out);
    }
  }
}
