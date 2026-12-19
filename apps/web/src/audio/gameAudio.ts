/**
 * Контроллер звука игры (D8): громкости и mute, ленивый `AudioContext` по политике автозапуска, SFX по событиям
 * ядра и атмосфера `sakura` | `twilight`.
 *
 * - Без WebAudio (SSR / Node / тесты) все методы — безопасный no-op.
 * - Контекст создаётся только в `unlock()` (первый клик / клавиша — см. `attachUnlock`).
 * - Сопоставление событий со звуками — чистая функция `soundsForEvents` (тестируется без WebAudio).
 * - При `muted` / нулевой громкости эмбиент останавливается, а контекст усыпляется (`suspend`) — нулевая нагрузка.
 */
import type { GameEvent } from '@luprodo/rules';
import type { UiSettings } from '@luprodo/ui';
import {
  type AmbientHandle,
  type Atmosphere,
  type AudioTimers,
  createSynthBus,
  defaultTimers,
  playSynthSfx,
  type RandomFn,
  rampParam,
  type SfxKind,
  type SynthBus,
  startAmbient,
} from './synth';

// ───────────────────────────── события → звуки ─────────────────────────────

export interface SoundsForEventsOptions {
  /** Максимум звуков на один пакет событий (кадр). */
  maxTotal?: number;
  /** Максимум одинаковых звуков на пакет (для отдельных видов см. `PER_KIND_CAP`). */
  maxPerKind?: number;
}

export const DEFAULT_MAX_SOUNDS_PER_BATCH = 6;
export const DEFAULT_MAX_SAME_SOUND_PER_BATCH = 2;

/** Звуки, которые в одном пакете не повторяются. */
const PER_KIND_CAP: Partial<Record<SfxKind, number>> = {
  step: 1,
  diceRoll: 1,
  combatStart: 1,
  victory: 1,
  defeat: 1,
  uiClick: 1,
  uiHover: 1,
};

/** Что вытесняется последним при переполнении пакета (больше — важнее). */
const PRIORITY: Record<SfxKind, number> = {
  victory: 10,
  defeat: 10,
  combatStart: 9,
  crit: 8,
  checkSuccess: 7,
  checkFail: 7,
  shield: 6,
  heal: 6,
  spellFire: 5,
  spellIce: 5,
  spellArcane: 5,
  hit: 4,
  miss: 4,
  swing: 3,
  diceRoll: 3,
  step: 1,
  uiClick: 0,
  uiHover: 0,
};

const FIRE = /fire|flame|burn|scorch|hellish|inferno|ember/i;
const ICE = /frost|ice|cold|freez|chill|snow/i;
const HEALING = /heal|cure|wound|secondwind|potion|regen|restor/i;
const WARD = /shield|ward|barrier|parry|deflect|protect/i;
const WEAPON = /attack|strike|bite|claw|slash|stab|shove|trip|riposte|precision|smite|sweep|punch|kick|weapon/i;
const ARCANE = /missile|bless|guiding|sacred|misty|spiritual|turnundead|bolt|ray|grease|magic|spell|hex|curse|step$/i;

/** Звук объявления действия по id действия (данные контента не нужны). */
export function soundForAction(action: string, slotLevel?: number): SfxKind | null {
  if (FIRE.test(action)) return 'spellFire';
  if (ICE.test(action)) return 'spellIce';
  // Лечение озвучит событие `healed` — без дубля.
  if (HEALING.test(action)) return null;
  if (WARD.test(action)) return 'shield';
  if (slotLevel !== undefined) return 'spellArcane';
  if (WEAPON.test(action)) return 'swing';
  if (ARCANE.test(action)) return 'spellArcane';
  return null;
}

/** Звук реакции по id реакции. */
export function soundForReaction(reaction: string): SfxKind {
  if (FIRE.test(reaction)) return 'spellFire';
  if (ICE.test(reaction)) return 'spellIce';
  if (/opportunity|riposte|attack|strike/i.test(reaction)) return 'swing';
  return 'shield';
}

