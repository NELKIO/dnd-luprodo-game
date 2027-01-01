/**
 * Аниматор персонажа: состояния `idle | walk | run | attack_melee | attack_ranged | cast | hit | dodge | downed |
 * death | jump` (+ служебные `spawn`, `interact`) поверх `THREE.AnimationMixer` с плавными переходами.
 *
 * - База (петля): `idle` / `walk` / `run` / `downed` (лёжа) / `dead` (поза смерти). Её задаёт кадровый цикл по живой
 *   позиции (`setBase`).
 * - Разовые действия (`play`) проигрываются поверх базы и возвращаются к ней. `play` отдаёт два промиса:
 *   `impact` — момент «удара» (доля клипа `impactAt`: меч достиг цели, стрела сорвалась, заклинание выпущено) и `done`.
 * - `death` и `downed` фиксируются в последнем кадре (`clampWhenFinished`).
 *
 * Клипы задаются картой `ClipMap` (имя клипа или список вариантов): у героев KayKit, скелетов и волка они разные.
 */
import * as THREE from 'three';

export type AnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'attack_melee'
  | 'attack_heavy'
  | 'rally'
  | 'guard'
  | 'invoke'
  | 'channel'
  | 'smite_cleave'
  | 'ward_guard'
  | 'phase_blink'
  | 'elemental_burst'
  | 'beast_roar'
  | 'attack_ranged'
  | 'cast'
  | 'hit'
  | 'dodge'
  | 'downed'
  | 'death'
  | 'jump'
  | 'spawn'
  | 'interact';

export const ANIM_STATES: readonly AnimState[] = [
  'idle',
  'walk',
  'run',
  'attack_melee',
  'attack_heavy',
  'rally',
  'guard',
  'invoke',
  'channel',
  'smite_cleave',
  'ward_guard',
  'phase_blink',
  'elemental_burst',
  'beast_roar',
  'attack_ranged',
  'cast',
  'hit',
  'dodge',
  'downed',
  'death',
  'jump',
] as const;

export type ProceduralAnimState =
  'channel' | 'smite_cleave' | 'ward_guard' | 'phase_blink' | 'elemental_burst' | 'beast_roar';

export const PROCEDURAL_ANIM_STATES: ReadonlySet<AnimState> = new Set<AnimState>([
  'channel',
  'smite_cleave',
  'ward_guard',
  'phase_blink',
  'elemental_burst',
  'beast_roar',
]);

export interface ProceduralOverlaySample {
  dy: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
}

const FALLBACK_STATES: Partial<Record<AnimState, readonly AnimState[]>> = {
  channel: ['invoke', 'cast'],
  smite_cleave: ['attack_heavy', 'attack_melee'],
  ward_guard: ['guard', 'dodge'],
  phase_blink: ['dodge', 'jump'],
  elemental_burst: ['cast', 'attack_heavy', 'invoke'],
  beast_roar: ['rally', 'attack_heavy', 'attack_melee'],
};

const PROCEDURAL_TIMINGS: Record<ProceduralAnimState, { duration: number; impactAt: number }> = {
  channel: { duration: 0.72, impactAt: 0.44 },
  smite_cleave: { duration: 0.68, impactAt: 0.46 },
  ward_guard: { duration: 0.56, impactAt: 0.32 },
  phase_blink: { duration: 0.48, impactAt: 0.48 },
  elemental_burst: { duration: 0.72, impactAt: 0.45 },
  beast_roar: { duration: 0.62, impactAt: 0.36 },
};

/**
 * Sample non-accumulating procedural root choreography overlay for high-tier spell/martial states.
 * Composes cleanly on top of any skeletal animation clip OR runs standalone when a rig lacks clips.
 */
