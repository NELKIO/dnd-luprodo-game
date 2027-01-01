/**
 * Предметы, шаблоны существ, поверхности, объекты карты, диалоги, карты, сценарии и домашние правила.
 */
import type {
  CreatureTemplate,
  DialogueDef,
  DialogueNode,
  EquipSlot,
  HazardDef,
  HouseRuleDef,
  HouseRules,
  ItemDef,
  MapDef,
  PropDef,
  Provenance,
  ScenarioDef,
  StoryEffect,
} from '@luprodo/rules';
import { WEATHER_IDS } from '@luprodo/rules';
import { z } from 'zod';
import {
  AbilitySchema,
  DamageTypeSchema,
  DcExprSchema,
  DistanceSchema,
  IdSchema,
  LocKeySchema,
  provenanceShape,
  SizeSchema,
  Vec2Schema,
  Vec3Schema,
  WeaponMasterySchema,
  WeaponPropertySchema,
} from './common';
import { ConditionSchema } from './conditions';
import { DurationSpecSchema, EffectSchema, HAZARD_REACTIONS } from './effects';
import { RechargeSchema } from './features';
import { ModifierSchema } from './statuses';

export const EQUIP_SLOTS = [
  'head',
  'cloak',
  'body',
  'hands',
  'feet',
  'neck',
  'ring1',
  'ring2',
  'mainHand',
  'offHand',
  'ranged',
] as const satisfies readonly EquipSlot[];
export const EquipSlotSchema = z.enum(EQUIP_SLOTS);

export const ITEM_KINDS = [
  'weapon',
  'armor',
  'shield',
  'gear',
  'tool',
  'consumable',
  'ammo',
  'focus',
  'key',
  'treasure',
  'wondrous',
] as const;

export const ItemDefSchema: z.ZodType<ItemDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  icon: z.string().optional(),
  kind: z.enum(ITEM_KINDS),
  slots: z.array(EquipSlotSchema).optional(),
  rarity: z.enum(['common', 'uncommon', 'rare', 'veryRare', 'legendary', 'artifact']).optional(),
  weightLb: z.number().min(0).optional(),
  costCp: z.number().int().min(0).optional(),
  currencyCp: z.number().int().min(0).optional(),
  weapon: z
    .strictObject({
      kind: IdSchema,
      category: z.enum(['simple', 'martial']),
      range: z.enum(['melee', 'ranged']),
      damage: z.string().min(1),
      damageType: DamageTypeSchema,
      properties: z.array(WeaponPropertySchema),
      versatile: z.string().min(1).optional(),
      rangeNormal: DistanceSchema.optional(),
      rangeLong: DistanceSchema.optional(),
      ammo: z.enum(['arrow', 'bolt', 'bullet', 'needle']).optional(),
      mastery: WeaponMasterySchema,
    })
    .optional(),
  armor: z
    .strictObject({
      category: z.enum(['light', 'medium', 'heavy']),
      base: z.number().int().min(10),
      maxDex: z.number().int().min(0).optional(),
      strReq: z.number().int().optional(),
      stealthDisadvantage: z.boolean().optional(),
    })
    .optional(),
  shield: z.strictObject({ bonus: z.number().int() }).optional(),
  modifiers: z.array(ModifierSchema).optional(),
  use: z
    .strictObject({ action: IdSchema, altActions: z.array(IdSchema).optional(), consume: z.boolean().optional() })
    .optional(),
  charges: z.strictObject({ max: z.number().int().min(1), recharge: RechargeSchema.optional() }).optional(),
  key: z.strictObject({ props: z.array(IdSchema).min(1) }).optional(),
  attunement: z.boolean().optional(),
});

const AbilitiesSchema = z.strictObject({
  str: z.number().int().min(1).max(30),
  dex: z.number().int().min(1).max(30),
  con: z.number().int().min(1).max(30),
  int: z.number().int().min(1).max(30),
  wis: z.number().int().min(1).max(30),
  cha: z.number().int().min(1).max(30),
});

