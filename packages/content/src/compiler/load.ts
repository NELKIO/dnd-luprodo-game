/**
 * Сборка бандла из паков (синхронно, из статических импортов):
 * 1. записи паков по разделам, у каждой — `pack`; повтор id — ошибка (первая запись остаётся);
 * 2. правки (`patches`) в порядке паков: поля верхнего уровня заменяются, владелец поля — пак правки;
 * 3. `extends` действий: недостающие поля берутся у базы (без циклов; глубину проверяет `validateBundle`);
 * 4. все `{ ft }` → `{ m }` (`toMeters`, ×0,3);
 * 5. строки: общие `ui.*`/`rules.*` (`src/loc/base.*.json`) + строки паков; с `opts.locale` — только этот язык.
 * Ошибки сборки не бросаются (кроме неизвестного пака) — их возвращает `validateBundle`.
 */
import { type ContentBundle, emptyContentBundle, type PackId, toMeters } from '@luprodo/rules';
import baseEn from '../loc/base.en.json';
import baseRu from '../loc/base.ru.json';
import type { ContentPack } from '../pack';
import { PACKS } from '../packs';
import { SECTIONS, type Section } from '../schemas';
import {
  type BundleMeta,
  contentPath,
  Diagnostics,
  type Locale,
  type SectionRecords,
  sectionOf,
  setBundleMeta,
} from './diagnostics';

export interface LoadOptions {
  locale?: Locale;
}

const LOCALES: Locale[] = ['ru', 'en'];

function clone<T>(v: T): T {
  return structuredClone(v);
}

/** Глубокая замена `{ ft: n }` на `{ m: n × 0,3 }` (округление до микрометра против хвостов плавающей точки). */
export function normalizeDistances<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => normalizeDistances(x)) as T;
  if (v === null || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length === 1 && keys[0] === 'ft' && typeof o.ft === 'number') {
    return { m: Math.round(toMeters({ ft: o.ft }) * 1e6) / 1e6 } as T;
  }
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = normalizeDistances(o[k]);
  return out as T;
}

function emptyBundle(): ContentBundle {
  return { ...emptyContentBundle(), houseRules: {}, props: {}, loc: { ru: {}, en: {} } };
}

function addRecords(b: ContentBundle, pack: ContentPack, diag: Diagnostics): void {
  for (const section of SECTIONS) {
    const list = (pack.records as Partial<Record<Section, { id: string }[]>>)[section];
    if (!list) continue;
    const target = sectionOf(b, section);
    for (const rec of list) {
      const path = contentPath(pack.id, section, rec.id);
      const existing = target[rec.id];
      if (existing) {
        diag.error('duplicateId', path, `id "${rec.id}" уже есть в паке ${String(existing.pack)}`);
        continue;
      }
      target[rec.id] = { ...clone(rec), pack: pack.id };
    }
  }
}

function addLoc(
  b: ContentBundle,
  pack: PackId | 'base',
  loc: ContentPack['loc'],
  owners: Map<string, PackId>,
  diag: Diagnostics,
): void {
  for (const locale of LOCALES) {
    const table = b.loc[locale];
    for (const [key, text] of Object.entries(loc[locale])) {
      if (key in table) {
        diag.error(
          'duplicateLocKey',
          `${pack}/loc.${locale}/${key}`,
          `ключ уже задан паком ${owners.get(key) ?? 'base'}`,
        );
        continue;
      }
      table[key] = text;
      if (pack !== 'base') owners.set(key, pack);
    }
  }
}

function collectStrings(v: unknown, out: Set<string>): void {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) for (const x of v) collectStrings(x, out);
  else if (v !== null && typeof v === 'object') for (const x of Object.values(v)) collectStrings(x, out);
}

