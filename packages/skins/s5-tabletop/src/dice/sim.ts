/**
 * Детерминированный бросок костей в лотке (cannon-es): фиксированный шаг 1/240 с, начальные условия — из сида
 * броска (`hashSeed(roll.id, …)` → mulberry32). Сначала считается весь бросок до покоя, траектория пишется
 * кадрами по 60 Гц; затем для каждой кости выбирается симметрия тела S, которая ставит наверх значение из
 * `RollBreakdown`. Видимая модель рисуется с поворотом `q_тела · S` — форма совпадает с физической, грани
 * переставлены. Значение не влияет на физику: одинаковый сид даёт одинаковую траекторию для любого исхода.
 *
 * Если кость легла «на ребро» (к стенке или к другой кости), бросок пересчитывается со следующим сидом попытки.
 */
import * as CANNON from 'cannon-es';
import { type DieKind, type DieShape, dieShape, landedFeature, type Q4 } from './polyhedra';

export interface TrayBox {
  /** Половина внутренней ширины (ось X лотка) и глубины (ось Z), м мира; дно — y = 0. */
  halfW: number;
  halfD: number;
}

export interface DieThrow {
  kind: DieKind;
  value: number;
}

export interface DiceTrack {
  n: number;
  kinds: DieKind[];
  /** Кадров траектории (60 Гц). */
  frames: number;
  fps: number;
  /** `frames × n × 3`. */
  pos: Float32Array;
  /** `frames × n × 4` — поворот физического тела. */
  rot: Float32Array;
  /** `n × 4` — симметрия видимой модели. */
  fix: Float32Array;
  /** Кадр, с которого все кости лежат. */
  settled: number;
  /** cos угла «верха» самой кривой кости (1 — идеально ровно). */
  quality: number;
  attempts: number;
}

export interface SimOptions {
  /** Шаг физики, с (1/240). */
  step?: number;
  /** Предел симуляции, с. */
  maxTime?: number;
  /** Сколько попыток при кости «на ребре». */
  maxAttempts?: number;
  /** Порог ровности (cos угла). */
  minQuality?: number;
  gravity?: number;
}

/** FNV-1a → 32 бита. */
export function hashSeed(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = `${p}|`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function convexOf(shape: DieShape): CANNON.ConvexPolyhedron {
  return new CANNON.ConvexPolyhedron({
    vertices: shape.vertices.map((v) => new CANNON.Vec3(v[0], v[1], v[2])),
    faces: shape.faces.map((f) => [...f]),
  });
}
const convexCache = new Map<DieKind, CANNON.ConvexPolyhedron>();
function convex(kind: DieKind): CANNON.ConvexPolyhedron {
  let c = convexCache.get(kind);
  if (!c) {
    c = convexOf(dieShape(kind));
    convexCache.set(kind, c);
  }
  return c;
}

interface RunResult {
  pos: Float32Array;
  rot: Float32Array;
  frames: number;
  settled: number;
  landed: number[];
  quality: number;
}

/** Один прогон мира; `yield` после каждого записанного кадра (нарезка по кадрам рендера). */
function* run(
  dice: DieThrow[],
  seed: number,
  tray: TrayBox,
  o: Required<SimOptions>,
): Generator<void, RunResult, void> {
  const rnd = mulberry32(seed);
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -o.gravity, 0), allowSleep: true });
  world.broadphase = new CANNON.NaiveBroadphase();
  (world.solver as CANNON.GSSolver).iterations = 12;
  const dieMat = new CANNON.Material('die');
  const floorMat = new CANNON.Material('floor');
  const wallMat = new CANNON.Material('wall');
  world.addContactMaterial(new CANNON.ContactMaterial(dieMat, floorMat, { friction: 0.32, restitution: 0.32 }));
  world.addContactMaterial(new CANNON.ContactMaterial(dieMat, wallMat, { friction: 0.12, restitution: 0.55 }));
  world.addContactMaterial(new CANNON.ContactMaterial(dieMat, dieMat, { friction: 0.15, restitution: 0.35 }));

  const plane = (mat: CANNON.Material, pos: [number, number, number], axis: CANNON.Vec3, angle: number) => {
    const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Plane() });
    b.position.set(pos[0], pos[1], pos[2]);
    b.quaternion.setFromAxisAngle(axis, angle);
    world.addBody(b);
  };
  const X = new CANNON.Vec3(1, 0, 0);
  const Y = new CANNON.Vec3(0, 1, 0);
  plane(floorMat, [0, 0, 0], X, -Math.PI / 2);
  plane(wallMat, [tray.halfW, 0, 0], Y, -Math.PI / 2);
  plane(wallMat, [-tray.halfW, 0, 0], Y, Math.PI / 2);
  plane(wallMat, [0, 0, tray.halfD], Y, Math.PI);
  plane(wallMat, [0, 0, -tray.halfD], Y, 0);

  // Кости летят из правого ближнего угла лотка веером к дальней стенке.
  const n = dice.length;
  const bodies = dice.map((d, i) => {
    const shape = dieShape(d.kind);
    const body = new CANNON.Body({ mass: 1, material: dieMat, shape: convex(d.kind) });
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.35;
    body.sleepTimeLimit = 0.25;
    body.linearDamping = 0.12;
    body.angularDamping = 0.14;
    const row = i % 4;
    const layer = Math.floor(i / 4);
    const spreadZ = (row - 1.5) * Math.min(1.9, (tray.halfD * 1.5) / 4);
    body.position.set(
      tray.halfW * 0.72 - layer * 1.7 * shape.radius + (rnd() - 0.5) * 0.6,
      2.6 + layer * 1.4 + rnd() * 1.4,
      spreadZ + (rnd() - 0.5) * 0.7,
    );
    const axis = new CANNON.Vec3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5);
    if (axis.length() < 1e-3) axis.set(0, 1, 0);
    axis.normalize();
    body.quaternion.setFromAxisAngle(axis, rnd() * Math.PI * 2);
    body.velocity.set(-(16 + rnd() * 12), 2 + rnd() * 5, (rnd() - 0.5) * 10 - spreadZ * 1.2);
    body.angularVelocity.set((rnd() - 0.5) * 40, (rnd() - 0.5) * 40, (rnd() - 0.5) * 40);
    world.addBody(body);
    return body;
  });

  const fps = 60;
  const sub = Math.max(1, Math.round(1 / fps / o.step));
  const maxFrames = Math.ceil(o.maxTime * fps);
  const pos = new Float32Array((maxFrames + 1) * n * 3);
  const rot = new Float32Array((maxFrames + 1) * n * 4);
  const write = (f: number) => {
    bodies.forEach((b, i) => {
      const k = (f * n + i) * 3;
      pos[k] = b.position.x;
      pos[k + 1] = b.position.y;
      pos[k + 2] = b.position.z;
      const r = (f * n + i) * 4;
      rot[r] = b.quaternion.x;
      rot[r + 1] = b.quaternion.y;
      rot[r + 2] = b.quaternion.z;
      rot[r + 3] = b.quaternion.w;
    });
  };
  write(0);
  let frame = 0;
  let settled = maxFrames;
  while (frame < maxFrames) {
    for (let s = 0; s < sub; s++) world.step(o.step);
    frame++;
    write(frame);
    if (bodies.every((b) => b.sleepState === CANNON.Body.SLEEPING)) {
      settled = frame;
      break;
    }
    yield;
  }
  const landed: number[] = [];
  let quality = 1;
  bodies.forEach((b, i) => {
    const q: Q4 = [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w];
    const shape = dieShape((dice[i] as DieThrow).kind);
    const l = landedFeature(shape, q);
    landed.push(l.index);
    // У d4 вершина смотрит вверх под углом: ровность — по нормали нижней грани.
    const flat = shape.kind === 'd4' ? landedFeatureFlat(shape, q) : l.dot;
    quality = Math.min(quality, flat);
  });
  return {
    pos: pos.subarray(0, (frame + 1) * n * 3),
    rot: rot.subarray(0, (frame + 1) * n * 4),
    frames: frame + 1,
    settled,
    landed,
    quality,
  };
}

