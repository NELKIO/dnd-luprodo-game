import type { ActionDef, Condition, ContentBundle, CreatureTemplate, Effect, Modifier, Rarity } from '@luprodo/rules';
import type { CharacterDraft } from './builder';

export const ATTUNEMENT_LIMIT = 3;
type Family = 'weapon' | 'armor' | 'shield' | 'boots' | 'wand';
export interface MagicItem {
  id: string;
  rarity: Exclude<Rarity, 'artifact'>;
  attunement: boolean;
  family?: Family;
  armor?: number;
  protection?: number;
  spellAttack?: number;
  strike?: { range: 'melee' | 'ranged'; bonus: number; dice?: string; type?: 'fire' | 'cold' | 'radiant' };
  charges?: number;
  consumable?: boolean;
  healing?: number;
  variants?: readonly MagicItem[];
}

// 25 families. Each enhancement tier has its own persistent ID and rarity.
export const MAGIC_ITEMS: readonly MagicItem[] = [
  {
    id: 'weaponPlus1',
    rarity: 'uncommon',
    family: 'weapon',
    attunement: false,
    strike: { range: 'melee', bonus: 1 },
    variants: [
      { id: 'weaponPlus2', rarity: 'rare', family: 'weapon', attunement: false, strike: { range: 'melee', bonus: 2 } },
      {
        id: 'weaponPlus3',
        rarity: 'veryRare',
        family: 'weapon',
        attunement: false,
        strike: { range: 'melee', bonus: 3 },
      },
    ],
  },
  {
    id: 'flameTongue',
    rarity: 'rare',
    family: 'weapon',
    attunement: true,
    strike: { range: 'melee', bonus: 0, dice: '2d6', type: 'fire' },
  },
  {
    id: 'frostBrand',
    rarity: 'veryRare',
    family: 'weapon',
    attunement: true,
    strike: { range: 'melee', bonus: 0, dice: '1d6', type: 'cold' },
  },
  {
    id: 'starArcBow',
    rarity: 'legendary',
    attunement: true,
    strike: { range: 'ranged', bonus: 2, dice: '1d8', type: 'radiant' },
  },
  { id: 'armorPlus1', rarity: 'rare', family: 'armor', attunement: false, armor: 1 },
  { id: 'armorPlus2', rarity: 'veryRare', family: 'armor', attunement: false, armor: 2 },
  { id: 'shieldPlus1', rarity: 'uncommon', family: 'shield', attunement: false, armor: 1 },
  { id: 'shieldPlus2', rarity: 'rare', family: 'shield', attunement: false, armor: 2 },
  { id: 'cloakOfProtection', rarity: 'uncommon', attunement: true, protection: 1 },
  { id: 'ringOfProtection', rarity: 'rare', attunement: true, protection: 1 },
  { id: 'amuletOfHealth', rarity: 'rare', attunement: true },
  { id: 'bracersOfDefense', rarity: 'rare', attunement: true },
  { id: 'bootsOfSpeed', rarity: 'rare', family: 'boots', attunement: true },
  { id: 'wingedBoots', rarity: 'rare', family: 'boots', attunement: true },
  { id: 'beltOfHillGiantStrength', rarity: 'rare', attunement: true },
  {
    id: 'wandOfTheWarMagePlus1',
    rarity: 'uncommon',
    family: 'wand',
    attunement: true,
    spellAttack: 1,
    variants: [{ id: 'wandOfTheWarMagePlus2', rarity: 'rare', family: 'wand', attunement: true, spellAttack: 2 }],
  },
  { id: 'academyGrimoire', rarity: 'rare', attunement: true, spellAttack: 1 },
  { id: 'wandOfMagicMissiles', rarity: 'uncommon', attunement: false, charges: 7 },
  { id: 'ringOfSpellStoring', rarity: 'rare', attunement: true, charges: 5 },
  { id: 'pearlOfPower', rarity: 'uncommon', attunement: true, charges: 1 },
  { id: 'potionOfHealing', rarity: 'common', attunement: false, consumable: true, charges: 1, healing: 2 },
  { id: 'potionOfGreaterHealing', rarity: 'uncommon', attunement: false, consumable: true, charges: 1, healing: 4 },
  { id: 'potionOfSuperiorHealing', rarity: 'rare', attunement: false, consumable: true, charges: 1, healing: 8 },
  { id: 'potionOfSupremeHealing', rarity: 'veryRare', attunement: false, consumable: true, charges: 1, healing: 10 },
  { id: 'spellScroll', rarity: 'common', attunement: false, consumable: true, charges: 1 },
];
export const MAGIC_ITEM_OPTIONS = MAGIC_ITEMS.flatMap((item) => [item, ...(item.variants ?? [])]);
const items = new Map(MAGIC_ITEM_OPTIONS.map((item) => [item.id, item]));
export function selectedRelics(ids: readonly string[] = []) {
  return ids.flatMap((id) => items.get(id) ?? []);
}
export function attunementCount(ids: readonly string[] = []) {
  return selectedRelics(ids).filter((item) => item.attunement).length;
}
export function magicItemError(ids: unknown) {
  if (ids === undefined) return;
  if (!Array.isArray(ids) || ids.length > items.size) return 'invalid';
  const relics = selectedRelics(ids);
  if (relics.length !== ids.length) return 'invalid';
  if (attunementCount(ids) > ATTUNEMENT_LIMIT) return 'attunementLimit';
  const equipment = relics.filter((item) => !item.consumable);
  if (new Set(equipment.map((item) => item.family ?? item.id)).size !== equipment.length) return 'conflict';
}

