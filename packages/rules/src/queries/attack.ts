/**
 * Бонус атаки и шанс попадания (для hover-подсказок и ИИ). Без бросков: RNG не трогается.
 */
import { evaluateValue, hasDice } from '../math/values';
import { diceDistribution } from '../rng/dice';
import { type AttackSpec, flatTotal, prepareD20, rollModeOf } from '../rolls/d20';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { RollMod } from '../types/events';
import type { GameState } from '../types/state';
import { acOf } from './ac';

/** Плоский бонус атаки: характеристика + БМ (при владении) + числовые `rollBonus`. Кости (Bless) не входят. */
export function attackBonus(state: GameState, who: EntityId, content: ContentBundle, attack: AttackSpec): number {
  return flatTotal(state, prepareD20(state, { kind: 'attack', who, attack }, content), content);
}

export interface HitChanceOptions {
  /** КД цели вместо расчётного (например, с укрытием). */
  ac?: number;
  advantage?: boolean;
  disadvantage?: boolean;
  /** Ситуативные слагаемые (высота). */
  mods?: RollMod[];
}

/**
 * Вероятность попадания 0..1: натуральная 1 — всегда промах, натуральная ≥ critMin — всегда попадание;
 * преимущество 1 − (1 − p)², помеха p². Кости бонусов (`Bless 1d4`) учитываются точным распределением.
 */
export function hitChance(
  state: GameState,
  attacker: EntityId,
  target: EntityId,
  content: ContentBundle,
  attack: AttackSpec,
  opts: HitChanceOptions = {},
): number {
  const prep = prepareD20(
    state,
    {
      kind: 'attack',
      who: attacker,
      against: target,
      attack,
      ...(opts.advantage ? { advantage: true } : {}),
      ...(opts.disadvantage ? { disadvantage: true } : {}),
      ...(opts.ac !== undefined ? { target: { kind: 'AC', value: opts.ac } } : {}),
    },
    content,
  );
  if (prep.auto === 'fail') return 0;
  if (prep.auto === 'success') return 1;
  const ac = prep.target?.value ?? acOf(state, target, content, attacker);
  const flat = flatTotal(state, prep, content, opts.mods);

  let dist = new Map<number, number>([[0, 1]]);
  for (const b of prep.bonuses) {
    if (!hasDice(b.value)) continue; // уже в flat
    if (typeof b.value === 'object' && 'dice' in b.value) {
      dist = convolve(dist, scale(diceDistribution(b.value.dice), b.factor));
    } else {
      // кость внутри составного выражения — по матожиданию
      const roles = b.source !== undefined ? { self: b.owner, source: b.source } : { self: b.owner };
      dist = shift(dist, evaluateValue(b.value, { state, content, roles }) * b.factor);
    }
  }

  const single = (bonus: number) => {
    let hits = 0;
    for (let v = 2; v <= 20; v++) if (v >= prep.critMin || v + bonus >= ac) hits++;
    return hits / 20;
  };
  const mode = rollModeOf(prep);
  let p = 0;
  for (const [k, pk] of dist) {
    const s = single(flat + k);
    p += pk * (mode === 'advantage' ? 1 - (1 - s) ** 2 : mode === 'disadvantage' ? s * s : s);
  }
  return p;
}

function shift(dist: Map<number, number>, by: number): Map<number, number> {
  return new Map([...dist].map(([v, p]) => [v + by, p]));
}

function scale(dist: Map<number, number>, k: number): Map<number, number> {
  return k === 1 ? dist : new Map([...dist].map(([v, p]) => [v * k, p]));
}

function convolve(a: Map<number, number>, b: Map<number, number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const [va, pa] of a) {
    for (const [vb, pb] of b) out.set(va + vb, (out.get(va + vb) ?? 0) + pa * pb);
  }
  return out;
}
