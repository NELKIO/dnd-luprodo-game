import type { DamageType, GameEvent, GameState, RollBreakdown, RollKind, RollOutcome } from '@luprodo/rules';
import type { UiSettings } from '@luprodo/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameSession } from '../session';
import { acousticSpace, startAmbient } from './ambience';
import {
  AUDIO_SETTINGS_KEY,
  attachUiSounds,
  controlSound,
  createAppAudio,
  gameTheme,
  saveAudioSettings,
} from './appAudio';
import { playSynthSfx } from './effects';
import {
  type AudioTimers,
  attachUnlock,
  bindSessionAudio,
  GameAudio,
  gameScore,
  isSfxKind,
  SFX_KINDS,
  setAudioSettings,
  soundForAction,
  soundsForEvents,
  volumesFromSettings,
} from './index';
import { MUSIC_THEMES, startMusic } from './music';
import { createSynthBus } from './reverb';
import { rampParam, Voices } from './synth';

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
const damage = (amount: number, crit = false, type: DamageType = 'slashing'): GameEvent => ({
  seq: ++seq,
  t: 'damage',
  target: 'goblin',
  amount,
  type,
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
  sets: [number, number][] = [];
  ramps: [number, number][] = [];
  targets: [number, number, number][] = [];
  constructor(v = 0) {
    this.value = v;
  }
  setValueAtTime(v: number, at: number) {
    this.sets.push([v, at]);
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
  linearRampToValueAtTime(v: number, at: number) {
    this.ramps.push([v, at]);
    this.max = Math.max(this.max, v);
    this.value = v;
    return this;
  }
  setTargetAtTime(v: number, at: number, tau: number) {
    this.targets.push([v, at, tau]);
    this.calls.push('target');
    this.value = v;
    return this;
  }
  cancelScheduledValues(at: number) {
    this.targets = this.targets.filter(([, time]) => time < at);
    return this;
  }
}

class FakeNode {
  outputs: unknown[] = [];
  disconnected = false;
  constructor(ctx?: FakeAudioContext) {
    ctx?.nodes.push(this);
  }
  connect(dest: unknown) {
    this.outputs.push(dest);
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
    super(ctx);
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
  nodes: FakeNode[] = [];
  gains: (FakeNode & { gain: FakeParam })[] = [];
  filters: (FakeNode & { frequency: FakeParam; type: string })[] = [];
  pitches: FakeParam[] = [];
  shapers: (FakeNode & { curve: Float32Array | null })[] = [];
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  onstatechange: ((ev: Event) => void) | null = null;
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
    const g = Object.assign(new FakeNode(this), { gain: new FakeParam(1) });
    this.gains.push(g);
    return g;
  }
  createOscillator() {
    const o = Object.assign(new FakeSource(this), {
      type: 'sine',
      frequency: new FakeParam(440),
      detune: new FakeParam(),
      setPeriodicWave: vi.fn(),
    });
    this.pitches.push(o.frequency);
    this.sources.push(o);
    return o;
  }
  createBufferSource() {
    const s = Object.assign(new FakeSource(this), { buffer: null as unknown, loop: false });
    this.sources.push(s);
    return s;
  }
  createBiquadFilter() {
    const filter = Object.assign(new FakeNode(this), {
      type: 'lowpass',
      frequency: new FakeParam(350),
      Q: new FakeParam(1),
      gain: new FakeParam(),
    });
    this.filters.push(filter);
    return filter;
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode(this), {
      threshold: new FakeParam(),
      knee: new FakeParam(),
      ratio: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam(),
    });
  }
  createPeriodicWave() {
    return {};
  }
  createStereoPanner() {
    return Object.assign(new FakeNode(this), { pan: new FakeParam() });
  }
  createConvolver() {
    return Object.assign(new FakeNode(this), { buffer: null });
  }
  createWaveShaper() {
    const shaper = Object.assign(new FakeNode(this), { curve: null });
    this.shapers.push(shaper);
    return shaper;
  }
  createBuffer(channels: number, length: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (i: number) => data[i] };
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
    expect(soundsForEvents([declared('meleeAttack'), roll('attack', 'success'), damage(7)])).toEqual([
      'swordSlash',
      'hit',
    ]);
    expect(soundsForEvents([declared('meleeAttack'), roll('attack', 'critSuccess'), damage(14, true)])).toEqual([
      'swordSlash',
      'crit',
    ]);
    expect(soundsForEvents([declared('rangedAttack'), roll('attack', 'failure')])).toEqual(['bowShot', 'miss']);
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
    expect(soundsForEvents([ev({ t: 'reactionUsed', who: 'ilvera', reaction: 'shield' })])).toEqual(['spellCounter']);
    expect(soundsForEvents([ev({ t: 'reactionUsed', who: 'tamir', reaction: 'opportunityAttack' })])).toEqual([
      'swordSlash',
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
    expect(soundForAction('spiritualWeapon', 2)).toBe('spiritualWeapon');
    expect(soundForAction('shadowDash')).toBe('spellVoid');
    expect(soundForAction('destructiveWave')).toBe('spellQuake');
    expect(soundForAction('regenerate')).toBe('spellRadiant');
    expect(
      soundsForEvents([
        ev({ t: 'actionDeclared', action: 'heal', slotLevel: 6 }),
        ev({ t: 'healed', target: 'pim', amount: 70 }),
      ]),
    ).toEqual(['heal']);
    expect(soundForAction('cureWounds', 1)).toBeNull(); // озвучит `healed`
    expect(soundForAction('shield')).toBe('spellCounter');
    expect(soundForAction('multiattack')).toBe('swordSlash');
    expect(soundForAction('dash')).toBe('step');
  });

  it('uses the element of each burst, including innate cantrips without slot levels', () => {
    for (const [variant, kind] of Object.entries({
      fire: 'spellFire',
      cold: 'spellIce',
      acid: 'spellAcid',
      poison: 'spellAcid',
      psychic: 'spellMind',
      lightning: 'spellLightning',
      thunder: 'spellLightning',
    })) {
      expect(soundsForEvents([ev({ t: 'actionDeclared', action: 'sorcerousBurst', variant })])).toEqual([kind]);
    }
  });

  it('chimes only for local decisions and keeps the prompt audible in a crowded packet', () => {
    const state = {
      entities: { hero: { controller: 'me' }, rival: { controller: 'them' }, npc: { controller: 'ai' } },
    } as unknown as GameState;
    const prompt = (who: string) => ev({ t: 'reactionPrompt', prompt: { who } });
    const opts = { state, localPlayerId: 'me' };
    expect(soundsForEvents([prompt('rival'), prompt('npc')], opts)).toEqual([]);
    expect(soundsForEvents([prompt('hero'), prompt('hero')], opts)).toEqual(['reaction']);
    expect(soundsForEvents([damage(3), prompt('hero')], { ...opts, maxTotal: 1 })).toEqual(['reaction']);
  });

  it('groups area feedback and distinguishes focus loss from a failed save or recast', () => {
    const area = ['tempHp', 'spawned', 'despawned', 'fieldWarning', 'fieldCancelled'];
    expect(soundsForEvents(area.flatMap((t) => [ev({ t, amount: 3 }), ev({ t, amount: 3 })]))).toEqual([
      'shield',
      'teleport',
      'conceal',
      'status',
      'spellCounter',
    ]);
    expect(soundsForEvents([ev({ t: 'tempHp', amount: 0 })])).toEqual([]);
    const start = ev({ t: 'concentration', op: 'start', who: 'kairen' });
    const end = ev({ t: 'concentration', op: 'end', who: 'kairen' });
    expect(soundsForEvents([start])).toEqual(['focusHeld']);
    expect(soundsForEvents([end])).toEqual(['focusBroken']);
    expect(soundsForEvents([end, start])).toEqual(['focusHeld']);
    expect(soundsForEvents([roll('concentration', 'failure'), end])).toEqual(['focusBroken']);
  });

  it('rejects non-contract legacy event names', () => {
    expect(soundsForEvents([ev({ t: 'attack', hit: false })])).toEqual([]);
    expect(soundsForEvents([ev({ t: 'checkRolled', success: true })])).toEqual([]);
    expect(soundsForEvents([ev({ t: 'reactionApplied', reaction: 'parry' })])).toEqual([]);
  });

  it('maps prop, levelUp, life, and standalone crit attack rolls', () => {
    expect(soundsForEvents([ev({ t: 'prop', prop: 'barrel', change: { destroyed: true }, fx: 'explode' })])).toEqual([
      'barrelExplode',
    ]);
    expect(soundsForEvents([ev({ t: 'prop', prop: 'crate', change: { destroyed: true }, fx: 'break' })])).toEqual([
      'hit',
    ]);
    expect(soundsForEvents([ev({ t: 'prop', prop: 'door', change: { open: true }, fx: 'open' })])).toEqual([
      'doorOpen',
    ]);
    expect(soundsForEvents([ev({ t: 'prop', prop: 'chest', change: { locked: false }, fx: 'unlock' })])).toEqual([
      'chestOpen',
    ]);
    expect(soundsForEvents([ev({ t: 'prop', prop: 'lever', change: { active: true } })])).toEqual([]);

    expect(soundsForEvents([ev({ t: 'levelUp', who: 'kairen', level: 2, hp: 8 })])).toEqual(['levelUp']);
    expect(soundsForEvents([ev({ t: 'levelUpAvailable', who: 'kairen', level: 2 })])).toEqual(['checkSuccess']);

    expect(soundsForEvents([ev({ t: 'life', who: 'kairen', state: 'downed' })])).toEqual(['death']);
    expect(soundsForEvents([ev({ t: 'life', who: 'kairen', state: 'dead' })])).toEqual(['death']);
    expect(soundsForEvents([ev({ t: 'life', who: 'kairen', state: 'alive' })])).toEqual([]);
    expect(soundsForEvents([ev({ t: 'life', who: 'kairen', state: 'stable' })])).toEqual([]);

    // Крит без последующего damage (например, крит по предмету) озвучивается из самого roll.
    expect(
      soundsForEvents([
        declared('meleeAttack'),
        roll('attack', 'critSuccess'),
        ev({ t: 'prop', prop: 'crate', change: { destroyed: true }, fx: 'break' }),
      ]),
    ).toEqual(['swordSlash', 'crit', 'hit']);
    expect(soundsForEvents([roll('attack', 'critSuccess')])).toEqual(['crit']);
    // При наличии damage дубля crit нет (даже если урон 0 / иммунитет).
    expect(soundsForEvents([declared('meleeAttack'), roll('attack', 'critSuccess'), damage(0)])).toEqual([
      'swordSlash',
    ]);
    // Две атаки в одном пакете: первый крит без damage, вторая атака с damage.
    expect(
      soundsForEvents([
        roll('attack', 'critSuccess'),
        ev({ t: 'prop', prop: 'crate', change: { destroyed: true }, fx: 'break' }),
        roll('attack', 'success'),
        damage(5),
      ]),
    ).toEqual(['crit', 'hit', 'hit']);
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

  it('distinguishes damage mitigation, focus, stealth and final roll outcomes', () => {
    const hit = damage(4);
    for (const resisted of ['resist', 'immune', 'vulnerable'])
      expect(soundsForEvents([{ ...hit, resisted } as GameEvent])).toEqual([resisted]);
    expect(soundsForEvents([damage(0, true)])).toEqual(['crit']);
    expect(soundsForEvents([roll('concentration', 'success'), roll('concentration', 'failure')])).toEqual([
      'focusHeld',
      'focusBroken',
    ]);
    expect(
      soundsForEvents([ev({ t: 'statusApplied', statusId: 'hidden' }), ev({ t: 'statusRemoved', statusId: 'hidden' })]),
    ).toEqual(['conceal', 'reveal']);
    const before = roll('attack', 'failure');
    expect.assert(before.t === 'roll');
    const after = ev({ t: 'roll', roll: { ...before.roll, outcome: 'critSuccess' } });
    expect(soundsForEvents([before, after, damage(9, true)])).toEqual(['crit']);
    expect(
      soundsForEvents([hit, roll('save', 'failure'), ev({ t: 'life', who: 'target', state: 'dead' })], { maxTotal: 1 }),
    ).toEqual(['death']);
  });

  it('voices epic attacks and eighth-level spells without falling back to silence or plain arcane', () => {
    for (const id of 'seraphGreatsword seraphFlurry seraphLongbow searingBurst epicTeleport lichTouch lichBolt disruptLife balorLongsword balorWhip balorCombo eclipseGreatsword eclipseFlurry eclipseWave powerWordStun antimagicField holyAura mindBlank dominateMonster sunburst befuddlement maze incendiaryCloud earthquake maddeningDarkness horridWilting'.split(
      ' ',
    )) {
      expect([null, 'spellArcane'], id).not.toContain(soundForAction(id));
    }
    expect(soundForAction('glacialAxeCombo')).toBe('spellIce');
    expect(soundForAction('spiritBreath')).toBe('spellFire');
    expect(soundForAction('interposingHand')).toBe('shield');
    expect(
      soundsForEvents([
        ev({ t: 'statusApplied', statusId: 'psychicVeil' }),
        ev({ t: 'statusRemoved', statusId: 'misled' }),
      ]),
    ).toEqual(['conceal', 'reveal']);
    expect(soundForAction('inflictWounds')).toBe('spellNecrotic');
    expect(soundForAction('cureWounds')).toBeNull();
    expect(soundsForEvents([ev({ t: 'actionDeclared', action: 'divineSpark', variant: 'heal' })])).toEqual([]);
  });

  it('splits events between start and impact phases and plays distinct deflection on immune damage', () => {
    const batch: GameEvent[] = [
      declared('fireBolt'),
      moved(),
      roll('attack', 'failure'),
      ev({ t: 'damage', target: 'goblin', amount: 0, type: 'fire', resisted: 'immune', crit: false, parts: [] }),
      ev({ t: 'healed', target: 'kairen', amount: 6 }),
      ev({ t: 'combatEnded', result: 'victory' }),
    ];
    expect(soundsForEvents(batch, { phase: 'start' })).toEqual(['spellFire', 'step']);
    expect(soundsForEvents(batch, { phase: 'impact' })).toEqual(['miss', 'immune', 'heal', 'victory']);
  });
});

describe('orchestration and foley', () => {
  it.each([
    ['spellRadiant', 'lesserRestoration greaterRestoration wrathfulSmite staggeringSmite'],
    ['spellNecrotic', 'powerWordKill vampireCombo undeadTouch vampiricDrain'],
    ['spellMind', 'minorIllusion frightfulPresence'],
    ['spellNature', 'elementalism'],
    ['spellFire', 'tinkerSpark sorcerousBurst'],
    ['bluntImpact', 'constructSlam boneFist dwarfHammer minotaurGore titanHurl titanImpact'],
    ['swordSlash', 'feyBlade manticoreSpike whip tail'],
    ['miss', 'dodge'],
    ['step', 'dash cunningDash beastBonusDash disengage cunningDisengage beastBonusDisengage standUp'],
    ['buff', 'help helpRevive fastHandsHelp rageOfTheGods rally inspiringSong vowOfEnmity'],
    ['potionDrink', 'eatBerry'],
    ['parry', 'escapeRestraint'],
    ['reveal', 'search study'],
    ['equip', 'utilize'],
    ['swordSlash', 'meleeAttack offhandAttack rapier'],
    ['heavyCleave', 'greatsword greataxe warhammer'],
    ['bluntImpact', 'club quarterstaff mace unarmedStrike'],
    ['bowShot', 'rangedAttack longbow shortbow multiattackRanged'],
    ['crossbowShot', 'lightCrossbow handCrossbow heavyCrossbow'],
    ['throwItem', 'throw throwItem'],
    ['beastBite', 'wolf direWolf beastBite direBite direWolfBite'],
    ['spellLightning', 'lightningBolt callLightning callLightningBolt thunderwave shatter'],
    ['spellRadiant', 'sacredFlame guidingBolt divineSmite spiritGuardians wordOfRadiance turnUndead bless'],
    ['spellNecrotic', 'tollTheDead chillTouch hungerOfHadar hex'],
    ['spellCounter', 'counterspell shield'],
    ['spellNature', 'entangle hailOfThorns shillelagh moveMoonbeam moonbeam'],
    ['spellArcane', 'magicMissile eldritchBlast chromaticOrb mistyStep'],
    ['wildShape', 'wildShape revertWildShape'],
    ['spiritualWeapon', 'spiritualWeapon spiritualWeaponStrike'],
    ['buff', 'rage actionSurge secondWind haste bardicInspiration'],
    ['potionDrink', 'drinkPotion'],
    ['potionThrow', 'throwPotion'],
    ['parry', 'parry'],
    ['jump', 'jump'],
  ])('selects %s by action', (kind, actions) => {
    for (const id of actions.split(' ')) expect(soundForAction(id), id).toBe(kind);
  });
  it('resolves equipment instances, local turns, inventory, jumps and conversation', () => {
    const state = {
      entities: { kairen: { controller: 'me', templateId: 'human', equipment: { mainHand: 'a', ranged: 'b' } } },
      items: { a: { defId: 'greatsword' }, b: { defId: 'heavyCrossbow' } },
    } as unknown as GameState;
    const turn = ev({ t: 'turnStarted', actor: 'kairen' });
    expect(
      soundsForEvents([declared('meleeAttack'), declared('rangedAttack'), turn], { state, localPlayerId: 'me' }),
    ).toEqual(['heavyCleave', 'crossbowShot', 'turnStart']);
    expect(soundsForEvents([turn], { state, localPlayerId: 'them' })).toEqual([]);
    expect(
      soundsForEvents([
        ev({ t: 'item', op: 'gained' }),
        ev({ t: 'item', op: 'equipped' }),
        ev({ t: 'dialogue', op: 'line' }),
        declared('jump'),
        ev({ t: 'moved', kind: 'jump' }),
      ]),
    ).toEqual(['lootPickup', 'equip', 'dialogueAdvance', 'jump']);
  });
  it('routes controls without conflating disabled, spell and tab clicks', () => {
    for (const [selector, kind] of Object.entries({
      button: 'uiClick',
      ':disabled': 'uiError',
      '.lp-slot': 'uiSpellSelect',
      '.lp-tab': 'uiTab',
    })) {
      expect(controlSound({ matches: (s: string) => s.split(',').includes(selector) } as Element)).toBe(kind);
    }
  });
  it('debounces the SFX preview, cancels it on detach and sounds disabled controls once per activation', () => {
    vi.useFakeTimers();
    class Control extends EventTarget {
      selector = '[data-sfx-preview]';
      isConnected = true;
      matches(selector: string) {
        return selector.split(',').includes(this.selector);
      }
      closest(selector: string) {
        return this.matches(selector) ? this : null;
      }
      getAttribute() {
        return null;
      }
    }
    vi.stubGlobal('Element', Control);
    const control = new Control();
    const { audio } = makeAudio();
    const play = vi.spyOn(audio, 'playSfx');
    const detach = attachUiSounds(control as unknown as Document, audio);
    try {
      control.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(75);
      control.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(75);
      expect(play).not.toHaveBeenCalled();
      vi.advanceTimersByTime(75);
      expect(play).toHaveBeenCalledWith('uiClick');
      for (const selector of ['[aria-disabled="true"]', '.is-disabled']) {
        control.selector = selector;
        control.dispatchEvent(new Event('pointerdown'));
        control.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
        control.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
      }
      control.selector = '[data-hub-volume="sfx"]';
      control.dispatchEvent(new Event('input'));
      detach();
      vi.runAllTimers();
      expect(play.mock.calls.flat()).toEqual(['uiClick', 'uiError', 'uiError', 'uiError', 'uiError']);
    } finally {
      detach();
      audio.dispose();
      vi.useRealTimers();
    }
  });
  it('uses the combat roster, actual CR, remaining party HP and local outcome', () => {
    const foe = { templateId: 'goblin', life: { state: 'alive' }, faction: 'hostile' };
    const hero = { hp: { current: 10, max: 10 }, faction: 'party' };
    const state = {
      mode: 'combat',
      combat: { order: [{ entityId: 'hero' }, { entityId: 'foe' }] },
      entities: { hero, foe },
    } as unknown as GameState;
    const theme = () => gameTheme(state, () => 0);
    expect(theme()).toBe('combat');
    expect(gameTheme(state, () => 4)).toBe('combat-boss');
    hero.hp.current = 2;
    expect(theme()).toBe('combat-boss');
    hero.hp.current = 9;
    for (const name of ['caravanCaptain', 'usurperKing', 'eclipseArchmage', 'rivalCaptain']) {
      foe.templateId = name;
      expect(theme()).toBe('combat-boss');
    }
    delete state.combat;
    state.mode = 'exploration';
    expect(theme()).toBe('exploration');
    state.mode = 'ended';
    expect(gameTheme(state, () => 0, 'defeat')).toBe('defeat');
  });
  it('follows real session checkpoints and waits for presentation impact before a campaign fanfare', async () => {
    const { session } = createGameSession({ cp: 'start', autoAi: false });
    const { audio } = makeAudio();
    const detach = bindSessionAudio(audio, session, 'sakura');
    try {
      await audio.unlock();
      expect(audio.activeMusic).toBe('exploration');
      session.debug.jump('combat');
      expect(audio.activeMusic).toBe('combat');
      session.debug.jump('start');
      session.presentation.attach({ present: async () => {} });
      const finish = [ev({ t: 'combatEnded', result: 'victory' })];
      session.presentation.enqueue(finish);
      expect(audio.activeMusic).toBe('exploration');
      session.presentation.notifyImpact(finish);
      expect(audio.activeMusic).toBe('victory');
      await session.presentation.idle();
      expect(audio.activeMusic).toBe('victory');
      session.debug.jump('combat');
      expect(audio.activeMusic).toBe('combat');
      session.debug.jump('end');
      expect(audio.activeMusic).toBe('victory');
      detach();
      session.debug.jump('start');
      expect(audio.activeMusic).toBe('victory');
    } finally {
      detach();
      session.dispose?.();
      audio.dispose();
    }
  });
  it('differentiates arena acoustics', () => {
    expect(
      [
        'trialCourtyard',
        'provincialRoad',
        'caravanAmbush',
        'throneHall',
        'academyHall',
        'astralBridge',
        'tournamentBridge',
      ].map(acousticSpace),
    ).toEqual(['garden', 'garden', 'garden', 'hall', 'hall', 'sky', 'sky']);
  });
  it('starts every theme lazily, crossfades, respects music zero, and releases every scheduled voice', async () => {
    const { audio, ctx, t } = makeAudio();
    audio.setScene('hub-sakura', 'sakura');
    expect(audio.activeMusic).toBeNull();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    for (const theme of MUSIC_THEMES) {
      const before = c.started;
      audio.setScene(
        theme,
        theme === 'hub-sakura' ? 'sakura' : 'twilight',
        theme === 'combat' ? 'academyHall' : 'astralBridge',
      );
      expect(audio.activeMusic).toBe(theme);
      expect(c.started).toBeGreaterThan(before);
      const after = c.started;
      audio.setMusic(theme);
      expect(c.started).toBe(after);
      c.currentTime += 0.7;
    }
    audio.setMusic('exploration');
    audio.setVolumes({ music: 0 });
    expect(audio.activeMusic).toBeNull();
    expect(audio.playSfx('uiClick')).toBe(true);
    audio.setVolumes({ sfx: 0 });
    t.flush(500);
    expect(audio.state).toBe('suspended');
    audio.setVolumes({ music: 1 });
    await Promise.resolve();
    expect(audio.activeMusic).toBe('exploration');
    audio.dispose();
    expect(c.sources.every((s) => s.disconnected && s.stopped)).toBe(true);
    expect(t.pending.size).toBe(0);
  });
  it('aligns boss entry to the next bar and skips missed bars after background throttling', () => {
    const c = new FakeAudioContext();
    c.state = 'running';
    const t = manualTimers();
    c.currentTime = 0.93;
    const handle = startMusic(
      asCtx(c),
      c.createGain() as unknown as AudioNode,
      'combat-boss',
      'sakura',
      t.timers,
      () => 0.5,
      () => {},
      0,
    );
    expect(handle.entry).toBeCloseTo((4 * 60) / 144);
    c.currentTime = 520;
    const before = c.started;
    t.flush();
    expect(c.started - before).toBeGreaterThan(8);
    expect(c.started - before).toBeLessThan(160);
    handle.stop(true);
    expect(t.pending.size).toBe(0);
  });
  it('loads persisted sliders and mute before the first gesture, then saves changes', () => {
    const storage = new Map([
      [AUDIO_SETTINGS_KEY, JSON.stringify({ volume: { master: 0.31, sfx: 0.48, music: 0.2 }, muted: true })],
    ]);
    vi.stubGlobal('window', {
      localStorage: { getItem: (k: string) => storage.get(k), setItem: (k: string, v: string) => storage.set(k, v) },
    });
    const audio = createAppAudio();
    expect(audio.getVolumes()).toEqual({ master: 0.31, sfx: 0.48, music: 0.2, muted: true });
    const volume = { master: 0.9, sfx: 0.5, music: 0.2 };
    saveAudioSettings(audio, { volume, muted: true });
    expect(audio.getVolumes()).toEqual({ ...volume, muted: true });
    saveAudioSettings(audio, { volume, muted: false });
    expect(audio.getVolumes()).toEqual({ ...volume, muted: false });
    saveAudioSettings(audio, { volume: { ...volume, sfx: 0.4 }, muted: true });
    saveAudioSettings(audio, { volume });
    expect(createAppAudio().getVolumes()).toEqual({ master: 0.9, sfx: 0.5, music: 0.2, muted: false });
  });
});

describe('combat transients and mix', () => {
  // One signature partial/filter per material, in addition to the shared dry contact.
  // Fixed random at 0.5 centres pitch scatter. Use full bandwidth for these assertions.
  const signatures: Record<DamageType, number> = {
    slashing: 942,
    piercing: 565,
    bludgeoning: 318,
    fire: 2850,
    cold: 2360,
    lightning: 2310,
    thunder: 856,
    radiant: 587,
    necrotic: 196,
    force: 1320,
    acid: 558,
    poison: 251,
    psychic: 1231,
  };

  function hasAttack(c: FakeAudioContext, at: number) {
    return c.filters.some((f) => {
      const [hz, start] = f.frequency.sets[0] ?? [0, -1];
      const env = c.gains.find((g) => f.outputs.includes(g));
      const [peak, time] = env?.gain.ramps[0] ?? [0, Infinity];
      return f.type === 'bandpass' && hz >= 3000 && start === at && peak >= 0.2 && time - at < 0.002;
    });
  }

  it.each(Object.keys(signatures) as DamageType[])('voices %s damage on contact, including crits', async (type) => {
    const { audio, ctx } = makeAudio();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    c.sampleRate = 48000;
    const busNodes = c.nodes.length;
    for (const crit of [false, true]) {
      const at = ++c.currentTime;
      expect(audio.onEvents([damage(16, crit, type)], { phase: 'impact' })).toEqual([crit ? 'crit' : 'hit']);
      expect(hasAttack(c, at)).toBe(true);
      const freqs = [...c.pitches, ...c.filters.map((f) => f.frequency)];
      const scheduled = freqs.flatMap((f) => f.sets.filter(([, t]) => t >= at && t < at + 0.1).map(([hz]) => hz));
      expect(scheduled).toContain(signatures[type]);
      expect(scheduled.includes(732)).toBe(crit); // extra metallic crit accent
      expect(c.shapers.some((s) => !s.disconnected && !s.outputs.includes(c.destination))).toBe(true);
      expect(c.gains.filter((g) => g.gain.calls.includes('exp')).every((g) => g.gain.max <= 0.45)).toBe(true);
      for (const src of c.sources) src.onended?.();
      expect(c.nodes.slice(busNodes).every((n) => n.disconnected)).toBe(true);
    }
    audio.dispose();
    expect(c.nodes.every((n) => n.disconnected)).toBe(true);
  });

  it('keeps a sub-2ms high-mid edge on bare confirmations and bright onsets on spell casts', () => {
    for (const kind of SFX_KINDS.filter((k) => /^(hit$|crit$|spell|barrelExplode)/.test(k))) {
      const c = new FakeAudioContext();
      c.sampleRate = 48000;
      const v = new Voices(asCtx(c), c.destination as unknown as AudioNode, () => 0.5);
      playSynthSfx(v, kind, 2);
      if (kind === 'hit' || kind === 'crit' || kind === 'barrelExplode') expect(hasAttack(c, 2), kind).toBe(true);
      expect(
        c.filters.some((f) => f.type === 'bandpass' && f.frequency.sets.some(([hz, t]) => hz >= 3000 && t === 2)),
        kind,
      ).toBe(true);
      v.clear();
      expect(
        c.nodes.every((n) => n.disconnected),
        kind,
      ).toBe(true);
      expect(
        c.sources.every((s) => s.stopped && !s.onended),
        kind,
      ).toBe(true);
    }
  });

  it('keeps the detonation on notifyImpact even with saves, and does not double it on done', async () => {
    const { session } = createGameSession({ cp: 'start', autoAi: false });
    const { audio, ctx } = makeAudio();
    const detach = bindSessionAudio(audio, session, 'sakura');
    try {
      await audio.unlock();
      const c = ctx() as FakeAudioContext;
      session.presentation.attach({ present: async () => {} });
      const batch = [declared('burningHands', 1), roll('save', 'failure'), damage(18, false, 'fire')];
      const bursts = () => c.filters.flatMap((f) => f.frequency.sets.filter(([hz]) => hz === 2850));
      session.presentation.enqueue(batch);
      expect(hasAttack(c, 0)).toBe(true);
      expect(bursts()).toEqual([]);
      c.currentTime = 0.47;
      session.presentation.notifyImpact(batch.slice(1));
      expect(hasAttack(c, 0.47)).toBe(true);
      expect(bursts()).toEqual([[2850, 0.47]]);
      await session.presentation.idle();
      expect(bursts()).toHaveLength(1);
    } finally {
      detach();
      session.dispose?.();
      audio.dispose();
    }
  });

  it('deepens and strengthens the body with damage, saturating at heavy damage', async () => {
    const { audio, ctx } = makeAudio();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    function body(amount: number) {
      c.currentTime++;
      const start = c.pitches.length;
      audio.onEvents([damage(amount)]);
      const drop = c.pitches[start];
      return { pitch: drop?.value, peak: c.gains.find((g) => g.gain.sets[0]?.[1] === c.currentTime + 0.006)?.gain.max };
    }
    const light = body(1);
    const heavy = body(24);
    expect(heavy.pitch).toBeLessThan(light.pitch as number);
    expect(heavy.peak).toBeGreaterThan(light.peak as number);
    expect(body(999)).toEqual(heavy);
    audio.dispose();
  });

  it('ducks only the music insert on audible impacts and clears pending automation on suspension', async () => {
    const { audio, ctx, t } = makeAudio();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    const music = c.gains.find((g) => g.gain.value === 0.36 && g.outputs.length === 1);
    const duck = c.gains.find((g) => music?.outputs.includes(g))?.gain as FakeParam;
    audio.playSfx('spellLightning');
    audio.onEvents([damage(0), roll('attack', 'failure')]);
    expect(duck.targets).toEqual([]);
    audio.onEvents([damage(3), damage(15), damage(2, true)], { phase: 'impact' });
    expect(duck.targets.filter(([level]) => level < 1)).toEqual([
      [0.71, 0, 0.008],
      [0.6, 0.07, 0.008],
      [0.6, 0.14, 0.008],
    ]);
    expect(duck.targets.at(-1)).toEqual([1, 0.14 + 0.065, 0.06]);
    audio.playSfx('barrelExplode', 1);
    audio.setVolumes({ music: 0.4, sfx: 0 });
    expect(audio.playSfx('crit')).toBe(false);
    expect(duck.targets.slice(-2)).toEqual([
      [0.6, 1, 0.008],
      [1, 1.065, 0.06],
    ]);
    expect(music?.gain.value).toBeCloseTo(0.16);
    audio.setMuted(true);
    t.flush(500);
    expect(duck.targets).toEqual([]);
    expect(duck.value).toBe(1);
    audio.dispose();
    expect(c.nodes.every((n) => n.disconnected)).toBe(true);
  });

  it('routes the final output through a monotonic, symmetric ceiling with headroom even at overload', () => {
    const c = new FakeAudioContext();
    const bus = createSynthBus(asCtx(c));
    const outputs = c.nodes.filter((n) => n.outputs.includes(c.destination));
    expect(outputs).toHaveLength(1);
    const ceiling = c.shapers.find((s) => s === outputs[0]);
    const curve = ceiling?.curve as Float32Array;
    expect(curve.every((x, i) => Math.abs(x) <= 0.95 && (i === 0 || x >= (curve[i - 1] as number)))).toBe(true);
    expect(curve[0]).toBeCloseTo(-0.95);
    expect(curve.at(-1)).toBeCloseTo(0.95);
    const trim = c.gains.find((g) => g.outputs.includes(ceiling))?.gain.value as number;
    for (const sample of [-0.5, 0, 0.5]) {
      expect(curve[((sample * trim + 1) * (curve.length - 1)) / 2]).toBeCloseTo(sample);
    }
    bus.disconnect();
    expect(c.nodes.every((node) => node.disconnected)).toBe(true);
  });
});

describe('adaptive score and transport', () => {
  it('separates tempo-locked boss transitions from HP and encounter intensity', () => {
    const hero = { faction: 'party', hp: { current: 20, max: 20 } };
    const foe = { faction: 'hostile', life: { state: 'alive' }, templateId: 'champion', fled: false };
    const state = {
      mode: 'combat',
      combat: { round: 1, order: [{ entityId: 'hero' }, { entityId: 'foe' }] },
      entities: { hero, foe },
      flags: {},
    } as unknown as GameState;
    const score = (cr = 9) => gameScore(state, () => cr);
    const calm = score();
    expect(calm.theme).toBe('combat');
    hero.hp.current = 4;
    expect(score().theme).toBe('combat');
    expect(score().intensity).toBeGreaterThan(calm.intensity);
    expect(score(10).theme).toBe('combat-boss');
    foe.fled = true;
    expect(score(16).theme).toBe('combat');
    foe.fled = false;
    hero.hp.current = 20;
    if (state.combat) state.combat.round = 9;
    expect(score().intensity).toBeGreaterThan(calm.intensity);
    state.flags['scene.phase'] = 'final';
    expect(score(1).theme).toBe('combat-boss');
  });

  it('hub → combat → boss → victory: automates the rhythm stem without resetting the bar, cancels a queued boss', async () => {
    const { audio, ctx, t } = makeAudio();
    audio.setMood('hub');
    expect(ctx()).toBeNull();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    expect(audio.activeMusic).toBe('hub-sakura');
    c.currentTime = 0.6;
    audio.setMood('combat', 0);
    expect(audio.activeMusic).toBe('combat');
    const started = c.started;
    const rhythm = c.gains.find((g) => g.gain.value === 0.56)?.gain;
    c.currentTime = 0.85;
    audio.setIntensity(4);
    expect(audio.getIntensity()).toBe(1);
    expect(rhythm?.targets.at(-1)).toEqual([1.1, 0.85, 0.16]);
    c.currentTime = 0.88;
    audio.setIntensity(0);
    expect(rhythm?.targets.at(-1)).toEqual([0.56, 0.88, 0.375]);
    expect(c.started).toBe(started);
    audio.setMood('boss', 1);
    expect(audio.activeMusic).toBe('combat-boss');
    const boss = c.sources.slice(started);
    expect(boss.length).toBeGreaterThan(30);
    expect(
      c.gains.some((g) =>
        g.gain.targets.some(([level, at]) => level === 0.76 && Math.abs(at - (0.645 + 240 / 144)) < 0.0001),
      ),
    ).toBe(true);
    c.currentTime = 1.1;
    audio.setMood('victory');
    expect(audio.activeMusic).toBe('victory');
    expect(boss.every((s) => s.disconnected)).toBe(true);
    audio.stop();
    expect(audio.getMusic()).toBeNull();
    expect(audio.activeAtmosphere).toBeNull();
    expect(c.sources.every((s) => s.disconnected && s.stopped)).toBe(true);
    expect(t.pending.size).toBe(0);
    audio.setMood('academy_day');
    expect(audio.activeMusic).toBe('hub-sakura');
    audio.dispose();
    expect(c.nodes.every((n) => n.disconnected)).toBe(true);
  });

  it('uses only pitched sources across the whole songbook and does not queue while suspended', () => {
    const c = new FakeAudioContext();
    const noise = vi.spyOn(c, 'createBufferSource');
    const t = manualTimers();
    for (const theme of MUSIC_THEMES) {
      c.state = 'suspended';
      const before = c.started;
      const song = startMusic(
        asCtx(c),
        c.destination as unknown as AudioNode,
        theme,
        'sakura',
        t.timers,
        () => 0.5,
        () => {},
      );
      t.flush();
      expect(c.started).toBe(before);
      c.state = 'running';
      t.flush();
      expect(c.started, theme).toBeGreaterThan(before);
      for (let i = 0; i < 15; i++) t.flush();
      song.stop(true);
      expect(t.pending.size).toBe(0);
    }
    expect(noise).not.toHaveBeenCalled();
    expect(c.nodes.every((n) => n.disconnected)).toBe(true);
  });

  it('retries a rejected gesture only on demand and drops pending hits on OS interruption', async () => {
    const c = new FakeAudioContext();
    const { audio, t } = makeAudio({ createContext: () => asCtx(c) });
    const resume = vi.spyOn(c, 'resume').mockRejectedValueOnce(Error('NotAllowedError'));
    audio.setMood('boss');
    await expect(audio.unlock()).resolves.toBe(false);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(c.started).toBe(0);
    await expect(audio.unlock()).resolves.toBe(true);
    expect(audio.playSfx('crit', 0.3)).toBe(true);
    await c.suspend();
    c.onstatechange?.(new Event('statechange'));
    expect(audio.activeSfxVoices).toBe(0);
    expect(audio.activeMusic).toBeNull();
    expect(t.pending.size).toBe(0);
    await audio.unlock();
    expect(audio.activeMusic).toBe('combat-boss');
    audio.dispose();
  });

  it('applies shared sliders to an unlocked engine and removes the subscription on disposal', async () => {
    vi.stubGlobal('window', {});
    const { audio, ctx } = makeAudio({ followSettings: true });
    setAudioSettings({ music: 0.2, sfx: 0.5 });
    expect(audio.getVolumes().music).toBe(0.2);
    audio.setMood('exploration');
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    expect(c.gains.some((g) => g.gain.value === 0.25)).toBe(true);
    setAudioSettings({ music: 0 });
    expect(audio.activeMusic).toBeNull();
    expect(audio.playSfx('uiClick')).toBe(true);
    setAudioSettings({ sfx: 0, music: 0.75 });
    expect(audio.activeMusic).toBe('exploration');
    expect(audio.playSfx('crit')).toBe(false);
    expect(c.gains.some((g) => g.gain.value === 0.75 ** 2)).toBe(true);
    audio.dispose();
    setAudioSettings({ music: 1 });
    expect(audio.getVolumes().music).toBe(0.75);
  });
});

describe('finite effect voices', () => {
  it('coalesces a multi-victim blast and clears delayed effects without closing the shared context', async () => {
    const { audio, ctx } = makeAudio({ minRepeatGap: 0 });
    await audio.unlock();
    try {
      const burst = Array.from({ length: 24 }, (_, i) => ev({ ...damage(40, false, 'fire'), target: `victim${i}` }));
      expect(audio.onEvents(burst)).toEqual(['hit']);
      expect(audio.activeSfxVoices).toBeGreaterThan(0);
      audio.stopEffects();
      expect(audio.activeSfxVoices).toBe(0);
      expect(ctx()?.sources.every((s) => s.disconnected && !s.onended)).toBe(true);
      expect(audio.playSfx('uiClick')).toBe(true);
      expect(ctx()?.closeCalls).toBe(0);
    } finally {
      audio.dispose();
    }
  });

  it('suspends while hidden and removes the visibility listener, timers and voices on disposal', async () => {
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', doc);
    const remove = vi.spyOn(doc, 'removeEventListener');
    const { audio, ctx, t } = makeAudio({ atmosphere: 'sakura' });
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    const before = audio.getVolumes();
    audio.playSfx('hit');
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(audio.playSfx('crit')).toBe(false);
    t.flush(400);
    expect(audio.state).toBe('suspended');
    expect(audio.activeSfxVoices).toBe(0);
    expect(audio.getVolumes()).toEqual(before);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(audio.activeAtmosphere).toBe('sakura');
    expect(c.resumeCalls).toBe(2);
    audio.dispose();
    expect(remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(t.pending.size).toBe(0);
    expect(c.sources.every((s) => s.disconnected && !s.onended)).toBe(true);
  });

  it('shares a hard source cap across UI, magic, future hits and FM modulators and frees it on ended/stop', async () => {
    const { audio, ctx } = makeAudio({ maxSfxVoices: 40, minRepeatGap: 0 });
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    audio.playSfx('uiClick');
    audio.playSfx('spellLightning');
    audio.playSfx('heal');
    expect(audio.activeSfxVoices).toBe(30);
    expect(audio.playSfx('uiClick')).toBe(false);
    expect(audio.playSfx('crit', 0.08, { type: 'lightning', amount: 40 })).toBe(true);
    expect(audio.activeSfxVoices).toBe(40);
    expect(c.started).toBe(40);
    expect(audio.playSfx('crit')).toBe(false);
    for (const source of c.sources) source.onended?.();
    expect(audio.activeSfxVoices).toBe(0);
    const burst = Array.from({ length: 6 }, () => damage(60, true, 'cold'));
    audio.onEvents(burst, { maxPerKind: 6 });
    expect(c.started).toBe(80);
    expect(audio.activeSfxVoices).toBe(40);
    audio.stop();
    expect(audio.activeSfxVoices).toBe(0);
    expect(audio.playSfx('hit')).toBe(true);
    expect(c.sources.every((source) => !('loop' in source && source.loop))).toBe(true);
    audio.dispose();
    expect(audio.activeSfxVoices).toBe(0);
  });

  it('does not replay an obsolete miss when the presentation queue flushes after a revised impact', async () => {
    const { session } = createGameSession({ cp: 'start', autoAi: false });
    const { audio } = makeAudio();
    bindSessionAudio(audio, session, 'sakura');
    try {
      await audio.unlock();
      session.presentation.attach({ present: async () => {} });
      const original = roll('attack', 'failure');
      expect.assert(original.t === 'roll');
      const revised = ev({ t: 'roll', roll: { ...original.roll, outcome: 'success' } });
      const events = [original, revised, damage(7)];
      const play = vi.spyOn(audio, 'playSfx');
      session.presentation.enqueue(events);
      session.presentation.notifyImpact(events.slice(1));
      await session.presentation.idle();
      expect(play.mock.calls.map(([kind]) => kind)).toEqual(['hit']);
      audio.stop();
      session.debug.jump('combat');
      expect(audio.getMusic()).toBeNull();
    } finally {
      audio.dispose();
      session.dispose?.();
    }
  });

  it('deduplicates failed concentration and area feedback even across separate renderer contacts', async () => {
    const { session } = createGameSession({ cp: 'start', autoAi: false });
    const { audio } = makeAudio();
    bindSessionAudio(audio, session, 'sakura');
    try {
      session.presentation.attach({ present: async () => {} });
      const events = [
        roll('concentration', 'failure'),
        ev({ t: 'concentration', who: 'kairen', op: 'end' }),
        ev({ t: 'fieldWarning' }),
        ev({ t: 'fieldWarning' }),
      ];
      const play = vi.spyOn(audio, 'playSfx');
      session.presentation.enqueue(events);
      for (const event of events) session.presentation.notifyImpact([event]);
      await session.presentation.idle();
      expect(play.mock.calls.map(([kind]) => kind)).toEqual(['focusBroken', 'status']);
    } finally {
      audio.dispose();
      session.dispose?.();
    }
  });

  it('does not strand budget when a source fails to start', async () => {
    const { audio, ctx } = makeAudio({ maxSfxVoices: 2 });
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    vi.spyOn(c, 'createBufferSource').mockImplementationOnce(() => {
      throw Error('allocation failed');
    });
    expect(audio.playSfx('hit')).toBe(false);
    expect(audio.activeSfxVoices).toBe(0);
    expect(audio.playSfx('hit')).toBe(true);
    expect(audio.activeSfxVoices).toBe(2);
    audio.dispose();
  });

  it('resolves decisive bonuses with the game rule, not arbitrary close rolls, and ignores superseded successes', () => {
    const state = { houseRules: {} } as GameState;
    const attack = roll('attack', 'success');
    expect.assert(attack.t === 'roll');
    const r = attack.roll;
    r.kept = 13;
    r.mods = [{ label: 'content.core-srd521.status.bless.name', value: 2 }];
    r.target = { kind: 'AC', value: 15 };
    const revised = ev({ t: 'roll', roll: { ...r, outcome: 'failure', target: { kind: 'AC', value: 20 } } });
    expect(soundsForEvents([attack], { state })).toEqual(['decisiveBonus']);
    expect(soundsForEvents([attack, revised], { state })).toEqual(['miss']);
    expect(
      soundsForEvents([attack], { state: { ...state, pendingReaction: {} as GameState['pendingReaction'] } }),
    ).toEqual([]);
    r.target.value = 13;
    expect(soundsForEvents([attack], { state })).toEqual([]);
    expect(r.mods).toHaveLength(1);
  });

  it('distinguishes teleport, the shield dome and cancellation, and scales the cast without doubling the blast', async () => {
    const { audio, ctx } = makeAudio();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    function voices(...events: GameEvent[]) {
      audio.stop();
      audio.onEvents(events);
      return audio.activeSfxVoices;
    }
    const teleport = voices(moved('teleport'));
    expect(voices(declared('mistyStep', 2), moved('teleport'))).toBe(teleport);
    expect(voices(declared('magicMissile', 1))).not.toBe(teleport);
    const reaction = (reaction: string) => ev({ t: 'reactionUsed', who: 'hero', reaction });
    expect(voices(reaction('shield'))).not.toBe(voices(reaction('counterspell')));
    expect(voices(declared('fireball', 8))).toBeGreaterThan(voices(declared('fireball', 3)));
    expect(c.filters.some((f) => f.frequency.sets.some(([hz]) => hz === 2850))).toBe(false);
    const status = (statusId: string) => ev({ t: 'statusApplied', statusId });
    expect(
      soundsForEvents([status('stunned'), status('prone'), status('quickenedSpellReady'), reaction('shieldBlock')]),
    ).toEqual(['status', 'shield_block']);
    audio.dispose();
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
      'swordSlash',
      'crit',
    ]);
    expect(c.started).toBeGreaterThan(after);
  });

  it('every SFX recipe schedules nodes without throwing', () => {
    const c = new FakeAudioContext();
    c.state = 'running';
    const out = c.createGain();
    const voices = new Voices(asCtx(c), out as unknown as AudioNode, () => 0.3);
    for (const kind of SFX_KINDS) {
      const before = c.started;
      const index = c.nodes.length;
      expect(() => playSynthSfx(voices, kind, 0)).not.toThrow();
      expect(c.started, kind).toBeGreaterThan(before);
      for (const src of c.sources.slice(before)) src.onended?.();
      expect(
        c.nodes.slice(index).every((node) => node.disconnected),
        kind,
      ).toBe(true);
    }
    expect(c.sources.every((src) => src.stopped && src.disconnected && !src.onended)).toBe(true);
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
    expect(sakuraSources.every((s) => !s.disconnected)).toBe(true); // release scheduled, still connected
    t.flush(3000);
    expect(sakuraSources.every((s) => s.stopped && s.disconnected)).toBe(true);
    audio.setAtmosphere('twilight'); // повтор — без перезапуска
    expect(audio.activeAtmosphere).toBe('twilight');
  });

  it('ambient chimes are scheduled by timers and stop cleanly', () => {
    const c = new FakeAudioContext();
    c.state = 'running';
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

  it('startAmbient creates zero BufferSource noise nodes across all atmospheres and spaces', () => {
    const cases: readonly { mapId: string; space: 'garden' | 'hall' | 'sky'; rngs: readonly number[] }[] = [
      { mapId: 'trialCourtyard', space: 'garden', rngs: [0.2, 0.85] },
      { mapId: 'academyHall', space: 'hall', rngs: [0.5] },
      { mapId: 'astralBridge', space: 'sky', rngs: [0.5] },
    ];
    for (const atmosphere of ['sakura', 'twilight'] as const) {
      for (const { mapId, space, rngs } of cases) {
        for (const rng of rngs) {
          const c = new FakeAudioContext();
          c.state = 'running';
          const bufferSourceSpy = vi.spyOn(c, 'createBufferSource');
          const t = manualTimers();
          const dest = c.createGain();
          const h = startAmbient(
            asCtx(c),
            dest as unknown as AudioNode,
            atmosphere,
            t.timers,
            () => rng,
            undefined,
            mapId,
          );
          expect(h.atmosphere).toBe(atmosphere);
          expect(h.space).toBe(space);
          const initialStarted = c.started;
          expect(initialStarted).toBeGreaterThan(0);
          for (let i = 0; i < 6; i++) t.flush();
          expect(c.started).toBeGreaterThan(initialStarted);
          expect(bufferSourceSpy).not.toHaveBeenCalled();
          expect(t.pending.size).toBe(1);
          h.stop(true);
          expect(t.pending.size).toBe(0);
          expect(c.sources.every((s) => s.stopped && s.disconnected)).toBe(true);
        }
      }
    }
  });

  it('skips creating bell nodes while ctx.state is suspended and reschedules', () => {
    const c = new FakeAudioContext();
    c.state = 'suspended';
    const t = manualTimers();
    const dest = c.createGain();
    const h = startAmbient(asCtx(c), dest as unknown as AudioNode, 'sakura', t.timers, () => 0.5);
    const before = c.started;
    t.flush();
    expect(c.started).toBe(before);
    expect(t.pending.size).toBe(1);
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

  it('does not open the audio device on a camera drag', async () => {
    const { audio, ctx } = makeAudio();
    const target = new EventTarget();
    const detach = attachUnlock(audio, target);
    for (const button of [1, 2]) target.dispatchEvent(Object.assign(new Event('pointerdown'), { button }));
    expect(ctx()).toBeFalsy();
    target.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0 }));
    await vi.waitFor(() => expect(audio.state).toBe('running'));
    detach();
    audio.dispose();
  });

  it('resumes after system suspension on the next gesture but respects mute and detach', async () => {
    const { audio, ctx } = makeAudio();
    const target = new EventTarget();
    const detach = attachUnlock(audio, target);
    target.dispatchEvent(new Event('keydown'));
    await vi.waitFor(() => expect(audio.state).toBe('running'));
    target.dispatchEvent(new Event('pointerdown'));
    expect(FakeAudioContext.instances).toHaveLength(1);
    await audio.unlock();
    const context = ctx();
    if (!context) throw Error();
    await context.suspend();
    target.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(audio.state).toBe('running'));
    await audio.unlock();
    expect(context.resumeCalls).toBe(2);
    audio.setMuted(true);
    await context.suspend();
    target.dispatchEvent(new Event('keydown'));
    expect(context.resumeCalls).toBe(2);
    detach();
    audio.setMuted(false);
    await context.suspend();
    target.dispatchEvent(new Event('pointerdown'));
    expect(audio.state).toBe('suspended');
    audio.dispose();
  });

  it('attachUnlock handles click and touchend for Safari/iOS', async () => {
    for (const evName of ['click', 'touchend'] as const) {
      const { audio } = makeAudio();
      const target = new EventTarget();
      const detach = attachUnlock(audio, target);
      target.dispatchEvent(new Event(evName));
      await vi.waitFor(() => expect(audio.state).toBe('running'));
      detach();
    }
  });

  it('never starts ambient or chimes while ctx.state !== running and syncs on onstatechange', async () => {
    const t = manualTimers();
    const ctx = new FakeAudioContext();
    ctx.resume = () => {
      ctx.resumeCalls++;
      return Promise.resolve(); // остаётся suspended (автозапуск заблокирован)
    };
    const audio = new GameAudio({
      createContext: () => asCtx(ctx),
      timers: t.timers,
      random: () => 0.5,
      atmosphere: 'sakura',
    });
    await expect(audio.unlock()).resolves.toBe(false);
    expect(audio.activeAtmosphere).toBeNull();
    expect(ctx.started).toBe(0);
    expect(t.pending.size).toBe(0);

    // Попытка сменить атмосферу в interrupted тоже ничего не запускает.
    ctx.state = 'interrupted' as AudioContextState;
    audio.setAtmosphere('twilight');
    expect(audio.activeAtmosphere).toBeNull();
    expect(ctx.started).toBe(0);
    expect(t.pending.size).toBe(0);

    // Браузер сам переводит контекст в running → onstatechange запускает эмбиент.
    ctx.state = 'running';
    ctx.onstatechange?.(new Event('statechange'));
    expect(audio.activeAtmosphere).toBe('twilight');
    expect(ctx.started).toBeGreaterThan(0);
    expect(t.pending.size).toBe(1);

    // Входящее прерывание на iOS останавливает активный эмбиент.
    ctx.state = 'interrupted' as AudioContextState;
    ctx.onstatechange?.(new Event('statechange'));
    expect(audio.activeAtmosphere).toBeNull();
    // Повторное пробуждение перезапускает эмбиент.
    ctx.state = 'running';
    ctx.onstatechange?.(new Event('statechange'));
    expect(audio.activeAtmosphere).toBe('twilight');
    audio.dispose();
    expect(t.pending.size).toBe(0);
  });

  it('resumes iOS interrupted contexts in unlock() and updateSuspension()', async () => {
    const t = manualTimers();
    const ctx = new FakeAudioContext();
    ctx.state = 'interrupted' as AudioContextState;
    const audio = new GameAudio({
      createContext: () => asCtx(ctx),
      timers: t.timers,
      random: () => 0.5,
      atmosphere: 'sakura',
    });
    await expect(audio.unlock()).resolves.toBe(true);
    expect(ctx.resumeCalls).toBe(1);
    expect(audio.state).toBe('running');
    expect(audio.activeAtmosphere).toBe('sakura');

    // После внешнего прерывания изменение громкости будит контекст и запускает эмбиент.
    ctx.state = 'interrupted' as AudioContextState;
    audio.setVolumes({ music: 0.7 });
    await Promise.resolve();
    expect(ctx.resumeCalls).toBe(2);
    expect(audio.state).toBe('running');
    expect(audio.activeAtmosphere).toBe('sakura');
    audio.dispose();
  });

  it('dispose stops fading ambient handles and cancels all timers', async () => {
    const { audio, ctx, t } = makeAudio({ atmosphere: 'sakura' });
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    const sakuraSources = c.sources.filter((s) => s.started);
    audio.setAtmosphere('twilight');
    const twilightSources = c.sources.filter((s) => s.started && !sakuraSources.includes(s));
    expect(t.pending.size).toBeGreaterThanOrEqual(2); // fade-out timer + twilight chime timer

    audio.dispose();
    expect(t.pending.size).toBe(0);
    expect([...sakuraSources, ...twilightSources].every((s) => s.stopped && s.disconnected)).toBe(true);
  });

  it('fixes mute to unmute race when suspend() resolves asynchronously', async () => {
    const t = manualTimers();
    const ctx = new FakeAudioContext();
    let resolveSuspend!: () => void;
    ctx.suspend = () => {
      ctx.suspendCalls++;
      return new Promise<void>((resolve) => {
        resolveSuspend = () => {
          ctx.state = 'suspended';
          resolve();
        };
      });
    };
    const audio = new GameAudio({
      createContext: () => asCtx(ctx),
      timers: t.timers,
      random: () => 0.5,
      atmosphere: 'sakura',
    });
    await audio.unlock();
    audio.setVolumes({ muted: true });
    t.flush(1000);
    expect(ctx.suspendCalls).toBe(1);
    const resumesBefore = ctx.resumeCalls;

    // Размучиваем, пока suspend() ещё в полёте.
    audio.setVolumes({ muted: false });
    resolveSuspend();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.resumeCalls).toBe(resumesBefore + 1);
    expect(ctx.state).toBe('running');
    expect(audio.activeAtmosphere).toBe('sakura');
    audio.dispose();
  });

  it('guards non-finite and negative delays in playSfx', async () => {
    const { audio, ctx } = makeAudio();
    await audio.unlock();
    const c = ctx() as FakeAudioContext;
    c.currentTime = 2;
    expect(audio.playSfx('hit', Number.NaN)).toBe(true);
    expect(audio.playSfx('hit', -5)).toBe(false); // анти-спам не сломан NaN'ом
    expect(audio.playSfx('miss', Number.POSITIVE_INFINITY)).toBe(true);
    expect(audio.playSfx('miss', 0)).toBe(false);
  });

  it('skips ambient chimes if context closes before timer fires', () => {
    const c = new FakeAudioContext();
    c.state = 'running';
    const t = manualTimers();
    const dest = c.createGain();
    startAmbient(asCtx(c), dest as unknown as AudioNode, 'sakura', t.timers, () => 0.5);
    const before = c.started;
    c.state = 'closed';
    t.flush();
    expect(c.started).toBe(before);
    expect(t.pending.size).toBe(0);
  });

  it('cleans up created nodes if startAmbient throws during setup', () => {
    const c = new FakeAudioContext();
    c.state = 'running';
    const origStart = FakeSource.prototype.start;
    let call = 0;
    FakeSource.prototype.start = function (this: FakeSource) {
      call++;
      if (call === 2) throw new Error('start boom');
      return origStart.call(this);
    };
    try {
      const dest = c.createGain();
      expect(() => startAmbient(asCtx(c), dest as unknown as AudioNode, 'sakura', manualTimers().timers)).toThrow(
        'start boom',
      );
      expect(c.sources[0]?.stopped).toBe(true);
      expect(c.sources.every((s) => s.disconnected)).toBe(true);
    } finally {
      FakeSource.prototype.start = origStart;
    }
  });

  it('prefers cancelAndHoldAtTime when available', () => {
    const c = new FakeAudioContext();
    c.state = 'running';
    const holdSpy = vi.fn();
    const cancelSpy = vi.fn();
    const setSpy = vi.fn();
    const param = {
      value: 0.4,
      cancelAndHoldAtTime: holdSpy,
      cancelScheduledValues: cancelSpy,
      setValueAtTime: setSpy,
      setTargetAtTime: vi.fn(),
    } as unknown as AudioParam;
    rampParam(asCtx(c), param, 0.8, 0.1);
    expect(holdSpy).toHaveBeenCalledWith(0);
    expect(cancelSpy).not.toHaveBeenCalled();

    const dest = c.createGain();
    const h = startAmbient(asCtx(c), dest as unknown as AudioNode, 'sakura', manualTimers().timers);
    const outHold = vi.fn();
    const outCancel = vi.fn();
    Object.assign(h.output.gain, { cancelAndHoldAtTime: outHold, cancelScheduledValues: outCancel });
    h.stop();
    expect(outHold).toHaveBeenCalledWith(0);
    expect(outCancel).not.toHaveBeenCalled();
    h.stop(true);
  });
});
