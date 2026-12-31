/**
 * Типы `@luprodo/render-core` (контракты §7) и общие типы утилит: контекст Three.js, камеры, стиль оверлеев.
 *
 * Координаты — контракты §2: метры, правая система three.js — Y вверх, Z «вглубь карты», X — горизонталь карты;
 * при взгляде вдоль +Z ось +X идёт **влево** по экрану. `facing` — радианы вокруг Y, 0 = +Z.
 * Экранные координаты (`pick`, `worldToScreen`) — CSS-пиксели относительно левого верхнего угла контейнера рендера.
 */
import type { GameSession, OverlayState as InputOverlay, PickResult, PresentationSink } from '@luprodo/game';
import type { EntityId, GameState, LocKey, PropId, Vec3 } from '@luprodo/rules';
import type * as THREE from 'three';

// ─── Контракты §7 ────────────────────────────────────────────────────────────

export interface BellZone {
  center: Vec3;
  radius: number;
  controller: 'alpha' | 'beta' | 'contested' | 'empty' | 'hidden';
}
export interface ChalkMark {
  id: string;
  kind: 'move' | 'push' | 'danger' | 'ack';
  from?: Vec3;
  to: Vec3;
  authorInitial: string;
  acked?: boolean;
}
/** Also accept GameHost's local previews (no id yet) and its go/unknown UI labels. */
export interface OverlayState extends Omit<InputOverlay, 'bellZone' | 'chalkMarks'> {
  bellZone?: BellZone | InputOverlay['bellZone'];
  chalkMarks?: readonly (ChalkMark | NonNullable<InputOverlay['chalkMarks']>[number])[];
  forkGhostPath?: Vec3[];
}

export type SkinId = 's4-pixel-3d';

/** Раскладка UI (контракты §8). Тот же союз строк, что у `@luprodo/ui` (render-core не зависит от ui). */
export type UiLayoutId = 'bg3' | 'diablo' | 'webtoon' | 'pixel' | 'tabletop';

export interface RendererContext {
  /** Host lifetime: abort in-flight initialization before the session is disposed. */
  signal?: AbortSignal;
  container: HTMLElement;
  session: GameSession;
  assetsBase: string;
  quality: 'low' | 'high';
}

export type CameraMode = 'free' | 'tactical';

/** Камера рендера (контракты §7). `zoom(d)`: `d` — шаги колеса, `d > 0` — ближе. `rotate(deg)` — поворот по рысканию. */
export interface RendererCamera {
  focus(t: { entity?: EntityId; point?: Vec3 }, opts?: { instant?: boolean }): void;
  setMode(m: CameraMode): void;
  rotate(deg: number): void;
  zoom(d: number): void;
}

/** Рендер скина. `present` — из `PresentationSink` (`@luprodo/game`): Promise «анимация закончена». */
export interface Renderer extends PresentationSink {
  /** Загрузка ассетов, построение сцены по `CompiledMap`. */
  init(): Promise<void>;
  /** Полная пересинхронизация (смена стиля, загрузка). */
  sync(state: GameState): void;
  setOverlay(o: OverlayState): void;
  /** `x, y` — CSS-пиксели относительно контейнера. */
  pick(x: number, y: number): PickResult;
  /** Coalesce the latest CSS pointer into the renderer's own frame, after camera motion. */
  queueHover?(x: number, y: number): void;
  cancelHover?(): void;
  worldToScreen(p: Vec3): ScreenPoint;
  /** Synchronize world-space HUD anchors after rendering with this frame's camera and live poses. */
  onRenderedFrame?(listener: () => void): () => void;
  camera: RendererCamera;
  /** Множитель скорости анимаций ходов ИИ (`1 | 1.5 | 2`). */
  setNpcSpeed?(mult: 1 | 1.5 | 2): void;
  resize(w: number, h: number): void;
  dispose(): void;
}

/**
 * Модуль скина. `TUi` — тип оверрайдов UI (`UiOverrides` из `@luprodo/ui`): render-core от ui не зависит
 * (контракты §1), поэтому скин пишет `SkinModule<UiOverrides>`.
 */
