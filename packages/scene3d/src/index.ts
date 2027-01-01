/**
 * `@luprodo/scene3d` — общая 3D-сцена среза (эталон для S2 «стилизованный PBR», S3 «манхва-тун», S4 «пиксельный 3D»):
 * карта из кита KayKit Dungeon, декор, пропы, персонажи KayKit/скелеты/волк с аниматором, VFX, атмосфера, подача
 * событий. Скины подключаются хуками `Scene3DHooks` (постобработка, материалы, меши, перехват подачи, кадр).
 */
export { type AssetLoader, type Catalog, createAssetLoader, resolveAsset } from './assets';
export { buildBackdrop } from './backdrop';
export { buildKit, DUNGEON_RECOLOR, fitMatrix, placeMatrix, stairsGeometry } from './buildMap';
export {
  type BodyPoint,
  type CharacterSet,
  type CharacterSetDeps,
  createCharacterSet,
  type JumpPoseSample,
  type JumpTimings,
  jumpArcHeight,
  jumpTimings,
  sampleJumpPose,
  wildShapeFormOf,
} from './characters';
export {
  ANIM_STATES,
  Animator,
  type AnimatorOptions,
  type AnimState,
  type BaseState,
  type CharacterAnimator,
  type ClipMap,
  type PlayHandle,
  PROCEDURAL_ANIM_STATES,
  type ProceduralAnimState,
  type ProceduralOverlaySample,
  sampleProceduralOverlay,
} from './characters/animator';
export {
  applyCharacterAppearance,
  buildHairMesh,
  type CharacterAppearance3D,
  clearCharacterAppearance,
  disposeAppearance,
  proportions,
} from './characters/appearance3d';
export { makeBow, type VisualKey, visualForItem } from './characters/equipmentVisuals';
export {
  CHARACTER_DEFS,
  CHARACTER_SATURATION,
  type CharacterView,
  characterDefFor,
  clipMapFor,
  createCharacter,
  createWildShapeCharacter,
  HEROIC_PROPORTIONS,
  modelScaleFor,
  PROCEDURAL_BEAST_DEFS,
  PROCEDURAL_BOSS_DEFS,
  PROCEDURAL_FIEND_DEFS,
  PROCEDURAL_SUMMON_DEFS,
  type ProceduralBeastForm,
  type ProceduralBossId,
  type ProceduralFiendId,
  type ProceduralFiendVariant,
  type ProceduralSummonId,
  proceduralBossIdOf,
  proceduralFiendIdOf,
  proceduralFiendVariantOf,
  proceduralSummonIdOf,
  SPIRITUAL_WEAPON_DEF,
  SpiritualWeaponAnimator,
  WAVE2C_BOSS_DEFS,
  WAVE2D_BOSS_DEFS,
  type Wave2cBossId,
  type Wave2dBossId,
  WILD_SHAPE_DEFS,
  type WildShapeForm,
  wave2cBossIdOf,
  wave2dBossIdOf,
} from './characters/loadCharacter';
export {
  attachEquipmentVisuals,
  type CharacterPreviewEquipment,
  type CharacterPreviewStage,
  type CharacterPreviewStageOptions,
  createCharacterPreviewStage,
} from './characters/previewStage';
export { compileMaterials } from './compileMaterials';
export { type DecorResult, generateDecor } from './decor';
export {
  GRID,
  hash01,
  horizontalScale,
  KIT_SIZE,
  type KitPlacement,
  mapKit,
  SCALE_TOLERANCE,
  segmentRun,
} from './kitMapping';
export {
  createMaterialFactory,
  createToonRamp,
  type MaterialFactory,
  type MaterialHook,
  type MaterialKind,
  type MaterialMode,
  PALETTE,
} from './materials/palette';
export { atlasAverages, mutePixels, type RecolorRule, recolorPixels } from './materials/recolor';
export { createStudioMaterials } from './materials/studio';
export { createSurfaceLibrary } from './materials/surfaces';
export {
  createOcclusionCutaway,
  type OcclusionCutaway,
  type OcclusionOptions,
  type OcclusionTarget,
  segmentIntersectsBox3,
} from './occlusion';
export {
  type ActionStyle,
  actionDamageType,
  actionStyle,
  createPresenter,
  isStealthStatus,
  type PresentApi,
  type PresentOverride,
  projectileFor,
  resolveVariantDef,
  spawnChangeOf,
  splitActionGroup,
} from './present';
export { PROP_PROXY_LAYER, type PropView } from './props';
export {
  type CameraRigEnv,
  type CameraRigsFactory,
  createScene3D,
  DEFAULT_ORBIT,
  defaultCameraRigs,
  type PostprocessContext,
  resolveShadowSize,
  type Scene3D,
  type Scene3DHooks,
  type Scene3DOptions,
  type Scene3DStats,
} from './scene3d';
export {
  type BuiltHighHazard,
  HIGH_HAZARDS,
  highHazard,
  placePanel,
  surfaceShape,
} from './vfx/highHazards';
export { HIGH_SPELLS, type HighCast, paintHighSpell } from './vfx/highSpells';
export { defaultProjectileSpeed } from './vfx/projectile';
export { WAVE2C_HAZARDS, wave2cHazard, wave2cSurfaceShape } from './vfx/wave2cHazards';
export { paintWave2cSpell, WAVE2C_SPELLS } from './vfx/wave2cSpells';
export { WAVE2D_HAZARDS, wave2dHazard, wave2dSurfaceShape } from './vfx/wave2dHazards';
export { paintWave2dSpell, WAVE2D_SPELLS } from './vfx/wave2dSpells';
