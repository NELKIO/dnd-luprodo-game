import * as THREE from 'three';
import type { OverlayState, OverlayStyle } from '../types';
import { applyCommonStyle, FRAG_TAIL, GLSL_COMMON, overlayMaterial, RENDER_ORDER, SURFACE_VERT } from './common';

const colors = {
  alpha: 0x429cff,
  beta: 0xff525c,
  contested: 0xffb637,
  empty: 0xfff9e9,
  hidden: 0xfff9e9,
  unknown: 0xfff9e9,
};
const fragment = /* glsl */ `
${GLSL_COMMON}
uniform vec4 zone;
uniform vec3 chalk;
varying vec3 vWorld;
varying float vFloor;
void main() {
  vec3 p = vWorld - zone.xyz;
  if (vFloor < .5 || abs(p.y) > .6) discard;
  float r = length(p.xz);
  float edge = abs(r - zone.w);
  float dash = fract(atan(p.z, p.x) * (36.0 / 6.2831853) + .36);
  float stroke = lineA(edge, .073) * (1.0 - smoothstep(.67, .74, dash));
  float halo = .26 * (1.0 - smoothstep(.0, .34, edge));
  float alpha = max(stroke, halo + (r < zone.w ? .075 : .0)) * uOpacity;
  if (alpha < .004) discard;
  gl_FragColor = vec4(mix(chalk, vec3(1.), stroke * .23), alpha);
${FRAG_TAIL}
}`;

export function createBellZone(surface: THREE.BufferGeometry, style: OverlayStyle) {
  const zone = new THREE.Vector4();
  const chalk = new THREE.Color();
  const material = overlayMaterial(SURFACE_VERT, fragment, { zone: { value: zone }, chalk: { value: chalk } });
  const mesh = new THREE.Mesh(surface, material);
  mesh.name = 'overlay.bellZone';
  mesh.visible = false;
  mesh.renderOrder = RENDER_ORDER.rings;
  mesh.raycast = () => {};
  const setStyle = (s: OverlayStyle) => applyCommonStyle(material, s);
  setStyle(style);
  return {
    mesh,
    setStyle,
    set(value: OverlayState['bellZone']) {
      mesh.visible = !!value && value.radius > 0;
      if (!value) return;
      const { center, radius, controller } = value;
      zone.set(center.x, center.y, center.z, radius);
      chalk.set(colors[controller]);
    },
    dispose() {
      mesh.removeFromParent();
      material.dispose();
    },
  };
}
