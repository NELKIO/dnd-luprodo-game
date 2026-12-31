/**
 * Общая основа камер: цель на земле + рыскание + зум (дистанция или полувысота орто-кадра) + полярный угол от
 * вертикали. Экспоненциальные переходы; cinematic — независимые критически затухающие пружины.
 *
 * Ввод (`attach`):
 * - один палец — сдвиг по земле после порога тапа, два — зум и вращение вокруг цели; тап обрабатывает хост;
 * - средняя кнопка — вращение (и наклон у стола), как раньше;
 * - правая кнопка — после сдвига на `DRAG_THRESHOLD_PX` вращение (X — рыскание, Y — лёгкий наклон в пределах
 *   полярных углов рига); с Shift — сдвиг по земле. Короткий правый клик не трогается (его обрабатывает хост);
 *   системное контекстное меню во время/после перетаскивания подавляется;
 * - Alt + левая кнопка — сдвиг по земле «за курсором» (событие нажатия дальше не всплывает: это не клик по миру);
 * - колесо / прокрутка двумя пальцами — только зум; pinch (Ctrl + колесо) — зум; вращение — только явным
 *   горизонтальным свайпом (`|dx| > 1,8·|dy|` и `|dx| > 4` px), без зума в том же событии;
 * - Q/E — вращение, WASD/стрелки — сдвиг (диагональ нормирована; скорость от зума в пределах `panZoomRange`).
 * Клавиши слушает окно; поля ввода и сочетания с Ctrl/⌘/Alt игнорируются. Игровые горячие клавиши (контракты
 * §5.2) этих кнопок не используют.
 *
 * Свободный наклон: не меняем угол из-за рельефа; в полёте цель — сама точка наблюдения.
 * В старых ригах с привязкой к зуму: если стрела (отрезок цель → камера) задевает рельеф
 * (галерея за спиной, подъём лестницы; скины 3D передают сюда высоту пола, без колонн и стен), камера
 * поднимается — полярный угол уменьшается ровно настолько, чтобы стрела шла над поверхностью с зазором
 * `BOOM_CLEARANCE`; дистанция сохраняется, цель остаётся в прямой видимости. Подъём и возврат сглажены;
 * мгновенные переходы (`instant`) — сразу. Последняя страховка — высота
 * камеры не ниже рельефа под ней. Орто-риги стоят в `orthoDistance` (80 м) над сценой — им это не нужно.
 *
 * Орто со `snapPixels` (пиксельный стиль): сглаживание останавливается, как только до цели меньше полупикселя
 * кадра (зум, рыскание, позиция) — камера сразу встаёт на сетку текселей, без долгого микро-ползания.
 */
import type { CompiledMap, Vec3 } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import { raycastHeightfield } from '../picking';
import type { CameraBounds, CameraRig, CameraView, RigCamera, RigKind, ViewHost } from '../types';
import { screenToRay } from '../worldToScreen';

const DEG = Math.PI / 180;
const FOCUS_RAMP = 0.08;
/** Полярный угол держится вдали от вертикали, чтобы `lookAt` с `up = +Y` не вырождался. */
const MIN_POLAR = 0.02;
const MAX_POLAR = Math.PI / 2 - 0.02;
/** Стрела над рельефом: проверка по горизонтали с этого расстояния от цели, шагом; зазор над препятствием, м. */
const BOOM_START = 0.4;
const BOOM_STEP = 0.2;
export const BOOM_CLEARANCE = 0.35;
/** Коррекция наклона реагирует вдвое медленнее горизонтального движения. */
const BOOM_DAMPING_RATIO = 0.5;
/** Порог перетаскивания правой кнопкой, px: короче — клик (его обрабатывает хост). */
export const DRAG_THRESHOLD_PX = 6;
/** Радиус тапа в CSS-пикселях. Начиная с этого сдвига хост отменяет тап, риг двигает камеру. */
export const TOUCH_PAN_THRESHOLD_PX = 9;
/** Почти совпавшие пальцы не задают устойчивого угла и масштаба. */
const MIN_PINCH_SPAN = 16;
/** Вращение при перетаскивании, рад на пиксель; наклон правой кнопкой, рад на пиксель. */
const ROTATE_PER_PX = 0.008;
const PITCH_PER_PX = 0.004;
/** Горизонтальная прокрутка вращает, только если явно доминирует: `|dx| > |dy| · RATIO` и `|dx| > MIN` px. */
export const WHEEL_SWIPE_RATIO = 1.8;
export const WHEEL_SWIPE_MIN = 4;
/** Предел множителя «экран → земля» по вертикали при сдвиге перетаскиванием (пологая камера). */
const MAX_GROUND_STRETCH = 3;
/** Зажим зума для скорости WASD у перспективных ригов по умолчанию, м. */
const PERSP_PAN_ZOOM: readonly [number, number] = [9, 20];