export function sampleProceduralOverlay(
  state: AnimState,
  u: number,
  out: ProceduralOverlaySample,
): ProceduralOverlaySample {
  const t = THREE.MathUtils.clamp(u, 0, 1);
  out.dy = 0;
  out.rx = 0;
  out.ry = 0;
  out.rz = 0;
  out.sx = 1;
  out.sy = 1;
  out.sz = 1;
  if (t <= 0 || t >= 1) return out;
  const bell = Math.sin(Math.PI * t);
  switch (state) {
    case 'spawn': {
      const grow = THREE.MathUtils.smoothstep(t, 0, 0.72);
      out.sx = out.sy = out.sz = 0.18 + grow * 0.82;
      out.dy = 0.22 * bell;
      out.rx = -0.15 * Math.sin(2 * Math.PI * t);
      return out;
    }
    case 'interact':
      out.rx = 0.23 * bell;
      out.ry = 0.12 * bell;
      return out;
    case 'dodge':
      out.rz = 0.21 * bell;
      out.ry = -0.32 * bell;
      out.sy = 1 - 0.12 * bell;
      return out;
    case 'jump':
      // Flight height belongs to the movement track, not the skeletal pose.
      out.rx = -0.16 * Math.sin(2 * Math.PI * t);
      out.sz = 1 + 0.08 * bell;
      return out;
    case 'attack_melee':
    case 'attack_heavy':
    case 'attack_ranged':
    case 'cast': {
      // Normalized contact is exactly 0.5 even when variants have different authored hit frames.
      const shot = state === 'attack_ranged';
      const gain = state === 'attack_heavy' ? 1.28 : state === 'cast' ? 0.72 : 1;
      const ease = THREE.MathUtils.smoothstep;
      const brace = ease(t, 0, 0.31) * (1 - ease(t, 0.31, 0.5));
      const drive = ease(t, 0.32, 0.5) * (1 - ease(t, 0.53, 0.77));
      const rebound = ease(t, 0.55, 0.73) * (1 - ease(t, 0.73, 1));
      out.rx = gain * (-0.103 * brace + (shot ? -0.084 : 0.188) * drive - 0.043 * rebound);
      out.ry = gain * (0.16 * brace - (shot ? 0.06 : 0.22) * drive + 0.055 * rebound);
      out.dy = gain * (-0.049 * brace + 0.028 * drive - 0.03 * rebound);
      out.sy = 1 + gain * (0.035 * drive - 0.029 * rebound);
      return out;
    }
    case 'channel': {
      // Subtle levitation rise + gentle arcane bob + lifted chest posture.
      out.dy = 0.28 * bell + 0.045 * Math.sin(t * Math.PI * 5) * bell;
      out.rx = (-0.18 + 0.32 * THREE.MathUtils.smoothstep(t, 0.31, 0.52)) * bell;
      out.ry = 0.14 * Math.sin(2 * Math.PI * t) * bell;
      out.sy = 1 + 0.055 * bell;
      out.sx = 1 - 0.025 * bell;
      out.sz = out.sx;
      return out;
    }
    case 'smite_cleave': {
      // Windup crouch → dramatic airborne leap → heavy overhead slam squash → settle.
      if (t < 0.24) {
        const k = Math.sin((t / 0.24) * Math.PI * 0.5);
        out.dy = -0.06 * k;
        out.rx = -0.2 * k;
        out.sy = 1 - 0.1 * k;
        out.sx = 1 + 0.06 * k;
        out.sz = out.sx;
      } else if (t < 0.56) {
        const k = (t - 0.24) / 0.32;
        const arc = Math.sin(k * Math.PI);
        out.dy = 0.58 * arc;
        out.rx = THREE.MathUtils.lerp(-0.2, 0.3, k);
        out.sy = 1 + 0.12 * arc;
        out.sx = 1 - 0.05 * arc;
        out.sz = out.sx;
      } else if (t < 0.8) {
        const k = (t - 0.56) / 0.24;
        const slam = Math.sin(k * Math.PI);
        out.dy = -0.05 * slam;
        out.rx = 0.24 * (1 - k);
        out.sy = 1 - 0.16 * slam;
        out.sx = 1 + 0.11 * slam;
        out.sz = out.sx;
      } else {
        const k = (t - 0.8) / 0.2;
        out.rx = 0.04 * (1 - k);
      }
      return out;
    }
    case 'ward_guard': {
      // Braced low defensive stance + crisp barrier shock absorption pulse.
      const brace = Math.sin(Math.PI * t);
      const shock = t > 0.26 && t < 0.52 ? Math.sin(((t - 0.26) / 0.26) * Math.PI) : 0;
      out.dy = -0.065 * brace;
      out.rx = 0.13 * brace - 0.06 * shock;
      out.rz = 0.045 * Math.sin(t * Math.PI * 10) * shock;
      out.sy = 1 - 0.075 * brace;
      out.sx = 1 + 0.085 * brace;
      out.sz = out.sx;
      return out;
    }
    case 'phase_blink': {
      // Rapid vertical phase-stretch dissolve into pinpoint + snappy reappear overshoot.
      if (t < 0.45) {
        const k = (t / 0.45) ** 2;
        out.dy = 0.18 * k;
        out.sx = THREE.MathUtils.lerp(1, 0.14, k);
        out.sz = out.sx;
        out.sy = THREE.MathUtils.lerp(1, 1.62, k);
        out.ry = k * Math.PI * 0.75;
      } else if (t < 0.58) {
        out.dy = 0.2;
        out.sx = 0.12;
        out.sz = 0.12;
        out.sy = 1.68;
        out.ry = Math.PI;
      } else {
        const k = (t - 0.58) / 0.42;
        const snap = 1 - (1 - k) ** 3;
        const rebound = Math.sin(k * Math.PI) * 0.12;
        out.dy = 0.2 * (1 - snap);
        out.sx = THREE.MathUtils.lerp(0.12, 1, snap) + rebound;
        out.sz = out.sx;
        out.sy = THREE.MathUtils.lerp(1.68, 1, snap) - rebound * 0.8;
        out.ry = Math.PI * (1 - snap);
      }
      return out;
    }
    case 'elemental_burst': {
      // Dramatic 360° unleash spin + buoyant elemental surge.
      const spin = THREE.MathUtils.smoothstep(t, 0.1, 0.76);
      out.ry = Math.PI * 2 * spin;
      out.dy = 0.22 * bell;
      out.rx = -0.09 * Math.sin(t * Math.PI * 2) * bell;
      out.sx = 1 + 0.09 * bell;
      out.sz = out.sx;
      out.sy = 1 + 0.06 * bell;
      return out;
    }
    case 'beast_roar': {
      // Feral rear-up + ferocious forward lunge roar + primal vibration.
      if (t < 0.3) {
        const k = Math.sin((t / 0.3) * Math.PI * 0.5);
        out.dy = 0.12 * k;
        out.rx = -0.24 * k;
        out.sy = 1 + 0.13 * k;
        out.sx = 1 + 0.05 * k;
        out.sz = out.sx;
      } else if (t < 0.72) {
        const k = (t - 0.3) / 0.42;
        const roar = Math.sin(k * Math.PI);
        out.dy = 0.12 * (1 - k);
        out.rx = THREE.MathUtils.lerp(-0.24, 0.2, Math.min(1, k * 2)) * (1 - 0.35 * k);
        out.rz = 0.075 * Math.sin(k * Math.PI * 9) * roar;
        out.sx = 1 + 0.13 * roar;
        out.sz = 1 + 0.11 * roar;
        out.sy = 1 + 0.05 * roar;
      } else {
        const k = (t - 0.72) / 0.28;
        out.rx = 0.13 * (1 - k);
      }
      return out;
    }
    default:
      return out;
  }
}

