/**
 * Процедурный WebAudio-синтезатор (D8): все SFX и эмбиент собираются из осцилляторов, шума, фильтров и
 * огибающих — без бинарных аудиофайлов и зависимостей. Модуль ничего не создаёт сам: контекст и выходной
 * узел передаёт `GameAudio` (`gameAudio.ts`), поэтому импорт безопасен в SSR / Node / тестах.
 *
 * Правила звучания: пики отдельных голосов ≤ 0.45 (суммирование гасит компрессор на мастере), атаки ≥ 2 мс
 * и экспоненциальные затухания до 1e-4 — без щелчков и клиппинга.
 */

export const SFX_KINDS = [
  'uiClick',
  'uiHover',
  'step',
  'swing',
  'hit',
  'crit',
  'miss',
  'spellFire',
  'spellIce',
  'spellArcane',
  'heal',
  'shield',
  'diceRoll',
  'checkSuccess',
  'checkFail',
  'combatStart',
  'victory',
  'defeat',
] as const;
export type SfxKind = (typeof SFX_KINDS)[number];

export const ATMOSPHERES = ['sakura', 'twilight'] as const;
export type Atmosphere = (typeof ATMOSPHERES)[number];

export const isSfxKind = (x: unknown): x is SfxKind =>
  typeof x === 'string' && (SFX_KINDS as readonly string[]).includes(x);

/** Источник случайности (вариативность звука; не игровая логика — детерминизм ядра не затрагивается). */
export type RandomFn = () => number;

/** Таймеры для редких событий эмбиента (колокольчики) и отложенной остановки узлов. */
export interface AudioTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export const defaultTimers: AudioTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof globalThis.setTimeout>),
};

const SILENT = 0.0001;

// ───────────────────────────── шина ─────────────────────────────

export interface SynthBus {
  /** Общая громкость (mute = 0). */
  master: GainNode;
  /** Громкость эффектов. */
  sfx: GainNode;
  /** Громкость эмбиента / музыки. */
  music: GainNode;
  /** Мягкий компрессор-лимитер перед выходом. */
  compressor: DynamicsCompressorNode;
  disconnect(): void;
}

/** `sfx` / `music` → `master` → мягкий компрессор → `destination`. Громкости стартуют с 0. */
export function createSynthBus(ctx: BaseAudioContext): SynthBus {
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 12;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.22;
  const master = ctx.createGain();
  const sfx = ctx.createGain();
  const music = ctx.createGain();
  master.gain.value = 0;
  sfx.gain.value = 0;
  music.gain.value = 0;
  sfx.connect(master);
  music.connect(master);
  master.connect(compressor);
  compressor.connect(ctx.destination);
  return {
    master,
    sfx,
    music,
    compressor,
    disconnect() {
      for (const n of [sfx, music, master, compressor]) safeDisconnect(n);
    },
  };
}

function holdParamAt(param: AudioParam, now: number): void {
  const p = param as AudioParam & { cancelAndHoldAtTime?: (cancelTime: number) => AudioParam };
  if (typeof p.cancelAndHoldAtTime === 'function') {
    p.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
}

/** Плавно ведёт параметр к значению (без «ступеньки» и щелчка). */
export function rampParam(ctx: BaseAudioContext, param: AudioParam, value: number, seconds = 0.08): void {
  const now = ctx.currentTime;
  holdParamAt(param, now);
  param.setTargetAtTime(value, now, Math.max(0.005, seconds / 3));
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // уже отключён
  }
}

function safeStop(node: AudioScheduledSourceNode, at?: number): void {
  try {
    node.stop(at);
  } catch {
    // уже остановлен или не запущен
  }
}

// ───────────────────────────── примитивы ─────────────────────────────

interface Envelope {
  /** Пиковая громкость голоса (0..1). */
  gain: number;
  attack?: number;
  decay?: number;
  /** Уровень после спада, доля пика. */
  sustain?: number;
  hold?: number;
  release?: number;
}

interface FilterSpec {
  type: BiquadFilterType;
  freq: number;
  /** Куда сдвинуть частоту к концу звука. */
  to?: number;
  q?: number;
}

interface ToneSpec extends Envelope {
  type?: OscillatorType;
  freq: number;
  /** Глиссандо до частоты к концу звука. */
  to?: number;
  detune?: number;
  filter?: FilterSpec;
}

