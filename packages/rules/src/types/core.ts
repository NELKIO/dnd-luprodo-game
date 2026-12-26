/**
 * Базовые типы ядра правил (документ 11 §3, контракты §2–§3).
 * Только типы: ни одной строки рантайма.
 */

/**
 * Брендированный идентификатор (документ 11 §3). Бренд **необязательный**: строковый литерал из данных
 * присваивается без приведения, а перепутать виды (`ActionId` вместо `StatusId`) компилятор не даст.
 */
export type Id<K extends string> = string & { readonly __kind?: K };

export type ActionId = Id<'action'>;
export type StatusId = Id<'status'>;
export type FeatureId = Id<'feature'>;
export type ResourceId = Id<'resource'>;
export type ReactionId = Id<'reaction'>;
export type ListId = Id<'list'>;
export type LocKey = Id<'loc'>;
export type TagId = Id<'tag'>;
export type ItemDefId = Id<'item'>;
export type CreatureTemplateId = Id<'creature'>;
export type HazardId = Id<'hazard'>;
export type ScaleTableId = Id<'scaleTable'>;
export type ConditionDefId = Id<'conditionDef'>;
export type FlagId = Id<'flag'>;

/** Идентификаторы рантайма (контракты §3) — простые строки. */
export type EntityId = string;
export type PlayerId = string;
export type PropId = string;

/** Ключ локализации или готовый текст (имена, сгенерированные в рантайме). */
export type LocKeyOrText = LocKey | { text: string };

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

export type DamageType =
  | 'acid'
  | 'bludgeoning'
  | 'cold'
  | 'fire'
  | 'force'
  | 'lightning'
  | 'necrotic'
  | 'piercing'
  | 'poison'
  | 'psychic'
  | 'radiant'
  | 'slashing'
  | 'thunder';

export type Size = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';

/** 15 состояний SRD 5.2.1. `StatusDef` этих состояний имеет `id`, равный имени (`'prone'`, `'paralyzed'`…). */
export type ConditionName =
  | 'blinded'
  | 'charmed'
  | 'deafened'
  | 'exhaustion'
  | 'frightened'
  | 'grappled'
  | 'incapacitated'
  | 'invisible'
  | 'paralyzed'
  | 'petrified'
  | 'poisoned'
  | 'prone'
  | 'restrained'
  | 'stunned'
  | 'unconscious';

/** 18 навыков 2024. В состоянии навык хранится строкой (`Creature.proficiencies.skills`). */
export type Skill =
  | 'acrobatics'
  | 'animalHandling'
  | 'arcana'
  | 'athletics'
  | 'deception'
  | 'history'
  | 'insight'
  | 'intimidation'
  | 'investigation'
  | 'medicine'
  | 'nature'
  | 'perception'
  | 'performance'
  | 'persuasion'
  | 'religion'
  | 'sleightOfHand'
  | 'stealth'
  | 'survival';

/** Координаты в метрах (контракты §2). X вправо, Z вглубь карты, Y вверх. */
export interface Vec2 {
  x: number;
  z: number;
}
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Дистанция в данных: `{ ft }` или `{ m }` (D4: 5 фт = 1,5 м). В рантайме — метры числом. */
export type Distance = { m: number } | { ft: number };

/** Субъект — всегда явно; роли зависят от события. */
export type Subject = 'self' | 'target' | 'source' | 'observer' | 'attacker' | 'defender' | 'caster';

/** Числовое выражение — AST, не строка (документ 11 §3). */
export type ValueExpr =
  | number
  | { dice: string }
  | { abilityMod: Ability | 'spellcasting' | 'attack'; of?: Subject }
  | { pb: Subject }
  | { level: 'character' | { class: string }; of?: Subject }
  | { table: ScaleTableId; by: 'characterLevel' | { classLevel: string } | { abilityMod: Ability } | 'slotLevel' }
  | { weaponDamage: 'main' | 'off' }
  | { sum: ValueExpr[] }
  | { mul: [ValueExpr, number] }
  | { half: ValueExpr }
  | { max: ValueExpr[] }
  | { min: ValueExpr[] }
  | { resourceDie: ResourceId }
  | { slotLevel: true }
  | { resource: ResourceId; of?: Subject };

export type DcTier = 'veryEasy' | 'easy' | 'medium' | 'hard' | 'veryHard' | 'nearlyImpossible';

export type DcExpr =
  | number
  | { spellSave: Subject }
  | {
      formula: 'weaponMastery' | 'maneuver' | 'focus' | 'telekinetic' | 'strength' | 'dexterity' | 'psionic';
      of?: Subject;
    }
  | { tier: DcTier };

export type WeaponProperty =
  'ammunition' | 'finesse' | 'heavy' | 'light' | 'loading' | 'range' | 'reach' | 'thrown' | 'twoHanded' | 'versatile';

/** 8 свойств мастерства оружия 2024 (документ 11 §10). */
export type WeaponMastery = 'cleave' | 'graze' | 'nick' | 'push' | 'sap' | 'slow' | 'topple' | 'vex';

/** Фильтр видов оружия (предикат `wielding`, выбор `weaponMastery`). Пустой фильтр — любое оружие. */
export interface WeaponFilter {
  category?: ('simple' | 'martial')[];
  range?: 'melee' | 'ranged';
  properties?: WeaponProperty[];
  kinds?: string[];
}

/** Пакеты контента этапа 0 (контракты §9.1). */
export type PackId = 'core-srd521' | 'original' | 'homerules-bg3style' | 'extended-2024' | 'campaign-stage0';

/** Лицензия записи (`docs/research/rules/00_legal_and_sources.md` §8.2). */
export type ContentLicense = 'CC-BY-4.0' | 'OGL-1.0a' | 'proprietary-internal' | 'project';

/**
 * Происхождение записи контента (контракты §9.1: у каждой записи есть `source` и `license`).
 * `source` — `SRD5.2.1 | XPHB | XDMG | XMM | original | …`.
 */
export interface Provenance {
  source: string;
  license: ContentLicense;
  pack?: PackId;
}

/** Произвольное JSON-значение (для непрозрачных, но сериализуемых данных в состоянии). */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
