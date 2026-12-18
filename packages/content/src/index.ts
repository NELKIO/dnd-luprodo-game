/**
 * @luprodo/content — схемы (zod), компилятор и паки контента этапа 0.
 *
 * ```ts
 * const bundle = loadBundle(STAGE0_PACKS);
 * const { errors, warnings } = validateBundle(bundle);
 * t(bundle, 'content.core-srd521.action.fireBolt.name');
 * ```
 */

export { trialCourtyard } from '../packs/campaign-stage0/maps/trialCourtyard';
export type { BundleMeta, ContentError, Locale } from './compiler/diagnostics';
export { bundleMeta, contentPath, sectionOf } from './compiler/diagnostics';
export { findTrademark, stopListPattern, TRADEMARK_STOP_LIST } from './compiler/lint';
export { compileBundle, type LoadOptions, loadBundle, normalizeDistances } from './compiler/load';
export { BUILTIN_RESOURCES } from './compiler/resolve';
export { MAX_EXTENDS_DEPTH, type ValidationResult, validateBundle } from './compiler/validate';
export { t } from './loc';
export type { ActionExtension, ContentPack, LocTable, PackRecords, WithProvenance } from './pack';
export { PACK_DEPS, PACK_LICENSES, PACKS, PUBLIC_PACKS, STAGE0_PACKS } from './packs';
export * from './schemas';
