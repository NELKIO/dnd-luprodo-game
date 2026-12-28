/**
 * Общие помощники запросов: поиск существа, шаблона, надетых предметов, уровня, бонуса мастерства.
 */
import { inNullField } from '../combat/antimagic';
import { proficiencyBonus } from '../math/abilities';
import type { ActionDef, ContentBundle, CreatureTemplate, ItemDef, WeaponInfo } from '../types/content';
import type { Ability, EntityId, FeatureId } from '../types/core';
import type { Creature, EquipSlot, GameState } from '../types/state';

/** Порядок обхода слотов (детерминированный порядок модификаторов). */
export const EQUIP_SLOTS: readonly EquipSlot[] = [
  'head',
  'cloak',
  'body',
  'hands',
  'feet',
  'neck',
  'ring1',
  'ring2',
  'mainHand',
  'offHand',
  'ranged',
];

export function requireCreature(state: GameState, who: EntityId): Creature {
  const c = state.entities[who];
  if (!c) throw new Error(`rules.error.noEntity: ${who}`);
  return c;
}

export function templateOf(c: Creature, content: ContentBundle): CreatureTemplate | undefined {
  return content.creatures[c.templateId];
}

export interface EquippedItem {
  slot: EquipSlot;
  itemId: string;
  def: ItemDef;
}

export function equippedItem(
  state: GameState,
  c: Creature,
  slot: EquipSlot,
  content: ContentBundle,
): EquippedItem | undefined {
  const itemId = c.equipment[slot];
  if (itemId === undefined) return undefined;
  const inst = state.items[itemId];
  const def = inst ? content.items[inst.defId] : undefined;
  return def ? { slot, itemId, def } : undefined;
}

/** Все надетые предметы; экземпляр в двух слотах (двуручное оружие) учитывается один раз. */
export function equippedItems(state: GameState, c: Creature, content: ContentBundle): EquippedItem[] {
  const seen = new Set<string>();
  const out: EquippedItem[] = [];
  for (const slot of EQUIP_SLOTS) {
    const it = equippedItem(state, c, slot, content);
    if (it && !seen.has(it.itemId)) {
      seen.add(it.itemId);
      out.push(it);
    }
  }
  return out;
}

export function characterLevel(c: Creature): number {
  return c.classes.reduce((sum, cl) => sum + cl.level, 0);
}

/** Бонус мастерства: по сумме уровней классов, у существ без классов — по CR шаблона. */
export function creaturePb(c: Creature, content: ContentBundle): number {
  if (c.summon?.proficiency !== undefined) return c.summon.proficiency;
  const level = characterLevel(c);
  if (level > 0) return proficiencyBonus(level);
  const cr = templateOf(c, content)?.cr ?? 0;
  return proficiencyBonus(Math.max(1, Math.ceil(cr)));
}

/** Заклинательная характеристика: класс (или подкласс) из `classId`/первый заклинатель, иначе шаблон монстра. */
export function spellcastingAbility(c: Creature, content: ContentBundle, classId?: string): Ability | undefined {
  for (const cl of c.classes) {
    if (classId !== undefined && cl.classId !== classId) continue;
    const ability =
      content.classes[cl.classId]?.spellcasting?.ability ??
      (cl.subclassId !== undefined ? content.subclasses[cl.subclassId]?.spellcasting?.ability : undefined);
    if (ability) return ability;
  }
  return templateOf(c, content)?.spellcasting?.ability ?? (c.features.includes('infernalLegacy') ? 'cha' : undefined);
}

/** Фичи существа: собственные + выданные уровнями классов/подклассов. */
export function featuresOf(c: Creature, content: ContentBundle): FeatureId[] {
  const out = new Set<FeatureId>([...c.features, ...(c.epicBoonIds ?? [])]);
  for (const cl of c.classes) {
    const lists = [content.classes[cl.classId]?.levels, cl.subclassId ? content.subclasses[cl.subclassId]?.levels : []];
    for (const levels of lists) {
      for (const lvl of levels ?? []) {
        if (lvl.level > cl.level) continue;
        for (const g of lvl.grants ?? []) if ('feature' in g) out.add(g.feature);
      }
    }
  }
  return [...out];
}

export function hasFeature(c: Creature, id: FeatureId): boolean {
  return c.features.includes(id) || c.epicBoonIds?.includes(id) === true;
}

/** A cap belongs to the source of the increase, not to the character globally. */
export function abilityIncreaseCap(
  source: 'epicBoon' | 'primalChampion' | 'bodyAndMind' | 'ordinary',
  ability: Ability,
): number {
  if (source === 'epicBoon') return 30;
  if (source === 'primalChampion' && (ability === 'str' || ability === 'con')) return 25;
  if (source === 'bodyAndMind' && (ability === 'dex' || ability === 'wis')) return 25;
  return 20;
}

/** Free preparations only replace a slot at their printed level. */
export function spellSlotCost(c: Creature, def: ActionDef, level = def.spell?.level): 0 | 1 {
  if (!level) return 0;
  if (level !== def.spell?.level) return 1;
  if ((level === 1 || level === 2) && c.spellMastery?.[level] === def.id) return 0;
  if (level === 3 && c.signatureSpells?.includes(def.id) && !c.usage?.[`shortRest|signature:${def.id}`]) return 0;
  if (Object.values(c.mysticArcanum ?? {}).includes(def.id)) return 0;
  return 1;
}

