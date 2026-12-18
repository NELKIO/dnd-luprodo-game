/**
 * Общая основа камер: цель на земле + рыскание + зум (дистанция или полувысота орто-кадра) + полярный угол от
 * вертикали. Все переходы — экспоненциальное сглаживание `1 − e^(−k·dt)` (не зависит от частоты кадров).
 *
 * Ввод (`attach`): средняя кнопка — вращение (и наклон у стола), колесо — зум, горизонтальная прокрутка тачпада —
 * вращение, Q/E — вращение, WASD/стрелки — сдвиг. Клавиши слушает окно; поля ввода и сочетания с Ctrl/⌘/Alt
 * игнорируются. Игровые горячие клавиши (контракты §5.2) этих кнопок не используют.
 *
 * С `terrainAt` перспективная камера не уходит в рельеф: если стрела (отрезок цель → камера) задевает рельеф
 * (галерея за спиной, колонна, стена, подъём лестницы), камера поднимается — полярный угол уменьшается ровно
 * настолько, чтобы стрела шла над поверхностью с зазором `BOOM_CLEARANCE`; дистанция сохраняется, цель остаётся
 * в прямой видимости. Подъём — сразу, возврат — плавно. Последняя страховка — высота камеры не ниже рельефа под
 * ней. Орто-риги стоят в `orthoDistance` (80 м) над сценой — им это не нужно.
 */
import type { CompiledMap, Vec3 } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import type { CameraBounds, CameraRig, CameraView, RigCamera, RigKind, ViewHost } from '../types';

const DEG = Math.PI / 180;
/** Полярный угол держится вдали от вертикали, чтобы `lookAt` с `up = +Y` не вырождался. */
const MIN_POLAR = 0.02;
const MAX_POLAR = Math.PI / 2 - 0.02;
/** Стрела над рельефом: проверка по горизонтали с этого расстояния от цели, шагом; зазор над препятствием, м. */
const BOOM_START = 0.4;
const BOOM_STEP = 0.2;
export const BOOM_CLEARANCE = 0.3;

export interface RigConfig {
  kind: RigKind;
  camera: RigCamera;
  /** Зум: для перспективы — дистанция до цели, для орто — полувысота кадра, м. `step` — множитель на шаг колеса. */
  zoom: { min: number; max: number; initial: number; step: number };
  /** Полярный угол (рад от вертикали) по доле зума `t` (0 — ближе всего) и свободному наклону (стол). */
  polarFor(t: number, freePolar: number): number;
  /** Свободный наклон (рад от вертикали), меняется вертикальным перетаскиванием средней кнопкой. */
  freePolar?: { min: number; max: number; initial: number };
  yaw: number;
  /** Q/E и `rotate` шагами (с анимацией) вместо непрерывного вращения. */
  rotateStepDeg?: number;
  /** Скорость непрерывного вращения Q/E, град/с. */
  rotateSpeedDeg: number;
  /** Скорость сдвига WASD: доля текущего зума в секунду. */
  panSpeed: number;
  damping: number;
  /** Дистанция орто-камеры от цели (камера отодвинута, чтобы не резать сцену ближней плоскостью). */
  orthoDistance?: number;
  /** Орто: снап позиции камеры к сетке пикселей при этой высоте кадра рендера в пикселях (пиксельный стиль). */
  snapPixels?: number;
  /** Высота цели над землёй; `NaN` — оставить текущую. */
  heightAt?: (x: number, z: number) => number;
  /**
   * Высота рельефа с верхом стен и колонн (обычно `groundHeightAt`): перспективная камера поднимается над
   * рельефом на пути стрелы; `NaN` — без ограничения. Без опции камера рельеф не учитывает.
   */
  terrainAt?: (x: number, z: number) => number;
  bounds?: CameraBounds | null;
  target?: Vec3;
}

export interface RigInternals extends CameraRig {
  /** Целевые значения (после ввода, до сглаживания) — для тестов и отладки. */
  readonly goal: { readonly target: Readonly<THREE.Vector3>; readonly yaw: number; readonly zoom: number };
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
 * стены; иначе `NaN`), `terrainAt` — поверхность с верхом стен (камера над рельефом).
 */
export function mapHeightSamplers(map: CompiledMap): {
  heightAt: (x: number, z: number) => number;
  terrainAt: (x: number, z: number) => number;
} {
  const cell = map.def.cell;
  return {
    heightAt: (x, z) => {
      const c = Math.floor(x / cell);
      const r = Math.floor(z / cell);
      if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return Number.NaN;
      return map.walkable[r * map.cols + c] === 1 ? groundHeightAt(map, x, z) : Number.NaN;
    },
    terrainAt: (x, z) => groundHeightAt(map, x, z),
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

function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

/** Направление взгляда по горизонтали для рыскания (как `facing`: 0 → +Z, π/2 → +X). */
export function yawForward(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.sin(yaw), 0, Math.cos(yaw));
}

/** «Вправо по экрану» в плоскости земли для рыскания: `forward × up`. */
export function yawRight(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.cos(yaw), 0, Math.sin(yaw));
}

