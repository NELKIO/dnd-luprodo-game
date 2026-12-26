/**
 * Класс доспеха (`01_core_mechanics.md` §3.4, `06_equipment.md` §3).
 * Одна база (лучшая из: доспех, иначе КД стат-блока шаблона, иначе 10 + Ловкость; альтернативные формулы
 * `ac.formula`) + щит + прибавки `ac.add`.
 * Укрытие сюда не входит: его добавляет вызывающий (зависит от атакующего).
 */
import { isIllusionBypassed } from '../combat/curses6';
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

export function acOf(state: GameState, who: EntityId, content: ContentBundle, attacker?: EntityId): number {
  const c = requireCreature(state, who);
  const bypassIllusion = isIllusionBypassed(state, c, attacker, content);
  const mods = collectModifiers(state, who, content);
  const mod = (a: Parameters<typeof effectiveScore>[2]) => abilityMod(effectiveScore(c, mods, a));
  const dex = mod('dex');

  const polymorphed = mods.some((a) => a.mod.m === 'tag' && a.mod.tags.includes('polymorphed'));
  const wildShaped = c.statuses.some((s) => s.statusId === 'wildShape');
  const beastForm = polymorphed || wildShaped;
  const armor = beastForm ? undefined : equippedItem(state, c, 'body', content)?.def.armor;
  const tpl = templateOf(c, content);
  const statBlock = beastForm ? undefined : tpl?.ac?.value;
  const statusBases: number[] = [];
  const otherBases: number[] = [armor ? armor.base + dexTerm(dex, dexCap(armor)) : (statBlock ?? 10 + dex)];
  for (const a of mods) {
    const m = a.mod;
    if (m.m !== 'ac' || !m.formula) continue;
    const f = m.formula;
    const val = f.abilities.reduce(
      (sum, ab) => sum + (ab === 'dex' ? dexTerm(dex, f.maxDex ?? Number.POSITIVE_INFINITY) : mod(ab)),
      f.base,
    );
    if (polymorphed && a.source.kind === 'status' && a.source.id === 'polymorph') statusBases.push(val);
    else otherBases.push(val);
  }
  let ac = polymorphed && statusBases.length > 0 ? Math.max(...statusBases) : Math.max(...otherBases);

  if (!beastForm) {
    for (const { def } of equippedItems(state, c, content)) ac += def.shield?.bonus ?? 0;
  }
  if (c.summon?.slotLevel !== undefined && tpl?.summonScaling?.acPerSlotAbove) {
    const extra = Math.max(0, c.summon.slotLevel - tpl.summonScaling.baseSlotLevel);
    ac += tpl.summonScaling.acPerSlotAbove * extra;
  }
  for (const a of mods) {
    if (a.mod.m === 'ac' && a.mod.add !== undefined) {
      if (bypassIllusion && a.source.kind === 'status' && a.source.id === 'mirrorImage') continue;
      const roles = a.source.entity !== undefined ? { self: who, source: a.source.entity } : { self: who };
      ac += evaluateValue(a.mod.add, { state, content, roles }) * levelFactor(a);
    }
  }
  return ac;
}