export interface ClipSpec {
  /** Supplement a reused clip with the state's local motion. */
  overlay?: boolean;
  /** Имя клипа или варианты (выбирается по `variant`/случайно). */
  clip: string | string[];
  /** Скорость воспроизведения. */
  timeScale?: number;
  /** Доля длительности, когда наступает «удар». */
  impactAt?: number;
  /** Optional per-clip contact frame for attacks with different wind-ups. */
  contact?: Record<string, number>;
  /** Обрезать клип (доля), чтобы быстрее вернуться к базе. */
  endAt?: number;
}

export type ClipMap = Partial<Record<AnimState | 'downedLoop' | 'deadPose' | 'proneLoop', ClipSpec>>;
export interface BaseOptions {
  instant?: boolean;
  prone?: boolean;
}

export type BaseState = 'idle' | 'walk' | 'run' | 'downed' | 'dead';

export interface PlayHandle {
  impact: Promise<void>;
  done: Promise<void>;
}

/** Общий интерфейс аниматора персонажа (скелетный `Animator` и процедурные аниматоры, например `spiritual-weapon`). */
export interface CharacterAnimator {
  readonly state: AnimState;
  readonly baseState: BaseState;
  readonly busy: boolean;
  locomotionScale: number;
  has(s: AnimState | 'downedLoop' | 'deadPose'): boolean;
  setBase(b: BaseState, opts?: BaseOptions): void;
  setLocomotionScale(k: number): void;
  play(s: AnimState, opts?: { variant?: number; timeScale?: number }): PlayHandle;
  update(dt: number): void;
  dispose(): void;
}

