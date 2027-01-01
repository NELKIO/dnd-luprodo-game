import * as THREE from 'three';
import type { OverlayStyle } from '../types';
import {
  applyCommonStyle,
  FRAG_TAIL,
  GLSL_COMMON,
  overlayMaterial,
  RENDER_ORDER,
  SURFACE_VERT,
  setColor,
  uniform,
} from './common';
import type { PointTarget } from './targetPreview';

const TELEPORT = '#7df2ff';
const SUMMON = '#ffd86b';

// Draw on the same fitted treads as the AoE, rather than burying a flat marker in a slope.
const SIGIL = /* glsl */ `
${GLSL_COMMON}
uniform vec4 uTarget;
uniform vec3 uInk;
uniform float uPulse;
uniform bool uSummon;
varying vec3 vWorld;
varying float vFloor;
void main() {
  vec3 d = vWorld - uTarget.xyz;
  vec2 q = abs(d.xz) / uTarget.w;
  float r = length(q);
  float aa = uSnap > 0.0 ? 0.0 : clamp(fwidth(r), 0.01, 0.15);
  if (vFloor < 0.5 || abs(d.y) > max(0.65, uTarget.w) || r > 1.65) discard;
  float pulse = uPulse > 0.0 ? 0.86 + 0.14 * sin(uTime * 6.2831853 * uPulse) : 1.0;
  float rim = abs(r - 1.0) - 0.068;
  float rune;
  if (uSummon) {
    // Two interlocked squares, diamond tips and a bright central spark.
    float a = abs(max(q.x, q.y) - 0.55);
    float b = abs((q.x + q.y) * 0.7071 - 0.55);
    rune = min(min(a,b) - 0.054, r - 0.18);
  } else {
    float star = min(q.x,q.y) + 0.38 * max(q.x,q.y) - 0.27;
    float ticks = max(min(q.x,q.y) - 0.085, abs(max(q.x,q.y) - 1.1) - 0.22);
    rune = min(star, ticks);
  }
  float dist = min(rim, rune);
  float fill = aa > 0.0 ? 1.0 - smoothstep(-aa, aa, dist) : step(dist, 0.0);
  float outline = aa > 0.0 ? 1.0 - smoothstep(0.08-aa, 0.08+aa, dist) : step(dist, 0.08);
  float halo = uGlow > 0.0 ? 0.46 * exp(-abs(r - 1.0) * 5.0) : 0.0;
  vec3 ink = mix(uInk, vec3(1.0), 0.6 * (1.0-smoothstep(0.0,0.5,r)));
  vec3 col = mix(ink, vec3(0.012,0.018,0.035), outline - fill);
  float alpha = max(outline, max(halo, 0.2 * step(r,1.0))) * pulse * uOpacity;
  gl_FragColor = vec4(col, alpha);
${FRAG_TAIL}
}
`;

const DOT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0);
  mv.xy += position.xy * 0.14;
  gl_Position = projectionMatrix * mv;
}
`;
const DOT_FRAG = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uInk;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  float core = 1.0 - smoothstep(0.28, 0.55, r);
  float glow = 0.58 * (1.0 - smoothstep(0.38, 1.0, r));
  gl_FragColor = vec4(mix(uInk, vec3(1.0), 0.72 * core), max(core, glow) * uOpacity);
${FRAG_TAIL}
}
`;

const MAX_DOTS = 112;

export function createPointTarget(surface: THREE.BufferGeometry, style: OverlayStyle) {
  const target = new THREE.Vector4();
  const sigil = new THREE.Mesh(
    surface,
    overlayMaterial(SURFACE_VERT, SIGIL, {
      uTarget: { value: target },
      uInk: { value: new THREE.Color() },
      uSummon: { value: false },
      uPulse: { value: 0 },
    }),
  );
  const arc = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(2, 2),
    overlayMaterial(DOT_VERT, DOT_FRAG, {
      uInk: { value: new THREE.Color(TELEPORT) },
    }),
    MAX_DOTS,
  );
  sigil.name = 'overlay.sigil';
  arc.name = 'overlay.teleportArc';
  sigil.renderOrder = arc.renderOrder = RENDER_ORDER.markers;
  sigil.visible = arc.visible = sigil.frustumCulled = arc.frustumCulled = false;
  arc.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const matrix = new THREE.Matrix4();
  function setStyle(s: OverlayStyle) {
    applyCommonStyle(sigil.material, s);
    applyCommonStyle(arc.material, s);
    uniform<number>(sigil.material, 'uPulse').value = s.aoe.pulse;
  }
  setStyle(style);
  return {
    sigil,
    arc,
    setStyle,
    set(point?: PointTarget) {
      sigil.visible = !!point;
      arc.visible = false;
      arc.count = 0;
      if (!point) return;
      const { at, radius, kind } = point;
      target.set(at.x, at.y, at.z, radius);
      uniform<boolean>(sigil.material, 'uSummon').value = kind === 'summon';
      setColor(sigil.material, 'uInk', kind === 'summon' ? SUMMON : TELEPORT);
      if (point.kind !== 'teleport' || !point.from) return;
      const { from } = point;
      const dx = at.x - from.x,
        dy = at.y - from.y,
        dz = at.z - from.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 0.5) return;
      const height = THREE.MathUtils.clamp(distance * 0.22, 0.65, 2.4);
      arc.count = Math.min(MAX_DOTS, Math.ceil(distance / 0.32));
      for (let i = 0; i < arc.count; i++) {
        const t = (i + 1) / (arc.count + 1);
        const y = from.y + dy * t + 0.12 + 4 * height * t * (1 - t);
        arc.setMatrixAt(i, matrix.makeTranslation(from.x + dx * t, y, from.z + dz * t));
      }
      arc.instanceMatrix.needsUpdate = true;
      arc.visible = true;
    },
    update(dt: number) {
      uniform<number>(sigil.material, 'uTime').value += dt;
    },
    dispose() {
      arc.dispose();
      arc.geometry.dispose();
      arc.material.dispose();
      arc.removeFromParent();
      sigil.material.dispose();
      sigil.removeFromParent();
    },
  };
}
