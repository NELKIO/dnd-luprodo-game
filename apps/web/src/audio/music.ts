/** Academy songbook. Each row is a bar; numbers are MIDI eighths, '-' ties, '.' breathes. */
import { clamp01 } from './audioSettings';
import {
  type Atmosphere,
  type AudioTimers,
  canSchedule,
  layer,
  midi,
  type RandomFn,
  rampParam,
  type Voices,
} from './synth';

export const MUSIC_THEMES = [
  'hub-sakura',
  'hub-twilight',
  'prep',
  'exploration',
  'combat',
  'combat-boss',
  'victory',
  'defeat',
] as const;
export type MusicTheme = (typeof MUSIC_THEMES)[number];
export type MusicMood = MusicTheme | 'hub' | 'academy_day' | 'boss';
export function themeForMood(mood: MusicMood, preset: Atmosphere | null = null): MusicTheme {
  if (mood === 'boss') return 'combat-boss';
  if (mood === 'academy_day') return 'hub-sakura';
  if (mood === 'hub') return preset === 'twilight' ? 'hub-twilight' : 'hub-sakura';
  return mood;
}
export const isBattle = (theme: MusicTheme) => theme === 'combat' || theme === 'combat-boss';

// Bass, open fifth and upper voicing. Inversions keep the inner voices close across chord changes.
const harmony = {
  D: [38, 45, 54, 57, 64],
  G: [43, 50, 55, 59, 66],
  A: [45, 52, 57, 61, 64],
  Bm: [35, 42, 54, 59, 62],
  Em: [40, 47, 55, 59, 64],
  Fsm: [42, 49, 57, 61, 66],
  E: [40, 47, 56, 59, 64],
  Am: [45, 52, 57, 60, 67],
  C: [36, 43, 52, 55, 62],
  F: [41, 48, 53, 57, 64],
  Dm: [38, 45, 53, 57, 64],
  Bb: [34, 41, 53, 58, 62],
  Gm: [43, 50, 55, 58, 62],
  As: [45, 52, 57, 62, 64],
} as const;
interface Score {
  bpm: number;
  meter: number;
  chords: (keyof typeof harmony)[];
  line: string[];
}
// The rising fourth at the gate returns, compressed, in the battle call.
const gate: Score = {
  bpm: 92,
  meter: 4,
  chords: ['D', 'E', 'G', 'A', 'Bm', 'Fsm', 'Em', 'A', 'G', 'D', 'E', 'Fsm', 'Bm', 'G', 'As', 'D'],
  line: [
    '. 69 74 - 76 78 - 81',
    '80 - - 76 71 - . .',
    '71 74 79 - - 78 76 74',
    '73 - 69 - . . 69 73',
    '74 - 78 81 83 - - 81',
    '78 - 76 - 73 - . .',
    '71 74 76 - 79 - 78 76',
    '76 - 73 - - . . .',
    '79 - - 81 83 - 81 79',
    '78 - 74 - . 69 74 78',
    '80 - 83 - 88 - - 86',
    '85 - 81 80 78 - . .',
    '83 - 81 78 74 - 73 71',
    '71 74 79 - 78 - 76 74',
    '76 - - 74 73 - 69 -',
    '74 - - - - . . .',
  ],
};
const moon: Score = {
  bpm: 80,
  meter: 3,
  chords: ['Am', 'Em', 'D', 'G', 'C', 'F', 'Dm', 'E', 'Am', 'C', 'G', 'D', 'F', 'Dm', 'E', 'Am'],
  line: [
    '76 - - 72 71 69',
    '67 - 71 - . .',
    '69 71 74 - 78 -',
    '79 - - - . .',
    '76 - 79 76 74 72',
    '69 - - 65 69 72',
    '74 - 72 69 65 -',
    '68 - 71 - . .',
    '81 - - 79 76 72',
    '74 76 79 - - .',
    '83 - 81 79 74 -',
    '78 - 76 - . .',
    '77 - 76 72 69 -',
    '74 - - 72 71 69',
    '71 - 68 - 64 -',
    '69 - - - . .',
  ],
};
// Footpath: leave a whole bar for the soundscape after each call/answer. Same contour by night,
// with a minor third and a Dorian sixth instead of the courtyard's Lydian raised fourth.
const footpath: Score = {
  bpm: 101,
  meter: 4,
  chords: ['D', 'G', 'Em', 'A', 'Bm', 'Fsm', 'G', 'A', 'D', 'E', 'G', 'D', 'Em', 'A', 'D', 'D'],
  line: [
    '. . 66 69 71 - 69 66',
    '67 - 71 - 74 - . .',
    '.',
    '.',
    '66 - . 69 71 74 78 -',
    '76 - 73 - 69 - . .',
    '.',
    '.',
    '74 76 78 - . 76 74 71',
    '68 - 71 76 - - . .',
    '.',
    '.',
    '. 67 71 74 76 - 74 71',
    '69 - 73 - 74 - . .',
    '.',
    '.',
  ],
};
const lanterns: Score = {
  bpm: 86,
  meter: 4,
  chords: ['Am', 'D', 'Em', 'Am', 'C', 'G', 'D', 'Em', 'Am', 'G', 'F', 'Em', 'Dm', 'E', 'Am', 'Am'],
  line: [
    '. . 60 64 66 - 64 60',
    '62 - 66 - 69 - . .',
    '.',
    '.',
    '64 - . 67 69 72 76 -',
    '74 - 71 - 67 - . .',
    '.',
    '.',
    '69 71 72 - . 71 69 67',
    '62 - 67 71 - - . .',
    '.',
    '.',
    '. 65 69 72 74 - 72 69',
    '68 - 71 - 69 - . .',
    '.',
    '.',
  ],
};
const muster: Score = {
  bpm: 106,
  meter: 4,
  chords: ['Am', 'G', 'D', 'Em', 'Am', 'C', 'G', 'E', 'F', 'G', 'Am', 'Em', 'D', 'F', 'E', 'Am'],
  line: [
    '57 - . 60 64 - . .',
    '62 - - . 59 - . .',
    '. . 57 62 66 - 69 -',
    '67 - - - . . . .',
    '.',
    '60 - 64 - 67 - . .',
    '71 - 69 67 62 - . .',
    '64 - - - . . . .',
    '65 - . 69 72 - . .',
    '71 - - . 67 - . .',
    '69 - 67 64 60 - 59 57',
    '59 - - - . . . .',
    '.',
    '57 60 65 - 69 - . .',
    '68 - 71 - 64 - - .',
    '57 - - - . . . .',
  ],
};
const battle: Score = {
  bpm: 144,
  meter: 4,
  chords: ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'A', 'F', 'C', 'Gm', 'Dm', 'Bb', 'Gm', 'As', 'A'],
  line: [
    '57 62 - 65 69 - - 67',
    '65 - 62 - 58 - . 62',
    '65 - - 67 69 - 72 -',
    '67 - 64 - - . 60 64',
    '69 - 74 - - 72 69 67',
    '65 - 62 65 70 - - 69',
    '67 - 65 62 58 - 60 62',
    '64 - - 61 57 - . .',
    '72 - - 69 65 - 69 72',
    '76 - 74 72 67 - . .',
    '70 - 69 67 62 - 67 -',
    '69 - - 65 62 - . .',
    '58 62 65 70 - 69 65 62',
    '67 - - 65 62 - 58 -',
    '57 - 62 64 69 - 74 -',
    '73 - 69 - . . 57 61',
  ],
};

