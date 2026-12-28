/**
 * Эффекты (документ 11 §5, закрытый union) и длительности (`DurationSpec`, §7).
 */
import type { DurationSpec, Effect } from '@luprodo/rules';
import { z } from 'zod';
import {
  AbilitySchema,
  DamageTypeSchema,
  DcExprSchema,
  DistanceSchema,
  IdSchema,
  SubjectSchema,
  ValueExprSchema,
} from './common';
import { ConditionSchema } from './conditions';

export const DurationSpecSchema: z.ZodType<DurationSpec> = z.union([
  z.strictObject({ rounds: z.number().int().min(1) }),
  z.strictObject({
    until: z.enum(['startOfTurn', 'endOfTurn']),
    whose: SubjectSchema,
    which: z.enum(['current', 'next']),
  }),
  z.strictObject({ minutes: z.number().positive() }),
  z.strictObject({ hours: z.number().positive() }),
  z.literal('instant'),
  z.literal('permanent'),
  z.literal('concentration'),
  z.strictObject({ untilRest: z.enum(['short', 'long']) }),
]);

export const HAZARD_REACTIONS = ['ignite', 'douse', 'freeze', 'melt', 'electrify', 'clear'] as const;

const effectUnion = () =>
  z.union([
    z.strictObject({
      e: z.literal('modifyWindow'),
      op: z.enum(['interrupt', 'halveDamage', 'reduceDamage', 'addAC', 'disadvantage']),
      amount: ValueExprSchema.optional(),
      fromResource: IdSchema.optional(),
    }),
    z.strictObject({
      e: z.literal('damage'),
      to: SubjectSchema.optional(),
      amount: ValueExprSchema,
      type: z.union([DamageTypeSchema, z.literal('weapon')]),
      magical: z.boolean().optional(),
      crit: z.enum(['double', 'none']).optional(),
    }),
    z.strictObject({
      e: z.literal('heal'),
      spendHitDie: z.string().optional(),
      to: SubjectSchema.optional(),
      amount: ValueExprSchema,
      upToPercentOfMax: z.number().positive().max(100).optional(),
    }),
    z.strictObject({ e: z.literal('tempHp'), to: SubjectSchema.optional(), amount: ValueExprSchema }),
    z.strictObject({
      e: z.literal('applyStatus'),
      params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
      to: SubjectSchema.optional(),
      status: IdSchema,
      duration: DurationSpecSchema.optional(),
      level: z.number().int().min(1).optional(),
    }),
    z.strictObject({
      e: z.literal('removeStatus'),
      source: SubjectSchema.optional(),
      from: SubjectSchema.optional(),
      status: z.union([IdSchema, z.strictObject({ group: IdSchema })]),
      count: z.number().int().min(1).optional(),
    }),
    z.strictObject({
      e: z.literal('save'),
      who: SubjectSchema,
      ability: AbilitySchema,
      dc: DcExprSchema,
      onFail: z.array(EffectSchema),
      onSuccess: z.array(EffectSchema).optional(),
    }),
    z.strictObject({
      e: z.literal('adjustRoll'),
      add: ValueExprSchema.optional(),
      setD20: z.number().int().min(1).max(20).optional(),
      reroll: z.enum(['one', 'all']).optional(),
      keep: z.enum(['new', 'best']).optional(),
    }),
    z.strictObject({
      e: z.literal('move'),
      who: SubjectSchema,
      kind: z.enum(['push', 'pull', 'teleport', 'shift', 'jump']),
      d: DistanceSchema,
      from: SubjectSchema.optional(),
      provokes: z.boolean().optional(),
      onMove: z.array(EffectSchema).optional(),
    }),
    z.strictObject({
      e: z.literal('attack'),
      with: z.union([z.literal('main'), z.literal('off'), z.literal('unarmed'), IdSchema]),
      target: z.union([SubjectSchema, z.literal('chooseWithin')]),
      within: DistanceSchema.optional(),
      noAbilityModToDamage: z.boolean().optional(),
      extraDamage: ValueExprSchema.optional(),
    }),
    z.strictObject({
      e: z.literal('useAction'),
      action: IdSchema,
      free: z.boolean(),
      target: SubjectSchema.optional(),
      legendaryCost: z.number().int().positive().optional(),
    }),
    z.strictObject({ e: z.literal('kill'), who: SubjectSchema.optional() }),
    z.strictObject({ e: z.literal('revive'), amount: ValueExprSchema, to: SubjectSchema.optional() }),
    z.strictObject({ e: z.literal('extraTurns'), amount: ValueExprSchema.optional() }),
    z.strictObject({ e: z.literal('powerWordKill') }),
    z.strictObject({ e: z.literal('powerWordHeal') }),
    z.strictObject({ e: z.literal('massHeal'), pool: z.number().int().positive().optional() }),
    z.strictObject({ e: z.literal('partyRestoration') }),
    z.strictObject({
      e: z.literal('resource'),
      who: SubjectSchema.optional(),
      res: IdSchema,
      delta: ValueExprSchema,
      level: z.union([z.number().int().min(1).max(9), z.literal('belowSlot')]).optional(),
    }),
    z.strictObject({
      e: z.literal('hazard'),
      op: z.literal('create'),
      hazard: IdSchema,
      at: z.union([SubjectSchema, z.literal('point')]),
      radius: DistanceSchema,
      duration: DurationSpecSchema.optional(),
      shape: z.enum(['circle', 'cube', 'line', 'ring']).optional(),
      width: DistanceSchema.optional(),
      triggerOnCreate: z.boolean().optional(),
    }),
    z.strictObject({
      e: z.literal('hazard'),
      op: z.literal('move'),
      hazard: IdSchema,
      maxDistance: DistanceSchema.optional(),
      triggerOnEnter: z.boolean().optional(),
    }),
    z.strictObject({
      e: z.literal('hazard'),
      op: z.literal('transform'),
      reaction: z.enum(HAZARD_REACTIONS),
      radius: DistanceSchema,
    }),
    z.strictObject({
      e: z.literal('summon'),
      creature: IdSchema,
      count: ValueExprSchema.optional(),
      duration: DurationSpecSchema.optional(),
      controlledBy: SubjectSchema,
    }),
    z.strictObject({
      e: z.literal('grantAction'),
      to: SubjectSchema.optional(),
      action: IdSchema,
      until: DurationSpecSchema,
      uses: z.number().int().min(1).optional(),
    }),
    z.strictObject({ e: z.literal('endConcentration'), who: SubjectSchema.optional() }),
    z.strictObject({ e: z.literal('setFlag'), flag: IdSchema, value: z.union([z.boolean(), z.number(), z.string()]) }),
    z.strictObject({
      e: z.literal('if'),
      cond: ConditionSchema,
      // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
      then: z.array(EffectSchema),
      else: z.array(EffectSchema).optional(),
    }),
    z.strictObject({
      e: z.literal('chance'),
      percent: z.number().min(0).max(100),
      // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
      then: z.array(EffectSchema),
    }),
  ]);

export const EffectSchema: z.ZodType<Effect> = z.lazy(effectUnion);
/** Выход схемы без аннотации `z.ZodType<Effect>` — для проверки паритета с типом (test/parity.test.ts). */
export type EffectSchemaOutput = z.output<ReturnType<typeof effectUnion>>;
