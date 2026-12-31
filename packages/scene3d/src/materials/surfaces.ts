import type { RenderStyle } from '@luprodo/game';
import * as THREE from 'three';
import { type Surface, surfaceTile } from './detail';
import type { MaterialKind } from './palette';

// Metres per repeat, pigment contrast, slope gain and porosity response.
const finish: Record<Surface, [number, number, number, number]> = {
  stone: [2.8, 1.05, 0.82, 0.45],
  ground: [3.6, 1.18, 0.92, 0.52],
  meadow: [2.8, 1.25, 0.74, 0.35],
  wood: [1.15, 1.18, 0.67, 0.32],
  metal: [0.54, 0.78, 0.38, 0.2],
  cloth: [0.32, 0.85, 0.61, 0.38],
  character: [0.21, 0.55, 0.38, 0.26],
  foliage: [1.4, 1.15, 0.62, 0.4],
  prop: [0.96, 0.72, 0.55, 0.28],
  gouache: [1.65, 1.1, 0.56, 0.3],
};

// Material.clone() deliberately drops compile hooks. Carry shader ownership over to
// independently disposable cutaways, death fades, stealth and tinted prop instances.
const bindClone = new WeakMap<THREE.Material, (copy: THREE.Material) => void>();
export function cloneSurface<T extends THREE.Material>(source: T): T {
  const copy = source.clone();
  copy.onBeforeCompile = source.onBeforeCompile;
  copy.customProgramCacheKey = source.customProgramCacheKey;
  bindClone.get(source)?.(copy);
  return copy;
}

