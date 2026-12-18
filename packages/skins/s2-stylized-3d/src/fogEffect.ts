/**
 * Низкий туман у земли — эффект постобработки (postprocessing `Effect` с глубиной): мировая точка пикселя
 * восстанавливается из глубины, плотность тумана экспоненциально падает с высотой, интеграл вдоль луча считается
 * аналитически (как «exponential height fog»). Плотность у земли «дышит» двумя слоями шума, бегущими по ветру, —
 * клочья тумана между колоннами. Цвет рассеяния — холодный, к солнцу теплеет.
 *
 * Туман начинается за `start` м от камеры и ограничен `maxOpacity`: оверлеи у ног героев остаются читаемыми,
 * а дальний план и низины тонут в дымке (слой глубины «фон»).
 */
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import * as THREE from 'three';

const FRAG = /* glsl */ `
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform vec3 uFogCold;
uniform vec3 uFogWarm;
uniform vec3 uSunDir;
uniform vec4 uFog;
uniform vec4 uFog2;
uniform float uTime;

float s2Hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float s2Noise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( s2Hash( i ), s2Hash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( s2Hash( i + vec2( 0.0, 1.0 ) ), s2Hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}

void mainImage( const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor ) {
  float skyFade = 1.0 - smoothstep( 0.9985, 0.9999, depth );
  if ( uFog.x <= 1e-6 || skyFade <= 1e-4 ) {
    outputColor = inputColor;
    return;
  }
  vec2 ndc = uv * 2.0 - 1.0;
  vec4 nv = uProjInv * vec4( ndc, -1.0, 1.0 );
  vec4 fv = uProjInv * vec4( ndc, depth * 2.0 - 1.0, 1.0 );
  vec3 o = ( uCamWorld * vec4( nv.xyz / nv.w, 1.0 ) ).xyz;
  vec3 p = ( uCamWorld * vec4( fv.xyz / fv.w, 1.0 ) ).xyz;
  vec3 ray = p - o;
  float len = length( ray );
  vec3 dir = ray / max( len, 1e-4 );
  float dist = min( len, uFog2.y );
  float d = max( dist - uFog.w, 0.0 );
  vec3 s = o + dir * ( dist - d );
  vec3 e = o + dir * dist;
  // Клочья: шум в точке конца луча (по земле), два слоя навстречу друг другу.
  float n = s2Noise( e.xz * 0.21 + vec2( uTime * 0.06, uTime * 0.025 ) ) * 0.62
          + s2Noise( e.xz * 0.57 - vec2( uTime * 0.035, -uTime * 0.05 ) ) * 0.38;
  float dens = uFog.x * mix( 1.0, n * 1.6, uFog2.z );
  float b = uFog.y;
  float h0 = max( s.y - uFog.z, -20.0 );
  float h1 = max( e.y - uFog.z, -20.0 );
  float bdy = b * ( h1 - h0 );
  float integral = abs( bdy ) > 1e-3
    ? dens * d * ( exp( -b * h0 ) - exp( -b * h1 ) ) / bdy
    : dens * d * exp( -b * 0.5 * ( h0 + h1 ) );
  float f = min( 1.0 - exp( -max( integral, 0.0 ) ), uFog2.x ) * skyFade;
  float toSun = pow( max( dot( dir, uSunDir ), 0.0 ), 5.0 );
  vec3 col = mix( uFogCold, uFogWarm, toSun );
  outputColor = vec4( mix( inputColor.rgb, col, f ), inputColor.a );
}
`;

export interface HeightFogOptions {
  /** Плотность у основания (1/м). */
  density: number;
  /** Спад плотности с высотой (1/м): 1 — в 2,7 раза тоньше на каждый метр. */
  falloff: number;
  /** Высота основания, м. */
  base: number;
  /** Туман начинается за столько метров от камеры. */
  start: number;
  maxOpacity: number;
  /** Предел длины луча (небо), м. */
  maxDistance: number;
  /** Сила клочьев 0..1. */
  wisps: number;
  /** Цвета рассеяния (линейные, как в сцене до тонмаппинга). */
  cold: THREE.ColorRepresentation;
  warm: THREE.ColorRepresentation;
  /** Направление на солнце. */
  sunDir: THREE.Vector3;
}