// The Eclipse Standard: two horn battlements, a choir answer, then the Academy's
// rising fourth in augmentation. Same clock as combat, so a phase change can land on any bar.
const standard: Score = {
  bpm: battle.bpm,
  meter: battle.meter,
  chords: ['Dm', 'Gm', 'Bb', 'A', 'Dm', 'C', 'Bb', 'A', 'Gm', 'Dm', 'Bb', 'F', 'Gm', 'Bb', 'As', 'A'],
  line: [
    '57 - 62 - - 65 69 -',
    '70 - - 69 67 - 62 -',
    '65 - 70 - - 72 74 -',
    '73 - - - . . 64 69',
    '74 - - 72 69 - 65 -',
    '67 - 72 - - - 67 64',
    '65 - - 62 58 - 62 65',
    '64 - 61 - 57 - . .',
    '62 - 67 - 70 - - 69',
    '69 - - 65 62 - . .',
    '58 62 65 - 70 - 74 -',
    '72 - - 69 65 - . .',
    '67 - 70 74 - 70 69 67',
    '65 - 70 - 74 - - 72',
    '69 - 74 - 76 - 74 -',
    '73 - - 69 64 - 57 -',
  ],
};

// Across the courtyard a lute answers the flute, doubling the cadence where the phrases meet.
const petals = [
  [76, 80],
  [69, 73],
  [76, 73],
  [69, 64],
  [74, 78],
  [73, 69],
  [76, 74],
  [66, 69],
] as const;

