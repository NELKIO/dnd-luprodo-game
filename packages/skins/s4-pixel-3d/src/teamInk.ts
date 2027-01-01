import type { GameSession } from '@luprodo/game';
import { compileMaterials, isStealthStatus, PROP_PROXY_LAYER, type Scene3D } from '@luprodo/scene3d';
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import * as THREE from 'three';

// Packed linear RG8 values: R = faction priority (0 for hovered/interactable props), G = inspected/hovered/targeted.
// This effect reads a separate texture (not inputBuffer); keep the same attributes
// as PaletteDitherEffect so EffectPass runs the two in declaration order.
const ink = `
uniform highp sampler2D uTeams;
uniform highp sampler2D uTeamDepth;
vec2 visibleTeam(vec2 p) {
  vec2 team = texture2D(uTeams, p).rg;
  if (max(team.r,team.g) == 0.) return team;
  // Test the neighbour that owns the ink, not the background pixel receiving it.
  return texture2D(uTeamDepth,p).r <= readDepth(p) + 0.000002 ? team : vec2(0.);
}
uniform float uPulse;
uniform float uActive;
vec2 teamCross(vec2 uv, vec2 d) {
  vec2 h = max(visibleTeam(uv + vec2(d.x,0.)), visibleTeam(uv - vec2(d.x,0.)));
  vec2 v = max(visibleTeam(uv + vec2(0.,d.y)), visibleTeam(uv - vec2(0.,d.y)));
  return max(h,v);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = inputColor;
  if (uActive < .5) return;
  vec2 self = visibleTeam(uv);
  vec2 nearTeam = teamCross(uv, texelSize);
  if (nearTeam.r > self.r) {
    vec3 dye = nearTeam.r > .8 ? vec3(1.,.105,.18) : nearTeam.r > .5 ? vec3(.075,.43,1.) : vec3(.97,.68,.23);
    outputColor = vec4(dye,1.);
  } else if (self.r == 0. && self.g == 0. && teamCross(uv, texelSize * 2.).g > .5) {
    outputColor = vec4(mix(vec3(1.,.78,.32),vec3(1.),uPulse),1.);
  }
}`;

function drawable(m: THREE.Mesh) {
  for (let n: THREE.Object3D | null = m; n; n = n.parent) if (!n.visible) return false;
  return Array.isArray(m.material)
    ? m.material.some((mat) => mat.visible && mat.opacity > 0.01)
    : m.material.visible && m.material.opacity > 0.01;
}
const ids = { hostile: 1, party: 2 / 3, neutral: 1 / 3 };
export interface TeamSource {
  session: GameSession;
  entity: Scene3D['entity'];
  prop?: Scene3D['prop'];
}

/** Render the already posed meshes, never the map, shadow casters, auras or picking cylinders.
 * Compare the mask and scene depth so opaque scenery still hides their silhouettes. */