const FADE = 0.18;

// Three caches one action per clip and root. A one-shot must never stop, clamp or mute
// the same action that is driving the base loop. Only the clip identity needs to differ.
const alternateClips = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();

export interface AnimatorOptions {
  /**
   * Множитель масштаба кости головы поверх позы клипа (KayKit — чиби: 0,78 даёт более серьёзные пропорции).
   * По умолчанию 1. Дети головы (шлемы, рога, очки) масштабируются вместе с ней.
   */
  headScale?: number;
  /** Имя кости головы (по умолчанию `head`). */
  headBone?: string;
  aura?: { update(time: number, alive: boolean): void; dispose(): void } | undefined;
}

export class Animator implements CharacterAnimator {
  readonly mixer: THREE.AnimationMixer;
  private readonly root: THREE.Object3D;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private base: BaseState = 'idle';
  private prone = false;
  private baseAction: THREE.AnimationAction | null = null;
  private oneShot: THREE.AnimationAction | null = null;
  private pending: { impactAt: number; resolveImpact: () => void; resolveDone: () => void; fired: boolean } | null =
    null;
  /** Pure procedural one-shot when a rig lacks matching animation clips for a procedural state. */
  private procOneShot: {
    state: ProceduralAnimState;
    elapsed: number;
    duration: number;
    impactAt: number;
    timeScale: number;
    fired: boolean;
    resolveImpact: () => void;
    resolveDone: () => void;
  } | null = null;
  /** Active procedural overlay delta applied on `root` (restored cleanly without drift). */
  private procApplied = false;
  private procDy = 0;
  private procRx = 0;
  private procRy = 0;
  private procRz = 0;
  private procSx = 1;
  private procSy = 1;
  private procSz = 1;
  private lastPosY = 0;
  private lastRx = 0;
  private lastRy = 0;
  private lastRz = 0;
  private lastSx = 1;
  private lastSy = 1;
  private lastSz = 1;
  private readonly procSample: ProceduralOverlaySample = { dy: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 };
  private current: AnimState = 'idle';
  /** Множитель скорости локомоции (подгонка шага под скорость движения). */
  locomotionScale = 1;
  /** Множитель масштаба головы поверх позы. */
  readonly headScale: number;
  /** Кость головы (`null` — не найдена или `headScale = 1`). */
  readonly headBone: THREE.Object3D | null;
  /** Масштаб головы в позе привязки — база, к которой голова сбрасывается перед каждым кадром миксера. */
  private readonly baseHeadScale = new THREE.Vector3(1, 1, 1);
  /** Видимый масштаб головы на время `withBaseHead` (без аллокаций) и глубина вложенности. */
  private readonly posedHead = new THREE.Vector3();
  private headDepth = 0;
  private aura: AnimatorOptions['aura'];

  constructor(
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[],
    readonly map: ClipMap,
    opts: AnimatorOptions = {},
  ) {
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.clips.set(c.name, c);
    this.mixer.addEventListener('finished', (e) => this.onFinished(e.action as THREE.AnimationAction));
    this.aura = opts.aura;
    this.headScale = opts.headScale ?? 1;
    const name = opts.headBone ?? 'head';
    this.headBone = this.headScale !== 1 ? (root.getObjectByName(name) ?? null) : null;
    if (this.headBone) this.baseHeadScale.copy(this.headBone.scale);
  }

  get state(): AnimState {
    return this.current;
  }
  get baseState(): BaseState {
    return this.base;
  }
  /** Есть ли клип (или процедурный фолбэк) для состояния. */
  has(s: AnimState | 'downedLoop' | 'deadPose'): boolean {
    if (this.resolve(s)) return true;
    if (s !== 'downedLoop' && s !== 'deadPose') {
      if (PROCEDURAL_ANIM_STATES.has(s)) return true;
      const fallbacks = FALLBACK_STATES[s];
      if (fallbacks) {
        for (const fb of fallbacks) if (this.resolve(fb)) return true;
      }
    }
    return false;
  }
  get busy(): boolean {
    return this.oneShot !== null || this.procOneShot !== null;
  }

