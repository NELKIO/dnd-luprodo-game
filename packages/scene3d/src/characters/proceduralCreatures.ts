/**
 * Articulated procedural 3D creatures for:
 * - Polymorph & Moon Druid L6+ Beast Forms (`polarBear`, `brownBear`, `giantApe`, `giantCrocodile`,
 *   `giantEagle`, `sheep`, `frog`, `trex`, `tyrannosaurusRex`, `giantConstrictor`),
 * - All 9 Level 2–4 Summons (`guardianOfFaith`, `faithfulHound`, `giantInsect`, `aberrantSpirit`,
 *   `constructSpirit`, `elementalSpirit`, `bestialSpirit`, `feySpirit`, `undeadSpirit`).
 *
 * Designed for GPU efficiency (shared low-poly primitives, small mesh counts, zero per-frame allocations)
 * and crisp isometric HD-2D dark-fantasy readability, with full material/geometry disposal.
 */
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeSimple } from '../buildMap';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { cloneSurface } from '../materials/surfaces';
import { SpellGeometry, sanitizeGeometryNormals, TAU } from '../vfx/spellGeometry';
import {
  type AnimState,
  type BaseState,
  type CharacterAnimator,
  type PlayHandle,
  PROCEDURAL_ANIM_STATES,
  type ProceduralOverlaySample,
  sampleProceduralOverlay,
} from './animator';
import { createCharacterCollider } from './collider';
import { legendaryAura } from './legendaryAura';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { contour, gem, pivot, Relief, reliefMount, rock, sail, sweep } from './relief';

export type ProceduralBeastForm =
  | 'polarBear'
  | 'brownBear'
  | 'giantApe'
  | 'giantCrocodile'
  | 'giantEagle'
  | 'sheep'
  | 'frog'
  | 'trex'
  | 'tyrannosaurusRex'
  | 'giantConstrictor';

export type ProceduralSummonId =
  | 'guardianOfFaith'
  | 'faithfulHound'
  | 'giantInsect'
  | 'aberrantSpirit'
  | 'constructSpirit'
  | 'elementalSpirit'
  | 'bestialSpirit'
  | 'feySpirit'
  | 'undeadSpirit'
  | 'pactFamiliar'
  | 'pactFamiliarInvested'
  | 'primalBeastLand'
  | 'primalBeastLandTrained'
  | 'phantasmalBeast'
  | 'youngObsidianDragon'
  | 'draconicSpirit'
  | 'arcaneHand'
  | 'animatedObjectSwarm'
  | 'celestialSpirit'
  | 'illusoryDouble'
  | 'zombie'
  | 'phantasmalFey';

const SUMMON_ALIASES: Readonly<Record<string, ProceduralSummonId>> = {
  youngObsidianDragon: 'youngObsidianDragon',
  obsidianDragon: 'youngObsidianDragon',
  'proc:obsidianDragon': 'youngObsidianDragon',
  'proc:dragonObsidian': 'youngObsidianDragon',
  draconicSpirit: 'draconicSpirit',
  celestialSpirit: 'celestialSpirit',
  animatedObjectSwarm: 'animatedObjectSwarm',
  arcaneHand: 'arcaneHand',
  illusoryDouble: 'illusoryDouble',
  zombie: 'zombie',
  guardianOfFaith: 'guardianOfFaith',
  'guardian-of-faith': 'guardianOfFaith',
  faithfulHound: 'faithfulHound',
  'faithful-hound': 'faithfulHound',
  giantInsect: 'giantInsect',
  'giant-insect': 'giantInsect',
  aberrantSpirit: 'aberrantSpirit',
  'aberrant-spirit': 'aberrantSpirit',
  constructSpirit: 'constructSpirit',
  'construct-spirit': 'constructSpirit',
  elementalSpirit: 'elementalSpirit',
  'elemental-spirit': 'elementalSpirit',
  bestialSpirit: 'bestialSpirit',
  'bestial-spirit': 'bestialSpirit',
  feySpirit: 'feySpirit',
  'fey-spirit': 'feySpirit',
  undeadSpirit: 'undeadSpirit',
  'undead-spirit': 'undeadSpirit',
  pactFamiliar: 'pactFamiliar',
  'pact-familiar': 'pactFamiliar',
  pactFamiliarInvested: 'pactFamiliarInvested',
  'pact-familiar-invested': 'pactFamiliarInvested',
  primalBeastLand: 'primalBeastLand',
  'primal-beast-land': 'primalBeastLand',
  primalBeastLandTrained: 'primalBeastLandTrained',
  'primal-beast-land-trained': 'primalBeastLandTrained',
  phantasmalBeast: 'phantasmalBeast',
  'phantasmal-beast': 'phantasmalBeast',
  phantasmalFey: 'phantasmalFey',
  'phantasmal-fey': 'phantasmalFey',
};

export function proceduralSummonIdOf(
  c: Pick<Creature, 'modelKey'> & { templateId?: string },
): ProceduralSummonId | null {
  if (c.templateId && Object.hasOwn(SUMMON_ALIASES, c.templateId)) {
    return SUMMON_ALIASES[c.templateId] as ProceduralSummonId;
  }
  const key = c.modelKey?.replace(/^proc:summon:/, '');
  if (key && Object.hasOwn(SUMMON_ALIASES, key)) {
    return SUMMON_ALIASES[key] as ProceduralSummonId;
  }
  return null;
}

export const PROCEDURAL_BEAST_DEFS: Record<ProceduralBeastForm, CharacterDef & { height: number }> = {
  polarBear: { base: 'proc:beast:polarBear', rig: 'procedural', scale: 1, radius: 0.68, height: 1.55 },
  brownBear: { base: 'proc:beast:brownBear', rig: 'procedural', scale: 1, radius: 0.64, height: 1.48 },
  giantApe: { base: 'proc:beast:giantApe', rig: 'procedural', scale: 1, radius: 0.86, height: 2.45 },
  giantCrocodile: { base: 'proc:beast:giantCrocodile', rig: 'procedural', scale: 1, radius: 0.85, height: 0.96 },
  giantEagle: { base: 'proc:beast:giantEagle', rig: 'procedural', scale: 1, radius: 0.72, height: 1.95 },
  sheep: { base: 'proc:beast:sheep', rig: 'procedural', scale: 1, radius: 0.36, height: 0.78 },
  frog: { base: 'proc:beast:frog', rig: 'procedural', scale: 1, radius: 0.28, height: 0.44 },
  trex: { base: 'proc:beast:trex', rig: 'procedural', scale: 1, radius: 0.9, height: 2.55 },
  tyrannosaurusRex: { base: 'proc:beast:tyrannosaurusRex', rig: 'procedural', scale: 1, radius: 0.9, height: 2.55 },
  giantConstrictor: { base: 'proc:beast:giantConstrictor', rig: 'procedural', scale: 1, radius: 0.78, height: 1.85 },
};

export const PROCEDURAL_SUMMON_DEFS: Record<ProceduralSummonId, CharacterDef & { height: number }> = {
  youngObsidianDragon: { base: 'proc:dragonObsidian', rig: 'procedural', scale: 1, radius: 0.97, height: 2.7 },
  draconicSpirit: { base: 'proc:summon:draconicSpirit', rig: 'procedural', scale: 1, radius: 0.9, height: 2.7 },
  arcaneHand: { base: 'proc:summon:arcaneHand', rig: 'procedural', scale: 1, radius: 0.78, height: 2.24 },
  animatedObjectSwarm: {
    base: 'proc:summon:animatedObjectSwarm',
    rig: 'procedural',
    scale: 1,
    radius: 0.68,
    height: 1.75,
  },
  illusoryDouble: { base: 'proc:summon:illusoryDouble', rig: 'procedural', scale: 1, radius: 0.4, height: 1.85 },
  celestialSpirit: { base: 'proc:summon:celestialSpirit', rig: 'procedural', scale: 1, radius: 0.58, height: 2.42 },
  zombie: { base: 'proc:summon:zombie', rig: 'procedural', scale: 1, radius: 0.44, height: 1.65 },
  guardianOfFaith: { base: 'proc:summon:guardianOfFaith', rig: 'procedural', scale: 1, radius: 0.64, height: 2.38 },
  faithfulHound: { base: 'proc:summon:faithfulHound', rig: 'procedural', scale: 1, radius: 0.48, height: 1.05 },
  giantInsect: { base: 'proc:summon:giantInsect', rig: 'procedural', scale: 1, radius: 0.68, height: 1.38 },
  aberrantSpirit: { base: 'proc:summon:aberrantSpirit', rig: 'procedural', scale: 1, radius: 0.5, height: 2.1 },
  constructSpirit: { base: 'proc:summon:constructSpirit', rig: 'procedural', scale: 1, radius: 0.54, height: 2.08 },
  elementalSpirit: { base: 'proc:summon:elementalSpirit', rig: 'procedural', scale: 1, radius: 0.56, height: 2.18 },
  bestialSpirit: { base: 'proc:summon:bestialSpirit', rig: 'procedural', scale: 1, radius: 0.42, height: 0.96 },
  feySpirit: { base: 'proc:summon:feySpirit', rig: 'procedural', scale: 1, radius: 0.38, height: 1.58 },
  undeadSpirit: { base: 'proc:summon:undeadSpirit', rig: 'procedural', scale: 1, radius: 0.46, height: 1.92 },
  pactFamiliar: { base: 'proc:summon:pactFamiliar', rig: 'procedural', scale: 1, radius: 0.28, height: 0.88 },
  pactFamiliarInvested: {
    base: 'proc:summon:pactFamiliarInvested',
    rig: 'procedural',
    scale: 1,
    radius: 0.32,
    height: 1.18,
  },
  primalBeastLand: { base: 'proc:summon:primalBeastLand', rig: 'procedural', scale: 1, radius: 0.48, height: 1.12 },
  primalBeastLandTrained: {
    base: 'proc:summon:primalBeastLandTrained',
    rig: 'procedural',
    scale: 1,
    radius: 0.52,
    height: 1.24,
  },
  phantasmalBeast: { base: 'proc:summon:phantasmalBeast', rig: 'procedural', scale: 1, radius: 0.4, height: 0.92 },
  phantasmalFey: { base: 'proc:summon:phantasmalFey', rig: 'procedural', scale: 1, radius: 0.36, height: 1.38 },
};

interface FadeMatEntry {
  mat: THREE.Material;
  baseOpacity: number;
  baseEmissiveIntensity: number;
}

export interface CreatureRigParts {
  body: THREE.Object3D;
  baseY: number;
  head?: THREE.Object3D;
  jaw?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  legs?: { hip: THREE.Group; phase: number }[];
  coils?: THREE.Object3D;
  leftWing?: THREE.Object3D;
  rightWing?: THREE.Object3D;
  tail?: THREE.Object3D;
  halo?: THREE.Object3D;
  mantle?: THREE.Object3D;
  aura?: ReturnType<typeof legendaryAura>;
  /** Model-specific secondary motion, sampled from the same clock as the main pose. */
  animateDetails?: (seconds: number) => void;
  tentacles?: THREE.Object3D[];
  gears?: THREE.Object3D[];
  gearSpeed?: number;
  hoverAmp?: number;
  wingSpeed?: number;
  spectral?: boolean;
  /** Only rigs whose unanimated sibling meshes can be baked into the pivot. */
  batchRigid?: boolean;
  fadeMats: FadeMatEntry[];
}

/** Each foot swings about its own attachment; diagonal pairs share a phase. */
export function legPivot(parts: CreatureRigParts, x: number, y: number, z = 0, alternate = false, parent = parts.body) {
  const hip = pivot(parent, x, y, z);
  hip.name = `${parts.body.name}:hip:${x}:${z}`;
  parts.legs ??= [];
  parts.legs.push({ hip, phase: (x < 0 ? -1 : 1) * (alternate ? -1 : 1) });
  return hip;
}

/** Put the yaw axis at the base of a centred, Y-aligned tail, before its authored pitch. */
export function tailPivot(parts: CreatureRigParts, mesh: THREE.Mesh, length: number) {
  const offset = new THREE.Vector3(0, length / 2, 0).applyQuaternion(mesh.quaternion);
  const base = mesh.position.clone().sub(offset);
  parts.tail = pivot(parts.body, base.x, base.y, base.z);
  parts.tail.add(mesh);
  mesh.position.copy(offset);
}

interface ProcOneShot {
  state: AnimState;
  elapsed: number;
  duration: number;
  impactAt: number;
  timeScale: number;
  variant: number;
  fired: boolean;
  resolveImpact: () => void;
  resolveDone: () => void;
}

/** Exact contact in model space, independent of the entity's world pose, scale or
 * elevation. Sample only once per fall, after freezing the secondary pivots. */
function floorOffset(body: THREE.Object3D): number {
  const local = new THREE.Matrix4();
  let lowest = Infinity;
  body.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    local.identity();
    for (let node: THREE.Object3D | null = mesh; node && node !== body.parent; node = node.parent) {
      node.updateMatrix();
      local.premultiply(node.matrix);
    }
    const e = local.elements;
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      lowest = Math.min(lowest, e[1] * p.getX(i) + e[5] * p.getY(i) + e[9] * p.getZ(i) + e[13]);
    }
  });
  return Number.isFinite(lowest) ? -lowest : 0;
}

/** Articulated procedural animator for all stylized beasts & summons. */
export class ProceduralCreatureAnimator implements CharacterAnimator {
  private base: BaseState = 'idle';
  private current: AnimState = 'idle';
  private oneShot: ProcOneShot | null = null;
  private clock = 0;
  private lean = 0;
  private stride = 0;
  private resting: 'dead' | 'downed' | null = null;
  private restY = 0;
  private readonly sample: ProceduralOverlaySample = { dy: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 };
  locomotionScale = 1;

