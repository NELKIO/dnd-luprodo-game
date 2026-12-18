/**
 * Чернильная обводка S3 — проход рёбер по буферу глубины кадра (эффект postprocessing с `EffectAttribute.DEPTH`).
 *
 * Сетка 3×3 выборок глубины с шагом `w` пикселей → видовые позиции точек:
 * - **рёбра по глубине** — вторая разность видовой глубины по осям и диагоналям, отнесённая к глубине центра
 *   (наклонные плоскости дают ноль, обрыв силуэта — скачок);
 * - **рёбра по нормалям** — нормали четырёх ячеек 2×2 восстанавливаются из позиций, крест Робертса по нормалям
 *   ловит изломы (угол стены и пола, грани ящика).
 *
 * Толщина зависит от расстояния: `w = clamp(width · ref / z, min, max)` в CSS-пикселях (× DPR буфера) — ближние
 * силуэты жирнее, дальние тоньше; вдали линии растворяются (`fade`), чтобы дальний план не зарос штрихом.
 * Нужен только буфер глубины основного прохода — второго рендера сцены нет; инстансы кита и скиннинг персонажей
 * пишут глубину как обычно.
 */
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import * as THREE from 'three';

export interface InkOptions {
  color: THREE.ColorRepresentation;
  /** Толщина на опорной дистанции, CSS-пиксели. */
  width: number;
  /** Опорная дистанция, м. */
  refDistance: number;
  /** Пределы толщины, CSS-пиксели. */
  minWidth: number;
  maxWidth: number;
  /** Порог рёбер по глубине (доля глубины центра). */
  depthThreshold: number;
  /** Порог рёбер по нормалям (1 − cos угла). */
  normalThreshold: number;
  /** Сила внутренних рёбер (по нормалям) относительно силуэтов. */
  creaseStrength: number;
  /** Растворение линий вдали: от и до, м. */
  fadeStart: number;
  fadeEnd: number;
  opacity: number;
}

export const DEFAULT_INK: InkOptions = {
  color: '#1d1426',
  width: 2.2,
  refDistance: 12,
  minWidth: 0.9,
  maxWidth: 3.2,
  depthThreshold: 0.045,
  normalThreshold: 0.3,
  creaseStrength: 0.8,
  fadeStart: 38,
  fadeEnd: 90,
  opacity: 0.94,
};

/** Толщина линии на расстоянии `z` (CSS-пиксели) — та же формула, что в шейдере. */
export function inkWidthAt(o: Pick<InkOptions, 'width' | 'refDistance' | 'minWidth' | 'maxWidth'>, z: number): number {
  return Math.min(o.maxWidth, Math.max(o.minWidth, (o.width * o.refDistance) / Math.max(z, 0.1)));
}

