/**
 * Действия (документ 11 §6): нацеливание, разрешение, исходы, заклинания, варианты.
 * `ActionDefSchema` — полная запись бандла; `ActionExtensionSchema` — запись пака с `extends`
 * (недостающие поля берутся у базового действия при компиляции).
 */
import type { ActionDef, ActionLimit, ActionOutcomes, ActionResolution, SpellInfo, Targeting } from '@luprodo/rules';
import { z } from 'zod';
import {
  AbilitySchema,
  DcExprSchema,
  DistanceSchema,
  IdSchema,
  LocKeySchema,
  provenanceShape,
  SubjectSchema,
  ValueExprSchema,
} from './common';
import { ConditionSchema } from './conditions';
import { DurationSpecSchema, EffectSchema } from './effects';

export const ACTION_TAGS = ['attack', 'weapon', 'spell', 'cantrip', 'item', 'movement', 'harmful'] as const;
export const ATTACK_KINDS = ['meleeWeapon', 'rangedWeapon', 'meleeSpell', 'rangedSpell', 'unarmed'] as const;
export const AOE_SHAPES = ['sphere', 'cube', 'cone', 'line', 'cylinder', 'emanation'] as const;
export const SPELL_SCHOOLS = [
  'abjuration',
  'conjuration',
  'divination',
  'enchantment',
  'evocation',
  'illusion',
  'necromancy',
  'transmutation',
] as const;

const targetingUnion = z.union([
  z.strictObject({ type: z.literal('self') }),
  z.strictObject({
    type: z.literal('creature'),
    targetLife: z.enum(['dead', 'alive']).optional(),
    range: z.union([DistanceSchema, z.literal('touch'), z.literal('reach')]),
    count: ValueExprSchema.optional(),
    filter: ConditionSchema.optional(),
    distinct: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('point'), range: DistanceSchema }),
  z.strictObject({
    type: z.literal('area'),
    shape: z.enum(AOE_SHAPES),
    size: DistanceSchema,
    width: DistanceSchema.optional(),
    origin: z.enum(['self', 'point']),
    maxPoints: z.number().int().min(1).max(4).optional(),
    range: DistanceSchema.optional(),
    filter: ConditionSchema.optional(),
  }),
]);

export const TargetingSchema: z.ZodType<Targeting> = targetingUnion;
/** Выход схемы без аннотации `z.ZodType<Targeting>` — для проверки паритета с типом (test/parity.test.ts). */
export type TargetingSchemaOutput = z.output<typeof targetingUnion>;

const actionResolutionUnion = z.union([
  z.strictObject({
    kind: z.literal('attack'),
    attack: z.enum(ATTACK_KINDS),
    critMin: z.number().int().min(2).max(20).optional(),
    critDiceMultiplier: z.number().int().min(2).max(3).optional(),
  }),
  z.strictObject({
    kind: z.literal('save'),
    ability: AbilitySchema,
    dc: DcExprSchema,
    orAbility: AbilitySchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('check'),
    vs: z.strictObject({ who: SubjectSchema, ability: AbilitySchema, skill: z.string().optional() }),
  }),
  z.strictObject({
    kind: z.literal('abilityCheck'),
    ability: AbilitySchema,
    skill: z.string().optional(),
    dc: DcExprSchema,
  }),
  z.strictObject({ kind: z.literal('auto') }),
]);

export const ActionResolutionSchema: z.ZodType<ActionResolution> = actionResolutionUnion;
/** Выход схемы без аннотации `z.ZodType<ActionResolution>` — для проверки паритета с типом (test/parity.test.ts). */
export type ActionResolutionSchemaOutput = z.output<typeof actionResolutionUnion>;

const effects = z.array(EffectSchema);

export const ActionOutcomesSchema: z.ZodType<ActionOutcomes> = z.strictObject({
  once: effects.optional(),
  always: effects.optional(),
  onHit: effects.optional(),
  onCrit: effects.optional(),
  onMiss: effects.optional(),
  onSaveFail: effects.optional(),
  onSaveSuccess: z.union([effects, z.literal('half')]).optional(),
  onCheckSuccess: effects.optional(),
  onCheckFail: effects.optional(),
});

