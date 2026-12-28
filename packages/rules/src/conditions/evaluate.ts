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
  saveConditions?: string[];
  attack?: { range: 'melee' | 'ranged'; via: 'weapon' | 'spell' | 'unarmed' };
  outcome?: 'hit' | 'miss' | 'crit' | 'saveFailed' | 'saveSucceeded';
  rollMode?: RollMode;
  damageTypes?: DamageType[];
  action?: ActionId;
  /** Уровень ячейки (апкаст) — для `action.spellLevelMin`; нет — уровень заклинания. */
  slotLevel?: number;
  spentSlot?: boolean;
  createsSlot?: boolean;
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

/**
 * Предел вложенности `ref`: цикл именованных условий в контенте — громкая ошибка `rules.error.conditionTooDeep`.
 * Глубина передаётся параметром обхода (без состояния модуля).
 */
const MAX_REF_DEPTH = 32;

type Mode = 'fast' | 'explain';

/** Параметры обхода: контекст, режим, текущая глубина раскрытия `ref`. */
interface Walk {
  ctx: EvalContext;
  mode: Mode;
  refDepth: number;
}

function ok(): CondResult {
  return { ok: true, reasons: [] };
}

/** Все дети должны дать `polarity`. */
function every(children: Condition[], w: Walk, polarity: boolean): CondResult {
  const reasons: CondResult['reasons'] = [];
  let pass = true;
  for (const child of children) {
    const r = node(child, w, polarity);
    if (r.ok) continue;
    pass = false;
    reasons.push(...r.reasons);
    if (w.mode === 'fast') break;
  }
  return { ok: pass, reasons };
}

/** Хотя бы один ребёнок должен дать `polarity`; иначе — причины всех. */
function some(children: Condition[], w: Walk, polarity: boolean): CondResult {
  const reasons: CondResult['reasons'] = [];
  for (const child of children) {
    const r = node(child, w, polarity);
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
function node(c: Condition, w: Walk, positive: boolean): CondResult {
  if ('all' in c) return positive ? every(c.all, w, true) : some(c.all, w, false);
  if ('any' in c) return positive ? some(c.any, w, true) : every(c.any, w, false);
  if ('not' in c) return node(c.not, w, !positive);
  if ('ref' in c) {
    const def = w.ctx.content.conditionDefs[c.ref];
    if (!def) throw new Error(`rules.error.noConditionDef: ${c.ref}`);
    if (w.refDepth >= MAX_REF_DEPTH) throw new Error(`rules.error.conditionTooDeep: ${c.ref}`);
    return node(def.cond, { ...w, refDepth: w.refDepth + 1 }, positive);
  }
  return predicate(c, w.ctx, positive);
}

export function evaluateCondition(cond: Condition, ctx: EvalContext, mode: 'fast' | 'explain'): CondResult {
  return node(cond, { ctx, mode, refDepth: 0 }, true);
}
