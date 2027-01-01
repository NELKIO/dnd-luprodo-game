import * as THREE from 'three';
import type { LightPool } from './projectile';
import type { SpellLayer } from './signatureSpells';
import { SpellGeometry, TAU } from './spellGeometry';

const V = THREE.Vector3;
const { smoothstep, clamp } = THREE.MathUtils;
const gold = '#ffbd36';
const ivory = '#fff6bc';
const colors: Record<string, string> = {
  meteorSwarm: '#ff8129',
  fireball: '#ff7122',
  deathKnightHellfireOrb: '#ff441b',
  abyssalFirestorm: '#ff441b',
  constellationNova: '#ffee87',
  cataclysmBreath: '#ff6921',
  chainLightning: '#71faff',
  stormOfVengeance: '#52eaff',
  timeStop: gold,
  wish: gold,
  sunburst: '#ffef83',
  powerWordKill: '#ff1235',
  bladeOfDisaster: '#ff2352',
  weird: '#982fff',
  psychicScream: '#ff52df',
  disintegrate: '#56ff95',
  fingerOfDeath: '#9e47ff',
  archdruid: '#57ffbf',
  elderChampion: '#86ff66',
  avengingAngel: '#ff3726',
  arcaneApotheosis: '#ff5af1',
  eldritchMaster: '#b455ff',
  truePolymorph: '#69ffe9',
  boonOfCombatProwess: '#ff3752',
  boonOfEnergyResistance: '#53eaff',
  boonOfFate: '#d791ff',
  boonOfFortitude: '#e3b068',
  boonOfIrresistibleOffense: '#ff512f',
  boonOfSkill: '#ffe881',
  boonOfSpeed: '#fff494',
  boonOfSpellRecall: '#72afff',
  boonOfTruesight: '#a4ffef',
  boonOfRecovery: '#ff601b',
  boonOfDimensionalTravel: '#73eaff',
  boonOfTheNightSpirit: '#8640fc',
};
export const accent = (id: string, fallback = gold) => colors[id] ?? fallback;
export const bossBlast = (id: string) =>
  /Breath$|HellfireOrb$|^(abyssalFirestorm|constellationNova|searingBurst|eclipseWave|disruptLife|grandCarillon)$/.test(
    id,
  );

/** A thin engraved iris. Coordinates are XY so it can also face the camera. */
export function iris(ink: string, n = 12) {
  const g = new SpellGeometry();
  g.piece(new THREE.RingGeometry(0.97, 1, 64), ink);
  g.piece(new THREE.RingGeometry(0.73, 0.749, n), ivory);
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n,
      c = Math.cos(a),
      s = Math.sin(a);
    g.shard(c * 0.88, s * 0.88, 0, 0.038, i % 3 ? 0.079 : 0.19, ink, ivory, a - Math.PI / 2);
    const point = (r: number, h: number) => new V(c * r - s * h, s * r + c * h, 0);
    for (const sign of [-1, 1]) g.stroke(point(0.86, 0), point(i % 2 ? 0.78 : 0.95, sign * 0.091), 0.012, ink);
  }
  return g.build();
}

/** Valves of plasma over an eclipsed disc, one camera-facing batch. */
export function solarCrown() {
  const g = new SpellGeometry();
  g.piece(new THREE.RingGeometry(0.68, 0.82, 56), ivory);
  for (let i = 0; i < 48; i++) {
    const a = (TAU * i) / 48,
      length = i % 6 === 0 ? 1.21 : 0.17 + 0.28 * Math.sin(i * 3.7) ** 2;
    const r = 0.76 + length * 0.76;
    g.shard(
      Math.cos(a) * r,
      Math.sin(a) * r,
      0,
      i % 3 ? 0.028 : 0.072,
      length,
      i % 2 ? gold : ivory,
      '#ff440b',
      a - Math.PI / 2,
    );
  }
  return g.build();
}

/** Thin latitudes with alternating ripples; no full-screen refractive pass. */
export function rippleDome(ink: string, rim: string) {
  const g = new SpellGeometry();
  for (let j = 0; j < 5; j++) {
    const h = j * 0.19,
      r = Math.sqrt(1 - h * h);
    const node = (i: number) => {
      const a = (i * TAU) / 40;
      return new V(Math.cos(a) * r, h + 0.033 * Math.sin(a * 6 + j), Math.sin(a) * r);
    };
    for (let i = 0; i < 40; i++) g.stroke(node(i), node(i + 1), j === 0 ? 0.012 : 0.0045, (i + j) % 8 ? ink : rim);
  }
  return g.build();
}

type ScarKind = 'molten' | 'frost' | 'sigil' | 'rift';
type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
interface Scar {
  mark: Mesh;
  smoke?: Mesh;
  age: number;
  duration: number;
}