const SENSES = ['darkvision', 'blindsight', 'tremorsense', 'truesight'] as const;

const equipmentShape = Object.fromEntries(EQUIP_SLOTS.map((s) => [s, IdSchema.optional()])) as Record<
  EquipSlot,
  z.ZodOptional<typeof IdSchema>
>;

export const CreatureTemplateSchema: z.ZodType<CreatureTemplate> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema.optional(),
  kind: z.enum(['character', 'monster', 'npc']),
  size: SizeSchema,
  creatureType: IdSchema,
  abilities: AbilitiesSchema,
  speed: DistanceSchema,
  classes: z
    .array(
      z.strictObject({
        classId: IdSchema,
        subclassId: IdSchema.optional(),
        level: z.number().int().min(1).max(20),
        hitDiceSpent: z.number().int().min(0).optional(),
      }),
    )
    .optional(),
  species: IdSchema.optional(),
  background: IdSchema.optional(),
  weaponMasteries: z.array(IdSchema).optional(),
  resilientAbility: AbilitySchema.optional(),
  telekineticAbility: AbilitySchema.optional(),
  spellbook: z.array(IdSchema).optional(),
  mysticArcanum: z
    .strictObject({ 6: IdSchema.optional(), 7: IdSchema.optional(), 8: IdSchema.optional(), 9: IdSchema.optional() })
    .optional(),
  signatureSpells: z
    .array(IdSchema)
    .length(2)
    .refine((xs) => xs[0] !== xs[1])
    .optional(),
  epicBoonIds: z
    .array(IdSchema)
    .refine((xs) => new Set(xs).size === xs.length)
    .optional(),
  irresistibleAbility: z.enum(['str', 'dex']).optional(),
  energyResistances: z
    .array(DamageTypeSchema)
    .length(2)
    .refine((xs) => xs[0] !== xs[1] && xs.every((t) => !['bludgeoning', 'piercing', 'slashing', 'force'].includes(t)))
    .optional(),
  spellMastery: z.strictObject({ 1: IdSchema, 2: IdSchema }).optional(),
  preparedSpells: z.array(IdSchema).optional(),
  cr: z.number().min(0).optional(),
  xp: z.number().int().min(0).optional(),
  ac: z.strictObject({ value: z.number().int().min(1), note: LocKeySchema.optional() }).optional(),
  hp: z.strictObject({ max: z.number().int().min(1), dice: z.string().min(1).optional() }),
  proficiencies: z.strictObject({
    saves: z.array(AbilitySchema),
    skills: z.record(z.string(), z.union([z.literal(1), z.literal(2)])),
    weapons: z.array(z.string().min(1)),
    armor: z.array(z.string().min(1)),
  }),
  features: z.array(IdSchema).optional(),
  actions: z.array(IdSchema).optional(),
  reactions: z.array(IdSchema).optional(),
  resources: z
    .record(
      z.string(),
      z.strictObject({
        current: z.number().int().min(0),
        max: z.number().int().min(0),
        byLevel: z.array(z.number().int().min(0)).max(9).optional(),
        byLevelMax: z.array(z.number().int().min(0)).max(9).optional(),
      }),
    )
    .optional(),
  equipment: z.strictObject(equipmentShape).optional(),
  inventory: z.array(IdSchema).optional(),
  spellcasting: z.strictObject({ ability: AbilitySchema }).optional(),
  immunities: z.array(DamageTypeSchema).optional(),
  conditionImmunities: z.array(IdSchema).optional(),
  senses: z.array(z.strictObject({ sense: z.enum(SENSES), range: DistanceSchema })).optional(),
  summonScaling: z
    .strictObject({
      baseSlotLevel: z.number().int().min(1).max(9),
      hpPerSlotAbove: z.number().int().min(0).optional(),
      acPerSlotAbove: z.number().int().min(0).optional(),
      multiattackHalfSlotLevel: z.boolean().optional(),
    })
    .optional(),
  tags: z.array(IdSchema).optional(),
  modelKey: z.string().min(1),
  portrait: z.string().optional(),
});

