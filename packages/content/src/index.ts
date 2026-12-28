/**
 * @luprodo/content — схемы (zod), компилятор и паки контента этапа 0.
 *
 * ```ts
 * const bundle = loadBundle(STAGE0_PACKS);
 * const { errors, warnings } = validateBundle(bundle);
 * t(bundle, 'content.core-srd521.action.fireBolt.name');
 * ```
 */

export { caravanAmbush } from '../packs/campaign-stage0/caravanChapter';
export { academyHall } from '../packs/campaign-stage0/maps/academyHall';
export { astralBridge } from '../packs/campaign-stage0/maps/astralBridge';
export { eclipseForge } from '../packs/campaign-stage0/maps/eclipseForge';
export { floodedArchive } from '../packs/campaign-stage0/maps/floodedArchive';
export { provincialRoad } from '../packs/campaign-stage0/maps/provincialRoad';
export { skyOrrery } from '../packs/campaign-stage0/maps/skyOrrery';
export { throneHall } from '../packs/campaign-stage0/maps/throneHall';
export { trialCourtyard } from '../packs/campaign-stage0/maps/trialCourtyard';
export { FEAT_ABILITY_OPTIONS } from '../packs/extended-2024/feats';
export {
  BATTLE_ARENAS,
  BATTLE_ENEMIES,
  BATTLE_HERO_PRESETS,
  type BattleArenaMeta,
  type BattleEnemyMeta,
  type BattleHeroPresetMeta,
  ENCOUNTER_PRESETS,
  type EncounterPresetMeta,
  MYTHIC_BOSSES,
} from './battleCatalog';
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
