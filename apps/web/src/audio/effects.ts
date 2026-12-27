import type { DamageType } from '@luprodo/rules';
import { finale } from './music';
import { midi, type Voices } from './synth';

// A handful of shared physical gestures. All durations in seconds; pitch scatter stays off tuned chords.
function wood(v: Voices, t: number, hz: number, g: number) {
  const f = hz * v.vary(0.13);
  v.noise(t, 2460, g * 1.5, 0.048, { sweep: 880 });
  v.tone(t, f, g, 0.068, { wave: 'lute', to: f * 0.81 });
  v.tone(t, f * 1.72, g * 0.52, 0.049);
}
function steel(v: Voices, t: number, hz: number, g: number) {
  const f = hz * v.vary(0.041);
  v.noise(t, 3650, g * 1.45, 0.109, { sweep: 1660 });
  for (const [i, r] of [1, 1.48, 2.41, 3.98, 5.63].entries()) {
    v.tone(t + 0.001 * i, f * r, g / (1 + i * 0.51), 1.2 / (1 + i * 0.46), { pan: i % 2 ? -0.22 : 0.22 });
  }
}
function rush(v: Voices, t: number, f: number, g: number, d: number, pan = 0) {
  v.noise(t, f * v.vary(0.14), g, d, { attack: d * 0.36, sweep: f * 4.5, pan, q: 1.75 });
  v.noise(t + d * 0.23, f * 2.7, g * 0.61, d, { attack: d * 0.24, sweep: f * 0.58, pan: -pan });
}
function scatter(v: Voices, t: number, hz: number, g: number, d: number, count = 7) {
  for (let i = 0; i < count; i++) {
    const dt = v.random();
    v.noise(t + d * dt, hz * v.vary(0.56), g * (1 - 0.7 * dt), 0.073 * v.vary(0.61), {
      pan: v.random() - 0.5,
      q: 1.35,
    });
  }
}
function glass(v: Voices, t: number, g: number) {
  v.noise(t, 3910, g * 2.3, 0.21, { sweep: 1410 });
  for (let i = 0; i < 8; i++) {
    const dt = (i + v.random()) / 8;
    v.tone(t + dt * dt * 0.4, 2360 * v.vary(0.64), g * (1 - dt * 0.66), 0.37 * v.vary(0.5), { pan: v.random() - 0.5 });
  }
}
function glints(v: Voices, t: number, notes: number[], gap = 0.075, g = 0.052) {
  for (const [i, n] of notes.entries()) v.bell(t + gap * i, midi(n), g, 1.14, i % 2 ? 0.31 : -0.28);
}
// Stratified strikes: a tight cluster at ignition, isolated stereo embers in the tail.
function crackle(v: Voices, t: number, hz: number, gain: number, span: number) {
  for (let i = 0; i < 8; i++) {
    const dt = ((i + v.random()) / 8) ** 2;
    v.noise(t + span * dt, hz * v.vary(0.41), gain * (1 - 0.56 * dt), 0.036 * v.vary(0.6), {
      attack: 0.0004,
      sweep: hz * 0.4,
      pan: v.random() - 0.5,
    });
  }
}
function clang(v: Voices, t: number, hz: number, g: number) {
  const f = hz * v.vary(0.021);
  v.tone(t, f, g, 0.68, { attack: 0.001, fm: { hz: f * 2.71, depth: f * 4.2, decay: 0.092 } });
  v.tone(t + 0.003, f * 3.19, g * 0.42, 0.39, { pan: 0.24 });
}
function arc(v: Voices, t: number, hz: number, g: number) {
  v.tone(t, hz, g, 0.24, {
    attack: 0.0008,
    to: hz * 0.14,
    glide: 0.086,
    fm: { hz: 731, depth: 3300, decay: 0.12 },
  });
  crackle(v, t, 5250, g * 1.3, 0.16);
}
function eruption(v: Voices, t: number) {
  v.noise(t, 2850, 0.34, 0.31, { attack: 0.002, sweep: 390, saturate: true });
  v.noise(t + 0.031, 880, 0.29, 0.69, { filter: 'lowpass', sweep: 165, saturate: true });
  v.drum(t + 0.014, 49, 0.225, 0.95);
  for (const [i, pan] of [-0.56, 0.59].entries()) {
    v.tone(t + 0.047 + i * 0.042, 162 - 29 * i, 0.117, 0.73, {
      wave: 'bow',
      cutoff: 970,
      sweep: 186,
      to: 73,
      glide: 0.07,
      pan,
    });
  }
  crackle(v, t + 0.018, 3980, 0.22, 0.77);
}
function fizz(v: Voices, t: number, hz: number, span: number) {
  v.noise(t, hz * 5, 0.32, span, { sweep: hz * 12, q: 1.3 });
  for (let i = 0; i < 5; i++) {
    const f = hz * v.vary(0.55);
    v.tone(t + (span * i * i) / 42, f, 0.076, 0.077, { to: f * 1.13, glide: 0.018, pan: v.random() - 0.5 });
  }
}

