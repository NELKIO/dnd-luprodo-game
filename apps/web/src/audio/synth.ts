/** Voices run on audio time, never on a frame clock. No WebAudio objects until unlock. */
export const ATMOSPHERES = ['sakura', 'twilight'] as const;
export type Atmosphere = (typeof ATMOSPHERES)[number];
export type RandomFn = () => number;
export interface AudioTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}
export const defaultTimers: AudioTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof globalThis.setTimeout>),
};
export const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
/** OfflineAudioContext must be populated before startRendering(), while still suspended. */
export const canSchedule = (ctx: BaseAudioContext) =>
  ctx.state === 'running' || (ctx.state === 'suspended' && 'startRendering' in ctx);
export function rampParam(ctx: BaseAudioContext, param: AudioParam, value: number, seconds = 0.08): void {
  const now = ctx.currentTime;
  if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
  else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
  param.setTargetAtTime(value, now, Math.max(0.005, seconds / 4));
}

// Partial amplitudes before the instrument's moving low-pass. Choir has two broad vowel formants.
const spectra = {
  harp: [1, 0.54, 0.24, 0.08, 0.12, 0.05, 0.03],
  lute: [1, 0.68, 0.52, 0.15, 0.08, 0.24, 0.12, 0.06, 0.04],
  bow: [1, 0.7, 0.46, 0.38, 0.3, 0.15, 0.22, 0.18, 0.08, 0.12, 0.07, 0.06, 0.05],
  horn: [0.72, 1, 0.77, 0.61, 0.53, 0.27, 0.16, 0.11, 0.09],
  choir: [0.8, 0.4, 0.56, 1, 0.69, 0.18, 0.12, 0.21, 0.4, 0.23, 0.05],
  flute: [1, 0.24, 0.115, 0.026, 0.025],
};
type Timbre = keyof typeof spectra;
const waves = new WeakMap<BaseAudioContext, Map<Timbre, PeriodicWave>>();
function waveform(ctx: BaseAudioContext, name: Timbre) {
  let cache = waves.get(ctx);
  if (!cache) {
    cache = new Map();
    waves.set(ctx, cache);
  }
  let wave = cache.get(name);
  if (!wave) {
    const imag = Float32Array.of(0, ...spectra[name]);
    wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag);
    cache.set(name, wave);
  }
  return wave;
}
const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  // Finite friction exciter, only for shaped Foley. Roll off the brittle top octave;
  // the bandpass sweep and short decay of each gesture supply the audible colour.
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let x = 0x2f6b4a1d;
  const blend = 1 - Math.exp((-2 * Math.PI * 7500) / ctx.sampleRate);
  let sample = 0;
  for (let i = 0; i < data.length; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    sample += blend * (x / 2147483648 - 1 - sample);
    data[i] = sample;
  }
  noiseCache.set(ctx, buf);
  return buf;
}

// Saturate the exciter, not the envelope: more harmonics without raising the voice peak.
const crunch = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(2.6 * (i / 512 - 1)));

interface Shape {
  attack?: number;
  hold?: number;
  pan?: number;
  filter?: BiquadFilterType;
  cutoff?: number;
  sweep?: number;
  q?: number;
  wave?: Timbre | 'sine' | 'triangle' | 'sawtooth';
  to?: number;
  glide?: number;
  vibrato?: number;
  saturate?: boolean;
  fm?: { hz: number; depth: number; decay: number };
}

/** Count scheduled sources, including modulators. Reserve the last quarter for important hits;
 * dropping a late partial is preferable to cutting off a ringing note mid-cycle. */
export const DEFAULT_MAX_SFX_VOICES = 144;
export class VoiceBudget {
  readonly limit: number;
  private used = 0;
  constructor(limit = DEFAULT_MAX_SFX_VOICES) {
    this.limit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : DEFAULT_MAX_SFX_VOICES;
  }
  get active() {
    return this.used;
  }
  take(count: number, priority: boolean) {
    const ceiling = priority ? this.limit : Math.ceil(this.limit * 0.75);
    if (this.used + count > ceiling) return false;
    this.used += count;
    return true;
  }
  release(count: number) {
    this.used -= count;
  }
}

/** A voice group owns every source, envelope and filter (also future notes cancelled mid-bar). */
export class Voices {
  private readonly active = new Set<() => void>();
  constructor(
    readonly ctx: BaseAudioContext,
    readonly out: AudioNode,
    readonly random: RandomFn,
    private readonly budget?: VoiceBudget,
    private readonly priority = false,
  ) {}
  clear() {
    for (const stop of this.active) stop();
  }
  vary(range = 0.035) {
    return 1 + (this.random() * 2 - 1) * range;
  }