  private resolveWithFallback(s: AnimState, variant?: number): { clip: THREE.AnimationClip; spec: ClipSpec } | null {
    const directSpec = this.map[s];
    const directClip = this.resolve(s, variant);
    if (directClip && directSpec) return { clip: directClip, spec: directSpec };
    const fallbacks = FALLBACK_STATES[s];
    if (fallbacks) {
      for (const fb of fallbacks) {
        const fbSpec = this.map[fb];
        const fbClip = this.resolve(fb, variant);
        if (fbClip && fbSpec) return { clip: fbClip, spec: fbSpec };
      }
    }
    return null;
  }

  private clearProcOverlay(): void {
    if (!this.procApplied) return;
    const r = this.root;
    if (Math.abs(r.position.y - this.lastPosY) < 1e-4) r.position.y -= this.procDy;
    if (Math.abs(r.rotation.x - this.lastRx) < 1e-4) r.rotation.x -= this.procRx;
    if (Math.abs(r.rotation.y - this.lastRy) < 1e-4) r.rotation.y -= this.procRy;
    if (Math.abs(r.rotation.z - this.lastRz) < 1e-4) r.rotation.z -= this.procRz;
    if (Math.abs(r.scale.x - this.lastSx) < 1e-4 && this.procSx > 1e-4) r.scale.x /= this.procSx;
    if (Math.abs(r.scale.y - this.lastSy) < 1e-4 && this.procSy > 1e-4) r.scale.y /= this.procSy;
    if (Math.abs(r.scale.z - this.lastSz) < 1e-4 && this.procSz > 1e-4) r.scale.z /= this.procSz;
    this.procApplied = false;
    this.procDy = 0;
    this.procRx = 0;
    this.procRy = 0;
    this.procRz = 0;
    this.procSx = 1;
    this.procSy = 1;
    this.procSz = 1;
  }

  private applyProcOverlay(state: AnimState, u: number): void {
    const sample = sampleProceduralOverlay(state, u, this.procSample);
    const r = this.root;
    if (this.procApplied) {
      if (Math.abs(r.position.y - this.lastPosY) < 1e-4) r.position.y -= this.procDy;
      if (Math.abs(r.rotation.x - this.lastRx) < 1e-4) r.rotation.x -= this.procRx;
      if (Math.abs(r.rotation.y - this.lastRy) < 1e-4) r.rotation.y -= this.procRy;
      if (Math.abs(r.rotation.z - this.lastRz) < 1e-4) r.rotation.z -= this.procRz;
      if (Math.abs(r.scale.x - this.lastSx) < 1e-4 && this.procSx > 1e-4) r.scale.x /= this.procSx;
      if (Math.abs(r.scale.y - this.lastSy) < 1e-4 && this.procSy > 1e-4) r.scale.y /= this.procSy;
      if (Math.abs(r.scale.z - this.lastSz) < 1e-4 && this.procSz > 1e-4) r.scale.z /= this.procSz;
    }
    r.position.y += sample.dy;
    r.rotation.x += sample.rx;
    r.rotation.y += sample.ry;
    r.rotation.z += sample.rz;
    r.scale.x *= sample.sx;
    r.scale.y *= sample.sy;
    r.scale.z *= sample.sz;
    this.procApplied = true;
    this.procDy = sample.dy;
    this.procRx = sample.rx;
    this.procRy = sample.ry;
    this.procRz = sample.rz;
    this.procSx = sample.sx;
    this.procSy = sample.sy;
    this.procSz = sample.sz;
    this.lastPosY = r.position.y;
    this.lastRx = r.rotation.x;
    this.lastRy = r.rotation.y;
    this.lastRz = r.rotation.z;
    this.lastSx = r.scale.x;
    this.lastSy = r.scale.y;
    this.lastSz = r.scale.z;
  }

  private resolve(s: keyof ClipMap, variant?: number): THREE.AnimationClip | null {
    const spec = this.map[s];
    if (!spec) return null;
    const names = Array.isArray(spec.clip) ? spec.clip : [spec.clip];
    const pick = variant === undefined ? Math.floor(Math.random() * names.length) : variant % names.length;
    const name = names[pick] as string;
    return this.clips.get(name) ?? this.clips.get(names[0] as string) ?? null;
  }