const outcomeSound = (outcome: string): SfxKind =>
  outcome === 'success' || outcome === 'critSuccess' ? 'checkSuccess' : 'checkFail';

/**
 * Совместимость с названиями событий из брифа/старых записей, которых нет в `GameEventBody`
 * (`attack` → `roll{kind:'attack'}`, `checkRolled` → `roll{kind:'check'}`, `reactionApplied` → `reactionUsed`).
 */
function legacySounds(e: { t: string } & Record<string, unknown>): SfxKind[] {
  switch (e.t) {
    case 'attack': {
      const hit = e.hit ?? e.success;
      return hit === false ? ['swing', 'miss'] : ['swing'];
    }
    case 'checkRolled': {
      const roll = e.roll as { outcome?: unknown } | undefined;
      const outcome =
        typeof roll?.outcome === 'string' ? roll.outcome : typeof e.outcome === 'string' ? e.outcome : null;
      if (outcome) return ['diceRoll', outcomeSound(outcome)];
      if (typeof e.success === 'boolean') return ['diceRoll', e.success ? 'checkSuccess' : 'checkFail'];
      return ['diceRoll'];
    }
    case 'reactionApplied':
      return [typeof e.reaction === 'string' ? soundForReaction(e.reaction) : 'shield'];
    default:
      return [];
  }
}

/** Звуки одного события (без лимитов). */
export function soundsForEvent(e: GameEvent): SfxKind[] {
  switch (e.t) {
    case 'moved':
      if (e.kind === 'teleport') return ['spellArcane'];
      return e.path.length > 0 || e.cost > 0 ? ['step'] : [];
    case 'actionDeclared': {
      const s = soundForAction(e.action, e.slotLevel);
      return s ? [s] : [];
    }
    case 'roll': {
      const { kind, outcome } = e.roll;
      switch (kind) {
        case 'attack':
          return outcome === 'failure' || outcome === 'critFailure' ? ['miss'] : [];
        case 'check':
        case 'save':
        case 'deathSave':
          return ['diceRoll', outcomeSound(outcome)];
        case 'initiative':
          return ['diceRoll'];
        case 'concentration':
          return outcome === 'failure' || outcome === 'critFailure' ? ['checkFail'] : [];
      }
      return [];
    }
    case 'damage':
      if (e.amount <= 0 || e.resisted === 'immune') return [];
      return [e.crit ? 'crit' : 'hit'];
    case 'healed':
      return e.amount > 0 ? ['heal'] : [];
    case 'reactionUsed':
      return [soundForReaction(e.reaction)];
    case 'combatStarted':
      return ['combatStart'];
    case 'combatEnded':
      return [e.result === 'victory' ? 'victory' : e.result === 'defeat' ? 'defeat' : 'checkFail'];
    default:
      return legacySounds(e as { t: string } & Record<string, unknown>);
  }
}

/**
 * Пакет событий (один кадр/одна команда) → упорядоченный список звуков с анти-спам лимитом: одинаковые звуки
 * не чаще `maxPerKind` (шаги, кости, фанфары — один раз), всего не больше `maxTotal`; при переполнении
 * первыми вытесняются наименее важные (позже идущие) звуки. Порядок событий сохраняется.
 */
export function soundsForEvents(events: readonly GameEvent[], opts: SoundsForEventsOptions = {}): SfxKind[] {
  const maxTotal = Math.max(0, opts.maxTotal ?? DEFAULT_MAX_SOUNDS_PER_BATCH);
  const maxPerKind = Math.max(1, opts.maxPerKind ?? DEFAULT_MAX_SAME_SOUND_PER_BATCH);
  const counts = new Map<SfxKind, number>();
  const out: SfxKind[] = [];
  for (const e of events) {
    for (const kind of soundsForEvent(e)) {
      const n = counts.get(kind) ?? 0;
      if (n >= Math.min(maxPerKind, PER_KIND_CAP[kind] ?? maxPerKind)) continue;
      counts.set(kind, n + 1);
      out.push(kind);
    }
  }
  while (out.length > maxTotal) {
    let drop = out.length - 1;
    for (let i = out.length - 1; i >= 0; i--) {
      if (PRIORITY[out[i] as SfxKind] < PRIORITY[out[drop] as SfxKind]) drop = i;
    }
    out.splice(drop, 1);
  }
  return out;
}

