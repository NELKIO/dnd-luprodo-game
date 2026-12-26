/**
 * Вспышки попадания по типу урона (огонь, рубящий/колющий, дробящий, силовой, излучение, некротический, холод),
 * промах (пыль у ног) и пыль спавна/падения.
 */
import type { DamageType } from '@luprodo/rules';
import * as THREE from 'three';
import type { EmitterSpec, ParticleSystem } from './particles';

const UP = new THREE.Vector3(0, 1, 0);
const safeTempo = (k: number) => (Number.isFinite(k) && k > 0 ? THREE.MathUtils.clamp(k, 0.1, 8) : 1);

interface ImpactLook {
  c0: string;
  c1: string;
  layer: 'add' | 'alpha';
  count: number;
  speed: [number, number];
  size: [number, number];
  gravity: number;
}

const LOOKS: Record<string, ImpactLook> = {
  fire: { c0: '#fff0a0', c1: '#d2380a', layer: 'add', count: 72, speed: [1.5, 4.5], size: [0.42, 0.08], gravity: -1 },
  slashing: { c0: '#ffffff', c1: '#b31d1d', layer: 'add', count: 26, speed: [2, 5], size: [0.09, 0.03], gravity: 7 },
  piercing: { c0: '#fff6e0', c1: '#a31818', layer: 'add', count: 18, speed: [2, 4.5], size: [0.08, 0.03], gravity: 7 },
  bludgeoning: {
    c0: '#e9dcc0',
    c1: '#8a7a64',
    layer: 'alpha',
    count: 24,
    speed: [1, 2.5],
    size: [0.2, 0.5],
    gravity: 1,
  },
  force: { c0: '#f0e0ff', c1: '#6a3cd8', layer: 'add', count: 34, speed: [1.5, 3.5], size: [0.2, 0.04], gravity: 0 },
  radiant: { c0: '#fffbe0', c1: '#e8b020', layer: 'add', count: 40, speed: [1, 3], size: [0.24, 0.05], gravity: -1 },
  necrotic: {
    c0: '#a8ff9a',
    c1: '#1c2a12',
    layer: 'add',
    count: 30,
    speed: [0.8, 2],
    size: [0.22, 0.06],
    gravity: -0.5,
  },
  cold: { c0: '#f0ffff', c1: '#3f8fd8', layer: 'add', count: 36, speed: [1.2, 3.2], size: [0.16, 0.04], gravity: 2 },
  lightning: { c0: '#e5ffff', c1: '#00afff', layer: 'add', count: 22, speed: [2, 6], size: [0.13, 0.02], gravity: 5 },
  thunder: { c0: '#e1fdff', c1: '#786bff', layer: 'add', count: 30, speed: [2, 5], size: [0.18, 0.03], gravity: 1 },
  poison: {
    c0: '#c8f070',
    c1: '#3c6a18',
    layer: 'alpha',
    count: 26,
    speed: [0.5, 1.5],
    size: [0.2, 0.5],
    gravity: -0.4,
  },
  acid: {
    c0: '#d8ff60',
    c1: '#3a8414',
    layer: 'add',
    count: 34,
    speed: [1.4, 3.6],
    size: [0.2, 0.05],
    gravity: 4,
  },
  psychic: {
    c0: '#ffa8ff',
    c1: '#6e1ca8',
    layer: 'add',
    count: 34,
    speed: [1.2, 3.2],
    size: [0.2, 0.04],
    gravity: -0.3,
  },
};

/** Вспышка попадания в точке (обычно грудь цели), направленная от атакующего. */
export function impactBurst(
  ps: ParticleSystem,
  at: THREE.Vector3,
  type: DamageType | string,
  from?: THREE.Vector3,
  crit = false,
  tempo = 1,
  strength = 1,
): void {
  tempo = safeTempo(tempo);
  strength = Number.isFinite(strength) ? THREE.MathUtils.clamp(strength, 0, 2) : 1;
  const look = LOOKS[type] ?? (LOOKS.slashing as ImpactLook);
  const dir = from
    ? at
        .clone()
        .sub(from)
        .setY(0)
        .normalize()
        .add(new THREE.Vector3(0, 0.6, 0))
    : UP.clone();
  const spec: EmitterSpec = {
    layer: look.layer,
    rate: 0,
    burst: Math.round(look.count * (crit ? 1.8 : 1) * strength),
    life: [0.25 / tempo, 0.6 / tempo],
    dir,
    spread: 1.0,
    speed: [look.speed[0] * tempo * strength, look.speed[1] * tempo * strength],
    radius: 0.12,
    drag: 2 * tempo,
    gravity: look.gravity * tempo * tempo,
    color0: look.c0,
    color1: look.c1,
    size: [look.size[0] * (crit ? 1.4 : 1), look.size[1]],
    alpha: Math.min(1, strength),
    duration: 0.05 / tempo,
  };
  ps.emit(spec, at);
  // Короткая вспышка-ореол.
  ps.emit(
    {
      ...spec,
      layer: 'add',
      burst: crit ? 3 : 1,
      speed: [0, 0],
      size: [crit ? 1.4 : 0.8, 0.2],
      life: [0.12 / tempo, 0.18 / tempo],
      alpha: 0.6 * strength,
      color0: look.c0,
      color1: look.c0,
    },
    at,
  );
}