  private baseClip(b: BaseState, prone: boolean): { clip: THREE.AnimationClip | null; spec?: ClipSpec; once: boolean } {
    if (b === 'downed') {
      const sitting = prone && this.resolve('proneLoop', 0);
      if (sitting) return { clip: sitting, spec: this.map.proneLoop, once: false };
      const loop = this.resolve('downedLoop', 0);
      if (loop) return { clip: loop, spec: this.map.downedLoop, once: false };
      return { clip: this.resolve('downed', 0), spec: this.map.downed, once: true };
    }
    if (b === 'dead') {
      const pose = this.resolve('deadPose', 0);
      if (pose) return { clip: pose, spec: this.map.deadPose, once: true };
      return { clip: this.resolve('death', 0), spec: this.map.death, once: true };
    }
    return { clip: this.resolve(b, 0), spec: this.map[b], once: false };
  }

  /** Смена базы не прерывает разовые действия, кроме отмены падения при вставании. */
  setBase(b: BaseState, opts: BaseOptions = {}): void {
    // A summoned wolf may receive a move immediately. Do not mask its gait
    // with an idle-based arrival clip or leave the spawn scale applied.
    if (this.oneShot && this.current === 'spawn' && this.map.spawn?.overlay && b !== 'idle') {
      this.endOneShot(this.oneShot);
    }
    // A get-up can arrive before Lie_Down finishes. Retire that action first: its
    // completion would otherwise overwrite the new standing base with Lie_Idle.
    if (this.oneShot && this.current === 'downed' && b !== 'downed') {
      this.withBaseHead(() => {
        this.oneShot?.stop();
        this.oneShot = null;
        this.finishPending();
        this.baseAction?.stop();
        this.baseAction = null;
      });
    }
    const prone = b === 'downed' && !!opts.prone;
    if (b === this.base && this.baseAction && prone === this.prone) return;
    this.withBaseHead(() => this.applyBase(b, opts, prone));
  }

  /**
   * Вызов с головой в позе привязки: миксер запоминает «исходное» состояние свойства при активации
   * действия (с ним смешивается неполный вес и его восстанавливает `stop`) — там не должно оказаться уже
   * умноженное на `headScale` значение. После вызова видимый масштаб головы возвращается.
   */
  private withBaseHead<T>(fn: () => T): T {
    const head = this.headBone;
    if (!head || this.headDepth > 0) return fn();
    this.posedHead.copy(head.scale);
    head.scale.copy(this.baseHeadScale);
    this.headDepth++;
    try {
      return fn();
    } finally {
      this.headDepth--;
      head.scale.copy(this.posedHead);
    }
  }

  private actionFor(clip: THREE.AnimationClip, other: THREE.AnimationAction | null): THREE.AnimationAction {
    const action = this.mixer.clipAction(clip);
    if (action !== other) return action;
    let alternate = alternateClips.get(clip);
    if (!alternate) {
      alternate = new THREE.AnimationClip(clip.name, clip.duration, clip.tracks, clip.blendMode);
      alternateClips.set(clip, alternate);
    }
    return this.mixer.clipAction(alternate);
  }

