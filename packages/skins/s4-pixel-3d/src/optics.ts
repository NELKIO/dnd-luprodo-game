import { BlendFunction, Effect, EffectAttribute, ShaderPass } from 'postprocessing';
import * as THREE from 'three';
import type { MoodProfile } from './mood';
import type { VisualStyleId } from './settings';

// View-space obscurance, not a luminance edge filter. Use the shorter of the
// two derivatives at silhouettes, so foreground boots don't darken distant floors.
const obscurance = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uDepth;
uniform vec2 texelSize;
float readDepth(vec2 p) { return texture2D(uDepth,p).r; }
uniform mat4 uLens;
uniform vec4 uOptics;
vec3 surfacePoint(vec2 p,float d) {
  vec4 v = uLens * vec4(p*2.-1.,d*2.-1.,1.);
  return v.xyz / max(v.w,1e-6);
}
vec3 neighbor(vec2 p) { return surfacePoint(p,readDepth(p)); }
vec3 shorter(vec3 a,vec3 b) { return dot(a,a)<dot(b,b) ? a : b; }
float contactShadow(vec2 uv,vec3 p) {
  vec2 stepX = vec2(texelSize.x,0.), stepY = vec2(0.,texelSize.y);
  vec3 dx = shorter(neighbor(uv+stepX)-p,p-neighbor(uv-stepX));
  vec3 dy = shorter(neighbor(uv+stepY)-p,p-neighbor(uv-stepY));
  vec3 n = cross(dx,dy);
  n *= inversesqrt(max(dot(n,n),1e-18));
  float radius = uOptics.y;
  vec2 span = min(vec2(0.075),vec2(radius)/(2.*max(-p.z,0.2)*vec2(uLens[0][0],uLens[1][1])));
  // Static interleaved gradient noise: no temporal jitter or frame history.
  float angle = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
  vec2 dir = vec2(cos(angle),sin(angle));
  float sum = 0.;
  for(int i=0;i<7;i++) {
    float r = (float(i)+0.5)/7.;
    vec2 sampleUv = uv + dir * (texelSize*1.35+span*r*r);
    vec3 delta = neighbor(sampleUv)-p;
    float ds = max(dot(delta,delta),1e-6);
    float above = max(dot(n,delta)-0.005,0.) * inversesqrt(ds);
    sum += max(above-0.045,0.) * max(1.-ds/(radius*radius),0.);
    dir = mat2(-0.73737,0.67549,-0.67549,-0.73737)*dir;
  }
  return min(0.68,sum*uOptics.x/7.);
}
void main() {
  gl_FragColor = vec4(0.);
  // Reconstruct from the actual full-res texel centre, not the corner of four samples.
  vec2 uv = (floor(vUv / texelSize) + 0.5) * texelSize;
  float d = readDepth(uv);
  if (d>=0.99999) return;
  vec3 p = surfacePoint(uv,d);
  if (-p.z>=48.) return;
  gl_FragColor.r = contactShadow(uv,p)*(1.-smoothstep(27.,48.,-p.z));
}`;

const contact = /* glsl */ `
uniform sampler2D uContact;
uniform vec4 uOptics;
void mainImage(const in vec4 inputColor,const in vec2 uv,const in float depth,out vec4 outputColor) {
  outputColor = inputColor;
  if (uOptics.x <= 0. || depth>=0.99999) return;
  float shade = texture2D(uContact,uv).r;
  vec3 rgb = inputColor.rgb*(1.-shade*mix(vec3(1.),vec3(0.63,0.93,1.15),uOptics.w));
  if(uOptics.z>0.) {
    vec3 neutral = rgb;
    float l = dot(rgb,vec3(0.2126,0.7152,0.0722));
    float heat = smoothstep(0.15,1.35,l);
    rgb *= mix(vec3(0.78,0.93,1.2),vec3(1.19,0.98,0.79),heat);
    rgb += vec3(0.003,0.008,0.017)*(1.-heat);
    rgb = mix(rgb, vec3(0.083,0.104,0.145), 0.36*smoothstep(14.,42.,-getViewZ(depth))*(1.-heat));
    rgb = mix(neutral,rgb,uOptics.z);
  }
  outputColor.rgb = rgb;
}`;

export class ContactEffect extends Effect {
  private readonly lens = new THREE.Uniform(new THREE.Matrix4());
  private readonly optics = new THREE.Uniform(new THREE.Vector4());
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false });
  private readonly depth = new THREE.Uniform<THREE.Texture | null>(null);
  private readonly texel = new THREE.Uniform(new THREE.Vector2());
  private readonly pass = new ShaderPass(
    new THREE.ShaderMaterial({
      uniforms: { uDepth: this.depth, uLens: this.lens, uOptics: this.optics, texelSize: this.texel },
      vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: obscurance,
      depthWrite: false,
      depthTest: false,
    }),
  );
  constructor(private camera: THREE.Camera) {
    super('LuprodoContact', contact, { blendFunction: BlendFunction.SRC, attributes: EffectAttribute.DEPTH });
    this.uniforms.set('uContact', new THREE.Uniform(this.target.texture));
    this.uniforms.set('uOptics', this.optics);
  }
  override set mainCamera(camera: THREE.Camera) {
    this.camera = camera;
  }
  override setDepthTexture(depth: THREE.Texture) {
    this.depth.value = depth;
  }
  override setSize(width: number, height: number) {
    this.texel.value.set(1 / width, 1 / height);
    this.target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }
  override update(renderer: THREE.WebGLRenderer) {
    if (!this.optics.value.x || !this.depth.value) return;
    this.lens.value.copy(this.camera.projectionMatrixInverse);
    this.pass.render(renderer, null, this.target);
  }
  select(style: VisualStyleId, profile: MoodProfile) {
    const [strength, , moon, warm] = profile.optics;
    // DST excludes contact and its depth read from the generated sanitize pass.
    this.blendMode.blendFunction = style === 'classic' ? BlendFunction.DST : BlendFunction.SRC;
    if (style === 'classic') this.optics.value.set(0, 0.72, 0, 0);
    else if (style === 'diorama') this.optics.value.set(2.6 + strength * 0.28, 0.54, moon * 0.45, warm * 0.4);
    else this.optics.value.set(...profile.optics);
  }
}

// Smooth disc of confusion in HDR. Keep the centre untouched, including very
// small glyphs, and integrate the highlights before bloom and tone mapping.
const macro = /* glsl */ `
uniform float uMacro;
void mainImage(const in vec4 inputColor,const in vec2 uv,out vec4 outputColor) {
  outputColor = inputColor;
  float band = smoothstep(0.185,0.505,abs(uv.y-0.49));
  if(uMacro<0.5 || band<0.001) return;
  vec2 radius = vec2(texelSize.x/texelSize.y,1.)*band*0.009;
  vec3 rgb = inputColor.rgb;
  vec2 ray = vec2(1.,0.);
  // Twelve equal-area Vogel taps plus the sharp centre sample.
  for(int i=0;i<12;i++) {
    vec2 offset = radius*ray*sqrt((float(i)+0.5)/12.);
    rgb += texture2D(inputBuffer,uv+offset).rgb;
    ray = mat2(-0.73737,0.67549,-0.67549,-0.73737)*ray;
  }
  outputColor.rgb = rgb/13.;
}`;
export class MacroEffect extends Effect {
  readonly active = new THREE.Uniform(0);
  constructor() {
    super('LuprodoMacro', macro, { blendFunction: BlendFunction.SRC, attributes: EffectAttribute.CONVOLUTION });
    this.uniforms.set('uMacro', this.active);
  }
}