  private voice(at: number, hz: number | null, peak: number, tail: number, shape: Shape) {
    const { ctx, budget } = this;
    const cost = hz !== null && (shape.fm || shape.vibrato) ? 2 : 1;
    if (budget) {
      if (!budget.take(cost, this.priority)) return;
      peak *= Math.min(1, Math.sqrt(38 / budget.active));
    }
    const attack = shape.attack ?? 0.003;
    const held = at + attack + (shape.hold ?? 0);
    const end = held + tail;
    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const own = <T extends AudioNode>(node: T) => {
      nodes.push(node);
      return node;
    };
    const cleanup = () => {
      if (!this.active.delete(stop)) return;
      budget?.release(cost);
      for (const s of sources) s.onended = null;
      for (const n of nodes) n.disconnect();
    };
    const stop = () => {
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          /* setup interrupted before start */
        }
      }
      cleanup();
    };
    this.active.add(stop);
    try {
      const env = own(ctx.createGain());
      const p = env.gain;
      p.setValueAtTime(0, at);
      p.linearRampToValueAtTime(peak, at + attack);
      p.exponentialRampToValueAtTime(peak * 0.79, held + tail * 0.045);
      p.exponentialRampToValueAtTime(peak * 0.19, held + tail * 0.42);
      p.exponentialRampToValueAtTime(0.00001, end);
      let input: AudioNode = env;
      if (shape.cutoff) {
        const filter = own(ctx.createBiquadFilter());
        filter.type = shape.filter ?? 'lowpass';
        filter.Q.value = shape.q ?? 0.7;
        filter.frequency.setValueAtTime(Math.min(shape.cutoff, ctx.sampleRate * 0.48), at);
        if (shape.sweep)
          filter.frequency.exponentialRampToValueAtTime(
            Math.min(shape.sweep, ctx.sampleRate * 0.48),
            held + tail * 0.52,
          );
        filter.connect(env);
        input = filter;
      }
      if (shape.saturate) {
        const drive = own(ctx.createWaveShaper());
        drive.curve = crunch;
        drive.connect(input);
        input = drive;
      }
      if (shape.pan) {
        const pan = own(ctx.createStereoPanner());
        pan.pan.value = shape.pan;
        env.connect(pan);
        pan.connect(this.out);
      } else env.connect(this.out);
      if (hz === null) {
        const src = own(ctx.createBufferSource());
        sources.push(src);
        src.buffer = noiseBuffer(ctx);
        src.connect(input);
        src.onended = cleanup;
        src.start(at, this.random() * Math.max(0, 1.98 - (end - at)));
      } else {
        const osc = own(ctx.createOscillator());
        sources.push(osc);
        const wave = shape.wave ?? 'sine';
        if (wave === 'sine' || wave === 'triangle' || wave === 'sawtooth') osc.type = wave;
        else osc.setPeriodicWave(waveform(ctx, wave));
        osc.frequency.setValueAtTime(hz, at);
        if (shape.to) osc.frequency.exponentialRampToValueAtTime(shape.to, at + (shape.glide ?? attack + tail * 0.52));
        if (shape.fm || shape.vibrato) {
          const mod = own(ctx.createOscillator());
          sources.push(mod);
          const depth = own(ctx.createGain());
          mod.connect(depth);
          if (shape.fm) {
            // Audio-rate FM: noisy inharmonic sidebands collapse back into the carrier.
            mod.frequency.value = shape.fm.hz;
            depth.gain.setValueAtTime(shape.fm.depth, at);
            depth.gain.linearRampToValueAtTime(0, at + shape.fm.decay);
            depth.connect(osc.frequency);
          } else {
            mod.frequency.value = 5.1 * this.vary(0.12);
            depth.gain.setValueAtTime(0, at);
            depth.gain.linearRampToValueAtTime(shape.vibrato ?? 0, at + 0.32);
            depth.connect(osc.detune);
          }
          mod.start(at);
        }
        osc.connect(input);
        osc.onended = cleanup;
        osc.start(at);
      }
      for (const s of sources) s.stop(end + 0.01);
    } catch (error) {
      stop();
      throw error;
    }
  }
  tone(at: number, hz: number, gain: number, tail: number, shape: Shape = {}) {
    this.voice(at, hz, gain, tail, shape);
  }
  noise(at: number, cutoff: number, gain: number, tail: number, shape: Shape = {}) {
    this.voice(at, null, gain, tail, { filter: 'bandpass', cutoff, ...shape });
  }
  /** Dry leading edge, then the lower, wider fracture a few ms later. */
  snap(at: number, hz: number, gain: number, pan = 0) {
    this.noise(at, hz * this.vary(0.07), gain, 0.033, { attack: 0.0006, q: 0.9, pan });
    this.noise(at + 0.005, hz * 0.58, gain * 0.72, 0.078, { attack: 0.001, sweep: hz * 0.22, pan: -pan });
  }
  /** Short, harmonically rich pitch dive that also reads on small speakers. */
  drop(at: number, hz: number, gain: number, tail: number) {
    this.tone(at, hz * 1.9, gain, tail, {
      attack: 0.0015,
      to: hz,
      glide: Math.min(0.042, tail * 0.12),
      saturate: true,
    });
  }
  bell(at: number, hz: number, gain: number, tail = 1.4, pan = 0) {
    this.tone(at, hz, gain, tail, { pan });
    this.tone(at, hz * 2.013, gain * 0.36, tail * 0.62, { pan });
    this.tone(at, hz * 2.762, gain * 0.19, tail * 0.33, { pan });
  }
  pluck(at: number, note: number, gain: number, lute = false, pan = -0.3) {
    const hz = midi(note) * this.vary(0.002);
    this.tone(at, hz * 1.007, gain, lute ? 0.65 : 1.55, {
      wave: lute ? 'lute' : 'harp',
      to: hz,
      glide: 0.04,
      cutoff: 3900,
      sweep: hz * 1.6,
      pan,
    });
    this.tone(at, hz * (lute ? 3.02 : 4.01), gain * (lute ? 0.18 : 0.09), 0.082, { pan, wave: 'triangle' });
  }
  sing(at: number, note: number, gain: number, duration: number, wave: 'horn' | 'bow' | 'choir' | 'flute', pan = 0) {
    const hz = midi(note);
    const lead = wave === 'flute' || wave === 'horn';
    const attack = Math.min(duration * 0.38, lead ? 0.085 : 0.42);
    const hold = duration - attack;
    const shape = {
      wave,
      attack,
      hold,
      pan,
      vibrato: lead ? 13 : 7,
      cutoff: lead ? 980 : 680,
      sweep: lead ? 3100 : 1550,
    };
    this.tone(at, hz * (lead ? 0.983 : 0.996), gain, lead ? 0.32 : 0.95, { ...shape, to: hz, glide: attack });
    if (wave === 'flute') this.tone(at, hz * 2.006, gain * 0.085, 0.2, { attack: 0.035, hold: hold * 0.45, pan });
    else this.tone(at + 0.012, hz * 1.004, gain * 0.72, lead ? 0.36 : 1, { ...shape, pan: -pan * 0.7, vibrato: 4 });
  }
  drum(at: number, hz: number, gain: number, tail: number, pan = 0) {
    // Membrane modes and a felt mallet. No looping hiss, even on a long kettledrum roll.
    this.tone(at, hz * 1.17, gain, tail, { to: hz, glide: 0.032, pan });
    this.tone(at, hz * 1.54, gain * 0.46, tail * 0.7, { to: hz * 1.5, pan });
    this.tone(at, hz * 2.42, gain * 0.31, 0.094, { attack: 0.001, wave: 'lute', pan });
  }
}