export interface SkinModule<TUi = Record<string, unknown>> {
  id: SkinId;
  title: LocKey;
  theme: {
    cssUrl: string;
    layout: UiLayoutId;
    fonts?: string[];
    portraitStyle?: 'painted' | 'manhwa';
    dialogueMode?: 'classic' | 'illustrated';
  };
  ui?: Partial<TUi>;
  createRenderer(ctx: RendererContext): Renderer;
}

// ─── Экран ───────────────────────────────────────────────────────────────────

/** Точка на экране: CSS-пиксели от левого верхнего угла; `visible` — внутри кадра и перед камерой. */
export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

/** Размер области рендера в CSS-пикселях и итоговый DPR. */
export interface ViewSize {
  width: number;
  height: number;
  pixelRatio: number;
}

export type RigCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

/** Минимум, который нужен камерам, пикингу и `worldToScreen` (тесты подставляют заглушку без WebGL). */
export interface ViewHost {
  /** Активная камера: её ставит `CameraRig.activate()`. */
  camera: RigCamera;
  readonly size: ViewSize;
  onResize(fn: (size: ViewSize) => void): () => void;
}

/**
 * DPR рендера, заданный скином: число или функция от CSS-размера области и DPR устройства (например, целочисленный
 * апскейл пиксельного стиля: `(w, h, dpr) => dpr / Math.max(1, Math.round((h * dpr) / 320))`).
 */
export type PixelRatioSource = number | ((width: number, height: number, devicePixelRatio: number) => number);

/** Контекст Three.js (`createThreeContext`): рендерер, сцена, активная камера, ресайз и освобождение. */
export interface ThreeCtx extends ViewHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  /** Без аргументов — по размеру контейнера. */
  resize(width?: number, height?: number): void;
  /** `renderer.render(scene, camera)`; скин с композером постобработки рисует сам. */
  render(): void;
  /**
   * Переопределить DPR рендера (адаптивное разрешение, фиксированная внутренняя высота) и сразу применить;
   * `null` — вернуть DPR по опциям контекста. Есть у `createThreeContext`; у самодельных контекстов — необязательно.
   */
  setPixelRatio?(ratio: PixelRatioSource | null): void;
  readonly disposed: boolean;
  /** Останавливает наблюдение за размером, освобождает геометрии, материалы, текстуры сцены и WebGL-контекст. */
  dispose(): void;
}

// ─── Камеры ──────────────────────────────────────────────────────────────────

export type RigKind = 'orbit' | 'tactical' | 'isoFixed' | 'tabletop';

/** Положение камеры, которое переносится между ригами (свободная ↔ тактическая). */
export interface CameraView {
  target: Vec3;
  /** Рыскание: направление взгляда по горизонтали, как `facing` (0 = взгляд на +Z). */
  yaw: number;
  /** Manual height above the sampled floor. */
  elevation?: number;
}

/** Прямоугольник, в котором держится точка фокуса камеры. */
export interface CameraBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CameraRig {
  readonly kind: RigKind;
  readonly freeFly: boolean;
  setFreeFly(on: boolean): void;
  /** Cinematic rigs can blend from the outgoing view and recall their default framing. */
  transitionFrom?(previous: CameraRig): void;
  resetOrbit?(): void;
  /** Transient screen-plane displacement in metres. Zero cancels the impulse. */
  shake(intensity: number, durationSec: number): void;
  readonly camera: RigCamera;
  /** Цель (точка фокуса) после сглаживания. Не изменять снаружи — только `focus`/`pan`. */
  readonly target: Readonly<THREE.Vector3>;
  /** Текущее рыскание после сглаживания, рад. */
  readonly yaw: number;
  /** Текущий угол наклона взгляда камеры вниз от горизонтали (`π/2 − polar`), рад. */
  readonly pitch: number;
  /** Сглаживание, ввод с клавиатуры, обновление матриц камеры. Раз в кадр. */
  update(dt: number): void;
  /** grounded: only use XZ; sample the floor after clamping, retaining the last height over obstacles. */
  focus(p: Vec3, opts?: { instant?: boolean; grounded?: boolean; damping?: number; easeIn?: boolean }): void;
  /** Physical pan input only, not programmatic pan, orbit or zoom. Returns an unsubscribe function. */
  onUserPan?(listener: () => void): () => void;
  /** Поворот по рысканию на `deg` градусов (плавно). Положительный — взгляд поворачивается вправо по экрану (E). */
  rotate(deg: number): void;
  /** `steps > 0` — ближе. */
  zoom(steps: number): void;
  /**
   * Сдвиг цели в плоскости земли относительно взгляда: `right` — вправо по экрану, `forward` — вглубь, м.
   * Высота цели при сдвиге меняется только с `heightAt` в опциях рига (без него цель остаётся на прежней высоте:
   * уйдя с галереи во двор, камера «висит» на 3 м) — B4 передаёт `mapHeightSamplers(map).heightAt`.
   */
  pan(right: number, forward: number): void;
  getView(): CameraView;
  setView(v: CameraView, opts?: { instant?: boolean }): void;
  setBounds(b: CameraBounds | null): void;
  /** Сделать камеру рига активной в `ViewHost` и подогнать проекцию под размер. */
  activate(): void;
  /** Мышь, колесо и касания — на `dom`, клавиатура — на окно. Возвращает отписку. */
  attach(dom: HTMLElement): () => void;
  dispose(): void;
}

