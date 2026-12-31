/**
 * Stylized low-poly procedural 3D creatures for:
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
import { legendaryAura } from './legendaryAura';
import type { CharacterDef, CharacterView } from './loadCharacter';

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
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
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
  fadeMats: FadeMatEntry[];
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

/** Articulated procedural animator for all stylized low-poly beasts & summons. */
export class ProceduralCreatureAnimator implements CharacterAnimator {
  private base: BaseState = 'idle';
  private current: AnimState = 'idle';
  private oneShot: ProcOneShot | null = null;
  private clock = 0;
  private lean = 0;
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
    return this.base === 'run' ? 0.24 : this.base === 'walk' ? 0.12 : 0;
  }

  private setFade(opacityScale: number, glowBoost: number): void {
    const mats = this.parts.fadeMats;
    for (let i = 0; i < mats.length; i++) {
      const entry = mats[i] as FadeMatEntry;
      if (this.parts.spectral && opacityScale < 1 && !entry.mat.transparent) {
        entry.mat.transparent = true;
        entry.mat.depthWrite = false;
        entry.mat.needsUpdate = true;
      }
      if (entry.mat.transparent) entry.mat.opacity = entry.baseOpacity * opacityScale;
      const em = entry.mat as THREE.Material & { emissiveIntensity?: number };
      if (typeof em.emissiveIntensity === 'number') {
        em.emissiveIntensity = entry.baseEmissiveIntensity * glowBoost;
      }
    }
  }

  private applyPose(): void {
    const p = this.parts;
    const t = this.clock;
    const hoverAmp = p.hoverAmp ?? 0.04;
    p.animateDetails?.(t);
    p.aura?.update(t, this.base !== 'dead' && this.base !== 'downed' && this.oneShot?.state !== 'death');
    if (p.mantle) {
      p.mantle.rotation.x = 0.26 + 0.084 * Math.sin(t * 1.84) + this.lean;
      p.mantle.rotation.z = 0.064 * Math.sin(t * 1.42);
    }

    if (p.halo) {
      p.halo.rotation.y = t * 1.1;
      const hs = 1 + 0.05 * Math.sin(t * 2.8);
      p.halo.scale.setScalar(hs);
      p.halo.visible = this.base !== 'dead';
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
    if (p.tail) {
      p.tail.rotation.y = Math.sin(t * 2.8) * 0.24;
    }

    const wingFreq = (p.wingSpeed ?? 4.2) * (this.base === 'run' ? 1.7 : this.base === 'walk' ? 1.3 : 1);
    const wingBeat = Math.sin(t * wingFreq) * (p.aura ? 0.23 : 0.32);
    if (p.aura) {
      const sweep = 0.08 * Math.sin(t * wingFreq - 1.1);
      if (p.leftWing) p.leftWing.rotation.y = -sweep;
      if (p.rightWing) p.rightWing.rotation.y = sweep;
    }
    if (p.leftWing) p.leftWing.rotation.z = 0.22 + wingBeat;
    if (p.rightWing) p.rightWing.rotation.z = -0.22 - wingBeat;

    // Reset sub-limbs to neutral before applying base / one-shot pose.
    if (p.head) p.head.rotation.set(Math.sin(t * 1.8) * 0.05, Math.sin(t * 1.1) * 0.08, 0);
    if (p.leftArm) p.leftArm.rotation.set(0, 0, 0);
    if (p.rightArm) p.rightArm.rotation.set(0, 0, 0);

    const o = this.oneShot;
    if (o) {
      const u = THREE.MathUtils.clamp(o.elapsed / o.duration, 0, 1);
      if (o.state === 'death') {
        if (p.spectral) {
          const fade = Math.max(0, 1 - u);
          p.body.position.set(0, p.baseY + u * 1.1, 0);
          p.body.rotation.set(0.12 * u, u * Math.PI * 1.8, 0);
          p.body.scale.setScalar(Math.max(0.02, 1 - 0.85 * u * u));
          this.setFade(fade, 1 + 0.7 * u);
        } else {
          const fall = Math.sin(u * Math.PI * 0.5);
          p.body.position.set(0, p.baseY * (1 - 0.65 * fall), 0);
          p.body.rotation.set(0, 0, 1.45 * fall);
          p.body.scale.set(1, 1 - 0.15 * fall, 1);
        }
        return;
      }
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
        if (o.state === 'beast_roar' && p.head) {
          p.head.rotation.x = -0.35 * Math.sin(Math.PI * u);
        }
        if (o.state === 'smite_cleave' && p.rightArm) {
          p.rightArm.rotation.x = u < 0.4 ? -1.4 * (u / 0.4) : THREE.MathUtils.lerp(-1.4, 1.25, (u - 0.4) / 0.6);
        }
        this.setFade(1, 1 + 0.55 * Math.sin(Math.PI * u));
        return;
      }
      if (
        o.state === 'attack_melee' ||
        o.state === 'attack_heavy' ||
        o.state === 'attack_ranged' ||
        o.state === 'cast'
      ) {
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
      // hit / dodge / rally / guard / invoke / jump / interact / downed
      const pulse = Math.sin(u * Math.PI);
      const back = o.state === 'hit' || o.state === 'dodge' ? -0.18 : 0;
      p.body.position.set(0, p.baseY + (o.state === 'jump' ? 0.35 : 0.08) * pulse, back * pulse);
      p.body.rotation.set((o.state === 'hit' ? -0.25 : 0.1) * pulse, (o.state === 'dodge' ? 0.45 : 0) * pulse, 0);
      p.body.scale.setScalar(1);
      this.setFade(1, 1 + 0.25 * pulse);
      return;
    }

    if (this.base === 'dead') {
      if (p.spectral) {
        p.body.position.set(0, p.baseY + 1.2, 0);
        p.body.scale.setScalar(0.001);
        this.setFade(0, 0);
      } else {
        this.setFade(1, 0);
        p.body.position.set(0, p.baseY * 0.35, 0);
        p.body.rotation.set(0, 0, 1.45);
        p.body.scale.set(1, 0.85, 1);
      }
      return;
    }

    this.setFade(1, 1);
    p.body.scale.setScalar(1);

    if (this.base === 'downed') {
      p.body.position.set(0, p.baseY * 0.45, 0);
      p.body.rotation.set(0.38, 0, 0.25);
      p.body.scale.set(1.06, 0.56, 1.06);
      return;
    }

    if (this.base === 'run' || this.base === 'walk') {
      const fast = this.base === 'run';
      const freq = (fast ? 9.2 : 6.2) * this.locomotionScale;
      const bounce = Math.abs(Math.sin(t * freq)) * (fast ? 0.14 : 0.08);
      const sway = Math.sin(t * freq) * (fast ? 0.09 : 0.05);
      p.body.position.set(0, p.baseY + bounce, 0);
      p.body.rotation.set(this.lean, 0, sway);
      if (p.leftArm) p.leftArm.rotation.x = Math.sin(t * freq) * 0.48;
      if (p.rightArm) p.rightArm.rotation.x = -Math.sin(t * freq) * 0.48;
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
  const geometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const fadeMats: FadeMatEntry[] = [];
  const meshes: THREE.Mesh[] = [];
  const model = new THREE.Group();
  model.name = `model:${keyPrefix}`;
  const body = new THREE.Group();
  body.name = `${keyPrefix}:body`;
  model.add(body);
  let matIndex = 0;

  const b: Builder = {
    trackGeo<T extends THREE.BufferGeometry>(g: T): T {
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      sanitizeGeometryNormals(g);
      geometries.push(g);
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
          kind: opts.vfx ? 'vfx' : 'character',
          color: opts.color,
          ...(opts.emissive ? { emissive: opts.emissive, emissiveIntensity: safeEm } : {}),
          roughness: THREE.MathUtils.clamp(opts.roughness ?? 0.72, 0.08, 1),
          ...(opts.metalness !== undefined ? { metalness: THREE.MathUtils.clamp(opts.metalness, 0, 1) } : {}),
          ...(opts.transparent ? { transparent: true, opacity: opts.opacity ?? 0.85 } : {}),
          ...(opts.side !== undefined ? { side: opts.side } : {}),
          key: `proc:${keyPrefix}:m${matIndex++}`,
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
      geometries.push(geo);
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
        onMesh?.('character', m);
      }
      return m;
    },
    finalize(id, key, def, height, parts) {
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

      const colliderGeo = b.trackGeo(new THREE.CylinderGeometry(def.radius, def.radius, height, 8));
      const colliderMat = new THREE.MeshBasicMaterial({ visible: false });
      ownedMaterials.push(colliderMat);
      const collider = new THREE.Mesh(colliderGeo, colliderMat);
      collider.position.y = height / 2;
      collider.name = `collider:${id}:${key}`;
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
          for (const g of geometries) g.dispose();
          geometries.length = 0;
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
  const parts: CreatureRigParts = { body, baseY: 0, fadeMats: [] };

  switch (form) {
    case 'polarBear':
    case 'brownBear': {
      const polar = form === 'polarBear';
      const fur = b.mat({ color: polar ? '#eef4fc' : '#6c452c', roughness: 0.88 });
      const shade = b.mat({ color: polar ? '#c7d9ec' : '#4a2e1d', roughness: 0.9 });
      const dark = b.mat({ color: '#1d1d24', roughness: 0.5 });
      const eye = b.mat({
        color: polar ? '#9cecff' : '#ffd070',
        emissive: polar ? '#5ed6ff' : '#d89020',
        emissiveIntensity: 0.9,
      });

      // Broad hunched bear torso & thick shoulder hump
      b.mesh(body, 'torso', new THREE.BoxGeometry(0.92, 0.78, 1.48), fur, [0, 0.82, 0]);
      b.mesh(body, 'hump', new THREE.DodecahedronGeometry(0.46, 0).scale(1.05, 0.88, 1.05), shade, [0, 1.12, 0.25]);
      // 4 sturdy legs with dark claws
      const legOffsets: [number, number, number][] = [
        [-0.36, 0.34, 0.48],
        [0.36, 0.34, 0.48],
        [-0.36, 0.34, -0.48],
        [0.36, 0.34, -0.48],
      ];
      for (let i = 0; i < legOffsets.length; i++) {
        const [lx, ly, lz] = legOffsets[i] as [number, number, number];
        b.mesh(body, `leg-${i}`, new THREE.BoxGeometry(0.28, 0.68, 0.3), shade, [lx, ly, lz]);
        b.mesh(body, `claw-${i}`, new THREE.BoxGeometry(0.24, 0.08, 0.16), dark, [lx, 0.04, lz + 0.14]);
      }
      // Head, snout, round ears, glowing eyes
      const head = new THREE.Group();
      head.position.set(0, 1.06, 0.76);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.56, 0.48, 0.52), fur, [0, 0, 0.14]);
      b.mesh(head, 'snout', new THREE.BoxGeometry(0.32, 0.26, 0.32), shade, [0, -0.06, 0.44]);
      b.mesh(head, 'nose', new THREE.BoxGeometry(0.14, 0.1, 0.08), dark, [0, 0.02, 0.61]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `ear-${s}`, new THREE.SphereGeometry(0.11, 7, 6), shade, [s * 0.22, 0.24, 0.08]);
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.045, 6, 5), eye, [s * 0.16, 0.08, 0.39]);
      }
      const tail = b.mesh(body, 'tail', new THREE.SphereGeometry(0.14, 6, 5), fur, [0, 0.9, -0.78]);
      parts.tail = tail;
      break;
    }

    case 'giantApe': {
      const darkFur = b.mat({ color: '#2b2c36', roughness: 0.9 });
      const silver = b.mat({ color: '#9aa4b4', roughness: 0.84 });
      const skin = b.mat({ color: '#3b333a', roughness: 0.75 });
      const eye = b.mat({ color: '#ffcf66', emissive: '#e89820', emissiveIntensity: 0.9 });

      // Massive barrel torso + silverback mantle
      b.mesh(body, 'torso', new THREE.BoxGeometry(1.18, 1.15, 0.86), darkFur, [0, 1.24, 0.05], [0.16, 0, 0]);
      b.mesh(body, 'silverback', new THREE.BoxGeometry(1.06, 0.78, 0.34), silver, [0, 1.38, -0.28], [0.22, 0, 0]);
      b.mesh(body, 'chest', new THREE.BoxGeometry(0.94, 0.62, 0.24), skin, [0, 1.32, 0.44], [0.12, 0, 0]);
      // Sturdy crouched legs
      for (const s of [-1, 1] as const) {
        b.mesh(body, `leg-${s}`, new THREE.BoxGeometry(0.38, 0.82, 0.42), darkFur, [s * 0.36, 0.4, -0.1]);
      }
      // Huge knuckle-dragging forearms
      for (const s of [-1, 1] as const) {
        const arm = new THREE.Group();
        arm.position.set(s * 0.76, 1.62, 0.12);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `upper-${s}`, new THREE.BoxGeometry(0.36, 0.86, 0.38), darkFur, [0, -0.36, 0.1], [-0.15, 0, 0]);
        b.mesh(arm, `fist-${s}`, new THREE.DodecahedronGeometry(0.28, 0), skin, [0, -0.92, 0.22]);
      }
      // Heavy brow gorilla head
      const head = new THREE.Group();
      head.position.set(0, 1.98, 0.32);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.56, 0.56, 0.56), darkFur, [0, 0.08, 0]);
      b.mesh(head, 'crest', new THREE.ConeGeometry(0.24, 0.24, 6), darkFur, [0, 0.42, -0.04]);
      b.mesh(head, 'jaw', new THREE.BoxGeometry(0.46, 0.28, 0.34), skin, [0, -0.1, 0.22]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.055, 6, 5), eye, [s * 0.14, 0.12, 0.28]);
      }
      break;
    }

    case 'giantCrocodile': {
      const scales = b.mat({ color: '#3b5b36', roughness: 0.72 });
      const ridge = b.mat({ color: '#263b23', roughness: 0.8 });
      const belly = b.mat({ color: '#9ca478', roughness: 0.85 });
      const tooth = b.mat({ color: '#f4eed8', roughness: 0.4 });
      const eye = b.mat({ color: '#f5d442', emissive: '#d89b14', emissiveIntensity: 1.0 });

      b.mesh(body, 'torso', new THREE.BoxGeometry(0.92, 0.44, 1.68), scales, [0, 0.38, 0]);
      b.mesh(body, 'belly', new THREE.BoxGeometry(0.84, 0.14, 1.54), belly, [0, 0.16, 0]);
      for (let i = 0; i < 6; i++) {
        b.mesh(body, `scute-${i}`, new THREE.ConeGeometry(0.11, 0.2, 4), ridge, [0, 0.66, -0.65 + i * 0.26]);
      }
      // 4 splayed legs
      for (const [lx, lz] of [
        [-0.56, 0.52],
        [0.56, 0.52],
        [-0.56, -0.52],
        [0.56, -0.52],
      ] as const) {
        b.mesh(body, `leg-${lx}-${lz}`, new THREE.BoxGeometry(0.3, 0.26, 0.26), scales, [lx, 0.14, lz]);
      }
      // Elongated snapping jaws
      const head = new THREE.Group();
      head.position.set(0, 0.42, 0.86);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'upperJaw', new THREE.BoxGeometry(0.46, 0.22, 0.94), scales, [0, 0.06, 0.42]);
      b.mesh(head, 'lowerJaw', new THREE.BoxGeometry(0.42, 0.12, 0.88), belly, [0, -0.1, 0.4]);
      for (let i = 0; i < 4; i++) {
        for (const s of [-1, 1] as const) {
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
      b.mesh(tail, 'tail-a', new THREE.BoxGeometry(0.54, 0.3, 0.72), scales, [0, 0, -0.34]);
      b.mesh(tail, 'tail-b', new THREE.ConeGeometry(0.24, 0.88, 4), ridge, [0, -0.02, -1.04], [-Math.PI / 2, 0, 0]);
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

      b.mesh(body, 'torso', new THREE.ConeGeometry(0.36, 1.02, 7).rotateX(Math.PI * 0.42), feather, [0, 0.52, 0]);
      const head = new THREE.Group();
      head.position.set(0, 0.82, 0.42);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.SphereGeometry(0.22, 8, 7), headWhite, [0, 0, 0.05]);
      b.mesh(head, 'beak', new THREE.ConeGeometry(0.09, 0.28, 5).rotateX(Math.PI * 0.56), gold, [0, -0.04, 0.28]);
      // Wide spread articulated wings
      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.26, 0.66, 0.05);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(wing, `inner-${s}`, new THREE.BoxGeometry(0.76, 0.08, 0.52), feather, [s * 0.38, 0, -0.04]);
        b.mesh(
          wing,
          `outer-${s}`,
          new THREE.BoxGeometry(0.62, 0.06, 0.36),
          darkTip,
          [s * 0.96, 0.04, -0.12],
          [0, s * -0.18, 0],
        );
      }
      // Tail fan & talons
      const tail = b.mesh(
        body,
        'tail',
        new THREE.BoxGeometry(0.56, 0.06, 0.52),
        headWhite,
        [0, 0.36, -0.62],
        [-0.25, 0, 0],
      );
      parts.tail = tail;
      for (const s of [-1, 1] as const) {
        b.mesh(body, `talon-${s}`, new THREE.ConeGeometry(0.08, 0.28, 4), gold, [s * 0.16, 0.14, 0.06]);
      }
      break;
    }

    case 'sheep': {
      const wool = b.mat({ color: '#f5f1e6', roughness: 0.95 });
      const face = b.mat({ color: '#2b282c', roughness: 0.8 });
      // Fluffy multi-puff wool cloud body
      b.mesh(body, 'wool-main', new THREE.DodecahedronGeometry(0.32, 0).scale(1.0, 0.92, 1.32), wool, [0, 0.44, 0]);
      b.mesh(body, 'wool-top', new THREE.DodecahedronGeometry(0.24, 0), wool, [0, 0.62, 0.08]);
      b.mesh(body, 'wool-back', new THREE.DodecahedronGeometry(0.24, 0), wool, [0, 0.48, -0.28]);
      for (const [lx, lz] of [
        [-0.14, 0.22],
        [0.14, 0.22],
        [-0.14, -0.22],
        [0.14, -0.22],
      ] as const) {
        b.mesh(body, `hoof-${lx}-${lz}`, new THREE.CylinderGeometry(0.045, 0.04, 0.3, 6), face, [lx, 0.15, lz]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.56, 0.38);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.22, 0.2, 0.26), face, [0, 0, 0.08]);
      b.mesh(head, 'tuft', new THREE.SphereGeometry(0.11, 6, 5), wool, [0, 0.12, 0.04]);
      for (const s of [-1, 1] as const) {
        b.mesh(
          head,
          `ear-${s}`,
          new THREE.BoxGeometry(0.14, 0.06, 0.08),
          face,
          [s * 0.16, 0.02, 0.04],
          [0, 0, s * -0.45],
        );
      }
      parts.tail = b.mesh(body, 'tail', new THREE.SphereGeometry(0.09, 6, 5), wool, [0, 0.46, -0.46]);
      break;
    }

    case 'frog': {
      const green = b.mat({ color: '#45a84e', roughness: 0.58 });
      const belly = b.mat({ color: '#c8e48e', roughness: 0.72 });
      const eye = b.mat({ color: '#ffe052', emissive: '#c88c10', emissiveIntensity: 0.6 });
      b.mesh(body, 'torso', new THREE.SphereGeometry(0.22, 8, 7).scale(1.15, 0.78, 1.25), green, [0, 0.2, 0]);
      b.mesh(body, 'belly', new THREE.SphereGeometry(0.18, 7, 6).scale(1.05, 0.5, 1.1), belly, [0, 0.12, 0.03]);
      for (const s of [-1, 1] as const) {
        b.mesh(body, `hind-${s}`, new THREE.BoxGeometry(0.14, 0.12, 0.24), green, [s * 0.22, 0.08, -0.1]);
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
      b.mesh(body, 'torso', new THREE.BoxGeometry(0.86, 0.88, 1.56), hide, [0, 1.32, 0.05], [-0.26, 0, 0]);
      b.mesh(body, 'belly', new THREE.BoxGeometry(0.7, 0.28, 1.28), belly, [0, 0.96, 0.1], [-0.26, 0, 0]);
      // Muscular hind legs
      for (const s of [-1, 1] as const) {
        b.mesh(body, `thigh-${s}`, new THREE.BoxGeometry(0.36, 0.72, 0.56), hide, [s * 0.44, 0.88, -0.12]);
        b.mesh(body, `shin-${s}`, new THREE.BoxGeometry(0.24, 0.64, 0.28), stripe, [s * 0.44, 0.34, -0.02]);
        b.mesh(body, `foot-${s}`, new THREE.BoxGeometry(0.32, 0.12, 0.48), stripe, [s * 0.44, 0.06, 0.12]);
        // Comical tiny forelimbs
        b.mesh(body, `arm-${s}`, new THREE.BoxGeometry(0.11, 0.28, 0.14), hide, [s * 0.38, 1.26, 0.66], [0.65, 0, 0]);
      }
      // Massive boxy skull & hinged jaw
      const head = new THREE.Group();
      head.position.set(0, 1.88, 0.82);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.56, 0.44, 0.94), hide, [0, 0.14, 0.34]);
      b.mesh(head, 'jaw', new THREE.BoxGeometry(0.46, 0.22, 0.84), belly, [0, -0.18, 0.32], [0.16, 0, 0]);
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
      b.mesh(tail, 'tail-a', new THREE.BoxGeometry(0.52, 0.48, 0.86), hide, [0, 0, -0.4]);
      b.mesh(tail, 'tail-b', new THREE.ConeGeometry(0.24, 1.15, 5), stripe, [0, 0.04, -1.28], [-Math.PI / 2, 0, 0]);
      break;
    }

    case 'giantConstrictor': {
      const scales = b.mat({ color: '#24583c', roughness: 0.65 });
      const accent = b.mat({ color: '#142a22', roughness: 0.72 });
      const eye = b.mat({ color: '#ffae28', emissive: '#ff7b00', emissiveIntensity: 1.2 });
      const tongue = b.mat({ color: '#e6284c', emissive: '#a01028', emissiveIntensity: 0.8 });

      // Coiled towering serpent rings
      b.mesh(body, 'coil-base', new THREE.TorusGeometry(0.54, 0.18, 7, 18).rotateX(Math.PI / 2), scales, [0, 0.18, 0]);
      b.mesh(body, 'coil-mid', new THREE.TorusGeometry(0.42, 0.15, 7, 16).rotateX(Math.PI / 2), accent, [0, 0.46, 0]);
      // Rising S-curved neck
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.32, 0.48, 0.1),
        new THREE.Vector3(0.1, 0.92, -0.14),
        new THREE.Vector3(-0.08, 1.38, 0.14),
        new THREE.Vector3(0, 1.66, 0.34),
      ]);
      b.mesh(body, 'neck', new THREE.TubeGeometry(curve, 14, 0.13, 7, false), scales);
      const head = new THREE.Group();
      head.position.set(0, 1.68, 0.36);
      body.add(head);
      parts.head = head;
      b.mesh(
        head,
        'skull',
        new THREE.ConeGeometry(0.24, 0.56, 5).rotateX(Math.PI / 2).scale(1.1, 0.65, 1),
        accent,
        [0, 0, 0.22],
      );
      b.mesh(head, 'tongue', new THREE.BoxGeometry(0.04, 0.02, 0.24), tongue, [0, -0.04, 0.54]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.055, 6, 5), eye, [s * 0.14, 0.06, 0.24]);
      }
      break;
    }
  }

  return b.finalize(c.id, key, def, def.height, parts);
}