export class TeamInk extends Effect {
  readonly mask = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    depthTexture: new THREE.DepthTexture(1, 1),
    samples: 0,
  });
  private readonly batch = new THREE.Scene();
  private readonly saved: (THREE.Material | THREE.Material[])[] = [];
  private readonly dyes = new Map<number, THREE.MeshBasicMaterial>();
  private readonly clear = new THREE.Color();
  private readonly pulse = new THREE.Uniform(0);
  private readonly active = new THREE.Uniform(0);
  private readonly targetedEntities = new Set<string>();
  private readonly highlightedProps = new Set<string>();
  private enabledMask = true;
  get enabled() {
    return this.enabledMask;
  }
  set enabled(value: boolean) {
    this.enabledMask = value;
    if (!value) {
      this.active.value = 0;
      this.maskDirty = false;
      this.mask.setSize(1, 1);
    }
  }
  private maskDirty = false;
  private elapsed = 0;
  private ping: string | undefined;
  private until = 0;
  private readonly unsubscribe: () => void;

  constructor(
    private cam: THREE.Camera,
    private readonly source: TeamSource,
  ) {
    super('S4TeamInk', ink, { blendFunction: BlendFunction.SRC, attributes: EffectAttribute.DEPTH });
    this.uniforms.set('uTeamDepth', new THREE.Uniform(this.mask.depthTexture));
    this.inputColorSpace = THREE.SRGBColorSpace;
    this.uniforms.set('uTeams', new THREE.Uniform(this.mask.texture));
    this.uniforms.set('uPulse', this.pulse);
    this.uniforms.set('uActive', this.active);
    this.batch.matrixWorldAutoUpdate = false;
    this.unsubscribe = source.session.input.onIntent((i) => {
      if (i.t === 'focus') {
        this.ping = i.entity;
        this.until = this.elapsed + 1.6;
      }
    });
  }
  override set mainCamera(camera: THREE.Camera) {
    this.cam = camera;
  }
  override setSize(w: number, h: number) {
    if (!this.enabled || !Number.isFinite(w) || !Number.isFinite(h)) return;
    const rw = Math.max(1, Math.floor(w));
    const rh = Math.max(1, Math.floor(h));
    if (this.mask.width !== rw || this.mask.height !== rh) {
      this.mask.setSize(rw, rh);
    }
  }
  private dye(r: number, focus: boolean) {
    const key = r + (focus ? 2 : 0);
    let mat = this.dyes.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(r, Number(focus), 0), toneMapped: false, fog: false });
      this.dyes.set(key, mat);
    }
    return mat;
  }
  /** The ink pass renders without the world lights/fog. Prime both dye
   * programs against that exact scene rather than the main render pass. */
  warmup(renderer: THREE.WebGLRenderer, templates: THREE.Group) {
    const skin = templates.children.find((o): o is THREE.SkinnedMesh => o instanceof THREE.SkinnedMesh);
    if (!skin) return;
    const dye = this.dye(0, true);
    const batch = new THREE.Group();
    const skinned = new THREE.SkinnedMesh(skin.geometry, dye);
    skinned.bind(skin.skeleton, skin.bindMatrix);
    batch.add(new THREE.Mesh(skin.geometry, dye), skinned);
    return compileMaterials(renderer, batch, this.cam, this.batch);
  }
  override update(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, dt = 0) {
    if (Number.isFinite(dt) && dt > 0) this.elapsed += dt;
    if (!this.enabled) {
      this.active.value = 0;
      return;
    }
    this.pulse.value = 0.5 + 0.5 * Math.sin(this.elapsed * 5);
    // Keep mask strictly at internal render resolution (e.g. 450p), never Retina full-res.
    if (inputBuffer && inputBuffer.width > 0 && inputBuffer.height > 0) {
      if (this.mask.width !== inputBuffer.width || this.mask.height !== inputBuffer.height) {
        this.mask.setSize(inputBuffer.width, inputBuffer.height);
      }
    }
    const { session, entity, prop } = this.source;
    const input = session.input.snapshot();
    const entities = session.getState().entities;
    const list = this.batch.children;

    this.targetedEntities.clear();
    this.highlightedProps.clear();
    const highlights = input.overlay?.highlights;
    if (highlights) {
      for (let i = 0; i < highlights.length; i++) {
        const h = highlights[i];
        if (!h) continue;
        if (h.entity && h.kind === 'target') this.targetedEntities.add(h.entity);
        if (h.prop && (h.kind === 'interactable' || h.kind === 'target')) this.highlightedProps.add(h.prop);
      }
    }
    if (input.hover?.prop) this.highlightedProps.add(input.hover.prop);

    const oldTarget = renderer.getRenderTarget();
    const layers = this.cam.layers.mask;
    renderer.getClearColor(this.clear);
    const alpha = renderer.getClearAlpha();
    const auto = renderer.autoClear;
    try {
      for (const id in entities) {
        const c = entities[id];
        const view = entity(id);
        if (
          !c ||
          !view?.root.visible ||
          c.life?.state === 'dead' ||
          view.animator.baseState === 'dead' ||
          c.statuses?.some((s) => isStealthStatus(s.statusId) || s.statusId === 'banished' || s.statusId === 'maze')
        )
          continue;
        const focus =
          id === input.inspected ||
          id === input.hover?.entity ||
          this.targetedEntities.has(id) ||
          (this.elapsed < this.until && id === this.ping);
        const mat = this.dye(ids[c.faction], focus);
        for (const m of view.meshes) {
          if (!drawable(m)) continue;
          // Borrow world matrices from RenderPass without reparenting the skeleton.
          this.saved.push(m.material);
          m.material = mat;
          list.push(m);
        }
      }
      if (prop && this.highlightedProps.size > 0) {
        const propMat = this.dye(0, true);
        for (const propId of this.highlightedProps) {
          const pv = prop(propId);
          if (!pv?.root.visible) continue;
          for (const m of pv.meshes) {
            if (!drawable(m)) continue;
            this.saved.push(m.material);
            m.material = propMat;
            list.push(m);
          }
        }
      }
      if (!list.length) {
        this.active.value = 0;
        if (this.maskDirty) {
          renderer.autoClear = false;
          renderer.setRenderTarget(this.mask);
          renderer.setClearColor(0, 0);
          renderer.clear();
          this.maskDirty = false;
        }
        return;
      }
      this.active.value = 1;
      this.maskDirty = true;
      renderer.autoClear = false;
      renderer.setRenderTarget(this.mask);
      renderer.setClearColor(0, 0);
      renderer.clear();
      this.cam.layers.enable(PROP_PROXY_LAYER);
      renderer.render(this.batch, this.cam);
    } finally {
      this.cam.layers.mask = layers;
      while (list.length) (list.pop() as THREE.Mesh).material = this.saved.pop() as THREE.Mesh['material'];
      renderer.setClearColor(this.clear, alpha);
      renderer.setRenderTarget(oldTarget);
      renderer.autoClear = auto;
    }
  }
  override dispose() {
    this.unsubscribe();
    for (const m of this.dyes.values()) m.dispose();
    this.dyes.clear();
    super.dispose(); // Effect disposes owned render targets
  }
}