/** Насколько ровно d4 лежит на грани: cos угла между нормалью нижней грани и −Y. */
function landedFeatureFlat(shape: DieShape, q: Q4): number {
  let best = Number.NEGATIVE_INFINITY;
  for (const nrm of shape.normals) {
    // −y повернутой нормали.
    const [x, y, z, w] = q;
    const v = nrm;
    const iy = w * v[1] + z * v[0] - x * v[2];
    const ix = w * v[0] + y * v[2] - z * v[1];
    const iz = w * v[2] + x * v[1] - y * v[0];
    const iw = -x * v[0] - y * v[1] - z * v[2];
    const ry = iy * w + iw * -y + iz * -x - ix * -z;
    best = Math.max(best, -ry);
  }
  return best;
}

const DEFAULTS: Required<SimOptions> = {
  step: 1 / 240,
  maxTime: 3.2,
  maxAttempts: 6,
  minQuality: 0.985,
  gravity: 380,
};

/**
 * Бросок по шагам: генератор отдаёт управление после каждого кадра записи, результат — трек.
 * Лоток гоняет его с бюджетом в несколько миллисекунд на кадр рендера (большая горсть не даёт рывка).
 */
export function* simulateThrowSteps(
  dice: DieThrow[],
  seed: number,
  tray: TrayBox,
  opts: SimOptions = {},
): Generator<void, DiceTrack, void> {
  const o = { ...DEFAULTS, ...opts };
  let best: RunResult | null = null;
  let attempts = 0;
  for (let a = 0; a < o.maxAttempts; a++) {
    attempts++;
    const r = yield* run(dice, (seed + Math.imul(a, 0x9e3779b1)) >>> 0, tray, o);
    if (!best || r.quality > best.quality) best = r;
    if (r.quality >= o.minQuality && r.settled < Math.ceil(o.maxTime * 60)) break;
  }
  const r = best as RunResult;
  const fix = new Float32Array(dice.length * 4);
  dice.forEach((d, i) => {
    const shape = dieShape(d.kind);
    const v = Math.min(shape.sides, Math.max(1, Math.round(d.value)));
    const q = (shape.fix[v - 1] as Q4[])[r.landed[i] as number] as Q4;
    fix.set(q, i * 4);
  });
  return {
    n: dice.length,
    kinds: dice.map((d) => d.kind),
    frames: r.frames,
    fps: 60,
    pos: r.pos,
    rot: r.rot,
    fix,
    settled: r.settled,
    quality: r.quality,
    attempts,
  };
}

/** Бросок целиком: траектория до покоя и поправки-симметрии, чтобы сверху оказались `dice[i].value`. */
export function simulateThrow(dice: DieThrow[], seed: number, tray: TrayBox, opts: SimOptions = {}): DiceTrack {
  const g = simulateThrowSteps(dice, seed, tray, opts);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