// ───────────────────────────── громкости ─────────────────────────────

export interface AudioVolumes {
  /** 0..1 */
  master: number;
  /** 0..1 */
  sfx: number;
  /** 0..1 — эмбиент/музыка. */
  music: number;
  muted: boolean;
}

export const DEFAULT_VOLUMES: AudioVolumes = { master: 0.8, sfx: 0.8, music: 0.6, muted: false };

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Маппинг настроек UI (`UiSettings.volume`) на громкости звука. */
export function volumesFromSettings(settings: Pick<UiSettings, 'volume'>, muted = false): AudioVolumes {
  return {
    master: clamp01(settings.volume.master),
    sfx: clamp01(settings.volume.sfx),
    music: clamp01(settings.volume.music),
    muted,
  };
}

/** Слайдер → усиление: квадратичная кривая ближе к восприятию громкости, чем линейная. */
export const perceptualGain = (v: number): number => {
  const c = clamp01(v);
  return c * c;
};

// ───────────────────────────── контроллер ─────────────────────────────

export type GameAudioState = 'idle' | 'unavailable' | 'running' | 'suspended' | 'closed';

export interface GameAudioOptions {
  /** Фабрика контекста; по умолчанию `AudioContext` / `webkitAudioContext` из `globalThis`, если есть. */
  createContext?: () => AudioContext | null;
  timers?: AudioTimers;
  random?: RandomFn;
  volumes?: Partial<AudioVolumes>;
  atmosphere?: Atmosphere | null;
  /** Шаг между звуками одного пакета событий, секунды. */
  stagger?: number;
  /** Минимальный интервал повтора одного звука, секунды. */
  minRepeatGap?: number;
  /** Через сколько мс после mute / нулевой громкости усыпить контекст. */
  suspendDelayMs?: number;
}

type AudioContextCtor = new () => AudioContext;

