/**
 * Вычисление условий (документ 11 §4): AST `all | any | not | ref | предикат`.
 *
 * Режимы: `'fast'` — короткое замыкание (горячий путь; при отказе — первая причина), `'explain'` — собираются
 * **все** причины отказа (UI: «Нельзя: цель вне досягаемости, нет ячейки»). Отрицание раскрывается по де Моргану
 * до предикатов, поэтому у причины под `not` свой код (`hasStatus` вместо `missingStatus`, `tooClose` вместо `tooFar`).
 * Коды причин → `rules.reason.<code>`.
 */
import type { Condition, CondResult, ContentBundle, Predicate } from '../types/content';
import type { ActionId, DamageType, EntityId, Subject } from '../types/core';
import type { RollMode } from '../types/events';
import type { GameState } from '../types/state';
import { predicateReason, testPredicate } from './predicates';

/** Полезная нагрузка события или броска для предикатов `attack`, `outcome`, `rollHad`, `damageType`, `action`. */
export interface EvalEvent {
  attack?: { range: 'melee' | 'ranged'; via: 'weapon' | 'spell' | 'unarmed' };
  outcome?: 'hit' | 'miss' | 'crit' | 'saveFailed' | 'saveSucceeded';
  rollMode?: RollMode;
  damageTypes?: DamageType[];
  action?: ActionId;
  /** Уровень ячейки (апкаст) — для `action.spellLevelMin`; нет — уровень заклинания. */
  slotLevel?: number;
}

export interface EvalContext {
  state: GameState;
  content: ContentBundle;
  /** Роли субъектов: `self` — владелец модификатора/условия, `target`, `attacker`… */
  roles: Partial<Record<Subject, EntityId>>;
  event?: EvalEvent;
  /** Линия обзора для `canSee` (карта — у вызывающего, A3 `hasLineOfSight`). Нет — обзор не ограничен. */
  lineOfSight?: (from: EntityId, to: EntityId) => boolean;
}

/** Предел вложенности (`ref` и вложенные вычисления через модификаторы): цикл в контенте — громкая ошибка. */
const MAX_DEPTH = 64;
let depth = 0;

type Mode = 'fast' | 'explain';

function ok(): CondResult {
  return { ok: true, reasons: [] };
}

/** Все дети должны дать `polarity`. */
function every(children: Condition[], ctx: EvalContext, mode: Mode, polarity: boolean): CondResult {
  const reasons: CondResult['reasons'] = [];
  let pass = true;
  for (const child of children) {
    const r = node(child, ctx, mode, polarity);
    if (r.ok) continue;
    pass = false;
    reasons.push(...r.reasons);
    if (mode === 'fast') break;
  }
  return { ok: pass, reasons };
}

/** Хотя бы один ребёнок должен дать `polarity`; иначе — причины всех. */
function some(children: Condition[], ctx: EvalContext, mode: Mode, polarity: boolean): CondResult {
  const reasons: CondResult['reasons'] = [];
  for (const child of children) {
    const r = node(child, ctx, mode, polarity);
    if (r.ok) return ok();
    reasons.push(...r.reasons);
  }
  return { ok: false, reasons: reasons.length > 0 ? reasons : [{ code: 'conditionFailed' }] };
}

function predicate(p: Predicate, ctx: EvalContext, positive: boolean): CondResult {
  const r = testPredicate(p, ctx);
  if ('unknown' in r) return { ok: false, reasons: [r.unknown] };
  return r.value === positive ? ok() : { ok: false, reasons: [predicateReason(p, positive)] };
}

/** `positive = false` — вычисляется отрицание узла. */
function node(c: Condition, ctx: EvalContext, mode: Mode, positive: boolean): CondResult {
  if ('all' in c) return positive ? every(c.all, ctx, mode, true) : some(c.all, ctx, mode, false);
  if ('any' in c) return positive ? some(c.any, ctx, mode, true) : every(c.any, ctx, mode, false);
  if ('not' in c) return node(c.not, ctx, mode, !positive);
  if ('ref' in c) {
    const def = ctx.content.conditionDefs[c.ref];
    if (!def) throw new Error(`rules.error.noConditionDef: ${c.ref}`);
    return guarded(() => node(def.cond, ctx, mode, positive));
  }
  return predicate(c, ctx, positive);
}

function guarded(fn: () => CondResult): CondResult {
  depth += 1;
  try {
    if (depth > MAX_DEPTH) throw new Error('rules.error.conditionTooDeep');
    return fn();
  } finally {
    depth -= 1;
  }
}

export function evaluateCondition(cond: Condition, ctx: EvalContext, mode: 'fast' | 'explain'): CondResult {
  return guarded(() => node(cond, ctx, mode, true));
}
