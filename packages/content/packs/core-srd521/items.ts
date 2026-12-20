/**
 * Предметы `core-srd521`: оружие с мастерством 2024, доспехи, щит, зелье лечения, снаряжение.
 * Цены — в медных монетах (`costCp`), вес — в фунтах.
 */
import type { ItemDef, WeaponInfo } from '@luprodo/rules';
import { A } from './shared';

const gp = (n: number) => n * 100;

const weapon = (
  id: string,
  slots: ItemDef['slots'],
  weightLb: number,
  costCp: number,
  info: Omit<WeaponInfo, 'kind'>,
  icon?: string,
): ItemDef =>
  A.item(id, {
    ...(icon ? { icon } : {}),
    kind: 'weapon',
    slots,
    weightLb,
    costCp,
    weapon: { kind: id, ...info },
  });

const ONE_HAND: ItemDef['slots'] = ['mainHand'];
const LIGHT_HAND: ItemDef['slots'] = ['mainHand', 'offHand'];
const RANGED: ItemDef['slots'] = ['ranged'];
/** Метательное оружие можно держать и в слоте дальнего боя — для действия «Бросок» (`throw`). */
const THROWN_LIGHT: ItemDef['slots'] = ['mainHand', 'offHand', 'ranged'];
const THROWN: ItemDef['slots'] = ['mainHand', 'ranged'];

