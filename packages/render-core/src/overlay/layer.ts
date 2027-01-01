/**
 * Слой тактических оверлеев: кольца дальности, AoE, путь, подсветки, значки. `set(OverlayState, hints?)` — при
 * смене оверлея (контроллер ввода публикует новый объект; подсказки прошлого оверлея сбрасываются),
 * `update(dt)` — раз в кадр (анимация и живые позиции).
 */
import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import type { OverlayHints, OverlayLayer, OverlayLayerOptions, OverlayState, OverlayStyle, ThreeCtx } from '../types';
import { createAoeOverlay } from './aoe';
import { createBellZone } from './bellZone';
import { createChalkMarks } from './chalkMarks';
import { createHighlightsOverlay } from './highlights';
import { createMarkersOverlay, type MarkerInput } from './markers';
import { createPathOverlay } from './path';
import { createPointTarget } from './pointTarget';
import { createRingsOverlay } from './rings';
import { createShotPaths } from './shotPaths';
import { buildSurfaceArrays, createSurfaceGeometry } from './surface';
import { type TargetingSource, targetPreview } from './targetPreview';
import { createVisionConesOverlay, type OverlayStateWithVision } from './visionCones';

const EMPTY: OverlayState = { selection: [], rangeRings: [], highlights: [], markers: [] };
const COVER_KIND = { half: 'coverHalf', threeQuarters: 'coverThreeQuarters', full: 'coverFull' } as const;

export function createOverlayLayer(
  ctx: Pick<ThreeCtx, 'scene' | 'camera'>,
  map: CompiledMap,
  style: OverlayStyle,
  opts: OverlayLayerOptions & { targeting?: TargetingSource; reducedMotion?: () => boolean } = {},
): OverlayLayer {
  const group = new THREE.Group();
  group.name = 'overlay';
  const arrays = buildSurfaceArrays(map);
  const surface = createSurfaceGeometry(map, arrays);
  const visionCones = createVisionConesOverlay(style);
  const rings = createRingsOverlay(surface, style);
  const bell = createBellZone(surface, style);
  const chalk = createChalkMarks(group, map, style);
  const aoe = createAoeOverlay(surface, style);
  const pointTarget = createPointTarget(surface, style);
  const path = createPathOverlay(map, style);
  const shots = createShotPaths(group, map, style);
  const highlights = createHighlightsOverlay(map, style, {
    surface: arrays,
    ...(opts.resolveEntity ? { resolveEntity: opts.resolveEntity } : {}),
    ...(opts.onOutline ? { onOutline: opts.onOutline } : {}),
  });
  const markers = createMarkersOverlay(style);
  group.add(
    visionCones.fillMesh,
    visionCones.edgeMesh,
    rings.mesh,
    bell.mesh,
    aoe.mesh,
    pointTarget.sigil,
    pointTarget.arc,
    path.mesh,
    highlights.mesh,
    markers.ground,
    markers.icons,
    markers.glyphs,
  );
  (opts.parent ?? ctx.scene).add(group);

  let overlay: OverlayState = EMPTY;
  let groundMarkers = EMPTY.markers;
  let hints: OverlayHints = {};
  const extra: MarkerInput[] = [];
  const icons: MarkerInput[] = [];
  const fwd = new THREE.Vector3();

  const refreshMarkers = () => {
    extra.length = 0;
    for (const at of overlay.path?.warnOA ?? []) extra.push({ at, kind: 'oaWarn' });
    const re = path.reachEnd;
    if (overlay.path && re) extra.push({ at: re, kind: 'reachEnd' });
    markers.set(groundMarkers, extra);
    icons.length = 0;
    if (hints.cover) icons.push({ at: hints.cover.at, kind: COVER_KIND[hints.cover.level] });
    if (hints.highGround) icons.push({ at: hints.highGround.at, kind: 'highGround' });
    markers.setIcons(icons);
  };

  const layer: OverlayLayer = {
    group,
    set(o, h) {
      if (o === overlay) {
        if (h) layer.setHints(h);
        return;
      }
      overlay = o;
      hints = h ?? {};
      visionCones.set((o as OverlayStateWithVision).visionCones);
      rings.set(o.rangeRings);
      bell.set(o.bellZone);
      chalk.set(o);
      const preview = targetPreview(opts.targeting, o);
      aoe.set(o.aoe, o.aoes, preview?.tone);
      pointTarget.set(preview?.point);
      groundMarkers = preview?.point
        ? o.markers.filter((m) => m.at !== preview.point?.at || m.kind !== 'jumpArc')
        : o.markers;
      path.set(o.path, hints.reachLength);
      shots.set(o.shotAnglePaths);
      highlights.set(o);
      refreshMarkers();
    },
    moveReticle: markers.moveReticle,
    setHints(h) {
      hints = h;
      path.set(overlay.path, h.reachLength);
      refreshMarkers();
    },
    setStyle(s) {
      visionCones.setStyle(s);
      rings.setStyle(s);
      bell.setStyle(s);
      chalk.setStyle(s);
      aoe.setStyle(s);
      pointTarget.setStyle(s);
      path.setStyle(s);
      shots.setStyle(s);
      highlights.setStyle(s);
      markers.setStyle(s);
    },
    update(dt) {
      ctx.camera.getWorldDirection(fwd);
      const yaw = Math.atan2(fwd.x, fwd.z);
      visionCones.update(dt);
      rings.update(dt);
      const pulseDt = opts.reducedMotion?.() ? 0 : dt;
      aoe.update(pulseDt);
      pointTarget.update(pulseDt);
      path.update(dt);
      highlights.update(dt);
      markers.update(dt, yaw);
    },
    dispose() {
      visionCones.dispose();
      rings.dispose();
      bell.dispose();
      chalk.dispose();
      aoe.dispose();
      pointTarget.dispose();
      path.dispose();
      shots.dispose();
      highlights.dispose();
      markers.dispose();
      surface.dispose();
      group.removeFromParent();
    },
  };
  return layer;
}
