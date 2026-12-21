import { type Atmosphere, type AudioTimers, defaultTimers, layer, midi, type RandomFn, type Voices } from './synth';

export function acousticSpace(mapId: string) {
  if (/astralBridge|tournamentBridge/i.test(mapId)) return 'sky';
  if (/throneHall|academyHall/i.test(mapId)) return 'hall';
  return 'garden';
}

function embers(v: Voices, at: number, strength: number) {
  v.noise(at, 560, 0.073 * strength, 3.5, { filter: 'lowpass', attack: 0.76, hold: 1.55, pan: -0.41 });
  for (let i = 0; i < 6; i++) {
    const t = at + v.random() * 3.7;
    v.noise(t, 2350 * v.vary(0.6), 0.042 * strength * v.vary(0.6), 0.089, { sweep: 650, pan: -0.36 });
    if (i % 3 === 0) v.tone(t, 460 * v.vary(0.42), 0.012 * strength, 0.07, { to: 143, pan: -0.35 });
  }
}

/** Overlapping gusts, not an endlessly repeating bed. Separate voices drift across the stereo field. */
export function startAmbient(
  ctx: BaseAudioContext,
  dest: AudioNode,
  atmosphere: Atmosphere,
  timers: AudioTimers = defaultTimers,
  random: RandomFn = Math.random,
  onStopped?: () => void,
  mapId = '',
) {
  const bed = layer(ctx, dest, timers, random, onStopped);
  const v = bed.voices;
  const space = acousticSpace(mapId);
  const day = atmosphere === 'sakura';
  let count = 0;
  let nextCall = 1;
  function gust() {
    const t = ctx.currentTime;
    const side = count % 2 ? 0.59 : -0.59;
    const call = count === nextCall;
    if (call) nextCall += 2 + Math.floor(random() * 3);
    count++;
    const base = space === 'hall' ? 184 : space === 'sky' ? 1310 : day ? 790 : 426;
    v.noise(t, base * v.vary(0.4), day ? 0.086 : 0.112, 5.3, {
      attack: 1.8,
      hold: 1.75,
      pan: side,
      sweep: base * v.vary(0.5),
      q: 0.76,
    });
    if (space === 'hall') {
      v.tone(t, 73.42 * v.vary(0.006), 0.022, 5.6, { attack: 2, hold: 1.6, pan: side });
      v.noise(t, 222, 0.073, 5, { attack: 2.1, hold: 1.4, q: 6, pan: -side });
      embers(v, t, 1);
    } else if (space === 'sky') {
      v.noise(t, 550, 0.075, 5.8, { attack: 2, hold: 1, sweep: 2200, q: 3.2, pan: -side });
      const n = day ? 62 : 57;
      v.sing(t, n, 0.022, 3.54, 'choir', side);
      if (call)
        for (const [i, step] of [19, 26, 24].entries())
          v.bell(t + 0.65 * i, midi(n + step), 0.025, 4.7, i === 1 ? side : -side);
    } else if (day) {
      v.noise(t, 1810, 0.029, 4.2, { attack: 1.2, hold: 1.48, sweep: 2840, pan: -side });
      if (call) {
        if (random() < 0.47) {
          for (const [i, n] of [81, 86, 88].entries()) v.bell(t + i * 0.39, midi(n), 0.022, 2.4, side);
        } else {
          const pitch = 2160 * v.vary(0.21);
          for (const [i, offset] of [0, 0.164, 0.26, 0.67].entries()) {
            v.tone(t + offset, pitch * (i === 1 ? 1.35 : 1), 0.012, 0.14, {
              attack: 0.028,
              to: pitch * (i === 1 ? 0.87 : 1.26),
              wave: 'flute',
              pan: side,
            });
          }
        }
      }
    } else {
      embers(v, t, 0.52);
      for (let i = 0; i < 8; i++)
        v.noise(t + 0.074 * i + (i >= 4 ? 0.52 : 0), 3890, 0.041, 0.068, {
          attack: 0.009,
          q: 29,
          sweep: 4110,
          pan: side,
        });
    }
    bed.schedule(gust, 3.25 + random() * 0.72);
  }
  try {
    bed.output.gain.setTargetAtTime(1, ctx.currentTime, 0.42);
    gust();
  } catch (error) {
    bed.stop(true);
    throw error;
  }
  return { ...bed, atmosphere, space };
}
export type AmbientHandle = ReturnType<typeof startAmbient>;