function fracture(kind: ScarKind) {
  if (kind === 'sigil') return iris(gold, 16).rotateX(-Math.PI / 2);
  const g = new SpellGeometry();
  const ice = kind === 'frost',
    lava = kind === 'molten';
  const ink = ice ? '#6feaff' : lava ? '#ff5013' : '#c327ff';
  if (lava) {
    const pit = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
    const pos = pit.getAttribute('position');
    for (let i = 1; i < pos.count; i++) {
      const k = 0.83 + 0.15 * Math.sin(((i - 1) * TAU * 17) / 48);
      pos.setXYZ(i, pos.getX(i) * k, 0, pos.getZ(i) * k);
    }
    g.piece(pit, '#23141b');
  }
  if (ice) g.piece(new THREE.RingGeometry(0.9, 0.935, 36).rotateX(-Math.PI / 2), ink);
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    const point = (r: number, h: number) =>
      new V(r * Math.cos(a) - h * Math.sin(a), 0.016, r * Math.sin(a) + h * Math.cos(a));
    if (ice) {
      const tip = point(0.93, 0);
      g.shard(tip.x, 0.094, tip.z, 0.05, 0.17, ink, '#ffffff', 0.4 * Math.cos(a));
      for (const sign of [-1, 1]) g.stroke(point(0.56, 0), point(0.79, sign * 0.09), 0.016, '#bdeeff');
    }
    let prev = point(ice ? 0.34 : 0.055, 0);
    for (let j = 1; j <= 5; j++) {
      const p = point((ice ? 0.34 : 0.04) + j * (ice ? 0.117 : 0.175), ice ? 0 : 0.093 * Math.sin(13 * i + 4 * j));
      if (!ice) g.stroke(prev, p, 0.035, '#190c20');
      g.stroke(prev.clone().setY(0.048), p.clone().setY(0.048), 0.021 - j * 0.002, lava && j === 2 ? '#ffba34' : ink);
      if (!ice && j === 3) g.stroke(p, point(0.8, 0.18), 0.012, ink);
      prev = p;
    }
  }
  return g.build();
}

function decal(shape: THREE.BufferGeometry, name: string, at: THREE.Vector3, r: number) {
  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    vertexColors: true,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    blending: name === 'sigil' || name === 'frost' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const m = new THREE.Mesh(shape, mat);
  m.name = `vfx:scar:${name}`;
  m.position.copy(at).y += 0.038;
  m.scale.set(r, 1, r);
  m.renderOrder = 1;
  return m;
}

interface Tint {
  color: THREE.Color;
  base: THREE.Color;
  target: THREE.Color;
}
/** Scene-local, clock-driven state. No renderer hooks or timeouts. Never changes the scene's light count. */
export class Spectacle {
  readonly scarsGroup = new THREE.Group();
  private readonly scars: Scar[] = [];
  private readonly tints: Tint[] = [];
  private pulseTime = 0;
  private pulseDuration = 0;
  private pool?: LightPool;
  private burst: THREE.PointLight | null = null;
  private peak = 0;
  private life = 0;
  private remaining = 0;
  constructor(
    private readonly group: THREE.Group,
    private readonly paint: SpellLayer,
  ) {
    this.scarsGroup.name = 'scarsGroup';
  }

  /** The projectile factory already receives the scene pool. Keep at most one cancellable key light;
   * the regular flash queue remains available for the other victims, projectiles and surfaces. */
  bindLights(pool: LightPool) {
    this.release();
    this.pool = pool;
  }
  private release() {
    if (this.burst) this.pool?.release(this.burst);
    this.burst = null;
  }
  flash(p: THREE.Vector3, color: string, peak: number, duration: number) {
    if (!Number.isFinite(p.lengthSq() + peak + duration) || duration <= 0) return false;
    this.burst ??= this.pool?.acquire() ?? null;
    if (!this.burst) return false;
    this.burst.position.copy(p);
    this.burst.color.set(color);
    this.burst.distance = 12;
    this.burst.decay = 1.6;
    this.burst.intensity = this.peak = peak;
    this.remaining = this.life = duration;
    return true;
  }

  anticipate(feet: THREE.Vector3, color: string, speed: number, reduced: boolean) {
    if (!Number.isFinite(feet.lengthSq() + speed) || speed <= 0) return;
    const seconds = (reduced ? 0.34 : 0.84) / speed;
    for (const sign of [-1, 1]) {
      this.paint(feet, iris(sign === 1 ? color : ivory, sign === 1 ? 12 : 6), seconds, (m, t, e) => {
        m.name = `vfx:anticipation:seal:${sign}`;
        m.position.y = feet.y + 0.067 + (sign === 1 ? 0 : 0.03);
        m.scale.setScalar((sign === 1 ? 1.57 : 1.02) * (reduced ? 1 : 0.45 + 0.55 * e));
        m.rotation.z = sign * (reduced ? 0 : 2.8 * t * t);
        m.material.opacity = (reduced ? 0.62 : 0.94) * (1 - t ** 4);
      });
    }
    if (reduced) return;
    const g = new SpellGeometry();
    for (let i = 0; i < 48; i++) {
      const a = i * 2.4,
        r = 0.7 + (i % 7) * 0.13;
      g.shard(Math.cos(a) * r, 0.06 + (i % 13) * 0.18, Math.sin(a) * r, 0.027, 0.072, color, ivory, 0.62);
      if (i < 8)
        g.shard(1.48 * Math.cos((i * TAU) / 8), 1.33, 1.48 * Math.sin((i * TAU) / 8), 0.055, 1.32, color, ivory);
    }
    this.paint(feet, g.build(), seconds, (m, t, e) => {
      m.name = 'vfx:anticipation:spires';
      m.rotation.set(0, -3.5 * e, 0);
      m.scale.y = 0.05 + e;
      m.position.y = feet.y + 1.8 * t ** 4;
      m.material.opacity = 0.74 * Math.sin(Math.PI * t);
    });
  }