export interface ImpactFlavor {
  type: DamageType;
  amount: number;
}
// Material-specific aftermath, independent of the attack roll and weapon/cast wind-up.
const impacts: Record<DamageType, (v: Voices, t: number) => void> = {
  slashing(v, t) {
    v.noise(t, 6370, 0.32, 0.17, { sweep: 940, pan: -0.29 });
    v.noise(t + 0.017, 1560, 0.27, 0.18, { sweep: 490, saturate: true, pan: 0.26 });
    clang(v, t + 0.004, 384, 0.144);
    steel(v, t + 0.009, 942, 0.088);
  },
  piercing(v, t) {
    wood(v, t, 565, 0.22);
    v.snap(t + 0.009, 6120, 0.24);
    v.tone(t + 0.013, 418, 0.158, 0.27, { wave: 'lute', to: 199, glide: 0.056, vibrato: 32 });
  },
  bludgeoning(v, t) {
    clang(v, t, 318, 0.18);
    wood(v, t + 0.008, 221, 0.21);
    v.noise(t + 0.015, 1130, 0.32, 0.38, { saturate: true, sweep: 265 });
    crackle(v, t, 2750, 0.27, 0.21);
  },
  fire: eruption,
  cold(v, t) {
    glass(v, t, 0.115);
    glints(v, t + 0.014, [93, 88, 85], 0.041, 0.077);
    crackle(v, t + 0.035, 5930, 0.24, 0.46);
  },
  lightning(v, t) {
    arc(v, t, 2310, 0.18);
    v.drum(t + 0.046, 49, 0.194, 0.79);
    v.snap(t + 0.037, 3810, 0.37, 0.29);
    v.noise(t + 0.051, 1730, 0.41, 0.78, { sweep: 147, saturate: true });
  },
  thunder(v, t) {
    arc(v, t, 856, 0.14);
    for (const [i, dt] of [0, 0.055, 0.16].entries()) {
      v.noise(t + dt, 2640 / (i + 1), 0.39 - i * 0.055, 0.71 + i * 0.32, {
        saturate: true,
        sweep: 122,
        pan: i % 2 ? -0.43 : 0.37,
      });
    }
    v.drop(t + 0.064, 42, 0.216, 1.05);
  },
  radiant(v, t) {
    clang(v, t, 587, 0.16);
    glints(v, t + 0.005, [81, 86, 90, 93], 0.026, 0.096);
    swell(v, t + 0.016, [50, 57, 66], 'choir', 0.069);
  },
  necrotic(v, t) {
    v.bell(t, 196, 0.17, 1.85);
    v.tone(t, 831, 0.12, 0.76, { wave: 'choir', to: 138, cutoff: 3250, sweep: 450 });
    v.noise(t + 0.01, 4580, 0.17, 0.37, { q: 3.6, sweep: 338 });
    v.sing(t + 0.045, 31, 0.109, 0.93, 'choir', -0.29);
  },
  force(v, t) {
    v.tone(t, 1320, 0.18, 0.32, { to: 110, glide: 0.117, fm: { hz: 660, depth: 1850, decay: 0.106 } });
    v.noise(t, 3250, 0.34, 0.34, { sweep: 553 });
    glints(v, t + 0.027, [76, 83, 88], 0.038, 0.086);
  },
  acid(v, t) {
    fizz(v, t, 558, 0.69);
    crackle(v, t, 4610, 0.22, 0.38);
  },
  poison(v, t) {
    fizz(v, t, 251, 0.95);
    v.noise(t, 2220, 0.28, 0.39, { sweep: 363, q: 2 });
  },
  psychic(v, t) {
    v.bell(t, 1175, 0.105, 1.23, -0.38);
    v.tone(t, 1231, 0.106, 1.18, { to: 1178, pan: 0.38 });
    v.noise(t, 1640, 0.23, 0.62, { sweep: 6370, q: 5 });
  },
};
function impact(v: Voices, t: number, damage?: ImpactFlavor, crit = false) {
  // Keep the edge even on a graze. More damage adds body and lowers the pitch, not unbounded gain.
  const weight =
    damage && Number.isFinite(damage.amount) ? Math.min(1, Math.sqrt(Math.max(0, damage.amount) / 24)) : 0.6;
  const power = crit ? 1 : weight;
  v.snap(t, 4610, 0.32 + power * 0.11);
  v.noise(t + 0.004, 1390, 0.2 + power * 0.1, 0.17, { sweep: 425, saturate: true });
  v.drop(t + 0.006, (104 - weight * 43) * v.vary(0.07), 0.175 + power * 0.12, 0.22 + weight * 0.22);
  if (damage) impacts[damage.type](v, t);
  else {
    wood(v, t + 0.011, 354, 0.192);
    crackle(v, t, 3020, 0.19, 0.126);
  }
}
function hinge(v: Voices, t: number, heavy: boolean) {
  wood(v, t, heavy ? 181 : 348, 0.16);
  steel(v, t + 0.036, heavy ? 405 : 765, 0.058);
  const hz = heavy ? 85 : 177;
  for (let i = 0; i < 5; i++) {
    v.tone(t + 0.092 + i * 0.075, hz * (1 + i * 0.12) * v.vary(), 0.098, 0.24, {
      wave: 'sawtooth',
      attack: 0.042,
      cutoff: 1170,
      q: 5,
      to: hz * (1.22 + i * 0.093),
    });
  }
  v.noise(t + 0.07, 539, 0.145, 0.69, { attack: 0.14, sweep: 1250 });
  wood(v, t + 0.52, heavy ? 113 : 217, 0.125);
}
function growl(v: Voices, t: number) {
  v.noise(t, 688, 0.26, 0.44, { attack: 0.046, sweep: 251 });
  for (const f of [73, 81, 123])
    v.tone(t, f * v.vary(), 0.109, 0.54, {
      wave: 'sawtooth',
      attack: 0.032,
      cutoff: 980,
      sweep: 360,
      q: 6,
      to: f * 0.53,
      vibrato: 73,
    });
}
function zip(v: Voices, t: number) {
  rush(v, t, 1250, 0.234, 0.21, -0.48);
  v.noise(t + 0.045, 6330, 0.182, 0.17, { sweep: 2120, pan: 0.38 });
  v.tone(t, 1870 * v.vary(), 0.048, 0.19, { attack: 0.032, to: 1340, pan: -0.52 });
  v.tone(t + 0.058, 1360, 0.053, 0.23, { attack: 0.023, to: 735, pan: 0.55 });
}
function step(v: Voices, t: number, pan: number) {
  const f = 114 * v.vary(0.16);
  v.tone(t, f, 0.077, 0.138, { to: f * 0.61, pan });
  v.noise(t, 515, 0.135, 0.132, { filter: 'lowpass', sweep: 224, pan });
  v.noise(t + 0.042, 1080, 0.064, 0.119, { sweep: 2290, pan });
  scatter(v, t + 0.029, 1670, 0.045, 0.071, 3);
}
function swell(v: Voices, t: number, notes: number[], wave: 'horn' | 'bow' | 'choir', g = 0.097) {
  for (const [i, n] of notes.entries()) v.sing(t + i * 0.065, n, g, 0.66, wave, i % 2 ? 0.34 : -0.28);
}
// Two mirrored arpeggios: the left image contracts to A, the right opens into D.
function blink(v: Voices, t: number) {
  for (const [i, n] of [86, 81, 76, 69].entries()) {
    v.tone(t + i * 0.034, midi(n), 0.088, 0.19, { wave: 'harp', to: midi(n - 5), pan: -0.74 + i * 0.19 });
    v.tone(t + 0.155 + (3 - i) * 0.045, midi(n - 7), 0.083, 0.58, {
      attack: 0.018,
      wave: 'flute',
      to: midi(n),
      glide: 0.044,
      pan: 0.74 - i * 0.19,
    });
  }
  v.bell(t + 0.31, midi(86), 0.051, 0.78, 0.67);
}
function dome(v: Voices, t: number) {
  for (const [i, n] of [50, 57, 64, 69, 74].entries()) {
    v.tone(t + i * 0.017, midi(n) * 0.962, 0.108, 0.83, {
      attack: 0.012,
      wave: 'harp',
      to: midi(n),
      glide: 0.067,
      pan: (i - 2) * 0.26,
    });
  }
  v.bell(t + 0.058, midi(81), 0.071, 1.11);
}
const recipes = {
  teleport: blink,
  status(v, t) {
    v.pluck(t, 65, 0.102, true, -0.16);
    v.pluck(t + 0.074, 61, 0.108, true, 0.16);
    v.tone(t + 0.082, midi(49), 0.064, 0.43, { wave: 'bow', cutoff: 970, sweep: 328 });
  },
  decisiveBonus(v, t) {
    v.pluck(t, 74, 0.112, false, -0.16);
    v.bell(t + 0.041, midi(81), 0.072, 0.64, -0.22);
    v.bell(t + 0.105, midi(90), 0.059, 0.93, 0.22);
  },
  reaction(v, t) {
    v.tone(t, midi(74), 0.085, 0.185, { wave: 'lute', pan: -0.36 });
    v.tone(t + 0.04, midi(81), 0.068, 0.22, { wave: 'harp', pan: 0.36 });
  },
  shield_block(v, t) {
    wood(v, t, 259, 0.175);
    clang(v, t + 0.004, 367, 0.16);
    v.drum(t + 0.009, 99, 0.137, 0.32);
    steel(v, t + 0.021, 735, 0.058);
  },
  swordSlash(v, t) {
    v.snap(t, 5490, 0.33, -0.24);
    rush(v, t, 1020, 0.38, 0.162, -0.42);
    steel(v, t + 0.016, 1245, 0.121);
    v.noise(t + 0.074, 5760, 0.25, 0.127, { sweep: 1380, pan: 0.38 });
  },
  heavyCleave(v, t) {
    clang(v, t, 482, 0.14);
    rush(v, t, 382, 0.438, 0.27, -0.45);
    v.noise(t + 0.013, 4810, 0.31, 0.223, { attack: 0.048, sweep: 730, saturate: true });
    v.drop(t + 0.099, 79, 0.17, 0.33);
  },
  bluntImpact(v, t) {
    wood(v, t, 310, 0.195);
    rush(v, t, 567, 0.38, 0.226, 0.31);
    clang(v, t + 0.042, 382, 0.123);
    v.noise(t + 0.047, 1940, 0.32, 0.231, { sweep: 302, saturate: true });
  },
  bowShot(v, t) {
    v.tone(t, 182, 0.098, 0.067, { attack: 0.067, wave: 'lute', to: 347, glide: 0.072, pan: -0.31 });
    v.snap(t + 0.075, 4920, 0.288);
    v.tone(t + 0.076, 367 * v.vary(), 0.187, 0.49, { wave: 'lute', to: 245, glide: 0.043, vibrato: 19 });
    v.tone(t + 0.076, 1101, 0.089, 0.23, { wave: 'harp', to: 735, glide: 0.041 });
    zip(v, t + 0.107);
  },
  crossbowShot(v, t) {
    v.snap(t, 5810, 0.354);
    wood(v, t, 654, 0.17);
    clang(v, t + 0.013, 924, 0.132);
    v.tone(t + 0.028, 565, 0.154, 0.28, { wave: 'lute', to: 284, glide: 0.036 });
    wood(v, t + 0.044, 261, 0.169);
    zip(v, t + 0.058);
  },
  throwItem(v, t) {
    v.snap(t, 3120, 0.213);
    for (let i = 0; i < 3; i++) rush(v, t + i * 0.085, 670 + i * 289, 0.26 - i * 0.04, 0.131, i * 0.37 - 0.37);
  },
  beastBite(v, t) {
    growl(v, t);
    v.noise(t, 2470, 0.29, 0.37, { sweep: 610, saturate: true });
    v.snap(t + 0.132, 4010, 0.37);
    wood(v, t + 0.139, 417, 0.238);
  },
  immune(v, t) {
    v.snap(t, 5700, 0.21);
    clang(v, t, 1320, 0.12);
    v.tone(t + 0.02, 2210, 0.075, 0.32, { to: 3610, pan: 0.35 });
  },
  resist(v, t) {
    v.noise(t, 860, 0.2, 0.16, { filter: 'lowpass', sweep: 190 });
    wood(v, t + 0.008, 165, 0.11);
    v.drop(t, 78, 0.095, 0.19);
  },
  vulnerable(v, t, damage) {
    impact(v, t, damage);
    glass(v, t + 0.012, 0.079);
    v.drop(t + 0.025, 46, 0.17, 0.38);
  },
  focusHeld(v, t) {
    v.bell(t, 988, 0.088, 0.67);
    v.bell(t + 0.04, 1482, 0.046, 0.42);
  },
  focusBroken(v, t) {
    v.bell(t, 988, 0.078, 0.18);
    glass(v, t + 0.036, 0.104);
    glints(v, t + 0.062, [91, 85, 78, 73], 0.071, 0.052);
    v.tone(t + 0.042, 780, 0.073, 0.4, { to: 247, glide: 0.13 });
  },
  conceal(v, t) {
    v.noise(t, 3740, 0.15, 0.39, { attack: 0.05, sweep: 180, pan: -0.35 });
    v.noise(t + 0.07, 1820, 0.12, 0.32, { sweep: 160, pan: 0.32 });
  },
  reveal(v, t) {
    rush(v, t, 840, 0.18, 0.15);
    v.snap(t + 0.09, 5720, 0.18);
    v.bell(t + 0.1, 1580, 0.064, 0.31);
  },
  spellVoid(v, t) {
    v.snap(t, 3850, 0.17);
    v.tone(t, 320, 0.14, 0.49, { to: 53, pan: -0.35 });
    v.noise(t, 1750, 0.24, 0.44, { sweep: 124, q: 2.1 });
    rush(v, t + 0.14, 710, 0.17, 0.21, 0.42);
  },
  spellMind(v, t) {
    v.snap(t, 4630, 0.17);
    impacts.psychic(v, t);
  },
  spellQuake(v, t) {
    v.snap(t, 3400, 0.2);
    v.drop(t, 46, 0.24, 0.79);
    scatter(v, t, 640, 0.21, 0.54);
    wood(v, t + 0.085, 135, 0.17);
  },
  spellAcid(v, t) {
    v.snap(t, 4290, 0.16);
    fizz(v, t, 458, 0.47);
  },
  solarBlade(v, t) {
    rush(v, t, 1120, 0.31, 0.16);
    steel(v, t + 0.018, 896, 0.096);
    v.bell(t + 0.048, 1570, 0.085, 0.87);
  },
  fireWhip(v, t) {
    rush(v, t, 730, 0.29, 0.13, -0.65);
    v.snap(t + 0.093, 6380, 0.4, 0.62);
    crackle(v, t + 0.091, 3760, 0.23, 0.34);
  },
  eclipseBlade(v, t) {
    clang(v, t, 330, 0.13);
    rush(v, t, 350, 0.32, 0.19, 0.41);
    v.tone(t + 0.04, 179, 0.13, 0.62, { wave: 'choir', to: 61 });
  },
  hit: impact,
  crit(v, t, damage) {
    impact(v, t, damage, true);
    clang(v, t + 0.018, 732, 0.166);
    v.drop(t + 0.051, 39, 0.248, 0.89);
    glints(v, t + 0.052, [74, 81, 86, 90], 0.038, 0.097);
    v.bell(t + 0.175, midi(74), 0.086, 1.46, 0.24);
  },
  miss(v, t) {
    v.noise(t, 4890, 0.179, 0.149, { sweep: 1660, pan: -0.36 });
    rush(v, t, 1190, 0.214, 0.147, 0.54);
    v.tone(t + 0.086, 321, 0.078, 0.122, { wave: 'lute', cutoff: 660, sweep: 265, pan: 0.41 });
  },
  shield(v, t) {
    v.snap(t, 3980, 0.34);
    clang(v, t, 439, 0.192);
    v.drop(t + 0.009, 129, 0.19, 0.36);
    glints(v, t + 0.018, [76, 81], 0.056, 0.093);
  },
  parry(v, t) {
    v.snap(t, 5350, 0.354);
    clang(v, t, 871, 0.18);
    steel(v, t + 0.031, 1320, 0.11);
    v.bell(t + 0.059, 1760, 0.086, 0.7, 0.33);
    rush(v, t, 1190, 0.23, 0.144);
  },
  death(v, t) {
    rush(v, t, 539, 0.28, 0.41);
    v.noise(t + 0.052, 2910, 0.22, 0.45, { sweep: 241 });
    v.drop(t + 0.249, 47, 0.27, 0.78);
    wood(v, t + 0.267, 193, 0.21);
    scatter(v, t + 0.254, 1840, 0.16, 0.34);
    for (const note of [38, 45, 53])
      v.tone(t + 0.26, midi(note), 0.119, 2.06, { wave: 'bow', cutoff: 1540, sweep: 210, attack: 0.036 });
  },
  spellFire(v, t) {
    v.snap(t, 3920, 0.336);
    for (const [i, n] of [38, 45, 50].entries()) {
      v.tone(t + 0.03 * i, midi(n), 0.137, 0.39, {
        attack: 0.073,
        wave: 'bow',
        to: midi(n + 12),
        cutoff: 375,
        sweep: 2410,
        pan: i * 0.34 - 0.34,
      });
    }
    v.noise(t, 840, 0.24, 0.37, { attack: 0.012, sweep: 3830, saturate: true });
    crackle(v, t + 0.013, 4530, 0.19, 0.46);
  },
  spellIce(v, t) {
    v.snap(t, 5890, 0.285);
    glass(v, t, 0.093);
    glints(v, t, [78, 81, 88, 93], 0.043, 0.09);
    v.noise(t, 2090, 0.186, 0.43, { sweep: 6570, q: 1.75 });
  },
  spellLightning(v, t) {
    v.snap(t, 5260, 0.36);
    arc(v, t, 1650, 0.172);
    v.tone(t + 0.029, 167, 0.136, 0.43, { to: 890, fm: { hz: 153, depth: 1370, decay: 0.32 } });
    v.noise(t + 0.059, 1350, 0.198, 0.21, { sweep: 5460 });
    v.drum(t + 0.038, 52, 0.185, 0.65);
  },
  spellRadiant(v, t) {
    v.snap(t, 4730, 0.22);
    glints(v, t, [74, 81, 86], 0.042, 0.115);
    swell(v, t, [50, 57, 66, 69], 'choir', 0.101);
    rush(v, t, 1280, 0.167, 0.33);
  },
  spellNecrotic(v, t) {
    clang(v, t, 329, 0.158);
    v.noise(t, 4180, 0.253, 0.38, { sweep: 1560, q: 2 });
    for (const n of [45, 51, 60])
      v.tone(t, midi(n), 0.126, 1.64, {
        wave: 'choir',
        attack: 0.11,
        to: midi(n - 6),
        cutoff: 1370,
        sweep: 229,
        vibrato: 23,
      });
    v.noise(t, 3500, 0.22, 1.1, { attack: 0.16, sweep: 368, q: 4 });
    v.bell(t + 0.112, 164.81, 0.152, 2.4);
  },
  spellArcane(v, t) {
    v.snap(t, 4310, 0.29);
    v.tone(t, 277, 0.144, 0.32, { to: 880, fm: { hz: 440, depth: 1370, decay: 0.16 } });
    rush(v, t, 1020, 0.226, 0.29);
    for (const [i, n] of [57, 64, 69, 76].entries())
      v.tone(t + i * 0.041, midi(n) * 0.63, 0.105, 0.62, {
        wave: 'harp',
        to: midi(n),
        glide: 0.065,
        pan: i * 0.25 - 0.38,
      });
    glints(v, t + 0.068, [83, 88], 0.072, 0.088);
  },
  spellNature(v, t) {
    v.snap(t, 3310, 0.23);
    v.drop(t, 87, 0.197, 0.51);
    v.noise(t, 690, 0.294, 0.75, { attack: 0.054, sweep: 3490 });
    scatter(v, t + 0.014, 3370, 0.196, 0.46, 9);
    for (let i = 0; i < 4; i++) wood(v, t + 0.038 + i * 0.092, 241 + i * 57, 0.082);
  },
  spellCounter(v, t) {
    v.snap(t, 5130, 0.328);
    v.tone(t, 1175, 0.144, 0.23, { to: 147, glide: 0.08, fm: { hz: 587, depth: 1850, decay: 0.09 } });
    rush(v, t, 1300, 0.24, 0.16);
    glass(v, t + 0.071, 0.106);
    v.drop(t + 0.076, 67, 0.236, 0.42);
  },
  spiritualWeapon(v, t) {
    clang(v, t, 734, 0.146);
    rush(v, t, 970, 0.276, 0.31);
    steel(v, t + 0.087, 1175, 0.095);
    glints(v, t + 0.106, [81, 86, 90], 0.056, 0.082);
  },
  wildShape(v, t) {
    v.snap(t, 3540, 0.311);
    crackle(v, t + 0.025, 2490, 0.198, 0.27);
    growl(v, t);
    v.tone(t + 0.063, 173, 0.146, 1.43, {
      wave: 'choir',
      attack: 0.176,
      to: 422,
      glide: 0.284,
      vibrato: 36,
      cutoff: 1600,
    });
    glints(v, t + 0.212, [64, 71, 76, 83]);
  },
  heal(v, t) {
    v.bell(t, midi(78), 0.103, 0.91);
    for (const [i, n] of [50, 57, 62, 66, 73, 76].entries()) v.pluck(t + i * 0.06, n, 0.127, false, i * 0.15 - 0.38);
    v.sing(t + 0.093, 62, 0.062, 0.64, 'bow', 0.24);
    glints(v, t + 0.23, [81, 88, 90], 0.081, 0.071);
  },
  buff(v, t) {
    v.snap(t, 3890, 0.212);
    glints(v, t, [74, 78, 81], 0.049, 0.082);
    swell(v, t, [50, 57, 62], 'horn', 0.135);
    swell(v, t + 0.13, [66, 69], 'bow', 0.073);
    rush(v, t, 420, 0.124, 0.46);
  },
  step(v, t) {
    step(v, t, -0.14);
    step(v, t + 0.264 * v.vary(0.1), 0.14);
  },
  jump(v, t) {
    rush(v, t, 521, 0.192, 0.32);
    v.drum(t + 0.413, 68, 0.171, 0.36);
    wood(v, t + 0.42, 274, 0.073);
  },
  chestOpen(v, t) {
    hinge(v, t, false);
    glints(v, t + 0.368, [74, 78, 81, 86], 0.093);
    scatter(v, t + 0.45, 3120, 0.064, 0.23);
  },
  doorOpen(v, t) {
    hinge(v, t, true);
    v.drum(t + 0.54, 64, 0.173, 0.58);
  },
  barrelExplode(v, t) {
    v.snap(t, 4550, 0.423);
    wood(v, t, 171, 0.234);
    eruption(v, t + 0.011);
    scatter(v, t + 0.042, 1840, 0.25, 0.39, 9);
    v.drop(t + 0.132, 41, 0.213, 1.17);
  },
  potionDrink(v, t) {
    v.snap(t, 3220, 0.169);
    v.bell(t, 1590, 0.076, 0.38);
    wood(v, t, 615, 0.133);
    for (const [i, f] of [429, 212, 336, 193].entries())
      v.tone(t + i * 0.106, f * v.vary(), 0.129, 0.139, { to: f * 2.1, glide: 0.075, attack: 0.016 });
    glints(v, t + 0.39, [78, 81], 0.072, 0.067);
  },
  potionThrow(v, t) {
    zip(v, t);
    v.snap(t + 0.23, 5610, 0.317);
    glass(v, t + 0.235, 0.108);
    fizz(v, t + 0.246, 389, 0.39);
    glints(v, t + 0.28, [74, 81, 90], 0.063, 0.084);
  },
  lootPickup(v, t) {
    steel(v, t, 1280, 0.047);
    glints(v, t + 0.023, [83, 88], 0.055, 0.036);
  },
  equip(v, t) {
    rush(v, t, 429, 0.162, 0.173);
    wood(v, t + 0.09, 249, 0.106);
    steel(v, t + 0.097, 822, 0.052);
  },
  diceRoll(v, t) {
    for (const [i, dt] of [0, 0.101, 0.179, 0.234, 0.271].entries()) {
      wood(v, t + dt, 521 * v.vary(0.19), 0.119 - i * 0.018);
      v.tone(t + dt + 0.008 * v.vary(0.44), 1380 * v.vary(0.14), 0.059 - i * 0.009, 0.049, {
        wave: 'harp',
        pan: i * 0.16 - 0.32,
      });
    }
  },
  dialogueAdvance(v, t) {
    v.noise(t, 1430, 0.079, 0.151, { sweep: 3580, attack: 0.028 });
    v.bell(t + 0.026, 659, 0.022, 0.317);
  },
  uiHover(v, t) {
    wood(v, t, 875, 0.024);
  },
  uiClick(v, t) {
    wood(v, t, 427, 0.078);
    v.tone(t + 0.019, midi(81), 0.036, 0.14, { wave: 'harp', cutoff: 2100, sweep: 860 });
  },
  uiTab(v, t) {
    v.noise(t, 1670, 0.085, 0.112, { attack: 0.016, sweep: 3610 });
    wood(v, t + 0.031, 784, 0.061);
  },
  uiSpellSelect(v, t) {
    wood(v, t, 510, 0.052);
    glints(v, t + 0.017, [78, 85], 0.062, 0.03);
  },
  uiError(v, t) {
    wood(v, t, 183, 0.089);
    wood(v, t + 0.105, 132, 0.078);
  },
  checkSuccess(v, t) {
    glints(v, t + 0.12, [74, 78, 81]);
  },
  checkFail(v, t) {
    v.pluck(t + 0.113, 53, 0.122, true);
    v.pluck(t + 0.226, 48, 0.116, true);
  },
  turnStart(v, t) {
    v.bell(t, 587, 0.062, 0.82);
    v.bell(t + 0.064, 880, 0.038, 0.71);
  },
  combatStart(v, t) {
    v.drum(t, 68, 0.323, 0.7);
    v.drum(t + 0.176, 50, 0.354, 1.1);
    swell(v, t + 0.154, [50, 57, 62], 'horn', 0.129);
  },
  levelUp(v, t) {
    swell(v, t, [50, 57, 66], 'bow');
    for (const [i, n] of [62, 66, 69, 74, 78, 81].entries()) v.pluck(t + i * 0.087, n, 0.14);
    glints(v, t + 0.396, [81, 86, 90]);
  },
  victory(v, t) {
    finale(v, t, true);
  },
  defeat(v, t) {
    finale(v, t, false);
  },
} satisfies Record<string, (v: Voices, t: number, damage?: ImpactFlavor) => void>;

