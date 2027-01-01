/**
 * Огонь: пламя факела (частицы + мерцающий точечный свет), горящая поверхность (опасность `fire`), огненный шар
 * взрыва бочки и конус Burning Hands.
 */
import * as THREE from 'three';
import { PALETTE } from '../materials/palette';
import type { Emitter, EmitterSpec, ParticleSystem } from './particles';

const UP = new THREE.Vector3(0, 1, 0);

export const TORCH_FLAME: EmitterSpec = {
  layer: 'add',
  rate: 34,
  life: [0.35, 0.7],
  dir: UP,
  spread: 0.25,
  speed: [0.5, 1.0],
  radius: 0.05,
  color0: '#ffd27a',
  color1: '#c2340c',
  size: [0.22, 0.05],
  alpha: 0.9,
  duration: Number.POSITIVE_INFINITY,
};
export const TORCH_SMOKE: EmitterSpec = {
  layer: 'alpha',
  rate: 5,
  life: [1.6, 2.8],
  dir: UP,
  spread: 0.3,
  speed: [0.35, 0.6],
  radius: 0.05,
  color0: '#3b3031',
  color1: '#6d6470',
  size: [0.18, 0.6],
  alpha: 0.28,
  duration: Number.POSITIVE_INFINITY,
};
export const EMBERS: EmitterSpec = {
  layer: 'add',
  rate: 3,
  life: [1.0, 2.2],
  dir: UP,
  spread: 0.6,
  speed: [0.4, 1.2],
  radius: 0.08,
  color0: '#ffb347',
  color1: '#ff4a10',
  size: [0.04, 0.02],
  alpha: 1,
  duration: Number.POSITIVE_INFINITY,
  swirl: 0.6,
};

export interface FlameHandle {
  emitters: Emitter[];
  light: THREE.PointLight | null;
  /** Мерцание света — раз в кадр. */
  update(t: number): void;
  stop(): void;
}

/** Cluster static fixtures before allocating lights. Keep every flame emitter, but
 * share light and flicker between the nearest neighbours at the room budget. */
export function roomFlames(ps: ParticleSystem, points: THREE.Vector3[], budget: number): FlameHandle[] {
  const clusters = points.map((point, index) => ({ center: point.clone(), index, count: 1 }));
  while (clusters.length > 1) {
    let distance = Infinity,
      first = 0,
      second = 1;
    for (const [i, a] of clusters.entries())
      for (let j = i + 1; j < clusters.length; ++j) {
        const b = clusters[j];
        if (!b || (clusters.length <= budget && a.count + b.count > 3)) continue;
        const d = a.center.distanceToSquared(b.center);
        if (d < distance) {
          distance = d;
          first = i;
          second = j;
        }
      }
    if (clusters.length <= budget && distance > 5.25 ** 2) break;
    const a = clusters[first],
      b = clusters[second];
    if (!a || !b) break;
    a.count += b.count;
    a.center.lerp(b.center, b.count / a.count);
    clusters.splice(second, 1);
  }
  return points.map((point, i) => {
    const cluster = clusters.find((c) => c.index === i);
    const flame = torchFlame(ps, point, !!cluster, i * 2.3);
    if (cluster && flame.light) {
      flame.light.position.copy(cluster.center).y += 0.15;
      flame.light.distance = 6 + 3 * cluster.count;
      flame.light.userData.base = 5 + 4 * cluster.count;
    }
    return flame;
  });
}

/** Пламя факела в точке с тёплым светом. */
export function torchFlame(ps: ParticleSystem, at: THREE.Vector3, light: boolean, seed = 0): FlameHandle {
  const emitters = [
    ps.emit(TORCH_FLAME, at),
    ps.emit(TORCH_SMOKE, at.clone().add(new THREE.Vector3(0, 0.25, 0))),
    ps.emit(EMBERS, at),
  ];
  const l = light ? new THREE.PointLight(PALETTE.torch, 9, 9, 1.7) : null;
  if (l) l.name = 'torch:flame';
  if (l) {
    l.position.copy(at).add(new THREE.Vector3(0, 0.15, 0));
    l.castShadow = false;
  }
  return {
    emitters,
    light: l,
    update(t) {
      if (!l) return;
      const f = Math.sin(t * 11 + seed) * 0.5 + Math.sin(t * 23.7 + seed * 2.1) * 0.3 + Math.sin(t * 5.3 + seed) * 0.2;
      l.intensity = ((l.userData.base as number | undefined) ?? 9) * (0.85 + f * 0.12);
    },
    stop() {
      for (const e of emitters) e.stop();
      l?.parent?.remove(l);
      l?.dispose();
    },
  };
}

