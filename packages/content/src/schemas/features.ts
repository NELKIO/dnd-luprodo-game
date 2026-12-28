/**
 * Фичи, реакции, ресурсы, классы, подклассы, предыстории, виды, таблицы и списки (документ 11 §8–§9).
 */
import type {
  BackgroundDef,
  ClassDef,
  ClassLevel,
  FeatureDef,
  ListDef,
  Provenance,
  ReactionDef,
  ResourceDef,
  ScaleTable,
  SpeciesDef,
  SubclassDef,
} from '@luprodo/rules';
import { z } from 'zod';
import { ActionCostSchema } from './actions';
import {
  AbilitySchema,
  DistanceSchema,
  IdSchema,
  LocKeySchema,
  provenanceShape,
  SizeSchema,
  ValueExprSchema,
  WeaponFilterSchema,
} from './common';
import { ConditionSchema } from './conditions';
import { EffectSchema } from './effects';
import { AuraDefSchema, ModifierSchema, TriggerLimitSchema, TriggerSchema } from './statuses';

export const FEATURE_ORIGINS = [
  'class',
  'subclass',
  'species',
  'background',
  'feat',
  'item',
  'status',
  'monster',
] as const;

const grantsShape = {
  actions: z.array(IdSchema).optional(),
  reactions: z.array(IdSchema).optional(),
};

export const FeatureDefSchema: z.ZodType<FeatureDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  origin: z.enum(FEATURE_ORIGINS),
  category: z.enum(['origin', 'general', 'fightingStyle', 'epicBoon']).optional(),
  minLevel: z.number().int().min(1).max(20).optional(),
  abilityOptions: z.array(AbilitySchema).min(1).optional(),
  modifiers: z.array(ModifierSchema).optional(),
  triggers: z.array(TriggerSchema).optional(),
  aura: AuraDefSchema.optional(),
  auras: z.array(AuraDefSchema).optional(),
  grants: z
    .strictObject({
      ...grantsShape,
      resources: z.array(z.strictObject({ res: IdSchema, max: ValueExprSchema })).optional(),
    })
    .optional(),
  toggle: z.strictObject({ defaultOn: z.boolean(), group: z.string().optional() }).optional(),
  hidden: z.boolean().optional(),
});

export const PIPELINE_WINDOWS = [
  'turnStart',
  'beforeAction',
  'beforeAttack',
  'afterRoll',
  'onHit',
  'beforeDamage',
  'afterDamage',
  'leftReach',
  'enteredReach',
  'reducedToZero',
] as const;

export const ReactionDefSchema: z.ZodType<ReactionDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema.optional(),
  icon: z.string().optional(),
  window: z.enum(PIPELINE_WINDOWS),
  minSlotLevel: z.number().int().min(1).max(9).optional(),
  scope: z.union([
    z.literal('self'),
    z.strictObject({ observerWithin: DistanceSchema, canSee: z.boolean().optional() }),
  ]),
  if: ConditionSchema,
  cost: z.array(ActionCostSchema),
  prompt: z.enum(['ask', 'auto', 'off']),
  usefulness: z.enum(['changesOutcome', 'always']).optional(),
  do: z.array(EffectSchema).min(1),
  limit: TriggerLimitSchema.optional(),
});

export const RechargeSchema = z.union([
  z.enum(['turn', 'shortRest', 'longRest', 'never']),
  z.strictObject({ dawn: z.literal(true) }),
  z.strictObject({ roll: z.string().min(1), on: z.array(z.number().int()).min(1) }),
]);

export const ResourceDefSchema: z.ZodType<ResourceDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema.optional(),
  max: ValueExprSchema,
  recharge: RechargeSchema,
  shortRestRestore: z.number().int().positive().optional(),
  levels: z.number().int().min(1).max(9).optional(),
  die: z.union([z.string().min(1), z.strictObject({ table: IdSchema })]).optional(),
  scope: z.enum(['character', 'party']).optional(),
  ui: z.strictObject({ panel: z.boolean(), hidden: z.boolean().optional() }).optional(),
});

const GrantSchema = z.union([
  z.strictObject({ feature: IdSchema }),
  z.strictObject({ resource: IdSchema, max: ValueExprSchema }),
  z.strictObject({ action: IdSchema }),
  z.strictObject({ modifier: ModifierSchema }),
]);

