/**
 * Пул точечных источников для эффектов: снаряды в полёте, горящие поверхности, вспышки попаданий и взрывов.
 * Число источников в сцене постоянно (смена числа — перекомпиляция всех освещаемых шейдеров), лишний источник
 * дорог даже с нулевой яркостью (замер: ~0,3 мс на источник при 1080p) — поэтому пул маленький и общий.
 *
 * Долгие владельцы (`hold`): снаряд, поверхность (поверхностей — не больше `maxSurfaces`, остальное — вспышкам и
 * снарядам). Вспышка берёт свободный источник, иначе — гаснущий источник самой старой вспышки: вспышка во время
 * полёта Fire Bolt светит, удар по области освещает несколько целей в пределах пула.
 */
import * as THREE from 'three';

export type LightOwner = 'projectile' | 'surface';

export interface LightPool {
  readonly lights: readonly THREE.PointLight[];
  /** Взять источник надолго; `null` — свободного нет (эффект без света). Тот же интерфейс ждут снаряды. */
  acquire(owner?: LightOwner): THREE.PointLight | null;
  /** Вернуть источник в пул (гасится и уводится из сцены). */
  release(l: THREE.PointLight): void;
  /** Короткая вспышка: яркость спадает квадратично за `seconds`. */
  flash(
    at: THREE.Vector3,
    color: THREE.ColorRepresentation,
    intensity: number,
    seconds: number,
    distance?: number,
  ): void;
  /** Раз в кадр: затухание вспышек. */
  update(dt: number): void;
  /** Сколько источников занято (для тестов и отладки). */
  readonly busy: number;
}

interface Slot {
  light: THREE.PointLight;
  /** 0 — свободен, 1 — занят надолго, 2 — вспышка. */
  state: 0 | 1 | 2;
  owner: LightOwner | null;
  t: number;
  dur: number;
  peak: number;
  /** Порядковый номер вспышки (самая старая уступает источник). */
  seq: number;
}

const PARK = -100;

export function createLightPool(parent: THREE.Object3D, size = 3, maxSurfaces = 1): LightPool {
  const slots: Slot[] = [];
  for (let i = 0; i < size; i++) {
    const light = new THREE.PointLight('#ff8a3a', 0, 8, 1.6);
    light.name = `fx-light-${i}`;
    light.position.set(PARK, PARK, PARK);
    light.castShadow = false;
    parent.add(light);
    slots.push({ light, state: 0, owner: null, t: 0, dur: 0, peak: 0, seq: 0 });
  }
  const lights = slots.map((s) => s.light);
  let seq = 0;

  const park = (s: Slot) => {
    s.state = 0;
    s.owner = null;
    s.light.intensity = 0;
    s.light.position.set(PARK, PARK, PARK);
  };
  const slotOf = (l: THREE.PointLight): Slot | undefined => {
    for (const s of slots) if (s.light === l) return s;
    return undefined;
  };

  return {
    lights,
    get busy() {
      let n = 0;
      for (const s of slots) if (s.state !== 0) n++;
      return n;
    },
    acquire(owner = 'projectile') {
      if (owner === 'surface') {
        let held = 0;
        for (const s of slots) if (s.state === 1 && s.owner === 'surface') held++;
        if (held >= maxSurfaces) return null;
      }
      // Свободный, иначе — у вспышки (долгий владелец важнее гаснущей вспышки).
      let pick: Slot | null = null;
      for (const s of slots) if (s.state === 0) pick ??= s;
      if (!pick) for (const s of slots) if (s.state === 2 && (!pick || s.seq < pick.seq)) pick = s;
      if (!pick) return null;
      pick.state = 1;
      pick.owner = owner;
      return pick.light;
    },
    release(l) {
      const s = slotOf(l);
      if (s) park(s);
    },
    flash(at, color, intensity, seconds, distance = 9) {
      if (![at.x, at.y, at.z, intensity, seconds, distance].every(Number.isFinite) || intensity <= 0 || distance <= 0)
        return;
      let pick: Slot | null = null;
      for (const s of slots) if (s.state === 0) pick ??= s;
      if (!pick) for (const s of slots) if (s.state === 2 && (!pick || s.seq < pick.seq)) pick = s;
      if (!pick) return;
      pick.state = 2;
      pick.owner = null;
      pick.t = 0;
      pick.dur = Math.max(0.05, seconds);
      pick.peak = intensity;
      pick.seq = ++seq;
      pick.light.position.copy(at);
      pick.light.color.set(color);
      pick.light.distance = distance;
      pick.light.decay = 1.6;
      pick.light.intensity = intensity;
    },
    update(dt) {
      if (!Number.isFinite(dt) || dt < 0) return;
      for (const s of slots) {
        if (s.state !== 2) continue;
        s.t += dt;
        if (s.t >= s.dur) park(s);
        else s.light.intensity = s.peak * (1 - s.t / s.dur) ** 2;
      }
    },
  };
}