/**
 * Горящая поверхность радиуса `r`. Использует только заёмный источник из пула или горит без света.
 */
export function fireSurface(
  ps: ParticleSystem,
  center: THREE.Vector3,
  r: number,
  light: THREE.PointLight | null = null,
): FlameHandle {
  r = Number.isFinite(r) ? THREE.MathUtils.clamp(r, 0.1, 120) : 0.1;
  const flames: EmitterSpec = {
    ...TORCH_FLAME,
    color0: '#ffa848',
    color1: '#b82a08',
    alpha: 0.7,
    rate: Math.min(240, 60 * r * r + 20),
    radius: r * 0.9,
    shape: 'disk',
    size: [0.45, 0.1],
    life: [0.4, 0.9],
    speed: [0.8, 1.6],
  };
  const smoke: EmitterSpec = {
    ...TORCH_SMOKE,
    rate: Math.min(32, 6 * r + 4),
    radius: r * 0.8,
    shape: 'disk',
    size: [0.5, 1.6],
    alpha: 0.32,
  };
  const embers: EmitterSpec = { ...EMBERS, rate: Math.min(48, 8 * r), radius: r, shape: 'disk' };
  const at = center.clone().add(new THREE.Vector3(0, 0.05, 0));
  const emitters = [
    ps.emit(flames, at),
    ps.emit(smoke, at.clone().add(new THREE.Vector3(0, 0.8, 0))),
    ps.emit(embers, at),
  ];
  const l = light;
  if (l) {
    l.color.set('#ff8a3a');
    l.distance = r * 4 + 6;
    l.decay = 1.6;
    l.intensity = 14; // сразу занят: второй пожар в том же кадре возьмёт другой источник
    l.position.copy(at).add(new THREE.Vector3(0, 0.8, 0));
  }
  return {
    emitters,
    light: l,
    update(t) {
      if (l) l.intensity = 14 * (0.85 + Math.sin(t * 9.1) * 0.08 + Math.sin(t * 17.3) * 0.06);
    },
    stop() {
      for (const e of emitters) e.stop();
      if (!l) return;
      l.intensity = 0;
      l.position.set(-100, -100, -100);
    },
  };
}

/** Огненный шар (взрыв бочки или заклинание): вспышка, выразительные языки огня, кольцо дыма, крупные угли. */
export function fireball(ps: ParticleSystem, at: THREE.Vector3, scale = 1, spellRadius?: number, speed = 1): number {
  scale = Number.isFinite(scale) ? THREE.MathUtils.clamp(scale, 0.4, 4) : 1;
  speed = tempo(speed);
  const emit = timedEmitter(ps, speed);
  if (spellRadius !== undefined)
    spellRadius = Number.isFinite(spellRadius) ? THREE.MathUtils.clamp(spellRadius, 0.1, 120) : undefined;
  const s = Math.min(Math.max(scale, 0.5), 1.35);
  const countScale = Math.sqrt(scale);
  if (spellRadius !== undefined) {
    ps.combat?.fireball(at, spellRadius, speed);
    // Яркие крупные угли, поднимающиеся по всей площади взрыва (без лишнего овердро).
    emit(
      {
        ...EMBERS,
        burst: 30,
        rate: 0,
        duration: 0.05,
        shape: 'disk',
        radius: spellRadius * 0.88,
        life: [0.65, 1.35],
        speed: [2.2, 5.4],
        spread: 0.38,
        gravity: 1.8,
        size: [0.22, 0.06],
        color0: '#fff69c',
        color1: '#ff4209',
        swirl: 0.12,
      },
      at,
    );
  }
  // Выразительные языки пламени — сочные, читаемые, без 135+ перекрывающихся спрайтов.
  emit(
    {
      layer: 'add',
      rate: 0,
      burst: Math.round(34 * countScale),
      life: [0.32, 0.72],
      dir: UP,
      spread: 1.45,
      speed: [2.4 * s, 5.4 * s],
      radius: 0.35 * s,
      drag: 2.8,
      color0: '#ffb84d',
      color1: '#c42e08',
      size: [0.78 * s, 0.24],
      alpha: 0.78,
      duration: 0.05,
    },
    at,
  );
  // Контрастное кольцо дыма вокруг ядра взрыва (компактный размер → низкий pixel overdraw).
  emit(
    {
      layer: 'alpha',
      rate: 0,
      burst: Math.round(14 * countScale),
      life: [0.95, 1.85],
      dir: UP,
      spread: 1.0,
      speed: [1.0, 2.3],
      radius: 0.65 * s,
      shape: 'ring',
      drag: 1.6,
      gravity: -0.55,
      color0: '#2c2324',
      color1: '#5e5560',
      size: [0.65 * s, 1.55 * s],
      alpha: 0.52,
      duration: 0.05,
    },
    at.clone().add(new THREE.Vector3(0, 0.5, 0)),
  );
  // Яркие быстрые искры из центра взрыва.
  emit(
    {
      ...EMBERS,
      rate: 0,
      burst: Math.round((spellRadius !== undefined ? 14 : 26) * countScale),
      speed: [3.2, 7.2],
      spread: 1.35,
      gravity: 6,
      size: [0.065, 0.025],
      life: [0.55, 1.25],
      duration: 0.05,
    },
    at,
  );
  return 0.35 / speed;
}

