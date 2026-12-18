/**
 * Общие помощники запросов: поиск существа, шаблона, надетых предметов, уровня, бонуса мастерства.
 */
import { proficiencyBonus } from '../math/abilities';
import type { ContentBundle, CreatureTemplate, ItemDef } from '../types/content';
import type { Ability, EntityId } from '../types/core';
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
  return templateOf(c, content)?.spellcasting?.ability;
}