function melody(
  v: Voices,
  at: number,
  eighth: number,
  row: string,
  wave: 'horn' | 'flute' | 'bow',
  gain: number,
  transpose = 0,
) {
  const notes = row.split(' ');
  notes.forEach((token, i) => {
    const pitch = Number(token);
    if (!pitch) return;
    let length = 1;
    while (notes[i + length] === '-') length++;
    v.sing(
      at + eighth * i,
      pitch + transpose,
      gain * v.vary(0.08),
      eighth * (length - 0.19),
      wave,
      wave === 'flute' ? 0.23 : -0.12,
    );
  });
}

function march(v: Voices, at: number, beat: number, bar: number, bass: number, fifth: number, boss: boolean) {
  const fill = bar % 4 === 3;
  const accents = bar % 2 ? [0, 1, 2.5] : [0, 1.5, 2, 3.5];
  const root = midi(bass);
  for (const i of accents) v.drum(at + i * beat, i === 0 ? root : midi(fifth), i === 0 ? 0.23 : 0.15, 0.56, -0.12);
  if (boss) {
    // Broad downbeat below the cellos, then a short answering roll on the other side.
    v.drum(at, root * 0.75, 0.235, 1.22, 0.08);
    for (const [j, i] of (fill ? [2, 2.5, 2.75, 3, 3.25, 3.5] : [2, 2.75, 3.5]).entries())
      v.drum(at + i * beat, root * 1.5, 0.09 + 0.019 * j, 0.49, 0.25);
    if (bar % 2) {
      v.sing(at + 1.5 * beat, fifth + 12, 0.099, 0.37 * beat, 'horn', 0.46);
      v.sing(at + 2 * beat, bass + 12, 0.12, beat, 'horn', 0.46);
    }
  }
  for (const i of fill ? [1, 2.5, 3, 3.25, 3.5, 3.75] : [1, 3]) {
    const t = at + i * beat;
    v.tone(t, 343, i % 1 ? 0.046 : 0.081, 0.135, { wave: 'lute', to: 301, pan: 0.34 });
    v.tone(t, 208, 0.068, 0.14, { to: 169, fm: { hz: 546, depth: 970, decay: 0.04 } });
  }
  for (let i = 0; i < 8; i++) {
    const t = at + (beat * i) / 2;
    const n = i === 3 || i === 6 ? fifth : i === 5 || i === 7 ? bass + 12 : bass;
    const hz = midi(n);
    const gain = i % 2 ? 0.116 : 0.17;
    v.tone(t, hz, gain, 0.195, { wave: 'bow', attack: 0.018, cutoff: 2100, sweep: 420, pan: -0.32 });
    v.tone(t + 0.008, hz * 2.007, gain * 0.54, 0.16, {
      wave: 'bow',
      attack: 0.013,
      cutoff: 2600,
      sweep: 690,
      pan: 0.29,
    });
    if (i % 2) v.tone(t + 0.01, hz * 4.01, 0.038, 0.091, { pan: -0.45, wave: 'lute' });
  }
}