interface NoiseSpec extends Envelope {
  filter?: FilterSpec;
}

/** ADSR на `GainNode`; возвращает время полного затухания. */
function applyEnvelope(param: AudioParam, at: number, env: Envelope): number {
  const attack = Math.max(0.002, env.attack ?? 0.005);
  const decay = Math.max(0.001, env.decay ?? 0.05);
  const sustain = Math.min(1, Math.max(0, env.sustain ?? 0.6));
  const hold = Math.max(0, env.hold ?? 0);
  const release = Math.max(0.01, env.release ?? 0.15);
  const peak = Math.max(SILENT * 2, env.gain);
  const sus = Math.max(SILENT * 1.5, peak * sustain);
  const tA = at + attack;
  const tD = tA + decay;
  const tH = tD + hold;
  const end = tH + release;
  param.setValueAtTime(SILENT, at);
  param.exponentialRampToValueAtTime(peak, tA);
  param.exponentialRampToValueAtTime(sus, tD);
  param.setValueAtTime(sus, tH);
  param.exponentialRampToValueAtTime(SILENT, end);
  return end;
}

function makeFilter(ctx: BaseAudioContext, spec: FilterSpec, at: number, end: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = spec.type;
  f.Q.value = spec.q ?? 0.7;
  f.frequency.setValueAtTime(spec.freq, at);
  if (spec.to !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, spec.to), end);
  return f;
}

/** Один осциллятор с огибающей; узлы отключаются после `onended`. */
function tone(ctx: BaseAudioContext, out: AudioNode, at: number, spec: ToneSpec): number {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = spec.type ?? 'sine';
  if (spec.detune) osc.detune.value = spec.detune;
  const end = applyEnvelope(env.gain, at, spec);
  osc.frequency.setValueAtTime(spec.freq, at);
  if (spec.to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.to), end);
  const filter = spec.filter ? makeFilter(ctx, spec.filter, at, end) : null;
  if (filter) {
    osc.connect(filter);
    filter.connect(env);
  } else {
    osc.connect(env);
  }
  env.connect(out);
  osc.onended = () => {
    safeDisconnect(osc);
    if (filter) safeDisconnect(filter);
    safeDisconnect(env);
  };
  osc.start(at);
  osc.stop(end + 0.03);
  return end;
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** Секунда белого шума (общая для контекста; детерминированный LCG, чтобы не дёргать `Math.random`). */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  const length = Math.max(1, Math.floor(ctx.sampleRate));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let x = 0x2f6b4a1d;
  for (let i = 0; i < length; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    data[i] = (x / 0xffffffff) * 2 - 1;
  }
  noiseCache.set(ctx, buf);
  return buf;
}

function noise(ctx: BaseAudioContext, out: AudioNode, at: number, spec: NoiseSpec, random: RandomFn): number {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const env = ctx.createGain();
  const end = applyEnvelope(env.gain, at, spec);
  const filter = spec.filter ? makeFilter(ctx, spec.filter, at, end) : null;
  if (filter) {
    src.connect(filter);
    filter.connect(env);
  } else {
    src.connect(env);
  }
  env.connect(out);
  src.onended = () => {
    safeDisconnect(src);
    if (filter) safeDisconnect(filter);
    safeDisconnect(env);
  };
  src.start(at, random() * 0.9);
  src.stop(end + 0.03);
  return end;
}

/** Колокольчик: основной тон + негармонические обертоны с быстрым затуханием верхов. */
function bell(ctx: BaseAudioContext, out: AudioNode, at: number, freq: number, gain: number, release: number): void {
  tone(ctx, out, at, { freq, gain, attack: 0.003, decay: 0.08, sustain: 0.55, release });
  tone(ctx, out, at, {
    freq: freq * 2.01,
    gain: gain * 0.35,
    attack: 0.002,
    decay: 0.05,
    sustain: 0.4,
    release: release * 0.5,
  });
  tone(ctx, out, at, {
    freq: freq * 2.76,
    gain: gain * 0.18,
    attack: 0.002,
    decay: 0.03,
    sustain: 0.3,
    release: release * 0.3,
  });
}

const midi = (n: number): number => 440 * 2 ** ((n - 69) / 12);

// ───────────────────────────── SFX ─────────────────────────────

type Recipe = (ctx: BaseAudioContext, out: AudioNode, at: number, random: RandomFn) => void;

