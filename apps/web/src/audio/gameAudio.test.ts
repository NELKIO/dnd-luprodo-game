import type { GameEvent, RollBreakdown, RollKind, RollOutcome } from '@luprodo/rules';
import type { UiSettings } from '@luprodo/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AudioTimers,
  attachUnlock,
  GameAudio,
  isSfxKind,
  SFX_KINDS,
  soundForAction,
  soundsForEvents,
  volumesFromSettings,
} from './index';
import { playSynthSfx, startAmbient } from './synth';

// ───────────────────────────── фабрики событий ─────────────────────────────

let seq = 0;
const ev = (body: Record<string, unknown>): GameEvent => ({ seq: ++seq, ...body }) as GameEvent;

function roll(kind: RollKind, outcome: RollOutcome): GameEvent {
  const r: RollBreakdown = {
    id: `r${seq}`,
    kind,
    who: 'kairen',
    mode: 'normal',
    d20: [12],
    kept: 12,
    mods: [],
    total: 15,
    outcome,
  };
  return { seq: ++seq, t: 'roll', roll: r };
}
const damage = (amount: number, crit = false): GameEvent => ({
  seq: ++seq,
  t: 'damage',
  target: 'goblin',
  amount,
  type: 'slashing',
  crit,
  parts: [],
});
const declared = (action: string, slotLevel?: number): GameEvent => ({
  seq: ++seq,
  t: 'actionDeclared',
  actor: 'kairen',
  action,
  targets: { entities: ['goblin'] },
  ...(slotLevel === undefined ? {} : { slotLevel }),
});
const moved = (kind: 'walk' | 'teleport' = 'walk'): GameEvent => ({
  seq: ++seq,
  t: 'moved',
  actor: 'kairen',
  path: [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  ],
  kind,
  cost: 1,
});

// ───────────────────────────── мок WebAudio ─────────────────────────────

class FakeParam {
  value: number;
  max = 0;
  calls: string[] = [];
  constructor(v = 0) {
    this.value = v;
  }
  setValueAtTime(v: number) {
    this.calls.push('set');
    this.value = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number) {
    this.calls.push('exp');
    this.value = v;
    this.max = Math.max(this.max, v);
    return this;
  }
  linearRampToValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  setTargetAtTime(v: number) {
    this.calls.push('target');
    this.value = v;
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  connections = 0;
  disconnected = false;
  connect(dest: unknown) {
    this.connections++;
    return dest;
  }
  disconnect() {
    this.disconnected = true;
  }
}

class FakeSource extends FakeNode {
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  constructor(private readonly ctx: FakeAudioContext) {
    super();
  }
  start() {
    if (this.started) throw new Error('InvalidStateError');
    this.started = true;
    this.ctx.started++;
  }
  stop() {
    if (!this.started) throw new Error('InvalidStateError');
    this.stopped = true;
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = 'suspended';
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  started = 0;
  sources: FakeSource[] = [];
  gains: { gain: FakeParam }[] = [];
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  resume() {
    this.resumeCalls++;
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.suspendCalls++;
    this.state = 'suspended';
    return Promise.resolve();
  }
  close() {
    this.closeCalls++;
    this.state = 'closed';
    return Promise.resolve();
  }
  createGain() {
    const g = Object.assign(new FakeNode(), { gain: new FakeParam(1) });
    this.gains.push(g);
    return g;
  }
  createOscillator() {
    const o = Object.assign(new FakeSource(this), {
      type: 'sine',
      frequency: new FakeParam(440),
      detune: new FakeParam(),
    });
    this.sources.push(o);
    return o;
  }
  createBufferSource() {
    const s = Object.assign(new FakeSource(this), { buffer: null as unknown, loop: false });
    this.sources.push(s);
    return s;
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), { type: 'lowpass', frequency: new FakeParam(350), Q: new FakeParam(1) });
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode(), {
      threshold: new FakeParam(),
      knee: new FakeParam(),
      ratio: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam(),
    });
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
}

const asCtx = (c: FakeAudioContext): AudioContext => c as unknown as AudioContext;

