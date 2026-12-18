/**
 * Класс доспеха (`01_core_mechanics.md` §3.4, `06_equipment.md` §3).
 * Одна база (лучшая из: доспех или 10 + Ловкость, альтернативные формулы `ac.formula`) + щит + прибавки `ac.add`.
 * Укрытие сюда не входит: его добавляет вызывающий (зависит от атакующего).
 */
import { abilityMod } from '../math/abilities';
import { evaluateValue } from '../math/values';
import { collectModifiers, levelFactor } from '../modifiers/collect';
import type { ArmorInfo, ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameState } from '../types/state';
import { effectiveScore } from './abilities';
import { equippedItem, equippedItems, requireCreature } from './creature';

/** Предел Ловкости по умолчанию: лёгкий — без предела, средний — +2, тяжёлый — 0. */
function dexCap(armor: ArmorInfo): number {
  if (armor.maxDex !== undefined) return armor.maxDex;
  if (armor.category === 'medium') return 2;
  if (armor.category === 'heavy') return 0;
  return Number.POSITIVE_INFINITY;
}

export function acOf(state: GameState, who: EntityId, content: ContentBundle): number {
  const c = requireCreature(state, who);
  const mods = collectModifiers(state, who, content);
  const mod = (a: Parameters<typeof effectiveScore>[2]) => abilityMod(effectiveScore(c, mods, a));
  const dex = mod('dex');

  const armor = equippedItem(state, c, 'body', content)?.def.armor;
  const bases = [armor ? armor.base + Math.min(dex, dexCap(armor)) : 10 + dex];
  for (const { mod: m } of mods) {
    if (m.m !== 'ac' || !m.formula) continue;
    const f = m.formula;
    bases.push(
      f.abilities.reduce(
        (sum, a) => sum + (a === 'dex' ? Math.min(dex, f.maxDex ?? Number.POSITIVE_INFINITY) : mod(a)),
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