const RECIPES: Record<SfxKind, Recipe> = {
  uiClick(ctx, out, at, random) {
    // Деревянный щелчок + короткий золотой «динь».
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.08,
        attack: 0.002,
        decay: 0.01,
        sustain: 0.2,
        release: 0.02,
        filter: { type: 'bandpass', freq: 2400, q: 2 },
      },
      random,
    );
    tone(ctx, out, at, {
      type: 'triangle',
      freq: 820,
      to: 560,
      gain: 0.16,
      attack: 0.002,
      decay: 0.02,
      sustain: 0.2,
      release: 0.05,
    });
    tone(ctx, out, at + 0.004, { freq: 1567.98, gain: 0.05, attack: 0.003, decay: 0.03, sustain: 0.4, release: 0.12 });
  },
  uiHover(ctx, out, at) {
    tone(ctx, out, at, { freq: 1318.5, gain: 0.035, attack: 0.006, decay: 0.03, sustain: 0.4, release: 0.08 });
    tone(ctx, out, at, {
      type: 'triangle',
      freq: 659.25,
      gain: 0.02,
      attack: 0.004,
      decay: 0.02,
      sustain: 0.3,
      release: 0.05,
    });
  },
  step(ctx, out, at, random) {
    const v = 0.85 + random() * 0.3;
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.09 * v,
        attack: 0.003,
        decay: 0.02,
        sustain: 0.3,
        release: 0.06,
        filter: { type: 'lowpass', freq: 520 * v, to: 220, q: 0.9 },
      },
      random,
    );
    tone(ctx, out, at, { freq: 95 * v, to: 60, gain: 0.07, attack: 0.002, decay: 0.03, sustain: 0.2, release: 0.05 });
  },
  swing(ctx, out, at, random) {
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.2,
        attack: 0.07,
        decay: 0.04,
        sustain: 0.5,
        release: 0.12,
        filter: { type: 'bandpass', freq: 500, to: 2600, q: 1.6 },
      },
      random,
    );
  },
  hit(ctx, out, at, random) {
    tone(ctx, out, at, { freq: 150, to: 52, gain: 0.42, attack: 0.002, decay: 0.05, sustain: 0.35, release: 0.16 });
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.24,
        attack: 0.002,
        decay: 0.03,
        sustain: 0.25,
        release: 0.08,
        filter: { type: 'lowpass', freq: 2200, to: 500, q: 0.8 },
      },
      random,
    );
    tone(ctx, out, at, {
      type: 'square',
      freq: 210,
      to: 120,
      gain: 0.05,
      attack: 0.002,
      decay: 0.02,
      sustain: 0.2,
      release: 0.06,
      filter: { type: 'lowpass', freq: 900 },
    });
  },
  crit(ctx, out, at, random) {
    // Тяжёлый удар + резонансный «звон клинка» + восходящее мерцание.
    tone(ctx, out, at, { freq: 120, to: 38, gain: 0.45, attack: 0.002, decay: 0.08, sustain: 0.4, release: 0.3 });
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.28,
        attack: 0.002,
        decay: 0.04,
        sustain: 0.25,
        release: 0.12,
        filter: { type: 'lowpass', freq: 3200, to: 600, q: 0.8 },
      },
      random,
    );
    const ring = at + 0.015;
    tone(ctx, out, ring, {
      type: 'triangle',
      freq: 1567.98,
      gain: 0.1,
      attack: 0.003,
      decay: 0.1,
      sustain: 0.5,
      release: 1.1,
    });
    tone(ctx, out, ring, {
      freq: 2093,
      gain: 0.07,
      attack: 0.003,
      decay: 0.08,
      sustain: 0.45,
      release: 0.9,
      detune: 7,
    });
    tone(ctx, out, ring, {
      freq: 3136,
      gain: 0.035,
      attack: 0.002,
      decay: 0.05,
      sustain: 0.3,
      release: 0.5,
      detune: -6,
    });
    noise(
      ctx,
      out,
      ring,
      {
        gain: 0.06,
        attack: 0.02,
        decay: 0.1,
        sustain: 0.5,
        release: 0.25,
        filter: { type: 'bandpass', freq: 2500, to: 9000, q: 3 },
      },
      random,
    );
  },
  miss(ctx, out, at, random) {
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.13,
        attack: 0.05,
        decay: 0.05,
        sustain: 0.5,
        release: 0.16,
        filter: { type: 'bandpass', freq: 1400, to: 3800, q: 4 },
      },
      random,
    );
    tone(ctx, out, at + 0.04, {
      freq: 880,
      to: 520,
      gain: 0.025,
      attack: 0.02,
      decay: 0.05,
      sustain: 0.4,
      release: 0.12,
    });
  },
  spellFire(ctx, out, at, random) {
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.26,
        attack: 0.04,
        decay: 0.12,
        sustain: 0.55,
        hold: 0.08,
        release: 0.38,
        filter: { type: 'lowpass', freq: 300, to: 3600, q: 1.1 },
      },
      random,
    );
    tone(ctx, out, at, {
      type: 'sawtooth',
      freq: 110,
      to: 68,
      gain: 0.07,
      attack: 0.03,
      decay: 0.1,
      sustain: 0.5,
      hold: 0.05,
      release: 0.35,
      filter: { type: 'lowpass', freq: 700 },
    });
    for (let i = 0; i < 4; i++) {
      const t = at + 0.08 + random() * 0.35;
      noise(
        ctx,
        out,
        t,
        {
          gain: 0.04,
          attack: 0.002,
          decay: 0.008,
          sustain: 0.2,
          release: 0.02,
          filter: { type: 'highpass', freq: 2500 },
        },
        random,
      );
    }
  },
  spellIce(ctx, out, at, random) {
    for (let i = 0; i < 6; i++) {
      const t = at + i * 0.028 + random() * 0.015;
      noise(
        ctx,
        out,
        t,
        {
          gain: 0.09 - i * 0.008,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.25,
          release: 0.035,
          filter: { type: 'highpass', freq: 3800 + random() * 1500, q: 1.2 },
        },
        random,
      );
    }
    tone(ctx, out, at + 0.02, {
      type: 'triangle',
      freq: 1760,
      to: 1240,
      gain: 0.05,
      attack: 0.004,
      decay: 0.08,
      sustain: 0.4,
      release: 0.3,
    });
    tone(ctx, out, at + 0.05, { freq: 2637, gain: 0.04, attack: 0.003, decay: 0.06, sustain: 0.5, release: 0.45 });
    tone(ctx, out, at + 0.07, {
      freq: 3136,
      gain: 0.03,
      attack: 0.003,
      decay: 0.05,
      sustain: 0.4,
      release: 0.4,
      detune: 9,
    });
  },
  spellArcane(ctx, out, at, random) {
    // A-мажор с добавленной ноной, арпеджио снизу вверх.
    const notes = [57, 64, 69, 73, 76, 83];
    notes.forEach((n, i) => {
      const t = at + i * 0.03;
      tone(ctx, out, t, {
        freq: midi(n),
        gain: 0.06,
        attack: 0.02,
        decay: 0.15,
        sustain: 0.5,
        release: 0.8,
        detune: i % 2 ? 5 : -5,
      });
    });
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.03,
        attack: 0.08,
        decay: 0.15,
        sustain: 0.5,
        release: 0.4,
        filter: { type: 'bandpass', freq: 5000, to: 8000, q: 4 },
      },
      random,
    );
  },
  heal(ctx, out, at) {
    // Тёплый восходящий пентатонический перезвон: C6 D6 E6 G6 A6.
    [84, 86, 88, 91, 93].forEach((n, i) => {
      bell(ctx, out, at + i * 0.07, midi(n), 0.055, 0.8);
    });
    tone(ctx, out, at, { freq: midi(60), gain: 0.05, attack: 0.08, decay: 0.2, sustain: 0.6, release: 0.6 });
  },
  shield(ctx, out, at, random) {
    // Кристальный барьер: мягкое нарастание + стеклянные негармонические обертоны + свип.
    tone(ctx, out, at, { freq: 523.25, gain: 0.06, attack: 0.06, decay: 0.1, sustain: 0.6, release: 0.5 });
    const t = at + 0.04;
    tone(ctx, out, t, { freq: 1046.5, gain: 0.07, attack: 0.004, decay: 0.12, sustain: 0.5, release: 0.9 });
    tone(ctx, out, t, { freq: 1567.98, gain: 0.05, attack: 0.004, decay: 0.1, sustain: 0.45, release: 0.8, detune: 4 });
    tone(ctx, out, t, { freq: 1046.5 * 2.76, gain: 0.025, attack: 0.003, decay: 0.06, sustain: 0.35, release: 0.5 });
    noise(
      ctx,
      out,
      at,
      {
        gain: 0.05,
        attack: 0.03,
        decay: 0.08,
        sustain: 0.5,
        release: 0.22,
        filter: { type: 'bandpass', freq: 3000, to: 9500, q: 5 },
      },
      random,
    );
  },
  diceRoll(ctx, out, at, random) {
    // Кость катится: стуки с сокращающимися интервалами и затихающей громкостью.
    let t = at;
    let gap = 0.085;
    for (let i = 0; i < 7; i++) {
      const g = 0.11 * (1 - i * 0.1);
      noise(
        ctx,
        out,
        t,
        {
          gain: g,
          attack: 0.002,
          decay: 0.008,
          sustain: 0.2,
          release: 0.025,
          filter: { type: 'bandpass', freq: 2200 + random() * 900, q: 3 },
        },
        random,
      );
      tone(ctx, out, t, {
        type: 'triangle',
        freq: 640 + random() * 320,
        gain: g * 0.5,
        attack: 0.002,
        decay: 0.01,
        sustain: 0.2,
        release: 0.03,
      });
      t += gap * (0.8 + random() * 0.4);
      gap *= 0.82;
    }
  },
  checkSuccess(ctx, out, at) {
    // C-мажор, светлое арпеджио + октава.
    [72, 76, 79, 84].forEach((n, i) => {
      tone(ctx, out, at + i * 0.045, {
        type: 'triangle',
        freq: midi(n),
        gain: 0.07,
        attack: 0.008,
        decay: 0.12,
        sustain: 0.55,
        release: 0.6,
      });
    });
    bell(ctx, out, at + 0.18, midi(91), 0.03, 0.7);
  },
  checkFail(ctx, out, at) {
    // Глухой минор вниз: A3 + C4 под фильтром.
    tone(ctx, out, at, {
      type: 'triangle',
      freq: midi(57),
      to: midi(55),
      gain: 0.09,
      attack: 0.01,
      decay: 0.15,
      sustain: 0.5,
      release: 0.5,
      filter: { type: 'lowpass', freq: 900 },
    });
    tone(ctx, out, at + 0.03, {
      type: 'triangle',
      freq: midi(60),
      to: midi(58),
      gain: 0.07,
      attack: 0.01,
      decay: 0.15,
      sustain: 0.5,
      release: 0.5,
      filter: { type: 'lowpass', freq: 800 },
    });
    tone(ctx, out, at, { freq: midi(45), gain: 0.06, attack: 0.02, decay: 0.2, sustain: 0.4, release: 0.4 });
  },
  combatStart(ctx, out, at, random) {
    // Гонг (негармонические партиалы) + короткий рог в квинту.
    const g = 98;
    for (const [mul, gain, rel] of [
      [1, 0.2, 2.2],
      [2.39, 0.09, 1.6],
      [3.91, 0.05, 1.1],
      [5.4, 0.025, 0.7],
    ] as const) {
      tone(ctx, out, at, { freq: g * mul, gain, attack: 0.004, decay: 0.15, sustain: 0.5, release: rel });
    }
    noise(
      ctx,
      out,
      at,
      { gain: 0.08, attack: 0.002, decay: 0.03, sustain: 0.2, release: 0.1, filter: { type: 'lowpass', freq: 1500 } },
      random,
    );
    const horn = at + 0.08;
    tone(ctx, out, horn, {
      type: 'sawtooth',
      freq: 196,
      gain: 0.08,
      attack: 0.07,
      decay: 0.12,
      sustain: 0.7,
      hold: 0.25,
      release: 0.45,
      filter: { type: 'lowpass', freq: 600, to: 1100, q: 1.2 },
    });
    tone(ctx, out, horn + 0.02, {
      type: 'sawtooth',
      freq: 293.66,
      gain: 0.05,
      attack: 0.08,
      decay: 0.12,
      sustain: 0.7,
      hold: 0.22,
      release: 0.45,
      filter: { type: 'lowpass', freq: 700, to: 1200, q: 1.2 },
    });
  },
  victory(ctx, out, at) {
    // Короткая фанфара C5 E5 G5 → C6 (долгая) + мажорная подложка.
    const seq: [number, number, number][] = [
      [72, 0, 0.1],
      [76, 0.12, 0.1],
      [79, 0.24, 0.1],
      [84, 0.38, 0.7],
    ];
    for (const [n, dt, hold] of seq) {
      const t = at + dt;
      tone(ctx, out, t, {
        type: 'triangle',
        freq: midi(n),
        gain: 0.08,
        attack: 0.01,
        decay: 0.06,
        sustain: 0.7,
        hold,
        release: 0.3,
      });
      tone(ctx, out, t, {
        type: 'square',
        freq: midi(n),
        gain: 0.02,
        attack: 0.01,
        decay: 0.06,
        sustain: 0.6,
        hold,
        release: 0.25,
        filter: { type: 'lowpass', freq: 2600 },
      });
    }
    for (const n of [60, 64, 67]) {
      tone(ctx, out, at + 0.38, {
        freq: midi(n),
        gain: 0.04,
        attack: 0.05,
        decay: 0.2,
        sustain: 0.6,
        hold: 0.4,
        release: 0.7,
      });
    }
    bell(ctx, out, at + 0.4, midi(96), 0.025, 1);
  },
  defeat(ctx, out, at) {
    // Низкий минорный аккорд A2 C3 E3, медленная атака и спуск вниз.
    for (const [n, d] of [
      [45, 0],
      [48, 0.04],
      [52, 0.08],
    ] as const) {
      tone(ctx, out, at + d, {
        type: 'sawtooth',
        freq: midi(n),
        to: midi(n - 1),
        gain: 0.05,
        attack: 0.15,
        decay: 0.3,
        sustain: 0.6,
        hold: 0.4,
        release: 1.4,
        filter: { type: 'lowpass', freq: 520, to: 260 },
      });
    }
    tone(ctx, out, at, { freq: midi(33), gain: 0.08, attack: 0.1, decay: 0.3, sustain: 0.5, hold: 0.3, release: 1.4 });
  },
};