function playBar(v: Voices, theme: MusicTheme, score: Score, index: number, at: number, rhythm?: Voices) {
  const beat = 60 / score.bpm;
  const span = beat * score.meter;
  const bar = index % score.chords.length;
  const cycle = Math.floor(index / score.chords.length);
  const chord = harmony[score.chords[bar] ?? 'D'];
  const [bass, fifth, inner, third, top] = chord;
  const row = score.line[bar] ?? '.';
  const alternate = (cycle + Math.floor(bar / 8)) % 2 !== 0;
  if (rhythm) {
    const boss = theme === 'combat-boss';
    march(rhythm, at, beat, index, bass, fifth, boss);
    for (const n of [inner, third]) v.sing(at, n, 0.076, span * 0.86, 'bow', 0.37);
    if (boss) for (const n of [inner, top]) v.sing(at, n, 0.092, span * 0.94, 'choir', -0.44);
    const solo = !boss && alternate;
    melody(v, at, beat / 2, row, solo ? 'flute' : 'horn', solo ? 0.103 : 0.19, solo ? 12 : 0);
    if (boss && bar % 4 < 2) melody(v, at, beat / 2, row, 'bow', 0.084, -12);
    if (boss && bar % 4 === 3) v.sing(at + beat, third + 12, 0.084, 2.65 * beat, 'choir', 0.39);
    return;
  }
  const walk = theme === 'exploration';
  const prep = theme === 'prep';
  const night = score === moon || score === lanterns;
  const quiet = walk && (bar + 1) % 4 === 0;
  if (quiet) return;
  v.sing(at, bass, walk ? 0.075 : 0.11, span * 0.79, 'bow', -0.16);
  if (!walk || bar % 4 === 0) {
    for (const n of [inner, third]) v.sing(at + beat * 0.13, n, prep ? 0.045 : 0.065, span * 0.78, 'bow', 0.46);
  }
  if (prep) {
    v.drum(at, midi(bass), 0.125, 0.52);
    v.drum(at + beat * 2.5, midi(fifth), 0.077, 0.37, 0.18);
  }
  const pattern = walk
    ? [0, 1, 2, 3, 1, 2, 4, 3]
    : prep
      ? [0, 2, 1, 3, 0, 1, 3, 2]
      : night
        ? [0, 1, 2, 4, 3, 1]
        : alternate
          ? [0, 2, 3, 1, 4, 3, 2, 1]
          : [0, 1, 2, 3, 4, 3, 1, 2];
  pattern.forEach((part, i) => {
    if (walk && i % 2 === 1 && i !== 3) return;
    const t = at + (beat * i) / 2 + v.random() * 0.013;
    const n = chord[part] ?? bass;
    v.pluck(t, n + (i === 0 ? 0 : 12), (walk ? 0.081 : 0.108) * (i % 2 ? 0.69 : 1) * v.vary(0.08), prep || walk);
    if (!prep && i === 3 && (night || (index + cycle) % 4 === 1)) v.bell(t, midi(n + 24), 0.032, 2.1, 0.54);
  });
  if (walk && bar % 4 === 2) {
    if (cycle % 2 === 1) v.bell(at + beat, midi(top + 12), 0.027, 2.4, 0.44);
    return;
  }
  if (score === gate && bar % 2) {
    const answer = petals[Math.floor(bar / 2)];
    answer?.forEach((note, i) => {
      v.pluck(at + beat * (3 + 0.49 * i), note, 0.072, true, 0.45);
    });
  }
  const wave = prep ? 'horn' : (night && !alternate) || (score === gate && alternate) ? 'bow' : 'flute';
  const phrase = [0.87, 0.97, 1.06, 0.85][bar % 4] ?? 1;
  melody(
    v,
    at,
    beat / 2,
    row,
    wave,
    phrase * (walk ? 0.064 : wave === 'flute' ? 0.099 : 0.123),
    wave === 'bow' ? -12 : 0,
  );
  if (!walk && cycle % 3 === 1 && bar % 4 === 3) v.sing(at + beat, top, 0.06, beat * 1.5, 'horn', 0.32);
}

