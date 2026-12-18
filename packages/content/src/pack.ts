/**
 * Формат пака контента (вход компилятора) и помощники для записи данных паков.
 *
 * Пак — модуль TypeScript с записями по разделам, правками записей других паков и строками `loc.{ru,en}.json`.
 * Записи типизированы типами `@luprodo/rules`; компилятор (`loadBundle`) сливает паки, разворачивает `extends`,
 * приводит `{ ft }` к метрам, а `validateBundle` проверяет форму (zod) и смысл (ссылки, локализация, лицензии).
 */
import type {
  ActionDef,
  ActionId,
  BackgroundDef,
  ClassDef,
  ConditionDef,
  ContentLicense,
  CreatureTemplate,
  DialogueDef,
  FeatureDef,
  HazardDef,
  HouseRuleDef,
  ItemDef,
  ListDef,
  MapDef,
  PackId,
  PropDef,
  Provenance,
  ReactionDef,
  ResourceDef,
  ScaleTable,
  ScenarioDef,
  SpeciesDef,
  StatusDef,
  SubclassDef,
} from '@luprodo/rules';
import type { Section } from './schemas';

/** Тип записи без `Provenance` в `@luprodo/rules` — происхождение хранится рядом с её полями. */
export type WithProvenance<T> = T & Provenance;

/** Действие-наследник: недостающие поля берутся у `extends` (не глубже двух уровней). */
export type ActionExtension = Partial<ActionDef> &
  Pick<ActionDef, 'id' | 'name' | 'description' | 'source' | 'license'> & { extends: ActionId };

export interface PackRecords {
  actions?: (ActionDef | ActionExtension)[];
  statuses?: StatusDef[];
  features?: FeatureDef[];
  reactions?: ReactionDef[];
  resources?: ResourceDef[];
  classes?: ClassDef[];
  subclasses?: SubclassDef[];
  backgrounds?: BackgroundDef[];
  species?: SpeciesDef[];
  items?: ItemDef[];
  creatures?: CreatureTemplate[];
  hazards?: HazardDef[];
  scaleTables?: WithProvenance<ScaleTable>[];
  lists?: WithProvenance<ListDef>[];
  conditionDefs?: WithProvenance<ConditionDef>[];
  dialogues?: DialogueDef[];
  maps?: WithProvenance<MapDef>[];
  scenarios?: WithProvenance<ScenarioDef>[];
  houseRules?: HouseRuleDef[];
  props?: PropDef[];
}

export type LocTable = Record<string, string>;

export interface ContentPack {
  id: PackId;
  records: PackRecords;
  /**
   * Правки записей более ранних паков: поля верхнего уровня заменяются (`hazards.grease.transforms` из
   * `homerules-bg3style`). Ссылки из заменённых полей принадлежат паку правки (проверка зависимостей паков).
   */
  patches?: Partial<Record<Section, Record<string, Record<string, unknown>>>>;
  loc: { ru: LocTable; en: LocTable };
}

// ─── Помощники для данных паков ─────────────────────────────────────────────

export interface Prov {
  source: string;
  license: ContentLicense;
}

export const SRD: Prov = { source: 'SRD5.2.1', license: 'CC-BY-4.0' };
export const XPHB: Prov = { source: 'XPHB', license: 'proprietary-internal' };
export const ORIGINAL: Prov = { source: 'original', license: 'project' };

/** `content.<pack>.<kind>.<id>` — основа ключей `.name` / `.desc`. */
export function locBase(pack: PackId, kind: string, id: string): string {
  return `content.${pack}.${kind}.${id}`;
}

type Named = 'id' | 'name' | 'description' | 'source' | 'license' | 'pack';
type Body<T> = Omit<T, Named>;

/** Конструкторы записей пака: id, ключи имени и описания по соглашению, происхождение. */
export function authoring(pack: PackId, prov: Prov) {
  const named = (kind: string, id: string) => {
    const base = locBase(pack, kind, id);
    return { id, name: `${base}.name`, description: `${base}.desc`, ...prov };
  };
  const nameOnly = (kind: string, id: string) => ({ id, name: `${locBase(pack, kind, id)}.name`, ...prov });
  return {
    prov,
    key: (kind: string, id: string, suffix: string) => `${locBase(pack, kind, id)}.${suffix}`,
    action: (id: string, body: Body<ActionDef>): ActionDef => ({ ...named('action', id), ...body }),
    extend: (id: string, base: ActionId, body: Partial<Body<ActionDef>> = {}): ActionExtension => ({
      ...named('action', id),
      extends: base,
      ...body,
    }),
    variant: (actionId: string, id: string, patch: Partial<ActionDef>) => ({
      id,
      name: `${locBase(pack, 'action', actionId)}.variant.${id}.name`,
      patch,
    }),
    status: (id: string, body: Body<StatusDef>): StatusDef => ({ ...named('status', id), ...body }),
    feature: (id: string, body: Body<FeatureDef>): FeatureDef => ({ ...named('feature', id), ...body }),
    reaction: (id: string, body: Body<ReactionDef>): ReactionDef => ({ ...named('reaction', id), ...body }),
    resource: (id: string, body: Body<ResourceDef>): ResourceDef => ({ ...named('resource', id), ...body }),
    cls: (id: string, body: Body<ClassDef>): ClassDef => ({ ...named('class', id), ...body }),
    subclass: (id: string, body: Body<SubclassDef>): SubclassDef => ({ ...named('subclass', id), ...body }),
    background: (id: string, body: Body<BackgroundDef>): BackgroundDef => ({
      ...nameOnly('background', id),
      ...body,
    }),
    species: (id: string, body: Body<SpeciesDef>): SpeciesDef => ({ ...nameOnly('species', id), ...body }),
    item: (id: string, body: Body<ItemDef>): ItemDef => ({ ...named('item', id), ...body }),
    creature: (id: string, body: Body<CreatureTemplate>): CreatureTemplate => ({
      ...named('creature', id),
      ...body,
    }),
    hazard: (id: string, body: Body<HazardDef>): HazardDef => ({ ...named('hazard', id), ...body }),
    prop: (id: string, body: Body<PropDef> = {}): PropDef => ({ ...named('prop', id), ...body }),
    houseRule: (id: HouseRuleDef['id'], body: Body<HouseRuleDef>): HouseRuleDef => ({
      ...named('houseRule', id),
      ...body,
      id,
    }),
    table: (id: string, points: ScaleTable['points']): WithProvenance<ScaleTable> => ({ id, points, ...prov }),
    list: (id: string, items: string[]): WithProvenance<ListDef> => ({ id, items, ...prov }),
    conditionDef: (id: string, cond: ConditionDef['cond']): WithProvenance<ConditionDef> => ({ id, cond, ...prov }),
  };
}

/** Характеристики в порядке Сил, Лов, Тел, Инт, Мдр, Хар. */
export function abilities(str: number, dex: number, con: number, int: number, wis: number, cha: number) {
  return { str, dex, con, int, wis, cha };
}
