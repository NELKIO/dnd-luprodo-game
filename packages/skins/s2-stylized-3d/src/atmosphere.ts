/**
 * Свет и атмосфера S2 поверх готовой сцены scene3d (после `init`, до первого кадра):
 *
 * - **Свет.** Солнце ниже по яркости и краснее, небо и заполняющий свет — холодные, окружение HDRI слабее,
 *   факелы теплее, сильнее и дальше. Небо — тяжёлый сумеречный градиент палитры, туман сцены — холодный.
 * - **Лучи.** Несколько объёмных «лучей» закатного солнца (аддитивные ленты вдоль направления света, повёрнутые к
 *   камере вокруг своей оси) с пылью внутри — «пыль в лучах».
 * - **Частицы.** Искры над каждым факелом и костром, падающие листья с плюща, пепел над костром. Всё — общая
 *   система частиц scene3d (`presentApi.particles`), отдельных вызовов отрисовки нет. Низовой туман — эффект
 *   постобработки (`fogEffect.ts`), не частицы.
 */
import { type CompiledMap, groundHeightAt, type Vec3 } from '@luprodo/rules';
import { generateDecor, hash01, type Scene3D } from '@luprodo/scene3d';
import * as THREE from 'three';
import { S2_LIGHTS, S2_PALETTE } from './palette';
import type { S2Settings } from './settings';

type Particles = NonNullable<Scene3D['presentApi']>['particles'];
type EmitterSpec = Parameters<Particles['emit']>[0];
type Emitter = ReturnType<Particles['emit']>;

const UP = new THREE.Vector3(0, 1, 0);

/** Детерминированное псевдослучайное 0..1 по номеру и «соли» (через хеш scene3d). */
const h01 = (i: number, salt: number) => hash01(`s2:${i}:${salt}`);

/** Цвет торча scene3d (`PALETTE.torch`): по нему узнаются точечные источники факелов. */
const isSpare = (l: THREE.PointLight) => l.position.y < -50 || l.name.startsWith('fx-light');

export interface LightingReport {
  torches: number;
  sun: boolean;
  sky: boolean;
  /** Целевая плотность `THREE.FogExp2` для перспективной камеры (scene3d сбрасывает её при смене камеры). */
  fogDensity: number;
}

/** Перестроить свет сцены под S2. */
export function retuneLighting(scene: Scene3D, s: S2Settings): LightingReport {
  const three = scene.three.scene;
  const report: LightingReport = { torches: 0, sun: false, sky: false, fogDensity: 0 };
  const lightsGroup = scene.root.getObjectByName('lights');
  lightsGroup?.traverse((o) => {
    const dl = o as THREE.DirectionalLight;
    if (dl.isDirectionalLight) {
      if (dl.castShadow) {
        dl.color.set(S2_LIGHTS.sun.color);
        dl.intensity = S2_LIGHTS.sun.intensity;
        if (s.softShadows === 'vsm') {
          dl.shadow.radius = 7;
          dl.shadow.blurSamples = 12;
        }
        if (dl.shadow.mapSize.x !== s.shadowMapSize) {
          dl.shadow.mapSize.set(s.shadowMapSize, s.shadowMapSize);
          dl.shadow.map?.dispose();
          dl.shadow.map = null;
        }
        report.sun = true;
      } else {
        dl.color.set(S2_LIGHTS.fill.color);
        dl.intensity = S2_LIGHTS.fill.intensity;
      }
    }
    const hl = o as THREE.HemisphereLight;
    if (hl.isHemisphereLight) {
      hl.color.set(S2_LIGHTS.hemi.sky);
      hl.groundColor.set(S2_LIGHTS.hemi.ground);
      hl.intensity = S2_LIGHTS.hemi.intensity;
    }
  });
  scene.root.traverse((o) => {
    const pl = o as THREE.PointLight;
    if (!pl.isPointLight || isSpare(pl)) return;
    if (pl.name === 'atmo:candle-glow') {
      pl.color.set(S2_LIGHTS.candle.color);
      return;
    }
    pl.color.set(S2_LIGHTS.torch.color);
    const base = (pl.userData.base as number | undefined) ?? 9;
    pl.userData.base = (base * S2_LIGHTS.torch.intensity) / 9;
    pl.distance = Math.max(pl.distance, S2_LIGHTS.torch.distance);
    pl.decay = S2_LIGHTS.torch.decay;
    report.torches++;
  });
  // Холодные запасные источники огня тоже теплее по палитре.
  const sky = scene.root.getObjectByName('sky') as THREE.Mesh | undefined;
  const skyMat = sky?.material as THREE.ShaderMaterial | undefined;
  if (skyMat?.uniforms?.top && skyMat.uniforms.mid && skyMat.uniforms.horizon) {
    (skyMat.uniforms.top.value as THREE.Color).set(S2_LIGHTS.sky.top);
    (skyMat.uniforms.mid.value as THREE.Color).set(S2_LIGHTS.sky.mid);
    (skyMat.uniforms.horizon.value as THREE.Color)
      .set(S2_LIGHTS.fog)
      .lerp(new THREE.Color(S2_LIGHTS.sky.horizon), 0.55);
    report.sky = true;
  }
  if (three.fog instanceof THREE.FogExp2) {
    three.fog.color.set(S2_LIGHTS.fog);
    three.fog.density *= 0.35;
    report.fogDensity = three.fog.density;
  }
  three.background = new THREE.Color(S2_LIGHTS.fog);
  if (three.environment) three.environmentIntensity = S2_LIGHTS.environment;
  return report;
}

