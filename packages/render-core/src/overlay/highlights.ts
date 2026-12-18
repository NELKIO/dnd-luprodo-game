/**
 * Подсветки (`OverlayState.highlights`, `selection`, `hovered`): кольца на земле под существами и вокруг пропов
 * (союзник / враг / нейтрал / интерактив / цель / недоступно / выделение) и, по желанию скина, контуры мешей —
 * через `onOutline` (скин сопоставляет id с мешами, например `OutlineEffect` из postprocessing).
 *
 * Несколько подсветок одного объекта — концентрические кольца. Цель — бегущий пунктир, наведённое — толще и
 * пульсирует. Позиции существ читаются каждый кадр (`resolveEntity`, обычно `session.live`) без аллокаций.
 */
import type { OverlayState } from '@luprodo/game';
import type { CompiledMap, EntityId, PropId } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import type { EntityResolver, OutlineItem, OverlayStyle, RingKind } from '../types';
import { applyCommonStyle, GLSL_COMMON, overlayMaterial, RENDER_ORDER, uniform } from './common';

export const MAX_HIGHLIGHTS = 64;
const DEFAULT_ENTITY_RADIUS = 0.45;
const DEFAULT_PROP_RADIUS = 0.5;
const STACK_GAP = 0.06;

const VERT = /* glsl */ `
attribute vec3 aColor;
attribute vec4 aParams;
uniform float uLift;
varying vec3 vWorld;
varying vec3 vCenter;
varying vec3 vColor;
varying vec4 vParams;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4(position, 1.0);
  vCenter = (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vWorld = wp.xyz;
  vColor = aColor;
  vParams = aParams;
  wp.y += uLift + 0.012;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
${GLSL_COMMON}
uniform float uHoverPulse;
varying vec3 vWorld;
varying vec3 vCenter;
varying vec3 vColor;
varying vec4 vParams;
void main() {
  vec3 p = snapXZ(vWorld);
  vec2 d = p.xz - vCenter.xz;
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
  float pulse = (hov > 0.5 && uHoverPulse > 0.0) ? 0.78 + 0.22 * sin(uTime * 3.14159265 * uHoverPulse) : 1.0;
  float inner = hov > 0.5 && dist < mid ? 0.1 : 0.0;
  float alpha = max(max(a, g), inner) * pulse * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vColor, alpha);
  #include <colorspace_fragment>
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
  readonly mesh: THREE.InstancedMesh;
  set(o: OverlayState): void;
  setStyle(s: OverlayStyle): void;
  update(dt: number): void;
  dispose(): void;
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
  opts: { resolveEntity?: EntityResolver; onOutline?: (items: readonly OutlineItem[]) => void } = {},
): HighlightsOverlay {
  const geometry = new THREE.PlaneGeometry(2, 2);
  geometry.rotateX(-Math.PI / 2);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(MAX_HIGHLIGHTS * 3), 3);
  const params = new THREE.InstancedBufferAttribute(new Float32Array(MAX_HIGHLIGHTS * 4), 4);
  color.setUsage(THREE.DynamicDrawUsage);
  params.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aColor', color);
  geometry.setAttribute('aParams', params);
  const material = overlayMaterial(VERT, FRAG, { uHoverPulse: { value: 2 } });
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_HIGHLIGHTS);
  mesh.name = 'overlay.highlights';
  mesh.renderOrder = RENDER_ORDER.highlights;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;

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
  const tmp = new THREE.Color();
  const m4 = new THREE.Matrix4();
  const radius = new Float32Array(MAX_HIGHLIGHTS);

  const writeAttributes = () => {
    const n = Math.min(slots.length, MAX_HIGHLIGHTS);
    const w = cur.highlight.width;
    const glow = cur.glow.strength > 0 ? cur.glow.width : 0;
    for (let i = 0; i < n; i++) {
      const s = slots[i] as Slot;
      tmp.set(cur.highlight.colors[s.kind]);
      color.setXYZ(i, tmp.r, tmp.g, tmp.b);
      const base =
        s.entity !== undefined
          ? (opts.resolveEntity?.(s.entity)?.radius ?? DEFAULT_ENTITY_RADIUS)
          : (propPlace.get(s.prop as PropId)?.r ?? DEFAULT_PROP_RADIUS);
      const R = base + cur.highlight.gap + w + s.stack * (w + STACK_GAP);
      radius[i] = R + glow + w;
      params.setXYZW(i, R, w, s.hovered ? 1 : 0, s.kind === 'target' ? 1 : 0);
    }
    color.needsUpdate = true;
    params.needsUpdate = true;
    mesh.count = n;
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
      writeAttributes();
      emitOutline();
      api.update(0);
    },
    setStyle(s) {
      cur = s;
      applyCommonStyle(material, s);
      uniform<number>(material, 'uHoverPulse').value = s.highlight.hoverPulse;
      mesh.visible = s.highlight.mode !== 'outline';
      writeAttributes();
      outlineKey = '';
      emitOutline();
    },
    update(dt) {
      uniform<number>(material, 'uTime').value += dt;
      const n = mesh.count;
      for (let i = 0; i < n; i++) {
        const s = slots[i] as Slot;
        let x = 0;
        let y = 0;
        let z = 0;
        let ok = false;
        if (s.entity !== undefined) {
          const e = opts.resolveEntity?.(s.entity);
          if (e) {
            x = e.pos.x;
            y = e.pos.y;
            z = e.pos.z;
            ok = true;
          }
        } else {
          const p = propPlace.get(s.prop as PropId);
          if (p) {
            x = p.x;
            y = p.y;
            z = p.z;
            ok = true;
          }
        }
        const S = ok ? (radius[i] as number) : 0;
        m4.makeScale(S, 1, S).setPosition(x, y, z);
        mesh.setMatrixAt(i, m4);
      }
      if (n) mesh.instanceMatrix.needsUpdate = true;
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