export const HazardDefSchema: z.ZodType<HazardDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  layer: z.enum(['ground', 'cloud']),
  blocksSight: z.boolean().optional(),
  blocksMovement: z.boolean().optional(),
  blocksProjectiles: z.boolean().optional(),
  magicalDarkness: z.boolean().optional(),
  oncePerTurn: z.boolean().optional(),
  difficultTerrain: z.boolean().optional(),
  onEnter: z.array(EffectSchema).optional(),
  onTurnStart: z.array(EffectSchema).optional(),
  onTurnEnd: z.array(EffectSchema).optional(),
  ownerTurnStages: z.array(z.array(EffectSchema)).min(1).optional(),
  modifiers: z.array(ModifierSchema).optional(),
  transforms: z.partialRecord(z.enum(HAZARD_REACTIONS), z.union([IdSchema, z.null()])).optional(),
  duration: DurationSpecSchema.optional(),
});

export const COVER_LEVELS = ['half', 'threeQuarters', 'full'] as const;

export const PropDefSchema: z.ZodType<PropDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  name: LocKeySchema,
  description: LocKeySchema,
  cover: z.enum(COVER_LEVELS).optional(),
  passableWhenOpen: z.boolean().optional(),
  breakable: z
    .strictObject({
      ac: z.number().int().min(1),
      hp: z.number().int().min(1),
      breakOn: z
        .strictObject({
          damageTypes: z.array(DamageTypeSchema).optional(),
          minDamage: z.number().int().min(1).optional(),
        })
        .optional(),
      burst: IdSchema.optional(),
    })
    .optional(),
});

// ─── Диалоги ────────────────────────────────────────────────────────────────

const storyEffectUnion = z.union([
  z.strictObject({ e: z.literal('setFlag'), flag: IdSchema, value: z.union([z.boolean(), z.number(), z.string()]) }),
  z.strictObject({
    e: z.literal('giveItem'),
    item: IdSchema,
    to: z.enum(['actor', 'leader']).optional(),
    count: z.number().int().min(1).optional(),
  }),
  z.strictObject({ e: z.literal('startCombat'), encounter: IdSchema, ambush: z.boolean().optional() }),
  z.strictObject({ e: z.literal('removeEntity'), entity: IdSchema }),
  z.strictObject({ e: z.literal('spawn'), entity: IdSchema }),
  z.strictObject({ e: z.literal('despawn'), entity: IdSchema }),
  z.strictObject({
    e: z.literal('heal'),
    amount: z.number().int().positive(),
    to: z.enum(['actor', 'leader']).optional(),
  }),
  z.strictObject({
    e: z.literal('applyStatus'),
    status: IdSchema,
    duration: DurationSpecSchema.optional(),
    to: z.enum(['actor', 'leader']).optional(),
  }),
  z.strictObject({ e: z.literal('xp'), amount: z.number().int().min(0) }),
  z.strictObject({ e: z.literal('endScene'), outcome: IdSchema }),
]);

export const StoryEffectSchema: z.ZodType<StoryEffect> = storyEffectUnion;
/** Выход схемы без аннотации `z.ZodType<StoryEffect>` — для проверки паритета с типом (test/parity.test.ts). */
export type StoryEffectSchemaOutput = z.output<typeof storyEffectUnion>;

const dialogueNodeUnion = z.union([
  z.strictObject({ kind: z.literal('line'), speaker: IdSchema, text: LocKeySchema, next: IdSchema }),
  z.strictObject({
    kind: z.literal('choice'),
    speaker: IdSchema.optional(),
    text: LocKeySchema.optional(),
    options: z
      .array(z.strictObject({ id: IdSchema, text: LocKeySchema, next: IdSchema, if: ConditionSchema.optional() }))
      .min(1),
  }),
  z.strictObject({
    kind: z.literal('check'),
    ability: AbilitySchema,
    skill: z.string().optional(),
    dc: DcExprSchema,
    who: z.enum(['actor', 'leader', 'bestParty']).optional(),
    onSuccess: IdSchema,
    onFail: IdSchema,
  }),
  z.strictObject({ kind: z.literal('effect'), effects: z.array(StoryEffectSchema).min(1), next: IdSchema }),
  z.strictObject({ kind: z.literal('end'), effects: z.array(StoryEffectSchema).optional() }),
]);