export const relicKey = (id: string) => `relic:${id}`;
/** The execution layout is not part of an item's persistent identity. */
export function relicId(defId: string) {
  return defId.replace(/^relic:pearlOfPower:(?:\d+(?:-\d+){0,2})?$/, 'relic:pearlOfPower');
}

const relicText: Record<string, [string, string, string, string]> = {
  spellScroll: [
    'Spell Scroll',
    'Свиток заклинания',
    'Cast Magic Missile at level 1 without spending a spell slot. The scroll is consumed.',
    'Сотворите «Волшебную стрелу» I круга без ячейки. Свиток расходуется.',
  ],
  pearlOfPower: [
    'Pearl of Power',
    'Жемчужина силы',
    'Recover one expended spell slot of level 3 or lower.',
    'Восстановите одну потраченную ячейку не выше III круга.',
  ],
  wandOfMagicMissiles: [
    'Wand of Magic Missiles',
    'Жезл волшебных стрел',
    'Spend a charge to cast Magic Missile. Charges return after a Long Rest.',
    'Потратьте заряд, чтобы сотворить «Волшебную стрелу». Заряды восстанавливаются после долгого отдыха.',
  ],
  ringOfSpellStoring: [
    'Ring of Spell Storing',
    'Кольцо хранения заклинаний',
    'Cast a stored Magic Missile. Spent charges do not recharge.',
    'Сотворите сохранённую «Волшебную стрелу». Потраченные заряды не восстанавливаются.',
  ],
};
export const healingFormula = (n: number) => `${n}d4+${n === 10 ? 20 : n}`;
const noArmor: Condition = { p: 'armor', who: 'self', is: 'none' };
const shield: Condition = { p: 'wielding', who: 'self', shield: true };

/** An enchantment needs a compatible base item. Keep dormant choices when swapping gear. */
export function relicActive(item: MagicItem, d: CharacterDraft, content: ContentBundle) {
  const eq = d.equipment;
  if (item.family === 'armor') return !!eq.body;
  if (item.family === 'shield') return !!content.items[eq.offHand ?? '']?.shield;
  if (item.id === 'bracersOfDefense') return !eq.body && !content.items[eq.offHand ?? '']?.shield;
  if (item.id === 'starArcBow') return content.items[eq.ranged ?? '']?.weapon?.ammo === 'arrow';
  if (item.family === 'weapon') return !!eq.mainHand;
  return true;
}

