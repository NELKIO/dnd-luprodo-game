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
  compressor.threshold.value = -13;
  compressor.knee.value = 14;
  compressor.ratio.value = 5;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.21;
  master.connect(compressor);
  // Smooth safety ceiling even for transients faster than the compressor's attack.
  const ceiling = own(ctx.createWaveShaper());
  ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 2048 - 1;
    return Math.abs(x) < 0.72 ? x : Math.sign(x) * (0.72 + 0.23 * Math.tanh((Math.abs(x) - 0.72) / 0.23));
  });
  compressor.connect(ceiling);
  ceiling.connect(ctx.destination);
  const hall = own(ctx.createConvolver());
  hall.buffer = chamber(ctx);
  const cut = own(ctx.createBiquadFilter());
  cut.type = 'highpass';
  cut.frequency.value = 155;
  cut.connect(hall);
  hall.connect(master);
  function channel(wet: number) {
    const dry = own(ctx.createGain());
    dry.gain.value = 0;
    dry.connect(master);
    const send = own(ctx.createGain());
    send.gain.value = wet;
    dry.connect(send);
    send.connect(cut);
    return dry;
  }
  return {
    master,
    music: channel(0.35),
    ambient: channel(0.28),
    sfx: channel(0.12),
    magic: channel(0.48),
    ui: channel(0.055),
    disconnect() {
      for (const node of nodes) node.disconnect();
      hall.buffer = null;
    },
  };
}
export type SynthBus = ReturnType<typeof createSynthBus>;