export interface RigConfig {
  kind: RigKind;
  camera: RigCamera;
  /** Зум: для перспективы — дистанция до цели, для орто — полувысота кадра, м. `step` — множитель на шаг колеса. */
  zoom: { min: number; max: number; initial: number; step: number };
  /** Dolly zoom: zoom now means half-frame height at the target, FOV in degrees. */
  fovFor?: (t: number) => number;
  /** Полярный угол (рад от вертикали) по доле зума `t` (0 — ближе всего) и свободному наклону (стол). */
  polarFor(t: number, freePolar: number): number;
  /** Вертикальный сдвиг точки взгляда над `target.y` (м) по доле зума `t` (0 — ближе всего). */
  targetYOffsetFor?: (t: number) => number;
  /** Свободный наклон (рад от вертикали), меняется вертикальным перетаскиванием средней кнопкой. */
  freePolar?: { min: number; max: number; initial: number };
  yaw: number;
  /** Q/E и `rotate` шагами (с анимацией) вместо непрерывного вращения. */
  rotateStepDeg?: number;
  /** Скорость непрерывного вращения Q/E, град/с. */
  rotateSpeedDeg: number;
  /** Скорость сдвига WASD: доля текущего зума в секунду (зум зажат в `panZoomRange`). */
  panSpeed: number;
  /**
   * Зажим зума при расчёте скорости WASD: скорость не разгоняется линейно на дальнем зуме и не ползёт на
   * ближнем. По умолчанию у перспективы `[9, 20]` м, у орто — без зажима (скорость ∝ высоте кадра). `null` — без.
   */
  panZoomRange?: readonly [number, number] | null;
  damping: number;
  /** Smooth perspective controls, soft floor and transitions between compatible rigs. */
  cinematic?: boolean;
  /** Bias wheel-in toward visible, walkable ground only. */
  cursorMap?: CompiledMap;
  /** Дистанция орто-камеры от цели (камера отодвинута, чтобы не резать сцену ближней плоскостью). */
  orthoDistance?: number;
  /** Орто: снап позиции камеры к сетке пикселей при этой высоте кадра рендера в пикселях (пиксельный стиль). */
  snapPixels?: number;
  /** Высота цели над землёй; `NaN` — оставить текущую. */
  heightAt?: (x: number, z: number) => number;
  /**
   * Только проходимый пол для стрелы. Архитектуру и реквизит скрывает вырез, а не наклон камеры.
   * `NaN` — игнорировать образец. Под самой камерой всегда действует нижний предел y = 0.
   */
  terrainAt?: (x: number, z: number) => number;
  bounds?: CameraBounds | null;
  target?: Vec3;
  reducedMotion?: () => boolean;
}

export interface RigInternals extends CameraRig {
  /** Целевые значения (после ввода, до сглаживания) — для тестов и отладки. */
  readonly goal: {
    readonly target: Readonly<THREE.Vector3>;
    readonly yaw: number;
    readonly zoom: number;
    /** Добавка к полярному углу от наклона правой кнопкой, рад. */
    readonly pitch: number;
  };
  readonly zoomValue: number;
  readonly polar: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Рамка камеры по зоне `cameraBounds` карты или по её размеру. */
export function boundsFromMap(map: CompiledMap, margin = 0): CameraBounds {
  const zone = map.def.zones.find((z) => z.kind === 'cameraBounds');
  if (zone?.poly.length) {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const p of zone.poly) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    return { minX: minX - margin, maxX: maxX + margin, minZ: minZ - margin, maxZ: maxZ + margin };
  }
  return { minX: 0 - margin, maxX: map.def.size.w + margin, minZ: 0 - margin, maxZ: map.def.size.d + margin };
}

/**
 * Сэмплеры высоты карты для ригов: `heightAt` — поверхность только проходимых клеток (цель камеры не встаёт на
 * стены; иначе `NaN`), `terrainAt` — тот же пол, с нулевой отметкой за картой и на препятствиях.
 */
export function mapHeightSamplers(map: CompiledMap): {
  heightAt: (x: number, z: number) => number;
  terrainAt: (x: number, z: number) => number;
} {
  const cell = map.def.cell;
  const heightAt = (x: number, z: number) => {
    const c = Math.floor(x / cell);
    const r = Math.floor(z / cell);
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return Number.NaN;
    return map.walkable[r * map.cols + c] === 1 ? groundHeightAt(map, x, z) : Number.NaN;
  };
  return {
    heightAt,
    terrainAt: (x, z) => heightAt(x, z) || 0,
  };
}

const PAN_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export function ignoreCameraKey(e: KeyboardEvent): boolean {
  // GameUI marks captured events rather than cancelling the dialog's native shortcuts.
  if (('lpCameraBlocked' in e && e.lpCameraBlocked) || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey)
    return true;
  const el = e.target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.closest?.('[aria-modal="true"]');
}

/** Направление взгляда по горизонтали для рыскания (как `facing`: 0 → +Z, π/2 → +X). */
export function yawForward(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.sin(yaw), 0, Math.cos(yaw));
}

/** «Вправо по экрану» в плоскости земли для рыскания: `forward × up`. */
export function yawRight(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.cos(yaw), 0, Math.sin(yaw));
}

/** Exact critically damped step with a held destination. Limit inherited
 * velocity on reversal so a new input cannot overshoot the new stop. */
function spring(rate: number) {
  let velocity = 0;
  return (value: number, goal: number, dt: number) => {
    const delta = goal - value;
    if (Math.abs(delta) < 1e-6) {
      velocity = 0;
      return goal;
    }
    const v = delta * clamp(velocity / delta, 0, rate);
    const e = Math.exp(-rate * dt);
    const a = rate * delta - v;
    velocity = (v + a * rate * dt) * e;
    return goal - (delta + a * dt) * e;
  };
}