function modifiers(item: MagicItem): Modifier[] {
  const mods: Modifier[] = [];
  if (item.armor) mods.push({ m: 'ac', add: item.armor, when: item.family === 'armor' ? { not: noArmor } : shield });
  if (item.protection)
    mods.push({ m: 'ac', add: item.protection }, { m: 'rollBonus', on: { roll: 'save' }, value: item.protection });
  if (item.id === 'bracersOfDefense') mods.push({ m: 'ac', add: 2, when: { all: [noArmor, { not: shield }] } });
  if (item.id === 'bootsOfSpeed') mods.push({ m: 'speed', multiply: 2 });
  if (item.id === 'wingedBoots') mods.push({ m: 'tag', tags: ['flying', 'ignoreDifficultTerrain'] });
  if (item.id === 'frostBrand') mods.push({ m: 'resistance', types: ['fire'], level: 'resist' });
  if (item.spellAttack)
    mods.push({ m: 'rollBonus', on: { roll: 'attack', side: 'by', attack: 'spell' }, value: item.spellAttack });
  // spellSaveDc recognizes only this +1 tag. Keep it conditional so hasDirectTag does not unlock metamagic.
  if (item.id === 'academyGrimoire')
    mods.push({
      m: 'tag',
      tags: ['innateSorcery'],
      when: { p: 'hasFeature', who: 'self', feature: relicKey(item.id) },
    });
  if (item.strike) {
    const { range, bonus, dice, type } = item.strike;
    const when: Condition = { p: 'attack', kind: range, via: 'weapon' };
    if (bonus)
      mods.push(
        { m: 'rollBonus', on: { roll: 'attack', side: 'by', attack: 'weapon' }, value: bonus, when },
        { m: 'damageBonus', on: { attack: 'weapon' }, value: bonus, when },
      );
    if (dice) mods.push({ m: 'damageBonus', on: { attack: 'weapon' }, value: { dice }, type, when });
  }
  return mods;
}

const source = { source: 'original', license: 'project' } as const;
const potionNames: Record<string, [string, string]> = {
  potionOfHealing: ['Potion of Healing', 'Зелье лечения'],
  potionOfGreaterHealing: ['Potion of Greater Healing', 'Большое зелье лечения'],
  potionOfSuperiorHealing: ['Potion of Superior Healing', 'Превосходное зелье лечения'],
  potionOfSupremeHealing: ['Potion of Supreme Healing', 'Высшее зелье лечения'],
};

/** A chest and the Forge can grant the same item. Both actions must use the same tier's dice. */
export function registerHealingPotion(content: ContentBundle, itemId: string) {
  const item = items.get(itemId);
  const names = potionNames[itemId];
  const { drinkPotion, throwPotion } = content.actions;
  if (!item?.healing || !names || !drinkPotion || !throwPotion) throw new Error('creator.noPotion');
  const id = relicKey(itemId);
  const thrown = `${id}:throwPotion`;
  const dice = healingFormula(item.healing);
  const outcomes: ActionDef['outcomes'] = { always: [{ e: 'heal', amount: { dice } }] };
  const name = `${id}.name`,
    description = `${id}.description`;
  const throwName = `${thrown}.name`,
    throwDescription = `${thrown}.description`;
  const { en, ru } = content.loc;
  [en[name], ru[name]] = names;
  en[description] = `As a bonus action, restore ${dice} HP to yourself or an adjacent ally.`;
  ru[description] = `Бонусным действием восстановите ${dice} ОЗ себе или союзнику рядом.`;
  en[throwName] = `Throw ${names[0]}`;
  ru[throwName] = `Бросить зелье · ${dice}`;
  en[throwDescription] =
    `As an action, throw the potion up to 9 m. All creatures within 1.5 m of impact, including downed creatures, regain ${dice} HP.`;
  ru[throwDescription] =
    `Действием метните зелье на расстояние до 9 м. Все существа в радиусе 1,5 м, включая павших, восстанавливают ${dice} ОЗ.`;
  content.actions[id] ??= { ...drinkPotion, id, name, description, outcomes };
  content.actions[thrown] ??= { ...throwPotion, id: thrown, name: throwName, description: throwDescription, outcomes };
  content.items[id] ??= {
    ...source,
    id,
    name,
    description,
    icon: drinkPotion.icon,
    kind: 'wondrous',
    rarity: item.rarity,
    use: { action: id, altActions: [thrown], consume: true },
    charges: { max: 1, recharge: 'never' },
  };
  return id;
}