export function defaultContextFactory(): AudioContext | null {
  const g = globalThis as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export class GameAudio {
  private readonly createContext: () => AudioContext | null;
  private readonly timers: AudioTimers;
  private readonly random: RandomFn;
  private readonly stagger: number;
  private readonly minRepeatGap: number;
  private readonly suspendDelayMs: number;
  private volumes: AudioVolumes;
  private atmosphere: Atmosphere | null;
  private ctx: AudioContext | null = null;
  private bus: SynthBus | null = null;
  private ambient: AmbientHandle | null = null;
  private unavailable = false;
  private disposed = false;
  private suspendTimer: unknown = null;
  private unlocking: Promise<boolean> | null = null;
  private readonly lastPlayed = new Map<SfxKind, number>();

  constructor(opts: GameAudioOptions = {}) {
    this.createContext = opts.createContext ?? defaultContextFactory;
    this.timers = opts.timers ?? defaultTimers;
    this.random = opts.random ?? Math.random;
    this.stagger = opts.stagger ?? 0.07;
    this.minRepeatGap = opts.minRepeatGap ?? 0.045;
    this.suspendDelayMs = opts.suspendDelayMs ?? 400;
    this.volumes = { ...DEFAULT_VOLUMES };
    this.atmosphere = opts.atmosphere ?? null;
    if (opts.volumes) this.mergeVolumes(opts.volumes);
  }

  get state(): GameAudioState {
    if (this.disposed) return 'closed';
    if (this.unavailable) return 'unavailable';
    if (!this.ctx) return 'idle';
    if (this.ctx.state === 'running') return 'running';
    return this.ctx.state === 'closed' ? 'closed' : 'suspended';
  }

  getVolumes(): AudioVolumes {
    return { ...this.volumes };
  }

  getAtmosphere(): Atmosphere | null {
    return this.atmosphere;
  }

  /** Атмосфера, которая реально звучит сейчас (`null` — тишина/нет контекста). */
  get activeAtmosphere(): Atmosphere | null {
    return this.ambient?.atmosphere ?? null;
  }

  /**
   * Создать/возобновить `AudioContext` (вызывать из обработчика жеста пользователя). Повторные вызовы безопасны.
   * `true` — звук работает.
   */
  unlock(): Promise<boolean> {
    if (this.disposed || this.unavailable) return Promise.resolve(false);
    if (this.unlocking) return this.unlocking;
    if (!this.ctx) {
      let ctx: AudioContext | null = null;
      try {
        ctx = this.createContext();
      } catch {
        ctx = null;
      }
      if (!ctx) {
        this.unavailable = true;
        return Promise.resolve(false);
      }
      this.ctx = ctx;
      try {
        this.bus = createSynthBus(ctx);
      } catch {
        this.teardownContext();
        this.unavailable = true;
        return Promise.resolve(false);
      }
      this.applyVolumes(true);
    }
    const ctx = this.ctx;
    const done = async (): Promise<boolean> => {
      // Возобновляем даже при mute: разрешение браузера выдаётся только в жесте пользователя;
      // `updateSuspension` усыпит контекст снова, если сейчас тишина.
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // браузер не разрешил — попробуем на следующем жесте
        }
      }
      if (this.disposed) return false;
      const running = ctx.state === 'running';
      this.syncAmbient();
      this.updateSuspension();
      return running;
    };
    this.unlocking = done().finally(() => {
      this.unlocking = null;
    });
    return this.unlocking;
  }

  /** Обновить громкости (частично). Значения обрезаются до 0..1. */
  setVolumes(v: Partial<AudioVolumes>): void {
    if (this.disposed) return;
    this.mergeVolumes(v);
    this.applyVolumes(false);
    this.updateSuspension();
    this.syncAmbient();
  }

  setMuted(muted: boolean): void {
    this.setVolumes({ muted });
  }

  /** Применить `UiSettings` целиком (mute не меняется, если не передан). */
  applySettings(settings: Pick<UiSettings, 'volume'>, muted = this.volumes.muted): void {
    this.setVolumes(volumesFromSettings(settings, muted));
  }

  /** Сменить атмосферу (кроссфейд); `null` — без эмбиента. */
  setAtmosphere(atmosphere: Atmosphere | null): void {
    if (this.disposed) return;
    this.atmosphere = atmosphere;
    this.syncAmbient();
  }

  /** Сыграть эффект (через `delay` секунд). `false` — не прозвучал (нет контекста, mute, анти-спам). */
  playSfx(kind: SfxKind, delay = 0): boolean {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || this.disposed || ctx.state !== 'running') return false;
    if (this.volumes.muted || this.volumes.master <= 0 || this.volumes.sfx <= 0) return false;
    const at = ctx.currentTime + Math.max(0, delay);
    const last = this.lastPlayed.get(kind);
    if (last !== undefined && Math.abs(at - last) < this.minRepeatGap) return false;
    try {
      playSynthSfx(ctx, bus.sfx, kind, at, this.random);
    } catch {
      return false;
    }
    this.lastPlayed.set(kind, at);
    return true;
  }

  /** Озвучить пакет событий ядра; возвращает фактически запланированные звуки. */
  onEvents(events: readonly GameEvent[], opts?: SoundsForEventsOptions): SfxKind[] {
    if (!this.ctx || this.disposed || events.length === 0) return [];
    const played: SfxKind[] = [];
    let slot = 0;
    for (const kind of soundsForEvents(events, opts)) {
      if (this.playSfx(kind, slot * this.stagger)) {
        played.push(kind);
        slot++;
      }
    }
    return played;
  }

  /** Остановить всё и закрыть контекст. После вызова объект — no-op. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.teardownContext();
  }

  // ───────────── внутреннее ─────────────

  private mergeVolumes(v: Partial<AudioVolumes>): void {
    const cur = this.volumes;
    this.volumes = {
      master: v.master === undefined ? cur.master : clamp01(v.master),
      sfx: v.sfx === undefined ? cur.sfx : clamp01(v.sfx),
      music: v.music === undefined ? cur.music : clamp01(v.music),
      muted: v.muted === undefined ? cur.muted : Boolean(v.muted),
    };
  }

  private isSilent(): boolean {
    const v = this.volumes;
    return v.muted || v.master <= 0 || (v.sfx <= 0 && v.music <= 0);
  }

  private applyVolumes(immediate: boolean): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    const v = this.volumes;
    const master = v.muted ? 0 : perceptualGain(v.master);
    const sfx = perceptualGain(v.sfx);
    const music = perceptualGain(v.music);
    if (immediate) {
      bus.master.gain.value = master;
      bus.sfx.gain.value = sfx;
      bus.music.gain.value = music;
      return;
    }
    rampParam(ctx, bus.master.gain, master, 0.12);
    rampParam(ctx, bus.sfx.gain, sfx, 0.08);
    rampParam(ctx, bus.music.gain, music, 0.25);
  }

  /** Тишина → усыпить контекст после затухания; звук вернулся → разбудить. */
  private updateSuspension(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    if (this.isSilent()) {
      if (this.suspendTimer !== null || ctx.state !== 'running') return;
      this.suspendTimer = this.timers.setTimeout(() => {
        this.suspendTimer = null;
        if (this.disposed || !this.isSilent() || this.ctx?.state !== 'running') return;
        this.ctx.suspend().catch(() => {});
      }, this.suspendDelayMs);
      return;
    }
    this.clearSuspendTimer();
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => this.syncAmbient())
        .catch(() => {});
    }
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null) this.timers.clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
  }

  private wantsAmbient(): boolean {
    const v = this.volumes;
    return this.atmosphere !== null && !v.muted && v.master > 0 && v.music > 0;
  }

  private syncAmbient(): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || this.disposed) return;
    const want = this.wantsAmbient() && ctx.state !== 'closed' ? this.atmosphere : null;
    if (this.ambient && this.ambient.atmosphere === want) return;
    // Кроссфейд: старая атмосфера затухает сама, новая плавно нарастает.
    this.ambient?.stop();
    this.ambient = null;
    if (!want) return;
    try {
      this.ambient = startAmbient(ctx, bus.music, want, this.timers, this.random);
    } catch {
      this.ambient = null;
    }
  }

  private teardownContext(): void {
    this.clearSuspendTimer();
    this.ambient?.stop(true);
    this.ambient = null;
    this.bus?.disconnect();
    this.bus = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.lastPlayed.clear();
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
  }
}

/**
 * Разблокировать звук на первом жесте пользователя (`pointerdown` / `keydown` / `touchstart`).
 * Слушатели снимаются после успешного `unlock()`; возвращает функцию отписки.
 */
export function attachUnlock(audio: GameAudio, target: EventTarget | undefined = globalThis.window): () => void {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const types = ['pointerdown', 'keydown', 'touchstart'] as const;
  let attached = true;
  const detach = () => {
    if (!attached) return;
    attached = false;
    for (const t of types) target.removeEventListener(t, onGesture, true);
  };
  function onGesture(): void {
    audio.unlock().then((ok) => {
      if (ok || audio.state === 'unavailable' || audio.state === 'closed') detach();
    });
  }
  for (const t of types) target.addEventListener(t, onGesture, true);
  return detach;
}
