/**
 * Поверхности опасностей (`HazardInstance`): вид по таблице `HAZARD_VISUALS` (ключ — id `HazardDef` из контента),
 * огонь — частицы + источник из пула, остальное — пятно-лужа своего цвета. `changed` меняет радиус и центр, а смена
 * вида (жир загорелся: `grease` → `fire` с тем же id экземпляра) — пересоздаёт визуал.
 */
import type { FieldPatch, HazardInstance, MapBrush } from '@luprodo/rules';
import * as THREE from 'three';
import type { SpireBiome } from './kitMapping';
import type { LightPool } from './lightPool';
import type { MaterialFactory, MaterialKind } from './materials/palette';
import { cloneSurface } from './materials/surfaces';
import type { SurfaceApi } from './present';
import { type Point, type Sculpt, TAU } from './sculpt';
import { type FlameHandle, fireSurface } from './vfx/fire';
import { greaseSurface, type SurfaceHandle } from './vfx/grease';
import type { ParticleSystem } from './vfx/particles';

/** The same die struck on each landing: the number of rays and second metal
 * change with altitude. Keep every mark inside a single solid brush; never
 * bridge a gap. The mesh is depth-tested but doesn't mask movement overlays. */
export function spireInlay(s: Sculpt, b: MapBrush, biome: SpireBiome) {
  const w = b.max.x - b.min.x,
    d = b.max.z - b.min.z;
  const x = b.min.x + w / 2,
    z = b.min.z + d / 2,
    y = b.max.y + 0.024;
  const r = Math.min(4.5, Math.min(w, d) * 0.39);
  if (r < 0.7) return;
  const [n, enamel] = (
    {
      spireVault: [8, '#b07949'],
      spireCatwalks: [4, '#73a2ac'],
      spireCrucible: [3, '#699682'],
      spirePrism: [6, '#8e81b2'],
      spirePinnacle: [12, '#a76d83'],
    } as const
  )[biome];
  const brass = '#cca167';
  const arc = (radius: number, width: number, a: number, span: number, c: string) => {
    s.add(
      c,
      new THREE.RingGeometry(radius - width, radius, Math.ceil(12 * span), 1, a, span).rotateX(-Math.PI / 2),
      x,
      y,
      z,
    );
  };
  arc(r, 0.066, 0, TAU, brass);
  if (r < 1.5) return;
  arc(0.31 * r, 0.068, 0, TAU, enamel);
  const at = (a: number, t: number): Point => [x + r * t * Math.cos(a), y, z - r * t * Math.sin(a)];
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n;
    arc(0.92 * r, 0.1, a + 0.07, TAU / n - 0.14, enamel);
    for (const k of [-1, 1]) {
      const p = at(a + k * 0.19, 0.37),
        tip = at(a, i % 2 ? 0.64 : 0.8),
        base = at(a, 0.48);
      const g = new THREE.BufferGeometry();
      const verts = k > 0 ? [...base, ...tip, ...p] : [...base, ...p, ...tip];
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.computeVertexNormals();
      s.add(k > 0 ? enamel : brass, g);
    }
  }
}

/** Вид поверхности: огонь (частицы и свет) или пятно-лужа (цвет, глянец). */
export type HazardVisual =
  { kind: 'fire' } | { kind: 'pool'; color: THREE.ColorRepresentation; roughness: number; metalness: number };

