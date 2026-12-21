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
  'attack_ranged',
  'cast',
  'hit',
  'dodge',
  'downed',
  'death',
  'jump',
] as const;

export interface ClipSpec {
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

export interface AnimatorOptions {
  /**
   * Множитель масштаба кости головы поверх позы клипа (KayKit — чиби: 0,78 даёт более серьёзные пропорции).
   * По умолчанию 1. Дети головы (шлемы, рога, очки) масштабируются вместе с ней.
   */
  headScale?: number;
  /** Имя кости головы (по умолчанию `head`). */
  headBone?: string;
}

export class Animator implements CharacterAnimator {
  readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private base: BaseState = 'idle';
  private prone = false;
  private baseAction: THREE.AnimationAction | null = null;
  private oneShot: THREE.AnimationAction | null = null;
  private pending: { impactAt: number; resolveImpact: () => void; resolveDone: () => void; fired: boolean } | null =
    null;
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

  constructor(
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[],
    readonly map: ClipMap,
    opts: AnimatorOptions = {},
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.clips.set(c.name, c);
    this.mixer.addEventListener('finished', (e) => this.onFinished(e.action as THREE.AnimationAction));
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
  /** Есть ли клип для состояния. */
  has(s: AnimState | 'downedLoop' | 'deadPose'): boolean {
    return !!this.resolve(s);
  }
  get busy(): boolean {
    return this.oneShot !== null;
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

  private applyBase(b: BaseState, opts: BaseOptions, prone: boolean): void {
    const { clip, spec, once } = this.baseClip(b, prone);
    const fade = this.prone && b === 'idle' ? 0.34 : FADE;
    if (!clip) return;
    this.prone = prone;
    this.base = b;
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Number.POSITIVE_INFINITY);
    next.clampWhenFinished = once;
    next.timeScale = (spec?.timeScale ?? 1) * (b === 'walk' || b === 'run' ? this.locomotionScale : 1);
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
    if (!this.oneShot) this.current = b === 'dead' ? 'death' : (b as AnimState);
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
    return this.withBaseHead(() => this.startAction(s, opts));
  }

  private startAction(s: AnimState, opts: { variant?: number; timeScale?: number }): PlayHandle {
    if (s === 'idle' || s === 'walk' || s === 'run') {
      this.setBase(s);
      return { impact: Promise.resolve(), done: Promise.resolve() };
    }
    const spec = this.map[s];
    const clip = this.resolve(s, opts.variant);
    if (!clip || !spec) {
      if (s === 'death') this.setBase('dead', { instant: true });
      if (s === 'downed') this.setBase('downed', { instant: true });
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
    const a = this.mixer.clipAction(clip);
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
    if (!p) return;
    this.pending = null;
    p.resolveImpact();
    p.resolveDone();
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
        const next = this.mixer.clipAction(loop);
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
      const endAt = (a as THREE.AnimationAction & { _endAt?: number })._endAt;
      if (endAt !== undefined && a.time >= endAt - 1e-4 && endAt < a.getClip().duration - 1e-3) this.endOneShot(a);
    }
    if (head) head.scale.multiplyScalar(this.headScale);
  }

  dispose(): void {
    this.finishPending();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