  constructor(private readonly parts: CreatureRigParts) {
    this.applyPose();
  }

  get state(): AnimState {
    return this.current;
  }
  get baseState(): BaseState {
    return this.base;
  }
  get busy(): boolean {
    return this.oneShot !== null;
  }
  has(_s: AnimState | 'downedLoop' | 'deadPose'): boolean {
    return true;
  }

  setBase(b: BaseState, opts: { instant?: boolean } = {}): void {
    this.base = b;
    if (!this.oneShot) {
      this.current = b === 'dead' ? 'death' : (b as AnimState);
      if (opts.instant) {
        this.lean = this.travelLean();
        this.applyPose();
      }
    }
  }

  setLocomotionScale(k: number): void {
    this.locomotionScale = Number.isFinite(k) ? Math.max(0.2, k) : 1;
  }

  play(s: AnimState, opts: { variant?: number; timeScale?: number } = {}): PlayHandle {
    if (s === 'idle' || s === 'walk' || s === 'run') {
      this.setBase(s);
      return { impact: Promise.resolve(), done: Promise.resolve() };
    }
    this.finishPending();
    let resolveImpact!: () => void;
    let resolveDone!: () => void;
    const impact = new Promise<void>((r) => {
      resolveImpact = r;
    });
    const done = new Promise<void>((r) => {
      resolveDone = r;
    });
    const isAttack =
      s === 'attack_melee' ||
      s === 'attack_heavy' ||
      s === 'attack_ranged' ||
      s === 'smite_cleave' ||
      s === 'beast_roar';
    const duration = isAttack
      ? 0.56
      : s === 'cast' || s === 'channel' || s === 'elemental_burst'
        ? 0.62
        : s === 'death'
          ? 0.52
          : s === 'spawn'
            ? 0.45
            : s === 'phase_blink'
              ? 0.42
              : 0.36;
    const impactAt = isAttack ? duration * 0.42 : s === 'death' ? duration * 0.35 : duration * 0.45;
    this.oneShot = {
      state: s,
      elapsed: 0,
      duration,
      impactAt,
      timeScale: Number.isFinite(opts.timeScale) ? Math.max(0.1, opts.timeScale ?? 1) : 1,
      variant: opts.variant ?? 0,
      fired: false,
      resolveImpact,
      resolveDone,
    };
    this.current = s;
    this.applyPose();
    return { impact, done };
  }

  private finishPending(): void {
    const o = this.oneShot;
    if (!o) return;
    this.oneShot = null;
    o.resolveImpact();
    o.resolveDone();
  }

  private travelLean(): number {
    const pitch = this.parts.coils ? 0 : (this.parts.legs?.length ?? 0) > 2 ? 0.035 : 0.18;
    return this.base === 'run' ? pitch : this.base === 'walk' ? pitch * 0.5 : 0;
  }

  private setFade(opacityScale: number, glowBoost: number): void {
    const mats = this.parts.fadeMats;
    for (let i = 0; i < mats.length; i++) {
      const entry = mats[i] as FadeMatEntry;
      if (entry.mat.transparent) entry.mat.opacity = entry.baseOpacity * opacityScale;
      const em = entry.mat as THREE.Material & { emissiveIntensity?: number };
      if (typeof em.emissiveIntensity === 'number') {
        em.emissiveIntensity = entry.baseEmissiveIntensity * glowBoost;
      }
    }
  }

  private collapse(dead: boolean, u: number): void {
    const p = this.parts;
    if (p.halo) p.halo.visible = false;
    p.aura?.update(this.clock, false);
    if (dead && p.spectral) {
      p.body.position.set(0, p.baseY + u * 1.1, 0);
      p.body.rotation.set(0.12 * u, u * Math.PI * 1.8, 0);
      p.body.scale.setScalar(u === 1 ? 0.001 : 1 - 0.85 * u * u);
      this.setFade(1 - u, u === 1 ? 0 : 1 + 0.7 * u);
      return;
    }
    const target = dead ? 'dead' : 'downed';
    if (this.resting !== target) {
      this.resting = target;
      // Fold the wings along the spine; an outstretched wing would prop the
      // whole body up on its tip instead of settling on a flank.
      if (p.leftWing) p.leftWing.rotation.set(0, -1.42, 0);
      if (p.rightWing) p.rightWing.rotation.set(0, 1.42, 0);
      p.body.position.set(0, 0, 0);
      this.tilt(dead, 1);
      this.restY = floorOffset(p.body);
    }
    const fall = Math.sin(u * Math.PI * 0.5);
    this.tilt(dead, fall);
    p.body.position.set(0, THREE.MathUtils.lerp(p.baseY, this.restY, fall), 0);
    this.setFade(1, dead ? 1 - fall : 1);
  }

  private tilt(dead: boolean, fall: number): void {
    const { body } = this.parts;
    body.rotation.set(dead ? 0 : 0.24 * fall, 0, (dead ? 1.45 : 0.42) * fall);
    body.scale.set(1, 1 - (dead ? 0.15 : 0.4) * fall, 1);
  }

  private applyPose(): void {
    const p = this.parts;
    const o = this.oneShot;
    if (o?.state === 'death' || o?.state === 'downed') {
      this.collapse(o.state === 'death', THREE.MathUtils.clamp(o.elapsed / o.duration, 0, 1));
      return;
    }
    if (this.base === 'dead' || this.base === 'downed') {
      this.collapse(this.base === 'dead', 1);
      return;
    }
    this.resting = null;
    const t = this.clock;
    const hoverAmp = p.hoverAmp ?? 0.04;
    p.animateDetails?.(t);
    p.aura?.update(t, true);
    if (p.mantle) {
      p.mantle.rotation.x = 0.26 + 0.084 * Math.sin(t * 1.84) + this.lean;
      p.mantle.rotation.z = 0.064 * Math.sin(t * 1.42);
    }

    if (p.halo) {
      p.halo.rotation.y = t * 1.1;
      const hs = 1 + 0.05 * Math.sin(t * 2.8);
      p.halo.scale.setScalar(hs);
      p.halo.visible = true;
    }
    if (p.gears) {
      for (let i = 0; i < p.gears.length; i++) {
        (p.gears[i] as THREE.Object3D).rotation.z = t * (p.gearSpeed ?? 1.8) * (i % 2 === 0 ? 1 : -1);
      }
    }
    if (p.tentacles) {
      for (let i = 0; i < p.tentacles.length; i++) {
        const tn = p.tentacles[i] as THREE.Object3D;
        tn.rotation.x = Math.sin(t * 3.1 + i * 1.1) * 0.28;
        tn.rotation.z = Math.cos(t * 2.5 + i * 1.4) * 0.24;
      }
    }
    const fast = this.base === 'run';
    const moving = !o && (fast || this.base === 'walk');
    const swing = moving ? Math.sin(this.stride) : 0;
    const lift = moving ? Math.cos(this.stride) : 0;
    if (p.legs) {
      for (let i = 0; i < p.legs.length; i++) {
        const { hip, phase } = p.legs[i] as (typeof p.legs)[number];
        hip.rotation.x = swing * phase * (fast ? 0.52 : 0.34);
        // Compress only the recovering limb at mid-swing; never move its root.
        hip.scale.y = 1 - Math.max(0, -lift * phase) * (fast ? 0.16 : 0.1);
      }
    }
    if (p.coils) {
      p.coils.rotation.y = 0.24 * swing;
      p.coils.scale.set(1 + 0.09 * lift, 1, 1 - 0.09 * lift);
    }
    if (p.tail) p.tail.rotation.y = Math.sin(t * 2.8) * 0.24 - 0.19 * swing;

    const wingFreq = (p.wingSpeed ?? 4.2) * (this.base === 'run' ? 1.7 : this.base === 'walk' ? 1.3 : 1);
    const wingBeat = Math.sin(t * wingFreq) * (p.aura ? 0.23 : 0.32);
    const sweep = p.aura ? 0.08 * Math.sin(t * wingFreq - 1.1) : 0;
    if (p.leftWing) p.leftWing.rotation.y = -sweep;
    if (p.rightWing) p.rightWing.rotation.y = sweep;
    if (p.leftWing) p.leftWing.rotation.z = 0.22 + wingBeat;
    if (p.rightWing) p.rightWing.rotation.z = -0.22 - wingBeat;

    // Reset sub-limbs to neutral before applying base / one-shot pose.
    if (p.jaw) {
      const bite = this.oneShot;
      const opening =
        bite &&
        (bite.state === 'beast_roar' ||
          bite.state === 'attack_heavy' ||
          bite.state === 'attack_melee' ||
          bite.state === 'cast')
          ? Math.sin((Math.PI * bite.elapsed) / bite.duration)
          : 0;
      p.jaw.rotation.x = 0.14 + 0.034 * Math.sin(t * 2.4) + opening * 0.38;
    }
    if (p.head) p.head.rotation.set(Math.sin(t * 1.8) * 0.05, Math.sin(t * 1.1) * 0.08, 0);
    if (p.leftArm) p.leftArm.rotation.set(0, 0, 0);
    if (p.rightArm) p.rightArm.rotation.set(0, 0, 0);

    if (o) {
      const u = THREE.MathUtils.clamp(o.elapsed / o.duration, 0, 1);
      if (o.state === 'spawn') {
        const ease = 1 - (1 - u) ** 3;
        p.body.position.set(0, p.baseY * ease, 0);
        p.body.rotation.set(0, (1 - ease) * TAU, 0);
        p.body.scale.setScalar(0.18 + 0.82 * ease);
        this.setFade(ease, 1 + 0.9 * (1 - ease));
        return;
      }
      if (PROCEDURAL_ANIM_STATES.has(o.state)) {
        const s = sampleProceduralOverlay(o.state, u, this.sample);
        p.body.position.set(0, p.baseY + s.dy, 0);
        p.body.rotation.set(s.rx, s.ry, s.rz);
        p.body.scale.set(s.sx, s.sy, s.sz);
        if (o.state === 'channel') {
          const raise = Math.sin(Math.PI * u);
          if (p.leftArm) p.leftArm.rotation.set(-1.22 * raise, 0, -0.43 * raise);
          if (p.rightArm) p.rightArm.rotation.set(-1.22 * raise, 0, 0.43 * raise);
        }
        if (o.state === 'beast_roar' && p.head) {
          p.head.rotation.x = -0.35 * Math.sin(Math.PI * u);
        }
        if (o.state === 'smite_cleave' && p.rightArm) {
          p.rightArm.rotation.x = u < 0.4 ? -1.4 * (u / 0.4) : THREE.MathUtils.lerp(-1.4, 1.25, (u - 0.4) / 0.6);
        }
        this.setFade(1, 1 + 0.55 * Math.sin(Math.PI * u));
        return;
      }
      if (o.state === 'cast' || o.state === 'attack_ranged') {
        const spell = o.state === 'cast';
        const hit = o.impactAt / o.duration;
        const ease = THREE.MathUtils.smoothstep;
        const raise = ease(u, 0, hit * 0.72) * (1 - ease(u, hit + 0.13, 1));
        const thrust = ease(u, hit * 0.7, hit) * (1 - ease(u, hit, 0.78));
        p.body.position.set(0, p.baseY + (spell ? 0.09 : 0.025) * raise, 0.08 * thrust);
        p.body.rotation.set(-0.1 * raise + 0.08 * thrust, (spell ? 0.09 : 0.24) * (raise - thrust), 0);
        p.body.scale.setScalar(1);
        if (p.head) p.head.rotation.x += -0.12 * raise + 0.19 * thrust;
        if (p.leftArm)
          p.leftArm.rotation.set(-(spell ? 1.36 : 0.62) * raise + 0.23 * thrust, 0, -0.22 * (raise - thrust));
        if (p.rightArm) p.rightArm.rotation.set(-1.45 * raise + 0.35 * thrust, 0, 0.2 * (raise - thrust));
        this.setFade(1, 1 + (spell ? 0.65 : 0.25) * raise + 0.65 * thrust);
        return;
      }
      if (o.state === 'attack_melee' || o.state === 'attack_heavy') {
        const heavy = o.state === 'attack_heavy';
        const side = o.variant % 2 === 0 ? 1 : -1;
        if (u < 0.36) {
          const k = Math.sin((u / 0.36) * Math.PI * 0.5);
          p.body.position.set(0, p.baseY + (heavy ? 0.18 : 0.08) * k, -0.18 * k);
          p.body.rotation.set(-0.24 * k, -0.22 * side * k, 0);
          p.body.scale.set(1 - 0.04 * k, 1 + 0.08 * k, 1 - 0.04 * k);
          if (p.rightArm) p.rightArm.rotation.x = -1.25 * k;
          if (p.leftArm) p.leftArm.rotation.x = -0.65 * k;
          if (p.head) p.head.rotation.x = -0.22 * k;
        } else if (u < 0.68) {
          const k = Math.sin(((u - 0.36) / 0.32) * Math.PI * 0.5);
          p.body.position.set(
            0,
            p.baseY + THREE.MathUtils.lerp(heavy ? 0.18 : 0.08, -0.02, k),
            THREE.MathUtils.lerp(-0.18, 0.36, k),
          );
          p.body.rotation.set(THREE.MathUtils.lerp(-0.24, 0.32, k), THREE.MathUtils.lerp(-0.22, 0.28, k) * side, 0);
          p.body.scale.set(1 + 0.06 * k, 1 - 0.05 * k, 1 + 0.08 * k);
          if (p.rightArm) p.rightArm.rotation.x = THREE.MathUtils.lerp(-1.25, 1.35, k);
          if (p.leftArm) p.leftArm.rotation.x = THREE.MathUtils.lerp(-0.65, 0.7, k);
          if (p.head) p.head.rotation.x = THREE.MathUtils.lerp(-0.22, 0.26, k);
        } else {
          const k = (u - 0.68) / 0.32;
          const ease = 1 - (1 - k) * (1 - k);
          p.body.position.set(0, p.baseY, 0.36 * (1 - ease));
          p.body.rotation.set(0.32 * (1 - ease), 0.28 * side * (1 - ease), 0);
          p.body.scale.setScalar(1);
          if (p.rightArm) p.rightArm.rotation.x = 1.35 * (1 - ease);
          if (p.leftArm) p.leftArm.rotation.x = 0.7 * (1 - ease);
        }
        this.setFade(1, 1 + 0.45 * Math.sin(Math.PI * u));
        return;
      }
      // hit / dodge / rally / guard / invoke / jump / interact
      const pulse = Math.sin(u * Math.PI);
      const back = o.state === 'hit' || o.state === 'dodge' ? -0.18 : 0;
      p.body.position.set(0, p.baseY + (o.state === 'jump' ? 0.35 : 0.08) * pulse, back * pulse);
      p.body.rotation.set((o.state === 'hit' ? -0.25 : 0.1) * pulse, (o.state === 'dodge' ? 0.45 : 0) * pulse, 0);
      p.body.scale.setScalar(1);
      this.setFade(1, 1 + 0.25 * pulse);
      return;
    }

    this.setFade(1, 1);
    p.body.scale.setScalar(1);

    if (moving) {
      const bounce = p.coils
        ? 0
        : p.legs
          ? Math.abs(lift) * (fast ? 0.043 : 0.021)
          : Math.abs(swing) * (fast ? 0.14 : 0.08);
      p.body.position.set(p.coils ? 0.13 * swing : 0, p.baseY + bounce, 0);
      p.body.rotation.set(this.lean, p.coils ? -0.14 * swing : 0, swing * (p.legs || p.coils ? 0.034 : 0.07));
      if (p.leftArm) p.leftArm.rotation.x = swing * 0.48;
      // A single arm pivot may carry the entire two-handed shoulder yoke.
      if (p.rightArm) p.rightArm.rotation.x = -swing * (p.leftArm ? 0.48 : 0.14);
      return;
    }

    // Idle breathing / hovering.
    const breathe = p.aura ? Math.sin(t * 1.78) * 0.82 + 0.18 * Math.sin(t * 3.56) : Math.sin(t * 2.4);
    p.body.position.set(0, p.baseY + breathe * hoverAmp, 0);
    p.body.rotation.set(this.lean + Math.sin(t * 1.9) * 0.025, 0, Math.sin(t * 1.4) * 0.02);
    p.body.scale.set(1 + breathe * 0.015, 1 + breathe * 0.02, 1 + breathe * 0.015);
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    this.lean = THREE.MathUtils.damp(this.lean, this.travelLean(), 10, dt);
    this.clock += dt;
    if (this.base === 'run' || this.base === 'walk') {
      this.stride = (this.stride + dt * (this.base === 'run' ? 9.2 : 6.2) * this.locomotionScale) % TAU;
    }
    const o = this.oneShot;
    if (o) {
      o.elapsed += dt * o.timeScale;
      if (!o.fired && o.elapsed >= o.impactAt) {
        o.fired = true;
        o.resolveImpact();
      }
      if (o.elapsed >= o.duration) {
        this.oneShot = null;
        if (o.state === 'death') {
          this.base = 'dead';
          this.current = 'death';
        } else if (o.state === 'downed') {
          this.base = 'downed';
          this.current = 'downed';
        } else {
          this.current = this.base === 'dead' ? 'death' : (this.base as AnimState);
        }
        this.applyPose();
        o.resolveImpact();
        o.resolveDone();
        return;
      }
    }
    this.applyPose();
  }