// ─── Оверлеи ─────────────────────────────────────────────────────────────────

export type OverlayColor = THREE.ColorRepresentation;
/** Смешивание слоёв оверлея: обычное, аддитивное (свечение) или умножение (чернила, мел на тёмном не подходит). */
export type OverlayBlending = 'normal' | 'additive' | 'multiply';
/** Глиф значка от скина: готовая текстура (владеет скин) или URL картинки (загружает и освобождает слой). */
export type OverlayGlyph = THREE.Texture | string;
export type HighlightKind = OverlayState['highlights'][number]['kind'];
/** Подсветки рисуются по виду из `OverlayState.highlights` плюс выделение и наведение. */
export type RingKind = HighlightKind | 'selected';
export type MarkerKind = OverlayState['markers'][number]['kind'];
/** Значки, которых нет в `OverlayState.markers`: точки атак по возможности, конец доступного пути, укрытие, высота. */
export type HintMarkerKind = 'oaWarn' | 'reachEnd' | 'coverHalf' | 'coverThreeQuarters' | 'coverFull' | 'highGround';

/**
 * Параметры вида оверлеев, которые задаёт скин. Все длины — в метрах мира.
 * Пресеты для пяти стилей — `OVERLAY_STYLES` (`overlay/style.ts`).
 */
