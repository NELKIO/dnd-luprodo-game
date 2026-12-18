/**
 * Zod-схемы контента — зеркало типов `@luprodo/rules/types/content.ts`.
 * `RECORD_SCHEMAS` — схема записи бандла по разделу: у типов без `Provenance` (карты, сценарии, таблицы, списки,
 * макро-условия) происхождение лежит рядом с полями записи и тоже обязательно.
 */
import type { z } from 'zod';
import { ActionDefSchema } from './actions';
import { ConditionDefRecordSchema } from './conditions';
import {
  BackgroundDefSchema,
  ClassDefSchema,
  FeatureDefSchema,
  ListDefRecordSchema,
  ReactionDefSchema,
  ResourceDefSchema,
  ScaleTableRecordSchema,
  SpeciesDefSchema,
  SubclassDefSchema,
} from './features';
import { StatusDefSchema } from './statuses';
import {
  CreatureTemplateSchema,
  DialogueDefSchema,
  HazardDefSchema,
  HouseRuleDefSchema,
  ItemDefSchema,
  MapDefRecordSchema,
  PropDefSchema,
  ScenarioDefRecordSchema,
} from './world';

export * from './actions';
export * from './common';
export * from './conditions';
export * from './effects';
export * from './features';
export * from './statuses';
export * from './world';

/** Разделы бандла с записями (все, кроме `loc`). */
export const SECTIONS = [
  'actions',
  'statuses',
  'features',
  'reactions',
  'resources',
  'classes',
  'subclasses',
  'backgrounds',
  'species',
  'items',
  'creatures',
  'hazards',
  'scaleTables',
  'lists',
  'conditionDefs',
  'dialogues',
  'maps',
  'scenarios',
  'houseRules',
  'props',
] as const;

export type Section = (typeof SECTIONS)[number];

export const RECORD_SCHEMAS: Record<Section, z.ZodType> = {
  actions: ActionDefSchema,
  statuses: StatusDefSchema,
  features: FeatureDefSchema,
  reactions: ReactionDefSchema,
  resources: ResourceDefSchema,
  classes: ClassDefSchema,
  subclasses: SubclassDefSchema,
  backgrounds: BackgroundDefSchema,
  species: SpeciesDefSchema,
  items: ItemDefSchema,
  creatures: CreatureTemplateSchema,
  hazards: HazardDefSchema,
  scaleTables: ScaleTableRecordSchema,
  lists: ListDefRecordSchema,
  conditionDefs: ConditionDefRecordSchema,
  dialogues: DialogueDefSchema,
  maps: MapDefRecordSchema,
  scenarios: ScenarioDefRecordSchema,
  houseRules: HouseRuleDefSchema,
  props: PropDefSchema,
};