/** One bounded lookahead timer per layer; crossfading cancels scheduling before releasing voices. */
export function layer(
  ctx: BaseAudioContext,
  dest: AudioNode,
  timers: AudioTimers,
  random: RandomFn,
  onStopped?: () => void,
) {
  const output = ctx.createGain();
  output.gain.value = 0;
  output.connect(dest);
  const voices = new Voices(ctx, output, random);
  const stems: Voices[] = [];
  function stem(level: number) {
    const gain = ctx.createGain();
    gain.gain.value = level;
    gain.connect(output);
    const section = new Voices(ctx, gain, random);
    stems.push(section);
    return { voices: section, gain: gain.gain };
  }
  let timer: unknown = null;
  let fading = false;
  let waitingForBeat = false;
  let done = false;
  function release() {
    if (done) return;
    done = true;
    voices.clear();
    for (const section of stems) {
      section.clear();
      section.out.disconnect();
    }
    output.disconnect();
    onStopped?.();
  }
  function stop(immediate = false, delay = 0) {
    if (done || (fading && !immediate && (!waitingForBeat || delay > 0))) return;
    if (timer !== null) timers.clearTimeout(timer);
    if (immediate || ctx.state !== 'running') return release();
    fading = true;
    waitingForBeat = delay > 0;
    if (delay > 0) output.gain.setTargetAtTime(0, ctx.currentTime + delay, 0.095);
    else rampParam(ctx, output.gain, 0, 1.35);
    timer = timers.setTimeout(release, 2050 + Math.max(0, delay) * 1000);
  }
  function schedule(fn: () => void, seconds: number) {
    timer = timers.setTimeout(() => {
      timer = null;
      if (ctx.state === 'closed') return release();
      if (!canSchedule(ctx)) return schedule(fn, 0.5);
      try {
        fn();
      } catch {
        release();
      }
    }, seconds * 1000);
  }
  return { voices, output, stop, schedule, stem };
}
export type Layer = ReturnType<typeof layer>;
