/**
 * Длительности статусов и выданных действий: `DurationSpec` из данных → `InstanceDuration` в состоянии, и сдвиг
 * на границах ходов (`02_combat.md` §11.3).
 *
 * - `{ minutes }` → `{ rounds: minutes × 10 }` (1 минута = 10 раундов); `{ hours }`, `{ untilRest }` в бою не тикают.
 * - `{ rounds }` убывает в начале хода «часов» (того, кто наложил; см. `tickStatuses`) и на 0 истекает:
 *   10 раундов Bless, наложенного на ходу заклинателя, кончаются в начале его хода через 10 раундов.
 * - `{ until: 'endOfTurn', which: 'next' }`, наложенный в ход `whose`, пропускает конец текущего хода
 *   («до конца вашего следующего хода»); в остальных случаях `which` нормализуется в `'current'` —
 *   ближайшая будущая граница.
 */
import type { DurationSpec } from '../types/content';
import type { EntityId, Subject } from '../types/core';
import type { GameState, InstanceDuration } from '../types/state';

export type ResolvedDuration = InstanceDuration | 'instant';

export function resolveDuration(
  spec: DurationSpec,
  roles: Partial<Record<Subject, EntityId>>,
  state: GameState,
): ResolvedDuration {
  if (typeof spec === 'string') return spec;
  if ('minutes' in spec) return { rounds: spec.minutes * 10 };
  if ('until' in spec) {
    const whose = roles[spec.whose];
    if (whose === undefined) throw new Error(`rules.error.durationNoSubject: ${spec.whose}`);
    const midTurn = state.combat?.turn.actorId === whose;
    const which = spec.until === 'endOfTurn' && spec.which === 'next' && midTurn ? 'next' : 'current';
    return { until: spec.until, whose, which };
  }
  return { ...spec };
}

/**
 * Граница хода `actor` (`phase`). Возвращает `true`, если длительность истекла. МУТИРУЕТ `d`
 * (`rounds` убывает, `which: 'next'` становится `'current'`). `clock` — чей ход отсчитывает `rounds`.
 */
export function durationExpires(
  d: InstanceDuration,
  phase: 'turnStart' | 'turnEnd',
  actor: EntityId,
  clock: EntityId,
): boolean {
  if (typeof d === 'string') return false;
  if ('rounds' in d) {
    if (phase !== 'turnStart' || actor !== clock) return false;
    d.rounds -= 1;
    return d.rounds <= 0;
  }
  if ('until' in d) {
    if (phase !== (d.until === 'startOfTurn' ? 'turnStart' : 'turnEnd') || actor !== d.whose) return false;
    if (d.which === 'next') {
      d.which = 'current';
      return false;
    }
    return true;
  }
  return false;
}