export function createRig(host: ViewHost, cfg: RigConfig): RigInternals {
  const cam = cfg.camera;
  const persp = (cam as THREE.PerspectiveCamera).isPerspectiveCamera === true;
  const target = new THREE.Vector3(cfg.target?.x ?? 0, cfg.target?.y ?? 0, cfg.target?.z ?? 0);
  const goalTarget = target.clone();
  const smooth = cfg.cinematic && persp;
  const dolly = spring(26),
    turn = spring(44),
    tilt = spring(38),
    panX = spring(35),
    panZ = spring(35);
  const clearance = smooth ? 0.55 : BOOM_CLEARANCE;
  let yaw = cfg.yaw;
  let goalYaw = cfg.yaw;
  let zoom = clamp(cfg.zoom.initial, cfg.zoom.min, cfg.zoom.max);
  let goalZoom = zoom;
  let freePolar = cfg.freePolar ? clamp(cfg.freePolar.initial, cfg.freePolar.min, cfg.freePolar.max) : 0;
  let goalFreePolar = freePolar;
  /** Наклон правой кнопкой: добавка к полярному углу зума (в пределах полярных углов рига). */
  let pitchOffset = 0;
  let goalPitch = 0;
  let polar = 0;
  let bounds: CameraBounds | null = cfg.bounds ?? null;
  const orthoDistance = cfg.orthoDistance ?? 80;
  const panZoomRange = cfg.panZoomRange === undefined ? (persp ? PERSP_PAN_ZOOM : null) : cfg.panZoomRange;
  const snapPx = !persp && cfg.snapPixels && cfg.snapPixels > 0 ? cfg.snapPixels : 0;

  const panListeners = new Set<() => void>();
  let focusDamping = cfg.damping;
  let focusing = false;
  let easeIn = 0;
  const userPan = () => {
    // Take control from the visible position, not a possibly distant pending focus.
    if (focusing) {
      goalTarget.copy(target);
    }
    for (const listener of panListeners) listener();
  };
  let rotHeld = 0;
  /** Зажатые клавиши сдвига и их сумма (без обхода множества в кадре). */
  const panHeld = new Set<string>();
  let panR = 0;
  let panF = 0;
  const holdPan = (code: string, down: boolean) => {
    const v = PAN_KEYS[code];
    if (!v || panHeld.has(code) === down) return;
    if (down) panHeld.add(code);
    else panHeld.delete(code);
    const s = down ? 1 : -1;
    panR += s * v[0];
    panF += s * v[1];
  };

  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  let lastAspect = -1;
  let lastHalfH = -1;
  let boomLift = 0;
  let cushion = 0;
  let trackedFloor = 0;
  let previousEyeX = 0;
  let previousEyeZ = 0;
  let floorY = target.y;
  let elevation = 0;
  let flying = false;
  let flyPolar = 0;
  let goalFlyPolar = 0;
  let returnWeight = 0;
  const returnEye = new THREE.Vector3();
  const fromPivot = new THREE.Vector3();
  let fromPolar = 0,
    fromYaw = 0,
    fromDistance = 0,
    blendTime = 0;
  const blendDuration = 0.46;
  const eye = new THREE.Vector3();
  const direction = new THREE.Vector3();
  let shakePower = 0;
  let shakeTime = 0;
  let shakeDuration = 0;
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reducedMotion = cfg.reducedMotion ?? (() => !!motion?.matches);

  const floorAt = (x: number, z: number) => {
    const h = cfg.terrainAt?.(x, z) ?? 0;
    return Number.isFinite(h) ? Math.max(0, h) : 0;
  };
  const clampEye = (p: THREE.Vector3) => {
    p.x = clamp(p.x, -80, 80);
    p.z = clamp(p.z, -80, 80);
    p.y = clamp(p.y, smooth ? floorAt(p.x, p.z) + clearance : 0.5, 65);
  };
  const setDirection = (angle: number, heading = yaw) => {
    yawForward(heading, direction).multiplyScalar(Math.sin(angle));
    direction.y = -Math.cos(angle);
  };

  const clampGoal = (pan = false) => {
    if (flying) return clampEye(goalTarget);
    if (bounds) {
      goalTarget.x = clamp(goalTarget.x, bounds.minX, bounds.maxX);
      goalTarget.z = clamp(goalTarget.z, bounds.minZ, bounds.maxZ);
    }
    if (pan && cfg.freePolar) return;
    if (cfg.heightAt) {
      const h = cfg.heightAt(goalTarget.x, goalTarget.z);
      if (Number.isFinite(h)) floorY = h;
    }
    goalTarget.y = floorY + elevation;
  };

  const updateProjection = () => {
    const aspect = host.size.width > 0 && host.size.height > 0 ? host.size.width / host.size.height : 1;
    if (persp) {
      const pc = cam as THREE.PerspectiveCamera;
      const fov = cfg.fovFor?.(zoomT(zoom)) ?? pc.fov;
      if (aspect !== lastAspect || pc.fov !== fov) {
        pc.fov = fov;
        pc.aspect = aspect;
        pc.updateProjectionMatrix();
        lastAspect = aspect;
      }
      return;
    }
    const oc = cam as THREE.OrthographicCamera;
    if (aspect !== lastAspect || zoom !== lastHalfH) {
      oc.top = zoom;
      oc.bottom = -zoom;
      oc.left = -zoom * aspect;
      oc.right = zoom * aspect;
      oc.updateProjectionMatrix();
      lastAspect = aspect;
      lastHalfH = zoom;
    }
  };

  /** Наибольший полярный угол, при котором стрела длиной `dist` идёт над рельефом с зазором (`MAX_POLAR` — свободна). */
  const boomCap = (dist: number, polar0: number, baseY: number): number => {
    const terrain = cfg.terrainAt;
    if (!terrain) return MAX_POLAR;
    let cap = MAX_POLAR;
    const reach = dist * Math.sin(polar0);
    for (let d = BOOM_START; d <= reach; d += BOOM_STEP) {
      const h = terrain(target.x - fwd.x * d, target.z - fwd.z * d);
      if (!Number.isFinite(h)) continue;
      // Только то, что выше цели; зазор набирается за первые 2 м (у ног стрела неизбежно низко). Высота образца
      // считается и на шаг ближе к цели — край препятствия между образцами не срезается.
      const rise = h - baseY;
      if (rise > 0) {
        const near = Math.max(d - BOOM_STEP, BOOM_STEP / 2);
        cap = Math.min(cap, Math.atan2(near, rise + BOOM_CLEARANCE * Math.min(1, near / 2)));
      }
    }
    return cap;
  };

  /** Доля зума 0..1 (0 — ближе всего). */
  const zoomT = (z: number) =>
    cfg.zoom.max > cfg.zoom.min ? clamp((z - cfg.zoom.min) / (cfg.zoom.max - cfg.zoom.min), 0, 1) : 0;
  /** Полярные углы рига на краях зума — пределы наклона правой кнопкой. */
  const polarRange = (fp: number): [number, number] => {
    const a = cfg.polarFor(0, fp);
    const b = cfg.polarFor(1, fp);
    return [Math.min(a, b), Math.max(a, b)];
  };

  // freePolar is the manual channel. Its limits apply to the final angle,
  // not the offset: reversing a drag at either stop responds immediately.
  const manualAngle = (angle: number, distance: number) => {
    if (!cfg.freePolar) return angle;
    const base = cfg.polarFor(zoomT(distance), cfg.freePolar.initial);
    return cfg.freePolar.initial + (clamp(angle, cfg.freePolar.min, cfg.freePolar.max) - base);
  };

  /** `k` — доля сглаживания кадра (1 — мгновенно). */
  const apply = (k = 1, dt = 0) => {
    updateProjection();
    const tZoom = zoomT(zoom);
    let p = cfg.polarFor(tZoom, freePolar);
    if (pitchOffset !== 0) {
      const [lo, hi] = polarRange(freePolar);
      p = clamp(p + pitchOffset, lo, hi);
    }
    polar = cfg.freePolar ? clamp(p, cfg.freePolar.min, cfg.freePolar.max) : clamp(p, MIN_POLAR, MAX_POLAR);
    let dist = !persp ? orthoDistance : cfg.fovFor ? zoom * cam.projectionMatrix.elements[5] : zoom;
    const liftY = cfg.targetYOffsetFor ? cfg.targetYOffsetFor(tZoom) : 0;
    lookTarget.set(target.x, target.y + liftY, target.z);
    // A user-controlled pitch must never be driven by a terrain ray. Keep the
    // legacy boom solver only for zoom-coupled rigs.
    if (!flying && !cfg.freePolar && persp && cfg.terrainAt) {
      // Сглаживаем только добавку от рельефа, не пользовательский наклон и не зум.
      yawForward(yaw, fwd);
      const lift = Math.max(0, polar - boomCap(dist, polar, lookTarget.y));
      boomLift = stepTo(boomLift, lift, 1 - (1 - k) ** BOOM_DAMPING_RATIO);
      polar = Math.max(MIN_POLAR, polar - boomLift);
    }
    // Interpolate the boom, not a straight chord through the arena: the
    // former focus stays framed during an O swap, even from a close shot.
    let viewYaw = yaw;
    const mix = THREE.MathUtils.smoothstep(blendTime, 0, blendDuration);
    if (mix > 0) {
      lookTarget.lerp(fromPivot, mix);
      dist += (fromDistance - dist) * mix;
      polar += (fromPolar - polar) * mix;
      viewYaw += (fromYaw - yaw) * mix;
    }
    if (flying) {
      polar = flyPolar;
      eye.copy(target);
    } else {
      setDirection(polar, viewYaw);
      eye.copy(lookTarget).addScaledVector(direction, -dist);
      if (returnWeight > 0) {
        eye.lerp(returnEye, returnWeight);
        polar += (flyPolar - polar) * returnWeight;
      }
      if (persp) {
        const floor = floorAt(eye.x, eye.z);
        let upcoming = floor;
        // Use actual eye travel so orbit and zoom get the same warning as a
        // pan. Limit lookahead to nearby ground, even during long focus cuts.
        if (cfg.freePolar && cfg.terrainAt && dt > 0) {
          const dx = eye.x - previousEyeX;
          const dz = eye.z - previousEyeZ;
          const travel = Math.hypot(dx, dz);
          if (travel > 1e-5) {
            const lead = Math.min(0.1 / dt, 1.5 / travel);
            const ahead = cfg.terrainAt(eye.x + dx * lead, eye.z + dz * lead);
            if (Number.isFinite(ahead)) upcoming = Math.max(upcoming, ahead);
          }
        }
        previousEyeX = eye.x;
        previousEyeZ = eye.z;
        const rise = dt ? 1 - Math.exp(-28 * dt) : k;
        if (smooth) {
          // Track terrain, not the submerged part of the boom. A quadratic
          // knee joins the orbit to an eye pivot with continuous velocity.
          trackedFloor = stepTo(trackedFloor, upcoming, upcoming > trackedFloor ? rise : k);
          const height = eye.y - trackedFloor;
          if (height < 1.55) {
            const pivot = 0.95 + Math.max(0, height - 0.35) ** 2 / 2.4;
            eye.y += (pivot - height) * (1 - mix) * (1 - returnWeight);
          }
          eye.y = Math.max(eye.y, floor + clearance);
        } else {
          const correction = Math.max(0, upcoming + clearance - eye.y);
          cushion = Math.max(floor + clearance - eye.y, stepTo(cushion, correction, correction > cushion ? rise : k));
          eye.y += cushion;
        }
      }
    }
    cam.position.copy(eye);
    // Local -Z is forward. Compose directly instead of lookAt's extra world
    // matrix update, keeping the optical axis independent of vertical lift.
    cam.rotation.set(polar - Math.PI / 2, viewYaw + Math.PI, 0, 'YXZ');
    if (shakePower > 0) {
      const amp = shakePower * (1 - shakeTime / shakeDuration) ** 2;
      axis.set(Math.sin(79 * shakeTime), 0.68 * Math.sin(103 * shakeTime), 0).applyQuaternion(cam.quaternion);
      cam.position.addScaledVector(axis, amp);
      if (smooth) cam.position.y = Math.max(cam.position.y, floorAt(cam.position.x, cam.position.z) + clearance);
    }
    if (!persp && cfg.snapPixels && cfg.snapPixels > 0) {
      // Сдвиг камеры только на целые пиксели кадра: статичная сцена не «мерцает» при панорамировании.
      const wpp = (2 * zoom) / cfg.snapPixels;
      for (let ax = 0; ax < 2; ax++) {
        axis.set(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, 0).applyQuaternion(cam.quaternion);
        const proj = cam.position.dot(axis);
        cam.position.addScaledVector(axis, Math.round(proj / wpp) * wpp - proj);
      }
    }
    cam.updateMatrixWorld(true);
  };

  /** Шаг сглаживания; ближе `eps` к цели — сразу цель (у пиксельного орто `eps` — полупиксель кадра). */
  function stepTo(cur: number, goal: number, k: number, eps = 1e-6): number {
    return Math.abs(goal - cur) < eps ? goal : cur + (goal - cur) * k;
  }

  /** Мир под курсором: метры на пиксель кадра на глубине цели. */
  const worldPerPixel = () => {
    const h = host.size.height > 0 ? host.size.height : 1;
    if (!persp || cfg.fovFor) return (2 * zoom) / h;
    const fov = (cam as THREE.PerspectiveCamera).fov * DEG;
    return (2 * zoom * Math.tan(fov / 2)) / h;
  };

  /** Сдвиг перетаскиванием: точка земли под курсором едет вместе с ним (цель и текущее значение — сразу). */
  const dragPan = (dx: number, dy: number) => {
    if (!dx && !dy) return;
    userPan();
    const wpp = worldPerPixel();
    // По вертикали экран ложится на землю под углом: пиксель вертикали ≈ wpp / cos(полярного угла).
    const ground = Math.min(1 / Math.max(Math.cos(polar), 1e-3), MAX_GROUND_STRETCH);
    const bx = goalTarget.x;
    const bz = goalTarget.z;
    rig.pan(-dx * wpp, dy * wpp * ground);
    if (flying) return;
    target.x += goalTarget.x - bx;
    target.z += goalTarget.z - bz;
  };

  /** Наклон правой кнопкой: у стола — свободный наклон, у прочих — добавка к углу зума в пределах рига. */
  const dragPitch = (dy: number) => {
    if (!Number.isFinite(dy)) return;
    if (flying) {
      goalFlyPolar = clamp(goalFlyPolar - dy * 0.005, 0, Math.PI);
      return;
    }
    if (cfg.freePolar) {
      const angle = cfg.polarFor(zoomT(goalZoom), goalFreePolar);
      goalFreePolar = manualAngle(clamp(angle, cfg.freePolar.min, cfg.freePolar.max) - dy * 0.005, goalZoom);
      return;
    }
    const [lo, hi] = polarRange(goalFreePolar);
    if (hi - lo < 1e-6) return;
    const base = cfg.polarFor(zoomT(goalZoom), goalFreePolar);
    const next = clamp(goalPitch - dy * PITCH_PER_PX, lo - base, hi - base);
    pitchOffset += next - goalPitch;
    goalPitch = next;
  };

  const rig: RigInternals = {
    kind: cfg.kind,
    camera: cam,
    ...(smooth
      ? {
          resetOrbit() {
            goalZoom = clamp(cfg.zoom.initial, cfg.zoom.min, cfg.zoom.max);
            goalFreePolar = cfg.freePolar?.initial ?? 0;
            goalPitch = 0;
            goalYaw = yaw + Math.atan2(Math.sin(cfg.yaw - yaw), Math.cos(cfg.yaw - yaw));
          },
          transitionFrom(previous: CameraRig) {
            if (reducedMotion() || !(previous.camera instanceof THREE.PerspectiveCamera)) return;
            const old = previous.camera;
            fromPolar = Math.PI / 2 - previous.pitch;
            fromYaw = old.rotation.y - Math.PI;
            fromDistance = old.position.distanceTo(previous.target);
            fromPivot.copy(old.position).addScaledVector(old.getWorldDirection(direction), fromDistance);
            blendTime = blendDuration;
            apply();
          },
        }
      : {}),
    get freeFly() {
      return flying;
    },
    setFreeFly(on) {
      if (!persp || flying === on) return;
      flying = on;
      focusing = false;
      easeIn = 0;
      focusDamping = cfg.damping;
      if (blendTime) yaw = cam.rotation.y - Math.PI;
      blendTime = 0;
      goalYaw = yaw;
      goalZoom = zoom;
      panHeld.delete('Space');
      panHeld.delete('KeyC');
      tilt(0, 0, 0); // Clear velocity when changing pitch reference frames.
      if (on) {
        flyPolar = goalFlyPolar = polar;
        target.copy(eye);
        clampEye(target);
        goalTarget.copy(target);
        returnWeight = 0;
      } else {
        returnEye.copy(eye);
        returnWeight = 1;
        if (cfg.freePolar) freePolar = goalFreePolar = manualAngle(flyPolar, zoom);
        setDirection(flyPolar);
        goalTarget.copy(eye).addScaledVector(direction, zoom);
        elevation = 0;
        clampGoal();
        target.copy(goalTarget);
      }
    },
    shake(intensity, durationSec) {
      shakeTime = 0;
      shakeDuration = durationSec;
      shakePower =
        intensity > 0 && durationSec > 0 && Number.isFinite(intensity + durationSec) && !reducedMotion()
          ? intensity
          : 0;
    },
    get target() {
      return target;
    },
    get yaw() {
      return yaw;
    },
    get pitch() {
      return Math.PI / 2 - polar;
    },
    get goal() {
      return { target: goalTarget, yaw: goalYaw, zoom: goalZoom, pitch: goalPitch };
    },
    get zoomValue() {
      return zoom;
    },
    get polar() {
      return polar;
    },
    update(dt) {
      const d = clamp(dt, 0, 0.1);
      if (rotHeld !== 0 && cfg.rotateStepDeg === undefined) goalYaw -= rotHeld * cfg.rotateSpeedDeg * DEG * d;
      const k = 1 - Math.exp(-cfg.damping * d);
      if (shakePower) {
        shakeTime += d;
        if (shakeTime >= shakeDuration || reducedMotion()) shakePower = 0;
      }
      blendTime = Math.max(0, blendTime - d);
      if (returnWeight) returnWeight = stepTo(returnWeight, 0, 1 - Math.exp(-9 * d));
      if (flying) flyPolar = smooth ? tilt(flyPolar, goalFlyPolar, d) : stepTo(flyPolar, goalFlyPolar, k);
      const epsYaw = snapPx ? 1 / snapPx : 1e-6;
      yaw = smooth ? turn(yaw, goalYaw, d) : stepTo(yaw, goalYaw, k, epsYaw);
      const vertical =
        Number(panHeld.has('KeyR') || panHeld.has('PageUp') || panHeld.has('Space')) -
        Number(panHeld.has('KeyF') || panHeld.has('PageDown') || panHeld.has('KeyC'));
      const boost = panHeld.has('ShiftLeft') || panHeld.has('ShiftRight') ? 2.2 : 1;
      const ir = clamp(panR, -1, 1);
      const iff = clamp(panF, -1, 1);
      if (ir || iff || vertical) {
        userPan();
        const step = (d * boost) / Math.max(1, Math.hypot(ir, iff, vertical));
        if (flying) {
          setDirection(flyPolar);
          yawRight(yaw, right);
          goalTarget.addScaledVector(right, ir * 12 * step).addScaledVector(direction, iff * 12 * step);
          goalTarget.y += vertical * 12 * step;
          clampGoal();
        } else {
          const z = panZoomRange ? clamp(zoom, panZoomRange[0], panZoomRange[1]) : zoom;
          const speed = cfg.panSpeed * z * step;
          elevation = clamp(elevation + vertical * 9 * step, 0, 32);
          rig.pan(ir * speed, iff * speed);
        }
      }
      // Пиксельный орто: полупиксель кадра — зум (край кадра), рыскание (на полуширине кадра), позиция.
      const epsZoom = snapPx ? zoom / snapPx : 1e-6;
      const epsPos = snapPx ? zoom / snapPx : 1e-6;
      zoom = smooth ? dolly(zoom, goalZoom, d) : stepTo(zoom, goalZoom, k, epsZoom);
      if (flying) {
        target.copy(goalTarget);
        apply(k);
        return;
      }
      freePolar = smooth ? tilt(freePolar, goalFreePolar, d) : stepTo(freePolar, goalFreePolar, k);
      pitchOffset = stepTo(pitchOffset, goalPitch, k);
      // Integrate a short linear acceleration ramp for fixed combat cuts. Continuous tracks
      // already have motion of their own and need the full response from frame one.
      let tracking = focusDamping === cfg.damping ? k : 1 - Math.exp(-focusDamping * d);
      if (easeIn > 0) {
        const remaining = Math.max(0, easeIn - d);
        const travel = d - (easeIn * easeIn - remaining * remaining) / (2 * FOCUS_RAMP);
        easeIn = remaining;
        tracking = 1 - Math.exp(-focusDamping * travel);
      }
      if (cfg.freePolar && !focusing) {
        // Sample target terrain at the visible XZ rather than the far end of
        // a pan. One discontinuity (or a brief NaN over a column) must not
        // become a step in the height goal.
        const h = cfg.heightAt?.(target.x, target.z);
        if (h !== undefined && Number.isFinite(h)) floorY = h;
        goalTarget.y = stepTo(goalTarget.y, floorY + elevation, 1 - Math.exp(-9 * d));
      }
      const glide = smooth && !focusing;
      target.set(
        glide ? panX(target.x, goalTarget.x, d) : stepTo(target.x, goalTarget.x, tracking, epsPos),
        // Match the horizontal acceleration ramp on a cut between elevations, but
        // never amplify terrain steps with a fast projectile's tracking damping.
        stepTo(target.y, goalTarget.y, Math.min(k, tracking), epsPos),
        glide ? panZ(target.z, goalTarget.z, d) : stepTo(target.z, goalTarget.z, tracking, epsPos),
      );
      apply(k, d);
    },
    onUserPan(listener) {
      panListeners.add(listener);
      return () => panListeners.delete(listener);
    },
    focus(p, opts) {
      if (flying) return;
      elevation = 0;
      if (!opts?.grounded) floorY = p.y;
      focusing = !opts?.instant;
      easeIn = focusing && opts?.easeIn ? FOCUS_RAMP : 0;
      focusDamping = opts?.damping && Number.isFinite(opts.damping) && opts.damping > 0 ? opts.damping : cfg.damping;
      goalTarget.set(p.x, floorY, p.z);
      clampGoal();
      if (opts?.instant) {
        blendTime = 0;
        returnWeight = 0;
        target.copy(goalTarget);
        apply();
      }
    },
    rotate(deg) {
      goalYaw -= deg * DEG;
    },
    zoom(steps) {
      if (flying) {
        setDirection(flyPolar);
        goalTarget.addScaledVector(direction, 2 * steps);
        clampGoal();
        return;
      }
      goalZoom = clamp(goalZoom / cfg.zoom.step ** steps, cfg.zoom.min, cfg.zoom.max);
    },
    pan(r, f) {
      easeIn = 0;
      focusing = false;
      focusDamping = cfg.damping;
      yawForward(goalYaw, fwd);
      yawRight(goalYaw, right);
      goalTarget.addScaledVector(right, r).addScaledVector(fwd, f);
      clampGoal(true);
    },
    getView() {
      return {
        target: { x: goalTarget.x, y: goalTarget.y, z: goalTarget.z },
        yaw: goalYaw,
        ...(elevation ? { elevation } : {}),
      };
    },
    setView(v: CameraView, opts) {
      easeIn = 0;
      focusing = !opts?.instant;
      focusDamping = cfg.damping;
      rig.setFreeFly(false);
      elevation = v.elevation ?? 0;
      floorY = v.target.y - elevation;
      goalTarget.set(v.target.x, v.target.y, v.target.z);
      clampGoal();
      goalYaw = v.yaw;
      if (opts?.instant) {
        target.copy(goalTarget);
        yaw = goalYaw;
        blendTime = 0;
        returnWeight = 0;
        apply();
      }
    },
    setBounds(b) {
      bounds = b;
      clampGoal();
    },
    activate() {
      host.camera = cam;
      lastAspect = -1;
      apply();
    },
    attach(dom) {
      /** `middle` — вращение средней кнопкой, `right` — правой (после порога), `pan` — Alt + левая. */
      let dragKind: 'middle' | 'right' | 'pan' = 'middle';
      let dragId = -1;
      /** Перетаскивание началось (правая кнопка — после порога `DRAG_THRESHOLD_PX`). */
      let dragLive = false;
      let startX = 0;
      let startY = 0;
      let lastX = 0;
      let lastY = 0;
      let dragAcc = 0;
      /** Подавить системное меню: правая кнопка зажата или только что тащила камеру. */
      let rightHeld = false;
      let blockMenu = false;
      const capture = (id: number) => {
        try {
          dom.setPointerCapture?.(id);
        } catch {
          // Указатель уже отпущен — захват не нужен.
        }
      };
      const begin = (e: PointerEvent, kind: typeof dragKind, live: boolean) => {
        dragKind = kind;
        dragId = e.pointerId;
        dragLive = live;
        dragAcc = 0;
        startX = lastX = e.clientX;
        startY = lastY = e.clientY;
        if (live) capture(e.pointerId);
      };
      const endDrag = () => {
        dragId = -1;
        dragLive = false;
        dragAcc = 0;
        rightHeld = false;
      };
      const dragRotate = (dx: number) => {
        if (cfg.rotateStepDeg === undefined) {
          // Independent rigs smooth both axes at render frequency, not pointer-event frequency.
          const d = dx * ROTATE_PER_PX;
          goalYaw += flying ? -d : d;
          if (!flying && !cfg.freePolar) yaw += d;
        } else {
          // Шаговый риг: перетаскивание на 120 px — один шаг поворота.
          dragAcc += dx;
          while (Math.abs(dragAcc) >= 120) {
            rig.rotate(-Math.sign(dragAcc) * cfg.rotateStepDeg);
            dragAcc -= Math.sign(dragAcc) * 120;
          }
        }
      };
      const touches = new Map<number, { x: number; y: number }>();
      let panStart: { x: number; y: number } | null = null;
      let twist = 0;
      const resetGesture = () => {
        twist = 0;
        // При переходе с двух пальцев на один новый отсчёт — от оставшегося пальца.
        const first = touches.values().next().value;
        panStart = first && touches.size === 1 ? { ...first } : null;
      };
      const moveTouch = (e: PointerEvent) => {
        const p = touches.get(e.pointerId);
        if (!p) return;
        const px = p.x;
        const py = p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        if (touches.size === 1) {
          const dx = p.x - (panStart?.x ?? px);
          const dy = p.y - (panStart?.y ?? py);
          if (panStart && Math.hypot(dx, dy) < TOUCH_PAN_THRESHOLD_PX) return;
          panStart = null;
          dragPan(dx, dy);
          return;
        }
        if (touches.size !== 2) return;
        for (const other of touches.values()) {
          if (other === p) continue;
          const ax = px - other.x;
          const ay = py - other.y;
          const bx = p.x - other.x;
          const by = p.y - other.y;
          const from = Math.hypot(ax, ay);
          const to = Math.hypot(bx, by);
          if (Math.min(from, to) < MIN_PINCH_SPAN) return;
          if (from !== to) {
            if (flying) rig.zoom(Math.log(to / from) / Math.log(cfg.zoom.step));
            else zoom = goalZoom = clamp((goalZoom * from) / to, cfg.zoom.min, cfg.zoom.max);
          }
          // Угол между векторами, без скачка при пересечении ±π.
          const angle = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
          if (cfg.rotateStepDeg === undefined) {
            yaw += angle;
            goalYaw += angle;
          } else {
            twist += angle;
            const step = cfg.rotateStepDeg * DEG;
            // С небольшим гистерезисом, чтобы дрожание у границы не переключало вид туда-обратно.
            if (step > 0 && Math.abs(twist) >= step * 0.55) {
              const delta = Math.round(twist / step) * step;
              goalYaw += delta;
              twist -= delta;
            }
          }
        }
      };
      const onDown = (e: PointerEvent) => {
        if (e.pointerType === 'touch') {
          touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
          resetGesture();
          capture(e.pointerId);
          return;
        }
        if (e.button === 1) {
          e.preventDefault();
          begin(e, 'middle', true);
        } else if (e.button === 0 && e.altKey) {
          // Alt + левая — сдвиг камеры, а не клик по миру: дальше по DOM не пускаем.
          e.preventDefault();
          e.stopPropagation();
          begin(e, 'pan', true);
        } else if (e.button === 2) {
          // Короткий правый клик остаётся хосту: без preventDefault/stopPropagation, перетаскивание — после порога.
          blockMenu = false;
          rightHeld = true;
          begin(e, 'right', false);
        }
      };
      const onMove = (e: PointerEvent) => {
        if (e.pointerType === 'touch') return moveTouch(e);
        if (e.pointerId !== dragId) return;
        if (!dragLive) {
          if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD_PX) return;
          dragLive = true;
          blockMenu = true;
          capture(e.pointerId);
        }
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (dragKind === 'pan' || (dragKind === 'right' && e.shiftKey)) {
          dragPan(dx, dy);
          return;
        }
        dragRotate(dx);
        if (dragKind === 'right' || cfg.freePolar || flying) dragPitch(dy);
      };
      const onUp = (e: PointerEvent) => {
        if (touches.delete(e.pointerId)) {
          resetGesture();
          return; // Браузер снимает захват после pointerup/pointercancel.
        }
        if (e.pointerId !== dragId) return;
        endDrag();
        if (dom.hasPointerCapture?.(e.pointerId)) dom.releasePointerCapture(e.pointerId);
      };
      const onMenu = (e: Event) => {
        // macOS шлёт contextmenu при нажатии, Windows — после отпускания: гасим в обоих случаях.
        if (rightHeld || blockMenu || touches.size || (e as PointerEvent).pointerType === 'touch') e.preventDefault();
        if (!rightHeld) blockMenu = false;
      };
      const cursorOrigin = new THREE.Vector3(),
        cursorDir = new THREE.Vector3();
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
        const dx = (e.deltaX || 0) * unit;
        const dy = (e.deltaY || 0) * unit;
        // Pinch на тачпаде macOS приходит как Ctrl + колесо — только зум.
        if (e.ctrlKey) {
          rig.zoom(-dy / 25);
          return;
        }
        // Явный горизонтальный свайп — только вращение; иначе (в т.ч. вертикальная прокрутка двумя пальцами с
        // паразитным deltaX) — только зум.
        if (Math.abs(dx) > Math.abs(dy) * WHEEL_SWIPE_RATIO && Math.abs(dx) > WHEEL_SWIPE_MIN) {
          if (cfg.rotateStepDeg === undefined) goalYaw += dx * 0.004;
          return;
        }
        if (!dy) return;
        const before = goalZoom;
        rig.zoom(-dy / 100);
        const map = cfg.cursorMap;
        if (
          !map ||
          flying ||
          blendTime ||
          goalZoom >= before ||
          reducedMotion() ||
          !Number.isFinite(e.clientX + e.clientY)
        )
          return;
        const rect = dom.getBoundingClientRect?.();
        if (!rect?.width || !rect.height) return;
        const x = e.clientX - rect.left,
          y = e.clientY - rect.top;
        if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
        screenToRay(cam, rect, x, y, cursorOrigin, cursorDir);
        // Horizon rays and non-walkable silhouettes should never drag the party away.
        if (cursorDir.y >= -0.12) return;
        const hit = raycastHeightfield(map, cursorOrigin, cursorDir, zoom * 1.8);
        if (hit?.face !== 'top' || !map.walkable[hit.cell]) return;
        const dxWorld = hit.point.x - goalTarget.x,
          dzWorld = hit.point.z - goalTarget.z;
        const radius = Math.hypot(dxWorld, dzWorld);
        const bias = Math.min(0.35 * (1 - goalZoom / before), (0.18 * (before - goalZoom)) / Math.max(1, radius));
        // Fade to zero in the shoulder shot, where the centre ray no longer hits the hero's feet.
        const pull = bias * THREE.MathUtils.smoothstep(zoom, 5, 14);
        if (!pull) return;
        goalTarget.x += dxWorld * pull;
        goalTarget.z += dzWorld * pull;
        clampGoal();
      };
      const onAux = (e: MouseEvent) => {
        if (e.button === 1) e.preventDefault();
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.repeat || ignoreCameraKey(e)) return;
        if (e.code === 'KeyQ' || e.code === 'KeyE') {
          const sign = e.code === 'KeyE' ? 1 : -1;
          if (cfg.rotateStepDeg !== undefined) {
            rig.rotate(sign * cfg.rotateStepDeg);
          } else rotHeld = sign;
          return;
        }
        if (
          e.code === 'ShiftLeft' ||
          e.code === 'ShiftRight' ||
          e.code === 'KeyR' ||
          e.code === 'KeyF' ||
          e.code === 'PageUp' ||
          e.code === 'PageDown'
        ) {
          panHeld.add(e.code);
          if (e.code.startsWith('Page')) e.preventDefault();
        } else holdPan(e.code, true);
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'KeyQ' || e.code === 'KeyE') rotHeld = 0;
        if (PAN_KEYS[e.code]) holdPan(e.code, false);
        else panHeld.delete(e.code);
      };
      const onBlur = () => {
        rotHeld = 0;
        panHeld.clear();
        panR = 0;
        panF = 0;
        endDrag();
        for (const id of touches.keys()) {
          if (dom.hasPointerCapture?.(id)) dom.releasePointerCapture(id);
        }
        touches.clear();
        blockMenu = false;
      };
      // Claim Space/C only in flight, before the window's end-turn and character shortcuts.
      const flightKey = (e: KeyboardEvent) => {
        if (!flying || (e.code !== 'Space' && e.code !== 'KeyC') || ignoreCameraKey(e)) return;
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag && tag !== 'BODY' && tag !== 'CANVAS') return;
        e.preventDefault();
        if (!e.repeat) panHeld.add(e.code);
      };
      const win = dom.ownerDocument?.defaultView;
      const keys = typeof dom.ownerDocument?.addEventListener === 'function' ? dom.ownerDocument : win;
      keys?.addEventListener('keydown', flightKey as EventListener);
      dom.addEventListener('pointerdown', onDown);
      dom.addEventListener('pointermove', onMove);
      dom.addEventListener('pointerup', onUp);
      dom.addEventListener('pointercancel', onUp);
      dom.addEventListener('lostpointercapture', onUp);
      dom.addEventListener('wheel', onWheel, { passive: false });
      dom.addEventListener('auxclick', onAux);
      dom.addEventListener('contextmenu', onMenu);
      win?.addEventListener('keydown', onKeyDown);
      win?.addEventListener('keyup', onKeyUp);
      win?.addEventListener('blur', onBlur);
      return () => {
        dom.removeEventListener('pointerdown', onDown);
        dom.removeEventListener('pointermove', onMove);
        dom.removeEventListener('pointerup', onUp);
        dom.removeEventListener('pointercancel', onUp);
        dom.removeEventListener('lostpointercapture', onUp);
        dom.removeEventListener('wheel', onWheel);
        dom.removeEventListener('auxclick', onAux);
        dom.removeEventListener('contextmenu', onMenu);
        keys?.removeEventListener('keydown', flightKey as EventListener);
        win?.removeEventListener('keydown', onKeyDown);
        win?.removeEventListener('keyup', onKeyUp);
        win?.removeEventListener('blur', onBlur);
        onBlur();
      };
    },
    dispose() {
      panListeners.clear();
      unsubscribe();
    },
  };

  const unsubscribe = host.onResize(() => {
    if (host.camera === cam) apply();
    else lastAspect = -1;
  });
  clampGoal();
  target.copy(goalTarget);
  apply();
  return rig;
}
