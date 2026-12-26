/**
 * Модификаторы, триггеры и статусы (документ 11 §7–§8).
 */
import type {
  AuraDef,
  EventType,
  Modifier,
  RollSelector,
  StatusDef,
  StatusEndsOn,
  Trigger,
  TriggerLimit,
} from '@luprodo/rules';
import { z } from 'zod';
import {
  AbilitySchema,
  ConditionNameSchema,
  DamageTypeSchema,
  DcExprSchema,
  DistanceSchema,
  IdSchema,
  LocKeySchema,
  provenanceShape,
  ValueExprSchema,
} from './common';
import { ConditionSchema } from './conditions';
import { EffectSchema } from './effects';

const rollSelectorUnion = z.union([
  z.strictObject({
    roll: z.literal('attack'),
    side: z.enum(['by', 'against']),
    attack: z.enum(['melee', 'ranged', 'weapon', 'spell']).optional(),
  }),
  z.strictObject({ roll: z.literal('save'), ability: z.union([AbilitySchema, z.literal('all')]).optional() }),
  z.strictObject({
    roll: z.literal('check'),
    ability: z.union([AbilitySchema, z.literal('all')]).optional(),
    skill: z.string().optional(),
  }),
  z.strictObject({ roll: z.literal('d20Test') }),
  z.strictObject({ roll: z.literal('initiative') }),
  z.strictObject({ roll: z.literal('deathSave') }),
  z.strictObject({ roll: z.literal('concentration') }),
]);

export const RollSelectorSchema: z.ZodType<RollSelector> = rollSelectorUnion;
/** Выход схемы без аннотации `z.ZodType<RollSelector>` — для проверки паритета с типом (test/parity.test.ts). */
export type RollSelectorSchemaOutput = z.output<typeof rollSelectorUnion>;

const mod = { when: ConditionSchema.optional(), perLevel: z.boolean().optional() };

const modifierUnion = z.union([
  z.strictObject({
    ...mod,
    m: z.literal('rollMode'),
    on: RollSelectorSchema,
    mode: z.enum(['advantage', 'disadvantage']),
  }),
  z.strictObject({ ...mod, m: z.literal('rollBonus'), on: RollSelectorSchema, value: ValueExprSchema }),
  z.strictObject({
    ...mod,
    m: z.literal('minRoll'),
    on: RollSelectorSchema,
    min: z.number().int().min(1).max(20),
    requiresProficiency: z.boolean().optional(),
  }),
  z.strictObject({ ...mod, m: z.literal('autoResult'), on: RollSelectorSchema, result: z.enum(['fail', 'success']) }),
  z.strictObject({ ...mod, m: z.literal('critOnHit'), against: z.literal('self'), within: DistanceSchema }),
  z.strictObject({ ...mod, m: z.literal('critRange'), min: z.number().int().min(2).max(20) }),
  z.strictObject({
    ...mod,
    m: z.literal('ac'),
    add: ValueExprSchema.optional(),
    formula: z
      .strictObject({ base: z.number().int(), abilities: z.array(AbilitySchema), maxDex: z.number().int().optional() })
      .optional(),
  }),
  z.strictObject({
    ...mod,
    m: z.literal('resistance'),
    types: z.union([z.array(DamageTypeSchema).min(1), z.literal('all')]),
    level: z.enum(['resist', 'immune', 'vulnerable']),
  }),
  z.strictObject({
    ...mod,
    m: z.literal('conditionImmunity'),
    conditions: z.array(z.union([ConditionNameSchema, IdSchema, z.strictObject({ group: IdSchema })])).min(1),
  }),
  z.strictObject({
    ...mod,
    m: z.literal('speed'),
    add: DistanceSchema.optional(),
    multiply: z.number().optional(),
    set: z.union([DistanceSchema, z.literal(0)]).optional(),
  }),
  z.strictObject({ ...mod, m: z.literal('movementCost'), multiply: z.number().positive() }),
  z.strictObject({
    ...mod,
    m: z.literal('resourceMax'),
    res: IdSchema,
    add: ValueExprSchema,
    level: z.number().int().min(1).max(9).optional(),
  }),
  z.strictObject({
    ...mod,
    m: z.literal('block'),
    what: z.enum(['actions', 'reactions', 'bonusActions', 'movement', 'speech', 'spellcasting']),
  }),
  z.strictObject({ ...mod, m: z.literal('proficiency'), in: z.array(z.string().min(1)).min(1) }),
  z.strictObject({ ...mod, m: z.literal('expertise'), in: z.array(z.string().min(1)).min(1) }),
  z.strictObject({
    ...mod,
    m: z.literal('ability'),
    ability: AbilitySchema,
    add: z.number().int().optional(),
    setMin: z.number().int().optional(),
    max: z.number().int().optional(),
    set: z.number().int().optional(),
  }),
  z.strictObject({ ...mod, m: z.literal('hpMax'), add: ValueExprSchema }),
  z.strictObject({
    ...mod,
    m: z.literal('damageBonus'),
    oncePerCast: z.boolean().optional(),
    on: z.strictObject({ attack: z.enum(['melee', 'ranged', 'weapon', 'spell']).optional() }),
    value: ValueExprSchema,
    type: DamageTypeSchema.optional(),
  }),
  z.strictObject({
    ...mod,
    m: z.literal('grant'),
    actions: z.array(IdSchema).optional(),
    reactions: z.array(IdSchema).optional(),
    features: z.array(IdSchema).optional(),
  }),
  z.strictObject({
    ...mod,
    m: z.literal('sense'),
    sense: z.enum(['darkvision', 'blindsight', 'tremorsense', 'truesight']),
    range: DistanceSchema,
  }),
  z.strictObject({ ...mod, m: z.literal('tag'), tags: z.array(IdSchema).min(1) }),
]);

