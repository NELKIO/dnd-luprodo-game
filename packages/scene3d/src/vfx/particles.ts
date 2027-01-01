/**
 * Общая система частиц (все эффекты сцены — два вызова отрисовки): пул точек-спрайтов с мягким круглым ядром,
 * аддитивный слой (огонь, искры, магия) и обычный (дым, пыль). Эмиттеры живут в мире или привязаны к объекту.
 * Обновление на CPU без аллокаций в кадре.
 */
import * as THREE from 'three';
import { AnimeCombat } from './animeCombat';

export type BlendLayer = 'add' | 'alpha';

export interface EmitterSpec {
  layer: BlendLayer;
  /** Частиц в секунду (0 — только `burst`). */
  rate: number;
  /** Разовый выброс при создании. */
  burst?: number;
  life: [number, number];
  /** Начальная скорость: направление + разброс (рад) и модуль. */
  dir: THREE.Vector3;
  spread: number;
  speed: [number, number];
  /** Разброс точки рождения: сфера/диск радиуса. */
  radius: number;
  shape?: 'sphere' | 'disk' | 'ring';
  gravity?: number;
  drag?: number;
  /** Цвет в начале и в конце жизни (линейная интерполяция). */
  color0: THREE.ColorRepresentation;
  color1: THREE.ColorRepresentation;
  /** Размер, м: начало → конец. */
  size: [number, number];
  /** Прозрачность: максимум (рост в первые 15 % жизни, спад к концу). */
  alpha: number;
  /** Длительность эмиттера, с; `Infinity` — пока не остановят. */
  duration: number;
  /** Вихрь вокруг вертикали через точку эмиттера (рад/с). */
  swirl?: number;
}

export interface Emitter {
  readonly spec: EmitterSpec;
  /** Точка эмиттера (мир); можно двигать. */
  readonly position: THREE.Vector3;
  /** Привязка к объекту: позиция берётся из него (+ `offset`). */
  follow: THREE.Object3D | null;
  offset: THREE.Vector3;
  /** Множитель интенсивности (0 — не рождать). */
  intensity: number;
  stop(): void;
  readonly alive: boolean;
}

const MAX = 6000;
/** Предел размера частицы на экране: доля высоты кадра (≈ 86 px при 1080 строках). */
const MAX_POINT_FRACTION = 0.08;

interface Layer {
  points: THREE.Points;
  pos: Float32Array;
  col: Float32Array;
  size: Float32Array;
  alpha: Float32Array;
  vel: Float32Array;
  age: Float32Array;
  life: Float32Array;
  /** Индекс спецификации (для цвета/размера по жизни). */
  owner: (EmitterImpl | null)[];
  free: number[];
  count: number;
}

interface EmitterImpl extends Emitter {
  spec: EmitterSpec;
  acc: number;
  t: number;
  stopped: boolean;
  c0: THREE.Color;
  c1: THREE.Color;
  centerX: number;
  centerZ: number;
  live: number;
}

