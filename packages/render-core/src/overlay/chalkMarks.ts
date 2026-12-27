import type { CompiledMap, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { OverlayState, OverlayStyle } from '../types';
import { applyCommonStyle, FRAG_TAIL, GLSL_COMMON, overlayMaterial, RENDER_ORDER } from './common';
import { buildRibbon, createPathSamples, samplePath } from './path';

type Mark = NonNullable<OverlayState['chalkMarks']>[number];
const vert = /* glsl */ `
attribute float dist;
attribute float side;
uniform float uLift;
varying vec2 vInk;
void main(){
  vInk=vec2(dist,side);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position + vec3(0.,uLift+.017,0.),1.);
}`;
const frag = /* glsl */ `
${GLSL_COMMON}
uniform vec3 ink;
uniform float opacity;
varying vec2 vInk;
void main(){
  float phase=fract(vInk.x/.45);
  float dash=1.-smoothstep(.60,.71,phase);
  float a=dash*(1.-smoothstep(.58,1.,abs(vInk.y)))*opacity*uOpacity;
  if(a<.004) discard;
  gl_FragColor=vec4(ink,a);
${FRAG_TAIL}
}`;

// One batched ribbon per layer, including arrowheads. Zero raycasts, never a movement target.
function strokes(name: string, map: CompiledMap, style: OverlayStyle, ghost = false) {
  const material = overlayMaterial(vert, frag, {
    ink: { value: new THREE.Color(ghost ? 0xeac079 : 0xfffdf4) },
    opacity: { value: ghost ? 0.49 : 1 },
  });
  const geometry = new THREE.BufferGeometry();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `overlay.${name}`;
  mesh.renderOrder = ghost ? RENDER_ORDER.path - 1 : RENDER_ORDER.markers;
  mesh.raycast = () => {};
  mesh.frustumCulled = false;
  mesh.visible = false;
  const setStyle = (s: OverlayStyle) => applyCommonStyle(material, s);
  setStyle(style);
  const samples = createPathSamples();
  function set(paths: Vec3[][]) {
    const positions: number[] = [],
      sides: number[] = [],
      distances: number[] = [],
      indices: number[] = [];
    for (const points of paths) {
      const n = samplePath(points, map, samples);
      if (n < 2) continue;
      const p = new Float32Array(6 * n),
        side = new Float32Array(2 * n),
        dist = new Float32Array(2 * n);
      buildRibbon(samples, ghost ? 0.105 : 0.073, p, side, dist);
      const first = sides.length;
      for (let j = first; j < first + 2 * n - 2; j += 2) indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
      for (const value of p) positions.push(value);
      for (const value of side) sides.push(value);
      for (const value of dist) distances.push(value);
    }
    mesh.visible = indices.length > 0;
    if (!mesh.visible) return;
    // Release GPU buffers before replacing the attributes (marks change rarely, never per frame).
    geometry.dispose();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('side', new THREE.Float32BufferAttribute(sides, 1));
    geometry.setAttribute('dist', new THREE.Float32BufferAttribute(distances, 1));
    geometry.setIndex(indices);
  }
  return {
    mesh,
    set,
    setStyle,
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

function pathsFor({ kind, from, to }: Mark): Vec3[][] {
  const radius = kind === 'danger' ? 0.86 : 0.32;
  if (!from || kind === 'danger' || kind === 'ack' || Math.hypot(to.x - from.x, to.z - from.z) < 0.05) {
    return [
      Array.from({ length: 49 }, (_, i) => ({
        x: to.x + radius * Math.cos((i * Math.PI) / 24),
        z: to.z + radius * Math.sin((i * Math.PI) / 24),
        y: to.y,
      })),
    ];
  }
  const angle = Math.atan2(from.z - to.z, from.x - to.x);
  const paths = [[from, to]];
  for (const back of kind === 'push' ? [0, 0.34] : [0]) {
    const tip = { x: to.x + back * Math.cos(angle), z: to.z + back * Math.sin(angle), y: to.y };
    for (const delta of [-0.65, 0.65])
      paths.push([
        tip,
        { x: tip.x + 0.3 * Math.cos(angle + delta), z: tip.z + 0.3 * Math.sin(angle + delta), y: tip.y },
      ]);
  }
  return paths;
}

function badge(m: Mark, style: OverlayStyle) {
  const initial = 'authorInitial' in m ? m.authorInitial : m.initial;
  const symbol = m.kind === 'danger' ? '!' : m.kind === 'ack' ? '✓' : m.kind === 'push' ? '»' : '→';
  const text = [initial, symbol, 'acked' in m && m.acked ? '✓' : ''].filter(Boolean).join(' ');
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : undefined;
  if (canvas) {
    canvas.width = 192;
    canvas.height = 80;
  }
  const ctx = canvas?.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(25,27,34,.88)';
    ctx.beginPath();
    ctx.roundRect(2, 2, 188, 76, 36);
    ctx.fill();
    ctx.strokeStyle = '#fff9ea';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fff9ea';
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 96, 42, 164);
  }
  const map = canvas && ctx ? new THREE.CanvasTexture(canvas) : null;
  if (map) map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map,
      depthWrite: false,
      depthTest: style.depthTest,
      toneMapped: false,
      fog: false,
      opacity: 'draft' in m && m.draft ? 0.65 : 1,
    }),
  );
  sprite.name = 'overlay.chalk.badge';
  sprite.userData.text = text;
  sprite.raycast = () => {};
  sprite.position.set(m.to.x, m.to.y + 0.66, m.to.z);
  sprite.scale.set(1.38, 0.575, 1);
  sprite.renderOrder = RENDER_ORDER.icons;
  return sprite;
}

export function createChalkMarks(group: THREE.Group, map: CompiledMap, initial: OverlayStyle) {
  let style = initial;
  const chalk = strokes('chalkMarks', map, style);
  const ghost = strokes('forkGhostPath', map, style, true);
  const badges: ReturnType<typeof badge>[] = [];
  group.add(chalk.mesh, ghost.mesh);
  let lastMarks: OverlayState['chalkMarks'];
  let lastGhost: OverlayState['forkGhostPath'];
  function clear() {
    for (const sprite of badges) {
      sprite.removeFromParent();
      sprite.material.map?.dispose();
      sprite.material.dispose();
    }
    badges.length = 0;
  }
  return {
    set({ chalkMarks, forkGhostPath }: OverlayState) {
      if (forkGhostPath !== lastGhost) {
        lastGhost = forkGhostPath;
        ghost.set(forkGhostPath ? [forkGhostPath] : []);
      }
      if (chalkMarks === lastMarks) return;
      lastMarks = chalkMarks;
      clear();
      chalk.set(chalkMarks?.flatMap(pathsFor) ?? []);
      for (const mark of chalkMarks ?? []) {
        const sprite = badge(mark, style);
        group.add(sprite);
        badges.push(sprite);
      }
    },
    setStyle(s: OverlayStyle) {
      style = s;
      chalk.setStyle(s);
      ghost.setStyle(s);
      for (const sprite of badges) sprite.material.depthTest = s.depthTest;
    },
    dispose() {
      clear();
      chalk.dispose();
      ghost.dispose();
    },
  };
}