export const items: ItemDef[] = [
  // ─── Оружие ───
  weapon(
    'longsword',
    ONE_HAND,
    3,
    gp(15),
    {
      category: 'martial',
      range: 'melee',
      damage: '1d8',
      damageType: 'slashing',
      properties: ['versatile'],
      versatile: '1d10',
      mastery: 'sap',
    },
    'longsword',
  ),
  weapon(
    'greatsword',
    ONE_HAND,
    6,
    gp(50),
    {
      category: 'martial',
      range: 'melee',
      damage: '2d6',
      damageType: 'slashing',
      properties: ['heavy', 'twoHanded'],
      mastery: 'graze',
    },
    'longsword',
  ),
  weapon('greataxe', ONE_HAND, 7, gp(30), {
    category: 'martial',
    range: 'melee',
    damage: '1d12',
    damageType: 'slashing',
    properties: ['heavy', 'twoHanded'],
    mastery: 'cleave',
  }),
  weapon(
    'shortsword',
    LIGHT_HAND,
    2,
    gp(10),
    {
      category: 'martial',
      range: 'melee',
      damage: '1d6',
      damageType: 'piercing',
      properties: ['finesse', 'light'],
      mastery: 'vex',
    },
    'shortsword',
  ),
  weapon('scimitar', LIGHT_HAND, 3, gp(25), {
    category: 'martial',
    range: 'melee',
    damage: '1d6',
    damageType: 'slashing',
    properties: ['finesse', 'light'],
    mastery: 'nick',
  }),
  weapon('rapier', ONE_HAND, 2, gp(25), {
    category: 'martial',
    range: 'melee',
    damage: '1d8',
    damageType: 'piercing',
    properties: ['finesse'],
    mastery: 'vex',
  }),
  weapon('whip', ONE_HAND, 3, gp(2), {
    category: 'martial',
    range: 'melee',
    damage: '1d4',
    damageType: 'slashing',
    properties: ['finesse', 'reach'],
    mastery: 'slow',
  }),
  weapon(
    'mace',
    ONE_HAND,
    4,
    gp(5),
    { category: 'simple', range: 'melee', damage: '1d6', damageType: 'bludgeoning', properties: [], mastery: 'sap' },
    'mace',
  ),
  weapon(
    'quarterstaff',
    ONE_HAND,
    4,
    20,
    {
      category: 'simple',
      range: 'melee',
      damage: '1d6',
      damageType: 'bludgeoning',
      properties: ['versatile'],
      versatile: '1d8',
      mastery: 'topple',
    },
    'quarterstaff',
  ),
  weapon('dagger', THROWN_LIGHT, 1, gp(2), {
    category: 'simple',
    range: 'melee',
    damage: '1d4',
    damageType: 'piercing',
    properties: ['finesse', 'light', 'thrown'],
    rangeNormal: { ft: 20 },
    rangeLong: { ft: 60 },
    mastery: 'nick',
  }),
  weapon('javelin', THROWN, 2, 50, {
    category: 'simple',
    range: 'melee',
    damage: '1d6',
    damageType: 'piercing',
    properties: ['thrown'],
    rangeNormal: { ft: 30 },
    rangeLong: { ft: 120 },
    mastery: 'slow',
  }),
  weapon(
    'shortbow',
    RANGED,
    2,
    gp(25),
    {
      category: 'simple',
      range: 'ranged',
      damage: '1d6',
      damageType: 'piercing',
      properties: ['ammunition', 'twoHanded'],
      rangeNormal: { ft: 80 },
      rangeLong: { ft: 320 },
      ammo: 'arrow',
      mastery: 'vex',
    },
    'shortbow',
  ),
  weapon('longbow', RANGED, 2, gp(50), {
    category: 'martial',
    range: 'ranged',
    damage: '1d8',
    damageType: 'piercing',
    properties: ['ammunition', 'heavy', 'twoHanded'],
    rangeNormal: { ft: 150 },
    rangeLong: { ft: 600 },
    ammo: 'arrow',
    mastery: 'slow',
  }),
  weapon('handCrossbow', RANGED, 3, gp(75), {
    category: 'martial',
    range: 'ranged',
    damage: '1d6',
    damageType: 'piercing',
    properties: ['ammunition', 'light', 'loading'],
    rangeNormal: { ft: 30 },
    rangeLong: { ft: 120 },
    ammo: 'bolt',
    mastery: 'vex',
  }),
  weapon('lightCrossbow', RANGED, 5, gp(25), {
    category: 'simple',
    range: 'ranged',
    damage: '1d8',
    damageType: 'piercing',
    properties: ['ammunition', 'loading', 'twoHanded'],
    rangeNormal: { ft: 80 },
    rangeLong: { ft: 320 },
    ammo: 'bolt',
    mastery: 'slow',
  }),
  // ─── Доспехи и щит ───
  A.item('leatherArmor', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 10,
    costCp: gp(10),
    armor: { category: 'light', base: 11 },
  }),
  A.item('studdedLeather', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 13,
    costCp: gp(45),
    armor: { category: 'light', base: 12 },
  }),
  A.item('chainShirt', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 20,
    costCp: gp(50),
    armor: { category: 'medium', base: 13 },
  }),
  A.item('chainMail', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 55,
    costCp: gp(75),
    armor: { category: 'heavy', base: 16, strReq: 13, stealthDisadvantage: true },
  }),
  A.item('shield', {
    icon: 'shield',
    kind: 'shield',
    slots: ['offHand'],
    weightLb: 6,
    costCp: gp(10),
    shield: { bonus: 2 },
  }),
  // ─── Расходники и снаряжение ───
  A.item('potionOfHealing', {
    icon: 'potion-of-healing',
    kind: 'consumable',
    rarity: 'common',
    weightLb: 0.5,
    costCp: gp(50),
    use: { action: 'drinkPotion', consume: true },
  }),
  A.item('thievesTools', { kind: 'tool', weightLb: 1, costCp: gp(25) }),
  A.item('holySymbol', { kind: 'focus', slots: ['neck'], weightLb: 1, costCp: gp(5) }),
  A.item('spellbook', { icon: 'scroll', kind: 'gear', weightLb: 3, costCp: gp(50) }),
  A.item('arrows', { kind: 'ammo', weightLb: 1, costCp: gp(1), charges: { max: 20 } }),
  A.item('bolts', { kind: 'ammo', weightLb: 1.5, costCp: gp(1), charges: { max: 20 } }),
];