// ─── Лучи ────────────────────────────────────────────────────────────────────

const SHAFT_VERT = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aSize; // ширина, длина, фаза
uniform vec3 uAxis;
varying vec2 vUv;
varying float vPhase;
varying float vFade;
void main() {
  vec3 mid = aStart + uAxis * aSize.y * 0.5;
  vec3 toCam = normalize( cameraPosition - mid );
  vec3 side = cross( uAxis, toCam );
  float sl = length( side );
  side = sl > 1e-4 ? side / sl : vec3( 1.0, 0.0, 0.0 );
  vec3 wp = aStart + uAxis * ( position.y * aSize.y ) + side * ( position.x * aSize.x );
  vUv = vec2( position.x + 0.5, position.y );
  vPhase = aSize.z;
  vFade = smoothstep( 0.18, 0.55, sl );
  gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`;

const SHAFT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying float vPhase;
varying float vFade;
float h1( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
float n1( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h1( i ), h1( i + vec2( 1.0, 0.0 ) ), f.x ), mix( h1( i + vec2( 0.0, 1.0 ) ), h1( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
void main() {
  float x = abs( vUv.x * 2.0 - 1.0 );
  float across = 1.0 - smoothstep( 0.15, 1.0, x );
  float along = smoothstep( 0.0, 0.35, vUv.y ) * ( 1.0 - smoothstep( 0.55, 1.0, vUv.y ) );
  float streak = n1( vec2( vUv.x * 5.0 + vPhase * 7.0, vUv.y * 2.0 - uTime * 0.04 ) );
  float breathe = 0.8 + 0.2 * sin( uTime * 0.35 + vPhase * 6.2831 );
  float a = min( across * along * breathe * vFade * ( 0.7 + 0.45 * streak ) * uOpacity, 0.14 );
  gl_FragColor = vec4( uColor, a );
}`;

export interface Shaft {
  start: THREE.Vector3;
  width: number;
  length: number;
  phase: number;
}

interface Aabb {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** Заслоняют солнце: стены, колонны, блоки (арка), платформы галереи. */
const OCCLUDER_KINDS = new Set(['wall', 'pillar', 'block', 'platform']);

/** Луч `p + t·dir` (t ∈ (0, maxT]) пересекает бокс (метод плит). */
export function rayHitsBox(p: Vec3, dir: Vec3, b: Aabb, maxT = 80): boolean {
  let t0 = 1e-3;
  let t1 = maxT;
  for (const k of ['x', 'y', 'z'] as const) {
    const d = dir[k];
    if (Math.abs(d) < 1e-9) {
      if (p[k] < b.min[k] || p[k] > b.max[k]) return false;
      continue;
    }
    let a = (b.min[k] - p[k]) / d;
    let c = (b.max[k] - p[k]) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return false;
  }
  return true;
}

/** Освещена ли точка солнцем: луч к солнцу не задевает брашей-заслонок карты. */
export function sunlitAt(boxes: readonly Aabb[], p: Vec3, sunDir: Vec3): boolean {
  return !boxes.some((b) => rayHitsBox(p, sunDir, b));
}

/**
 * Лучи «света сквозь просветы»: точки падения — на краях освещённых полос пола (рядом поперёк луча есть тень от
 * стены, колонны или арки). Солнце проверяется по боксам брашей карты (аналитически, без сцены). Из кандидатов —
 * `count` точек, разнесённых не ближе `spacing` м (детерминированно). Верх луча уходит к солнцу на высоту `top`.
 */
export function planShafts(map: CompiledMap, sunDir: THREE.Vector3, count = 6, top = 13, spacing = 3.2): Shaft[] {
  const axis = sunDir.clone().negate().normalize();
  const across = new THREE.Vector3(-axis.z, 0, axis.x).normalize();
  const W = map.def.size.w;
  const D = map.def.size.d;
  const boxes = map.def.brushes.filter((b) => OCCLUDER_KINDS.has(b.kind));
  const inside = (x: number, z: number) =>
    boxes.some((b) => x >= b.min.x - 0.2 && x <= b.max.x + 0.2 && z >= b.min.z - 0.2 && z <= b.max.z + 0.2);
  const lit = (x: number, y: number, z: number) => sunlitAt(boxes, { x, y, z }, sunDir);
  const cands: THREE.Vector3[] = [];
  for (let x = 2; x <= W - 2; x += 0.75)
    for (let z = 2; z <= D - 2; z += 0.75) {
      const y = groundHeightAt(map, x, z);
      if (y > 0.6 || inside(x, z) || !lit(x, y + 0.6, z)) continue;
      const edge = [-1.3, 1.3].some((k) => {
        const qx = x + across.x * k;
        const qz = z + across.z * k;
        return !inside(qx, qz) && !lit(qx, groundHeightAt(map, qx, qz) + 0.6, qz);
      });
      if (edge) cands.push(new THREE.Vector3(x, y, z));
    }
  const picked: THREE.Vector3[] = [];
  const centre = new THREE.Vector3(W / 2, 0, D / 2);
  // Первый — ближайший к центру двора, дальше — самый далёкий от уже выбранных.
  if (cands.length) {
    picked.push(cands.reduce((a, b) => (a.distanceTo(centre) <= b.distanceTo(centre) ? a : b)));
    while (picked.length < count) {
      let best: THREE.Vector3 | null = null;
      let bestD = spacing;
      for (const c of cands) {
        const d = Math.min(...picked.map((p) => p.distanceTo(c)));
        if (d > bestD) {
          bestD = d;
          best = c;
        }
      }
      if (!best) break;
      picked.push(best);
    }
  }
  const len = top / Math.max(0.2, -axis.y);
  return picked.map((land, i) => ({
    start: land.clone().addScaledVector(axis, -len),
    width: 0.9 + h01(i, 3) * 1.1,
    length: len * 1.02,
    phase: h01(i, 5),
  }));
}

function buildShafts(shafts: Shaft[], axis: THREE.Vector3, opacity: number) {
  const base = new THREE.PlaneGeometry(1, 1, 1, 6);
  base.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  const start = new Float32Array(shafts.length * 3);
  const size = new Float32Array(shafts.length * 3);
  shafts.forEach((s, i) => {
    start.set([s.start.x, s.start.y, s.start.z], i * 3);
    size.set([s.width, s.length, s.phase], i * 3);
  });
  geo.setAttribute('aStart', new THREE.InstancedBufferAttribute(start, 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
  geo.instanceCount = shafts.length;
  const mat = new THREE.ShaderMaterial({
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    uniforms: {
      uAxis: { value: axis.clone() },
      uColor: { value: new THREE.Color(S2_PALETTE.torchCore).lerp(new THREE.Color(S2_LIGHTS.sun.color), 0.5) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  mat.name = 's2.shafts';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 's2:shafts';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return {
    mesh,
    update(t: number) {
      (mat.uniforms.uTime as THREE.IUniform).value = t;
    },
    dispose() {
      base.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}

// ─── Частицы ─────────────────────────────────────────────────────────────────

const SPARKS: EmitterSpec = {
  layer: 'add',
  rate: 7,
  life: [1.1, 2.6],
  dir: UP,
  spread: 0.5,
  speed: [0.6, 1.6],
  radius: 0.09,
  gravity: -0.25,
  drag: 0.4,
  color0: '#ffd27a',
  color1: '#e0400c',
  size: [0.05, 0.012],
  alpha: 1,
  duration: Number.POSITIVE_INFINITY,
  swirl: 0.9,
};

const SHAFT_DUST: EmitterSpec = {
  layer: 'add',
  rate: 1.8,
  burst: 6,
  life: [6, 11],
  dir: new THREE.Vector3(0.3, 0.2, 0.1),
  spread: 1.3,
  speed: [0.03, 0.12],
  radius: 0.55,
  color0: '#ffe2b4',
  color1: '#ffb980',
  size: [0.026, 0.016],
  alpha: 0.45,
  duration: Number.POSITIVE_INFINITY,
  swirl: 0.03,
};

const LEAVES: EmitterSpec = {
  layer: 'alpha',
  rate: 0.9,
  life: [5, 9],
  dir: new THREE.Vector3(0.35, -1, 0.15),
  spread: 0.7,
  speed: [0.2, 0.45],
  radius: 1.2,
  shape: 'disk',
  drag: 0.35,
  color0: '#7a5a2a',
  color1: '#5b3a20',
  size: [0.085, 0.07],
  alpha: 0.95,
  duration: Number.POSITIVE_INFINITY,
  swirl: 0.12,
};

const ASH: EmitterSpec = {
  layer: 'alpha',
  rate: 3,
  life: [3, 6],
  dir: UP,
  spread: 0.5,
  speed: [0.3, 0.8],
  radius: 0.4,
  drag: 0.3,
  color0: '#4a4246',
  color1: '#8a8088',
  size: [0.05, 0.03],
  alpha: 0.6,
  duration: Number.POSITIVE_INFINITY,
  swirl: 0.25,
};

const scaled = (s: EmitterSpec, k: number): EmitterSpec => ({
  ...s,
  rate: s.rate * k,
  ...(s.burst !== undefined ? { burst: Math.round(s.burst * k) } : {}),
});

export interface S2Atmosphere {
  group: THREE.Group;
  emitters: Emitter[];
  shafts: number;
  update(t: number, hideShafts?: boolean): void;
  dispose(): void;
}

export function createS2Atmosphere(
  scene: Scene3D,
  map: CompiledMap,
  s: S2Settings,
  sunDir: THREE.Vector3,
  quality: 'high' | 'low',
): S2Atmosphere {
  const group = new THREE.Group();
  group.name = 's2:atmosphere';
  const emitters: Emitter[] = [];
  const ps = scene.presentApi?.particles;
  const k = s.particles;
  const emit = (spec: EmitterSpec, at: THREE.Vector3) => {
    if (ps && k > 0) emitters.push(ps.emit(scaled(spec, k), at));
  };

  // Лучи и пыль в них.
  const axis = sunDir.clone().negate().normalize();
  const plan = s.shafts ? planShafts(map, sunDir) : [];
  const shafts = plan.length ? buildShafts(plan, axis, s.shaftOpacity) : null;
  if (shafts) group.add(shafts.mesh);
  for (const sh of plan) {
    for (const f of [0.55, 0.75, 0.9]) emit(SHAFT_DUST, sh.start.clone().addScaledVector(axis, sh.length * f));
  }

  // Искры над факелами.
  for (const p of map.def.props) {
    const torch = scene.prop(p.id)?.torch;
    if (torch) emit(SPARKS, torch.flame.clone().add(new THREE.Vector3(0, 0.12, 0)));
  }

  // Костёр и свечи — те же точки, что у декора scene3d (генератор детерминирован).
  const decor = generateDecor(map, scene.options.decorDensity * (quality === 'high' ? 1 : 0.6));
  for (const f of decor.flames) {
    const at = new THREE.Vector3(f.at.x, f.at.y, f.at.z);
    if (f.size === 'campfire') {
      emit({ ...SPARKS, rate: SPARKS.rate * 2.2, radius: 0.25, speed: [1, 2.4] }, at);
      emit(ASH, at.clone().add(new THREE.Vector3(0, 1.2, 0)));
    }
  }

  // Листья с плюща: по одному эмиттеру на каждый третий куст, верх побега.
  decor.placements
    .filter((p) => p.piece.includes('Vine'))
    .forEach((p, i) => {
      if (i % 3 !== 0) return;
      const b = p.box;
      const at = p.at
        ? new THREE.Vector3(p.at.x, p.at.y + 2.2, p.at.z)
        : new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
      emit(LEAVES, at);
    });

  scene.root.add(group);
  return {
    group,
    emitters,
    shafts: plan.length,
    update(t, hideShafts = false) {
      if (shafts) {
        shafts.mesh.visible = !hideShafts;
        if (!hideShafts) shafts.update(t);
      }
    },
    dispose() {
      for (const e of emitters) e.stop();
      shafts?.dispose();
      group.removeFromParent();
    },
  };
}
