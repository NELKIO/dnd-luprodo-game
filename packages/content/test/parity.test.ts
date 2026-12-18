/**
 * Паритет zod-схем с типами `@luprodo/rules`: аннотация `z.ZodType<T>` проверяет только, что выход схемы
 * подходит под тип, но не ловит новый вариант union или новое необязательное поле в типе. Здесь — проверка
 * в обе стороны по дискриминатору: вид есть и в типе, и в схеме, набор полей каждого вида совпадает.
 *
 * Проверка — на этапе компиляции (`expectTypeOf`): её выполняет `tsc -b packages/content` (`pnpm typecheck`).
 * Ошибка вида «Expected: never, Actual: "kill.e" | "kill.who"» значит: в типе есть `kill`, а в схеме — нет.
 */
import type {
  ActionResolution,
  DialogueNode,
  Effect,
  EventType,
  Modifier,
  Predicate,
  RollSelector,
  StatusEndsOn,
  StoryEffect,
  Targeting,
  Trigger,
} from '@luprodo/rules';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  type ActionResolutionSchemaOutput,
  type DialogueNodeSchemaOutput,
  type EffectSchemaOutput,
  EVENT_TYPES,
  type ModifierSchemaOutput,
  type PredicateSchemaOutput,
  type RollSelectorSchemaOutput,
  type StatusEndsOnSchemaOutput,
  type StoryEffectSchemaOutput,
  type TargetingSchemaOutput,
  type TriggerSchemaOutput,
} from '../src';

/** Все ключи всех членов union. */
type Keys<U> = U extends unknown ? keyof U : never;
/** Значения дискриминатора `D`. */
type Disc<U, D extends PropertyKey> = U extends unknown ? (D extends keyof U ? U[D] & string : never) : never;
/** Члены union с дискриминатором `K` (у члена может быть несколько значений: `p: 'canSee' | 'canReact'…`). */
type Variant<U, D extends PropertyKey, K> = U extends unknown
  ? D extends keyof U
    ? K extends U[D]
      ? U
      : never
    : never
  : never;
type OneWay<A, B> = Exclude<Keys<A>, Keys<B>> & string;
/** Расхождения `вид.поле` между типом `T` и выходом схемы `S` в обе стороны; `never` — паритет. */
type Gaps<T, S, D extends PropertyKey> = {
  [K in Disc<T, D> | Disc<S, D>]:
    | `${K}.${OneWay<Variant<T, D, K>, Variant<S, D, K>>}`
    | `${K}.${OneWay<Variant<S, D, K>, Variant<T, D, K>>}`;
}[Disc<T, D> | Disc<S, D>];
/** Расхождения полей без дискриминатора. */
type FieldGaps<T, S> = OneWay<T, S> | OneWay<S, T>;

describe('паритет схем и типов @luprodo/rules (проверка компилятора)', () => {
  it('union с дискриминатором: виды и поля совпадают', () => {
    expectTypeOf<Gaps<Effect, EffectSchemaOutput, 'e'>>().toBeNever();
    expectTypeOf<Gaps<Predicate, PredicateSchemaOutput, 'p'>>().toBeNever();
    expectTypeOf<Gaps<Modifier, ModifierSchemaOutput, 'm'>>().toBeNever();
    expectTypeOf<Gaps<RollSelector, RollSelectorSchemaOutput, 'roll'>>().toBeNever();
    expectTypeOf<Gaps<ActionResolution, ActionResolutionSchemaOutput, 'kind'>>().toBeNever();
    expectTypeOf<Gaps<Targeting, TargetingSchemaOutput, 'type'>>().toBeNever();
    expectTypeOf<Gaps<DialogueNode, DialogueNodeSchemaOutput, 'kind'>>().toBeNever();
    expectTypeOf<Gaps<StoryEffect, StoryEffectSchemaOutput, 'e'>>().toBeNever();
  });

  it('окончание статуса, триггер и события: поля и значения совпадают', () => {
    expectTypeOf<FieldGaps<StatusEndsOn, StatusEndsOnSchemaOutput>>().toBeNever();
    expectTypeOf<FieldGaps<Trigger, TriggerSchemaOutput>>().toBeNever();
    expectTypeOf<Exclude<EventType, (typeof EVENT_TYPES)[number]>>().toBeNever();
    expect(new Set(EVENT_TYPES).size).toBe(EVENT_TYPES.length);
  });

  it('проверка ловит расхождение (самопроверка помощников)', () => {
    type T = { e: 'a'; x: number } | { e: 'b'; y?: string };
    type S = { e: 'a'; x: number };
    expectTypeOf<Gaps<T, S, 'e'>>().toEqualTypeOf<'b.e' | 'b.y'>();
    expectTypeOf<Gaps<T, T | { e: 'a'; z: 1 }, 'e'>>().toEqualTypeOf<'a.z'>();
    expectTypeOf<FieldGaps<{ a: 1; b?: 2 }, { a: 1 }>>().toEqualTypeOf<'b'>();
  });
});