export const ModifierSchema: z.ZodType<Modifier> = modifierUnion;
/** Выход схемы без аннотации `z.ZodType<Modifier>` — для проверки паритета с типом (test/parity.test.ts). */
export type ModifierSchemaOutput = z.output<typeof modifierUnion>;

export const EVENT_TYPES = [
  'turnStart',
  'turnEnd',
  'roundStart',
  'combatStart',
  'combatEnd',
  'restShort',
  'restLong',
  'actionDeclared',
  'actionResolved',
  'attackRolled',
  'attackHit',
  'attackMissed',
  'saveRolled',
  'checkRolled',
  'damageDealt',
  'damageTaken',
  'healed',
  'statusApplied',
  'statusRemoved',
  'moved',
  'leftReach',
  'enteredReach',
  'enteredHazard',
  'reducedToZero',
  'died',
] as const satisfies readonly EventType[];
export const EventTypeSchema = z.enum(EVENT_TYPES);

export const TriggerLimitSchema: z.ZodType<TriggerLimit> = z.strictObject({
  per: z.enum(['attack', 'turn', 'round', 'shortRest', 'longRest', 'combat']),
  count: z.number().int().min(1),
});

export const CostSchema = z.strictObject({ res: IdSchema, amount: z.number().int().min(1) });

const triggerObject = z.strictObject({
  on: EventTypeSchema,
  as: z.enum(['actor', 'target', 'observer']).optional(),
  if: ConditionSchema.optional(),
  do: z.array(EffectSchema).min(1),
  limit: TriggerLimitSchema.optional(),
  cost: z.array(CostSchema).optional(),
});

export const TriggerSchema: z.ZodType<Trigger> = triggerObject;
/** Выход схемы без аннотации `z.ZodType<Trigger>` — для проверки паритета с типом (test/parity.test.ts). */
export type TriggerSchemaOutput = z.output<typeof triggerObject>;

const statusEndsOnUnion = z.union([
  z.strictObject({
    event: EventTypeSchema,
    as: z.enum(['actor', 'target']).optional(),
    if: ConditionSchema.optional(),
  }),
  z.strictObject({ saveAt: z.enum(['endOfTurn', 'startOfTurn']), ability: AbilitySchema, dc: DcExprSchema }),
]);
/** Окончание статуса; `as` (A4) — роль носителя в событии: `actor` — действует сам, `target` — действуют на него. */
export const StatusEndsOnSchema: z.ZodType<StatusEndsOn> = statusEndsOnUnion;
/** Выход схемы без аннотации `z.ZodType<StatusEndsOn>` — для проверки паритета с типом (test/parity.test.ts). */
export type StatusEndsOnSchemaOutput = z.output<typeof statusEndsOnUnion>;

export const AuraDefSchema: z.ZodType<AuraDef> = z.strictObject({
  id: IdSchema.optional(),
  radius: DistanceSchema,
  affects: z.enum(['allies', 'enemies', 'all']),
  includeSelf: z.boolean().optional(),
  requiresConscious: z.boolean().optional(),
  when: ConditionSchema.optional(),
  modifiers: z.array(ModifierSchema).optional(),
  onEnter: z.array(EffectSchema).optional(),
  onTurnStart: z.array(EffectSchema).optional(),
  onTurnEnd: z.array(EffectSchema).optional(),
  oncePerTurn: z.boolean().optional(),
});

export const StatusDefSchema: z.ZodType<StatusDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  icon: z.string().optional(),
  groups: z.array(IdSchema).optional(),
  implies: z.array(ConditionNameSchema).optional(),
  modifiers: z.array(ModifierSchema).optional(),
  triggers: z.array(TriggerSchema).optional(),
  endsOn: z.array(StatusEndsOnSchema).optional(),
  stacking: z
    .strictObject({
      key: z.string().optional(),
      policy: z.enum(['replace', 'refresh', 'ignore', 'stackDuration', 'stackInstances']),
      priority: z.number().optional(),
    })
    .optional(),
  levels: z.strictObject({ max: z.number().int().min(1), onMax: z.array(EffectSchema).optional() }).optional(),
  aura: z
    .strictObject({ radius: DistanceSchema, affects: ConditionSchema, apply: IdSchema, los: z.boolean().optional() })
    .optional(),
  auras: z.array(AuraDefSchema).optional(),
  permanentBanish: z.boolean().optional(),
  visibility: z
    .strictObject({ portrait: z.boolean().optional(), log: z.boolean().optional(), overhead: z.boolean().optional() })
    .optional(),
});