const declarations = /* glsl */ `
  varying vec3 vSurfacePos;
  varying vec3 vSurfaceN;
  uniform sampler2D uSurface;
  uniform sampler2D uBrush;
  uniform vec4 uFinish;
  // Almost all floor/slab fragments have one nonzero projection. Take
  // derivatives before diverging so bevels still pick the correct mip.
  vec4 projectTile(sampler2D tile, vec3 p, vec3 w, out vec3 slope) {
    vec3 dx = dFdx(p), dy = dFdy(p);
    if (w.y > 0.9999) {
      vec4 y = textureGrad(tile,p.xz,dx.xz,dy.xz);
      slope = vec3(y.g*2.-1.,0.,y.b*2.-1.);
      return y;
    }
    vec4 x = textureGrad(tile,p.zy,dx.zy,dy.zy), y = textureGrad(tile,p.xz,dx.xz,dy.xz), z = textureGrad(tile,p.xy,dx.xy,dy.xy);
    vec2 a = x.gb * 2.0 - 1.0, b = y.gb * 2.0 - 1.0, c = z.gb * 2.0 - 1.0;
    slope = vec3(0.,a.yx)*w.x + vec3(b.x,0.,b.y)*w.y + vec3(c,0.)*w.z;
    return x*w.x + y*w.y + z*w.z;
  }
`;
const relief = /* glsl */ `
  vec3 wSurface = vSurfaceN*vSurfaceN;
  wSurface *= wSurface;
  wSurface /= max(dot(wSurface,vec3(1.)),0.0001);
  vec3 slope;
  vec4 grain = projectTile(uSurface,vSurfacePos/uFinish.x,wSurface,slope);
  float stain = grain.r-0.5;
  float impasto = 0.;
  if (uLook.y > 0.) {
    vec3 bristles;
    vec4 daub = projectTile(uBrush,vSurfacePos/clamp(uFinish.x,0.52,2.1),wSurface,bristles);
    impasto = (daub.r-0.5)*uLook.y;
    slope = mix(slope,bristles,0.8*uLook.y);
    vec3 paint = mix(vec3(0.78,0.9,1.18),vec3(1.1,1.08,0.93),daub.r);
    diffuseColor.rgb *= mix(vec3(1.),paint,uLook.y);
  }
  diffuseColor.rgb *= max(0.3,1.+stain*uFinish.y*(1.-0.68*uLook.y-0.44*uLook.z)+impasto*0.24);
  roughnessFactor = clamp(roughnessFactor+(grain.a-0.5)*uFinish.w,0.12,1.);
  if (uLook.x*uMasonry > 0.) {
    vec3 ignored;
    float pool = projectTile(uSurface,vSurfacePos*0.126+0.42,wSurface,ignored).r;
    float wet = uLook.x*smoothstep(0.35,0.66,pool-stain*0.55)*mix(0.48,1.,wSurface.y);
    diffuseColor.rgb *= 1.-0.44*wet;
    roughnessFactor = mix(roughnessFactor*0.78,0.135,wet);
    slope *= 1.-0.68*wet;
  }
  // Transfer the surface gradient into view space via screen derivatives. This
  // works on non-uniform instances and deforming skin without authored tangents.
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 rx = cross(sy,nonPerturbedNormal), ry = cross(nonPerturbedNormal,sx);
  float det = dot(sx,rx);
  vec3 gradient = rx*dot(slope,dFdx(vSurfacePos)) + ry*dot(slope,dFdy(vSurfacePos));
  normal = normalize(normal + clamp(gradient * sign(det) / max(abs(det),1e-8),-0.7,0.7) * uFinish.z);
`;
const paintedLight = /* glsl */ `
  float grazing = 1.-saturate(dot(normal,geometryViewDir));
  if (uLook.y > 0.) {
    vec3 physical = outgoingLight;
    float lightness = dot(diffuseColor.rgb,vec3(0.213,0.715,0.072));
    vec3 pigment = max(vec3(0.),mix(vec3(lightness),diffuseColor.rgb,1.36));
    float wrap = saturate(0.52+0.48*dot(normal,normalize(vec3(-0.56,0.74,-0.36))));
    float shadow = 1.-smoothstep(0.06,0.58,dot(reflectedLight.directDiffuse,vec3(0.213,0.715,0.072)));
    outgoingLight *= mix(vec3(1.),vec3(0.59,0.85,1.32),shadow);
    outgoingLight = max(vec3(0.),mix(vec3(dot(outgoingLight,vec3(0.213,0.715,0.072))),outgoingLight,1.12));
    outgoingLight += pigment * mix(vec3(0.08,0.18,0.38),vec3(0.38,0.2,0.06),wrap);
    outgoingLight += vec3(1.,0.58,0.19)*grazing*grazing*wrap*0.64;
    outgoingLight = mix(physical,outgoingLight,uLook.y);
  } else if (uLook.z > 0.5) {
    float ridge = saturate(length(fwidth(nonPerturbedNormal))*1.6);
    outgoingLight += (0.32*pow(grazing,3.)+0.13*ridge)*(diffuseColor.rgb+vec3(0.28,0.22,0.14));
  }
  // A narrow three-quarter kicker separates silhouettes without lifting the black point.
  float edge = saturate(0.45+dot(normal,vec3(-0.55,0.74,-0.38)));
  outgoingLight += uRim * uSubject * edge * pow(grazing,3.);
`;

/** Shared PBR shader family for the battle and both turntables. Only the classic
 * boundary needs another program. All variants install identical uniform bindings
 * because Three can return a cached program with the last variant's uniforms. */
