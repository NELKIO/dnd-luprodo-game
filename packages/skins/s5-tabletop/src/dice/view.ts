/**
 * Меши костей и проигрывание броска в лотке. Геометрия — из `polyhedra` (та же, что у физики), грани — в атласе
 * холста: числа (у d4 — по три у вершин), «скруглённые» рёбра бликом обводки, мраморные разводы смолы.
 * Поворот видимой модели — `q_тела(t) · S` (см. `sim.ts`), поэтому сверху ложится значение из `RollBreakdown`.
 */
import * as THREE from 'three';
import { type DieKind, type DieShape, dieShape, faceCentroid, type V3 } from './polyhedra';
import { type DiceTrack, simulateThrow, simulateThrowSteps, type TrayBox } from './sim';

export interface DiceScheme {
  body: string;
  ink: string;
  swirl: string;
}

export const DICE_SCHEMES = {
  party: { body: '#284a86', ink: '#f3d27a', swirl: '#7fa6e8' },
  hostile: { body: '#7e1c20', ink: '#f6ead2', swirl: '#c9535a' },
  neutral: { body: '#b0812c', ink: '#2a1a0c', swirl: '#efc876' },
  fire: { body: '#c4501b', ink: '#1b0f08', swirl: '#ffb35a' },
  cold: { body: '#5aa6cf', ink: '#0f2133', swirl: '#d8f1ff' },
  lightning: { body: '#3b3f9e', ink: '#fff6a8', swirl: '#9aa0ff' },
  poison: { body: '#3f7a2a', ink: '#eaf5c8', swirl: '#9ed36a' },
  necrotic: { body: '#2b2433', ink: '#b9f0b0', swirl: '#6c5a80' },
  radiant: { body: '#f1e2a8', ink: '#5a3a08', swirl: '#ffffff' },
  force: { body: '#5b2f86', ink: '#f2e2ff', swirl: '#b58ae8' },
  psychic: { body: '#a0336f', ink: '#fff0f8', swirl: '#e78ab8' },
  thunder: { body: '#2f5f6f', ink: '#e8fbff', swirl: '#89c2d0' },
  acid: { body: '#7f9a1c', ink: '#1a2205', swirl: '#d6ef6a' },
  physical: { body: '#e9dfc8', ink: '#1d1610', swirl: '#c9b28c' },
  heal: { body: '#e7f3e3', ink: '#1f6a35', swirl: '#9fd8a8' },
} satisfies Record<string, DiceScheme>;
export type DiceSchemeId = keyof typeof DICE_SCHEMES;

const CELL = 128;

function atlasLayout(n: number) {
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  return { cols, rows };
}

/** Базис грани: `up` — к первой вершине (верх цифры), `right = up × n`. */
function faceBasis(shape: DieShape, f: number) {
  const face = shape.faces[f] as number[];
  const c = faceCentroid(shape, face);
  const n = shape.normals[f] as V3;
  const v0 = shape.vertices[face[0] as number] as V3;
  const up = new THREE.Vector3(v0[0] - c[0], v0[1] - c[1], v0[2] - c[2]).normalize();
  const nn = new THREE.Vector3(...n);
  const right = new THREE.Vector3().crossVectors(up, nn).normalize();
  let R = 0;
  const pts2: [number, number][] = face.map((i) => {
    const v = shape.vertices[i] as V3;
    const d = new THREE.Vector3(v[0] - c[0], v[1] - c[1], v[2] - c[2]);
    const p: [number, number] = [d.dot(right), d.dot(up)];
    R = Math.max(R, Math.hypot(p[0], p[1]));
    return p;
  });
  return { c, pts2, R: R / 0.94 };
}

