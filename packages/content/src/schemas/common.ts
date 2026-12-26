/**
 * Общие zod-схемы: перечисления, дистанции, выражения значений и Сл, происхождение записи.
 * Схемы зеркалят типы `@luprodo/rules` (`types/core.ts`); аннотация `z.ZodType<T>` проверяет, что выход схемы
 * присваивается типу. Объекты строгие (`strictObject`): опечатка в поле данных — ошибка, а не тихий пропуск.
 */
import type {
  Ability,
  ContentLicense,
  DamageType,
  DcExpr,
  DcTier,
  Distance,
  PackId,
  Size,
  Subject,
  ValueExpr,
  Vec2,
  Vec3,
  WeaponFilter,
} from '@luprodo/rules';
import { z } from 'zod';

export const ABILITY_VALUES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const satisfies readonly Ability[];
export const AbilitySchema = z.enum(ABILITY_VALUES);

export const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const satisfies readonly DamageType[];
export const DamageTypeSchema = z.enum(DAMAGE_TYPES);

export const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const satisfies readonly Size[];
export const SizeSchema = z.enum(SIZES);

export const CONDITION_NAMES = [
  'blinded',
  'charmed',
  'deafened',
  'exhaustion',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
] as const;
export const ConditionNameSchema = z.enum(CONDITION_NAMES);

export const SKILLS = [
  'acrobatics',
  'animalHandling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleightOfHand',
  'stealth',
  'survival',
] as const;

export const SUBJECTS = [
  'self',
  'target',
  'source',
  'observer',
  'attacker',
  'defender',
  'caster',
] as const satisfies readonly Subject[];
export const SubjectSchema = z.enum(SUBJECTS);

export const PACK_IDS = [
  'core-srd521',
  'original',
  'homerules-bg3style',
  'extended-2024',
  'campaign-stage0',
] as const satisfies readonly PackId[];
export const PackIdSchema = z.enum(PACK_IDS);

export const LICENSES = [
  'CC-BY-4.0',
  'OGL-1.0a',
  'proprietary-internal',
  'project',
] as const satisfies readonly ContentLicense[];
export const LicenseSchema = z.enum(LICENSES);

/** Непустой идентификатор или ключ (ссылки проверяет резолвер, не схема). */
export const IdSchema = z.string().min(1);
export const LocKeySchema = z.string().min(1);

/** Поля происхождения (`Provenance`) — подмешиваются в схемы записей. */
export const provenanceShape = {
  source: z.string().min(1),
  license: LicenseSchema,
  pack: PackIdSchema.optional(),
};

const finite = z.number().refine(Number.isFinite, 'expected a finite number');

export const DistanceSchema: z.ZodType<Distance> = z.union([
  z.strictObject({ m: finite }),
  z.strictObject({ ft: finite }),
]);

export const Vec2Schema: z.ZodType<Vec2> = z.strictObject({ x: finite, z: finite });
export const Vec3Schema: z.ZodType<Vec3> = z.strictObject({ x: finite, y: finite, z: finite });

export const ValueExprSchema: z.ZodType<ValueExpr> = z.lazy(() =>
  z.union([
    finite,
    z.strictObject({ dice: z.string().min(1) }),
    z.strictObject({
      abilityMod: z.union([AbilitySchema, z.literal('spellcasting'), z.literal('attack')]),
      of: SubjectSchema.optional(),
    }),
    z.strictObject({ pb: SubjectSchema }),
    z.strictObject({
      level: z.union([z.literal('character'), z.strictObject({ class: IdSchema })]),
      of: SubjectSchema.optional(),
    }),
    z.strictObject({
      table: IdSchema,
      by: z.union([
        z.literal('characterLevel'),
        z.literal('slotLevel'),
        z.strictObject({ classLevel: IdSchema }),
        z.strictObject({ abilityMod: AbilitySchema }),
      ]),
    }),
    z.strictObject({ weaponDamage: z.enum(['main', 'off']) }),
    z.strictObject({ sum: z.array(ValueExprSchema) }),
    z.strictObject({ mul: z.tuple([ValueExprSchema, finite]) }),
    z.strictObject({ half: ValueExprSchema }),
    z.strictObject({ max: z.array(ValueExprSchema).min(1) }),
    z.strictObject({ min: z.array(ValueExprSchema).min(1) }),
    z.strictObject({ resourceDie: IdSchema }),
    z.strictObject({ slotLevel: z.literal(true) }),
    z.strictObject({ resource: IdSchema, of: SubjectSchema.optional() }),
  ]),
);

export const DC_TIERS = [
  'veryEasy',
  'easy',
  'medium',
  'hard',
  'veryHard',
  'nearlyImpossible',
] as const satisfies readonly DcTier[];

export const DcExprSchema: z.ZodType<DcExpr> = z.union([
  z.number().int().min(1).max(40),
  z.strictObject({ spellSave: SubjectSchema }),
  z.strictObject({
    formula: z.enum(['weaponMastery', 'maneuver', 'focus', 'telekinetic', 'strength', 'dexterity', 'psionic']),
    of: SubjectSchema.optional(),
  }),
  z.strictObject({ tier: z.enum(DC_TIERS) }),
]);

export const WEAPON_PROPERTIES = [
  'ammunition',
  'finesse',
  'heavy',
  'light',
  'loading',
  'range',
  'reach',
  'thrown',
  'twoHanded',
  'versatile',
] as const;
export const WeaponPropertySchema = z.enum(WEAPON_PROPERTIES);

export const WEAPON_MASTERIES = ['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex'] as const;
export const WeaponMasterySchema = z.enum(WEAPON_MASTERIES);

export const WeaponFilterSchema: z.ZodType<WeaponFilter> = z.strictObject({
  category: z.array(z.enum(['simple', 'martial'])).optional(),
  range: z.enum(['melee', 'ranged']).optional(),
  properties: z.array(WeaponPropertySchema).optional(),
  kinds: z.array(IdSchema).optional(),
});
