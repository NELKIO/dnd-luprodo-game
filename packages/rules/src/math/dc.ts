/**
 * Сложность (Сл) из данных — `DcExpr` (документ 11 §3, `01_core_mechanics.md` §3).
 */

import { abilityScore } from '../queries/abilities';
import { creaturePb, requireCreature } from '../queries/creature';
import { spellSaveDc } from '../queries/save';
import type { ContentBundle } from '../types/content';
import type { Ability, DcExpr, DcTier, EntityId, Subject } from '../types/core';
import type { GameState } from '../types/state';
import { abilityMod } from './abilities';

/** Типовые Сл 2024: очень лёгкая 5 … почти невозможная 30. */
export const DC_TIERS: Readonly<Record<DcTier, number>> = {
  veryEasy: 5,
  easy: 10,
  medium: 15,
  hard: 20,
  veryHard: 25,
  nearlyImpossible: 30,
};

export interface DcContext {
  state: GameState;
  content: ContentBundle;
  roles: Partial<Record<Subject, EntityId>>;
  /** Характеристика текущей атаки — для `{ formula: 'weaponMastery' }`. */
  attackAbility?: Ability;
}

function subject(ctx: DcContext, s: Subject | undefined): EntityId {
  const id = ctx.roles[s ?? 'self'];
  if (id === undefined) throw new Error(`rules.error.dcNoSubject: ${s ?? 'self'}`);
  return id;
}

/**
 * - `{ spellSave }` — 8 + мод заклинательной характеристики + БМ (не заклинатель — ошибка);
 * - `{ formula: 'weaponMastery' }` — 8 + мод характеристики атаки (без атаки — лучшая из Силы и Ловкости) + БМ;
 * - `{ formula: 'maneuver' }` — 8 + БМ + лучшая из Силы и Ловкости;
 * - `{ tier }` — `DC_TIERS`.
 */
export function evaluateDc(dc: DcExpr, ctx: DcContext): number {
  if (typeof dc === 'number') return dc;
  if ('tier' in dc) return DC_TIERS[dc.tier];
  if ('spellSave' in dc) {
    const who = subject(ctx, dc.spellSave);
    const value = spellSaveDc(ctx.state, who, ctx.content);
    if (value === undefined) throw new Error(`rules.error.noSpellcasting: ${who}`);
    return value;
  }
  const who = subject(ctx, dc.of);
  const actor = requireCreature(ctx.state, who);
  const pb = creaturePb(actor, ctx.content);
  const mod = (a: Ability) => abilityMod(abilityScore(ctx.state, who, ctx.content, a));
  const best = Math.max(mod('str'), mod('dex'));
  if (dc.formula === 'telekinetic') {
    const ability = actor.telekineticAbility ?? ctx.content.creatures[actor.templateId]?.telekineticAbility ?? 'wis';
    return 8 + pb + mod(ability);
  }
  if (dc.formula === 'dexterity') return 8 + pb + mod('dex');
  if (dc.formula === 'strength') return 8 + pb + mod('str');
  if (dc.formula === 'psionic') return 8 + pb + mod('int');
  if (dc.formula === 'focus') return 8 + mod('wis') + pb;
  if (dc.formula === 'weaponMastery') return 8 + (ctx.attackAbility ? mod(ctx.attackAbility) : best) + pb;
  return 8 + pb + best;
}