export const SpellInfoSchema: z.ZodType<SpellInfo> = z.strictObject({
  lists: z.array(z.string().min(1)).optional(),
  level: z.number().int().min(0).max(9),
  school: z.enum(SPELL_SCHOOLS),
  components: z.array(z.enum(['V', 'S', 'M'])).min(1),
  materialCostGp: z.number().nonnegative().optional(),
  materialConsumed: z.boolean().optional(),
  ritual: z.boolean().optional(),
  concentration: z.boolean().optional(),
  duration: DurationSpecSchema,
  upcast: z
    .strictObject({
      perSlotAbove: z
        .strictObject({
          damageDice: z.union([z.string(), z.number()]).optional(),
          targets: z.union([z.string(), z.number()]).optional(),
          duration: z.union([z.string(), z.number()]).optional(),
          radius: z.union([z.string(), z.number()]).optional(),
        })
        .refine((o) => Object.keys(o).length > 0, 'upcast.perSlotAbove is empty'),
    })
    .optional(),
  cantripScaling: z
    .strictObject({
      at: z.tuple([z.literal(5), z.literal(11), z.literal(17)]),
      damageDice: z.string().min(1).optional(),
      targets: z.number().int().positive().optional(),
    })
    .refine((x) => !!x.damageDice || !!x.targets)
    .optional(),
});

export const ActionLimitSchema: z.ZodType<ActionLimit> = z.union([
  z.strictObject({ per: z.enum(['turn', 'round', 'shortRest', 'longRest', 'combat']), count: z.number().int().min(1) }),
  z.strictObject({ recharge: z.tuple([z.number().int().min(1).max(6), z.number().int().min(1).max(6)]) }),
]);

export const EconomySchema = z.union([
  z.enum(['action', 'bonus', 'reaction', 'free']),
  z.strictObject({ movement: DistanceSchema }),
]);

export const ActionCostSchema = z.strictObject({
  res: IdSchema,
  amount: z.number().int().min(1),
  level: z.union([z.number().int().min(1).max(9), z.literal('chosenSlot')]).optional(),
});

/** Поля `ActionDef` без `variants` (вариант — частичный патч тех же полей). */
const actionCore = {
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  icon: z.string().optional(),
  extends: IdSchema.optional(),
  tags: z.array(z.enum(ACTION_TAGS)),
  economy: EconomySchema,
  apex: z
    .enum([
      'dimensionalTravel',
      'speedDisengage',
      'nightSpirit',
      'recovery',
      'natureMagician',
      'paladinAvatar',
      'greaterDivineIntervention',
      'metamagic',
    ])
    .optional(),
  costs: z.array(ActionCostSchema).optional(),
  requires: ConditionSchema.optional(),
  targeting: TargetingSchema,
  resolution: ActionResolutionSchema,
  outcomes: ActionOutcomesSchema,
  spell: SpellInfoSchema.optional(),
  limits: ActionLimitSchema.optional(),
  descriptionParams: z.record(z.string(), z.union([ValueExprSchema, DurationSpecSchema, DistanceSchema])).optional(),
  presentation: z
    .strictObject({ anim: z.string().optional(), vfx: z.string().optional(), sfx: z.string().optional() })
    .optional(),
};

export const ActionPatchSchema = z.strictObject(actionCore).partial();

const variant = z.strictObject({ id: IdSchema, name: LocKeySchema, patch: ActionPatchSchema });

export const ActionDefSchema: z.ZodType<ActionDef> = z.strictObject({
  ...actionCore,
  variants: z.array(variant).optional(),
});

/** Запись пака, наследующая другое действие: обязательны только id, имя, описание, происхождение и `extends`. */
export const ActionExtensionSchema = z
  .strictObject({ ...actionCore, variants: z.array(variant).optional() })
  .partial()
  .extend({
    ...provenanceShape,
    id: IdSchema,
    name: LocKeySchema,
    description: LocKeySchema,
    extends: IdSchema,
  });
