/**
 * Класс доспеха (`01_core_mechanics.md` §3.4, `06_equipment.md` §3).
 * Одна база (лучшая из: доспех, иначе КД стат-блока шаблона, иначе 10 + Ловкость; альтернативные формулы
 * `ac.formula`) + щит + прибавки `ac.add`.
 * Укрытие сюда не входит: его добавляет вызывающий (зависит от атакующего).
 */
import { abilityMod } from '../math/abilities';
import { evaluateValue } from '../math/values';
import { collectModifiers, levelFactor } from '../modifiers/collect';
import type { ArmorInfo, ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameState } from '../types/state';
import { effectiveScore } from './abilities';
import { equippedItem, equippedItems, requireCreature, templateOf } from './creature';

/** Предел Ловкости по умолчанию: лёгкий — без предела, средний — +2, тяжёлый — 0 (Ловкости нет вовсе). */
function dexCap(armor: ArmorInfo): number {
  if (armor.maxDex !== undefined) return armor.maxDex;
  if (armor.category === 'medium') return 2;
  if (armor.category === 'heavy') return 0;
  return Number.POSITIVE_INFINITY;
}

/**
 * Слагаемое Ловкости с пределом. Предел 0 означает «Ловкость не учитывается» (тяжёлый доспех):
 * ни плюс, ни минус. При пределе > 0 отрицательная Ловкость учитывается полностью.
 */
function dexTerm(dex: number, cap: number): number {
  return cap <= 0 ? 0 : Math.min(dex, cap);
}

export function acOf(state: GameState, who: EntityId, content: ContentBundle): number {
  const c = requireCreature(state, who);
  const mods = collectModifiers(state, who, content);
  const mod = (a: Parameters<typeof effectiveScore>[2]) => abilityMod(effectiveScore(c, mods, a));
  const dex = mod('dex');

  const armor = equippedItem(state, c, 'body', content)?.def.armor;
  const statBlock = templateOf(c, content)?.ac?.value;
  const bases = [armor ? armor.base + dexTerm(dex, dexCap(armor)) : (statBlock ?? 10 + dex)];
  for (const { mod: m } of mods) {
    if (m.m !== 'ac' || !m.formula) continue;
    const f = m.formula;
    bases.push(
      f.abilities.reduce(
        (sum, a) => sum + (a === 'dex' ? dexTerm(dex, f.maxDex ?? Number.POSITIVE_INFINITY) : mod(a)),
        f.base,
      ),
    );
  }
  let ac = Math.max(...bases);

  for (const { def } of equippedItems(state, c, content)) ac += def.shield?.bonus ?? 0;
  for (const a of mods) {
    if (a.mod.m === 'ac' && a.mod.add !== undefined) {
      ac += evaluateValue(a.mod.add, { state, content, roles: { self: who } }) * levelFactor(a);
    }
  }
  return ac;
}