// ─── All 9 Procedural Level 2–4 Summons ───────────────────────────────────────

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
      parts.wingSpeed = 1.6;
      parts.hoverAmp = 0.07;
      const scales = b.mat({ color: ghost ? '#247da3' : '#271d36', metalness: 0.5, roughness: 0.38 });
      const ember = b.mat({
        color: ghost ? '#a0fffe' : '#ff7935',
        emissive: ghost ? '#0c94db' : '#cc3208',
        emissiveIntensity: 1.4,
        side: THREE.DoubleSide,
      });
      b.mesh(body, 'haunches', new THREE.DodecahedronGeometry(0.81).scale(0.9, 1, 1.37), scales, [0, 1.02, 0]);
      b.mesh(body, 'neck', new THREE.CylinderGeometry(0.29, 0.5, 1.2, 7).rotateX(0.61), scales, [0, 1.63, 0.69]);
      const head = new THREE.Group();
      head.position.set(0, 2.14, 1.07);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'jaws', new THREE.DodecahedronGeometry(0.4).scale(1, 0.8, 1.65), scales, [0, 0, 0.16]);
      for (const s of [-1, 1]) {
        b.mesh(head, 'horn', new THREE.ConeGeometry(0.13, 0.7, 5).rotateX(-0.67), ember, [s * 0.23, 0.29, -0.17]);
        b.mesh(head, 'eye', new THREE.OctahedronGeometry(0.085), ember, [s * 0.31, 0.07, 0.37]);
        for (const z of [-0.5, 0.48])
          b.mesh(body, 'claw', new THREE.CylinderGeometry(0.17, 0.23, 0.78, 5), scales, [s * 0.46, 0.41, z]);
        const wing = new THREE.Group();
        wing.position.set(0.42 * s, 1.46, 0);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        const membrane = new THREE.BufferGeometry();
        membrane.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(
            [0, 0, 0, s * 1.12, 1.1, 0, s * 2.15, 0.38, -0.65, s * 1.26, 0.13, -0.83, s * 0.52, -0.24, -1.03],
            3,
          ),
        );
        membrane.setIndex([0, 1, 3, 1, 2, 3, 0, 3, 4]);
        membrane.computeVertexNormals();
        b.mesh(wing, 'wing', membrane, ember);
        b.mesh(wing, 'spar', new THREE.CylinderGeometry(0.07, 0.14, 1.56, 6).rotateZ(-s * 0.8), scales, [
          s * 0.55,
          0.54,
          0,
        ]);
      }
      b.mesh(body, 'tail', new THREE.ConeGeometry(0.4, 2.15, 7).rotateX(-1.85), scales, [0, 0.78, -1.41]);
      if (!ghost) {
        const ridge = new SpellGeometry();
        for (let i = 0; i < 7; i++) {
          const h = 0.32 + 0.064 * i;
          ridge.piece(
            new THREE.OctahedronGeometry()
              .scale(0.13, h, 0.2)
              .rotateX(-0.57)
              .translate(0, 1.07 + i * 0.154, -1.23 + i * 0.32),
            '#443653',
          );
          ridge.piece(
            new THREE.OctahedronGeometry()
              .scale(0.065, h * 0.5, 0.084)
              .rotateX(-0.57)
              .translate(0, 1.11 + i * 0.154 + h * 0.52, -1.23 + i * 0.32 - h * 0.33),
            '#ff9545',
          );
        }
        b.mesh(
          body,
          'obsidian-ridge',
          ridge.build(),
          b.trackMat(new THREE.MeshBasicMaterial({ vertexColors: true })),
          undefined,
          undefined,
          false,
        );
        parts.halo = addRuneRing(b, model, 1.1, '#ff5534', '#ab70ff');
      }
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
      b.mesh(body, 'palm', new THREE.DodecahedronGeometry(0.62).scale(1, 1, 0.54), skin, [0, 0.78, 0]);
      b.mesh(body, 'cuff', new THREE.CylinderGeometry(0.38, 0.46, 0.21, 8), gold, [0, 0.25, 0]);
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
          i % 2 ? new THREE.BoxGeometry(0.16, 0.36, 0.18) : new THREE.TorusGeometry(0.13, 0.045, 4, 8),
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
        new THREE.CylinderGeometry(0.29, shade ? 0.44 : 0.23, shade ? 1.14 : 0.67, 7),
        cloth,
        [0, shade ? 0.72 : 0.96, 0],
        [shade ? 0 : 0.26, 0, 0],
      );
      b.mesh(body, 'head', new THREE.DodecahedronGeometry(0.235), skin, [0, 1.46, shade ? 0 : 0.19]);
      for (const s of [-1, 1]) {
        b.mesh(body, 'eye', new THREE.OctahedronGeometry(0.044), glint, [s * 0.08, 1.48, shade ? 0.2 : 0.39]);
        if (!shade) b.mesh(body, 'shin', new THREE.BoxGeometry(0.16, 0.68, 0.17), skin, [s * 0.14, 0.34, 0]);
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
      b.mesh(body, 'skirt', new THREE.ConeGeometry(0.44, 0.95, 7), armor, [0, 0.48, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.36, 0.28, 0.78, 7), armor, [0, 1.28, 0]);
      for (const s of [-1, 1] as const) {
        b.mesh(body, `pauldron-${s}`, new THREE.DodecahedronGeometry(0.22, 0), armor, [s * 0.44, 1.56, 0]);
      }
      const head = new THREE.Group();
      head.position.set(0, 1.84, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'helm', new THREE.CylinderGeometry(0.18, 0.2, 0.34, 7), armor);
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
          new THREE.BoxGeometry(0.95, 0.36, 0.06),
          wingMat,
          [s * 0.56, 0.22, -0.1],
          [0, s * -0.32, s * 0.35],
          false,
        );
        b.mesh(
          wing,
          `wing-lo-${s}`,
          new THREE.BoxGeometry(0.72, 0.26, 0.05),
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
        b.mesh(swordArm, 'blade', new THREE.BoxGeometry(0.1, 1.48, 0.04), bladeMat, [0, 0.32, 0.16]);
        b.mesh(swordArm, 'guard', new THREE.BoxGeometry(0.38, 0.08, 0.1), armor, [0, -0.4, 0.16]);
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
      b.mesh(body, 'torso', new THREE.BoxGeometry(0.42, 0.38, 0.96), ghost, [0, 0.56, 0]);
      for (const [lx, lz] of [
        [-0.15, 0.32],
        [0.15, 0.32],
        [-0.15, -0.32],
        [0.15, -0.32],
      ] as const) {
        b.mesh(body, `leg-${lx}-${lz}`, new THREE.BoxGeometry(0.11, 0.44, 0.12), ghost, [lx, 0.24, lz]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.78, 0.48);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.28, 0.26, 0.34), ghost, [0, 0, 0.1]);
      b.mesh(head, 'snout', new THREE.BoxGeometry(0.16, 0.14, 0.22), ghost, [0, -0.04, 0.32]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `ear-${s}`, new THREE.ConeGeometry(0.06, 0.2, 4), ghost, [s * 0.11, 0.2, 0.04]);
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.036, 6, 5), eye, [s * 0.08, 0.05, 0.26]);
      }
      parts.tail = b.mesh(body, 'tail', new THREE.ConeGeometry(0.08, 0.44, 5), ghost, [0, 0.66, -0.64], [-1.1, 0, 0]);
      parts.halo = addRuneRing(b, model, 0.52, '#8ed8ff', '#cceeff');
      break;
    }

    case 'giantInsect': {
      parts.wingSpeed = 14;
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
      b.mesh(body, 'thorax', new THREE.DodecahedronGeometry(0.42, 0).scale(1.0, 0.78, 1.2), carapace, [0, 0.62, 0.14]);
      b.mesh(body, 'abdomen', new THREE.SphereGeometry(0.44, 8, 7).scale(0.95, 0.75, 1.38), violet, [0, 0.68, -0.56]);
      b.mesh(body, 'stinger', new THREE.ConeGeometry(0.09, 0.42, 5), venom, [0, 0.58, -1.24], [-1.35, 0, 0]);
      // 6 articulated chitinous legs grounded cleanly at y = 0
      for (const s of [-1, 1] as const) {
        for (let i = 0; i < 3; i++) {
          const z = 0.36 - i * 0.36;
          b.mesh(
            body,
            `leg-${s}-${i}`,
            new THREE.BoxGeometry(0.42, 0.08, 0.08),
            violet,
            [s * 0.44, 0.155, z],
            [0, 0, s * -0.62],
          );
          b.mesh(
            body,
            `femur-${s}-${i}`,
            new THREE.BoxGeometry(0.28, 0.075, 0.075),
            carapace,
            [s * 0.36, 0.38, z],
            [0, 0, s * 0.48],
          );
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
          new THREE.BoxGeometry(0.72, 0.03, 0.36),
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
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.38, 0.28, 0.32), carapace, [0, 0, 0.08]);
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
      b.mesh(body, 'eye-pupil', new THREE.BoxGeometry(0.06, 0.22, 0.08), pupil, [0, 0.04, 0.54]);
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
      b.mesh(body, 'torso', new THREE.BoxGeometry(0.76, 0.86, 0.56), obsidian, [0, 1.24, 0]);
      b.mesh(body, 'core', new THREE.OctahedronGeometry(0.22, 0), furnace, [0, 1.26, 0.26]);
      b.mesh(body, 'waist', new THREE.CylinderGeometry(0.24, 0.28, 0.24, 6), brass, [0, 0.72, 0]);
      for (const s of [-1, 1] as const) {
        b.mesh(body, `leg-${s}`, new THREE.BoxGeometry(0.24, 0.66, 0.28), obsidian, [s * 0.22, 0.34, 0]);
        b.mesh(body, `knee-${s}`, new THREE.BoxGeometry(0.28, 0.14, 0.32), brass, [s * 0.22, 0.42, 0.02]);
        const arm = new THREE.Group();
        arm.position.set(s * 0.56, 1.54, 0);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.24, 0.84, 0.26), obsidian, [0, -0.38, 0]);
        b.mesh(arm, `cuff-${s}`, new THREE.BoxGeometry(0.28, 0.18, 0.3), brass, [0, -0.74, 0]);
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
      b.mesh(head, 'helm', new THREE.BoxGeometry(0.36, 0.34, 0.36), obsidian);
      b.mesh(head, 'visor', new THREE.BoxGeometry(0.28, 0.08, 0.06), furnace, [0, 0.02, 0.19]);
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
      b.mesh(body, 'vortex', new THREE.ConeGeometry(0.42, 0.92, 8).rotateX(Math.PI), core, [0, 0.46, 0]);
      b.mesh(body, 'torso', new THREE.DodecahedronGeometry(0.46, 0).scale(1.1, 1.15, 0.85), charStone, [0, 1.24, 0]);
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
        b.mesh(arm, `fist-${s}`, new THREE.DodecahedronGeometry(0.2, 0), core, [0, -0.56, 0.14]);
      }
      const head = new THREE.Group();
      head.position.set(0, 1.84, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'crown', new THREE.ConeGeometry(0.24, 0.48, 6), core, [0, 0.08, 0]);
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
      b.mesh(body, 'torso', new THREE.BoxGeometry(0.38, 0.34, 0.84), spirit, [0, 0.5, 0]);
      b.mesh(body, 'mane', new THREE.DodecahedronGeometry(0.26, 0), gold, [0, 0.64, 0.28]);
      for (const [lx, lz] of [
        [-0.14, 0.28],
        [0.14, 0.28],
        [-0.14, -0.28],
        [0.14, -0.28],
      ] as const) {
        b.mesh(body, `leg-${lx}-${lz}`, new THREE.BoxGeometry(0.09, 0.4, 0.1), spirit, [lx, 0.2, lz]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.72, 0.44);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.24, 0.22, 0.28), spirit, [0, 0, 0.08]);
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
      parts.tail = b.mesh(body, 'tail', new THREE.ConeGeometry(0.07, 0.4, 5), gold, [0, 0.58, -0.54], [-1.0, 0, 0]);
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
      b.mesh(body, 'dress', new THREE.ConeGeometry(0.28, 0.74, 7), bodyMat, [0, 0.42, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.18, 0.14, 0.46, 7), bodyMat, [0, 0.92, 0]);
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
        b.mesh(arm, `blade-${s}`, new THREE.BoxGeometry(0.04, 0.62, 0.08), bladeMat, [0, -0.04, 0.24], [0.7, 0, 0]);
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
      b.mesh(body, 'shroud', new THREE.ConeGeometry(0.38, 1.32, 8), cloak, [0, 0.72, 0]);
      b.mesh(body, 'shoulders', new THREE.BoxGeometry(0.68, 0.26, 0.34), cloak, [0, 1.32, 0]);
      const head = new THREE.Group();
      head.position.set(0, 1.56, 0.04);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'hood', new THREE.ConeGeometry(0.24, 0.44, 7), cloak, [0, 0.08, -0.02], [-0.14, 0, 0]);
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
          new THREE.BoxGeometry((invested ? 0.44 : 0.28) * s, 0.18 * s, 0.025),
          wingMat,
          [side * (invested ? 0.24 : 0.16) * s, 0.05 * s, -0.04],
          [0, side * -0.28, side * 0.26],
          false,
        );
      }
      parts.tail = b.mesh(body, 'stinger-tail', new THREE.ConeGeometry(0.042 * s, 0.36 * s, 5).rotateX(-1.35), accent, [
        0,
        0.2 * s,
        -0.24 * s,
      ]);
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
      b.mesh(body, 'torso', new THREE.BoxGeometry(0.48, 0.42, 1.02), fur, [0, 0.6, 0]);
      b.mesh(body, 'mane', new THREE.DodecahedronGeometry(0.32, 0).scale(1.02, 0.96, 0.88), mane, [0, 0.74, 0.32]);
      for (const [lx, lz] of [
        [-0.17, 0.36],
        [0.17, 0.36],
        [-0.17, -0.36],
        [0.17, -0.36],
      ] as const) {
        b.mesh(body, `leg-${lx}-${lz}`, new THREE.BoxGeometry(0.13, 0.48, 0.14), fur, [lx, 0.24, lz]);
        b.mesh(body, `paw-${lx}-${lz}`, new THREE.BoxGeometry(0.15, 0.08, 0.18), mane, [lx, 0.04, lz + 0.02]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.84, 0.56);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.3, 0.26, 0.36), fur, [0, 0, 0.08]);
      b.mesh(head, 'snout', new THREE.BoxGeometry(0.18, 0.14, 0.24), fur, [0, -0.05, 0.3]);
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
      parts.tail = b.mesh(body, 'tail', new THREE.ConeGeometry(0.09, 0.48, 5), mane, [0, 0.7, -0.66], [-1.05, 0, 0]);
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
      b.mesh(body, 'torso', new THREE.BoxGeometry(0.36, 0.32, 0.8), illus, [0, 0.48, 0]);
      b.mesh(body, 'shroud', new THREE.DodecahedronGeometry(0.25, 0).scale(1.05, 0.85, 1.1), wisp, [0, 0.64, 0.22]);
      for (const [lx, lz] of [
        [-0.13, 0.26],
        [0.13, 0.26],
        [-0.13, -0.26],
        [0.13, -0.26],
      ] as const) {
        b.mesh(body, `leg-${lx}-${lz}`, new THREE.BoxGeometry(0.09, 0.38, 0.09), illus, [lx, 0.19, lz]);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.7, 0.42);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.24, 0.2, 0.3), illus, [0, 0, 0.08]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `ear-${s}`, new THREE.ConeGeometry(0.045, 0.18, 4), wisp, [s * 0.1, 0.18, 0.02]);
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.036, 6, 5), wisp, [s * 0.07, 0.04, 0.22]);
      }
      parts.tail = b.mesh(body, 'tail', new THREE.ConeGeometry(0.08, 0.42, 5), wisp, [0, 0.56, -0.52], [-1.1, 0, 0]);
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
      b.mesh(body, 'cloak', new THREE.ConeGeometry(0.24, 0.66, 7), veil, [0, 0.36, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.15, 0.12, 0.38, 7), veil, [0, 0.8, 0]);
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
        b.mesh(arm, `blade-${s}`, new THREE.BoxGeometry(0.035, 0.5, 0.065), star, [0, -0.02, 0.2], [0.7, 0, 0]);
      }
      parts.halo = addRuneRing(b, model, 0.4, '#88f0ff', '#df8cff');
      break;
    }
  }

  return b.finalize(c.id, key, def, def.height, parts);
}