  dispose(): void {
    this.finishPending();
    this.parts.aura?.dispose();
    this.parts.aura = undefined;
  }
}

// ─── Builder helpers ──────────────────────────────────────────────────────────

export interface Builder {
  trackGeo<T extends THREE.BufferGeometry>(g: T): T;
  trackMat<T extends THREE.Material>(m: T, baseOpacity?: number, baseEmissiveIntensity?: number): T;
  mat(opts: {
    color: string;
    emissive?: string;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
    opacity?: number;
    transparent?: boolean;
    side?: THREE.Side;
    depthWrite?: boolean;
    vfx?: boolean;
    kind?: MaterialKind;
  }): THREE.Material;
  mesh(
    parent: THREE.Object3D,
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos?: [number, number, number],
    rot?: [number, number, number],
    outline?: boolean,
  ): THREE.Mesh;
  finalize(id: string, key: string, def: CharacterDef, height: number, parts: CreatureRigParts): CharacterView;
}

export function makeBuilder(
  mats: MaterialFactory,
  keyPrefix: string,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): { model: THREE.Group; body: THREE.Group; b: Builder } {
  const geometries = new Set<THREE.BufferGeometry>();
  const ownedMaterials: THREE.Material[] = [];
  const fadeMats: FadeMatEntry[] = [];
  const meshes: THREE.Mesh[] = [];
  const model = new THREE.Group();
  model.name = `model:${keyPrefix}`;
  const body = new THREE.Group();
  body.name = `${keyPrefix}:body`;
  model.add(body);

  const b: Builder = {
    trackGeo<T extends THREE.BufferGeometry>(g: T): T {
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      sanitizeGeometryNormals(g);
      geometries.add(g);
      return g;
    },
    trackMat<T extends THREE.Material>(m: T, baseOpacity = 1, baseEmissiveIntensity = 0): T {
      ownedMaterials.push(m);
      fadeMats.push({ mat: m, baseOpacity, baseEmissiveIntensity });
      return m;
    },
    mat(opts) {
      const safeEm = opts.emissive
        ? Math.max(0, Math.min(4, Number.isFinite(opts.emissiveIntensity ?? 1) ? (opts.emissiveIntensity ?? 1) : 1))
        : 0;
      const m = cloneSurface(
        mats.get({
          kind: opts.kind ?? (opts.vfx ? 'vfx' : 'character'),
          color: opts.color,
          ...(opts.emissive ? { emissive: opts.emissive, emissiveIntensity: safeEm } : {}),
          roughness: THREE.MathUtils.clamp(opts.roughness ?? 0.72, 0.08, 1),
          ...(opts.metalness !== undefined ? { metalness: THREE.MathUtils.clamp(opts.metalness, 0, 1) } : {}),
          ...(opts.transparent ? { transparent: true, opacity: opts.opacity ?? 0.85 } : {}),
          ...(opts.side !== undefined ? { side: opts.side } : {}),
        }),
      );
      if (opts.transparent) {
        m.transparent = true;
        m.opacity = opts.opacity ?? 0.85;
        m.depthWrite = opts.depthWrite ?? false;
      } else if (opts.depthWrite !== undefined) {
        m.depthWrite = opts.depthWrite;
      }
      const em = m as THREE.Material & { emissiveIntensity?: number };
      if (opts.emissive && typeof em.emissiveIntensity === 'number') em.emissiveIntensity = safeEm;
      ownedMaterials.push(m);
      fadeMats.push({ mat: m, baseOpacity: opts.opacity ?? 1, baseEmissiveIntensity: safeEm });
      return m;
    },
    mesh(parent, name, geo, mat, pos, rot, outline = true) {
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();
      sanitizeGeometryNormals(geo);
      geometries.add(geo);
      const m = new THREE.Mesh(geo, mat);
      m.name = `${keyPrefix}:${name}`;
      if (pos) m.position.set(pos[0], pos[1], pos[2]);
      if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
      m.castShadow = outline;
      m.receiveShadow = !mat.transparent;
      m.frustumCulled = false;
      parent.add(m);
      if (outline) {
        meshes.push(m);
      }
      return m;
    },
    finalize(id, key, def, height, parts) {
      // Only bake opaque, single-colour siblings of a rigid pivot. Never consume a
      // moving mesh (notably gear and tail pivots), a colour relief, or a child rig.
      if (parts.batchRigid && !parts.animateDetails) {
        const moving = new Set([
          parts.head,
          parts.leftArm,
          parts.rightArm,
          parts.leftWing,
          parts.rightWing,
          parts.tail,
          parts.jaw,
          parts.mantle,
          parts.halo,
          ...(parts.gears ?? []),
          ...(parts.tentacles ?? []),
        ]);
        const batches = new Map<string, THREE.Mesh[]>();
        for (const m of meshes) {
          if (
            moving.has(m) ||
            m.children.length ||
            Array.isArray(m.material) ||
            m.material.transparent ||
            m.geometry.hasAttribute('color')
          )
            continue;
          const id = `${m.parent?.id}:${m.material.id}`;
          const batch = batches.get(id) ?? [];
          batch.push(m);
          batches.set(id, batch);
        }
        for (const batch of batches.values()) {
          const first = batch[0];
          if (!first || batch.length < 2) continue;
          // Keep the first part's local anchor (e.g. the upper canine) intact.
          first.updateMatrix();
          const toLocal = first.matrix.clone().invert();
          const combined = mergeSimple(
            batch.map((m) => {
              m.updateMatrix();
              geometries.delete(m.geometry);
              if (m !== first) {
                m.removeFromParent();
                meshes.splice(meshes.indexOf(m), 1);
              }
              return m.geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, m.matrix));
            }),
          );
          first.geometry = b.trackGeo(combined);
        }
      }
      // The final rig type is known here, before registration and the first draw.
      // These are rig-owned copies, never the material factory's shared originals.
      if (parts.spectral) {
        for (const { mat } of fadeMats) {
          mat.transparent = true;
          mat.depthWrite = false;
          mat.forceSinglePass = true;
        }
      }
      for (const m of meshes) onMesh?.('character', m);
      parts.fadeMats = fadeMats;
      // Epic rigs are scaled by the model node. Normalize once here so overlays don't scale twice.
      if (key.startsWith('summon:')) parts.aura = legendaryAura(body, key.slice(7), height / model.scale.y);
      if (key.startsWith('beast:')) {
        const template = `poly${key.charAt(6).toUpperCase()}${key.slice(7)}`;
        parts.aura = legendaryAura(body, template, height / model.scale.y);
      }
      const root = new THREE.Group();
      root.name = `entity:${id}:${key}`;
      root.add(model);

      const { collider, releaseCollider } = createCharacterCollider(def.radius, height, `collider:${id}:${key}`);
      root.add(collider);

      const animator = new ProceduralCreatureAnimator(parts);
      animator.setBase('idle', { instant: true });
      animator.update(0);

      return {
        id,
        key,
        def,
        root,
        model,
        animator,
        equipment: null,
        collider,
        meshes,
        height,
        dispose() {
          animator.dispose();
          releaseCollider();
          for (const g of geometries) g.dispose();
          geometries.clear();
          for (const m of ownedMaterials) m.dispose();
          ownedMaterials.length = 0;
        },
      };
    },
  };

  return { model, body, b };
}

export function addRuneRing(
  b: Builder,
  parent: THREE.Object3D,
  radius: number,
  color: string,
  innerColor: string,
): THREE.Group {
  const halo = new THREE.Group();
  halo.position.y = 0.06;
  parent.add(halo);
  const ringMat = b.trackMat(
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    }),
    0.68,
    0,
  );
  const g = new SpellGeometry();
  g.piece(new THREE.RingGeometry(radius * 0.86, radius, 28).rotateX(-Math.PI / 2), color);
  g.piece(new THREE.RingGeometry(radius * 0.54, radius * 0.62, 24).rotateX(-Math.PI / 2), innerColor);
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    g.piece(
      new THREE.OctahedronGeometry(radius * 0.09)
        .scale(0.8, 1.4, 0.8)
        .translate(Math.cos(a) * radius * 0.92, 0.06, Math.sin(a) * radius * 0.92),
      innerColor,
    );
  }
  const mesh = new THREE.Mesh(b.trackGeo(g.build()), ringMat);
  mesh.name = 'summon:halo';
  mesh.frustumCulled = false;
  halo.add(mesh);
  return halo;
}

const V = THREE.Vector3;
const dragonColors = {
  obsidian: {
    hide: '#37304c',
    shadow: '#151425',
    ridge: '#7957ad',
    plate: '#8976a6',
    horn: '#b5a3e6',
    sail: '#542875',
    web: '#321d5d',
    fire: '#bc59ff',
    eye: '#fed7ff',
  },
  spirit: {
    hide: '#288aa4',
    shadow: '#15415e',
    ridge: '#49cbdf',
    plate: '#8ddddf',
    horn: '#dbffff',
    sail: '#59c7d5',
    web: '#3667b8',
    fire: '#21bdf2',
    eye: '#cbffff',
  },
  crimson: {
    hide: '#b01e30',
    shadow: '#551323',
    ridge: '#e74a35',
    plate: '#ce8232',
    horn: '#ffe4a1',
    sail: '#db372b',
    web: '#9d1630',
    fire: '#ff500e',
    eye: '#ffdc52',
  },
  gold: {
    hide: '#e2a53e',
    shadow: '#814326',
    ridge: '#ffce5c',
    plate: '#fff0af',
    horn: '#fff8d5',
    sail: '#f7c04e',
    web: '#dd7631',
    fire: '#ff951a',
    eye: '#fffccb',
  },
  magma: {
    hide: '#442c39',
    shadow: '#1e1928',
    ridge: '#7e413a',
    plate: '#b24b24',
    horn: '#ffb33a',
    sail: '#9a2c25',
    web: '#5e1d30',
    fire: '#ff4308',
    eye: '#fff58a',
  },
};