function makeLayer(blend: BlendLayer, uniforms: Record<string, THREE.IUniform>): Layer {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX * 3);
  const col = new Float32Array(MAX * 3);
  const size = new Float32Array(MAX);
  const alpha = new Float32Array(MAX);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexColors: true,
    fog: false,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uViewport;
      uniform float uPersp;
      void main() {
        vColor = color;
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        gl_Position = projectionMatrix * mv;
        float k = uPersp > 0.5 ? projectionMatrix[1][1] * uViewport * 0.5 / max( -mv.z, 0.05 )
                               : projectionMatrix[1][1] * uViewport * 0.5;
        // Предел размера точки — доля высоты кадра: крупные близкие частицы дороже всего по заливке.
        gl_PointSize = aAlpha > 0.0 ? clamp( aSize * k, 1.0, uViewport * ${MAX_POINT_FRACTION.toFixed(3)} ) : 0.0;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = dot( d, d ) * 4.0;
        float a = 1.0 - smoothstep( 0.0, 1.0, r );
        a *= a;
        if ( a * vAlpha < 0.004 ) discard;
        vec3 safeColor = clamp( vColor, vec3( 0.0 ), vec3( 64.0 ) );
        gl_FragColor = vec4( safeColor, clamp( a * vAlpha, 0.0, 1.0 ) );
        #include <colorspace_fragment>
      }`,
  });
  mat.name = `scene3d.vfx.particles.${blend}`;
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = blend === 'add' ? 5 : 4;
  points.name = `vfx:particles:${blend}`;
  return {
    points,
    pos,
    col,
    size,
    alpha,
    vel: new Float32Array(MAX * 3),
    age: new Float32Array(MAX),
    life: new Float32Array(MAX),
    owner: new Array(MAX).fill(null),
    free: [],
    count: 0,
  };
}

export interface ParticleSystem {
  readonly combat?: AnimeCombat;
  readonly group: THREE.Group;
  emit(spec: EmitterSpec, at: THREE.Vector3 | THREE.Object3D, offset?: THREE.Vector3): Emitter;
  update(dt: number, camera: THREE.Camera, viewportHeight: number): void;
  /** Живых частиц (для отчёта и тестов). */
  readonly live: number;
  clear(): void;
  dispose(): void;
}

const LAYERS: readonly BlendLayer[] = ['add', 'alpha'];
const ATTRS = ['position', 'color', 'aSize', 'aAlpha'] as const;

const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

export function createParticleSystem(reducedMotion?: () => boolean): ParticleSystem {
  const uniforms = { uViewport: { value: 1080 }, uPersp: { value: 1 } };
  const layers: Record<BlendLayer, Layer> = { add: makeLayer('add', uniforms), alpha: makeLayer('alpha', uniforms) };
  const group = new THREE.Group();
  group.name = 'vfx:particles';
  const combat = new AnimeCombat(reducedMotion);
  group.add(layers.alpha.points, layers.add.points, combat.vfxGroup, combat.spectacle.scarsGroup);
  /** Эмиттеры — массив (кадр без итераторов), удаление перестановкой с последним. */
  const emitters: EmitterImpl[] = [];
  let live = 0;

  const spawn = (e: EmitterImpl) => {
    if (!Number.isFinite(e.position.x + e.position.y + e.position.z)) return;
    const L = layers[e.spec.layer];
    let i = -1;
    // Свободные слоты; индексы за хвостом (после укорачивания пула) и занятые — устаревшие, выбрасываются.
    while (L.free.length) {
      const j = L.free.pop() as number;
      if (j < L.count && !L.owner[j]) {
        i = j;
        break;
      }
    }
    if (i < 0) {
      if (L.count < MAX) i = L.count++;
      else return;
    }
    const s = e.spec;
    const origin = e.position;
    // Точка рождения.
    let ox = 0;
    let oy = 0;
    let oz = 0;
    if (s.radius > 0) {
      const a = Math.random() * Math.PI * 2;
      if (s.shape === 'disk' || s.shape === 'ring') {
        const r = s.shape === 'ring' ? s.radius : s.radius * Math.sqrt(Math.random());
        ox = Math.cos(a) * r;
        oz = Math.sin(a) * r;
      } else {
        const u = Math.random() * 2 - 1;
        const r = s.radius * Math.cbrt(Math.random());
        const k = Math.sqrt(1 - u * u);
        ox = Math.cos(a) * k * r;
        oy = u * r;
        oz = Math.sin(a) * k * r;
      }
    }
    L.pos[i * 3] = origin.x + ox;
    L.pos[i * 3 + 1] = origin.y + oy;
    L.pos[i * 3 + 2] = origin.z + oz;
    // Направление в конусе.
    if (s.dir.lengthSq() < 1e-8) _d.set(0, 1, 0);
    else _d.copy(s.dir).normalize();
    if (s.spread > 0) {
      _q.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      if (_q.lengthSq() < 1e-8) _q.set(1, 0, 0);
      else _q.normalize();
      _d.addScaledVector(_q, Math.tan(Math.min(s.spread, 1.5)) * Math.random());
      if (_d.lengthSq() < 1e-8) _d.set(0, 1, 0);
      else _d.normalize();
    }
    const sp = s.speed[0] + Math.random() * (s.speed[1] - s.speed[0]);
    L.vel[i * 3] = _d.x * sp;
    L.vel[i * 3 + 1] = _d.y * sp;
    L.vel[i * 3 + 2] = _d.z * sp;
    L.age[i] = 0;
    L.life[i] = s.life[0] + Math.random() * (s.life[1] - s.life[0]);
    L.owner[i] = e;
    e.live++;
    live++;
  };

  const sys: ParticleSystem = {
    group,
    combat,
    get live() {
      return live;
    },
    emit(spec, at, offset) {
      const follow = (at as THREE.Object3D).isObject3D ? (at as THREE.Object3D) : null;
      const e: EmitterImpl = {
        spec,
        position: new THREE.Vector3(),
        follow,
        offset: offset ? offset.clone() : new THREE.Vector3(),
        intensity: 1,
        acc: 0,
        t: 0,
        stopped: false,
        c0: new THREE.Color(spec.color0),
        c1: new THREE.Color(spec.color1),
        centerX: 0,
        centerZ: 0,
        live: 0,
        stop() {
          this.stopped = true;
        },
        get alive() {
          return !this.stopped || this.live > 0;
        },
      };
      if (follow) e.position.copy(follow.getWorldPosition(_p)).add(e.offset);
      else e.position.copy(at as THREE.Vector3).add(e.offset);
      // Infinite duration is intentional for auras, never for a burst or its particle lifetime.
      if (
        !(spec.duration >= 0) ||
        !Number.isFinite(spec.rate) ||
        ![
          spec.dir.x,
          spec.dir.y,
          spec.dir.z,
          spec.spread,
          spec.radius,
          ...spec.speed,
          ...spec.life,
          ...spec.size,
          spec.gravity ?? 0,
          spec.drag ?? 0,
          spec.swirl ?? 0,
          spec.alpha,
          spec.burst ?? 0,
        ].every(Number.isFinite) ||
        Math.min(...spec.life) <= 0
      ) {
        e.stop();
        return e;
      }
      emitters.push(e);
      const burst = Math.min(MAX, spec.burst ?? 0);
      for (let k = 0; k < burst; k++) spawn(e);
      return e;
    },
    update(dt, camera, viewportHeight) {
      if (!Number.isFinite(dt) || dt < 0) return;
      combat.tick(dt, camera);
      if (Number.isFinite(viewportHeight) && viewportHeight > 0) uniforms.uViewport.value = viewportHeight;
      uniforms.uPersp.value = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? 1 : 0;
      for (let n = emitters.length - 1; n >= 0; n--) {
        const e = emitters[n] as EmitterImpl;
        if (e.follow) {
          e.follow.getWorldPosition(_p).add(e.offset);
          if (Number.isFinite(_p.x + _p.y + _p.z)) e.position.copy(_p);
        }
        const activeDt = Math.min(dt, e.spec.duration - e.t);
        e.t += dt;
        if (!e.stopped && activeDt > 0 && e.spec.rate > 0 && e.intensity > 0 && Number.isFinite(e.intensity)) {
          e.acc = Math.min(MAX, e.acc + activeDt * e.spec.rate * e.intensity);
          while (e.acc >= 1) {
            e.acc -= 1;
            spawn(e);
          }
        }
        if (e.t >= e.spec.duration) e.stopped = true;
        if (e.stopped && e.live <= 0) {
          emitters[n] = emitters[emitters.length - 1] as EmitterImpl;
          emitters.pop();
        }
      }
      for (let li = 0; li < LAYERS.length; li++) {
        const L = layers[LAYERS[li] as BlendLayer];
        let maxUsed = 0;
        for (let i = 0; i < L.count; i++) {
          const e = L.owner[i];
          if (!e) {
            L.alpha[i] = 0;
            continue;
          }
          L.age[i] = (L.age[i] as number) + dt;
          const life = L.life[i] as number;
          const t = (L.age[i] as number) / life;
          if (t >= 1) {
            L.owner[i] = null;
            L.alpha[i] = 0;
            L.free.push(i);
            e.live--;
            live--;
            continue;
          }
          maxUsed = i + 1;
          const s = e.spec;
          const j = i * 3;
          const drag = s.drag ? Math.max(0, 1 - s.drag * dt) : 1;
          L.vel[j] = (L.vel[j] as number) * drag;
          L.vel[j + 1] = (L.vel[j + 1] as number) * drag - (s.gravity ?? 0) * dt;
          L.vel[j + 2] = (L.vel[j + 2] as number) * drag;
          if (s.swirl) {
            const dx = (L.pos[j] as number) - e.position.x;
            const dz = (L.pos[j + 2] as number) - e.position.z;
            L.vel[j] = (L.vel[j] as number) - dz * s.swirl * dt * 4;
            L.vel[j + 2] = (L.vel[j + 2] as number) + dx * s.swirl * dt * 4;
          }
          L.pos[j] = (L.pos[j] as number) + (L.vel[j] as number) * dt;
          L.pos[j + 1] = (L.pos[j + 1] as number) + (L.vel[j + 1] as number) * dt;
          L.pos[j + 2] = (L.pos[j + 2] as number) + (L.vel[j + 2] as number) * dt;
          L.col[j] = e.c0.r + (e.c1.r - e.c0.r) * t;
          L.col[j + 1] = e.c0.g + (e.c1.g - e.c0.g) * t;
          L.col[j + 2] = e.c0.b + (e.c1.b - e.c0.b) * t;
          L.size[i] = s.size[0] + (s.size[1] - s.size[0]) * t;
          const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
          L.alpha[i] = s.alpha * fade * fade;
        }
        // Хвост свободных за последней живой — укоротить пул (O(1) на слот: устаревшие индексы в `free`
        // отбрасывает `spawn`). Список свободных не растёт без предела.
        while (L.count > maxUsed && !L.owner[L.count - 1]) L.count--;
        if (L.free.length > MAX) L.free = L.free.filter((j) => j < L.count && !L.owner[j]);
        const g = L.points.geometry;
        g.setDrawRange(0, L.count);
        if (L.count > 0) {
          for (let ai = 0; ai < ATTRS.length; ai++) {
            const a = g.getAttribute(ATTRS[ai] as string) as THREE.BufferAttribute;
            a.clearUpdateRanges();
            a.addUpdateRange(0, L.count * a.itemSize);
            a.needsUpdate = true;
          }
        }
      }
    },
    clear() {
      combat.cancel();
      for (const L of Object.values(layers)) {
        L.owner.fill(null);
        L.alpha.fill(0);
        L.free = [];
        L.count = 0;
      }
      emitters.length = 0;
      live = 0;
    },
    dispose() {
      combat.dispose();
      combat.vfxGroup.removeFromParent();
      combat.spectacle.scarsGroup.removeFromParent();
      for (const L of Object.values(layers)) {
        L.points.geometry.dispose();
        (L.points.material as THREE.Material).dispose();
      }
      emitters.length = 0;
    },
  };
  return sys;
}