export type SfxKind = keyof typeof recipes;
export const SFX_KINDS = Object.keys(recipes) as SfxKind[];
export const isSfxKind = (x: unknown): x is SfxKind => typeof x === 'string' && Object.hasOwn(recipes, x);
export function effectsChannel(kind: SfxKind) {
  if (/^ui|dialogue|turnStart/.test(kind)) return 'ui';
  return /^(spell|spiritual|wild|heal|buff|crit|parry|shield|immune|focus|solar|eclipse|levelUp|combatStart|victory|defeat|teleport|decisiveBonus)/.test(
    kind,
  )
    ? 'magic'
    : 'sfx';
}
/** Performance details do not change the legacy event-to-kind contract. */
export interface SfxDetail {
  action?: string;
  circle?: number;
  reaction?: boolean;
  blink?: boolean;
}
export function playSynthSfx(v: Voices, kind: SfxKind, at: number, damage?: ImpactFlavor, detail?: SfxDetail) {
  const t = Math.max(at, v.ctx.currentTime);
  const action = detail?.action ?? '';
  if (detail?.blink) blink(v, t);
  else if (/^(shield|initiateShield|wallOfForce|forcecage|globeOfInvulnerability|resilientSphere)$/i.test(action))
    dome(v, t);
  else recipes[kind](v, t, damage);
  if (detail?.reaction) recipes.reaction(v, t);
  if (kind === 'spellFire' && /fireball|meteor|fireStorm|incendiaryCloud/i.test(action)) {
    // Charge only. The pressure wave is keyed to damage at notifyImpact, not to the cast animation.
    v.sing(t + 0.02, 38, 0.122, 0.32, 'horn', -0.23);
    v.sing(t + 0.08, 45, 0.108, 0.29, 'horn', 0.23);
  }
  const circle = Math.min(8, Math.max(0, detail?.circle ?? 0));
  if (circle >= 2 && kind.startsWith('spell') && !detail?.blink) {
    // Scale resonance and duration, never multiply the output gain by spell level.
    const root = kind === 'spellNecrotic' ? 45 : kind === 'spellArcane' ? 57 : 50;
    v.tone(t + 0.025, midi(root), 0.081, 0.19 + circle * 0.068, { wave: 'bow', cutoff: 1340, sweep: 405 });
    if (circle >= 5) v.sing(t + 0.06, root + 7, 0.063, 0.24 + circle * 0.043, 'choir', 0.29);
    if (circle >= 7) v.bell(t + 0.113, midi(root + 24), 0.049, 1.29, -0.36);
  }
}
