/**
 * Подсветки (`OverlayState.highlights`, `selection`, `hovered`): кольца на земле под существами и вокруг пропов
 * (союзник / враг / нейтрал / интерактив / цель / недоступно / выделение) и, по желанию скина, контуры мешей —
 * через `onOutline` (скин сопоставляет id с мешами, например `OutlineEffect` из postprocessing).
 *
 * Несколько подсветок одного объекта — концентрические кольца. Цель — бегущий пунктир, наведённое — толще и
 * пульсирует. Кольцо лежит на рельефе: под каждое кольцо копируются квады верха клеток поверхности карты
 * (`buildRingPatch`), шейдер рисует окружность по горизонтальному расстоянию от центра. Клетки, которые выше или
 * ниже ног больше чем на `MAX_RING_DROP` (двор под галереей, колонна, стена), в лоскут не входят. Позиции
 * существ читаются каждый кадр (`resolveEntity`, обычно `session.live`); лоскуты пересобираются только при
 * движении, без аллокаций.
 */
import type { OverlayState } from '@luprodo/game';
import type { CompiledMap, EntityId, PropId } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import type { EntityResolver, OutlineItem, OverlayStyle, RingKind } from '../types';
import { applyCommonStyle, FRAG_TAIL, GLSL_COMMON, overlayMaterial, RENDER_ORDER, uniform } from './common';
import { buildSurfaceArrays, type SurfaceArrays } from './surface';

export const MAX_HIGHLIGHTS = 64;
/** Ёмкость лоскутов всех колец, квадов (клетка 0,5 м: кольцо 1,3 м — около 36 квадов). */
export const MAX_RING_QUADS = 4096;
/** Клетка входит в лоскут кольца, если её высота отличается от уровня ног не больше чем на столько, м. */
export const MAX_RING_DROP = 1.0;
const DEFAULT_ENTITY_RADIUS = 0.45;
const DEFAULT_PROP_RADIUS = 0.5;
const STACK_GAP = 0.06;

const VERT = /* glsl */ `
attribute vec2 aCenter;
attribute vec4 aParams;
attribute vec3 aColor;
uniform float uLift;
uniform float uOffset;
varying vec3 vWorld;
varying vec2 vCenter;
varying vec3 vColor;
varying vec4 vParams;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vCenter = aCenter;
  vColor = aColor;
  vParams = aParams;
  wp.y += uLift + uOffset;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
${GLSL_COMMON}
uniform float uHoverPulse;
uniform float uPulseAmp;
varying vec3 vWorld;
varying vec2 vCenter;
varying vec3 vColor;
varying vec4 vParams;
void main() {
  vec3 p = snapXZ(vWorld);
  vec2 d = p.xz - vCenter;
  float dist = length(d);
  float R = vParams.x;
  float hov = vParams.z;
  float w = vParams.y * (hov > 0.5 ? 1.5 : 1.0);
  float mid = R - 0.5 * vParams.y;
  float band = abs(dist - mid);
  float a = lineA(band, 0.5 * w);
  if (vParams.w > 0.5) {
    float ang = atan(d.y, d.x) + uTime * 0.9;
    a *= mod(ang * 6.0 / 3.14159265, 2.0) < 1.25 ? 1.0 : 0.0;
  }
  float g = glowA(band - 0.5 * w) * 0.7;
  float pulse = (hov > 0.5 && uHoverPulse > 0.0) ? 1.0 - uPulseAmp + uPulseAmp * sin(uTime * 3.14159265 * uHoverPulse) : 1.0;
  float inner = hov > 0.5 && dist < mid ? 0.1 : 0.0;
  float alpha = max(max(a, g), inner) * pulse * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vColor, alpha);
${FRAG_TAIL}
}
`;

interface Slot {
  entity?: EntityId;
  prop?: PropId;
  kind: RingKind;
  hovered: boolean;
  stack: number;
}

export interface HighlightsOverlay {
  readonly mesh: THREE.Mesh;
  set(o: OverlayState): void;
  setStyle(s: OverlayStyle): void;
  update(dt: number): void;
  dispose(): void;
}

/**
 * Лоскут поверхности под кольцо: квады клеток, задевающих квадрат `[cx ± S] × [cz ± S]`, чья высота отличается от
 * `refY` не больше чем на `MAX_RING_DROP`. Позиции пишутся в `outPos` с квада `quadOffset` (12 чисел на квад);
 * возвращает число записанных квадов (не больше `maxQuads`). Чистая функция.
 */
export function buildRingPatch(
  surface: SurfaceArrays,
  map: CompiledMap,
  cx: number,
  refY: number,
  cz: number,
  S: number,
  outPos: Float32Array,
  quadOffset: number,
  maxQuads: number,
): number {
  const { cols, rows, height } = map;
  const cell = map.def.cell;
  const c0 = Math.max(0, Math.floor((cx - S) / cell));
  const c1 = Math.min(cols - 1, Math.floor((cx + S) / cell));
  const r0 = Math.max(0, Math.floor((cz - S) / cell));
  const r1 = Math.min(rows - 1, Math.floor((cz + S) / cell));
  const src = surface.positions;
  let n = 0;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (n >= maxQuads) return n;
      const i = r * cols + c;
      if (Math.abs((height[i] as number) - refY) > MAX_RING_DROP) continue;
      const from = i * 12;
      const to = (quadOffset + n) * 12;
      for (let k = 0; k < 12; k++) outPos[to + k] = src[from + k] as number;
      n++;
    }
  }
  return n;
}