  private applyBase(b: BaseState, opts: BaseOptions, prone: boolean): void {
    const { clip, spec, once } = this.baseClip(b, prone);
    const fade = this.prone && b === 'idle' ? 0.34 : FADE;
    if (!clip) return;
    this.prone = prone;
    this.base = b;
    if (!this.oneShot) this.current = b === 'dead' ? 'death' : b;
    const speed = (spec?.timeScale ?? 1) * (b === 'walk' || b === 'run' ? this.locomotionScale : 1);
    // Walk and run can share a stride. Change its cadence without restarting the cycle or its fade.
    if (!once && this.baseAction?.loop === THREE.LoopRepeat && this.baseAction.getClip().name === clip.name) {
      this.baseAction.timeScale = speed;
      return;
    }
    const next = this.actionFor(clip, this.oneShot);
    next.reset();
    next.timeScale = speed;
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Number.POSITIVE_INFINITY);
    next.clampWhenFinished = once;
    if (once && opts.instant) next.time = clip.duration;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (this.baseAction && this.baseAction !== next && !opts.instant) {
      if (!this.oneShot) next.crossFadeFrom(this.baseAction, fade, false);
      else this.baseAction.stop();
    } else if (this.baseAction && this.baseAction !== next) this.baseAction.stop();
    this.baseAction = next;
    if (this.oneShot) next.setEffectiveWeight(0);
  }

  /** Подогнать скорость петли ходьбы/бега. */
  setLocomotionScale(k: number): void {
    this.locomotionScale = k;
    if (this.baseAction && (this.base === 'walk' || this.base === 'run')) {
      const spec = this.map[this.base];
      this.baseAction.timeScale = (spec?.timeScale ?? 1) * k;
    }
  }

  /**
   * Разовое действие. `death` и `downed` после проигрывания меняют базу (`dead`/`downed`).
   * Без клипа — промисы разрешаются сразу (персонаж без анимации не блокирует подачу).
   */
  play(s: AnimState, opts: { variant?: number; timeScale?: number } = {}): PlayHandle {
    if (opts.timeScale !== undefined && (!Number.isFinite(opts.timeScale) || opts.timeScale <= 0))
      opts = { ...opts, timeScale: 1 };
    return this.withBaseHead(() => this.startAction(s, opts));
  }

  private startAction(s: AnimState, opts: { variant?: number; timeScale?: number }): PlayHandle {
    if (s === 'idle' || s === 'walk' || s === 'run') {
      this.setBase(s);
      return { impact: Promise.resolve(), done: Promise.resolve() };
    }
    const resolved = this.resolveWithFallback(s, opts.variant);
    if (!resolved) {
      if (PROCEDURAL_ANIM_STATES.has(s)) {
        this.finishPending();
        this.clearProcOverlay();
        if (this.oneShot) {
          this.oneShot.fadeOut(FADE);
          this.oneShot = null;
        }
        let resolveImpact!: () => void;
        let resolveDone!: () => void;
        const impact = new Promise<void>((r) => {
          resolveImpact = r;
        });
        const done = new Promise<void>((r) => {
          resolveDone = r;
        });
        const pState = s as ProceduralAnimState;
        const timing = PROCEDURAL_TIMINGS[pState];
        this.procOneShot = {
          state: pState,
          elapsed: 0,
          duration: timing.duration,
          impactAt: timing.duration * timing.impactAt,
          timeScale: Math.max(0.1, opts.timeScale ?? 1),
          fired: false,
          resolveImpact,
          resolveDone,
        };
        this.current = s;
        return { impact, done };
      }
      if (s === 'death') this.setBase('dead', { instant: true });
      if (s === 'downed') this.setBase('downed', { instant: true });
      return { impact: Promise.resolve(), done: Promise.resolve() };
    }
    const { clip, spec } = resolved;
    this.finishPending();
    this.clearProcOverlay();
    let resolveImpact!: () => void;
    let resolveDone!: () => void;
    const impact = new Promise<void>((r) => {
      resolveImpact = r;
    });
    const done = new Promise<void>((r) => {
      resolveDone = r;
    });
    const a = this.actionFor(clip, this.baseAction);
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.timeScale = (spec.timeScale ?? 1) * (opts.timeScale ?? 1);
    a.enabled = true;
    a.setEffectiveWeight(1);
    a.play();
    const from = this.oneShot && this.oneShot !== a ? this.oneShot : this.baseAction;
    if (from && from !== a) a.crossFadeFrom(from, s === 'hit' ? 0.08 : FADE, false);
    if (this.oneShot && this.oneShot !== a) this.oneShot.fadeOut(FADE);
    this.oneShot = a;
    this.current = s;
    const endAt = spec.endAt ?? 1;
    const contact = spec.contact?.[clip.name] ?? spec.impactAt ?? 0.5;
    this.pending = { impactAt: contact * clip.duration, resolveImpact, resolveDone, fired: false };
    (a as THREE.AnimationAction & { _endAt?: number })._endAt = endAt * clip.duration;
    (a as THREE.AnimationAction & { _state?: AnimState })._state = s;
    return { impact, done };
  }

  private finishPending(): void {
    const p = this.pending;
    if (p) {
      this.pending = null;
      p.resolveImpact();
      p.resolveDone();
    }
    const po = this.procOneShot;
    if (po) {
      this.procOneShot = null;
      this.clearProcOverlay();
      po.resolveImpact();
      po.resolveDone();
    }
  }

  private onFinished(a: THREE.AnimationAction): void {
    if (a !== this.oneShot) return;
    this.endOneShot(a);
  }

  private endOneShot(a: THREE.AnimationAction): void {
    this.withBaseHead(() => this.finishOneShot(a));
  }

  private finishOneShot(a: THREE.AnimationAction): void {
    const s = (a as THREE.AnimationAction & { _state?: AnimState })._state;
    this.oneShot = null;
    this.clearProcOverlay();
    const p = this.pending;
    this.pending = null;
    if (s === 'death') {
      // Поза смерти остаётся (клип зафиксирован в последнем кадре).
      this.baseAction?.stop();
      this.baseAction = a;
      this.base = 'dead';
      this.current = 'death';
    } else if (s === 'downed') {
      const loop = this.resolve('downedLoop', 0);
      this.prone = false;
      this.base = 'downed';
      if (loop) {
        const next = this.actionFor(loop, a);
        next.reset().setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY);
        next.play();
        next.crossFadeFrom(a, 0.25, false);
        if (this.baseAction !== next) this.baseAction?.stop();
        this.baseAction = next;
      } else {
        this.baseAction?.stop();
        this.baseAction = a;
      }
      this.current = 'downed';
    } else {
      const b = this.baseAction;
      if (b) {
        b.enabled = true;
        b.setEffectiveWeight(1);
        b.play();
        b.crossFadeFrom(a, FADE, false);
      } else a.fadeOut(FADE);
      this.current = this.base === 'dead' ? 'death' : (this.base as AnimState);
    }
    if (p) {
      p.resolveImpact();
      p.resolveDone();
    }
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    // Голова: сброс к позе привязки → миксер (если в клипе есть scale-трек — перезапишет, нет — останется
    // база) → × `headScale`. Так голова всегда ровно `headScale` от позы и не накапливается от кадра к кадру.
    const head = this.headBone;
    if (head) head.scale.copy(this.baseHeadScale);
    this.mixer.update(dt);
    const a = this.oneShot;
    const p = this.pending;
    if (a && p) {
      if (!p.fired && a.time >= p.impactAt) {
        p.fired = true;
        p.resolveImpact();
      }
      const state = (a as THREE.AnimationAction & { _state?: AnimState })._state;
      const endAt = (a as THREE.AnimationAction & { _endAt?: number })._endAt;
      const effDur = endAt !== undefined && endAt > 1e-4 ? endAt : Math.max(1e-4, a.getClip().duration);
      if (state && (PROCEDURAL_ANIM_STATES.has(state) || this.map[state]?.overlay)) {
        this.applyProcOverlay(state, a.time / effDur);
      } else if (
        state === 'attack_melee' ||
        state === 'attack_heavy' ||
        state === 'attack_ranged' ||
        state === 'cast'
      ) {
        const contact = THREE.MathUtils.clamp(p.impactAt, 0.00001, effDur - 0.00001);
        const phase = a.time < contact ? a.time / contact : 1 + (a.time - contact) / (effDur - contact);
        this.applyProcOverlay(state, phase * 0.5);
      }
      if (endAt !== undefined && a.time >= endAt - 1e-4 && endAt < a.getClip().duration - 1e-3) this.endOneShot(a);
    } else if (this.procOneShot) {
      const po = this.procOneShot;
      po.elapsed += dt * po.timeScale;
      if (!po.fired && po.elapsed >= po.impactAt) {
        po.fired = true;
        po.resolveImpact();
      }
      if (po.elapsed >= po.duration) {
        this.procOneShot = null;
        this.clearProcOverlay();
        this.current = this.base === 'dead' ? 'death' : (this.base as AnimState);
        po.resolveImpact();
        po.resolveDone();
      } else {
        this.applyProcOverlay(po.state, po.elapsed / po.duration);
      }
    }
    this.aura?.update(this.mixer.time, this.base !== 'dead' && this.base !== 'downed' && this.current !== 'death');
    if (head) head.scale.multiplyScalar(this.headScale);
  }

  dispose(): void {
    this.aura?.dispose();
    this.aura = undefined;
    this.finishPending();
    this.clearProcOverlay();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