/** Запланировать эффект на `at` (секунды контекста; по умолчанию — сейчас). */
export function playSynthSfx(
  ctx: BaseAudioContext,
  out: AudioNode,
  kind: SfxKind,
  at: number = ctx.currentTime,
  random: RandomFn = Math.random,
): void {
  RECIPES[kind](ctx, out, Math.max(at, ctx.currentTime), random);
}

// ───────────────────────────── эмбиент ─────────────────────────────

export interface AmbientHandle {
  readonly atmosphere: Atmosphere;
  /** Выход атмосферы (подключён к музыкальной шине). */
  readonly output: GainNode;
  /** Плавно затушить и освободить узлы; `immediate` — сразу (dispose). */
  stop(immediate?: boolean): void;
}

interface AmbientProfile {
  filter: FilterSpec;
  windGain: number;
  /** Частота и глубина «дыхания» фильтра. */
  lfoRate: number;
  lfoDepth: number;
  gustRate: number;
  gustDepth: number;
  drone?: { freq: number; gain: number };
  chimes: { notes: number[]; gain: number; release: number; minMs: number; maxMs: number; maxNotes: number };
}

const PROFILES: Record<Atmosphere, AmbientProfile> = {
  // Весенний бриз: светлый полосовой шум + редкие пентатонические колокольчики (C D E G A).
  sakura: {
    filter: { type: 'bandpass', freq: 950, q: 0.55 },
    windGain: 0.05,
    lfoRate: 0.09,
    lfoDepth: 420,
    gustRate: 0.053,
    gustDepth: 0.02,
    chimes: { notes: [84, 86, 88, 91, 93, 96], gain: 0.022, release: 2.6, minMs: 4500, maxMs: 11000, maxNotes: 3 },
  },
  // Ночной ветер: глубокий низкочастотный шум, тихий гул и очень редкие далёкие тоны минорной пентатоники.
  twilight: {
    filter: { type: 'lowpass', freq: 360, q: 0.9 },
    windGain: 0.08,
    lfoRate: 0.045,
    lfoDepth: 160,
    gustRate: 0.031,
    gustDepth: 0.03,
    drone: { freq: 55, gain: 0.012 },
    chimes: { notes: [57, 60, 62, 64, 67], gain: 0.016, release: 3.4, minMs: 11000, maxMs: 23000, maxNotes: 2 },
  },
};