/** Список колец по оверлею: выделение, подсветки, наведённое (если для него нет подсветки). Чистая функция. */
export function highlightSlots(o: OverlayState): Slot[] {
  const slots: Slot[] = [];
  const stacks = new Map<string, number>();
  const hoverKey =
    o.hovered?.entity !== undefined ? `e:${o.hovered.entity}` : o.hovered?.prop ? `p:${o.hovered.prop}` : '';
  const add = (entity: EntityId | undefined, prop: PropId | undefined, kind: RingKind) => {
    const key = entity !== undefined ? `e:${entity}` : `p:${prop}`;
    const stack = stacks.get(key) ?? 0;
    stacks.set(key, stack + 1);
    slots.push({
      ...(entity !== undefined ? { entity } : {}),
      ...(prop !== undefined ? { prop } : {}),
      kind,
      hovered: key === hoverKey,
      stack,
    });
  };
  for (const id of o.selection) add(id, undefined, 'selected');
  for (const h of o.highlights) {
    if (h.entity === undefined && h.prop === undefined) continue;
    add(h.entity, h.entity === undefined ? h.prop : undefined, h.kind);
  }
  if (hoverKey && !stacks.has(hoverKey)) {
    if (o.hovered?.entity !== undefined) add(o.hovered.entity, undefined, 'selected');
    else add(undefined, o.hovered?.prop, 'interactable');
  }
  return slots;
}