function manualTimers() {
  let id = 0;
  const pending = new Map<number, { fn: () => void; ms: number }>();
  const timers: AudioTimers = {
    setTimeout(fn, ms) {
      pending.set(++id, { fn, ms });
      return id;
    },
    clearTimeout(t) {
      pending.delete(t as number);
    },
  };
  return {
    timers,
    pending,
    /** Выполнить все таймеры с задержкой ≤ `maxMs` (один проход). */
    flush(maxMs = Number.POSITIVE_INFINITY) {
      for (const [k, t] of [...pending]) {
        if (t.ms > maxMs) continue;
        pending.delete(k);
        t.fn();
      }
    },
  };
}

function makeAudio(opts: ConstructorParameters<typeof GameAudio>[0] = {}) {
  const t = manualTimers();
  let ctx: FakeAudioContext | null = null;
  const audio = new GameAudio({
    createContext: () => {
      ctx = new FakeAudioContext();
      return asCtx(ctx);
    },
    timers: t.timers,
    random: () => 0.5,
    ...opts,
  });
  return { audio, t, ctx: () => ctx as FakeAudioContext | null };
}

afterEach(() => {
  FakeAudioContext.instances = [];
  vi.unstubAllGlobals();
});

// ───────────────────────────── тесты ─────────────────────────────

describe('soundsForEvents', () => {
  it('maps core events to sounds in event order', () => {
    expect(soundsForEvents([declared('meleeAttack'), roll('attack', 'success'), damage(7)])).toEqual(['swing', 'hit']);
    expect(soundsForEvents([declared('meleeAttack'), roll('attack', 'critSuccess'), damage(14, true)])).toEqual([
      'swing',
      'crit',
    ]);
    expect(soundsForEvents([declared('rangedAttack'), roll('attack', 'failure')])).toEqual(['swing', 'miss']);
    expect(soundsForEvents([ev({ t: 'healed', target: 'pim', amount: 5 })])).toEqual(['heal']);
    expect(soundsForEvents([ev({ t: 'healed', target: 'pim', amount: 0 })])).toEqual([]);
    expect(soundsForEvents([damage(0)])).toEqual([]);
    expect(soundsForEvents([roll('check', 'success')])).toEqual(['diceRoll', 'checkSuccess']);
    expect(soundsForEvents([roll('save', 'critFailure')])).toEqual(['diceRoll', 'checkFail']);
    expect(soundsForEvents([roll('initiative', 'success')])).toEqual(['diceRoll']);
    expect(soundsForEvents([ev({ t: 'combatStarted', order: [] })])).toEqual(['combatStart']);
    expect(soundsForEvents([ev({ t: 'combatEnded', result: 'victory' })])).toEqual(['victory']);
    expect(soundsForEvents([ev({ t: 'combatEnded', result: 'defeat' })])).toEqual(['defeat']);
    expect(soundsForEvents([moved()])).toEqual(['step']);
    expect(soundsForEvents([moved('teleport')])).toEqual(['spellArcane']);
    expect(soundsForEvents([ev({ t: 'reactionUsed', who: 'ilvera', reaction: 'shield' })])).toEqual(['shield']);
    expect(soundsForEvents([ev({ t: 'reactionUsed', who: 'tamir', reaction: 'opportunityAttack' })])).toEqual([
      'swing',
    ]);
    expect(soundsForEvents([ev({ t: 'turnStarted', actor: 'kairen' }), ev({ t: 'xp', amount: 5, total: 5 })])).toEqual(
      [],
    );
  });

  it('picks spell flavours by action id', () => {
    expect(soundForAction('fireBolt')).toBe('spellFire');
    expect(soundForAction('burningHands', 1)).toBe('spellFire');
    expect(soundForAction('rayOfFrost')).toBe('spellIce');
    expect(soundForAction('magicMissile', 1)).toBe('spellArcane');
    expect(soundForAction('spiritualWeapon', 2)).toBe('spellArcane');
    expect(soundForAction('cureWounds', 1)).toBeNull(); // озвучит `healed`
    expect(soundForAction('shield')).toBe('shield');
    expect(soundForAction('multiattack')).toBe('swing');
    expect(soundForAction('dash')).toBeNull();
  });

  it('accepts brief/legacy event names (attack, checkRolled, reactionApplied)', () => {
    expect(soundsForEvents([ev({ t: 'attack', hit: false })])).toEqual(['swing', 'miss']);
    expect(soundsForEvents([ev({ t: 'checkRolled', success: true })])).toEqual(['diceRoll', 'checkSuccess']);
    expect(soundsForEvents([ev({ t: 'reactionApplied', reaction: 'parry' })])).toEqual(['shield']);
  });

  it('limits spam per batch and keeps the most important sounds', () => {
    const walk = Array.from({ length: 10 }, () => moved());
    expect(soundsForEvents(walk)).toEqual(['step']);
    const hits = Array.from({ length: 8 }, () => damage(3));
    expect(soundsForEvents(hits)).toEqual(['hit', 'hit']);
    const aoe = [
      declared('burningHands', 1),
      roll('save', 'failure'),
      roll('save', 'success'),
      roll('save', 'failure'),
      damage(6),
      damage(6),
      damage(6),
      damage(12, true),
      ev({ t: 'combatEnded', result: 'victory' }),
    ];
    const out = soundsForEvents(aoe);
    expect(out.length).toBeLessThanOrEqual(6);
    expect(out).toContain('victory');
    expect(out).toContain('crit');
    expect(out.indexOf('crit')).toBeLessThan(out.indexOf('victory'));
    expect(soundsForEvents(aoe, { maxTotal: 2 })).toEqual(['crit', 'victory']);
  });
});