/** Визуал по id опасности из контента. Неизвестная опасность — `DEFAULT_HAZARD_VISUAL`. */
export const HAZARD_VISUALS: Readonly<Record<string, HazardVisual>> = {
  fire: { kind: 'fire' },
  grease: { kind: 'pool', color: '#1e1a10', roughness: 0.08, metalness: 0.2 },
  ice: { kind: 'pool', color: '#bfe4f0', roughness: 0.05, metalness: 0 },
  icyGround: { kind: 'pool', color: '#a8e4ff', roughness: 0.05, metalness: 0.1 },
  iceShards: { kind: 'pool', color: '#8fe6ff', roughness: 0.08, metalness: 0.15 },
  arrowArc: { kind: 'pool', color: '#4eeaff', roughness: 0.12, metalness: 0.2 },
  acid: { kind: 'pool', color: '#5e7a1c', roughness: 0.2, metalness: 0 },
  water: { kind: 'pool', color: '#3b5566', roughness: 0.04, metalness: 0 },
  whirlpool: { kind: 'pool', color: '#1b6eb8', roughness: 0.06, metalness: 0.1 },
  waterySphere: { kind: 'pool', color: '#2684d6', roughness: 0.05, metalness: 0.1 },
  blood: { kind: 'pool', color: '#4a0f0c', roughness: 0.15, metalness: 0 },
  moonbeam: { kind: 'pool', color: '#a8dcff', roughness: 0.05, metalness: 0 },
  hungerOfHadar: { kind: 'pool', color: '#140826', roughness: 0.18, metalness: 0.1 },
  voidHunger: { kind: 'pool', color: '#140826', roughness: 0.18, metalness: 0.1 },
  blackTentacles: { kind: 'pool', color: '#160a24', roughness: 0.12, metalness: 0.2 },
  darkness: { kind: 'pool', color: '#0b0914', roughness: 0.25, metalness: 0 },
  hypnoticPattern: { kind: 'pool', color: '#8a42b8', roughness: 0.1, metalness: 0.1 },
  wallOfFire: { kind: 'fire' },
  flamingSphere: { kind: 'fire' },
  stormSphere: { kind: 'pool', color: '#1e2554', roughness: 0.14, metalness: 0.1 },
  sickeningRadiance: { kind: 'pool', color: '#8fd826', roughness: 0.12, metalness: 0 },
  hallucinatoryTerrain: { kind: 'pool', color: '#7850a8', roughness: 0.16, metalness: 0.1 },
  privateSanctum: { kind: 'pool', color: '#4e2f88', roughness: 0.14, metalness: 0.1 },
  stoneBarrier: { kind: 'pool', color: '#47434c', roughness: 0.85, metalness: 0 },
  conjureAnimalsPack: { kind: 'pool', color: '#3ea864', roughness: 0.18, metalness: 0 },
  sleetStorm: { kind: 'pool', color: '#9cd6f0', roughness: 0.08, metalness: 0 },
  stinkingCloud: { kind: 'pool', color: '#587826', roughness: 0.25, metalness: 0 },
  spikeGrowth: { kind: 'pool', color: '#3b6428', roughness: 0.45, metalness: 0 },
  // Wave 2A & 2B hazards
  globeOfInvulnerability: { kind: 'pool', color: '#379eff', roughness: 0.08, metalness: 0.25 },
  bladeBarrier: { kind: 'pool', color: '#ffd978', roughness: 0.14, metalness: 0.65 },
  wallOfIce: { kind: 'pool', color: '#78d2ff', roughness: 0.06, metalness: 0.1 },
  frigidAir: { kind: 'pool', color: '#a8ecff', roughness: 0.12, metalness: 0 },
  iceCloud: { kind: 'pool', color: '#a8ecff', roughness: 0.12, metalness: 0 },
  arcaneGate: { kind: 'pool', color: '#6b3cff', roughness: 0.1, metalness: 0.2 },
  bonesOfTheEarth: { kind: 'pool', color: '#8f6c4a', roughness: 0.88, metalness: 0.05 },
  earthRubble: { kind: 'pool', color: '#6b5642', roughness: 0.9, metalness: 0 },
  conjureFey: { kind: 'pool', color: '#d894ff', roughness: 0.14, metalness: 0.1 },
  cloudkill: { kind: 'pool', color: '#8ea824', roughness: 0.24, metalness: 0 },
  insectPlague: { kind: 'pool', color: '#8a5c1c', roughness: 0.4, metalness: 0 },
  dawn: { kind: 'pool', color: '#ffca44', roughness: 0.1, metalness: 0.1 },
  conjureElemental: { kind: 'fire' },
  wallOfStone: { kind: 'pool', color: '#686268', roughness: 0.88, metalness: 0.05 },
  wallOfForce: { kind: 'pool', color: '#7df4ff', roughness: 0.08, metalness: 0.3 },
  // Wave 2C VII-circle hazards
  forcecage: { kind: 'pool', color: '#64d8ff', roughness: 0.08, metalness: 0.32 },
  forcecageBox: { kind: 'pool', color: '#42b8ff', roughness: 0.06, metalness: 0.38 },
  delayedBlastFireball: { kind: 'fire' },
  reverseGravity: { kind: 'pool', color: '#4c329e', roughness: 0.12, metalness: 0.2 },
  mordenkainenSword: { kind: 'pool', color: '#9c72ff', roughness: 0.1, metalness: 0.35 },
  conjureCelestial: { kind: 'pool', color: '#ffe478', roughness: 0.08, metalness: 0.2 },
  whirlwind: { kind: 'pool', color: '#8adcf8', roughness: 0.1, metalness: 0.12 },
  naturesSanctuary: { kind: 'pool', color: '#4fbb6c', roughness: 0.86, metalness: 0.02 },
  // Wave 2D VIII-circle hazards
  incendiaryCloud: { kind: 'fire' },
  earthquake: { kind: 'pool', color: '#5c4432', roughness: 0.92, metalness: 0.04 },
  maddeningDarkness: { kind: 'pool', color: '#140624', roughness: 0.22, metalness: 0.14 },
};

