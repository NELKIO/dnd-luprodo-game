/**
 * Условия (документ 11 §4): AST `Condition` и предикаты; именованные макро-условия `ConditionDef`.
 */
import type { Condition, ConditionDef, Predicate, Provenance } from '@luprodo/rules';
import { z } from 'zod';
import {
  ConditionNameSchema,
  DamageTypeSchema,
  DistanceSchema,
  IdSchema,
  provenanceShape,
  SizeSchema,
  SubjectSchema,
  ValueExprSchema,
  WeaponFilterSchema,
} from './common';

const statusRef = z.union([IdSchema, z.strictObject({ group: IdSchema })]);

const predicateUnion = z.union([
  z.strictObject({ p: z.literal('flagEquals'), flag: IdSchema, value: z.union([z.boolean(), z.number(), z.string()]) }),
  z.strictObject({ p: z.literal('hasStatus'), who: SubjectSchema, status: statusRef, from: SubjectSchema.optional() }),
  z.strictObject({ p: z.literal('hasCondition'), who: SubjectSchema, condition: ConditionNameSchema }),
  z.strictObject({ p: z.literal('hasFeature'), who: SubjectSchema, feature: IdSchema }),
  z.strictObject({ p: z.literal('hasTag'), who: SubjectSchema, tag: IdSchema }),
  z.strictObject({
    p: z.literal('relation'),
    a: SubjectSchema,
    b: SubjectSchema,
    is: z.enum(['self', 'ally', 'enemy', 'neutral']),
  }),
  z.strictObject({ p: z.literal('creatureType'), who: SubjectSchema, in: z.array(IdSchema).min(1) }),
  z.strictObject({
    p: z.literal('size'),
    who: SubjectSchema,
    cmp: z.enum(['<=', '>=', '==']),
    size: SizeSchema,
    relativeTo: SubjectSchema.optional(),
  }),
  z.strictObject({
    p: z.literal('hp'),
    who: SubjectSchema,
    cmp: z.enum(['<', '<=', '>']),
    value: z.union([ValueExprSchema, z.strictObject({ percent: z.number().min(0).max(100) })]),
  }),
  z.strictObject({
    p: z.literal('distance'),
    a: SubjectSchema,
    b: SubjectSchema,
    cmp: z.enum(['<=', '>']),
    d: DistanceSchema,
  }),
  z.strictObject({
    p: z.literal('wielding'),
    who: SubjectSchema,
    hand: z.enum(['main', 'off', 'any']).optional(),
    weapon: WeaponFilterSchema.optional(),
    shield: z.boolean().optional(),
  }),
  z.strictObject({
    p: z.literal('armor'),
    who: SubjectSchema,
    is: z.enum(['none', 'light', 'medium', 'heavy', 'notHeavy']),
  }),
  z.strictObject({
    p: z.literal('attack'),
    kind: z.enum(['melee', 'ranged']).optional(),
    via: z.enum(['weapon', 'spell', 'unarmed']).optional(),
  }),
  z.strictObject({ p: z.literal('outcome'), is: z.enum(['hit', 'miss', 'crit', 'saveFailed', 'saveSucceeded']) }),
  z.strictObject({ p: z.literal('rollHad'), mode: z.enum(['advantage', 'disadvantage']) }),
  z.strictObject({ p: z.literal('damageType'), in: z.array(DamageTypeSchema).min(1) }),
  z.strictObject({
    p: z.literal('action'),
    tag: z.string().optional(),
    id: IdSchema.optional(),
    isSpell: z.boolean().optional(),
    spellLevelMin: z.number().int().min(0).max(9).optional(),
    spentSlot: z.boolean().optional(),
    spellSchool: z.string().min(1).optional(),
  }),
  z.strictObject({
    p: z.literal('resource'),
    who: SubjectSchema,
    res: IdSchema,
    atLeast: z.number(),
    level: z.number().int().min(1).max(9).optional(),
  }),
  z.strictObject({
    p: z.literal('isConcentrating'),
    who: SubjectSchema,
    schools: z.array(z.string()).optional(),
    actions: z.array(z.string()).optional(),
  }),
  z.strictObject({
    p: z.enum(['canReact', 'canSee', 'inCombat', 'isOwnTurn']),
    who: SubjectSchema,
    target: SubjectSchema.optional(),
  }),
  z.strictObject({
    p: z.literal('inHazard'),
    sightOnly: z.boolean().optional(),
    who: SubjectSchema,
    hazard: z.union([IdSchema, z.strictObject({ layer: z.enum(['ground', 'cloud']) })]).optional(),
  }),
  z.strictObject({
    p: z.literal('allyAdjacentTo'),
    who: SubjectSchema,
    within: DistanceSchema,
    excludeIncapacitated: z.boolean(),
  }),
]);

export const PredicateSchema: z.ZodType<Predicate> = predicateUnion;
/** Выход схемы без аннотации `z.ZodType<Predicate>` — для проверки паритета с типом (test/parity.test.ts). */
export type PredicateSchemaOutput = z.output<typeof predicateUnion>;

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.strictObject({ all: z.array(ConditionSchema).min(1) }),
    z.strictObject({ any: z.array(ConditionSchema).min(1) }),
    z.strictObject({ not: ConditionSchema }),
    z.strictObject({ ref: IdSchema }),
    PredicateSchema,
  ]),
);

const conditionDefShape = { id: IdSchema, cond: ConditionSchema };

export const ConditionDefSchema: z.ZodType<ConditionDef> = z.strictObject(conditionDefShape);

/** Запись пака: тип без `Provenance`, происхождение — рядом (`source`, `license`). */
export const ConditionDefRecordSchema: z.ZodType<ConditionDef & Provenance> = z.strictObject({
  ...conditionDefShape,
  ...provenanceShape,
});
