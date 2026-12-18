/**
 * Вычисление условий (документ 11 §4).
 *
 * ЗАГЛУШКА A1: всегда `{ ok: true, reasons: [] }` — все `when` у модификаторов считаются выполненными.
 * Настоящий вычислитель (fast / explain, предикаты) — задача A2, она заменяет эту функцию с той же сигнатурой.
 */
import type { Condition, CondResult, ContentBundle } from '../types/content';
import type { ActionId, DamageType, EntityId, Subject } from '../types/core';
import type { RollMode } from '../types/events';
import type { GameState } from '../types/state';

/** Полезная нагрузка события или броска для предикатов `attack`, `outcome`, `rollHad`, `damageType`, `action`. */
export interface EvalEvent {
  attack?: { range: 'melee' | 'ranged'; via: 'weapon' | 'spell' | 'unarmed' };
  outcome?: 'hit' | 'miss' | 'crit' | 'saveFailed' | 'saveSucceeded';
  rollMode?: RollMode;
  damageTypes?: DamageType[];
  action?: ActionId;
}

export interface EvalContext {
  state: GameState;
  content: ContentBundle;
  /** Роли субъектов: `self` — владелец модификатора/условия, `target`, `attacker`… */
  roles: Partial<Record<Subject, EntityId>>;
  event?: EvalEvent;
}

// TODO(A2): заменить заглушку настоящим вычислителем условий (режимы 'fast' и 'explain').
export function evaluateCondition(_cond: Condition, _ctx: EvalContext, _mode: 'fast' | 'explain'): CondResult {
  return { ok: true, reasons: [] };
}
