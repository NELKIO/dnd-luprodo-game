/**
 * `@luprodo/render-core` — основа рендера для пяти скинов (контракты §7): типы `SkinModule`/`Renderer`,
 * контекст Three.js, камеры, пикинг по 2.5D-карте, тактические оверлеи, проекция мир ↔ экран, кадровый цикл.
 * Рендер не меняет `GameState` и не вызывает правила: только `session.send/input/vm/live`; из `@luprodo/rules`
 * берутся типы и чистая геометрия карты (`groundHeightAt`).
 */
export {
  type AdaptiveResolution,
  type AdaptiveResolutionOptions,
  createAdaptiveResolution,
  type PixelRatioHost,
} from './adaptiveResolution';
export {
  createThreeContext,
  disposeObject3D,
  isSoftwareWebGL,
  type ThreeContext,
  type ThreeCtxOptions,
} from './bootstrap';
export { createIsoFixedRig, type IsoFixedRigOptions } from './cameras/isoFixed';
export { createOrbitRig, heroicOrbit, type OrbitRigOptions } from './cameras/orbit';
export {
  BOOM_CLEARANCE,
  boundsFromMap,
  createRig,
  DRAG_THRESHOLD_PX,
  mapHeightSamplers,
  type RigConfig,
  type RigInternals,
  TOUCH_PAN_THRESHOLD_PX,
  yawForward,
  yawRight,
} from './cameras/rig';
export { createTabletopRig, type TabletopRigOptions } from './cameras/tabletop';
export {
  type CameraController,
  type CameraControllerOptions,
  createCameraController,
  createTacticalRig,
  type TacticalRigOptions,
} from './cameras/tactical';
export {
  accumulate,
  createLoop,
  type FrameScheduler,
  type LoopHandlers,
  type LoopOptions,
  type LoopStats,
  type RenderLoop,
  type VisibilitySource,
} from './loop';
export { AOE_PATTERN_CODE, AOE_SHAPE_CODE, aoeMeasure, aoeUniforms } from './overlay/aoe';
export { buildRingPatch, highlightSlots, MAX_RING_DROP } from './overlay/highlights';
export { createOverlayLayer } from './overlay/layer';
export { MARKER_CODE } from './overlay/markers';
export { buildRibbon, createPathSamples, pointAtDistance, samplePath, splitDistance } from './overlay/path';
export {
  DEFAULT_OVERLAY_STYLE,
  mergeOverlayStyle,
  OVERLAY_STYLES,
  type OverlayPreset,
  type OverlayStylePatch,
} from './overlay/style';
export {
  buildSurfaceArrays,
  createSurfaceGeometry,
  type SurfaceArrays,
  stairCount,
  surfaceGeometryFromArrays,
} from './overlay/surface';
export {
  createVisionConesOverlay,
  type OverlayStateWithVision,
  VISION_CONE_COLORS,
  VISION_CONE_EDGE_LIFT,
  VISION_CONE_LIFT,
  type VisionConeInput,
  type VisionConesOverlay,
} from './overlay/visionCones';
export {
  groundPoint,
  type HeightfieldHit,
  type PickOptions,
  pickMap,
  pickRay,
  propPickBoxes,
  rayAabb,
  raycastHeightfield,
  surfaceInCell,
} from './picking';
export type * from './types';
export { projectToScreen, screenToRay, worldToScreen } from './worldToScreen';
