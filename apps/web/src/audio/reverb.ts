/** One stereo room per context. Sends are post-fader; the master also mutes the return. */
function chamber(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const size = Math.floor(rate * 2.45);
  const ir = ctx.createBuffer(2, size, rate);
  let seed = 11371;
  for (let side = 0; side < 2; side++) {
    const data = ir.getChannelData(side);
    // Asymmetric stone-wall reflections before the diffuse field. Leave room for the direct attack.
    for (const [i, ms] of [19, 31, 43, 62, 81].entries()) {
      data[Math.floor((rate * (ms + (i % 2 ? -3 : 4) * side)) / 1000)] = 2.8 / (1 + i * 0.6);
    }
    let dark = 0;
    for (let i = Math.floor(rate * 0.035); i < size; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const t = i / rate;
      // Air absorption: the high end decays faster than the hall's body.
      dark += (seed / 2147483648 - 1 - dark) * (0.12 + 0.53 * Math.exp(-4 * t));
      data[i] = (data[i] ?? 0) + dark * Math.min(1, (t - 0.035) * 32) * Math.exp(-2.95 * t);
    }
  }
  return ir;
}

export function createSynthBus(ctx: BaseAudioContext) {
  const nodes: AudioNode[] = [];
  function own<T extends AudioNode>(n: T): T {
    nodes.push(n);
    return n;
  }
  const master = own(ctx.createGain());
  master.gain.value = 0;
  const compressor = own(ctx.createDynamicsCompressor());
  // Keep the first few ms of a sword transient, then catch a crowd of simultaneous impacts.
  compressor.threshold.value = -10;
  compressor.knee.value = 9;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.006;
  compressor.release.value = 0.18;
  master.connect(compressor);
  // WaveShaper clamps its input to ±1. Map ±2 into that domain so hot sums reach
  // the flat part of the knee smoothly, with unity gain below the knee.
  const trim = own(ctx.createGain());
  trim.gain.value = 0.5;
  compressor.connect(trim);
  const ceiling = own(ctx.createWaveShaper());
  ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 1024 - 2;
    return Math.abs(x) < 0.72 ? x : Math.sign(x) * (0.72 + 0.23 * Math.tanh((Math.abs(x) - 0.72) / 0.23));
  });
  trim.connect(ceiling);
  ceiling.connect(ctx.destination);
  const hall = own(ctx.createConvolver());
  hall.buffer = chamber(ctx);
  const cut = own(ctx.createBiquadFilter());
  cut.type = 'highpass';
  cut.frequency.value = 225;
  cut.connect(hall);
  hall.connect(master);
  const presence = own(ctx.createBiquadFilter());
  presence.type = 'peaking';
  presence.frequency.value = 3150;
  presence.Q.value = 0.78;
  presence.gain.value = 0.7;
  presence.connect(master);
  // Duck post-slider, including the music send, never the effects or ambient bed.
  const duck = own(ctx.createGain());
  function channel(wet: number, dest: AudioNode = master, insert?: AudioNode) {
    const dry = own(ctx.createGain());
    dry.gain.value = 0;
    if (insert) dry.connect(insert);
    const post = insert ?? dry;
    post.connect(dest);
    const send = own(ctx.createGain());
    send.gain.value = wet;
    post.connect(send);
    send.connect(cut);
    return dry;
  }
  return {
    master,
    music: channel(0.29, master, duck),
    ambient: channel(0.28),
    sfx: channel(0.1, presence),
    magic: channel(0.31, presence),
    duckMusic(at: number, heavy: boolean) {
      // Retrigger from the current level, not a stack of multiplicative dips.
      // ~95% attack in 24 ms, 98% recovery in 240 ms.
      duck.gain.cancelScheduledValues(at);
      duck.gain.setTargetAtTime(heavy ? 0.6 : 0.71, at, 0.008);
      duck.gain.setTargetAtTime(1, at + 0.065, 0.06);
    },
    resetDuck() {
      duck.gain.cancelScheduledValues(ctx.currentTime);
      duck.gain.setValueAtTime(1, ctx.currentTime);
    },
    ui: channel(0.055),
    disconnect() {
      for (const node of nodes) node.disconnect();
      hall.buffer = null;
    },
  };
}
export type SynthBus = ReturnType<typeof createSynthBus>;
