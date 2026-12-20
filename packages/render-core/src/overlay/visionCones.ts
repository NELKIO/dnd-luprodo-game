/**
 * Конусы обзора врагов в 3D (в духе BG3): плоский полигон-веер на земле (`y + 0.045`, с `polygonOffset`
 * без Z-fighting) полупрозрачного рубиново-алого цвета + тонкий контрастный контур по периметру.
 *
 * Все конусы батчатся в 2 переиспользуемых буфера (заливка + контур); при пустом списке оба меша скрыты
 * (`visible = false` → 0 draw calls). Обновление без пересоздания геометрий и материалов.
 */
import type { OverlayState } from '@luprodo/game';
import type { Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { OverlayStyle } from '../types';
import { applyCommonStyle, FRAG_TAIL, GLSL_COMMON, overlayMaterial, RENDER_ORDER, uniform } from './common';

export interface VisionConeInput {
  readonly entityId: string;
  readonly points: readonly Vec3[];
  readonly alert?: boolean;
}

export type OverlayStateWithVision = OverlayState & {
  readonly visionCones?: readonly VisionConeInput[];
};

export const VISION_CONE_LIFT = 0.045;
export const VISION_CONE_EDGE_LIFT = 0.048;

export const VISION_CONE_COLORS = {
  normalFill: '#d9383a',
  normalFillOpacity: 0.18,
  normalEdge: '#ef4d52',
  normalEdgeOpacity: 0.78,
  normalEdgeHalfWidth: 0.032,
  alertFill: '#ff3040',
  alertFillOpacity: 0.3,
  alertEdge: '#ff5c66',
  alertEdgeOpacity: 0.94,
  alertEdgeHalfWidth: 0.045,
} as const;

const VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aAlpha;
attribute float aAlert;
varying vec3 vColor;
varying float vAlpha;
varying float vAlert;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vAlert = aAlert;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
${GLSL_COMMON}
varying vec3 vColor;
varying float vAlpha;
varying float vAlert;
void main() {
  float pulse = vAlert > 0.5 ? (0.88 + 0.12 * sin(uTime * 5.0)) : 1.0;
  float alpha = vAlpha * pulse * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vColor, alpha);
${FRAG_TAIL}
}
`;

interface DynamicBuffers {
  geometry: THREE.BufferGeometry;
  pos: Float32Array;
  col: Float32Array;
  alpha: Float32Array;
  alert: Float32Array;
  idx: Uint32Array;
  vertCap: number;
  idxCap: number;
}

function createDynamicBuffers(vertCap: number, idxCap: number): DynamicBuffers {
  const geometry = new THREE.BufferGeometry();
  const pos = new Float32Array(vertCap * 3);
  const col = new Float32Array(vertCap * 3);
  const alpha = new Float32Array(vertCap);
  const alert = new Float32Array(vertCap);
  const idx = new Uint32Array(idxCap);
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aAlert', new THREE.BufferAttribute(alert, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(idx, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setDrawRange(0, 0);
  return { geometry, pos, col, alpha, alert, idx, vertCap, idxCap };
}

function ensureCapacity(buf: DynamicBuffers, neededVerts: number, neededIdx: number): void {
  if (neededVerts > buf.vertCap) {
    let cap = buf.vertCap;
    while (cap < neededVerts) cap *= 2;
    buf.vertCap = cap;
    buf.pos = new Float32Array(cap * 3);
    buf.col = new Float32Array(cap * 3);
    buf.alpha = new Float32Array(cap);
    buf.alert = new Float32Array(cap);
    buf.geometry.setAttribute('position', new THREE.BufferAttribute(buf.pos, 3).setUsage(THREE.DynamicDrawUsage));
    buf.geometry.setAttribute('aColor', new THREE.BufferAttribute(buf.col, 3).setUsage(THREE.DynamicDrawUsage));
    buf.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(buf.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    buf.geometry.setAttribute('aAlert', new THREE.BufferAttribute(buf.alert, 1).setUsage(THREE.DynamicDrawUsage));
  }
  if (neededIdx > buf.idxCap) {
    let cap = buf.idxCap;
    while (cap < neededIdx) cap *= 2;
    buf.idxCap = cap;
    buf.idx = new Uint32Array(cap);
    buf.geometry.setIndex(new THREE.BufferAttribute(buf.idx, 1).setUsage(THREE.DynamicDrawUsage));
  }
}

function commitBuffers(buf: DynamicBuffers, vertCount: number, idxCount: number): void {
  const g = buf.geometry;
  g.setDrawRange(0, idxCount);
  if (idxCount === 0) return;
  const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
  const colAttr = g.getAttribute('aColor') as THREE.BufferAttribute;
  const alphaAttr = g.getAttribute('aAlpha') as THREE.BufferAttribute;
  const alertAttr = g.getAttribute('aAlert') as THREE.BufferAttribute;
  const idxAttr = g.getIndex() as THREE.BufferAttribute;
  for (const attr of [posAttr, colAttr, alphaAttr, alertAttr]) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, vertCount * attr.itemSize);
    attr.needsUpdate = true;
  }
  idxAttr.clearUpdateRanges();
  idxAttr.addUpdateRange(0, idxCount);
  idxAttr.needsUpdate = true;
}

/** Число уникальных вершин полигона-веера (отбрасываем замыкающий дубликат `points[0]`, если он есть). */
function coneVertexCount(points: readonly Vec3[]): number {
  let n = points.length;
  if (n >= 4) {
    const first = points[0] as Vec3;
    const last = points[n - 1] as Vec3;
    if (Math.hypot(last.x - first.x, last.z - first.z) < 1e-4 && Math.abs(last.y - first.y) < 1e-4) {
      n--;
    }
  }
  return n;
}

export interface VisionConesOverlay {
  readonly fillMesh: THREE.Mesh;
  readonly edgeMesh: THREE.Mesh;
  set(cones: readonly VisionConeInput[] | undefined): void;
  setStyle(s: OverlayStyle): void;
  update(dt: number): void;
  dispose(): void;
}

export function createVisionConesOverlay(style: OverlayStyle): VisionConesOverlay {
  const fillBuf = createDynamicBuffers(256, 768);
  const edgeBuf = createDynamicBuffers(1024, 1536);

  const fillMaterial = overlayMaterial(VERT, FRAG, {});
  const edgeMaterial = overlayMaterial(VERT, FRAG, {});

  const fillMesh = new THREE.Mesh(fillBuf.geometry, fillMaterial);
  fillMesh.name = 'overlay.visionCones';
  fillMesh.renderOrder = RENDER_ORDER.visionCones;
  fillMesh.frustumCulled = false;
  fillMesh.visible = false;

  const edgeMesh = new THREE.Mesh(edgeBuf.geometry, edgeMaterial);
  edgeMesh.name = 'overlay.visionCones.outline';
  edgeMesh.renderOrder = RENDER_ORDER.visionConesEdge;
  edgeMesh.frustumCulled = false;
  edgeMesh.visible = false;

  const cNormalFill = new THREE.Color(VISION_CONE_COLORS.normalFill);
  const cAlertFill = new THREE.Color(VISION_CONE_COLORS.alertFill);
  const cNormalEdge = new THREE.Color(VISION_CONE_COLORS.normalEdge);
  const cAlertEdge = new THREE.Color(VISION_CONE_COLORS.alertEdge);

  const api: VisionConesOverlay = {
    fillMesh,
    edgeMesh,
    set(cones) {
      if (!cones || cones.length === 0) {
        fillBuf.geometry.setDrawRange(0, 0);
        edgeBuf.geometry.setDrawRange(0, 0);
        fillMesh.visible = false;
        edgeMesh.visible = false;
        return;
      }

      let totalFillVerts = 0;
      let totalFillIdx = 0;
      let totalEdgeVerts = 0;
      let totalEdgeIdx = 0;
      for (let ci = 0; ci < cones.length; ci++) {
        const n = coneVertexCount((cones[ci] as VisionConeInput).points);
        if (n < 3) continue;
        totalFillVerts += n;
        totalFillIdx += (n - 2) * 3;
        totalEdgeVerts += n * 4;
        totalEdgeIdx += n * 6;
      }

      if (totalFillIdx === 0) {
        fillBuf.geometry.setDrawRange(0, 0);
        edgeBuf.geometry.setDrawRange(0, 0);
        fillMesh.visible = false;
        edgeMesh.visible = false;
        return;
      }

      ensureCapacity(fillBuf, totalFillVerts, totalFillIdx);
      ensureCapacity(edgeBuf, totalEdgeVerts, totalEdgeIdx);

      let fv = 0;
      let fi = 0;
      let ev = 0;
      let ei = 0;

      for (let ci = 0; ci < cones.length; ci++) {
        const cone = cones[ci] as VisionConeInput;
        const pts = cone.points;
        const n = coneVertexCount(pts);
        if (n < 3) continue;

        const alert = cone.alert === true;
        const alertVal = alert ? 1 : 0;
        const fCol = alert ? cAlertFill : cNormalFill;
        const fAlpha = alert ? VISION_CONE_COLORS.alertFillOpacity : VISION_CONE_COLORS.normalFillOpacity;
        const eCol = alert ? cAlertEdge : cNormalEdge;
        const eAlpha = alert ? VISION_CONE_COLORS.alertEdgeOpacity : VISION_CONE_COLORS.normalEdgeOpacity;
        const halfW = alert ? VISION_CONE_COLORS.alertEdgeHalfWidth : VISION_CONE_COLORS.normalEdgeHalfWidth;

        // 1) Плоский полигон-веер от вершины наблюдателя (`pts[0]`).
        const baseFill = fv;
        for (let k = 0; k < n; k++) {
          const p = pts[k] as Vec3;
          const o = fv * 3;
          fillBuf.pos[o] = p.x;
          fillBuf.pos[o + 1] = p.y + VISION_CONE_LIFT;
          fillBuf.pos[o + 2] = p.z;
          fillBuf.col[o] = fCol.r;
          fillBuf.col[o + 1] = fCol.g;
          fillBuf.col[o + 2] = fCol.b;
          fillBuf.alpha[fv] = fAlpha;
          fillBuf.alert[fv] = alertVal;
          fv++;
        }
        for (let k = 1; k < n - 1; k++) {
          fillBuf.idx[fi++] = baseFill;
          fillBuf.idx[fi++] = baseFill + k;
          fillBuf.idx[fi++] = baseFill + k + 1;
        }

        // 2) Тонкий контрастный контур по периметру конуса (плоская лента на земле, стабильная в 450p).
        for (let k = 0; k < n; k++) {
          const a = pts[k] as Vec3;
          const b = pts[(k + 1) % n] as Vec3;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const len = Math.hypot(dx, dz);
          if (len < 1e-4) continue;
          const nx = (-dz / len) * halfW;
          const nz = (dx / len) * halfW;
          const ay = a.y + VISION_CONE_EDGE_LIFT;
          const by = b.y + VISION_CONE_EDGE_LIFT;
          const base = ev;

          const writeEdgeVert = (x: number, y: number, z: number) => {
            const o = ev * 3;
            edgeBuf.pos[o] = x;
            edgeBuf.pos[o + 1] = y;
            edgeBuf.pos[o + 2] = z;
            edgeBuf.col[o] = eCol.r;
            edgeBuf.col[o + 1] = eCol.g;
            edgeBuf.col[o + 2] = eCol.b;
            edgeBuf.alpha[ev] = eAlpha;
            edgeBuf.alert[ev] = alertVal;
            ev++;
          };

          writeEdgeVert(a.x - nx, ay, a.z - nz);
          writeEdgeVert(a.x + nx, ay, a.z + nz);
          writeEdgeVert(b.x - nx, by, b.z - nz);
          writeEdgeVert(b.x + nx, by, b.z + nz);

          edgeBuf.idx[ei++] = base;
          edgeBuf.idx[ei++] = base + 1;
          edgeBuf.idx[ei++] = base + 2;
          edgeBuf.idx[ei++] = base + 1;
          edgeBuf.idx[ei++] = base + 3;
          edgeBuf.idx[ei++] = base + 2;
        }
      }

      commitBuffers(fillBuf, fv, fi);
      commitBuffers(edgeBuf, ev, ei);
      fillMesh.visible = fi > 0;
      edgeMesh.visible = ei > 0;
    },
    setStyle(s) {
      applyCommonStyle(fillMaterial, s);
      applyCommonStyle(edgeMaterial, s);
    },
    update(dt) {
      if (!fillMesh.visible && !edgeMesh.visible) return;
      uniform<number>(fillMaterial, 'uTime').value += dt;
      uniform<number>(edgeMaterial, 'uTime').value += dt;
    },
    dispose() {
      fillBuf.geometry.dispose();
      edgeBuf.geometry.dispose();
      fillMaterial.dispose();
      edgeMaterial.dispose();
      fillMesh.removeFromParent();
      edgeMesh.removeFromParent();
    },
  };

  api.setStyle(style);
  return api;
}