export function startAmbient(
  ctx: BaseAudioContext,
  dest: AudioNode,
  atmosphere: Atmosphere,
  timers: AudioTimers = defaultTimers,
  random: RandomFn = Math.random,
  onStopped?: () => void,
): AmbientHandle {
  const p = PROFILES[atmosphere];
  const now = ctx.currentTime;
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const release = () => {
    for (const s of sources) safeStop(s);
    for (const n of [...sources, ...nodes]) safeDisconnect(n);
  };

  let output: GainNode;
  try {
    output = ctx.createGain();
    nodes.push(output);
    output.gain.setValueAtTime(SILENT, now);
    output.gain.setTargetAtTime(1, now, 0.9);
    output.connect(dest);

    // Ветер.
    const wind = ctx.createBufferSource();
    sources.push(wind);
    wind.buffer = noiseBuffer(ctx);
    wind.loop = true;
    const filter = ctx.createBiquadFilter();
    nodes.push(filter);
    filter.type = p.filter.type;
    filter.frequency.value = p.filter.freq;
    filter.Q.value = p.filter.q ?? 0.7;
    const windGain = ctx.createGain();
    nodes.push(windGain);
    windGain.gain.value = p.windGain;
    wind.connect(filter);
    filter.connect(windGain);
    windGain.connect(output);

    // Медленное «дыхание» фильтра и порывы громкости.
    const lfo = ctx.createOscillator();
    sources.push(lfo);
    lfo.frequency.value = p.lfoRate;
    const lfoGain = ctx.createGain();
    nodes.push(lfoGain);
    lfoGain.gain.value = p.lfoDepth;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    const gust = ctx.createOscillator();
    sources.push(gust);
    gust.frequency.value = p.gustRate;
    const gustGain = ctx.createGain();
    nodes.push(gustGain);
    gustGain.gain.value = p.gustDepth;
    gust.connect(gustGain);
    gustGain.connect(windGain.gain);

    if (p.drone) {
      const drone = ctx.createOscillator();
      sources.push(drone);
      drone.frequency.value = p.drone.freq;
      const droneGain = ctx.createGain();
      nodes.push(droneGain);
      droneGain.gain.value = p.drone.gain;
      drone.connect(droneGain);
      droneGain.connect(output);
    }

    wind.start(now, random() * 0.9);
    lfo.start(now);
    gust.start(now);
    for (const s of sources.slice(3)) s.start(now);
  } catch (err) {
    release();
    throw err;
  }

  // Колокольчики — по таймеру, чтобы не держать бесконечное расписание в графе.
  let chimeTimer: unknown = null;
  let stopTimer: unknown = null;
  let stopped = false;
  let notified = false;
  const notifyStopped = () => {
    if (notified) return;
    notified = true;
    onStopped?.();
  };
  const scheduleChime = () => {
    const { minMs, maxMs } = p.chimes;
    chimeTimer = timers.setTimeout(
      () => {
        chimeTimer = null;
        if (stopped || ctx.state === 'closed') return;
        if (ctx.state !== 'running') {
          scheduleChime();
          return;
        }
        const count = 1 + Math.floor(random() * p.chimes.maxNotes);
        let t = ctx.currentTime + 0.05;
        for (let i = 0; i < count; i++) {
          const n = p.chimes.notes[Math.floor(random() * p.chimes.notes.length)] ?? p.chimes.notes[0] ?? 84;
          bell(ctx, output, t, midi(n), p.chimes.gain * (0.7 + random() * 0.3), p.chimes.release);
          t += 0.25 + random() * 0.45;
        }
        scheduleChime();
      },
      minMs + random() * (maxMs - minMs),
    );
  };
  scheduleChime();

  return {
    atmosphere,
    output,
    stop(immediate = false) {
      if (chimeTimer !== null) timers.clearTimeout(chimeTimer);
      chimeTimer = null;
      if (stopped) {
        if (immediate && stopTimer !== null) {
          timers.clearTimeout(stopTimer);
          stopTimer = null;
          release();
          notifyStopped();
        }
        return;
      }
      stopped = true;
      if (immediate || ctx.state === 'closed') {
        release();
        notifyStopped();
        return;
      }
      const t = ctx.currentTime;
      holdParamAt(output.gain, t);
      output.gain.setTargetAtTime(0, t, 0.5);
      stopTimer = timers.setTimeout(() => {
        stopTimer = null;
        release();
        notifyStopped();
      }, 2800);
    },
  };
}