const ChoiceSchema = z.union([
  z.strictObject({ c: z.literal('mysticArcanum'), circle: z.literal([6, 7, 8, 9]), from: z.literal('warlockSpells') }),
  z.strictObject({ c: z.enum(['spellMastery', 'signatureSpells']), from: z.literal('wizardSpells').optional() }),
  z.strictObject({
    c: z.literal('feature'),
    from: IdSchema,
    count: z.number().int().min(1),
    id: IdSchema,
    replaceOn: z.enum(['levelUp', 'longRest']).optional(),
  }),
  z.strictObject({
    c: z.literal('spells'),
    from: IdSchema,
    count: z.number().int().min(1),
    maxLevel: z.number().int().min(0).max(9).optional(),
    prepared: z.boolean().optional(),
  }),
  z.strictObject({ c: z.enum(['skills', 'expertise']), from: IdSchema, count: z.number().int().min(1) }),
  z.strictObject({ c: z.literal('abilityScoreImprovement') }),
  z.strictObject({ c: z.literal('subclass') }),
  z.strictObject({
    c: z.literal('weaponMastery'),
    count: ValueExprSchema,
    kinds: WeaponFilterSchema,
    swapOn: z.literal('longRest'),
  }),
]);

export const ClassLevelSchema: z.ZodType<ClassLevel> = z.strictObject({
  level: z.number().int().min(1).max(20),
  grants: z.array(GrantSchema).optional(),
  choices: z.array(ChoiceSchema).optional(),
});

const ProficienciesSchema = z.strictObject({
  armor: z.array(z.string().min(1)),
  weapons: z.array(z.string().min(1)),
  tools: z.array(z.string().min(1)).optional(),
  skills: z.strictObject({ choose: z.number().int().min(0), from: IdSchema }),
});

const SpellcastingSchema = z.strictObject({
  ability: AbilitySchema,
  progression: z.enum(['full', 'half', 'third', 'pact']),
  prepared: z.enum(['list', 'book', 'known']),
});

export const ClassDefSchema: z.ZodType<ClassDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  hitDie: z.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)]),
  primary: z.array(AbilitySchema).min(1),
  saves: z.tuple([AbilitySchema, AbilitySchema]),
  proficiencies: ProficienciesSchema,
  spellcasting: SpellcastingSchema.optional(),
  subclassLevel: z.literal(3),
  levels: z.array(ClassLevelSchema),
  multiclass: z.strictObject({ requires: ConditionSchema, proficiencies: ProficienciesSchema.partial() }).optional(),
});

export const SubclassDefSchema: z.ZodType<SubclassDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  classId: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  spellcasting: SpellcastingSchema.optional(),
  levels: z.array(ClassLevelSchema),
});

export const BackgroundDefSchema: z.ZodType<BackgroundDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  abilities: z.tuple([AbilitySchema, AbilitySchema, AbilitySchema]),
  originFeat: IdSchema,
  skills: z.tuple([z.string().min(1), z.string().min(1)]),
  tool: z.string().min(1),
  equipment: z.strictObject({ packages: z.array(IdSchema), orGold: z.number().int().min(0) }),
});

export const SpeciesDefSchema: z.ZodType<SpeciesDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  size: z.array(SizeSchema).min(1),
  speed: DistanceSchema,
  traits: z.array(IdSchema),
  lineage: z.strictObject({ from: IdSchema }).optional(),
});

const scaleTableShape = {
  id: IdSchema,
  points: z
    .array(z.strictObject({ at: z.number().int().min(0).max(30), value: z.union([z.number(), z.string().min(1)]) }))
    .min(1),
};
export const ScaleTableSchema: z.ZodType<ScaleTable> = z.strictObject(scaleTableShape);
export const ScaleTableRecordSchema: z.ZodType<ScaleTable & Provenance> = z.strictObject({
  ...scaleTableShape,
  ...provenanceShape,
});

const listShape = { id: IdSchema, items: z.array(z.string().min(1)) };
export const ListDefSchema: z.ZodType<ListDef> = z.strictObject(listShape);
export const ListDefRecordSchema: z.ZodType<ListDef & Provenance> = z.strictObject({
  ...listShape,
  ...provenanceShape,
});
