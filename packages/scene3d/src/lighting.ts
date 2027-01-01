/**
 * Свет и небо: низкое тёплое солнце (`MapDef.lighting.sunDir`, высота не ниже `MIN_SUN_ELEVATION` — иначе стены
 * накрывают тенью весь двор), холодный полусферический свет, туман цвета горизонта, HDRI заката как фон и окружение.
 */
import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import { PALETTE } from './materials/palette';

/** Минимальная высота солнца над горизонтом, рад (≈ 24°). */
export const MIN_SUN_ELEVATION = 0.42;

export interface SceneLights {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  /** Слабая заполняющая подсветка теней (холодная, с противоположной стороны). */
  fill: THREE.DirectionalLight;
  group: THREE.Group;
  dispose(): void;
}

/** Направление на солнце с ограничением высоты. */
export function sunDirection(map: CompiledMap): THREE.Vector3 {
  const s = map.def.lighting.sunDir ?? { x: -0.5, y: 0.6, z: -0.4 };
  const h = Math.hypot(s.x, s.z) || 1;
  const el = Math.max(Math.atan2(s.y, h), MIN_SUN_ELEVATION);
  return new THREE.Vector3((s.x / h) * Math.cos(el), Math.sin(el), (s.z / h) * Math.cos(el)).normalize();
}

export function createLights(map: CompiledMap, opts: { shadows: boolean; shadowSize: number }): SceneLights {
  const group = new THREE.Group();
  group.name = 'lights';
  const W = map.def.size.w;
  const D = map.def.size.d;
  const center = new THREE.Vector3(W / 2, 0, D / 2);
  const dir = sunDirection(map);
  const sun = new THREE.DirectionalLight(PALETTE.sun, 3.1);
  sun.position.copy(center).addScaledVector(dir, 60);
  sun.target.position.copy(center);
  if (opts.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(opts.shadowSize, opts.shadowSize);
    const half = Math.max(W, D) * 0.78;
    const cam = sun.shadow.camera;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 20;
    cam.far = 110;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 3;
  }
  const hemi = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.05);
  const fill = new THREE.DirectionalLight('#8d8fd8', 0.35);
  fill.position.copy(center).addScaledVector(new THREE.Vector3(-dir.x, 0.6, -dir.z).normalize(), 50);
  fill.target.position.copy(center);
  group.add(sun, sun.target, hemi, fill, fill.target);
  if (map.def.id === 'eclipseForge') {
    // Ambient adds to the existing irradiance uniform, even under the eclipse's dim key.
    const bounce = new THREE.AmbientLight('#ffbb87', 0.56);
    bounce.name = 'forge:bounce';
    group.add(bounce);
  }
  return {
    sun,
    hemi,
    fill,
    group,
    dispose() {
      sun.dispose(); // DirectionalLight owns its shadow render targets.
      hemi.dispose();
      fill.dispose();
    },
  };
}

/** Градиентное небо (запасной вариант без HDRI и фон для `toon`/`flat`): верх → середина → горизонт. */
export function gradientSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(PALETTE.skyTop) },
      mid: { value: new THREE.Color(PALETTE.skyMid) },
      horizon: { value: new THREE.Color(PALETTE.skyHorizon) },
      sunDir: { value: new THREE.Vector3(-0.8, 0.3, -0.5).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        // Infinite dome: translation must not drag the horizon during flight.
        vDir = normalize( position );
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp( normalize(vDir).y, -0.2, 1.0 );
        vec3 c = mix( horizon, mid, smoothstep( 0.0, 0.25, h ) );
        c = mix( c, top, smoothstep( 0.2, 0.85, h ) );
        // sunDir is a unit vector outdoors and zero indoors.
        float s = max( dot( normalize( vDir ), sunDir ), 0.0 );
        c += vec3( 1.0, 0.62, 0.35 ) * ( pow( s, 24.0 ) * 0.55 + pow( s, 4.0 ) * 0.12 );
        gl_FragColor = vec4( c, 1.0 );
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