export function createHighlightsOverlay(
  map: CompiledMap,
  style: OverlayStyle,
  opts: {
    resolveEntity?: EntityResolver;
    onOutline?: (items: readonly OutlineItem[]) => void;
    /** Массивы поверхности карты (слой делит свои); без них строятся заново. */
    surface?: SurfaceArrays;
  } = {},
): HighlightsOverlay {
  const surface = opts.surface ?? buildSurfaceArrays(map);
  const vCap = MAX_RING_QUADS * 4;
  const position = new THREE.BufferAttribute(new Float32Array(vCap * 3), 3);
  const center = new THREE.BufferAttribute(new Float32Array(vCap * 2), 2);
  const params = new THREE.BufferAttribute(new Float32Array(vCap * 4), 4);
  const color = new THREE.BufferAttribute(new Float32Array(vCap * 3), 3);
  for (const a of [position, center, params, color]) a.setUsage(THREE.DynamicDrawUsage);
  const index = new Uint16Array(MAX_RING_QUADS * 6);
  for (let q = 0; q < MAX_RING_QUADS; q++) {
    const b = q * 4;
    index.set([b, b + 3, b + 2, b, b + 2, b + 1], q * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('aCenter', center);
  geometry.setAttribute('aParams', params);
  geometry.setAttribute('aColor', color);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setDrawRange(0, 0);
  const material = overlayMaterial(VERT, FRAG, {
    uHoverPulse: { value: 2 },
    uPulseAmp: { value: 0.22 },
    uOffset: { value: 0.012 },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'overlay.highlights';
  mesh.renderOrder = RENDER_ORDER.highlights;
  mesh.frustumCulled = false;

  // Пропы: центр и радиус по боксу `blocks` (или по умолчанию), высота — поверхность под центром.
  const propPlace = new Map<PropId, { x: number; y: number; z: number; r: number }>();
  for (const p of map.def.props) {
    let x = p.pos.x;
    let z = p.pos.z;
    let r = DEFAULT_PROP_RADIUS;
    if (p.blocks) {
      const c = Math.cos(p.rotY);
      const s = Math.sin(p.rotY);
      const lx = (p.blocks.min.x + p.blocks.max.x) / 2;
      const lz = (p.blocks.min.z + p.blocks.max.z) / 2;
      x += lx * c + lz * s;
      z += -lx * s + lz * c;
      r = Math.max(0.3, Math.hypot(p.blocks.max.x - p.blocks.min.x, p.blocks.max.z - p.blocks.min.z) / 2);
    }
    propPlace.set(p.id, { x, y: groundHeightAt(map, x, z), z, r });
  }

  let cur = style;
  let slots: Slot[] = [];
  let outlineKey = '';
  let dirty = true;
  const tmp = new THREE.Color();
  /** На слот: R, ширина, наведено, пунктир; цвет; полуразмер лоскута. */
  const slotParams = new Float32Array(MAX_HIGHLIGHTS * 4);
  const slotColor = new Float32Array(MAX_HIGHLIGHTS * 3);
  const slotSize = new Float32Array(MAX_HIGHLIGHTS);
  /** Последние позиции слотов (NaN — не найден): лоскуты пересобираются только при движении. */
  const lastPos = new Float64Array(MAX_HIGHLIGHTS * 3);

  const writeSlots = () => {
    const n = Math.min(slots.length, MAX_HIGHLIGHTS);
    const w = cur.highlight.width;
    const glow = cur.glow.strength > 0 ? cur.glow.width : 0;
    for (let i = 0; i < n; i++) {
      const s = slots[i] as Slot;
      tmp.set(cur.highlight.colors[s.kind]);
      slotColor.set([tmp.r, tmp.g, tmp.b], i * 3);
      const base =
        s.entity !== undefined
          ? (opts.resolveEntity?.(s.entity)?.radius ?? DEFAULT_ENTITY_RADIUS)
          : (propPlace.get(s.prop as PropId)?.r ?? DEFAULT_PROP_RADIUS);
      const R = base + cur.highlight.gap + w + s.stack * (w + STACK_GAP);
      slotSize[i] = R + glow + w;
      slotParams.set([R, w, s.hovered ? 1 : 0, s.kind === 'target' ? 1 : 0], i * 4);
    }
    dirty = true;
  };

  /** Где слот сейчас; `false` — существо не найдено (кольца нет). Пишет в `lastPos`, отмечает движение. */
  const locate = (i: number): boolean => {
    const s = slots[i] as Slot;
    let x = Number.NaN;
    let y = Number.NaN;
    let z = Number.NaN;
    if (s.entity !== undefined) {
      const e = opts.resolveEntity?.(s.entity);
      if (e) {
        x = e.pos.x;
        y = e.pos.y;
        z = e.pos.z;
      }
    } else {
      const p = propPlace.get(s.prop as PropId);
      if (p) {
        x = p.x;
        y = p.y;
        z = p.z;
      }
    }
    const j = i * 3;
    if (!Object.is(lastPos[j], x) || !Object.is(lastPos[j + 1], y) || !Object.is(lastPos[j + 2], z)) {
      lastPos[j] = x;
      lastPos[j + 1] = y;
      lastPos[j + 2] = z;
      dirty = true;
    }
    return !Number.isNaN(x);
  };

  const rebuild = () => {
    const n = Math.min(slots.length, MAX_HIGHLIGHTS);
    const pos = position.array as Float32Array;
    const cen = center.array as Float32Array;
    const par = params.array as Float32Array;
    const col = color.array as Float32Array;
    let quads = 0;
    for (let i = 0; i < n; i++) {
      const x = lastPos[i * 3] as number;
      if (Number.isNaN(x)) continue;
      const y = lastPos[i * 3 + 1] as number;
      const z = lastPos[i * 3 + 2] as number;
      const q = buildRingPatch(surface, map, x, y, z, slotSize[i] as number, pos, quads, MAX_RING_QUADS - quads);
      for (let v = quads * 4; v < (quads + q) * 4; v++) {
        cen[v * 2] = x;
        cen[v * 2 + 1] = z;
        for (let k = 0; k < 4; k++) par[v * 4 + k] = slotParams[i * 4 + k] as number;
        for (let k = 0; k < 3; k++) col[v * 3 + k] = slotColor[i * 3 + k] as number;
      }
      quads += q;
    }
    geometry.setDrawRange(0, quads * 6);
    for (const a of [position, center, params, color]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, quads * 4 * a.itemSize);
      a.needsUpdate = true;
    }
    dirty = false;
  };

  const emitOutline = () => {
    if (!opts.onOutline || cur.highlight.mode === 'ring') return;
    const key = slots.map((s) => `${s.entity ?? ''}|${s.prop ?? ''}|${s.kind}|${s.hovered ? 1 : 0}`).join(',');
    if (key === outlineKey) return;
    outlineKey = key;
    opts.onOutline(
      slots.map((s) => ({
        ...(s.entity !== undefined ? { entity: s.entity } : {}),
        ...(s.prop !== undefined ? { prop: s.prop } : {}),
        kind: s.kind,
        color: new THREE.Color(cur.highlight.colors[s.kind]),
        hovered: s.hovered,
      })),
    );
  };

  const api: HighlightsOverlay = {
    mesh,
    set(o) {
      slots = highlightSlots(o);
      writeSlots();
      emitOutline();
      api.update(0);
    },
    setStyle(s) {
      cur = s;
      applyCommonStyle(material, s);
      uniform<number>(material, 'uHoverPulse').value = s.highlight.hoverPulse;
      uniform<number>(material, 'uPulseAmp').value = s.highlight.hoverPulseAmplitude;
      uniform<number>(material, 'uOffset').value = s.highlight.offset;
      mesh.visible = s.highlight.mode !== 'outline';
      writeSlots();
      outlineKey = '';
      emitOutline();
    },
    update(dt) {
      uniform<number>(material, 'uTime').value += dt;
      const n = Math.min(slots.length, MAX_HIGHLIGHTS);
      for (let i = 0; i < n; i++) locate(i);
      if (dirty) rebuild();
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.removeFromParent();
    },
  };
  api.setStyle(style);
  return api;
}