export const DialogueNodeSchema: z.ZodType<DialogueNode> = dialogueNodeUnion;
/** Выход схемы без аннотации `z.ZodType<DialogueNode>` — для проверки паритета с типом (test/parity.test.ts). */
export type DialogueNodeSchemaOutput = z.output<typeof dialogueNodeUnion>;

export const DialogueDefSchema: z.ZodType<DialogueDef> = z.strictObject({
  ...provenanceShape,
  id: IdSchema,
  start: IdSchema,
  requiresPartyItem: IdSchema.optional(),
  nodes: z.record(z.string(), DialogueNodeSchema),
});

// ─── Карты ──────────────────────────────────────────────────────────────────

const BrushSchema = z.strictObject({
  id: IdSchema,
  kind: z.enum(['floor', 'platform', 'ramp', 'stairs', 'wall', 'pillar', 'block', 'rubble']),
  min: Vec3Schema,
  max: Vec3Schema,
  rotY: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
  material: z.string().min(1),
  tags: z.array(z.string().min(1)).optional(),
});

const PropStateSchema = z.strictObject({
  open: z.boolean().optional(),
  locked: z.boolean().optional(),
  destroyed: z.boolean().optional(),
  lootIds: z.array(IdSchema).optional(),
});

const MapPropSchema = z.strictObject({
  id: IdSchema,
  kind: IdSchema,
  pos: Vec3Schema,
  rotY: z.number().refine(Number.isFinite, 'rotY must be finite'),
  blocks: z.strictObject({ min: Vec3Schema, max: Vec3Schema }).optional(),
  interact: z.array(z.enum(['open', 'loot', 'pickLock', 'climb', 'use'])).optional(),
  state: PropStateSchema.optional(),
  hazardOnBreak: IdSchema.optional(),
  lockDc: z.number().int().min(1).max(30).optional(),
  lootTable: IdSchema.optional(),
});

export const WeatherIdSchema = z.enum(WEATHER_IDS);
export const FieldPatchSchema = z.strictObject({
  id: IdSchema,
  kind: z.enum(['water', 'exposed', 'petals', 'light']),
  x0: z.number(),
  x1: z.number(),
  z0: z.number(),
  z1: z.number(),
  floorY: z.number(),
  disabledBy: IdSchema.optional(),
});
export const DeviceDefSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('drain'), prop: IdSchema, patch: IdSchema }),
  z.strictObject({ kind: z.literal('relay'), prop: IdSchema, exit: Vec3Schema }),
  z.strictObject({ kind: z.literal('quench'), prop: IdSchema, anchor: IdSchema }),
]);
export const PatternDefSchema = z.strictObject({
  id: IdSchema,
  action: IdSchema,
  anchors: z.array(IdSchema).min(1).max(4),
});
export const FieldDefSchema = z.strictObject({
  weather: WeatherIdSchema,
  allowed: z.array(WeatherIdSchema).min(1),
  patches: z.array(FieldPatchSchema).max(32),
  anchors: z.array(z.strictObject({ id: IdSchema, at: Vec3Schema })).max(16),
  devices: z.array(DeviceDefSchema),
  lair: z.strictObject({ ownerTemplate: IdSchema, patterns: z.array(PatternDefSchema).min(1) }).optional(),
  stormAction: IdSchema.optional(),
});
export type FieldDefSchemaOutput = z.output<typeof FieldDefSchema>;