/** Shared dragon anatomy in a 2.7-unit authoring space. Each variant keeps its own
 * footprint; scale the skeleton, never the collider, ground seal or legendary aura. */
export function sculptDragon(b: Builder, parts: CreatureRigParts, type: keyof typeof dragonColors) {
  const c = dragonColors[type],
    magma = type === 'magma',
    glass = type === 'obsidian';
  const adult = type === 'gold' || type === 'crimson';
  const body = pivot(parts.body, 0, 0, 0);
  if (adult) body.scale.set(1.19, 1.25, 1.36);
  parts.wingSpeed = adult || magma ? 1.45 : 1.6;
  parts.hoverAmp = magma ? 0.016 : adult ? 0.055 : 0.07;
  const scales = b.mat({
    color: '#ffffff',
    roughness: glass ? 0.26 : magma ? 0.55 : 0.39,
    metalness: glass ? 0.64 : 0.28,
  });
  const skin = b.mat({
    color: '#ffffff',
    side: THREE.DoubleSide,
    roughness: glass ? 0.28 : 0.52,
    metalness: glass ? 0.47 : 0.1,
    emissive: c.web,
    emissiveIntensity: 0.24,
  });
  const light = b.mat({ kind: 'vfx', color: '#ffffff', emissive: c.fire, emissiveIntensity: 0.87 });
  for (const mat of [scales, skin, light]) mat.vertexColors = true;
  const cast = (parent: THREE.Object3D, name: string, g: Relief, mat = scales) =>
    b.mesh(parent, name, g.build(), mat, undefined, undefined, mat !== light);
  const trunk = new Relief(),
    veins = new Relief();
  trunk.piece(rock(0.68, 0.64, 1.21, 12).translate(0, 1.01, -0.13), c.shadow);
  trunk.piece(rock(0.72, 0.72, 0.79, 12).translate(0, 1.13, 0.38), c.hide);
  const spine = [new V(0, 1.16, 0.45), new V(0, 1.49, 0.77), new V(0, 1.89, 0.8), new V(0, 2.1, 1.11)];
  trunk.curve(spine, [0.58, 0.46, 0.34, 0.275], c.hide, 12, 12);
  // Pectoral chevrons continue up the concave throat.
  for (let i = 0; i < 7; i++) {
    const y = 0.69 + i * 0.19,
      z = 1.01 + 0.177 * Math.sin(i * 0.45) + 0.011 * i;
    trunk.piece(
      rock(0.44 - i * 0.039, 0.161, 0.097, 6)
        .rotateX(0.18)
        .translate(0, y, z),
      i % 2 ? c.plate : c.horn,
    );
    for (const s of [-1, 1]) {
      const a = new V(s * (0.37 - i * 0.032), y, z + 0.024);
      const k = new V(s * (0.48 - i * 0.04), y + 0.084, z - 0.18);
      veins.stroke(a, k, 0.021, c.fire);
      if (magma) veins.stroke(k, k.clone().add(new V(0.044 * s, -0.037, -0.16)), 0.016, c.eye);
    }
    const h = (glass ? 0.39 : 0.28) + 0.07 * Math.sin(i * 1.6);
    trunk.piece(
      gem(0.127, h, 0.211)
        .rotateX(-0.56)
        .translate(0, 1.36 + 0.102 * i, -1.02 + i * 0.253),
      i % 2 ? c.ridge : c.shadow,
    );
  }
  veins.piece(gem(0.174, 0.297, 0.092).translate(0, 1.32, 1.304), c.fire);
  veins.piece(gem(0.086, 0.189, 0.04).translate(0, 1.32, 1.379), c.eye);
  for (const s of [-1, 1]) {
    for (const z of [-0.67, 0.49]) {
      const x = s * (z < 0 ? 0.772 : 0.668);
      const hip = new V(x * 0.69, 1.09, z);
      const knee = new V(x, 0.69, z + (z < 0 ? 0.24 : -0.15));
      const hock = new V(x * 1.09, 0.42, z + (z < 0 ? -0.15 : -0.04));
      const foot = new V(x * 1.06, 0.14, z + 0.17);
      const leg = new Relief();
      leg.curve([hip, knee, hock, foot], [z < 0 ? 0.33 : 0.264, 0.211, 0.142, 0.126], c.hide, 8, 7);
      leg.piece(rock(0.323, 0.43, z < 0 ? 0.43 : 0.313).translate(hip.x, hip.y, z), c.hide);
      leg.piece(rock(0.209, 0.137, 0.263, 6).translate(foot.x, foot.y, foot.z), c.shadow);
      for (let j = -1; j <= 1; j++)
        leg.taper(
          new V(foot.x + j * 0.108, 0.14, foot.z + 0.137),
          new V(foot.x + j * 0.175, 0.035, foot.z + 0.412 - 0.05 * Math.abs(j)),
          0.078,
          0,
          c.horn,
        );
      const joint = legPivot(parts, hip.x, hip.y, hip.z, z > 0, body);
      cast(joint, `leg-${s}-${z}`, leg).position.copy(hip).negate();
    }
    for (let i = 0; i < 5; i++) {
      const x = s * (0.614 + 0.088 * Math.sin(i * 0.82)),
        z = 0.56 - 0.315 * i;
      trunk.piece(gem(0.135, 0.236, 0.306).rotateX(-0.53).translate(x, 1.27, z), i % 2 ? c.ridge : c.hide);
      if (magma) {
        const v = new V(x, 1.48, z);
        veins.stroke(v, v.clone().add(new V(s * 0.113, -0.173, 0.081)), 0.028, c.fire);
        veins.stroke(v, v.clone().add(new V(-s * 0.261, 0.128, -0.13)), 0.019, c.fire);
      }
    }
    const hinge = pivot(body, s * 0.45, 1.43, 0.04);
    if (s < 0) parts.leftWing = hinge;
    else parts.rightWing = hinge;
    const wing = sail(s, magma ? 2.77 : adult ? 2.54 : 2.13, 1.42, c.shadow, c.horn, [c.sail, c.web], c.fire);
    // The spars and web share a hinge and vertex colours; only the lit veins need a separate draw.
    const panels = [wing.frame.build(), wing.skin.build()];
    const surface = mergeGeometries(panels);
    for (const panel of panels) panel.dispose();
    if (!surface) throw new Error('Incompatible dragon wing reliefs');
    b.mesh(hinge, magma ? `magma-wing:${s}` : adult ? `wing-mem-${s}` : 'wing', surface, skin);
    cast(hinge, `wing-veins:${s}`, wing.glow, light);
  }
  cast(body, magma ? 'basalt-scales' : adult ? 'torso' : 'haunches', trunk);
  cast(body, magma ? 'lava-veins' : 'throat-glow', veins, light);

  const head = pivot(body, 0, 2.1, 1.11),
    jaw = pivot(head, 0, -0.119, 0.077);
  parts.head = head;
  parts.jaw = jaw;
  const face = new Relief(),
    lower = new Relief();
  face.piece(rock(0.424, 0.318, 0.451, 10), c.hide);
  face.curve(
    [new V(0, 0.026, 0.17), new V(0, 0.049, 0.44), new V(0, 0, 0.687), new V(0, 0.018, 0.804)],
    [0.335, 0.256, 0.21, 0.023],
    c.hide,
    8,
    9,
  );
  lower.piece(contour(0.414, 0.113, 0.684).translate(0, -0.076, 0.331), c.plate);
  lower.piece(rock(0.181, 0.038, 0.316).translate(0, -0.019, 0.327), c.fire);
  face.piece(rock(0.163, 0.059, 0.226).translate(0, -0.186, 0.457), c.fire);
  for (const s of [-1, 1]) {
    const brow = new V(0.291 * s, 0.163, 0.32);
    face.piece(
      rock(0.134, 0.091, 0.07, 6)
        .rotateZ(s * 0.41)
        .translate(0.287 * s, 0.082, 0.314),
      '#140d20',
    );
    face.piece(
      gem(0.101, 0.047, 0.05)
        .rotateZ(s * 0.39)
        .translate(0.29 * s, 0.084, 0.373),
      c.eye,
    );
    face.curve(
      [new V(s * 0.132, 0.169, 0.447), brow, new V(s * 0.426, 0.244, 0.117)],
      [0.044, 0.096, 0.013],
      c.ridge,
      4,
      6,
    );
    face.piece(
      rock(0.043, 0.04, 0.061, 6)
        .rotateX(0.49)
        .translate(s * 0.113, 0.128, 0.713),
      '#190e19',
    );
    for (let j = 0; j < 3; j++)
      face.taper(
        new V(s * (0.218 - 0.035 * j), -0.092, 0.404 + j * 0.139),
        new V(s * (0.226 - 0.036 * j), -0.216 - (j === 2 ? 0.066 : 0), 0.38 + j * 0.139),
        0.044,
        0,
        '#ffecbf',
      );
    face.curve(
      [
        new V(0.19 * s, 0.189, 0),
        new V(s * 0.317, 0.354, -0.122),
        new V(s * 0.376, 0.38, -0.409),
        new V(s * 0.29, 0.596, adult ? -0.832 : -0.603),
      ],
      [0.144, 0.103, 0.071, 0],
      magma ? c.shadow : c.horn,
      9,
      7,
    );
    for (let j = 0; j < (magma ? 3 : 2); j++) {
      const y = 0.089 - j * 0.106;
      face.taper(
        new V(s * 0.282, y, 0.12),
        new V(s * (0.635 - j * 0.069), y + 0.134 - j * 0.069, -0.39),
        0.114,
        0,
        j ? c.ridge : c.plate,
      );
    }
    if (magma)
      face.piece(
        gem(0.067, 0.157, 0.089)
          .rotateX(-0.61)
          .translate(s * 0.324, 0.377, -0.15),
        c.fire,
      );
  }
  if (magma || glass)
    for (let j = -1; j <= 1; j++)
      face.piece(
        gem(0.103, j ? 0.185 : 0.27, 0.127)
          .rotateX(-0.37)
          .translate(j * 0.111, 0.305, 0.089),
        j ? c.ridge : c.horn,
      );
  cast(head, magma ? 'horn-crown' : adult ? 'skull' : 'jaws', face);
  cast(jaw, 'jaw', lower);

  const tail = pivot(body, 0, 0.97, -0.879),
    barbs = new Relief();
  parts.tail = tail;
  const len = magma ? 2.47 : adult ? 2.39 : 1.55;
  const path = [
    new V(),
    new V(0.221, -0.254, -0.34 * len),
    new V(0.68, -0.525, -0.62 * len),
    new V(0.631, -0.42, -0.837 * len),
    new V(0.273, -0.182, -len),
  ];
  barbs.curve(path, [0.415, 0.316, 0.196, 0.109, 0.07], c.hide, 16, 8);
  const line = new THREE.CatmullRomCurve3(path);
  for (let i = 1; i <= 9; i++) {
    const p = line.getPoint(i / 10);
    barbs.piece(
      gem(0.082, 0.225 - i * 0.013, 0.142)
        .rotateX(-0.59)
        .translate(p.x, p.y + 0.394 - i * 0.034, p.z),
      i % 2 ? c.ridge : c.plate,
    );
  }
  barbs.piece(
    gem(0.194, 0.094, 0.349)
      .rotateX(0.41)
      .rotateY(0.68)
      .translate(0.222, -0.147, -len - 0.06),
    c.horn,
  );
  for (const s of [-1, 1])
    barbs.taper(
      new V(0.228, -0.147, -len),
      new V(0.36 + s * 0.26, -0.114, -len + 0.175 - s * 0.111),
      0.094,
      0,
      c.ridge,
    );
  cast(tail, magma ? 'spined-tail' : adult ? 'tail-base' : 'tail', barbs);
}

// ─── Procedural Beast Forms (Polymorph & Moon Druid L6) ──────────────────────