const geoCache = new Map<DieKind, THREE.BufferGeometry>();
/** Неиндексированная геометрия: веер по каждой грани, UV — в ячейку атласа. */
export function dieGeometry(kind: DieKind): THREE.BufferGeometry {
  const hit = geoCache.get(kind);
  if (hit) return hit;
  const shape = dieShape(kind);
  const { cols, rows } = atlasLayout(shape.faces.length);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  shape.faces.forEach((face, f) => {
    const { pts2, R } = faceBasis(shape, f);
    const n = shape.normals[f] as V3;
    const col = f % cols;
    const row = Math.floor(f / cols);
    const toUv = (p: [number, number]): [number, number] => [
      (col + 0.5 + p[0] / (2 * R)) / cols,
      1 - (row + 0.5 - p[1] / (2 * R)) / rows,
    ];
    for (let k = 1; k < face.length - 1; k++)
      for (const idx of [0, k, k + 1]) {
        const v = shape.vertices[face[idx] as number] as V3;
        pos.push(...v);
        nrm.push(...n);
        uv.push(...toUv(pts2[idx] as [number, number]));
      }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  geoCache.set(kind, g);
  return g;
}

const FONT_K: Record<DieKind, number> = { d4: 0.2, d6: 0.5, d8: 0.34, d10: 0.3, d12: 0.4, d20: 0.3 };

function paintAtlas(kind: DieKind, scheme: DiceScheme): THREE.CanvasTexture {
  const shape = dieShape(kind);
  const { cols, rows } = atlasLayout(shape.faces.length);
  const cv = document.createElement('canvas');
  cv.width = cols * CELL;
  cv.height = rows * CELL;
  const g = cv.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = scheme.body;
  g.fillRect(0, 0, cv.width, cv.height);
  // Мраморные разводы смолы.
  let s = 17;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  g.strokeStyle = scheme.swirl;
  g.lineCap = 'round';
  for (let i = 0; i < cols * rows * 6; i++) {
    g.globalAlpha = 0.08 + rnd() * 0.12;
    g.lineWidth = 3 + rnd() * 10;
    g.beginPath();
    const x = rnd() * cv.width;
    const y = rnd() * cv.height;
    g.moveTo(x, y);
    g.bezierCurveTo(
      x + (rnd() - 0.5) * 120,
      y + (rnd() - 0.5) * 120,
      x + (rnd() - 0.5) * 120,
      y + (rnd() - 0.5) * 120,
      x + (rnd() - 0.5) * 160,
      y + (rnd() - 0.5) * 160,
    );
    g.stroke();
  }
  g.globalAlpha = 1;
  const fontPx = CELL * FONT_K[kind];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  shape.faces.forEach((face, f) => {
    const { pts2, R } = faceBasis(shape, f);
    const col = f % cols;
    const row = Math.floor(f / cols);
    const cx = (col + 0.5) * CELL;
    const cy = (row + 0.5) * CELL;
    const toPx = (p: [number, number]): [number, number] => [
      cx + (p[0] / (2 * R)) * CELL,
      cy - (p[1] / (2 * R)) * CELL,
    ];
    // «Скругление» ребра: светлая кромка и тень внутри.
    g.beginPath();
    pts2.forEach((p, i) => {
      const [x, y] = toPx(p);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.closePath();
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.32)';
    g.lineWidth = CELL * 0.07;
    g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = CELL * 0.025;
    g.stroke();
    const write = (text: string, x: number, y: number, rot: number, px: number) => {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.font = `bold ${px}px Georgia, "Times New Roman", serif`;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillText(text, px * 0.04, px * 0.05);
      g.fillStyle = scheme.ink;
      g.fillText(text, 0, 0);
      if (text === '6' || text === '9') g.fillRect(-px * 0.22, px * 0.42, px * 0.44, px * 0.07);
      g.restore();
    };
    if (kind === 'd4') {
      face.forEach((vi, k) => {
        const p = pts2[k] as [number, number];
        const at: [number, number] = [p[0] * 0.55, p[1] * 0.55];
        const [x, y] = toPx(at);
        write(String(shape.vertexValue[vi]), x, y, Math.atan2(p[0], p[1]), fontPx * 1.15);
      });
    } else {
      // У d10 центр цифры ближе к широкой части «змея».
      const off: [number, number] = kind === 'd10' ? [0, R * 0.12] : [0, 0];
      const [x, y] = toPx(off);
      write(String(shape.faceValue[f]), x, y, 0, fontPx * (String(shape.faceValue[f]).length > 1 ? 0.88 : 1));
    }
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const atlasCache = new Map<string, THREE.CanvasTexture>();
export function dieMaterial(kind: DieKind, scheme: DiceSchemeId): THREE.MeshStandardMaterial {
  const key = `${kind}|${scheme}`;
  let tex = atlasCache.get(key);
  if (!tex) {
    tex = paintAtlas(kind, DICE_SCHEMES[scheme]);
    atlasCache.set(key, tex);
  }
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.26, metalness: 0.02, envMapIntensity: 1.6 });
}

/** Статичная кость для декора (на столе): значение `value` сверху. */
export function staticDie(kind: DieKind, scheme: DiceSchemeId, value: number, yaw: number): THREE.Mesh {
  const shape = dieShape(kind);
  const m = new THREE.Mesh(dieGeometry(kind), dieMaterial(kind, scheme));
  // Поворот, при котором признак значения смотрит вверх (+Y).
  const from = new THREE.Vector3(...(shape.upDirs[value - 1] as V3)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(from, new THREE.Vector3(0, 1, 0));
  m.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q));
  // Опора: нижняя точка — на y = 0.
  const p = shape.vertices.map((v) => new THREE.Vector3(...v).applyQuaternion(m.quaternion).y);
  m.position.y = -Math.min(...p);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function disposeDiceCaches() {
  for (const t of atlasCache.values()) t.dispose();
  atlasCache.clear();
  for (const g of geoCache.values()) g.dispose();
  geoCache.clear();
}

// ─── Лоток: проигрывание броска ──────────────────────────────────────────────

export interface ThrowDie {
  kind: DieKind;
  value: number;
  scheme: DiceSchemeId;
  /** `false` — отброшенная кость (помеха/преимущество): тускнеет после остановки. */
  kept?: boolean;
}

interface ActiveThrow {
  track: DiceTrack;
  meshes: THREE.Mesh[];
  fix: THREE.Quaternion[];
  dice: ThrowDie[];
  t: number;
  /** Время остановки по треку, с. */
  settleT: number;
  holdUntil: number;
  fade: number;
  fading: boolean;
  resolved: boolean;
  resolve: () => void;
  halos: THREE.Mesh[];
}

export interface DiceTrayView {
  /** Бросок; Promise — кости легли и короткая пауза на прочтение. */
  roll(dice: ThrowDie[], seed: number): Promise<void>;
  /** Есть ли кости на сукне (лоток показывается во врезке). */
  readonly active: boolean;
  /** Время с последней остановки (для подписи результата). */
  readonly settled: boolean;
  update(dt: number): void;
  /**
   * Куда смотреть врезке: центр костей последнего броска (локально в лотке) пишется в `out`,
   * возвращается радиус охвата; 0 — костей нет.
   */
  focus(out: THREE.Vector3): number;
  /**
   * Прогрев при загрузке: шейдеры костей (обычные, тусклые, ободок), загрузка частых атласов, JIT физики —
   * иначе первый бросок даёт рывок 30–70 мс.
   */
  prewarm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void;
  /** Мгновенно положить текущий бросок (пропуск). */
  skip(): void;
  clear(): void;
  dispose(): void;
}

const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();

export function createDiceTray(
  parent: THREE.Object3D,
  box: TrayBox,
  opts: { speed?: number; hold?: number } = {},
): DiceTrayView {
  const speed = opts.speed ?? 1.15;
  const hold = opts.hold ?? 0.35;
  let throws: ActiveThrow[] = [];
  const haloGeo = new THREE.RingGeometry(1.15, 1.45, 40);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: '#ffd77a',
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });

  const place = (a: ActiveThrow) => {
    const { track } = a;
    const f = Math.min(track.frames - 1, a.t * track.fps);
    const f0 = Math.floor(f);
    const f1 = Math.min(track.frames - 1, f0 + 1);
    const k = f - f0;
    for (let i = 0; i < track.n; i++) {
      const m = a.meshes[i] as THREE.Mesh;
      const p0 = (f0 * track.n + i) * 3;
      const p1 = (f1 * track.n + i) * 3;
      m.position.set(
        (track.pos[p0] as number) * (1 - k) + (track.pos[p1] as number) * k,
        (track.pos[p0 + 1] as number) * (1 - k) + (track.pos[p1 + 1] as number) * k,
        (track.pos[p0 + 2] as number) * (1 - k) + (track.pos[p1 + 2] as number) * k,
      );
      const r0 = (f0 * track.n + i) * 4;
      const r1 = (f1 * track.n + i) * 4;
      tmpQ.fromArray(track.rot, r0);
      tmpQ2.fromArray(track.rot, r1);
      tmpQ.slerp(tmpQ2, k);
      m.quaternion.copy(tmpQ).multiply(a.fix[i] as THREE.Quaternion);
    }
  };

  const removeThrow = (a: ActiveThrow) => {
    for (const m of a.meshes) {
      m.removeFromParent();
      (m.material as THREE.Material).dispose();
    }
    for (const h of a.halos) h.removeFromParent();
    if (!a.resolved) {
      a.resolved = true;
      a.resolve();
    }
  };

  /** Бросок, чья физика ещё считается (по кусочкам в `update`). */
  interface PendingThrow {
    gen: Generator<void, DiceTrack, void>;
    dice: ThrowDie[];
    resolve: () => void;
  }
  let pending: PendingThrow[] = [];
  /** Двигать симуляцию до готовности или до исчерпания бюджета, мс. */
  const drain = (p: PendingThrow, budgetMs: number): DiceTrack | null => {
    const t0 = performance.now();
    for (;;) {
      const r = p.gen.next();
      if (r.done) return r.value;
      if (performance.now() - t0 > budgetMs) return null;
    }
  };
  const start = (p: PendingThrow, track: DiceTrack) => {
    const { dice } = p;
    const meshes = dice.map((d) => {
      const m = new THREE.Mesh(dieGeometry(d.kind), dieMaterial(d.kind, d.scheme));
      m.userData.die = { kind: d.kind, value: d.value };
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    });
    const fix = dice.map((_, i) => new THREE.Quaternion().fromArray(track.fix, i * 4));
    const a: ActiveThrow = {
      track,
      meshes,
      fix,
      dice,
      t: 0,
      settleT: track.settled / track.fps,
      holdUntil: track.settled / track.fps + hold,
      fade: 0.6,
      fading: false,
      resolved: false,
      resolve: p.resolve,
      halos: [],
    };
    place(a);
    throws.push(a);
  };

  const api: DiceTrayView = {
    roll(dice, seed) {
      // Прошлые кости быстро гаснут.
      for (const a of throws) {
        a.fading = true;
        a.fade = Math.min(a.fade, 0.25);
        if (!a.resolved) {
          a.resolved = true;
          a.resolve();
        }
      }
      for (const p of pending) p.resolve();
      pending = [];
      if (dice.length === 0) return Promise.resolve();
      const n = dice.length;
      // Большие горсти (инициатива) — без переброса «косых», средние — не больше двух попыток.
      const opts = n > 6 ? { minQuality: 0.9, maxAttempts: 1 } : n > 4 ? { minQuality: 0.95, maxAttempts: 2 } : {};
      return new Promise<void>((resolve) => {
        pending.push({
          gen: simulateThrowSteps(
            dice.map((d) => ({ kind: d.kind, value: d.value })),
            seed,
            box,
            opts,
          ),
          dice,
          resolve,
        });
      });
    },
    get active() {
      return throws.length > 0 || pending.length > 0;
    },
    get settled() {
      const a = throws[throws.length - 1];
      return pending.length === 0 && !!a && a.t >= a.settleT;
    },
    update(dt) {
      // Физика следующего броска — не больше ~6 мс за кадр; кости появляются, когда трек готов.
      const p = pending[0];
      if (p) {
        const track = drain(p, 6);
        if (track) {
          pending.shift();
          start(p, track);
        }
      }
      for (const a of throws) {
        const before = a.t;
        a.t += dt * speed;
        if (a.t < a.settleT + 0.05 || before < a.settleT) place(a);
        if (before < a.settleT && a.t >= a.settleT) {
          // Кость в счёте — золотой ободок; отброшенная — тускнеет.
          a.dice.forEach((d, i) => {
            const m = a.meshes[i] as THREE.Mesh;
            if (d.kept === false) {
              const mat = m.material as THREE.MeshStandardMaterial;
              mat.transparent = true;
              mat.opacity = 0.45;
              mat.color.setScalar(0.6);
            } else if (d.kept === true) {
              const h = new THREE.Mesh(haloGeo, haloMat);
              h.position.set(m.position.x, 0.03, m.position.z);
              parent.add(h);
              a.halos.push(h);
            }
          });
        }
        if (!a.resolved && a.t >= a.holdUntil) {
          a.resolved = true;
          a.resolve();
        }
        // Через 2,2 с после остановки кости гаснут.
        if (!a.fading && a.t > a.settleT + 2.2) a.fading = true;
        if (a.fading) {
          a.fade -= dt;
          const k = Math.max(0, a.fade / 0.6);
          for (const m of a.meshes) {
            const mat = m.material as THREE.MeshStandardMaterial;
            mat.transparent = true;
            mat.opacity = Math.min(mat.opacity, k);
            m.scale.setScalar(0.6 + 0.4 * k);
          }
          for (const h of a.halos) h.visible = k > 0.3;
        }
      }
      const done = throws.filter((a) => a.fading && a.fade <= 0);
      if (done.length) {
        for (const a of done) removeThrow(a);
        throws = throws.filter((a) => !done.includes(a));
      }
    },
    focus(out) {
      if (pending.length) return 0;
      const a = throws[throws.length - 1];
      if (!a?.meshes.length) return 0;
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (const m of a.meshes) {
        x0 = Math.min(x0, m.position.x);
        x1 = Math.max(x1, m.position.x);
        z0 = Math.min(z0, m.position.z);
        z1 = Math.max(z1, m.position.z);
      }
      out.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
      return Math.max(1.2, Math.hypot(x1 - x0, z1 - z0) / 2 + 1);
    },
    prewarm(renderer, scene, camera) {
      const tmp = new THREE.Group();
      const combos: [DieKind, DiceSchemeId][] = [
        ['d20', 'party'],
        ['d20', 'hostile'],
        ['d20', 'neutral'],
        ['d4', 'physical'],
        ['d6', 'physical'],
        ['d8', 'physical'],
        ['d10', 'physical'],
        ['d12', 'physical'],
        ['d6', 'fire'],
        ['d10', 'fire'],
        ['d4', 'radiant'],
      ];
      const mats: THREE.MeshStandardMaterial[] = [];
      combos.forEach(([k, sc], i) => {
        const mat = dieMaterial(k, sc);
        if (i === 0) {
          mat.transparent = true;
          mat.opacity = 0.45;
        }
        mats.push(mat);
        const m = new THREE.Mesh(dieGeometry(k), mat);
        m.castShadow = true;
        m.receiveShadow = true;
        m.position.set(i - 5, 1, 0);
        tmp.add(m);
        if (mat.map) renderer.initTexture(mat.map);
      });
      tmp.add(new THREE.Mesh(haloGeo, haloMat));
      parent.add(tmp);
      renderer.compile(scene, camera);
      parent.remove(tmp);
      for (const m of mats) m.dispose();
      simulateThrow([{ kind: 'd20', value: 20 }], 1, box, { maxAttempts: 1 });
    },
    skip() {
      for (const p of pending) start(p, drain(p, Number.POSITIVE_INFINITY) as DiceTrack);
      pending = [];
      for (const a of throws)
        if (a.t < a.holdUntil) {
          a.t = Math.max(a.t, a.settleT - 1e-3);
          place(a);
        }
    },
    clear() {
      for (const p of pending) p.resolve();
      pending = [];
      for (const a of throws) removeThrow(a);
      throws = [];
    },
    dispose() {
      api.clear();
      haloGeo.dispose();
      haloMat.dispose();
    },
  };
  return api;
}
