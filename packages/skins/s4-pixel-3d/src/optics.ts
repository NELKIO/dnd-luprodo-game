import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import * as THREE from 'three';
import type { MoodProfile } from './mood';
import type { VisualStyleId } from './settings';

// View-space obscurance, not a luminance edge filter. Use the shorter of the
// two derivatives at silhouettes, so foreground boots don't darken distant floors.
const contact = /* glsl */ `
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
  vec2 dir = vec2(0.8,0.6);
  float sum = 0.;
  for(int i=0;i<12;i++) {
    float r = (float(i)+1.)/12.;
    vec2 sampleUv = uv + dir * (texelSize*1.35+span*r*r);
    vec3 delta = neighbor(sampleUv)-p;
    float ds = max(dot(delta,delta),1e-6);
    float above = max(dot(n,delta)-0.005,0.) * inversesqrt(ds);
    sum += max(above-0.045,0.) * max(1.-ds/(radius*radius),0.);
    dir = mat2(-0.73737,0.67549,-0.67549,-0.73737)*dir;
  }
  return min(0.68,sum*uOptics.x/12.);
}
void mainImage(const in vec4 inputColor,const in vec2 uv,const in float depth,out vec4 outputColor) {
  outputColor = inputColor;
  if (uOptics.x <= 0. || depth>=0.99999) return;
  vec3 p = surfacePoint(uv,depth);
  float shade = contactShadow(uv,p);
  vec3 rgb = inputColor.rgb*(1.-shade*mix(vec3(1.),vec3(0.63,0.93,1.15),uOptics.w));
  if(uOptics.z>0.) {
    vec3 neutral = rgb;
    float l = dot(rgb,vec3(0.2126,0.7152,0.0722));
    float heat = smoothstep(0.15,1.35,l);
    rgb *= mix(vec3(0.78,0.93,1.2),vec3(1.19,0.98,0.79),heat);
    rgb += vec3(0.003,0.008,0.017)*(1.-heat);
    rgb = mix(rgb, vec3(0.083,0.104,0.145), 0.36*smoothstep(14.,42.,-p.z)*(1.-heat));
    rgb = mix(neutral,rgb,uOptics.z);
  }
  outputColor.rgb = rgb;
}`;

export class ContactEffect extends Effect {
  private readonly lens = new THREE.Uniform(new THREE.Matrix4());
  private readonly optics = new THREE.Uniform(new THREE.Vector4());
  constructor(private camera: THREE.Camera) {
    super('LuprodoContact', contact, { blendFunction: BlendFunction.SRC, attributes: EffectAttribute.DEPTH });
    this.uniforms.set('uLens', this.lens);
    this.uniforms.set('uOptics', this.optics);
  }
  override set mainCamera(camera: THREE.Camera) {
    this.camera = camera;
  }
  override update() {
    this.lens.value.copy(this.camera.projectionMatrixInverse);
  }
  select(style: VisualStyleId, profile: MoodProfile) {
    const [strength, , moon, warm] = profile.optics;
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
  for(int i=0;i<20;i++) {
    vec2 offset = radius*ray*sqrt((float(i)+0.5)/20.);
    rgb += texture2D(inputBuffer,uv+offset).rgb;
    ray = mat2(-0.73737,0.67549,-0.67549,-0.73737)*ray;
  }
  outputColor.rgb = rgb/21.;
}`;
export class MacroEffect extends Effect {
  readonly active = new THREE.Uniform(0);
  constructor() {
    super('LuprodoMacro', macro, { blendFunction: BlendFunction.SRC, attributes: EffectAttribute.CONVOLUTION });
    this.uniforms.set('uMacro', this.active);
  }
}