describe('volumes', () => {
  it('maps UiSettings and clamps values', () => {
    const settings: Pick<UiSettings, 'volume'> = { volume: { master: 0.8, music: 0.6, sfx: 0.8 } };
    expect(volumesFromSettings(settings)).toEqual({ master: 0.8, sfx: 0.8, music: 0.6, muted: false });
    expect(volumesFromSettings({ volume: { master: 2, sfx: -1, music: Number.NaN } }, true)).toEqual({
      master: 1,
      sfx: 0,
      music: 0,
      muted: true,
    });
    const audio = new GameAudio({ createContext: () => null });
    audio.setVolumes({ master: 1.5, sfx: 0.25 });
    expect(audio.getVolumes()).toEqual({ master: 1, sfx: 0.25, music: 0.6, muted: false });
  });
});

describe('GameAudio without WebAudio', () => {
  it('is a silent no-op in Node (no AudioContext global)', async () => {
    const audio = new GameAudio();
    expect(audio.state).toBe('idle');
    expect(audio.playSfx('hit')).toBe(false);
    expect(audio.onEvents([damage(5)])).toEqual([]);
    audio.setAtmosphere('sakura');
    audio.setVolumes({ muted: true });
    await expect(audio.unlock()).resolves.toBe(false);
    expect(audio.state).toBe('unavailable');
    expect(audio.playSfx('crit')).toBe(false);
    expect(() => audio.dispose()).not.toThrow();
    expect(audio.state).toBe('closed');
  });

  it('survives a throwing AudioContext constructor', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('NotAllowedError');
        }
      },
    );
    const audio = new GameAudio();
    await expect(audio.unlock()).resolves.toBe(false);
    expect(audio.state).toBe('unavailable');
  });

  it('attachUnlock is a no-op without a target', () => {
    expect(() => attachUnlock(new GameAudio(), undefined)()).not.toThrow();
  });
});

