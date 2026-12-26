/**
 * Поверхности опасностей (`HazardInstance`): вид по таблице `HAZARD_VISUALS` (ключ — id `HazardDef` из контента),
 * огонь — частицы + источник из пула, остальное — пятно-лужа своего цвета. `changed` меняет радиус и центр, а смена
 * вида (жир загорелся: `grease` → `fire` с тем же id экземпляра) — пересоздаёт визуал.
 */
import type { HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import type { LightPool } from './lightPool';
import type { MaterialFactory, MaterialKind } from './materials/palette';
import type { SurfaceApi } from './present';
import { type FlameHandle, fireSurface } from './vfx/fire';
import { greaseSurface, type SurfaceHandle } from './vfx/grease';
import type { ParticleSystem } from './vfx/particles';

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
}

export function createSurfaces(deps: SurfaceDeps): SurfaceSet {
  const live = new Map<string, Live>();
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
      s.pool = greaseSurface(center, h.radius, base.clone());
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
    let id: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      pool.remove(),
      new Promise<void>((r) => {
        id = setTimeout(() => {
          pool.dispose();
          r();
        }, fadeMs);
      }),
    ]).finally(() => clearTimeout(id));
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
      const center = new THREE.Vector3(h.center.x, h.center.y, h.center.z);
      live.set(h.id, build(h, hazardVisual(h.hazard, deps.visuals), center));
    },
    change(h) {
      const s = live.get(h.id);
      if (!s) return set.create(h);
      const visual = hazardVisual(h.hazard, deps.visuals);
      const center = new THREE.Vector3(h.center.x, h.center.y, h.center.z);
      if (visual !== s.visual) {
        // Смена вида (жир → огонь): старое гаснет, новое — на его месте.
        void teardown(s);
        live.set(h.id, build(h, visual, center));
        return;
      }
      const moved = center.distanceToSquared(s.center) > 1e-4;
      if (Math.abs(h.radius - s.radius) < 0.02 && !moved) return;
      if (s.flame) {
        // Огонь: эмиттеры по новому кругу, источник — тот же.
        const light = s.flame.light;
        for (const e of s.flame.emitters) e.stop();
        s.flame = fireSurface(deps.particles, center, h.radius, light);
      } else if (s.pool) {
        s.pool.setShape(center, h.radius);
      }
      s.center = center;
      s.radius = h.radius;
    },
    async remove(h) {
      const s = live.get(h.id);
      if (!s) return;
      live.delete(h.id);
      await teardown(s);
    },
    update(time, dt) {
      frameTime = time;
      frameDt = dt;
      live.forEach(step);
    },
    dispose() {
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