const FRAG = /* glsl */ `
uniform vec3 uInkColor;
uniform vec4 uInkWidth;   // x: width·ref (css px·м), y: min, z: max (css px), w: DPR буфера
uniform vec4 uInkThresh;  // x: глубина, y: нормали, z: сила изломов, w: непрозрачность
uniform vec2 uInkFade;
uniform mat4 uProjInv;

vec3 inkView( const in vec2 uv ) {
  float d = readDepth( uv );
  vec4 p = uProjInv * vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
  return p.xyz / p.w;
}

vec3 inkSafeNorm( const in vec3 v ) {
  float l = length( v );
  return l > 1e-6 ? v / l : vec3( 0.0, 0.0, 1.0 );
}

void mainImage( const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor ) {
  float zc = max( -getViewZ( depth ), 1e-3 );
  float w = clamp( uInkWidth.x / zc, uInkWidth.y, uInkWidth.z ) * uInkWidth.w;
  vec2 o = texelSize * w;
  vec3 p00 = inkView( uv + vec2( -o.x, -o.y ) );
  vec3 p10 = inkView( uv + vec2( 0.0, -o.y ) );
  vec3 p20 = inkView( uv + vec2( o.x, -o.y ) );
  vec3 p01 = inkView( uv + vec2( -o.x, 0.0 ) );
  vec3 p11 = inkView( uv );
  vec3 p21 = inkView( uv + vec2( o.x, 0.0 ) );
  vec3 p02 = inkView( uv + vec2( -o.x, o.y ) );
  vec3 p12 = inkView( uv + vec2( 0.0, o.y ) );
  vec3 p22 = inkView( uv + vec2( o.x, o.y ) );
  // Глубина: вторые разности (плоскость под любым наклоном → 0).
  float zm = -p11.z;
  float dd = max(
    max( abs( p01.z + p21.z - 2.0 * p11.z ), abs( p10.z + p12.z - 2.0 * p11.z ) ),
    max( abs( p00.z + p22.z - 2.0 * p11.z ), abs( p20.z + p02.z - 2.0 * p11.z ) ) * 0.7
  ) / max( zm, 1e-3 );
  float eDepth = smoothstep( uInkThresh.x, uInkThresh.x * 1.6, dd );
  // Нормали четырёх квадрантов 2×2 вокруг центра (все смотрят в +z) и крест Робертса.
  vec3 nA = inkSafeNorm( cross( p11 - p01, p11 - p10 ) );
  vec3 nB = inkSafeNorm( cross( p21 - p11, p11 - p10 ) );
  vec3 nC = inkSafeNorm( cross( p11 - p01, p12 - p11 ) );
  vec3 nD = inkSafeNorm( cross( p21 - p11, p12 - p11 ) );
  float nd = max( 1.0 - dot( nA, nD ), 1.0 - dot( nB, nC ) );
  float eNorm = smoothstep( uInkThresh.y, uInkThresh.y * 1.5, nd ) * uInkThresh.z;
  float e = max( eDepth, eNorm );
  // Небо (дальняя плоскость) — без изломов, только силуэт на его фоне со всех сторон.
  float zNear = min( zm, min( min( -p01.z, -p21.z ), min( -p10.z, -p12.z ) ) );
  e *= 1.0 - smoothstep( uInkFade.x, uInkFade.y, zNear );
  outputColor = vec4( mix( inputColor.rgb, uInkColor, e * uInkThresh.w ), inputColor.a );
}
`;

export class InkEffect extends Effect {
  private cam: THREE.Camera | null = null;
  readonly options: InkOptions;

  constructor(options: Partial<InkOptions> = {}) {
    const o = { ...DEFAULT_INK, ...options };
    const color = new THREE.Color(o.color);
    super('S3InkEffect', FRAG, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, THREE.Uniform>([
        ['uInkColor', new THREE.Uniform(new THREE.Vector3(color.r, color.g, color.b))],
        ['uInkWidth', new THREE.Uniform(new THREE.Vector4(o.width * o.refDistance, o.minWidth, o.maxWidth, 1))],
        [
          'uInkThresh',
          new THREE.Uniform(new THREE.Vector4(o.depthThreshold, o.normalThreshold, o.creaseStrength, o.opacity)),
        ],
        ['uInkFade', new THREE.Uniform(new THREE.Vector2(o.fadeStart, o.fadeEnd))],
        ['uProjInv', new THREE.Uniform(new THREE.Matrix4())],
      ]),
    });
    this.options = o;
  }

  override set mainCamera(camera: THREE.Camera) {
    this.cam = camera;
  }

  override get mainCamera(): THREE.Camera {
    return this.cam as THREE.Camera;
  }

  /** DPR буфера: толщина задана в CSS-пикселях. */
  setPixelRatio(r: number): void {
    (this.uniforms.get('uInkWidth') as THREE.Uniform<THREE.Vector4>).value.w = r;
  }

  setOpacity(a: number): void {
    (this.uniforms.get('uInkThresh') as THREE.Uniform<THREE.Vector4>).value.w = a;
  }

  override update(): void {
    const cam = this.cam as (THREE.Camera & { projectionMatrixInverse: THREE.Matrix4 }) | null;
    if (cam) (this.uniforms.get('uProjInv') as THREE.Uniform<THREE.Matrix4>).value.copy(cam.projectionMatrixInverse);
  }
}
