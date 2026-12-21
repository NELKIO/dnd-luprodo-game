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
    const dt = v.random();
    v.tone(t + dt * dt * 0.4, 2360 * v.vary(0.64), g * (1 - dt * 0.66), 0.37 * v.vary(0.5), { pan: v.random() - 0.5 });
  }
}
function glints(v: Voices, t: number, notes: number[], gap = 0.075, g = 0.052) {
  for (const [i, n] of notes.entries()) v.bell(t + gap * i, midi(n), g, 1.14, i % 2 ? 0.31 : -0.28);
}
function impact(v: Voices, t: number, g: number) {
  v.drum(t, 68 * v.vary(0.15), g, 0.36);
  v.noise(t, 3020, g * 0.87, 0.167, { filter: 'lowpass', sweep: 395 });
  wood(v, t + 0.007, 274, g * 0.37);
}
function fire(v: Voices, t: number) {
  v.noise(t, 520, 0.37, 0.78, { attack: 0.07, sweep: 2800, hold: 0.09 });
  v.noise(t + 0.09, 1860, 0.42, 1.24, { filter: 'lowpass', sweep: 175 });
  v.drum(t + 0.085, 48, 0.37, 0.89);
  scatter(v, t + 0.1, 3650, 0.16, 0.81, 11);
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
  rush(v, t, 1070, 0.149, 0.28, -0.43);
  v.tone(t, 1740 * v.vary(), 0.038, 0.31, { attack: 0.045, to: 677, pan: 0.49 });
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
const recipes = {
  swordSlash(v, t) {
    rush(v, t, 634, 0.31, 0.183, -0.34);
    steel(v, t + 0.074, 1115, 0.069);
    v.noise(t + 0.096, 4310, 0.21, 0.091, { sweep: 1380 });
  },
  heavyCleave(v, t) {
    rush(v, t, 281, 0.41, 0.296, -0.45);
    v.drum(t + 0.141, 72, 0.236, 0.32);
    steel(v, t + 0.151, 459, 0.117);
  },
  bluntImpact(v, t) {
    rush(v, t, 345, 0.21, 0.17);
    impact(v, t + 0.081, 0.31);
    scatter(v, t + 0.075, 970, 0.18, 0.084);
  },
  bowShot(v, t) {
    v.tone(t, 293 * v.vary(), 0.155, 0.46, { wave: 'lute', to: 138, glide: 0.074, vibrato: 21 });
    v.tone(t, 491, 0.083, 0.21, { wave: 'harp', to: 376 });
    zip(v, t + 0.034);
  },
  crossbowShot(v, t) {
    wood(v, t, 291, 0.19);
    steel(v, t + 0.013, 812, 0.074);
    wood(v, t + 0.044, 561, 0.12);
    zip(v, t + 0.058);
  },
  throwItem(v, t) {
    for (let i = 0; i < 3; i++) rush(v, t + i * 0.085, 415 + i * 220, 0.21 - i * 0.04, 0.131, i * 0.37 - 0.37);
  },
  beastBite(v, t) {
    growl(v, t);
    wood(v, t + 0.165, 380, 0.21);
    impact(v, t + 0.18, 0.21);
  },
  hit(v, t) {
    impact(v, t, 0.374);
  },
  crit(v, t) {
    impact(v, t, 0.436);
    v.tone(t + 0.012, 91, 0.362, 0.89, { to: 36, glide: 0.19 });
    steel(v, t + 0.02, 587, 0.101);
    glints(v, t + 0.025, [74, 81, 86], 0.058, 0.093);
    scatter(v, t + 0.04, 4360, 0.153, 0.41);
  },
  miss(v, t) {
    rush(v, t, 995, 0.191, 0.164, 0.39);
  },
  shield(v, t) {
    v.drum(t, 136, 0.22, 0.37);
    steel(v, t, 507, 0.14);
    scatter(v, t, 3780, 0.13, 0.2);
  },
  parry(v, t) {
    steel(v, t, 871, 0.119);
    steel(v, t + 0.038, 1229, 0.075);
    rush(v, t, 850, 0.17, 0.144);
  },
  death(v, t) {
    v.tone(t, 137, 0.186, 1.71, { wave: 'bow', cutoff: 612, sweep: 110, to: 44, attack: 0.061 });
    rush(v, t, 294, 0.24, 0.51);
    impact(v, t + 0.31, 0.22);
    scatter(v, t + 0.26, 930, 0.116, 0.39);
  },
  spellFire: fire,
  spellIce(v, t) {
    glass(v, t, 0.048);
    glints(v, t, [78, 81, 88, 93], 0.043);
    scatter(v, t, 5200, 0.171, 0.31);
  },
  spellLightning(v, t) {
    v.noise(t, 4220, 0.407, 0.145, { sweep: 760 });
    scatter(v, t, 2530, 0.31, 0.122, 9);
    for (const [i, dt] of [0.043, 0.29, 0.56].entries()) {
      v.noise(t + dt, 730, 0.429 - i * 0.08, 1.87, { filter: 'lowpass', sweep: 111, q: 5, pan: i % 2 ? 0.48 : -0.33 });
      v.drum(t + dt, 53 + i * 6, 0.29 - i * 0.07, 0.92);
    }
  },
  spellRadiant(v, t) {
    swell(v, t, [50, 57, 62, 69], 'choir');
    glints(v, t + 0.09, [74, 81, 86]);
    rush(v, t, 1080, 0.098, 0.41);
  },
  spellNecrotic(v, t) {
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
    rush(v, t, 914, 0.156, 0.34);
    for (const [i, n] of [57, 64, 69, 76].entries())
      v.tone(t + i * 0.041, midi(n) * 0.63, 0.105, 0.62, {
        wave: 'harp',
        to: midi(n),
        glide: 0.065,
        pan: i * 0.25 - 0.38,
      });
    glints(v, t + 0.115, [83, 88], 0.095);
  },
  spellNature(v, t) {
    v.drum(t, 75, 0.253, 0.95);
    v.noise(t, 427, 0.21, 0.92, { attack: 0.15, sweep: 2670 });
    scatter(v, t + 0.043, 1370, 0.179, 0.5, 13);
    for (let i = 0; i < 4; i++) wood(v, t + 0.038 + i * 0.092, 241 + i * 57, 0.082);
  },
  spellCounter(v, t) {
    rush(v, t, 1300, 0.24, 0.19);
    glass(v, t + 0.083, 0.086);
    v.drum(t + 0.086, 64, 0.31, 0.484);
  },
  spiritualWeapon(v, t) {
    rush(v, t, 720, 0.217, 0.35);
    steel(v, t + 0.134, 734, 0.091);
    glints(v, t + 0.173, [81, 86, 90]);
  },
  wildShape(v, t) {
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
    for (const [i, n] of [50, 57, 62, 66, 73, 76].entries()) v.pluck(t + i * 0.066, n, 0.118);
    glints(v, t + 0.29, [81, 88], 0.084, 0.045);
  },
  buff(v, t) {
    swell(v, t, [50, 57, 62], 'horn', 0.118);
    swell(v, t + 0.13, [66, 69], 'bow', 0.073);
    rush(v, t, 420, 0.124, 0.46);
  },
  step(v, t) {
    step(v, t, -0.14);
    step(v, t + 0.264 * v.vary(0.1), 0.14);
  },
  jump(v, t) {
    rush(v, t, 521, 0.192, 0.32);
    impact(v, t + 0.413, 0.171);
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
    wood(v, t, 171, 0.234);
    scatter(v, t, 1420, 0.25, 0.253, 12);
    fire(v, t + 0.063);
    v.drum(t + 0.24, 41, 0.334, 1.38);
  },
  potionDrink(v, t) {
    wood(v, t, 615, 0.108);
    for (const [i, f] of [429, 212, 336, 193].entries())
      v.tone(t + i * 0.106, f * v.vary(), 0.129, 0.139, { to: f * 2.1, glide: 0.075, attack: 0.016 });
    glints(v, t + 0.429, [78, 81], 0.072, 0.036);
  },
  potionThrow(v, t) {
    zip(v, t);
    glass(v, t + 0.235, 0.067);
    v.noise(t + 0.246, 1790, 0.21, 0.471, { sweep: 620 });
    glints(v, t + 0.28, [74, 81, 90]);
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
    scatter(v, t, 1800, 0.084, 0.232);
    for (const [i, dt] of [0, 0.101, 0.179, 0.234].entries()) wood(v, t + dt, 521 * v.vary(0.24), 0.125 - i * 0.019);
  },
  dialogueAdvance(v, t) {
    v.noise(t, 1430, 0.079, 0.151, { sweep: 3580, attack: 0.028 });
    v.bell(t + 0.026, 659, 0.022, 0.317);
  },
  uiHover(v, t) {
    wood(v, t, 875, 0.024);
  },
  uiClick(v, t) {
    wood(v, t, 427, 0.098);
    wood(v, t + 0.024, 713, 0.044);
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
} satisfies Record<string, (v: Voices, t: number) => void>;

export type SfxKind = keyof typeof recipes;
export const SFX_KINDS = Object.keys(recipes) as SfxKind[];
export const isSfxKind = (x: unknown): x is SfxKind => typeof x === 'string' && Object.hasOwn(recipes, x);
export function effectsChannel(kind: SfxKind) {
  if (/^ui|dialogue|turnStart/.test(kind)) return 'ui';
  return /^(spell|spiritual|wild|heal|buff|crit|parry|shield|levelUp|combatStart|victory|defeat)/.test(kind)
    ? 'magic'
    : 'sfx';
}
export function playSynthSfx(v: Voices, kind: SfxKind, at: number) {
  recipes[kind](v, Math.max(at, v.ctx.currentTime));
}