export function createRig(host: ViewHost, cfg: RigConfig): RigInternals {
  const cam = cfg.camera;
  const persp = (cam as THREE.PerspectiveCamera).isPerspectiveCamera === true;
  const target = new THREE.Vector3(cfg.target?.x ?? 0, cfg.target?.y ?? 0, cfg.target?.z ?? 0);
  const goalTarget = target.clone();
  let yaw = cfg.yaw;
  let goalYaw = cfg.yaw;
  let zoom = clamp(cfg.zoom.initial, cfg.zoom.min, cfg.zoom.max);
  let goalZoom = zoom;
  let freePolar = cfg.freePolar?.initial ?? 0;
  let goalFreePolar = freePolar;
  let polar = 0;
  let bounds: CameraBounds | null = cfg.bounds ?? null;
  const orthoDistance = cfg.orthoDistance ?? 80;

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
  let lastAspect = -1;
  let lastHalfH = -1;
  /** Предел полярного угла от рельефа после сглаживания (перспектива); < 0 — ещё не считали. */
  let polarCap = -1;

  const clampGoal = () => {
    if (bounds) {
      goalTarget.x = clamp(goalTarget.x, bounds.minX, bounds.maxX);
      goalTarget.z = clamp(goalTarget.z, bounds.minZ, bounds.maxZ);
    }
    if (cfg.heightAt) {
      const h = cfg.heightAt(goalTarget.x, goalTarget.z);
      if (Number.isFinite(h)) goalTarget.y = h;
    }
  };

  const updateProjection = () => {
    const aspect = host.size.width > 0 && host.size.height > 0 ? host.size.width / host.size.height : 1;
    if (persp) {
      const pc = cam as THREE.PerspectiveCamera;
      if (aspect !== lastAspect) {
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
  const boomCap = (dist: number, polar0: number): number => {
    const terrain = cfg.terrainAt;
    if (!terrain) return MAX_POLAR;
    let cap = MAX_POLAR;
    const reach = dist * Math.sin(polar0);
    for (let d = BOOM_START; d <= reach; d += BOOM_STEP) {
      const h = terrain(target.x - fwd.x * d, target.z - fwd.z * d);
      if (!Number.isFinite(h)) continue;
      // Только то, что выше цели; зазор набирается за первые 2 м (у ног стрела неизбежно низко). Высота образца
      // считается и на шаг ближе к цели — край препятствия между образцами не срезается.
      const rise = h - target.y;
      if (rise > 0) {
        const near = Math.max(d - BOOM_STEP, BOOM_STEP / 2);
        cap = Math.min(cap, Math.atan2(near, rise + BOOM_CLEARANCE * Math.min(1, near / 2)));
      }
    }
    return cap;
  };

  /** `k` — доля сглаживания кадра (1 — мгновенно). */
  const apply = (k = 1) => {
    updateProjection();
    const t = cfg.zoom.max > cfg.zoom.min ? (zoom - cfg.zoom.min) / (cfg.zoom.max - cfg.zoom.min) : 0;
    polar = clamp(cfg.polarFor(clamp(t, 0, 1), freePolar), MIN_POLAR, MAX_POLAR);
    yawForward(yaw, fwd);
    const dist = persp ? zoom : orthoDistance;
    if (persp && cfg.terrainAt) {
      // Подъём над препятствием — сразу, возврат к углу зума — плавно.
      const want = boomCap(dist, polar);
      polarCap = k >= 1 || polarCap < 0 || want <= polarCap ? want : polarCap + (want - polarCap) * k;
      polar = clamp(Math.min(polar, polarCap), MIN_POLAR, MAX_POLAR);
    }
    const sp = Math.sin(polar);
    const cp = Math.cos(polar);
    const h = dist * sp;
    cam.position.set(target.x - fwd.x * h, target.y + dist * cp, target.z - fwd.z * h);
    if (persp && cfg.terrainAt) {
      const g = cfg.terrainAt(cam.position.x, cam.position.z);
      if (Number.isFinite(g) && cam.position.y < g + BOOM_CLEARANCE) cam.position.y = g + BOOM_CLEARANCE;
    }
    cam.up.set(0, 1, 0);
    cam.lookAt(target);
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

  const stepTo = (cur: number, goal: number, k: number) =>
    Math.abs(goal - cur) < 1e-6 ? goal : cur + (goal - cur) * k;

  const rig: RigInternals = {
    kind: cfg.kind,
    camera: cam,
    get target() {
      return target;
    },
    get yaw() {
      return yaw;
    },
    get goal() {
      return { target: goalTarget, yaw: goalYaw, zoom: goalZoom };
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
      if (panR || panF) {
        const speed = cfg.panSpeed * zoom * d;
        rig.pan(clamp(panR, -1, 1) * speed, clamp(panF, -1, 1) * speed);
      }
      const k = 1 - Math.exp(-cfg.damping * d);
      yaw = stepTo(yaw, goalYaw, k);
      zoom = stepTo(zoom, goalZoom, k);
      freePolar = stepTo(freePolar, goalFreePolar, k);
      target.set(
        stepTo(target.x, goalTarget.x, k),
        stepTo(target.y, goalTarget.y, k),
        stepTo(target.z, goalTarget.z, k),
      );
      apply(k);
    },
    focus(p, opts) {
      goalTarget.set(p.x, p.y, p.z);
      clampGoal();
      if (opts?.instant) {
        target.copy(goalTarget);
        apply();
      }
    },
    rotate(deg) {
      goalYaw -= deg * DEG;
    },
    zoom(steps) {
      goalZoom = clamp(goalZoom / cfg.zoom.step ** steps, cfg.zoom.min, cfg.zoom.max);
    },
    pan(r, f) {
      yawForward(goalYaw, fwd);
      yawRight(goalYaw, right);
      goalTarget.addScaledVector(right, r).addScaledVector(fwd, f);
      clampGoal();
    },
    getView() {
      return { target: { x: goalTarget.x, y: goalTarget.y, z: goalTarget.z }, yaw: goalYaw };
    },
    setView(v: CameraView, opts) {
      goalTarget.set(v.target.x, v.target.y, v.target.z);
      clampGoal();
      goalYaw = v.yaw;
      if (opts?.instant) {
        target.copy(goalTarget);
        yaw = goalYaw;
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
      let dragId = -1;
      let lastX = 0;
      let lastY = 0;
      const onDown = (e: PointerEvent) => {
        if (e.button !== 1) return;
        e.preventDefault();
        dragId = e.pointerId;
        lastX = e.clientX;
        lastY = e.clientY;
        dom.setPointerCapture?.(e.pointerId);
      };
      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== dragId) return;
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (cfg.rotateStepDeg === undefined) {
          // Сдвигаем и цель, и текущее значение: перетаскивание отзывчиво, а недоигранный поворот Q/E сохраняется.
          const d = dx * 0.008;
          goalYaw += d;
          yaw += d;
        } else {
          // Шаговый риг: перетаскивание на 120 px — один шаг поворота.
          dragAcc += dx;
          while (Math.abs(dragAcc) >= 120) {
            rig.rotate(-Math.sign(dragAcc) * cfg.rotateStepDeg);
            dragAcc -= Math.sign(dragAcc) * 120;
          }
        }
        if (cfg.freePolar) goalFreePolar = clamp(goalFreePolar - dy * 0.005, cfg.freePolar.min, cfg.freePolar.max);
      };
      let dragAcc = 0;
      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== dragId) return;
        dragId = -1;
        dragAcc = 0;
        if (dom.hasPointerCapture?.(e.pointerId)) dom.releasePointerCapture(e.pointerId);
      };
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
        const dy = e.deltaY * unit;
        rig.zoom(e.ctrlKey ? -dy / 25 : -dy / 100);
        if (e.deltaX && cfg.rotateStepDeg === undefined) goalYaw += e.deltaX * unit * 0.004;
      };
      const onAux = (e: MouseEvent) => {
        if (e.button === 1) e.preventDefault();
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (isEditable(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.code === 'KeyQ' || e.code === 'KeyE') {
          const sign = e.code === 'KeyE' ? 1 : -1;
          if (cfg.rotateStepDeg !== undefined) {
            if (!e.repeat) rig.rotate(sign * cfg.rotateStepDeg);
          } else rotHeld = sign;
          return;
        }
        holdPan(e.code, true);
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'KeyQ' || e.code === 'KeyE') rotHeld = 0;
        holdPan(e.code, false);
      };
      const onBlur = () => {
        rotHeld = 0;
        panHeld.clear();
        panR = 0;
        panF = 0;
      };
      const win = dom.ownerDocument?.defaultView;
      dom.addEventListener('pointerdown', onDown);
      dom.addEventListener('pointermove', onMove);
      dom.addEventListener('pointerup', onUp);
      dom.addEventListener('pointercancel', onUp);
      dom.addEventListener('wheel', onWheel, { passive: false });
      dom.addEventListener('auxclick', onAux);
      win?.addEventListener('keydown', onKeyDown);
      win?.addEventListener('keyup', onKeyUp);
      win?.addEventListener('blur', onBlur);
      return () => {
        dom.removeEventListener('pointerdown', onDown);
        dom.removeEventListener('pointermove', onMove);
        dom.removeEventListener('pointerup', onUp);
        dom.removeEventListener('pointercancel', onUp);
        dom.removeEventListener('wheel', onWheel);
        dom.removeEventListener('auxclick', onAux);
        win?.removeEventListener('keydown', onKeyDown);
        win?.removeEventListener('keyup', onKeyUp);
        win?.removeEventListener('blur', onBlur);
        onBlur();
      };
    },
    dispose() {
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