export function createProceduralBeastCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  form: ProceduralBeastForm,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  const def = PROCEDURAL_BEAST_DEFS[form];
  const key = `beast:${form}`;
  const { body, b } = makeBuilder(mats, key, onMesh);
  const parts: CreatureRigParts = { body, baseY: 0, fadeMats: [], batchRigid: true };
  const mount = reliefMount(b);

  switch (form) {
    case 'polarBear':
    case 'brownBear': {
      const polar = form === 'polarBear';
      const fur = b.mat({ color: polar ? '#eef4fc' : '#6c452c', roughness: 0.88 });
      const shadeColor = polar ? '#c7d9ec' : '#4a2e1d';
      const shade = b.mat({ color: shadeColor, roughness: 0.9 });
      const dark = b.mat({ color: '#1d1d24', roughness: 0.5 });
      const eye = b.mat({
        color: polar ? '#9cecff' : '#ffd070',
        emissive: polar ? '#5ed6ff' : '#d89020',
        emissiveIntensity: 0.9,
      });

      // Broad hunched bear torso & thick shoulder hump
      const coat = new Relief();
      coat.piece(rock(0.486, 0.445, 0.817, 12).translate(0, 0.82, 0), polar ? '#eef4fc' : '#6c452c');
      coat.piece(rock(0.483, 0.405, 0.483, 10).translate(0, 1.12, 0.25), shadeColor);
      mount(body, 'torso', coat);
      // 4 sturdy legs with dark claws
      for (const x of [-0.36, 0.36]) {
        for (const z of [-0.48, 0.48]) {
          const leg = new Relief();
          leg.block(0, -0.34, 0, 0.28, 0.68, 0.3, shadeColor);
          leg.block(0, -0.64, 0.14, 0.24, 0.08, 0.16, '#1d1d24');
          mount(legPivot(parts, x, 0.68, z, z > 0), 'leg', leg);
        }
      }
      // Head, snout, round ears, glowing eyes
      const head = new THREE.Group();
      head.position.set(0, 1.06, 0.76);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.56, 0.48, 0.52), fur, [0, 0, 0.14]);
      b.mesh(head, 'snout', contour(0.32, 0.26, 0.32), shade, [0, -0.06, 0.44]);
      b.mesh(head, 'nose', contour(0.14, 0.1, 0.08), dark, [0, 0.02, 0.61]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `ear-${s}`, new THREE.SphereGeometry(0.11, 7, 6), shade, [s * 0.22, 0.24, 0.08]);
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.045, 6, 5), eye, [s * 0.16, 0.08, 0.39]);
      }
      parts.tail = pivot(body, 0, 0.9, -0.69);
      b.mesh(parts.tail, 'tail', new THREE.SphereGeometry(0.14, 6, 5), fur, [0, 0, -0.09]);
      break;
    }

    case 'giantApe': {
      const darkFur = b.mat({ color: '#2b2c36', roughness: 0.9 });
      const skin = b.mat({ color: '#3b333a', roughness: 0.75 });
      const eye = b.mat({ color: '#ffcf66', emissive: '#e89820', emissiveIntensity: 0.9 });

      // Massive barrel torso + silverback mantle
      const chest = new Relief();
      chest.piece(contour(1.18, 1.15, 0.86).rotateX(0.16).translate(0, 1.24, 0.05), '#2b2c36');
      chest.piece(contour(1.06, 0.78, 0.34).rotateX(0.22).translate(0, 1.38, -0.28), '#9aa4b4');
      chest.piece(contour(0.94, 0.62, 0.24).rotateX(0.12).translate(0, 1.32, 0.44), '#3b333a');
      mount(body, 'torso', chest);
      // Sturdy crouched legs
      for (const s of [-1, 1] as const) {
        b.mesh(legPivot(parts, s * 0.36, 0.81, -0.1), `leg-${s}`, contour(0.38, 0.82, 0.42), darkFur, [0, -0.41, 0]);
      }
      // Huge knuckle-dragging forearms
      for (const s of [-1, 1] as const) {
        const arm = new THREE.Group();
        arm.position.set(s * 0.76, 1.62, 0.12);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `upper-${s}`, contour(0.36, 0.86, 0.38), darkFur, [0, -0.36, 0.1], [-0.15, 0, 0]);
        b.mesh(arm, `fist-${s}`, new THREE.SphereGeometry(0.28, 10, 6), skin, [0, -0.92, 0.22]);
      }
      // Heavy brow gorilla head
      const head = new THREE.Group();
      head.position.set(0, 1.98, 0.32);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.56, 0.56, 0.56), darkFur, [0, 0.08, 0]);
      b.mesh(head, 'crest', new THREE.ConeGeometry(0.24, 0.24, 12), darkFur, [0, 0.42, -0.04]);
      b.mesh(head, 'jaw', contour(0.46, 0.28, 0.34), skin, [0, -0.1, 0.22]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.055, 6, 5), eye, [s * 0.14, 0.12, 0.28]);
      }
      break;
    }

    case 'giantCrocodile': {
      const scales = b.mat({ color: '#3b5b36', roughness: 0.72 });
      const belly = b.mat({ color: '#9ca478', roughness: 0.85 });
      const tooth = b.mat({ color: '#f4eed8', roughness: 0.4 });
      const eye = b.mat({ color: '#f5d442', emissive: '#d89b14', emissiveIntensity: 1.0 });

      const back = new Relief();
      back.block(0, 0.38, 0, 0.92, 0.44, 1.68, '#3b5b36');
      back.block(0, 0.16, 0, 0.84, 0.14, 1.54, '#9ca478');
      for (let i = 0; i < 6; i++) {
        back.piece(new THREE.ConeGeometry(0.11, 0.2, 4).translate(0, 0.66, -0.65 + i * 0.26), '#263b23');
      }
      mount(body, 'torso', back);
      // 4 splayed legs
      for (const [lx, lz] of [
        [-0.56, 0.52],
        [0.56, 0.52],
        [-0.56, -0.52],
        [0.56, -0.52],
      ] as const) {
        b.mesh(legPivot(parts, lx * 0.77, 0.27, lz, lz > 0), `leg-${lx}-${lz}`, contour(0.31, 0.26, 0.26), scales, [
          lx * 0.2,
          -0.13,
          0,
        ]);
      }
      // Elongated snapping jaws
      const head = new THREE.Group();
      head.position.set(0, 0.42, 0.86);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'upperJaw', contour(0.46, 0.22, 0.94), scales, [0, 0.06, 0.42]);
      parts.jaw = pivot(head, 0, -0.1, 0);
      b.mesh(parts.jaw, 'lowerJaw', contour(0.42, 0.12, 0.88), belly, [0, 0, 0.4]);
      for (let i = 0; i < 4; i++) {
        for (const s of [1, -1] as const) {
          b.mesh(head, `tooth-${s}-${i}`, new THREE.ConeGeometry(0.035, 0.12, 4).rotateX(Math.PI), tooth, [
            s * 0.19,
            -0.02,
            0.2 + i * 0.18,
          ]);
        }
      }
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.06, 6, 5), eye, [s * 0.18, 0.2, 0.14]);
      }
      // Long serrated sweeping tail
      const tail = new THREE.Group();
      tail.position.set(0, 0.34, -0.84);
      body.add(tail);
      parts.tail = tail;
      b.mesh(
        tail,
        'tail-a',
        sweep(
          [new V(0, 0, 0.17), new V(-0.15, -0.072, -0.41), new V(0.082, -0.084, -1.07), new V(0.19, -0.07, -1.48)],
          [0.321, 0.209, 0.101, 0],
          14,
          9,
        ).scale(1, 0.64, 1),
        scales,
      );
      break;
    }

    case 'giantEagle': {
      parts.baseY = 0.62;
      parts.hoverAmp = 0.12;
      parts.wingSpeed = 5.4;
      const feather = b.mat({ color: '#6b4728', roughness: 0.82 });
      const headWhite = b.mat({ color: '#f3eee4', roughness: 0.78 });
      const gold = b.mat({ color: '#f0b83a', roughness: 0.45 });
      const darkTip = b.mat({ color: '#2b1e16', roughness: 0.85 });

      b.mesh(body, 'torso', rock(0.328, 0.301, 0.54, 12).rotateX(-0.33), feather, [0, 0.52, 0]);
      const head = new THREE.Group();
      head.position.set(0, 0.82, 0.42);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.SphereGeometry(0.22, 8, 7), headWhite, [0, 0, 0.05]);
      b.mesh(
        head,
        'beak',
        sweep(
          [new V(0, 0, 0.172), new V(0, 0.018, 0.31), new V(0, -0.022, 0.397), new V(0, -0.132, 0.382)],
          [0.103, 0.079, 0.044, 0],
          8,
          7,
        ),
        gold,
      );
      // Wide spread articulated wings
      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.26, 0.66, 0.05);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(head, `eye-${s}`, rock(0.039, 0.034, 0.037), darkTip, [s * 0.15, 0.062, 0.191]);
        b.mesh(wing, `inner-${s}`, rock(0.49, 0.088, 0.243, 10), feather, [s * 0.38, 0, -0.016]);
        // Offset overlapping primaries, sweeping back from the leading edge.
        for (let i = 0; i < 8; i++) {
          const u = i / 7;
          b.mesh(
            wing,
            `outer-${s}-${i}`,
            rock(0.113, 0.031, 0.363, 7).rotateY(-s * (0.23 + 1.013 * u)),
            i < 4 ? feather : darkTip,
            [s * (0.14 + 0.844 * u), 0.065 * u, -0.203 + 0.195 * u ** 3],
          );
        }
      }
      // Tail fan & talons
      parts.tail = pivot(body, 0, 0.424, -0.368);
      b.mesh(parts.tail, 'tail', contour(0.56, 0.06, 0.52), headWhite, [0, -0.064, -0.252], [-0.25, 0, 0]);
      for (const s of [-1, 1] as const) {
        b.mesh(
          body,
          `talon-${s}`,
          sweep(
            [new V(0, 0.374, 0), new V(0, 0.114, -0.04), new V(0, 0.084, 0.108), new V(0, 0.016, 0.142)],
            [0.065, 0.059, 0.035, 0],
            7,
            6,
          ),
          gold,
          [s * 0.16, 0, 0.06],
        );
      }
      break;
    }

    case 'sheep': {
      const wool = b.mat({ color: '#f5f1e6', roughness: 0.95 });
      const face = b.mat({ color: '#2b282c', roughness: 0.8 });
      // Fluffy multi-puff wool cloud body
      b.mesh(body, 'wool-main', new THREE.SphereGeometry(0.32, 10, 6).scale(1.0, 0.92, 1.32), wool, [0, 0.44, 0]);
      b.mesh(body, 'wool-top', new THREE.SphereGeometry(0.24, 10, 6), wool, [0, 0.62, 0.08]);
      b.mesh(body, 'wool-back', new THREE.SphereGeometry(0.24, 10, 6), wool, [0, 0.48, -0.28]);
      for (const [lx, lz] of [
        [-0.14, 0.22],
        [0.14, 0.22],
        [-0.14, -0.22],
        [0.14, -0.22],
      ] as const) {
        b.mesh(
          legPivot(parts, lx, 0.3, lz, lz > 0),
          `hoof-${lx}-${lz}`,
          new THREE.CylinderGeometry(0.045, 0.04, 0.3, 12),
          face,
          [0, -0.15, 0],
        );
      }
      const head = new THREE.Group();
      head.position.set(0, 0.56, 0.38);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.22, 0.2, 0.26), face, [0, 0, 0.08]);
      b.mesh(head, 'tuft', new THREE.SphereGeometry(0.11, 6, 5), wool, [0, 0.12, 0.04]);
      for (const s of [-1, 1]) {
        b.mesh(head, `eye-${s}`, rock(0.021, 0.031, 0.02), wool, [s * 0.073, 0.024, 0.186]);
        for (let i = 0; i < 4; i++)
          b.mesh(body, `fleece-${s}-${i}`, rock(0.131, 0.154, 0.168), wool, [
            s * 0.213,
            0.487 + 0.058 * (i % 2),
            -0.296 + i * 0.18,
          ]);
      }
      for (const s of [-1, 1] as const) {
        b.mesh(head, `ear-${s}`, contour(0.14, 0.06, 0.08), face, [s * 0.16, 0.02, 0.04], [0, 0, s * -0.45]);
      }
      parts.tail = pivot(body, 0, 0.46, -0.4);
      b.mesh(parts.tail, 'tail', new THREE.SphereGeometry(0.09, 6, 5), wool, [0, 0, -0.06]);
      break;
    }

    case 'frog': {
      const green = b.mat({ color: '#45a84e', roughness: 0.58 });
      const belly = b.mat({ color: '#c8e48e', roughness: 0.72 });
      const eye = b.mat({ color: '#ffe052', emissive: '#c88c10', emissiveIntensity: 0.6 });
      const pupil = b.mat({ color: '#162337', roughness: 0.19 });
      b.mesh(body, 'torso', new THREE.SphereGeometry(0.22, 12, 9).scale(1.15, 0.78, 1.25), green, [0, 0.2, 0]);
      b.mesh(body, 'belly', new THREE.SphereGeometry(0.18, 7, 6).scale(1.05, 0.5, 1.1), belly, [0, 0.12, 0.03]);
      for (const s of [-1, 1] as const) {
        b.mesh(legPivot(parts, s * 0.18, 0.17, -0.1), `hind-${s}`, rock(0.089, 0.094, 0.143), green, [
          s * 0.04,
          -0.072,
          0,
        ]);
        b.mesh(body, `pupil-${s}`, rock(0.022, 0.042, 0.018), pupil, [s * 0.119, 0.361, 0.193]);
        const wrist = legPivot(parts, s * 0.13, 0.176, 0.128, true);
        b.mesh(
          wrist,
          `arm-${s}`,
          sweep(
            [new V(0.13 * s, 0.176, 0.128), new V(0.206 * s, 0.09, 0.1), new V(0.179 * s, 0.035, 0.222)],
            [0.049, 0.033, 0.026],
            6,
            6,
          ),
          green,
          [-0.13 * s, -0.176, -0.128],
        );
        for (let i = -1; i <= 1; i++)
          b.mesh(wrist, `digit-${s}-${i}`, rock(0.018, 0.014, 0.058, 6).rotateY(i * 0.49), belly, [
            s * 0.049 + i * 0.026,
            -0.155,
            0.125,
          ]);
        b.mesh(body, `eye-${s}`, new THREE.SphereGeometry(0.065, 6, 5), eye, [s * 0.11, 0.36, 0.14]);
      }
      break;
    }

    case 'trex':
    case 'tyrannosaurusRex': {
      const hide = b.mat({ color: '#6b3228', roughness: 0.78 });
      const stripe = b.mat({ color: '#3b1d1b', roughness: 0.84 });
      const belly = b.mat({ color: '#c4a678', roughness: 0.82 });
      const tooth = b.mat({ color: '#f8f2df', roughness: 0.4 });
      const eye = b.mat({ color: '#ffbb28', emissive: '#ff6a00', emissiveIntensity: 1.1 });

      // Tilted powerful theropod torso
      b.mesh(body, 'torso', contour(0.86, 0.88, 1.56), hide, [0, 1.32, 0.05], [-0.26, 0, 0]);
      b.mesh(body, 'belly', contour(0.7, 0.28, 1.28), belly, [0, 0.96, 0.1], [-0.26, 0, 0]);
      // Muscular hind legs
      for (const s of [-1, 1] as const) {
        const leg = new Relief();
        leg.block(0, -0.36, 0, 0.36, 0.72, 0.56, '#6b3228');
        leg.block(0, -0.9, 0.1, 0.24, 0.64, 0.28, '#3b1d1b');
        leg.block(0, -1.18, 0.24, 0.32, 0.12, 0.48, '#3b1d1b');
        mount(legPivot(parts, s * 0.44, 1.24, -0.12), `thigh-${s}`, leg);
        // Comical tiny forelimbs
        b.mesh(body, `arm-${s}`, contour(0.11, 0.28, 0.14), hide, [s * 0.38, 1.26, 0.66], [0.65, 0, 0]);
      }
      // Heavy skull & hinged jaw
      const head = new THREE.Group();
      head.position.set(0, 1.88, 0.82);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.56, 0.44, 0.94), hide, [0, 0.14, 0.34]);
      parts.jaw = pivot(head, 0, -0.136, 0);
      b.mesh(parts.jaw, 'jaw', contour(0.46, 0.22, 0.84), belly, [0, 0, 0.32]);
      b.mesh(
        body,
        'neck',
        sweep([new V(0, 1.44, 0.41), new V(0, 1.75, 0.621), new V(0, 1.98, 0.87)], [0.386, 0.301, 0.247], 9, 10),
        hide,
      );
      for (const s of [-1, 1]) {
        b.mesh(body, `haunch-${s}`, rock(0.26, 0.37, 0.358, 10), hide, [s * 0.392, 1.115, -0.124]);
        b.mesh(head, `brow-${s}`, rock(0.066, 0.058, 0.172).rotateX(-0.34), stripe, [s * 0.231, 0.303, 0.215]);
      }
      for (let i = 0; i < 4; i++) {
        for (const s of [-1, 1] as const) {
          b.mesh(head, `tooth-${s}-${i}`, new THREE.ConeGeometry(0.045, 0.16, 4), tooth, [
            s * 0.21,
            -0.06,
            0.22 + i * 0.18,
          ]);
        }
      }
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.065, 6, 5), eye, [s * 0.26, 0.24, 0.2]);
      }
      // Long counterbalancing tail
      const tail = new THREE.Group();
      tail.position.set(0, 1.26, -0.74);
      body.add(tail);
      parts.tail = tail;
      b.mesh(
        tail,
        'tail-a',
        sweep(
          [new V(0, 0, 0.211), new V(-0.053, -0.085, -0.51), new V(0.107, -0.144, -1.39), new V(0.252, 0.034, -1.858)],
          [0.315, 0.249, 0.12, 0],
          14,
          9,
        ),
        hide,
      );
      break;
    }

    case 'giantConstrictor': {
      const scales = b.mat({ color: '#24583c', roughness: 0.65 });
      const accent = b.mat({ color: '#142a22', roughness: 0.72 });
      const eye = b.mat({ color: '#ffae28', emissive: '#ff7b00', emissiveIntensity: 1.2 });
      const tongue = b.mat({ color: '#e6284c', emissive: '#a01028', emissiveIntensity: 0.8 });

      // Coiled towering serpent rings
      parts.coils = pivot(body, 0, 0, 0);
      b.mesh(
        parts.coils,
        'coil-base',
        new THREE.TorusGeometry(0.54, 0.18, 7, 18).rotateX(Math.PI / 2),
        scales,
        [0, 0.18, 0],
      );
      b.mesh(
        parts.coils,
        'coil-mid',
        new THREE.TorusGeometry(0.42, 0.15, 7, 16).rotateX(Math.PI / 2),
        accent,
        [0, 0.46, 0],
      );
      // Rising S-curved neck
      const curve = [
        new THREE.Vector3(0.32, 0.48, 0.1),
        new THREE.Vector3(0.1, 0.92, -0.14),
        new THREE.Vector3(-0.08, 1.38, 0.14),
        new THREE.Vector3(0, 1.66, 0.34),
      ];
      b.mesh(body, 'neck', sweep(curve, [0.164, 0.136, 0.105, 0.143], 20, 10), scales);
      const head = new THREE.Group();
      head.position.set(0, 1.68, 0.36);
      body.add(head);
      parts.head = head;
      b.mesh(
        head,
        'skull',
        sweep(
          [new V(0, 0, -0.263), new V(0, 0, -0.088), new V(0, -0.014, 0.189), new V(0, -0.023, 0.267)],
          [0.114, 0.241, 0.136, 0],
          9,
          10,
        ).scale(1, 0.65, 1),
        accent,
        [0, 0, 0.22],
      );
      b.mesh(head, 'tongue', contour(0.04, 0.02, 0.24), tongue, [0, -0.04, 0.54]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.055, 6, 5), eye, [s * 0.14, 0.06, 0.24]);
      }
      break;
    }
  }

  return b.finalize(c.id, key, def, def.height, parts);
}