export function finale(v: Voices, at: number, win: boolean) {
  if (win) {
    v.drum(at, midi(38), 0.3, 1);
    melody(v, at, 0.19, '57 62 66 69 - 66 69 74 - - - - - -', 'horn', 0.21);
    for (const n of [38, 54, 57, 62]) v.sing(at + 1.33, n, 0.116, 1.64, 'bow', 0.32);
    for (const [i, n] of [50, 57, 62, 66, 69, 74, 78, 81].entries()) v.pluck(at + 0.86 + i * 0.08, n, 0.146);
    v.bell(at + 1.37, midi(86), 0.085, 2.5, 0.39);
  } else {
    v.drum(at, midi(38), 0.164, 1.15);
    v.sing(at, 38, 0.16, 3.8, 'bow', -0.24);
    v.sing(at + 0.03, 45, 0.097, 3.2, 'choir', 0.38);
    v.sing(at + 0.14, 53, 0.072, 2.9, 'choir', -0.35);
    melody(v, at, 0.52, '57 - 53 52 50 - - -', 'bow', 0.18);
    for (const [i, n] of [69, 65, 62, 57, 53, 50].entries()) v.pluck(at + i * 0.48, n, 0.118);
  }
}

/** Keep one bar in flight. Boss changes inherit the battle downbeat and phrase position. */
export function startMusic(
  ctx: BaseAudioContext,
  dest: AudioNode,
  theme: MusicTheme,
  preset: Atmosphere | null,
  timers: AudioTimers,
  random: RandomFn,
  onStopped: () => void,
  epoch?: number,
  intensity = 0.35,
) {
  const track = layer(ctx, dest, timers, random, onStopped);
  const now = ctx.currentTime;
  const origin = epoch ?? now + 0.045;
  let section: ReturnType<typeof track.stem> | undefined;
  let strength = clamp01(intensity);
  const rhythmLevel = (n: number) => (theme === 'combat-boss' ? 0.8 : 0.56) + n * 0.54;
  function setIntensity(value: number) {
    const next = clamp01(value);
    if (!section || next === strength) return;
    rampParam(ctx, section.gain, rhythmLevel(next), next > strength ? 0.64 : 1.5);
    strength = next;
  }
  const result = { ...track, theme, preset, origin, entry: origin, setIntensity };
  try {
    if (isBattle(theme)) section = track.stem(rhythmLevel(strength));
    if (theme === 'victory' || theme === 'defeat') {
      track.output.gain.value = 1;
      const play = () => finale(track.voices, Math.max(origin, ctx.currentTime), theme === 'victory');
      if (canSchedule(ctx)) play();
      else track.schedule(play, 0.25);
      return result;
    }
    const scores = {
      combat: battle,
      'combat-boss': standard,
      prep: muster,
      'hub-sakura': gate,
      'hub-twilight': moon,
      exploration: preset === 'twilight' ? lanterns : footpath,
    };
    const score = scores[theme];
    const span = (score.meter * 60) / score.bpm;
    let index = Math.max(0, Math.ceil((now - origin) / span));
    result.entry = origin + index * span;
    // Leave space for contact transients, especially over the doubled boss percussion.
    const level = theme === 'combat-boss' ? 0.76 : theme === 'combat' ? 0.91 : 1.34;
    track.output.gain.setTargetAtTime(level, result.entry, isBattle(theme) ? 0.075 : 0.29);
    function queue() {
      // After tab throttling skip missed bars rather than playing a burst of late notes.
      index = Math.max(index, Math.ceil((ctx.currentTime - origin - 0.025) / span));
      playBar(track.voices, theme, score, index, origin + index * span, section?.voices);
      index++;
      track.schedule(queue, Math.max(0.05, origin + index * span - ctx.currentTime - 0.48));
    }
    if (canSchedule(ctx)) queue();
    else track.schedule(queue, 0.25);
    return result;
  } catch (error) {
    track.stop(true);
    throw error;
  }
}
export type MusicHandle = ReturnType<typeof startMusic>;