export function availableSpellLevels(c: Creature, def: ActionDef): number[] {
  const base = def.spell?.level;
  if (!base) return [];
  if (Object.values(c.mysticArcanum ?? {}).includes(def.id))
    return c.resources[`mysticArcanum${base}`]?.current ? [base] : [];
  const levels: number[] = [];
  for (let i = base; i <= 9; i++)
    if (!spellSlotCost(c, def, i) || (c.resources.spellSlot?.byLevel?.[i - 1] ?? 0) > 0) levels.push(i);
  return levels;
}

export function hasBeastSpells(c: Creature, content: ContentBundle, spell?: ActionDef['spell']): boolean {
  if (spell?.materialConsumed || spell?.materialCostGp) return false;
  return (
    c.classes.some((cl) => cl.classId === 'druid' && cl.level >= 18) || featuresOf(c, content).includes('beastSpells')
  );
}

/** Действуют ли Боевые искусства монаха (есть фича `martialArts`, нет доспехов и щита). */
export function hasMartialArts(state: GameState, c: Creature, content: ContentBundle): boolean {
  if (!featuresOf(c, content).includes('martialArts')) return false;
  if (equippedItem(state, c, 'body', content)?.def.armor) return false;
  if (equippedItems(state, c, content).some((it) => it.def.shield !== undefined || it.def.kind === 'shield'))
    return false;
  return true;
}

/** Подходит ли оружие для Боевых искусств монаха: простое оружие или лёгкое рукопашное (2024). */
export function isMonkWeapon(w: WeaponInfo | undefined): boolean {
  if (!w) return false;
  return w.category === 'simple' || (w.range === 'melee' && w.properties.includes('light'));
}

/** Кость Боевых искусств 2024 по уровню монаха (`1d6` → `1d8` на 5 ур., `1d10` на 11, `1d12` на 17). */
export function martialArtsDie(c: Creature): string {
  const lvl = c.classes.find((cl) => cl.classId === 'monk')?.level ?? characterLevel(c);
  if (lvl >= 17) return '1d12';
  if (lvl >= 11) return '1d10';
  if (lvl >= 5) return '1d8';
  return '1d6';
}

/** Действует ли Дубинка (`shillelagh`) на это рукопашное оружие (посох/дубинка). */
export function hasShillelaghWeapon(c: Creature, w: WeaponInfo | undefined, state?: GameState): boolean {
  if (state && inNullField(state, c.pos, c.size)) return false;
  if (w?.range !== 'melee') return false;
  if (w.kind !== 'quarterstaff' && w.kind !== 'club') return false;
  return c.statuses.some((s) => s.statusId === 'shillelagh');
}

/** Кость урона Дубинки 2024 по уровню персонажа (`1d8` → `1d10` на 5 ур., `1d12` на 11, `2d6` на 17). */
export function shillelaghDie(c: Creature): string {
  const lvl = characterLevel(c);
  if (lvl >= 17) return '2d6';
  if (lvl >= 11) return '1d12';
  if (lvl >= 5) return '1d10';
  return '1d8';
}

/** Круг и число ячеек Магии договора по уровню класса-договорщика (D&D 2024). */
export function pactSlotSpec(classLevel: number): { level: number; count: number } {
  const level = classLevel >= 9 ? 5 : classLevel >= 7 ? 4 : classLevel >= 5 ? 3 : classLevel >= 3 ? 2 : 1;
  const count = classLevel >= 17 ? 4 : classLevel >= 11 ? 3 : classLevel >= 2 ? 2 : 1;
  return { level, count };
}

/** Есть ли у существа класс с Магией договора (`progression: 'pact'`); возвращает наибольший авто-круг договора. */
export function pactSlotLevel(c: Creature, content: ContentBundle): number | undefined {
  let best: number | undefined;
  for (const cl of c.classes) {
    if (content.classes[cl.classId]?.spellcasting?.progression === 'pact' && cl.level > 0) {
      const lvl = pactSlotSpec(cl.level).level;
      best = best === undefined ? lvl : Math.max(best, lvl);
    }
  }
  return best;
}

/** Круг ячейки по умолчанию: явный `chosen`, иначе минимальный доступный для Магии договора (авто-круг), иначе круг заклинания. */
export function defaultSpellSlotLevel(c: Creature, def: ActionDef, content: ContentBundle, chosen?: number): number {
  if (chosen !== undefined) return chosen;
  const base = def.spell?.level ?? 1;
  const slots = c.resources.spellSlot?.byLevel;
  if (
    (def.id === 'mistyStep' && c.resources.mistyWanderer?.current) ||
    (def.id === 'huntersMark' && c.resources.huntersMarkFree?.current) ||
    (def.id === 'summonFey' && c.resources.feyReinforcements?.current) ||
    !spellSlotCost(c, def, base) ||
    ((def.spell?.level === 6 || def.spell?.level === 7 || def.spell?.level === 8 || def.spell?.level === 9) &&
      c.mysticArcanum?.[def.spell.level] === def.id) ||
    (def.id === 'divineSmite' && c.resources.paladinsSmiteFree?.current)
  )
    return base;
  if (slots && (slots[base - 1] ?? 0) > 0) return base;
  const pact = pactSlotLevel(c, content);
  if (pact !== undefined) {
    if (slots) {
      for (let lvl = base; lvl <= slots.length; lvl++) {
        if ((slots[lvl - 1] ?? 0) > 0) return lvl;
      }
    }
    return Math.max(base, pact);
  }
  return base;
}
