import { type Atmosphere, type AudioTimers, defaultTimers, layer, midi, type RandomFn } from './synth';

export function acousticSpace(mapId: string) {
  if (/astralBridge|tournamentBridge/i.test(mapId)) return 'sky';
  if (/throneHall|academyHall/i.test(mapId)) return 'hall';
  return 'garden';
}

/** Sparse, pure-tonal atmospheric accents (no filtered noise / fan beds). */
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
  function pulse() {
    const t = ctx.currentTime;
    const step = count;
    const side = step % 2 ? 0.56 : -0.56;
    const call = step === nextCall;
    if (call) nextCall += 2 + Math.floor(random() * 2);
    count++;
    if (space === 'hall') {
      v.tone(t, 73.42 * v.vary(0.006), 0.016, 5.2, { attack: 1.9, hold: 1.4, pan: side });
      if (call) {
        const bellNote = day ? (step % 4 === 1 ? 81 : 74) : step % 4 === 1 ? 69 : 62;
        v.bell(t + 0.35, midi(bellNote), 0.018, 4.4, -side);
      }
    } else if (space === 'sky') {
      const root = day ? 62 : 57;
      v.sing(t, root, 0.016, 3.6, 'choir', side);
      if (call)
        for (const [i, interval] of [19, 26, 24].entries())
          v.bell(t + 0.65 * i, midi(root + interval), 0.018, 4.6, i === 1 ? side : -side);
    } else if (day) {
      if (random() < 0.55) {
        if (call) {
          for (const [i, n] of [81, 86, 88].entries()) v.bell(t + i * 0.42, midi(n), 0.018, 2.8, side);
        } else {
          const single = [74, 76, 81, 86][step % 4] ?? 81;
          v.bell(t, midi(single), 0.015, 3.1, side);
        }
      } else {
        const pitch = 2040 * v.vary(0.18);
        for (const [i, offset] of [0, 0.17, 0.28, 0.72].entries()) {
          v.tone(t + offset, pitch * (i === 1 ? 1.33 : 1), 0.014, 0.15, {
            attack: 0.028,
            to: pitch * (i === 1 ? 0.89 : 1.24),
            wave: 'flute',
            pan: side,
          });
        }
      }
    } else {
      const chimeNote = [69, 71, 74, 76][step % 4] ?? 69;
      v.bell(t, midi(chimeNote), 0.016, 3.2, side);
      if (call) {
        const sparkAt = t + 1.15 + v.random() * 1.4;
        v.tone(sparkAt, 440 * v.vary(0.22), 0.012, 0.085, {
          attack: 0.008,
          to: 210,
          wave: 'triangle',
          pan: -side,
        });
      }
    }
    bed.schedule(pulse, 5.1 + random() * 1.9);
  }
  try {
    bed.output.gain.setTargetAtTime(1, ctx.currentTime, 0.42);
    pulse();
  } catch (error) {
    bed.stop(true);
    throw error;
  }
  return { ...bed, atmosphere, space };
}
export type AmbientHandle = ReturnType<typeof startAmbient>;
