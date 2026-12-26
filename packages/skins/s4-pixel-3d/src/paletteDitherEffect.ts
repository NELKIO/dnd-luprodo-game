/**
 * Квантование в 32-цветную палитру пресета с упорядоченным дизерингом Байера 4×4 (после тонмаппинга, в sRGB).
 *
 * Выполняется на низком внутреннем разрешении (800×450 / 640×360), поэтому:
 * - `gl_FragCoord.xy` попадает строго в пиксели итогового арт-кадра;
 * - точный поиск ближайшего цвета по 32 векторам в перцептивной redmean-метрике занимает < 0,2 мс и даёт
 *   чистую палитру без «грязных» промежуточных цветов 3D-LUT интерполяции;
 * - спокойный дизеринг (`ditherSpread` ≈ 0,032, `strength` ≈ 0,72): Байер лишь сглаживает ступени градиентов и не
 *   «кипит» на ровных плитах пола, а доля исходного цвета гасит перескоки между соседними цветами палитры;
 * - `tiltShade` добавляет лёгкую сумеречную виньетку сверху/снизу (HD-2D фокус без размытия пикселей).
 */
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import * as THREE from 'three';
import { hexToRgb, packPaletteUniform, S4_OUTLINE_COLOR, S4_PALETTE, S4_PALETTE_SIZE } from './palette';
import { S4_SANITIZE_COLOR_GLSL } from './pixelOutlineEffect';
import type { S4PaletteDitherSettings } from './settings';

export const PALETTE_DITHER_FRAG = /* glsl */ `
const int S4_PAL_COUNT = ${S4_PALETTE_SIZE};

uniform vec3 uPalette[${S4_PALETTE_SIZE}];
uniform vec3 uTiltColor;
uniform vec4 uDitherParams; // x: ditherSpread, y: strength, z: tiltShade, w: enabled

${S4_SANITIZE_COLOR_GLSL}

float s4Bayer4x4( const in vec2 fragPos ) {
  vec2 p = mod( floor( fragPos ), 4.0 );
  float x0 = mod( p.x, 2.0 );
  float x1 = floor( p.x * 0.5 );
  float y0 = mod( p.y, 2.0 );
  float y1 = floor( p.y * 0.5 );
  float q0 = abs( x0 - y0 );
  float q1 = abs( x1 - y1 );
  float idx = ( q0 * 2.0 + y0 ) * 4.0 + ( q1 * 2.0 + y1 );
  return idx / 16.0 - 0.5;
}

float s4RedmeanDistSq( const in vec3 a, const in vec3 b ) {
  float rm = 0.5 * ( a.r + b.r );
  vec3 d = a - b;
  return ( 2.0 + rm ) * d.r * d.r + 4.0 * d.g * d.g + ( 3.0 - rm ) * d.b * d.b;
}

vec3 s4NearestColor( const in vec3 c ) {
  vec3 best = uPalette[0];
  float bestD = s4RedmeanDistSq( c, best );
  for ( int i = 1; i < S4_PAL_COUNT; i++ ) {
    vec3 cand = uPalette[i];
    float d = s4RedmeanDistSq( c, cand );
    if ( d < bestD ) {
      bestD = d;
      best = cand;
    }
  }
  return best;
}

void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
  float safeA = ( inputColor.a >= 0.0 && inputColor.a <= 1.0 ) ? inputColor.a : 1.0;
  vec3 safeIn = s4SanitizeColor( inputColor.rgb );
  if ( uDitherParams.w < 0.5 ) {
    outputColor = vec4( safeIn, safeA );
    return;
  }

  vec3 base = clamp( safeIn, 0.0, 1.0 );

  // Мягкая верхняя/нижняя сумеречная рамка (атмосфера HD-2D без размытия пикселей).
  float band = smoothstep( 0.24, 0.52, abs( uv.y - 0.5 ) );
  base = mix( base, uTiltColor, band * uDitherParams.z );

  float dither = s4Bayer4x4( gl_FragCoord.xy ) * uDitherParams.x;
  vec3 shifted = clamp( base + vec3( dither ), 0.0, 1.0 );
  vec3 quantized = s4NearestColor( shifted );

  // Preserve luminous elemental accents while keeping shadow ramps pixelated.
  float peak = max( base.r, max( base.g, base.b ) );
  float chroma = peak - min( base.r, min( base.g, base.b ) );
  float accent = smoothstep( 0.45, 0.84, chroma ) * smoothstep( 0.7, 0.96, peak );
  outputColor = vec4( clamp( mix( base, quantized, uDitherParams.y * ( 1.0 - 0.65 * accent ) ), 0.0, 1.0 ), safeA );
}
`;

export const DEFAULT_PALETTE_DITHER: S4PaletteDitherSettings = {
  enabled: true,
  ditherSpread: 0.032,
  strength: 0.72,
  tiltShade: 0.06,
};

export class PaletteDitherEffect extends Effect {
  readonly options: S4PaletteDitherSettings;

  constructor(options: Partial<S4PaletteDitherSettings> = {}) {
    const o: S4PaletteDitherSettings = { ...DEFAULT_PALETTE_DITHER, ...options };
    const [tr, tg, tb] = hexToRgb(S4_OUTLINE_COLOR);
    super('S4PaletteDitherEffect', PALETTE_DITHER_FRAG, {
      // EffectPass sorts by attributes. Keep equal priority with TeamInk so ink stays post-dither.
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, THREE.Uniform>([
        ['uPalette', new THREE.Uniform(packPaletteUniform(S4_PALETTE))],
        ['uTiltColor', new THREE.Uniform(new THREE.Vector3(tr, tg, tb))],
        [
          'uDitherParams',
          new THREE.Uniform(new THREE.Vector4(o.ditherSpread, o.strength, o.tiltShade, o.enabled ? 1 : 0)),
        ],
      ]),
    });
    // Работаем в дисплейном sRGB, чтобы дизеринг и поиск в палитре точно совпадали с hex-цветами `S4_PALETTE`.
    this.inputColorSpace = THREE.SRGBColorSpace;
    this.options = o;
  }

  /** В отличие от линейного контура, цвет рамки задаётся в дисплейном sRGB. */
  setPalette(palette: readonly string[], outlineColor: string, tiltShade = this.options.tiltShade): void {
    if (palette.length !== S4_PALETTE_SIZE) throw new RangeError(`Expected ${S4_PALETTE_SIZE} palette colors`);
    (this.uniforms.get('uPalette') as THREE.Uniform<THREE.Vector3[]>).value = packPaletteUniform(palette);
    (this.uniforms.get('uTiltColor') as THREE.Uniform<THREE.Vector3>).value.set(...hexToRgb(outlineColor));
    this.options.tiltShade = THREE.MathUtils.clamp(tiltShade, 0, 1);
    (this.uniforms.get('uDitherParams') as THREE.Uniform<THREE.Vector4>).value.z = this.options.tiltShade;
  }

  setStrength(strength: number): void {
    (this.uniforms.get('uDitherParams') as THREE.Uniform<THREE.Vector4>).value.y = Math.min(1, Math.max(0, strength));
  }

  setDitherSpread(spread: number): void {
    (this.uniforms.get('uDitherParams') as THREE.Uniform<THREE.Vector4>).value.x = Math.max(0, spread);
  }
}
