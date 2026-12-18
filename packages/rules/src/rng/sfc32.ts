/**
 * Детерминированный генератор sfc32 (Small Fast Counter, PractRand). Состояние — четыре u32 в `GameState.rng`,
 * поэтому сохранение, реплей и мультиплеер воспроизводят те же броски.
 * Функции МУТИРУЮТ переданный `rng`: вызывать только на черновике состояния.
 */
import type { RngState } from '../types/state';

/** Число холостых шагов после посева: перемешивает слабые сиды. */
const WARMUP = 12;

/** cyrb128: строковый сид → четыре 32-битных слова. */
function hashSeed(seed: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export function createRng(seed: string): RngState {
  const rng: RngState = { seed, s: hashSeed(seed) };
  for (let i = 0; i < WARMUP; i++) nextU32(rng);
  return rng;
}

/** Следующее u32 ∈ [0, 2³²). Мутирует `rng.s`. */
export function nextU32(rng: RngState): number {
  let [a, b, c, d] = rng.s;
  const t = (((a + b) | 0) + d) | 0;
  d = (d + 1) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) | 0;
  rng.s = [a >>> 0, b >>> 0, c >>> 0, d >>> 0];
  return t >>> 0;
}
