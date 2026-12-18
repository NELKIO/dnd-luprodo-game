/**
 * Диагностика компилятора контента. `path` — `pack/раздел/id/поле` (`core-srd521/actions/fireBolt/outcomes.onHit.0`);
 * нет строки для ключа поля — тот же путь с языком: `core-srd521/actions/dash/name@en`;
 * для строк локализации — `pack/loc.<locale>/<ключ>`.
 */
import type { ContentBundle, PackId } from '@luprodo/rules';
import type { Section } from '../schemas';

export type Locale = 'ru' | 'en';

export interface ContentError {
  severity: 'error' | 'warning';
  /** Машинный код: `schema`, `unresolvedRef`, `missingLoc`, `trademark`, `packDependency`… */
  code: string;
  path: string;
  message: string;
}

export function contentPath(pack: string | undefined, section: string, id?: string, field?: string): string {
  return [pack ?? '?', section, id, field].filter((p) => p !== undefined && p !== '').join('/');
}

export class Diagnostics {
  readonly list: ContentError[] = [];

  error(code: string, path: string, message: string): void {
    this.list.push({ severity: 'error', code, path, message });
  }

  warn(code: string, path: string, message: string): void {
    this.list.push({ severity: 'warning', code, path, message });
  }
}

/** Служебные сведения о сборке бандла (для `validateBundle` и `t`); сам бандл остаётся чистым JSON. */
export interface BundleMeta {
  packs: PackId[];
  locale?: Locale;
  /** Ошибки сборки: повтор id, правка несуществующей записи, неразрешимый `extends`. */
  load: ContentError[];
  /** Владелец поля после правок паков: `section/id/field` → пак правки. */
  fieldOwners: Map<string, PackId>;
  /** Какой пак принёс ключ локализации. */
  locOwners: Map<string, PackId>;
  /** `extends` действий до разворачивания (для проверки глубины). */
  extendsOf: Map<string, string>;
  /** Строки, заменённые правками паков (ключи локализации из прежних значений полей — не «лишние»). */
  replaced: Set<string>;
}

const META = new WeakMap<ContentBundle, BundleMeta>();

export function setBundleMeta(b: ContentBundle, meta: BundleMeta): void {
  META.set(b, meta);
}

export function bundleMeta(b: ContentBundle): BundleMeta | undefined {
  return META.get(b);
}

export type SectionRecords = Record<string, Record<string, unknown>>;

/** Раздел бандла как словарь записей (все разделы, кроме `loc`). */
export function sectionOf(b: ContentBundle, s: Section): SectionRecords {
  return ((b as unknown as Record<string, SectionRecords | undefined>)[s] ?? {}) as SectionRecords;
}