describe('GameAudio with a mocked AudioContext', () => {
  it('creates the context lazily on unlock and resumes it', async () => {
    const { audio, ctx } = makeAudio();
    expect(ctx()).toBeNull();
    expect(audio.playSfx('uiClick')).toBe(false); // до жеста — тишина
    await expect(audio.unlock()).resolves.toBe(true);
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(ctx()?.resumeCalls).toBe(1);
    expect(audio.state).toBe('running');
    await audio.unlock();
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it('plays SFX and event batches, with a repeat guard', async () => {
    const { audio, ctx } = makeAudio();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    expect(audio.playSfx('hit')).toBe(true);
    const after = c.started;
    expect(after).toBeGreaterThan(0);
    expect(audio.playSfx('hit')).toBe(false); // тот же звук в тот же момент
    c.currentTime = 1;
    expect(audio.onEvents([declared('meleeAttack'), roll('attack', 'critSuccess'), damage(12, true)])).toEqual([
      'swing',
      'crit',
    ]);
    expect(c.started).toBeGreaterThan(after);
  });

  it('every SFX recipe schedules nodes without throwing', () => {
    const c = new FakeAudioContext();
    c.state = 'running';
    const out = c.createGain();
    for (const kind of SFX_KINDS) {
      const before = c.started;
      expect(() => playSynthSfx(asCtx(c), out as unknown as AudioNode, kind, 0, () => 0.3)).not.toThrow();
      expect(c.started, kind).toBeGreaterThan(before);
    }
    expect(isSfxKind('crit')).toBe(true);
    expect(isSfxKind('nope')).toBe(false);
    // Голоса ограничены по пику (без клиппинга до компрессора), огибающие экспоненциальные.
    const envelopes = c.gains.filter((g) => g.gain.calls.includes('exp'));
    expect(envelopes.length).toBeGreaterThan(SFX_KINDS.length);
    expect(Math.max(...envelopes.map((g) => g.gain.max))).toBeLessThanOrEqual(0.45);
  });

  it('respects mute and volume: no SFX, ambient stopped, context suspended', async () => {
    const { audio, ctx, t } = makeAudio({ atmosphere: 'sakura' });
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    expect(audio.activeAtmosphere).toBe('sakura');

    audio.setVolumes({ muted: true });
    expect(audio.playSfx('hit')).toBe(false);
    expect(audio.activeAtmosphere).toBeNull();
    t.flush(1000); // таймер усыпления
    expect(c.suspendCalls).toBe(1);
    expect(c.state).toBe('suspended');

    audio.setVolumes({ muted: false });
    await Promise.resolve();
    expect(c.state).toBe('running');
    expect(audio.activeAtmosphere).toBe('sakura');

    audio.setVolumes({ sfx: 0 });
    expect(audio.playSfx('heal')).toBe(false);
    audio.setVolumes({ sfx: 0.5, music: 0 });
    expect(audio.activeAtmosphere).toBeNull();
    expect(audio.playSfx('heal')).toBe(true);
  });

  it('cross-fades atmospheres and frees old nodes', async () => {
    const { audio, ctx, t } = makeAudio();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    expect(audio.activeAtmosphere).toBeNull();
    audio.setAtmosphere('sakura');
    expect(audio.activeAtmosphere).toBe('sakura');
    const sakuraSources = c.sources.filter((s) => s.started);
    audio.setAtmosphere('twilight');
    expect(audio.activeAtmosphere).toBe('twilight');
    // Старая атмосфера ещё затухает — остановится по таймеру.
    expect(sakuraSources.every((s) => !s.stopped)).toBe(true);
    t.flush(3000);
    expect(sakuraSources.every((s) => s.stopped && s.disconnected)).toBe(true);
    audio.setAtmosphere('twilight'); // повтор — без перезапуска
    expect(audio.activeAtmosphere).toBe('twilight');
  });

  it('ambient chimes are scheduled by timers and stop cleanly', () => {
    const c = new FakeAudioContext();
    const t = manualTimers();
    const dest = c.createGain();
    const h = startAmbient(asCtx(c), dest as unknown as AudioNode, 'sakura', t.timers, () => 0.5);
    expect(t.pending.size).toBe(1);
    const before = c.started;
    t.flush(); // колокольчик
    expect(c.started).toBeGreaterThan(before);
    expect(t.pending.size).toBe(1); // следующий запланирован
    h.stop(true);
    expect(t.pending.size).toBe(0);
  });

  it('dispose closes the context, stops oscillators and timers', async () => {
    const { audio, ctx, t } = makeAudio({ atmosphere: 'twilight' });
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    expect(t.pending.size).toBeGreaterThan(0);
    audio.dispose();
    expect(c.closeCalls).toBe(1);
    expect(t.pending.size).toBe(0);
    expect(c.sources.filter((s) => s.started && s.onended === null).every((s) => s.stopped)).toBe(true);
    expect(audio.state).toBe('closed');
    expect(audio.playSfx('hit')).toBe(false);
    await expect(audio.unlock()).resolves.toBe(false);
    expect(() => audio.dispose()).not.toThrow();
    expect(c.closeCalls).toBe(1);
  });

  it('attachUnlock unlocks on the first gesture and detaches', async () => {
    const { audio } = makeAudio();
    const target = new EventTarget();
    const detach = attachUnlock(audio, target);
    target.dispatchEvent(new Event('keydown'));
    await vi.waitFor(() => expect(audio.state).toBe('running'));
    target.dispatchEvent(new Event('pointerdown'));
    expect(FakeAudioContext.instances).toHaveLength(1);
    detach();
  });
});