  /** The lights and gradient sky are siblings of the particle root. Snapshot once per pulse,
   * not once per frame. A second climax never samples a darkened baseline. */
  pulse(color: string, speed: number) {
    const root = this.group.parent?.parent;
    if (!root || !Number.isFinite(speed) || speed <= 0) return;
    this.restore();
    const hue = new THREE.Color(color);
    const tint = (c: THREE.Color, strength: number, brightness: number) => {
      this.tints.push({ color: c, base: c.clone(), target: c.clone().lerp(hue, strength).multiplyScalar(brightness) });
    };
    for (const o of root.children) {
      if (o.name === 'sky' && o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) {
        for (const key of ['top', 'mid', 'horizon']) {
          const c = o.material.uniforms[key]?.value;
          if (c instanceof THREE.Color) tint(c, key === 'horizon' ? 0.7 : 0.36, key === 'top' ? 0.12 : 0.48);
        }
      }
      for (const light of o.name === 'lights' ? o.children : [o]) {
        if (light instanceof THREE.DirectionalLight) tint(light.color, 0.38, 0.55);
        if (light instanceof THREE.HemisphereLight || light instanceof THREE.AmbientLight)
          tint(light.color, 0.38, 0.27);
        if (light instanceof THREE.HemisphereLight) tint(light.groundColor, 0.22, 0.21);
      }
    }
    const scene = root instanceof THREE.Scene ? root : root.parent;
    if (scene instanceof THREE.Scene && scene.fog) tint(scene.fog.color, 0.46, 0.42);
    this.pulseTime = 0;
    this.pulseDuration = clamp(1.32 / speed, 0.6, 1.4);
  }
  private restore() {
    for (const o of this.tints) o.color.copy(o.base);
    this.tints.length = 0;
  }

  /** Decals live on the arena clock rather than the actor's action clock. */
  scar(kind: ScarKind, at: THREE.Vector3, radius: number, smoke = true) {
    const parent = this.scarsGroup;
    if (!parent.parent || !Number.isFinite(at.lengthSq() + radius)) return;
    if (this.scars.length >= 8) this.erase(0);
    const r = clamp(radius, 1, 5);
    const mark = decal(fracture(kind), kind, at, r);
    mark.rotation.y = at.x * 2.4 + at.z;
    mark.material.opacity = 0.85;
    parent.add(mark);
    const scar: Scar = { mark, age: 0, duration: kind === 'molten' ? 16 : 11 };
    if (kind === 'molten' && smoke) {
      const g = new SpellGeometry();
      for (let i = 0; i < 12; i++)
        g.shard(
          0.56 * Math.cos(i * 2.4),
          0.38 + (i % 4) * 0.31,
          0.56 * Math.sin(i * 2.4),
          0.095,
          0.64,
          '#482b32',
          '#948084',
          -0.18,
        );
      scar.smoke = decal(g.build(), 'smoke', at, r);
      scar.smoke.material.opacity = 0.23;
      parent.add(scar.smoke);
    }
    this.scars.push(scar);
  }
  private erase(i: number) {
    const scar = this.scars[i];
    if (!scar) return;
    for (const mesh of [scar.mark, scar.smoke])
      if (mesh) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    this.scars.splice(i, 1);
  }
  tick(dt: number) {
    if (this.burst) {
      this.remaining -= dt;
      if (this.remaining <= 0) this.release();
      else this.burst.intensity = this.peak * (this.remaining / this.life) ** 2;
    }
    if (this.tints.length) {
      this.pulseTime += dt;
      const t = this.pulseTime / this.pulseDuration;
      if (t >= 1) this.restore();
      else {
        const strength = smoothstep(t, 0, 0.16) * (1 - smoothstep(t, 0.4, 1));
        for (const o of this.tints) o.color.lerpColors(o.base, o.target, strength);
      }
    }
    for (let i = this.scars.length - 1; i >= 0; i--) {
      const scar = this.scars[i] as Scar;
      scar.age += dt;
      const t = scar.age / scar.duration;
      if (t >= 1) {
        this.erase(i);
        continue;
      }
      scar.mark.material.opacity = 0.85 * (1 - smoothstep(t, 0.08, 1));
      if (scar.smoke) {
        scar.smoke.position.y = scar.mark.position.y + t * 2;
        scar.smoke.rotation.y = t * 3;
        scar.smoke.material.opacity = 0.23 * (1 - t) ** 2;
      }
    }
  }
  cancel() {
    this.release();
    this.restore();
    while (this.scars.length) this.erase(this.scars.length - 1);
  }
}