const tempo = (k: number) => (Number.isFinite(k) && k > 0 ? THREE.MathUtils.clamp(k, 0.1, 8) : 1);
/** Preserve the path and particle count while compressing the effect's clock. */
function timedEmitter(ps: ParticleSystem, k: number) {
  return (spec: EmitterSpec, at: THREE.Vector3) => {
    spec.rate *= k;
    spec.duration /= k;
    spec.life = [spec.life[0] / k, spec.life[1] / k];
    spec.speed = [spec.speed[0] * k, spec.speed[1] * k];
    if (spec.drag) spec.drag *= k;
    if (spec.gravity) spec.gravity *= k * k;
    if (spec.swirl) spec.swirl *= k * k;
    return ps.emit(spec, at);
  };
}

/** Конус пламени (Burning Hands) из точки `from` в направлении `dir`, длина `len`, полуугол ≈ 27°. */
export function flameCone(
  ps: ParticleSystem,
  from: THREE.Vector3,
  dir: THREE.Vector3,
  len: number,
  speed = 1,
): Emitter {
  const emit = timedEmitter(ps, tempo(speed));
  len = Number.isFinite(len) ? THREE.MathUtils.clamp(len, 0.1, 120) : 1;
  const d = dir.clone();
  if (!Number.isFinite(d.lengthSq()) || d.lengthSq() < 1e-8) d.set(0, 0, 1);
  else d.normalize();
  // Языки огня: плотный насыщенный поток, расширяющийся к концу конуса (полуугол ≈ 27°).
  const core = emit(
    {
      layer: 'add',
      rate: 560,
      life: [0.32, 0.55],
      dir: d,
      spread: 0.46,
      speed: [len * 1.5, len * 2.2],
      radius: 0.1,
      drag: 1.3,
      // Насыщенные тона и умеренная альфа: при наложении сложение не должно уходить в белый после тонмаппинга.
      color0: '#ff6a14',
      color1: '#9a1c04',
      size: [0.3, 1.25],
      alpha: 0.34,
      duration: 0.7,
    },
    from,
  );
  // Искры, летящие дальше пламени.
  emit(
    {
      layer: 'add',
      rate: 120,
      life: [0.4, 0.8],
      dir: d
        .clone()
        .add(new THREE.Vector3(0, 0.25, 0))
        .normalize(),
      spread: 0.55,
      speed: [len * 1.8, len * 2.6],
      radius: 0.1,
      drag: 0.8,
      gravity: 1.5,
      color0: '#fff0b0',
      color1: '#ff6a1a',
      size: [0.07, 0.03],
      alpha: 1,
      duration: 0.6,
    },
    from,
  );
  // Дым в конце конуса.
  emit(
    {
      layer: 'alpha',
      rate: 60,
      life: [0.9, 1.6],
      dir: new THREE.Vector3(0, 1, 0),
      spread: 0.8,
      speed: [0.4, 1.1],
      radius: len * 0.25,
      shape: 'disk',
      drag: 1,
      gravity: -0.4,
      color0: '#3a2c28',
      color1: '#6a5e60',
      size: [0.6, 1.6],
      alpha: 0.35,
      duration: 0.7,
    },
    from.clone().addScaledVector(d, len * 0.7),
  );
  return core;
}
