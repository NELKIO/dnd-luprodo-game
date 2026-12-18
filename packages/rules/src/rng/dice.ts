/**
 * Кости: «2d6+3», «1d8», «d20», «2d6+1d4+3», «-1d4», «5».
 */
import type { RngState } from '../types/state';
import { nextU32 } from './sfc32';

/** Группа костей. `count < 0` — кости вычитаются; `count = 0, sides = 0` — чистая константа. */
export interface DiceTerm {
  count: number;
  sides: number;
  bonus: number;
}

const U32 = 4294967296;
const MAX_DICE_PER_TERM = 1000;

/**
 * Бросок одной кости 1..sides без смещения (rejection sampling). Мутирует `rng`. `rng.bias` (пробная копия) —
 * максимум или минимум без броска.
 */
export function rollDie(rng: RngState, sides: number): number {
  if (!Number.isInteger(sides) || sides < 1 || sides > U32) throw new Error(`rules.dice.badSides: ${sides}`);
  if (rng.bias !== undefined) return rng.bias === 'max' ? sides : 1;
  if (sides === 1) return 1;
  const limit = U32 - (U32 % sides);
  for (;;) {
    const x = nextU32(rng);
    if (x < limit) return (x % sides) + 1;
  }
}

const TERM = /\s*([+-])?\s*(?:(\d*)d(\d+)|(\d+))\s*/iy;

/**
 * Разбор выражения. Одна запись на группу костей в порядке записи; все константы складываются
 * в `bonus` первой группы. Некорректное выражение — исключение (контент проверяется компилятором заранее).
 */
export function parseDice(expr: string): DiceTerm[] {
  const fail = (): never => {
    throw new Error(`rules.dice.badExpr: "${expr}"`);
  };
  const dice: DiceTerm[] = [];
  let flat = 0;
  let pos = 0;
  while (pos < expr.length) {
    TERM.lastIndex = pos;
    const m = TERM.exec(expr);
    if (!m) return fail();
    const [, sign, countStr, sidesStr, constStr] = m;
    if (pos > 0 && sign === undefined) fail();
    const k = sign === '-' ? -1 : 1;
    if (sidesStr !== undefined) {
      const count = countStr === '' || countStr === undefined ? 1 : Number(countStr);
      const sides = Number(sidesStr);
      if (count < 1 || count > MAX_DICE_PER_TERM || sides < 1) fail();
      dice.push({ count: k * count, sides, bonus: 0 });
    } else {
      flat += k * Number(constStr);
    }
    pos = TERM.lastIndex;
  }
  const [first] = dice;
  if (!first) {
    if (expr.trim() === '') fail();
    return [{ count: 0, sides: 0, bonus: flat }];
  }
  first.bonus = flat;
  return dice;
}

/** Бросок выражения. `rolls` — значения каждой кости (без знака) в порядке записи. Мутирует `rng`. */
export function rollDice(rng: RngState, expr: string): { total: number; rolls: number[] } {
  const rolls: number[] = [];
  let total = 0;
  for (const term of parseDice(expr)) {
    const sign = term.count < 0 ? -1 : 1;
    for (let i = 0; i < Math.abs(term.count); i++) {
      const r = rollDie(rng, term.sides);
      rolls.push(r);
      total += sign * r;
    }
    total += term.bonus;
  }
  return { total, rolls };
}

/** Математическое ожидание выражения (для оценок без броска). */
export function averageDice(expr: string): number {
  return parseDice(expr).reduce((sum, t) => sum + (t.count * (t.sides + 1)) / 2 + t.bonus, 0);
}

/** Точное распределение суммы: значение → вероятность. */
export function diceDistribution(expr: string): Map<number, number> {
  let dist = new Map<number, number>([[0, 1]]);
  for (const term of parseDice(expr)) {
    const sign = term.count < 0 ? -1 : 1;
    for (let i = 0; i < Math.abs(term.count); i++) {
      const next = new Map<number, number>();
      for (const [v, p] of dist) {
        for (let face = 1; face <= term.sides; face++) {
          const key = v + sign * face;
          next.set(key, (next.get(key) ?? 0) + p / term.sides);
        }
      }
      dist = next;
    }
    if (term.bonus !== 0) dist = new Map([...dist].map(([v, p]) => [v + term.bonus, p]));
  }
  return dist;
}