export const DEFAULT_HAZARD_VISUAL: HazardVisual = { kind: 'pool', color: '#3a2f4a', roughness: 0.2, metalness: 0 };

export function hazardVisual(hazard: string, table: Readonly<Record<string, HazardVisual>> = HAZARD_VISUALS) {
  return table[hazard] ?? DEFAULT_HAZARD_VISUAL;
}

/** Matte, non-reflecting wash at the floor plane. Depth bias, not a raised sheet over feet.
 * One batch below hazard decals, independent of the lifetime of HazardInstances. */
export function fieldSurface(
  patches: readonly FieldPatch[],
  next: FieldPatch | undefined,
  clock: THREE.IUniform<number>,
) {
  const positions: number[] = [],
    local: number[] = [],
    dimensions: number[] = [];
  for (const p of patches) {
    const w = p.x1 - p.x0,
      d = p.z1 - p.z0;
    const kind = p === next ? 3 : p.kind === 'petals' ? 2 : p.kind === 'light' ? 1 : 0;
    for (const [x, z] of [
      [0, 0],
      [0, d],
      [w, d],
      [0, 0],
      [w, d],
      [w, 0],
    ] as const) {
      positions.push(p.x0 + x, p.floorY, p.z0 + z);
      local.push(x, z);
      dimensions.push(w, d, kind);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(local, 2));
  geo.setAttribute('extent', new THREE.Float32BufferAttribute(dimensions, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { time: clock },
    vertexShader: `attribute vec3 extent; varying vec3 size; varying vec2 p;
      void main(){size=extent; p=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float time; varying vec3 size; varying vec2 p;
      void main(){
        vec2 edge = min(p,size.xy-p);
        float rim = min(edge.x,edge.y);
        vec3 col = vec3(.035,.34,.53);
        float alpha = .42;
        if(size.z<.5){
          float wave = sin(5.*p.y+time*1.1+sin(2.4*p.x-time)) + sin(3.1*p.x+time*.7);
          float shore = rim + .045*wave;
          float foam = 1.-smoothstep(.0,.17,abs(shore-.19));
          float swell = sin(17.*shore-time*1.35);
          col += vec3(.34,.48,.46)*(.46*smoothstep(1.38,2.,wave)+foam*(.32+.18*swell));
          alpha = (.42+.09*foam)*smoothstep(0.,.32,rim);
        } else if(size.z<1.5) {
          float glow = exp(-3.4*rim);
          col=mix(vec3(.86,.43,.09),vec3(1.,.72,.27),glow);
          alpha = (.29+.21*glow+.025*sin(2.1*p.x+.65*p.y-time*.55))*smoothstep(0.,.46,rim);
        } else {
          col=vec3(1.,.32,.56);
          if(size.z>2.5 && (rim>.12 || fract(1.6*(p.x+p.y))>.66)) discard;
          float edgeLight=1.-smoothstep(.03,.16,rim);
          col=mix(col,vec3(1.,.78,.86),.55*edgeLight);
          alpha+=.46*edgeLight;
        }
        gl_FragColor=vec4(col,alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'field:surface';
  mesh.userData.patches = patches.map((p) => p.id);
  mesh.userData.next = next?.id;
  mesh.renderOrder = 1;
  return mesh;
}

interface Live {
  hazard: string;
  visual: HazardVisual;
  center: THREE.Vector3;
  radius: number;
  flame: FlameHandle | null;
  pool: SurfaceHandle | null;
}

export interface SurfaceSet extends SurfaceApi {
  /** Раз в кадр. */
  update(time: number, dt: number): void;
  has(id: string): boolean;
  ids(): string[];
  /** Сколько живых визуалов (для тестов). */
  readonly size: number;
  dispose(): void;
}

export interface SurfaceDeps {
  parent: THREE.Object3D;
  particles: ParticleSystem;
  lights: LightPool;
  mats: MaterialFactory;
  onMesh: (kind: MaterialKind, mesh: THREE.Mesh) => void;
  /** Таблица видов (по умолчанию `HAZARD_VISUALS`). */
  visuals?: Readonly<Record<string, HazardVisual>>;
  /** Предел ожидания затухания лужи при удалении, мс. */
  fadeTimeoutMs?: number;
  getSpeed?: () => number;
}

export function safeHazard(h: HazardInstance): HazardInstance {
  const point = (p: HazardInstance['center']) => ({
    x: Number.isFinite(p.x) ? p.x : 0,
    y: Number.isFinite(p.y) ? p.y : 0,
    z: Number.isFinite(p.z) ? p.z : 0,
  });
  return {
    ...h,
    ...(h.width !== undefined
      ? { width: Number.isFinite(h.width) ? THREE.MathUtils.clamp(h.width, 0.05, 120) : 1 }
      : {}),
    center: point(h.center),
    ...(h.end ? { end: point(h.end) } : {}),
    radius: Number.isFinite(h.radius) ? THREE.MathUtils.clamp(h.radius, 0.1, 120) : 0.1,
  };
}

export function createSurfaces(deps: SurfaceDeps): SurfaceSet {
  const live = new Map<string, Live>();
  const pendingFades = new Map<SurfaceHandle, ReturnType<typeof setTimeout>>();
  const fadeMs = deps.fadeTimeoutMs ?? 1500;
  // Кадр без итераторов: `forEach` с заранее созданной функцией.
  let frameTime = 0;
  let frameDt = 0;
  const step = (s: Live) => {
    s.flame?.update(frameTime);
    s.pool?.update(frameTime, frameDt);
  };

  const build = (h: HazardInstance, visual: HazardVisual, center: THREE.Vector3): Live => {
    const s: Live = { hazard: h.hazard, visual, center, radius: h.radius, flame: null, pool: null };
    if (visual.kind === 'fire') {
      // Нет свободного источника — горит без света.
      s.flame = fireSurface(deps.particles, center, h.radius, deps.lights.acquire('surface'));
    } else {
      const base = deps.mats.get({
        kind: 'prop',
        color: visual.color,
        roughness: visual.roughness,
        metalness: visual.metalness,
        transparent: true,
        opacity: 0.85,
        key: `scene3d.surface.${h.hazard}`,
      });
      s.pool = greaseSurface(center, h.radius, cloneSurface(base));
      deps.onMesh('prop', s.pool.mesh);
      deps.parent.add(s.pool.mesh);
    }
    return s;
  };

  /** Убрать визуал: огонь гаснет сразу (частицы доживают), лужа — с затуханием (не дольше `fadeMs`). */
  const teardown = (s: Live): Promise<void> => {
    if (s.flame) {
      const light = s.flame.light;
      s.flame.stop();
      if (light) deps.lights.release(light);
      s.flame = null;
    }
    const pool = s.pool;
    s.pool = null;
    if (!pool) return Promise.resolve();
    // Removed pools are no longer in `live`; keep ticking them until faded.
    const timer = setTimeout(() => pool.dispose(), fadeMs);
    pendingFades.set(pool, timer);
    return pool.remove().finally(() => {
      clearTimeout(timer);
      pendingFades.delete(pool);
    });
  };

  const set: SurfaceSet = {
    get size() {
      return live.size;
    },
    center: (id) => live.get(id)?.center.clone(),
    has: (id) => live.has(id),
    ids: () => [...live.keys()],
    create(h) {
      if (live.has(h.id)) return set.change(h);
      h = safeHazard(h);
      const center = new THREE.Vector3().copy(h.center);
      live.set(h.id, build(h, hazardVisual(h.hazard, deps.visuals), center));
    },
    change(h) {
      const s = live.get(h.id);
      if (!s) return set.create(h);
      h = safeHazard(h);
      const visual = hazardVisual(h.hazard, deps.visuals);
      const center = new THREE.Vector3().copy(h.center);
      if (visual !== s.visual) {
        // Смена вида (жир → огонь): старое гаснет, новое — на его месте.
        void teardown(s);
        live.set(h.id, build(h, visual, center));
        return;
      }
      const moved = center.distanceToSquared(s.center) > 1e-4;
      if (Math.abs(h.radius - s.radius) < 0.02 && !moved) return;
      const safeRadius = h.radius;
      if (s.flame) {
        // Огонь: эмиттеры по новому кругу, источник — тот же.
        const light = s.flame.light;
        for (const e of s.flame.emitters) e.stop();
        s.flame = fireSurface(deps.particles, center, safeRadius, light);
      } else if (s.pool) {
        s.pool.setShape(center, safeRadius);
      }
      s.center = center;
      s.radius = safeRadius;
    },
    async remove(h) {
      const s = live.get(h.id);
      if (!s) return;
      live.delete(h.id);
      await teardown(s);
    },
    update(time, dt) {
      if (!Number.isFinite(time) || !Number.isFinite(dt) || dt < 0) return;
      const speed = deps.getSpeed?.() ?? 1;
      frameDt = dt * (Number.isFinite(speed) ? THREE.MathUtils.clamp(speed, 0.1, 8) : 1);
      for (const pool of pendingFades.keys()) pool.update(time, frameDt);
      frameTime = time;
      live.forEach(step);
    },
    dispose() {
      for (const [pool, id] of pendingFades) {
        clearTimeout(id);
        pool.dispose();
      }
      pendingFades.clear();
      for (const s of live.values()) {
        if (s.flame) {
          const light = s.flame.light;
          s.flame.stop();
          if (light) deps.lights.release(light);
        }
        s.pool?.dispose();
      }
      live.clear();
    },
  };
  return set;
}