/** Чистая формула коэффициента высотного тумана (та же, что в шейдере `HeightFogEffect`, для тестов). */
export function heightFogFactor(
  oY: number,
  eY: number,
  len: number,
  depth: number,
  o: Pick<HeightFogOptions, 'density' | 'falloff' | 'base' | 'start' | 'maxOpacity'> & { maxDistance?: number },
): number {
  const t = Math.min(1, Math.max(0, (depth - 0.9985) / (0.9999 - 0.9985)));
  const skyFade = 1 - t * t * (3 - 2 * t);
  if (o.density <= 1e-6 || skyFade <= 1e-4) return 0;
  const dist = Math.min(len, o.maxDistance ?? 160);
  const d = Math.max(dist - o.start, 0);
  if (d <= 0) return 0;
  const dirY = (eY - oY) / Math.max(len, 1e-4);
  const sY = oY + dirY * (dist - d);
  const endY = oY + dirY * dist;
  const h0 = Math.max(sY - o.base, -20);
  const h1 = Math.max(endY - o.base, -20);
  const bdy = o.falloff * (h1 - h0);
  const integral =
    Math.abs(bdy) > 1e-3
      ? (o.density * d * (Math.exp(-o.falloff * h0) - Math.exp(-o.falloff * h1))) / bdy
      : o.density * d * Math.exp(-o.falloff * 0.5 * (h0 + h1));
  return Math.min(1 - Math.exp(-Math.max(integral, 0)), o.maxOpacity) * skyFade;
}

export class HeightFogEffect extends Effect {
  camera: THREE.Camera | null;
  private elapsed = 0;
  private baseDensity: number;
  private readonly u: {
    projInv: THREE.Matrix4;
    camWorld: THREE.Matrix4;
    fog: THREE.Vector4;
    time: THREE.Uniform<number>;
  };

  constructor(camera: THREE.Camera, o: HeightFogOptions) {
    const projInv = new THREE.Matrix4();
    const camWorld = new THREE.Matrix4();
    const fog = new THREE.Vector4(o.density, o.falloff, o.base, o.start);
    const time = new THREE.Uniform(0);
    super('S2HeightFog', FRAG, {
      blendFunction: BlendFunction.SRC,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uProjInv', new THREE.Uniform(projInv)],
        ['uCamWorld', new THREE.Uniform(camWorld)],
        ['uFogCold', new THREE.Uniform(new THREE.Color(o.cold))],
        ['uFogWarm', new THREE.Uniform(new THREE.Color(o.warm))],
        ['uSunDir', new THREE.Uniform(o.sunDir.clone().normalize())],
        ['uFog', new THREE.Uniform(fog)],
        ['uFog2', new THREE.Uniform(new THREE.Vector4(o.maxOpacity, o.maxDistance, o.wisps, 0))],
        ['uTime', time],
      ]),
    });
    this.camera = camera;
    this.baseDensity = o.density;
    this.u = { projInv, camWorld, fog, time };
  }

  override set mainCamera(value: THREE.Camera) {
    this.camera = value;
  }

  /** Плотность у основания (для отладки и плавной смены). */
  get density(): number {
    return this.baseDensity;
  }
  set density(v: number) {
    this.baseDensity = v;
    this.u.fog.x = v;
  }

  override update(_renderer: THREE.WebGLRenderer, _input: THREE.WebGLRenderTarget, dt?: number): void {
    this.elapsed += dt ?? 0;
    this.u.time.value = this.elapsed;
    const cam = this.camera as THREE.PerspectiveCamera | THREE.OrthographicCamera | null;
    if (!cam) return;
    // Орто-камера тактического вида стоит высоко над двором: выключаем туман, как делает scene3d.
    this.u.fog.x = (cam as THREE.OrthographicCamera).isOrthographicCamera ? 0 : this.baseDensity;
    this.u.projInv.copy(cam.projectionMatrixInverse);
    this.u.camWorld.copy(cam.matrixWorld);
  }
}