const mapShape = {
  field: FieldDefSchema.optional(),
  id: IdSchema,
  name: LocKeySchema,
  size: z.strictObject({ w: z.number().positive(), d: z.number().positive() }),
  cell: z.literal(0.5),
  ceilingY: z.number().positive().optional(),
  brushes: z.array(BrushSchema),
  props: z.array(MapPropSchema),
  spawns: z.array(
    z.strictObject({
      id: IdSchema,
      entityTemplate: IdSchema,
      pos: Vec3Schema,
      facing: z.number().refine(Number.isFinite, 'facing must be finite'),
      faction: z.enum(['party', 'hostile', 'neutral']),
      hidden: z.boolean().optional(),
    }),
  ),
  zones: z.array(
    z.strictObject({
      id: IdSchema,
      kind: z.enum(['trigger', 'exit', 'cameraBounds']),
      poly: z.array(Vec2Schema).min(3),
    }),
  ),
  lighting: z.strictObject({
    timeOfDay: z.enum(['dawn', 'day', 'dusk', 'night']),
    sunDir: Vec3Schema.optional(),
    fog: z.number().min(0).optional(),
    mood: z.string().optional(),
  }),
  climbLinks: z
    .array(z.strictObject({ from: Vec3Schema, to: Vec3Schema, kind: z.enum(['ladder', 'jump']) }))
    .optional(),
};
export const MapDefSchema: z.ZodType<MapDef> = z.strictObject(mapShape);
export const MapDefRecordSchema: z.ZodType<MapDef & Provenance> = z.strictObject({ ...mapShape, ...provenanceShape });

// ─── Сценарии и домашние правила ────────────────────────────────────────────

export const HOUSE_RULE_IDS = [
  'highGroundAdvantage',
  'bonusActionPotions',
  'shoveAsBonusAction',
  'jumpAsBonusAction',
  'helpRevivesDowned',
  'karmicDice',
  'nat20AutoSuccessChecks',
] as const satisfies readonly (keyof HouseRules)[];

const houseRulesPartial = z.strictObject(
  Object.fromEntries(HOUSE_RULE_IDS.map((k) => [k, z.boolean().optional()])) as Record<
    keyof HouseRules,
    z.ZodOptional<z.ZodBoolean>
  >,
);

const scenarioShape = {
  id: IdSchema,
  mapId: IdSchema,
  party: z.array(z.strictObject({ templateId: IdSchema, spawnId: IdSchema, controller: z.string().min(1) })).min(1),
  npcs: z.array(
    z.strictObject({ templateId: IdSchema, spawnId: IdSchema, faction: z.enum(['party', 'hostile', 'neutral']) }),
  ),
  encounters: z.record(
    z.string(),
    z.strictObject({
      spawnIds: z.array(IdSchema).min(1),
      ambushSpawnIds: z.array(IdSchema).optional(),
      field: z.strictObject({ weather: WeatherIdSchema.optional(), owner: IdSchema.optional() }).optional(),
      afterVictory: z.strictObject({ dialogue: IdSchema, camp: IdSchema.optional() }).optional(),
    }),
  ),
  dialogues: z.array(IdSchema),
  startDialogue: IdSchema.optional(),
  zoneTriggers: z
    .array(
      z.strictObject({
        zone: IdSchema,
        dialogue: IdSchema,
        once: z.boolean().optional(),
        effects: z.array(StoryEffectSchema).optional(),
      }),
    )
    .optional(),
  houseRules: houseRulesPartial.optional(),
};
export const ScenarioDefSchema: z.ZodType<ScenarioDef> = z.strictObject(scenarioShape);
export const ScenarioDefRecordSchema: z.ZodType<ScenarioDef & Provenance> = z.strictObject({
  ...scenarioShape,
  ...provenanceShape,
});

export const HouseRuleDefSchema: z.ZodType<HouseRuleDef> = z.strictObject({
  ...provenanceShape,
  id: z.enum(HOUSE_RULE_IDS),
  name: LocKeySchema,
  description: LocKeySchema,
  default: z.boolean(),
  swaps: z.array(z.strictObject({ replace: IdSchema, with: IdSchema })).optional(),
});