export function createSurfaceLibrary(
  initial: RenderStyle,
  ramp: THREE.DataTexture,
  high: boolean,
  lighting: { wetness: number; gouache: number; rim: readonly [number, number, number] } = {
    wetness: 0,
    gouache: 0.14,
    rim: [0.82, 0.44, 0.13],
  },
) {
  const tiles = new Map<Surface, THREE.DataTexture>();
  const materials = new Set<THREE.Material>();
  const look = new THREE.Uniform(new THREE.Vector3());
  const rim = new THREE.Uniform(new THREE.Vector3());
  const gradient = new THREE.Uniform(ramp);
  let classic = initial === 'classic';
  function select(style: RenderStyle, nextRamp = gradient.value, light = lighting) {
    lighting = light;
    gradient.value = nextRamp;
    // Wet masonry, gouache, miniature. Uniforms stay live even on cutaway clones.
    const miniature = style === 'diorama';
    look.value.set(light.wetness * (miniature ? 0.65 : 1), style === 'realism' ? light.gouache : 0, Number(miniature));
    rim.value.set(...light.rim).multiplyScalar(miniature ? 0.35 : 1);
    if (classic === (style === 'classic')) return;
    classic = !classic;
    for (const mat of materials) mat.needsUpdate = true;
  }
  select(initial);
  function tile(kind: Surface) {
    let t = tiles.get(kind);
    if (!t) {
      t = surfaceTile(kind);
      tiles.set(kind, t);
    }
    return t;
  }
  function remove({ target }: { target: THREE.Material }) {
    materials.delete(target);
    bindClone.delete(target);
    target.removeEventListener('dispose', remove);
  }
  function track(mat: THREE.Material) {
    materials.add(mat);
    bindClone.set(mat, track);
    mat.addEventListener('dispose', remove);
  }
  function apply(kind: MaterialKind, mat: THREE.Material) {
    if (!(mat instanceof THREE.MeshStandardMaterial) || materials.has(mat)) return;
    const surface = kind === 'character' && mat.metalness >= 0.45 ? 'metal' : kind;
    const detailed = high && surface !== 'vfx' && surface !== 'backdrop';
    const fixed = surface === 'stone' || surface === 'ground' || surface === 'meadow';
    if (surface === 'metal') {
      mat.metalness = 0.86;
      mat.roughness = 0.255;
    }
    if (surface === 'wood') mat.roughness = 0.68;
    if (surface === 'cloth') mat.roughness = 0.86;
    if (surface === 'character') mat.roughness = Math.min(mat.roughness, 0.68);
    const previous = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    const detail = detailed
      ? {
          uSurface: new THREE.Uniform(tile(surface)),
          uBrush: new THREE.Uniform(tile('gouache')),
          uFinish: new THREE.Uniform(new THREE.Vector4(...finish[surface])),
        }
      : {};
    const uMasonry = new THREE.Uniform(Number(surface === 'stone' || surface === 'ground'));
    const uSubject = new THREE.Uniform(Number(surface === 'character' || surface === 'metal' || surface === 'cloth'));
    track(mat);
    mat.customProgramCacheKey = () =>
      `lp:${classic}:${detailed}:${fixed}:${surface === 'vfx' || surface === 'backdrop'}:${key}`;
    mat.onBeforeCompile = (shader, renderer) => {
      previous.call(mat, shader, renderer);
      Object.assign(shader.uniforms, detail, { uLook: look, uRim: rim, uSubject, uMasonry, gradientMap: gradient });
      if (classic) {
        const toon = THREE.ShaderLib.toon;
        if (!toon) throw new Error('Missing Three toon shader');
        shader.vertexShader = toon.vertexShader;
        shader.fragmentShader = `#undef STANDARD\n#define USE_GRADIENTMAP\n${toon.fragmentShader}`;
        return;
      }
      if (surface === 'vfx' || surface === 'backdrop') return;
      if (detailed) {
        shader.vertexShader = `varying vec3 vSurfacePos; varying vec3 vSurfaceN;\n${shader.vertexShader}`.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          ${
            fixed
              ? `vSurfacePos = cameraPosition + (vec4(mvPosition.xyz,0.)*viewMatrix).xyz;
            vSurfaceN = inverseTransformDirection(transformedNormal,viewMatrix);`
              : `vSurfacePos = position; vSurfaceN = normal;`
          }`,
        );
      }
      shader.fragmentShader =
        `uniform vec3 uLook, uRim; uniform float uSubject, uMasonry;\n${detailed ? declarations : ''}\n${shader.fragmentShader}`
          .replace(
            '#include <lights_physical_fragment>',
            `${detailed ? relief : 'roughnessFactor = mix(roughnessFactor,0.34,uLook.x*uMasonry);'}
          if (uLook.z>0.5) diffuseColor.rgb = mix(diffuseColor.rgb,sqrt(diffuseColor.rgb),0.17);
          if (uLook.z>0.5) roughnessFactor = mix(0.59-0.24*uLook.x*uMasonry,0.29,metalnessFactor);
          if (uLook.y>0.) roughnessFactor = max(roughnessFactor,0.52*uLook.y*(1.-metalnessFactor*(1.-uLook.y)));
          #include <lights_physical_fragment>`,
          )
          .replace('#include <opaque_fragment>', `${paintedLight}\n#include <opaque_fragment>`);
    };
    mat.needsUpdate = true;
  }
  return {
    apply,
    select,
    dispose() {
      for (const target of materials) remove({ target });
      for (const t of tiles.values()) t.dispose();
      tiles.clear();
    },
  };
}
