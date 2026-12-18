import type { Ability, Distance, Skill } from '../types/core';

export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Характеристика навыка по умолчанию (SRD 5.2.1). */
export const SKILL_ABILITY: Readonly<Record<Skill, Ability>> = {
  acrobatics: 'dex',
  animalHandling: 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  sleightOfHand: 'dex',
  stealth: 'dex',
  survival: 'wis',
};

/** Модификатор характеристики: floor((score − 10) / 2). */
export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** Бонус мастерства по общему уровню персонажа (или CR, округлённому вверх): 2 + floor((lvl − 1) / 4). */
export function proficiencyBonus(totalLevel: number): number {
  return 2 + Math.floor((Math.max(1, totalLevel) - 1) / 4);
}

/** Дистанция в метрах (D4: 5 фт = 1,5 м). `ft * 3 / 10` вместо `ft * 0.3` — без ошибок округления. */
export function toMeters(d: Distance): number {
  return 'm' in d ? d.m : (d.ft * 3) / 10;
}
