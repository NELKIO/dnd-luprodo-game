/**
 * Нормали для SSAO из буфера глубины — один полноэкранный проход вместо `NormalPass` postprocessing (тот заново
 * рисует всю сцену материалом нормалей: +200 вызовов отрисовки, и полупрозрачные пятна на полу, не пишущие
 * глубину, попадают в нормали и дают ложное затенение).
 *
 * Нормаль восстанавливается по видовым позициям соседних пикселей; на каждой оси берётся сосед с меньшим скачком
 * глубины — края силуэтов не «размазываются». Вывод — как у `MeshNormalMaterial` (`n * 0.5 + 0.5`, видовые оси).
 * Низкополигональный кит KayKit и так плоско затенён, так что нормали «по глубине» ему не уступают.
 */
import { Pass } from 'postprocessing';
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 1.0, 1.0 );
}`;

const FRAG = /* glsl */ `
#include <packing>
uniform highp sampler2D depthBuffer;
uniform mat4 projInv;
uniform vec2 texel;
varying vec2 vUv;
vec3 viewPos( vec2 uv ) {
  #if DEPTH_PACKING == 3201
    float d = unpackRGBAToDepth( texture2D( depthBuffer, uv ) );
  #else
    float d = texture2D( depthBuffer, uv ).r;
  #endif
  vec4 p = projInv * vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
  return p.xyz / p.w;
}
void main() {
  // Центр текселя полного буфера: пиксель половинного прохода попадает на границу текселей, и выборка «по
  // ближайшему» скачет между соседями — нормали полосят.
  vec2 uv = ( floor( vUv / texel ) + 0.5 ) * texel;
  vec3 c = viewPos( uv );
  vec3 l = viewPos( uv - vec2( texel.x, 0.0 ) );
  vec3 r = viewPos( uv + vec2( texel.x, 0.0 ) );
  vec3 b = viewPos( uv - vec2( 0.0, texel.y ) );
  vec3 t = viewPos( uv + vec2( 0.0, texel.y ) );
  vec3 dx = abs( r.z - c.z ) < abs( c.z - l.z ) ? r - c : c - l;
  vec3 dy = abs( t.z - c.z ) < abs( c.z - b.z ) ? t - c : c - b;
  vec3 cr = cross( dx, dy );
  vec3 n = dot( cr, cr ) > 1e-12 ? normalize( cr ) : vec3( 0.0, 0.0, 1.0 );
  gl_FragColor = vec4( n * 0.5 + 0.5, 1.0 );
}`;

export class DepthNormalPass extends Pass {
  readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly mat: THREE.ShaderMaterial;
  private cam: THREE.Camera;
  private readonly scale: number;

  constructor(camera: THREE.Camera, opts: { resolutionScale?: number } = {}) {
    super('S2DepthNormalPass');
    this.needsSwap = false;
    this.needsDepthTexture = true;
    this.cam = camera;
    this.scale = opts.resolutionScale ?? 0.5;
    this.renderTarget = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    });
    this.renderTarget.texture.name = 'S2DepthNormal';
    this.mat = new THREE.ShaderMaterial({
      name: 's2.depthNormal',
      defines: { DEPTH_PACKING: THREE.BasicDepthPacking },
      uniforms: {
        depthBuffer: { value: null },
        projInv: { value: new THREE.Matrix4() },
        texel: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.fullscreenMaterial = this.mat;
  }

  get texture(): THREE.Texture {
    return this.renderTarget.texture;
  }

  override set mainCamera(value: THREE.Camera) {
    this.cam = value;
  }

  override setDepthTexture(
    depthTexture: THREE.Texture,
    depthPacking: THREE.DepthPackingStrategies = THREE.BasicDepthPacking,
  ): void {
    (this.mat.uniforms.depthBuffer as THREE.IUniform).value = depthTexture;
    this.mat.defines.DEPTH_PACKING = depthPacking;
    this.mat.needsUpdate = true;
  }

  override setSize(width: number, height: number): void {
    this.renderTarget.setSize(
      Math.max(1, Math.round(width * this.scale)),
      Math.max(1, Math.round(height * this.scale)),
    );
    // Соседи — через пиксель полного буфера глубины (половинный шаг шумит на наклонных плитах).
    (this.mat.uniforms.texel as THREE.IUniform<THREE.Vector2>).value.set(
      1 / Math.max(1, width),
      1 / Math.max(1, height),
    );
  }

  override render(renderer: THREE.WebGLRenderer): void {
    const cam = this.cam as THREE.PerspectiveCamera | THREE.OrthographicCamera;
    (this.mat.uniforms.projInv as THREE.IUniform<THREE.Matrix4>).value.copy(cam.projectionMatrixInverse);
    renderer.setRenderTarget(this.renderTarget);
    renderer.render(this.scene, this.camera);
  }

  override dispose(): void {
    this.renderTarget.dispose();
    this.mat.dispose();
    super.dispose();
  }
}