/** Промах: облачко пыли и пара искр у ног цели. */
export function missPuff(ps: ParticleSystem, at: THREE.Vector3): void {
  ps.emit(
    {
      layer: 'alpha',
      rate: 0,
      burst: 14,
      life: [0.5, 0.9],
      dir: UP,
      spread: 1.3,
      speed: [0.4, 1.2],
      radius: 0.15,
      shape: 'disk',
      drag: 2.5,
      color0: '#c9b48e',
      color1: '#8f7f66',
      size: [0.18, 0.45],
      alpha: 0.5,
      duration: 0.05,
    },
    at,
  );
}

/** Чёткий эффект промаха / рикошета: заметные искры, тонкое кольцо «мимо» и рассеивание. */
export function missFizzle(ps: ParticleSystem, at: THREE.Vector3, element?: DamageType | string, k = 1): void {
  k = safeTempo(k);
  const look = element ? LOOKS[element] : undefined;
  const c0 = look?.c0 ?? '#fff0c4';
  const c1 = look?.c1 ?? '#d49a4a';
  ps.combat?.missRing(at, c0, k);
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 18,
      life: [0.22 / k, 0.46 / k],
      dir: UP,
      spread: 1.45,
      speed: [1.5 * k, 3.6 * k],
      radius: 0.1,
      drag: 2.6 * k,
      gravity: 4.2 * k * k,
      color0: c0,
      color1: c1,
      size: [0.14, 0.035],
      alpha: 0.95,
      duration: 0.05,
    },
    at,
  );
  ps.emit(
    {
      layer: 'alpha',
      rate: 0,
      burst: 10,
      life: [0.35 / k, 0.65 / k],
      dir: UP,
      spread: 1.35,
      speed: [0.45 * k, 1.3 * k],
      radius: 0.14,
      shape: 'disk',
      drag: 2.4 * k,
      color0: '#dcd0bc',
      color1: '#8f8474',
      size: [0.18, 0.42],
      alpha: 0.52,
      duration: 0.05,
    },
    at,
  );
}

/** Отражение / успешный спасбросок на 0 урона: короткая вспышка-отскок вокруг цели. */
export function saveDeflect(ps: ParticleSystem, at: THREE.Vector3, k = 1): void {
  k = safeTempo(k);
  ps.combat?.missRing(at, '#c8f0ff', k);
  ps.emit(
    {
      layer: 'add',
      rate: 0,
      burst: 14,
      life: [0.2 / k, 0.4 / k],
      dir: UP,
      spread: 1.5,
      speed: [1.2 * k, 2.8 * k],
      radius: 0.22,
      shape: 'ring',
      drag: 3 * k,
      gravity: 0,
      color0: '#eefbff',
      color1: '#6cc4ff',
      size: [0.12, 0.03],
      alpha: 0.9,
      duration: 0.05,
    },
    at,
  );
}

/** Пыль от земли (подъём скелета, падение тела). */
export function dustRing(ps: ParticleSystem, at: THREE.Vector3, r = 0.6, count = 30, k = 1): void {
  k = safeTempo(k);
  ps.emit(
    {
      layer: 'alpha',
      rate: 0,
      burst: count,
      life: [0.8 / k, 1.6 / k],
      dir: UP,
      spread: 1.4,
      speed: [0.3 * k, 1.1 * k],
      radius: r,
      shape: 'ring',
      drag: 2 * k,
      gravity: -0.2 * k * k,
      color0: '#bba57f',
      color1: '#7d6d58',
      size: [0.3, 0.8],
      alpha: 0.45,
      duration: 0.05,
    },
    at,
  );
}