// The only mutable definitions are added under stable, namespaced IDs. Battle scenarios
// shallow-copy the bundle before building each party member; never replace pack records.
function grantUse(item: MagicItem, content: ContentBundle, template: CreatureTemplate) {
  const charges = item.charges;
  if (!charges) return;
  let id = relicKey(item.id);
  if (item.healing) {
    template.inventory?.push(registerHealingPotion(content, item.id));
    return;
  }
  let action: ActionDef;
  if (item.id === 'pearlOfPower') {
    // Restore the highest expended circle up to III. Distinct layouts can coexist in one battle.
    const slots = template.resources?.spellSlot?.byLevelMax?.slice(0, 3) ?? [];
    id += `:${slots.join('-')}`;
    const missing: Condition[] = [];
    let effects: Effect[] = [];
    slots.forEach((max, index) => {
      if (!max) return;
      const level = index + 1;
      const cond: Condition = { not: { p: 'resource', who: 'self', res: 'spellSlot', level, atLeast: max } };
      missing.push(cond);
      // biome-ignore lint/suspicious/noThenProperty: mandatory branch of the rules Effect AST, not a promise.
      effects = [{ e: 'if', cond, then: [{ e: 'resource', res: 'spellSlot', level, delta: 1 }], else: effects }];
    });
    action = {
      ...source,
      id,
      name: content.features.arcaneRecovery?.name ?? id,
      description: content.features.arcaneRecovery?.description ?? id,
      tags: ['item'],
      economy: 'action',
      targeting: { type: 'self' },
      resolution: { kind: 'auto' },
      requires: { any: missing },
      outcomes: { always: effects },
    };
  } else {
    const missile = content.actions.magicMissile;
    if (!missile) return;
    // Academy scrolls and the preloaded ring store first-circle Magic Missiles, without spending caster slots.
    action = {
      ...source,
      id,
      extends: missile.id,
      name: missile.name,
      description: missile.description,
      icon: missile.icon,
      tags: ['item', 'harmful'],
      economy: 'action',
      targeting: missile.targeting,
      resolution: missile.resolution,
      outcomes: missile.outcomes,
    };
  }
  const text = relicText[item.id];
  if (text) {
    const name = `${relicKey(item.id)}.name`;
    const description = `${relicKey(item.id)}.description`;
    content.loc.en[name] = text[0];
    content.loc.ru[name] = text[1];
    content.loc.en[description] = text[2];
    content.loc.ru[description] = text[3];
    action = { ...action, name, description };
  }
  content.actions[id] ??= action;
  content.items[id] ??= {
    ...source,
    id,
    name: action.name,
    description: action.description,
    icon: action.icon,
    kind: 'wondrous',
    rarity: item.rarity,
    attunement: item.attunement,
    use: { action: id, consume: !!item.consumable },
    charges: { max: charges, recharge: item.consumable || item.id === 'ringOfSpellStoring' ? 'never' : 'longRest' },
  };
  template.inventory?.push(id);
}

export function applyRelics(d: CharacterDraft, content: ContentBundle, template: CreatureTemplate) {
  for (const item of selectedRelics(d.magicItems)) {
    if (!relicActive(item, d, content)) continue;
    const id = relicKey(item.id);
    const mods = modifiers(item);
    if (mods.length) {
      content.features[id] ??= {
        ...source,
        id,
        name: id,
        description: id,
        origin: 'item',
        hidden: true,
        modifiers: mods,
      };
      template.features?.push(id);
    }
    grantUse(item, content, template);
  }
}