export interface OverlayStyle {
  /** `true` — декали проверяют глубину (прячутся за стенами и юнитами); `false` — рисуются поверх всего. */
  depthTest: boolean;
  /** Смешивание всех слоёв оверлея (по умолчанию `normal`). */
  blending: OverlayBlending;
  /** Подъём над поверхностью против z-fighting. */
  lift: number;
  /** Сетка снапа в мире для пиксельного стиля (например 1/8 м); 0 — выкл. */
  pixelSnap: number;
  /** Ширина сглаживания краёв; 0 — жёсткие края. */
  softness: number;
  /** Общий множитель прозрачности. */
  opacity: number;
  /** Мягкое свечение вокруг линий и краёв: сила 0..1 и ширина. */
  glow: { strength: number; width: number };
  path: {
    reachable: OverlayColor;
    unreachable: OverlayColor;
    width: number;
    /** Пунктир недостижимой части `[штрих, пробел]`; `null` — сплошная. */
    dash: [number, number] | null;
    /** Засечки «оставшегося движения» по достижимой части через каждые `tickSpacing` м (1,5 м = 5 фт); 0 — нет. */
    tickSpacing: number;
    tickColor: OverlayColor;
    /** Бегущий пунктир, м/с; 0 — без анимации. */
    flow: number;
    /** Полутолщина засечки вдоль пути, м (0,045). */
    tickHalfWidth: number;
    /** Дополнительный подъём ленты над `lift`, м (0,006) — поверх колец и AoE. */
    offset: number;
  };
  aoe: {
    fill: OverlayColor;
    fillOpacity: number;
    edge: OverlayColor;
    edgeWidth: number;
    invalid: OverlayColor;
    /** Пульсация заливки, Гц; 0 — нет. */
    pulse: number;
    /**
     * Узор заливки: `solid` — сплошная; `hatch` — штриховка (шаг `scale` м, угол `angle`°); `halftone` — растр точек
     * (шаг `scale` м, поворот сетки `angle`°; точки крупнее к центру области).
     */
    pattern: { kind: 'solid' | 'hatch' | 'halftone'; scale: number; angle: number };
  };
  rings: {
    move: OverlayColor;
    action: OverlayColor;
    width: number;
    dash: [number, number] | null;
    /** Лёгкая заливка круга движения. */
    moveFillOpacity: number;
  };
  highlight: {
    colors: Record<RingKind, OverlayColor>;
    /** `ring` — кольца на земле; `outline` — только контуры мешей скина (`onOutline`); `both`. */
    mode: 'ring' | 'outline' | 'both';
    width: number;
    /** Зазор кольца от радиуса существа. */
    gap: number;
    /** Скорость пульса наведённого: яркость ∝ sin(π·t·hoverPulse); 0 — без пульса. */
    hoverPulse: number;
    /** Амплитуда пульса наведённого (яркость 1 − a … 1), 0,22. */
    hoverPulseAmplitude: number;
    /** Подъём колец над `lift`, м (0,012). */
    offset: number;
  };
  markers: {
    colors: Record<MarkerKind | HintMarkerKind, OverlayColor>;
    /** Размер значков на земле. */
    size: number;
    /** Размер значков над целью (укрытие, высота). */
    iconSize: number;
    /** Высота значков над точкой. */
    iconHeight: number;
    /** Подъём значков на земле над `lift`, м (0,02). */
    offset: number;
    /** Свои глифы скина по видам значков вместо процедурных (рисуются как есть, без цвета вида). */
    glyphs: Partial<Record<MarkerKind | HintMarkerKind, OverlayGlyph>>;
  };
}

/** Где стоит существо сейчас (обычно `session.live.get(id)?.pos`) и его радиус для кольца подсветки. */
export type EntityResolver = (id: EntityId) => { pos: Vec3; radius?: number } | undefined;

/** Что подсветить контуром меша (скин сопоставляет id с мешами и рисует контур своим способом). */
export interface OutlineItem {
  entity?: EntityId;
  prop?: PropId;
  kind: RingKind;
  color: THREE.Color;
  hovered: boolean;
}

/**
 * Подсказки, которых нет в `OverlayState`, но которые даёт `session.vm.hoverInfo()`:
 * точная длина доступной части пути, укрытие цели и высота.
 */
export interface OverlayHints {
  /** Сколько метров пути доступно (по `HoverInfoVM.path`); иначе — до точки `reachableUpTo`. */
  reachLength?: number;
  cover?: { at: Vec3; level: 'half' | 'threeQuarters' | 'full' };
  highGround?: { at: Vec3 };
}

export interface OverlayLayerOptions {
  resolveEntity?: EntityResolver;
  /** Вызывается при смене подсветок; скин рисует контуры мешей (например `OutlineEffect` из postprocessing). */
  onOutline?: (items: readonly OutlineItem[]) => void;
  /** Родитель группы оверлеев; по умолчанию `ctx.scene`. */
  parent?: THREE.Object3D;
}

export interface VisionConeOverlaySpec {
  readonly entityId: string;
  readonly points: readonly Vec3[];
  readonly alert?: boolean;
}

export type ShotPaths = NonNullable<OverlayState['shotAnglePaths']>;

export interface OverlayLayer {
  readonly group: THREE.Group;
  /**
   * Новый оверлей. Ожидается **новый объект** на каждое изменение (как публикует контроллер ввода): тот же объект —
   * без работы. Подсказки прошлого оверлея сбрасываются; новые можно передать вторым аргументом или `setHints`.
   */
  set(o: OverlayState & { readonly visionCones?: readonly VisionConeOverlaySpec[] }, hints?: OverlayHints): void;
  setHints(h: OverlayHints): void;
  moveReticle(point: Vec3): void;
  setStyle(style: OverlayStyle): void;
  /** Анимация и позиции подсветок по живым позициям. Без аллокаций. */
  update(dt: number): void;
  dispose(): void;
}