/** Haunch, tucked waist, deep ribcage and nape share one uninterrupted surface. */
function canineBody(w: number, h: number, l: number) {
  return sweep(
    [
      new V(0, 0, -0.51),
      new V(0, 0, -0.34),
      new V(0, 0.079, -0.072),
      new V(0, -0.031, 0.222),
      new V(0, 0.227, 0.409),
      new V(0, 0.31, 0.49),
    ],
    [0.099, 0.489, 0.384, 0.565, 0.326, 0.12],
    15,
    9,
  ).scale(w, h, l);
}
function brushTail(r: number, h: number) {
  return sweep(
    [new V(0, -h / 2, 0), new V(-0.04, 0, 0.043), new V(0.02, h * 0.35, 0), new V(0.051, h / 2, -0.026)],
    [r * 0.62, r * 1.14, r * 0.59, 0],
    9,
    7,
  );
}

export function createProceduralSummonCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  summonId: ProceduralSummonId,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  const def = PROCEDURAL_SUMMON_DEFS[summonId];
  const key = `summon:${summonId}`;
  const { model, body, b } = makeBuilder(mats, key, onMesh);
  const parts: CreatureRigParts = { body, baseY: 0, fadeMats: [] };

  switch (summonId) {
    case 'youngObsidianDragon':
    case 'draconicSpirit': {
      const ghost = summonId === 'draconicSpirit';
      sculptDragon(b, parts, ghost ? 'spirit' : 'obsidian');
      if (!ghost) parts.halo = addRuneRing(b, model, 1.1, '#803cfe', '#da8cff');
      break;
    }
    case 'arcaneHand': {
      parts.baseY = 0.25;
      parts.hoverAmp = 0.12;
      parts.spectral = true;
      const skin = b.mat({
        color: '#6775e2',
        emissive: '#6235da',
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.74,
      });
      const gold = b.mat({ color: '#ffe28b', emissive: '#ffbb42' });
      b.mesh(body, 'palm', new THREE.SphereGeometry(0.62, 10, 6).scale(1, 1, 0.54), skin, [0, 0.78, 0]);
      b.mesh(body, 'cuff', new THREE.CylinderGeometry(0.38, 0.46, 0.21, 12), gold, [0, 0.25, 0]);
      b.mesh(body, 'seal', new THREE.TorusGeometry(0.21, 0.032, 5, 14), gold, [0, 0.78, 0.32]);
      for (let i = 0; i < 4; i++)
        b.mesh(
          body,
          `finger-${i}`,
          new THREE.CapsuleGeometry(0.112, 0.64 - 0.1 * Math.abs(i - 1), 3, 6),
          skin,
          [(i - 1.5) * 0.27, 1.53 - 0.055 * Math.abs(i - 1), 0.07],
          [0.2, 0, (1.5 - i) * 0.13],
        );
      b.mesh(body, 'thumb', new THREE.CapsuleGeometry(0.15, 0.43, 3, 6), skin, [-0.58, 0.91, 0.1], [0.13, 0, 0.86]);
      parts.halo = addRuneRing(b, model, 0.74, '#b084ff', '#80eaff');
      break;
    }
    case 'animatedObjectSwarm': {
      parts.baseY = 0.18;
      parts.hoverAmp = 0.13;
      const brass = b.mat({ color: '#ecac50', metalness: 0.64 });
      const core = b.mat({ color: '#9eeaff', emissive: '#35aaff' });
      const orbit = new THREE.Group();
      orbit.position.y = 0.78;
      body.add(orbit);
      parts.gears = [orbit];
      b.mesh(body, 'lodestone', new THREE.OctahedronGeometry(0.29), core, [0, 0.78, 0]);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        b.mesh(
          orbit,
          `relic-${i}`,
          i % 2 ? contour(0.16, 0.36, 0.18) : new THREE.TorusGeometry(0.13, 0.045, 4, 8),
          brass,
          [Math.cos(a) * 0.63, Math.sin(a) * 0.63, Math.sin(a * 2) * 0.4],
          [a, 0.3, a],
        );
      }
      break;
    }
    case 'zombie':
    case 'illusoryDouble': {
      const shade = summonId === 'illusoryDouble';
      parts.spectral = shade;
      parts.baseY = shade ? 0.18 : 0.03;
      parts.hoverAmp = shade ? 0.07 : 0.018;
      const cloth = b.mat({ color: shade ? '#6152bf' : '#583846', transparent: shade, opacity: shade ? 0.56 : 1 });
      const skin = b.mat({ color: shade ? '#9cbaff' : '#839767', transparent: shade, opacity: shade ? 0.68 : 1 });
      const glint = b.mat({ color: shade ? '#ccfcff' : '#bcff40', emissive: shade ? '#7ccfff' : '#9ab520' });
      b.mesh(
        body,
        shade ? 'mirror-robe' : 'torn-coat',
        new THREE.CylinderGeometry(0.29, shade ? 0.44 : 0.23, shade ? 1.14 : 0.67, 12),
        cloth,
        [0, shade ? 0.72 : 0.96, 0],
        [shade ? 0 : 0.26, 0, 0],
      );
      b.mesh(body, 'head', new THREE.SphereGeometry(0.235, 10, 6), skin, [0, 1.46, shade ? 0 : 0.19]);
      for (const s of [-1, 1]) {
        b.mesh(body, 'eye', new THREE.OctahedronGeometry(0.044), glint, [s * 0.08, 1.48, shade ? 0.2 : 0.39]);
        if (!shade) b.mesh(legPivot(parts, s * 0.14, 0.68), 'shin', contour(0.16, 0.68, 0.17), skin, [0, -0.34, 0]);
        const arm = new THREE.Group();
        arm.position.set(s * 0.31, 1.18, 0);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(
          arm,
          'sleeve',
          new THREE.CapsuleGeometry(0.095, 0.5, 3, 6),
          skin,
          [0, shade ? -0.26 : -0.08, shade ? 0.12 : 0.31],
          [shade ? -0.4 : -1.3, 0, 0],
        );
      }
      if (shade) parts.halo = addRuneRing(b, model, 0.5, '#77caff', '#b05cff');
      break;
    }
    case 'celestialSpirit':
    case 'guardianOfFaith': {
      parts.baseY = 0.22;
      parts.hoverAmp = 0.08;
      parts.spectral = true;
      parts.wingSpeed = 2.2;
      const armor = b.mat({
        color: '#fff6d0',
        emissive: '#ffbd3a',
        emissiveIntensity: 1.25,
        roughness: 0.26,
        metalness: 0.45,
        transparent: true,
        opacity: 0.88,
      });
      const wingMat = b.mat({
        color: '#fffbe6',
        emissive: '#ffe078',
        emissiveIntensity: 1.6,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const bladeMat = b.mat({
        color: '#ffffff',
        emissive: '#ffdf6b',
        emissiveIntensity: 1.55,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      });

      // Radiant spectral knight torso, tabard & crested helm
      b.mesh(body, 'skirt', new THREE.ConeGeometry(0.44, 0.95, 12), armor, [0, 0.48, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.36, 0.28, 0.78, 12), armor, [0, 1.28, 0]);
      for (const s of [-1, 1] as const) {
        b.mesh(body, `pauldron-${s}`, new THREE.SphereGeometry(0.22, 10, 6), armor, [s * 0.44, 1.56, 0]);
      }
      const head = new THREE.Group();
      head.position.set(0, 1.84, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'helm', new THREE.CylinderGeometry(0.18, 0.2, 0.34, 12), armor);
      b.mesh(head, 'crown', new THREE.TorusGeometry(0.26, 0.032, 6, 20).rotateX(Math.PI / 2), bladeMat, [0, 0.24, 0]);
      // Sweeping golden wings
      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.22, 1.52, -0.2);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(
          wing,
          `wing-hi-${s}`,
          contour(0.95, 0.36, 0.06),
          wingMat,
          [s * 0.56, 0.22, -0.1],
          [0, s * -0.32, s * 0.35],
          false,
        );
        b.mesh(
          wing,
          `wing-lo-${s}`,
          contour(0.72, 0.26, 0.05),
          wingMat,
          [s * 0.44, -0.14, -0.14],
          [0, s * -0.28, s * 0.14],
          false,
        );
      }
      // Radiant Greatsword held upright in right arm
      const swordArm = new THREE.Group();
      swordArm.position.set(0.46, 1.44, 0.26);
      body.add(swordArm);
      parts.rightArm = swordArm;
      if (summonId === 'celestialSpirit') {
        b.mesh(
          swordArm,
          'sunbow',
          new THREE.TorusGeometry(0.68, 0.048, 5, 20, Math.PI).rotateZ(-Math.PI / 2).scale(0.52, 1, 1),
          bladeMat,
          [0, -0.23, 0.16],
        );
        b.mesh(swordArm, 'bowstring', new THREE.CylinderGeometry(0.012, 0.012, 1.36, 4), wingMat, [0, -0.23, 0.16]);
      } else {
        b.mesh(swordArm, 'blade', contour(0.1, 1.48, 0.04), bladeMat, [0, 0.32, 0.16]);
        b.mesh(swordArm, 'guard', contour(0.38, 0.08, 0.1), armor, [0, -0.4, 0.16]);
      }
      parts.halo = addRuneRing(b, model, 0.72, '#ffe078', '#ffaa22');
      break;
    }

    case 'faithfulHound': {
      parts.spectral = true;
      parts.hoverAmp = 0.04;
      const ghost = b.mat({
        color: '#ccecff',
        emissive: '#6cc8ff',
        emissiveIntensity: 1.25,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const eye = b.mat({ color: '#ffffff', emissive: '#88f4ff', emissiveIntensity: 2.0 });
      b.mesh(body, 'torso', canineBody(0.42, 0.38, 0.96), ghost, [0, 0.56, 0]);
      for (const [lx, lz] of [
        [-0.15, 0.32],
        [0.15, 0.32],
        [-0.15, -0.32],
        [0.15, -0.32],
      ] as const) {
        const leg = legPivot(parts, lx, 0.46, lz, lz > 0);
        b.mesh(leg, `leg-${lx}-${lz}`, contour(0.11, 0.44, 0.12), ghost, [0, -0.22, 0]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.78, 0.48);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.28, 0.26, 0.34), ghost, [0, 0, 0.1]);
      b.mesh(head, 'snout', contour(0.16, 0.14, 0.22), ghost, [0, -0.04, 0.32]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `ear-${s}`, new THREE.ConeGeometry(0.06, 0.2, 4), ghost, [s * 0.11, 0.2, 0.04]);
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.036, 6, 5), eye, [s * 0.08, 0.05, 0.26]);
      }
      tailPivot(parts, b.mesh(body, 'tail', brushTail(0.08, 0.44), ghost, [0, 0.66, -0.64], [-1.1, 0, 0]), 0.44);
      parts.halo = addRuneRing(b, model, 0.52, '#8ed8ff', '#cceeff');
      break;
    }

    case 'giantInsect': {
      parts.wingSpeed = 14;
      parts.batchRigid = true;
      const carapace = b.mat({
        color: '#1b6d5a',
        emissive: '#0c3b36',
        emissiveIntensity: 0.45,
        roughness: 0.24,
        metalness: 0.65,
      });
      const violet = b.mat({
        color: '#3f2468',
        emissive: '#221044',
        emissiveIntensity: 0.5,
        roughness: 0.3,
        metalness: 0.55,
      });
      const wingMat = b.mat({
        color: '#aef8e8',
        emissive: '#58d8c4',
        emissiveIntensity: 0.8,
        transparent: true,
        opacity: 0.46,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const venom = b.mat({ color: '#b4ff42', emissive: '#82e820', emissiveIntensity: 1.5 });

      // Segmented glossy thorax & abdomen
      b.mesh(body, 'thorax', new THREE.SphereGeometry(0.42, 10, 6).scale(1.0, 0.78, 1.2), carapace, [0, 0.62, 0.14]);
      b.mesh(body, 'abdomen', new THREE.SphereGeometry(0.44, 8, 7).scale(0.95, 0.75, 1.38), violet, [0, 0.68, -0.56]);
      b.mesh(body, 'stinger', new THREE.ConeGeometry(0.09, 0.42, 5), venom, [0, 0.58, -1.24], [-1.35, 0, 0]);
      // Opposite middle legs complete each tripod. Preserve the shin's contact anchor.
      const mount = reliefMount(b);
      for (const s of [1, -1] as const) {
        for (let i = 0; i < 3; i++) {
          const z = 0.36 - i * 0.36;
          const hip = legPivot(parts, s * 0.22, 0.42, z, i === 1);
          const leg = new Relief();
          leg.piece(
            contour(0.42, 0.08, 0.08)
              .rotateZ(s * -0.62)
              .translate(0, -hip.position.y, 0),
            '#3f2468',
          );
          leg.taper(new V(s * -0.22, -0.155, 0), new V(s * -0.14, -0.326, 0), 0.062, 0.043, '#1b6d5a');
          mount(hip, `leg-${s}-${i}`, leg, false, 'metal').position.set(s * 0.22, 0.155, 0);
        }
        // Buzzing translucent wings
        const wing = new THREE.Group();
        wing.position.set(s * 0.24, 0.92, 0.08);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(
          wing,
          `wing-${s}`,
          contour(0.72, 0.03, 0.36),
          wingMat,
          [s * 0.38, 0.08, -0.22],
          [0, s * -0.4, s * 0.24],
          false,
        );
      }
      // Head, mandibles & compound eyes
      const head = new THREE.Group();
      head.position.set(0, 0.64, 0.68);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.38, 0.28, 0.32), carapace, [0, 0, 0.08]);
      for (const s of [-1, 1] as const) {
        b.mesh(
          head,
          `mandible-${s}`,
          new THREE.ConeGeometry(0.06, 0.34, 4),
          violet,
          [s * 0.14, -0.06, 0.32],
          [Math.PI / 2, s * -0.28, 0],
        );
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.085, 6, 5), venom, [s * 0.16, 0.06, 0.18]);
      }
      break;
    }

    case 'aberrantSpirit': {
      parts.baseY = 1.34;
      parts.hoverAmp = 0.12;
      parts.spectral = true;
      const orbMat = b.mat({
        color: '#4b1f78',
        emissive: '#6e28b8',
        emissiveIntensity: 0.95,
        roughness: 0.38,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const sclera = b.mat({ color: '#ffe4a8', emissive: '#ffaa44', emissiveIntensity: 1.4 });
      const pupil = b.mat({ color: '#1b0528', emissive: '#d838ff', emissiveIntensity: 1.1 });
      const tentMat = b.mat({
        color: '#7834b8',
        emissive: '#a448ff',
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });

      // Central floating star-spawn orb + giant luminous eye
      b.mesh(body, 'orb', new THREE.IcosahedronGeometry(0.46, 1), orbMat);
      b.mesh(body, 'eye-white', new THREE.SphereGeometry(0.24, 10, 8), sclera, [0, 0.04, 0.34]);
      b.mesh(body, 'eye-pupil', contour(0.06, 0.22, 0.08), pupil, [0, 0.04, 0.54]);
      // Orbiting eldritch ring around orb
      b.mesh(
        body,
        'crown-ring',
        new THREE.TorusGeometry(0.64, 0.032, 6, 20).rotateX(1.25),
        tentMat,
        [0, 0.05, 0],
        undefined,
        false,
      );
      // 6 animated underside tentacles
      const tentacles: THREE.Object3D[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        const tPivot = new THREE.Group();
        tPivot.position.set(Math.cos(a) * 0.26, -0.34, Math.sin(a) * 0.26);
        body.add(tPivot);
        b.mesh(tPivot, `tent-${i}`, new THREE.ConeGeometry(0.075, 0.78, 5).rotateX(Math.PI), tentMat, [0, -0.38, 0]);
        tentacles.push(tPivot);
      }
      parts.tentacles = tentacles;
      parts.halo = addRuneRing(b, model, 0.56, '#b458ff', '#ff70e4');
      break;
    }

    case 'constructSpirit': {
      parts.hoverAmp = 0.02;
      const obsidian = b.mat({ color: '#272430', roughness: 0.42, metalness: 0.55 });
      const brass = b.mat({
        color: '#d4a246',
        emissive: '#946214',
        emissiveIntensity: 0.45,
        roughness: 0.32,
        metalness: 0.82,
      });
      const furnace = b.mat({ color: '#ffdd88', emissive: '#ff8e24', emissiveIntensity: 2.0 });

      // Heavy angular obsidian & brass clockwork golem
      b.mesh(body, 'torso', contour(0.76, 0.86, 0.56), obsidian, [0, 1.24, 0]);
      b.mesh(body, 'core', new THREE.OctahedronGeometry(0.22, 0), furnace, [0, 1.26, 0.26]);
      b.mesh(body, 'waist', new THREE.CylinderGeometry(0.24, 0.28, 0.24, 12), brass, [0, 0.72, 0]);
      for (const s of [-1, 1] as const) {
        const leg = legPivot(parts, s * 0.22, 0.67);
        b.mesh(leg, `leg-${s}`, contour(0.24, 0.66, 0.28), obsidian, [0, -0.33, 0]);
        b.mesh(leg, `knee-${s}`, contour(0.28, 0.14, 0.32), brass, [0, -0.25, 0.02]);
        const arm = new THREE.Group();
        arm.position.set(s * 0.56, 1.54, 0);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, contour(0.24, 0.84, 0.26), obsidian, [0, -0.38, 0]);
        b.mesh(arm, `cuff-${s}`, contour(0.28, 0.18, 0.3), brass, [0, -0.74, 0]);
      }
      // Rotating brass shoulder gears cleared behind the torso back wall (z = -0.28)
      const gears: THREE.Object3D[] = [];
      for (const s of [-1, 1] as const) {
        const gear = b.mesh(body, `gear-${s}`, new THREE.TorusGeometry(0.22, 0.055, 5, 8), brass, [
          s * 0.46,
          1.64,
          -0.34,
        ]);
        gears.push(gear);
      }
      parts.gears = gears;
      const head = new THREE.Group();
      head.position.set(0, 1.84, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'helm', contour(0.36, 0.34, 0.36), obsidian);
      b.mesh(head, 'visor', contour(0.28, 0.08, 0.06), furnace, [0, 0.02, 0.19]);
      break;
    }

    case 'elementalSpirit': {
      parts.baseY = 0.22;
      parts.hoverAmp = 0.1;
      parts.spectral = true;
      const core = b.mat({
        color: '#ffb444',
        emissive: '#ff5c18',
        emissiveIntensity: 1.45,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const charStone = b.mat({ color: '#2b1e24', emissive: '#782210', emissiveIntensity: 0.55, roughness: 0.65 });
      const storm = b.mat({
        color: '#9cf6ff',
        emissive: '#38d8ff',
        emissiveIntensity: 1.55,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      });

      // Swirling flame-vortex pedestal + elemental titan torso
      b.mesh(body, 'vortex', new THREE.ConeGeometry(0.42, 0.92, 12).rotateX(Math.PI), core, [0, 0.46, 0]);
      b.mesh(body, 'torso', new THREE.SphereGeometry(0.46, 10, 6).scale(1.1, 1.15, 0.85), charStone, [0, 1.24, 0]);
      b.mesh(
        body,
        'storm-arc',
        new THREE.TorusGeometry(0.62, 0.036, 5, 18).rotateX(1.15),
        storm,
        [0, 1.22, 0],
        undefined,
        false,
      );
      for (const s of [-1, 1] as const) {
        const arm = new THREE.Group();
        arm.position.set(s * 0.62, 1.48, 0.08);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `shoulder-${s}`, new THREE.OctahedronGeometry(0.22, 0), charStone, [0, 0.06, 0]);
        b.mesh(arm, `fist-${s}`, new THREE.SphereGeometry(0.2, 10, 6), core, [0, -0.56, 0.14]);
      }
      const head = new THREE.Group();
      head.position.set(0, 1.84, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'crown', new THREE.ConeGeometry(0.24, 0.48, 12), core, [0, 0.08, 0]);
      parts.halo = addRuneRing(b, model, 0.62, '#ff7a24', '#66f0ff');
      break;
    }

    case 'bestialSpirit': {
      parts.spectral = true;
      parts.hoverAmp = 0.05;
      const spirit = b.mat({
        color: '#88ffa8',
        emissive: '#38d874',
        emissiveIntensity: 1.35,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const gold = b.mat({ color: '#fff2a4', emissive: '#ffd24a', emissiveIntensity: 1.65 });
      b.mesh(body, 'torso', canineBody(0.38, 0.34, 0.84), spirit, [0, 0.5, 0]);
      b.mesh(body, 'mane', new THREE.SphereGeometry(0.26, 10, 6), gold, [0, 0.64, 0.28]);
      for (const [lx, lz] of [
        [-0.14, 0.28],
        [0.14, 0.28],
        [-0.14, -0.28],
        [0.14, -0.28],
      ] as const) {
        const leg = legPivot(parts, lx, 0.4, lz, lz > 0);
        b.mesh(leg, `leg-${lx}-${lz}`, contour(0.09, 0.4, 0.1), spirit, [0, -0.2, 0]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.72, 0.44);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.24, 0.22, 0.28), spirit, [0, 0, 0.08]);
      for (const s of [-1, 1] as const) {
        b.mesh(
          head,
          `crest-${s}`,
          new THREE.ConeGeometry(0.045, 0.28, 4),
          gold,
          [s * 0.12, 0.22, 0.02],
          [-0.3, 0, s * -0.35],
        );
      }
      tailPivot(parts, b.mesh(body, 'tail', brushTail(0.07, 0.4), gold, [0, 0.58, -0.54], [-1.0, 0, 0]), 0.4);
      parts.halo = addRuneRing(b, model, 0.46, '#5cf28c', '#ffe878');
      break;
    }

    case 'feySpirit': {
      parts.baseY = 0.24;
      parts.hoverAmp = 0.1;
      parts.spectral = true;
      parts.wingSpeed = 6.2;
      const bodyMat = b.mat({
        color: '#e6d8ff',
        emissive: '#a478ff',
        emissiveIntensity: 1.25,
        transparent: true,
        opacity: 0.88,
      });
      const wingMat = b.mat({
        color: '#b4f6ff',
        emissive: '#7ee8ff',
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const bladeMat = b.mat({ color: '#ffffff', emissive: '#94f0ff', emissiveIntensity: 2.0 });

      // Graceful hovering fey blade-dancer
      b.mesh(body, 'dress', new THREE.ConeGeometry(0.28, 0.74, 12), bodyMat, [0, 0.42, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.18, 0.14, 0.46, 12), bodyMat, [0, 0.92, 0]);
      const head = new THREE.Group();
      head.position.set(0, 1.28, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.SphereGeometry(0.15, 8, 7), bodyMat);
      b.mesh(
        head,
        'crescent',
        new THREE.TorusGeometry(0.18, 0.025, 5, 16, Math.PI * 1.2).rotateX(Math.PI / 2),
        bladeMat,
        [0, 0.18, 0],
      );
      // Moonlight butterfly/moth wings & twin starlight blades
      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.14, 1.0, -0.14);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(
          wing,
          `wing-top-${s}`,
          new THREE.CircleGeometry(0.38, 8).scale(1.2, 0.75, 1),
          wingMat,
          [s * 0.34, 0.16, -0.06],
          [0, s * -0.35, s * 0.25],
          false,
        );
        b.mesh(
          wing,
          `wing-bot-${s}`,
          new THREE.CircleGeometry(0.24, 7).scale(1.1, 0.8, 1),
          wingMat,
          [s * 0.24, -0.16, -0.08],
          [0, s * -0.3, s * -0.2],
          false,
        );
        const arm = new THREE.Group();
        arm.position.set(s * 0.26, 0.94, 0.12);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `blade-${s}`, contour(0.04, 0.62, 0.08), bladeMat, [0, -0.04, 0.24], [0.7, 0, 0]);
      }
      parts.halo = addRuneRing(b, model, 0.44, '#c48eff', '#88f4ff');
      break;
    }

    case 'undeadSpirit': {
      parts.baseY = 0.24;
      parts.hoverAmp = 0.1;
      parts.spectral = true;
      const cloak = b.mat({
        color: '#1e1b33',
        emissive: '#2c5e4e',
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      const ecto = b.mat({
        color: '#88ffa4',
        emissive: '#3ee878',
        emissiveIntensity: 1.55,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });

      // Tattered hovering hooded spectral wraith
      b.mesh(body, 'shroud', new THREE.ConeGeometry(0.38, 1.32, 12), cloak, [0, 0.72, 0]);
      b.mesh(body, 'shoulders', contour(0.68, 0.26, 0.34), cloak, [0, 1.32, 0]);
      const head = new THREE.Group();
      head.position.set(0, 1.56, 0.04);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'hood', new THREE.ConeGeometry(0.24, 0.44, 12), cloak, [0, 0.08, -0.02], [-0.14, 0, 0]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.042, 6, 5), ecto, [s * 0.08, 0.02, 0.14]);
        const arm = new THREE.Group();
        arm.position.set(s * 0.36, 1.24, 0.12);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `claw-${s}`, new THREE.ConeGeometry(0.08, 0.48, 4), ecto, [0, -0.18, 0.22], [1.15, 0, 0]);
      }
      parts.halo = addRuneRing(b, model, 0.5, '#4ee882', '#1a382c');
      break;
    }

    case 'pactFamiliar':
    case 'pactFamiliarInvested': {
      const invested = summonId === 'pactFamiliarInvested';
      parts.baseY = invested ? 0.36 : 0.12;
      parts.hoverAmp = invested ? 0.11 : 0.05;
      parts.spectral = true;
      parts.wingSpeed = invested ? 7.8 : 4.6;
      const hide = b.mat({
        color: invested ? '#6d1634' : '#3a1426',
        emissive: invested ? '#b8244e' : '#5e1424',
        emissiveIntensity: invested ? 0.72 : 0.42,
        roughness: 0.45,
        metalness: 0.25,
      });
      const accent = b.mat({
        color: invested ? '#ffda6c' : '#ff6a34',
        emissive: invested ? '#ffaa28' : '#e63c18',
        emissiveIntensity: invested ? 1.4 : 1.15,
      });
      const wingMat = b.mat({
        color: invested ? '#ff94bc' : '#64203c',
        emissive: invested ? '#d4386e' : '#3c1026',
        emissiveIntensity: invested ? 0.95 : 0.5,
        transparent: true,
        opacity: invested ? 0.72 : 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const s = invested ? 1.15 : 0.92;
      b.mesh(body, 'torso', new THREE.OctahedronGeometry(0.18 * s, 0).scale(0.95, 1.25, 0.9), hide, [0, 0.34 * s, 0]);
      const head = new THREE.Group();
      head.position.set(0, 0.6 * s, 0.03 * s);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.SphereGeometry(0.13 * s, 7, 6), hide);
      for (const side of [-1, 1] as const) {
        b.mesh(
          head,
          `horn-${side}`,
          new THREE.ConeGeometry(0.035 * s, 0.16 * s, 4),
          accent,
          [side * 0.09 * s, 0.14 * s, -0.02],
          [-0.25, 0, side * -0.4],
        );
        b.mesh(head, `eye-${side}`, new THREE.SphereGeometry(0.032 * s, 6, 5), accent, [
          side * 0.055 * s,
          0.02 * s,
          0.11 * s,
        ]);
        const wing = new THREE.Group();
        wing.position.set(side * 0.12 * s, 0.42 * s, -0.08 * s);
        body.add(wing);
        if (side < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(
          wing,
          `wing-${side}`,
          contour((invested ? 0.44 : 0.28) * s, 0.18 * s, 0.025),
          wingMat,
          [side * (invested ? 0.24 : 0.16) * s, 0.05 * s, -0.04],
          [0, side * -0.28, side * 0.26],
          false,
        );
      }
      tailPivot(
        parts,
        b.mesh(
          body,
          'stinger-tail',
          new THREE.ConeGeometry(0.042 * s, 0.36 * s, 5),
          accent,
          [0, 0.2 * s, -0.24 * s],
          [-1.35, 0, 0],
        ),
        0.36 * s,
      );
      if (invested) {
        b.mesh(head, 'crown', new THREE.TorusGeometry(0.16 * s, 0.02, 5, 16).rotateX(Math.PI / 2), accent, [
          0,
          0.16 * s,
          0,
        ]);
      }
      parts.halo = addRuneRing(
        b,
        model,
        invested ? 0.38 : 0.3,
        invested ? '#ffd468' : '#e03e52',
        invested ? '#d83882' : '#ff7b38',
      );
      break;
    }

    case 'primalBeastLand':
    case 'primalBeastLandTrained': {
      const trained = summonId === 'primalBeastLandTrained';
      parts.batchRigid = true;
      parts.hoverAmp = 0.02;
      const fur = b.mat({
        color: trained ? '#2c5a46' : '#3a623c',
        emissive: trained ? '#184034' : '#1b361c',
        emissiveIntensity: trained ? 0.42 : 0.22,
        roughness: 0.78,
      });
      const mane = b.mat({
        color: trained ? '#d8a648' : '#76a852',
        emissive: trained ? '#8c5a18' : '#386224',
        emissiveIntensity: trained ? 0.65 : 0.3,
        roughness: 0.7,
      });
      const eye = b.mat({
        color: trained ? '#fff2a4' : '#ffd866',
        emissive: trained ? '#ff9c34' : '#d89a1e',
        emissiveIntensity: 1.35,
      });
      const rune = b.mat({
        color: trained ? '#b88aff' : '#78e878',
        emissive: trained ? '#944eff' : '#42c452',
        emissiveIntensity: 1.25,
      });
      b.mesh(body, 'torso', canineBody(0.48, 0.42, 1.02), fur, [0, 0.6, 0]);
      b.mesh(body, 'mane', new THREE.SphereGeometry(0.32, 10, 6).scale(1.02, 0.96, 0.88), mane, [0, 0.74, 0.32]);
      for (const [lx, lz] of [
        [-0.17, 0.36],
        [0.17, 0.36],
        [-0.17, -0.36],
        [0.17, -0.36],
      ] as const) {
        const leg = legPivot(parts, lx, 0.48, lz, lz > 0);
        b.mesh(leg, `leg-${lx}-${lz}`, contour(0.13, 0.48, 0.14), fur, [0, -0.24, 0]);
        b.mesh(leg, `paw-${lx}-${lz}`, contour(0.15, 0.08, 0.18), mane, [0, -0.44, 0.02]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.84, 0.56);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.3, 0.26, 0.36), fur, [0, 0, 0.08]);
      b.mesh(head, 'snout', contour(0.18, 0.14, 0.24), fur, [0, -0.05, 0.3]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.042, 6, 5), eye, [s * 0.09, 0.06, 0.24]);
        b.mesh(
          head,
          `horn-${s}`,
          new THREE.ConeGeometry(0.05, trained ? 0.34 : 0.24, 4),
          trained ? rune : mane,
          [s * 0.14, trained ? 0.26 : 0.2, 0],
          [-0.35, 0, s * -0.38],
        );
      }
      if (trained) {
        b.mesh(
          body,
          'collar',
          new THREE.TorusGeometry(0.29, 0.04, 6, 16).rotateX(Math.PI / 2 - 0.3),
          rune,
          [0, 0.78, 0.44],
        );
        parts.halo = addRuneRing(b, model, 0.54, '#a878ff', '#ffe278');
      }
      tailPivot(parts, b.mesh(body, 'tail', brushTail(0.09, 0.48), mane, [0, 0.7, -0.66], [-1.05, 0, 0]), 0.48);
      break;
    }

    case 'phantasmalBeast': {
      parts.spectral = true;
      parts.hoverAmp = 0.06;
      const illus = b.mat({
        color: '#c8a8ff',
        emissive: '#884eff',
        emissiveIntensity: 1.25,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const wisp = b.mat({
        color: '#f2e8ff',
        emissive: '#ff88e4',
        emissiveIntensity: 1.45,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      b.mesh(body, 'torso', canineBody(0.36, 0.32, 0.8), illus, [0, 0.48, 0]);
      b.mesh(body, 'shroud', new THREE.SphereGeometry(0.25, 10, 6).scale(1.05, 0.85, 1.1), wisp, [0, 0.64, 0.22]);
      for (const [lx, lz] of [
        [-0.13, 0.26],
        [0.13, 0.26],
        [-0.13, -0.26],
        [0.13, -0.26],
      ] as const) {
        const leg = legPivot(parts, lx, 0.38, lz, lz > 0);
        b.mesh(leg, `leg-${lx}-${lz}`, contour(0.09, 0.38, 0.09), illus, [0, -0.19, 0]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.7, 0.42);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.24, 0.2, 0.3), illus, [0, 0, 0.08]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `ear-${s}`, new THREE.ConeGeometry(0.045, 0.18, 4), wisp, [s * 0.1, 0.18, 0.02]);
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.036, 6, 5), wisp, [s * 0.07, 0.04, 0.22]);
      }
      tailPivot(parts, b.mesh(body, 'tail', brushTail(0.08, 0.42), wisp, [0, 0.56, -0.52], [-1.1, 0, 0]), 0.42);
      parts.halo = addRuneRing(b, model, 0.44, '#b87cff', '#ff96ea');
      break;
    }

    case 'phantasmalFey': {
      parts.baseY = 0.2;
      parts.hoverAmp = 0.09;
      parts.spectral = true;
      parts.wingSpeed = 6.8;
      const veil = b.mat({
        color: '#b8f4ff',
        emissive: '#58b8ff',
        emissiveIntensity: 1.2,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      });
      const wingMat = b.mat({
        color: '#f0b8ff',
        emissive: '#c878ff',
        emissiveIntensity: 1.35,
        transparent: true,
        opacity: 0.54,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const star = b.mat({
        color: '#ffffff',
        emissive: '#a4f8ff',
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      });
      b.mesh(body, 'cloak', new THREE.ConeGeometry(0.24, 0.66, 12), veil, [0, 0.36, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.15, 0.12, 0.38, 12), veil, [0, 0.8, 0]);
      const head = new THREE.Group();
      head.position.set(0, 1.12, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.SphereGeometry(0.13, 8, 7), veil);
      b.mesh(
        head,
        'crown',
        new THREE.TorusGeometry(0.16, 0.02, 5, 16, Math.PI * 1.2).rotateX(Math.PI / 2),
        star,
        [0, 0.15, 0],
      );
      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.12, 0.86, -0.12);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(
          wing,
          `wing-top-${s}`,
          new THREE.CircleGeometry(0.32, 8).scale(1.18, 0.72, 1),
          wingMat,
          [s * 0.3, 0.14, -0.05],
          [0, s * -0.35, s * 0.25],
          false,
        );
        b.mesh(
          wing,
          `wing-bot-${s}`,
          new THREE.CircleGeometry(0.2, 7).scale(1.08, 0.76, 1),
          wingMat,
          [s * 0.2, -0.14, -0.06],
          [0, s * -0.3, s * -0.2],
          false,
        );
        const arm = new THREE.Group();
        arm.position.set(s * 0.22, 0.82, 0.1);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `blade-${s}`, contour(0.035, 0.5, 0.065), star, [0, -0.02, 0.2], [0.7, 0, 0]);
      }
      parts.halo = addRuneRing(b, model, 0.4, '#88f0ff', '#df8cff');
      break;
    }
  }

  return b.finalize(c.id, key, def, def.height, parts);
}