function applyPatches(
  b: ContentBundle,
  pack: ContentPack,
  fieldOwners: Map<string, PackId>,
  replaced: Set<string>,
  diag: Diagnostics,
): void {
  for (const [section, byId] of Object.entries(pack.patches ?? {}) as [
    Section,
    Record<string, Record<string, unknown>>,
  ][]) {
    const target = sectionOf(b, section);
    for (const [id, fields] of Object.entries(byId)) {
      const rec = target[id];
      const path = contentPath(pack.id, section, id);
      if (!rec) {
        diag.error('patchTarget', path, `правка несуществующей записи ${section}/${id}`);
        continue;
      }
      if (rec.pack === pack.id) diag.warn('patchOwnRecord', path, 'пак правит собственную запись');
      for (const [field, value] of Object.entries(fields)) {
        if (field === 'id' || field === 'pack' || field === 'source' || field === 'license') {
          diag.error('patchField', `${path}/${field}`, 'поле нельзя править');
          continue;
        }
        collectStrings(rec[field], replaced);
        rec[field] = clone(value);
        fieldOwners.set(`${section}/${id}/${field}`, pack.id);
      }
    }
  }
}

function resolveExtends(b: ContentBundle, diag: Diagnostics): Map<string, string> {
  const actions = sectionOf(b, 'actions');
  const extendsOf = new Map<string, string>();
  for (const [id, a] of Object.entries(actions)) if (typeof a.extends === 'string') extendsOf.set(id, a.extends);

  const resolved = new Map<string, Record<string, unknown>>();
  const resolve = (id: string, chain: string[]): Record<string, unknown> | undefined => {
    const done = resolved.get(id);
    if (done) return done;
    const a = actions[id];
    if (!a) return undefined;
    const baseId = extendsOf.get(id);
    if (baseId === undefined) {
      resolved.set(id, a);
      return a;
    }
    const path = contentPath(String(a.pack), 'actions', id, 'extends');
    if (chain.includes(baseId)) {
      diag.error('extendsCycle', path, `цикл extends: ${[...chain, baseId].join(' → ')}`);
      return undefined;
    }
    const base = resolve(baseId, [...chain, baseId]);
    if (!base) {
      if (!actions[baseId]) diag.error('unresolvedRef', path, `нет действия "${baseId}"`);
      return undefined;
    }
    const merged: Record<string, unknown> = { ...clone(base) };
    for (const [k, v] of Object.entries(a)) if (v !== undefined) merged[k] = v;
    merged.extends = baseId;
    resolved.set(id, merged);
    return merged;
  };
  for (const id of Object.keys(actions)) {
    const r = resolve(id, [id]);
    if (r) actions[id] = r;
  }
  return extendsOf;
}

/** Сборка бандла: `packIds` в заданном порядке (повторы пропускаются). Неизвестный пак — исключение. */
export function loadBundle(packIds: readonly string[], opts: LoadOptions = {}): ContentBundle {
  const packs: ContentPack[] = [];
  for (const id of packIds) {
    const pack = (PACKS as Record<string, ContentPack | undefined>)[id];
    if (!pack) throw new Error(`content.error.unknownPack: ${id}`);
    if (!packs.includes(pack)) packs.push(pack);
  }
  return compileBundle(packs, opts);
}

/** Сборка бандла из готовых паков (реестр не нужен: тесты и инструменты моддинга). */
export function compileBundle(packs: readonly ContentPack[], opts: LoadOptions = {}): ContentBundle {
  const diag = new Diagnostics();
  const b = emptyBundle();
  const fieldOwners = new Map<string, PackId>();
  const locOwners = new Map<string, PackId>();

  addLoc(b, 'base', { ru: baseRu, en: baseEn }, locOwners, diag);
  for (const pack of packs) {
    addRecords(b, pack, diag);
    addLoc(b, pack.id, pack.loc, locOwners, diag);
  }
  const replaced = new Set<string>();
  for (const pack of packs) applyPatches(b, pack, fieldOwners, replaced, diag);
  const extendsOf = resolveExtends(b, diag);

  for (const section of SECTIONS) {
    const target = sectionOf(b, section);
    for (const id of Object.keys(target)) target[id] = normalizeDistances(target[id]) as SectionRecords[string];
  }

  if (opts.locale) {
    for (const l of LOCALES) if (l !== opts.locale) b.loc[l] = {};
  }

  const meta: BundleMeta = {
    packs: packs.map((p) => p.id),
    ...(opts.locale ? { locale: opts.locale } : {}),
    load: diag.list,
    fieldOwners,
    locOwners,
    extendsOf,
    replaced,
  };
  setBundleMeta(b, meta);
  return b;
}
