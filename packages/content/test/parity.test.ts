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
  DeviceDef,
  DialogueNode,
  Effect,
  EventType,
  FieldDef,
  FieldPatch,
  Modifier,
  PatternDef,
  Predicate,
  RollSelector,
  StatusEndsOn,
  StoryEffect,
  Targeting,
  Trigger,
  WeatherId,
} from '@luprodo/rules';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  type ActionResolutionSchemaOutput,
  type DialogueNodeSchemaOutput,
  type EffectSchemaOutput,
  EVENT_TYPES,
  loadBundle,
  type ModifierSchemaOutput,
  type PredicateSchemaOutput,
  type RollSelectorSchemaOutput,
  STAGE0_PACKS,
  type StatusEndsOnSchemaOutput,
  type StoryEffectSchemaOutput,
  type TargetingSchemaOutput,
  type TriggerSchemaOutput,
  validateBundle,
} from '../src';
import {
  ActionDefSchema,
  ActionResolutionSchema,
  ClassLevelSchema,
  ConditionSchema,
  CreatureTemplateSchema,
  EffectSchema,
  FeatureDefSchema,
  FieldDefSchema,
  type FieldDefSchemaOutput,
  SpellInfoSchema,
  TargetingSchema,
} from '../src/schemas';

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

  it('accepts circle IX contracts but rejects invalid tiers and excessive area counts', () => {
    const spell = { level: 9, school: 'evocation', components: ['V'], duration: 'instant' };
    expect(SpellInfoSchema.safeParse(spell).success).toBe(true);
    expect(SpellInfoSchema.safeParse({ ...spell, level: 10 }).success).toBe(false);
    expect(
      ClassLevelSchema.safeParse({ level: 17, choices: [{ c: 'mysticArcanum', from: 'warlockSpells', circle: 9 }] })
        .success,
    ).toBe(true);
    expect(ClassLevelSchema.safeParse({ level: 18, choices: [{ c: 'spellMastery' }] }).success).toBe(true);
    expect(ClassLevelSchema.safeParse({ level: 20, choices: [{ c: 'signatureSpells' }] }).success).toBe(true);
    expect(ClassLevelSchema.safeParse({ level: 21 }).success).toBe(false);
    expect(TargetingSchema.safeParse({ type: 'creature', targetLife: 'dead', range: 'touch' }).success).toBe(true);
    expect(EffectSchema.safeParse({ e: 'revive', amount: { dice: '4d10' } }).success).toBe(true);
    const area = { type: 'area', shape: 'sphere', origin: 'point', size: { ft: 40 }, maxPoints: 4 };
    expect(TargetingSchema.safeParse(area).success).toBe(true);
    expect(TargetingSchema.safeParse({ ...area, maxPoints: 5 }).success).toBe(false);
    expect(
      ActionResolutionSchema.safeParse({ kind: 'attack', attack: 'meleeSpell', critMin: 18, critDiceMultiplier: 3 })
        .success,
    ).toBe(true);
    for (const e of ['extraTurns', 'powerWordKill', 'powerWordHeal', 'massHeal', 'partyRestoration'])
      expect(EffectSchema.safeParse({ e }).success).toBe(true);
  });

  it('validates Epic Boons, apex variants, material restrictions and reaction-only Signature Spells', () => {
    const bundle = loadBundle(STAGE0_PACKS);
    const wizard = Object.values(bundle.creatures).find((c) => c.classes?.some((cl) => cl.classId === 'wizard'));
    const dash = bundle.actions.dash;
    const asi = bundle.features.asi;
    if (!wizard || !dash || !asi) throw Error('missing character or action fixture');
    const boon = { ...asi, category: 'epicBoon', minLevel: 19, abilityOptions: ['str', 'dex'] };
    expect(FeatureDefSchema.safeParse(boon).success).toBe(true);
    expect(FeatureDefSchema.safeParse({ ...boon, abilityOptions: ['luck'] }).success).toBe(false);
    const variant = { id: 'convert', name: dash.name, patch: { apex: 'natureMagician' } };
    expect(ActionDefSchema.safeParse({ ...dash, apex: 'recovery', variants: [variant] }).success).toBe(true);
    expect(ActionDefSchema.safeParse({ ...dash, variants: [{ ...variant, patch: { apex: 'unknown' } }] }).success).toBe(
      false,
    );
    const material = { ...bundle.actions.fireball?.spell, materialCostGp: 100, materialConsumed: true };
    expect(SpellInfoSchema.safeParse(material).success).toBe(true);
    expect(SpellInfoSchema.safeParse({ ...material, materialCostGp: -1 }).success).toBe(false);
    const book = ['fireball', 'counterspell'];
    const template = { ...wizard, classes: [{ classId: 'wizard', level: 20 }], spellbook: book, signatureSpells: book };
    expect(CreatureTemplateSchema.safeParse({ ...template, energyResistances: ['cold', 'fire'] }).success).toBe(true);
    for (const pair of [['cold', 'cold'], ['fire', 'force'], ['cold'], ['acid', 'piercing']])
      expect(CreatureTemplateSchema.safeParse({ ...template, energyResistances: pair }).success).toBe(false);
    expect(CreatureTemplateSchema.safeParse({ ...template, signatureSpells: ['fireball', 'fireball'] }).success).toBe(
      false,
    );
    bundle.creatures[wizard.id] = template;
    expect(validateBundle(bundle).errors).toEqual([]);
    template.spellbook = ['fireball'];
    expect(validateBundle(bundle).errors).toContainEqual(
      expect.objectContaining({ code: 'spellChoice', path: expect.stringMatching(/signatureSpells\.1$/) }),
    );
  });

  it('окончание статуса, триггер и события: поля и значения совпадают', () => {
    expectTypeOf<FieldGaps<StatusEndsOn, StatusEndsOnSchemaOutput>>().toBeNever();
    expectTypeOf<FieldGaps<Trigger, TriggerSchemaOutput>>().toBeNever();
    expectTypeOf<Exclude<EventType, (typeof EVENT_TYPES)[number]>>().toBeNever();
    expect(new Set(EVENT_TYPES).size).toBe(EVENT_TYPES.length);
  });

  it('field and flag contracts are strict, including nested devices and anchor limits', () => {
    type Field = FieldDefSchemaOutput;
    expectTypeOf<FieldGaps<FieldDef, Field>>().toBeNever();
    expectTypeOf<FieldGaps<FieldPatch, Field['patches'][number]>>().toBeNever();
    expectTypeOf<Gaps<DeviceDef, Field['devices'][number], 'kind'>>().toBeNever();
    expectTypeOf<FieldGaps<PatternDef, NonNullable<Field['lair']>['patterns'][number]>>().toBeNever();
    expectTypeOf<WeatherId>().toEqualTypeOf<Field['weather']>();
    const field = { weather: 'rain', allowed: ['rain'], patches: [], devices: [], anchors: [] };
    expect(FieldDefSchema.safeParse(field).success).toBe(true);
    expect(
      FieldDefSchema.safeParse({ ...field, devices: [{ kind: 'drain', prop: 'p', patch: 'w', extra: 1 }] }).success,
    ).toBe(false);
    expect(
      FieldDefSchema.safeParse({ ...field, anchors: Array(17).fill({ id: 'a', at: { x: 1, y: 0, z: 1 } }) }).success,
    ).toBe(false);
    expect(ConditionSchema.safeParse({ p: 'flagEquals', flag: 'w3.heard.riya', value: false }).success).toBe(true);
  });

  it('checks field geometry, device references, allowed weather and environmental actions against the catalog', () => {
    const bundle = loadBundle(STAGE0_PACKS);
    const scenario = bundle.scenarios['stage0-trial'];
    const map = scenario && bundle.maps[scenario.mapId];
    const spawn = map?.spawns.find((s) => s.faction === 'party');
    if (!map || !spawn) throw Error('missing trial map');
    map.field = {
      weather: 'storm',
      allowed: ['storm'],
      stormAction: 'oilBarrelBurst',
      patches: [],
      devices: [],
      anchors: [{ id: 'test', at: { ...spawn.pos } }],
    };
    expect(validateBundle(bundle).errors).toEqual([]);
    map.field.weather = 'rain';
    map.field.stormAction = 'fireball';
    map.field.devices.push({ kind: 'quench', prop: 'missing', anchor: 'test' });
    map.field.patches.push({ kind: 'water', id: 'water', x0: 2, x1: 2, z0: 0, z1: 2, floorY: 0 });
    map.field.anchors.push({ id: 'test', at: { x: -1, y: 0, z: 1 } });
    const failures = validateBundle(bundle).errors.filter((e) => e.code === 'invalidField');
    for (const path of ['weather', 'stormAction', 'devices.missing', 'patches.water', 'anchors', 'anchors.test.at'])
      expect(
        failures.some((e) => e.path.endsWith(`field.${path}`)),
        path,
      ).toBe(true);
  });

  it('проверка ловит расхождение (самопроверка помощников)', () => {
    type T = { e: 'a'; x: number } | { e: 'b'; y?: string };
    type S = { e: 'a'; x: number };
    expectTypeOf<Gaps<T, S, 'e'>>().toEqualTypeOf<'b.e' | 'b.y'>();
    expectTypeOf<Gaps<T, T | { e: 'a'; z: 1 }, 'e'>>().toEqualTypeOf<'a.z'>();
    expectTypeOf<FieldGaps<{ a: 1; b?: 2 }, { a: 1 }>>().toEqualTypeOf<'b'>();
  });
});
