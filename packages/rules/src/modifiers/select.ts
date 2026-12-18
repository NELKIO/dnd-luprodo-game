/**
 * Сопоставление `RollSelector` с конкретным d20-тестом.
 */
import type { RollSelector } from '../types/content';
import type { Ability } from '../types/core';
import type { RollKind } from '../types/events';

export interface RollInfo {
  kind: RollKind;
  ability?: Ability;
  skill?: string;
  attack?: { range: 'melee' | 'ranged'; via: 'weapon' | 'spell' | 'unarmed' };
}

function abilityMatches(want: Ability | 'all' | undefined, have: Ability | undefined): boolean {
  return want === undefined || want === 'all' || want === have;
}

/**
 * `side` — чей модификатор: `'by'` — бросающего, `'against'` — цели атаки. Модификаторы цели
 * действуют только через `{ roll: 'attack', side: 'against' }`.
 * Спасброски от смерти и концентрации — тоже спасброски (Con для концентрации); инициатива — проверка Ловкости.
 */
export function selectorMatches(sel: RollSelector, roll: RollInfo, side: 'by' | 'against'): boolean {
  if (sel.roll === 'attack') {
    if (roll.kind !== 'attack' || sel.side !== side) return false;
    const a = roll.attack;
    switch (sel.attack) {
      case undefined:
        return true;
      case 'melee':
      case 'ranged':
        return a?.range === sel.attack;
      case 'weapon':
      case 'spell':
        return a?.via === sel.attack;
    }
  }
  if (side !== 'by') return false;
  switch (sel.roll) {
    case 'd20Test':
      return true;
    case 'save':
      return (
        (roll.kind === 'save' || roll.kind === 'deathSave' || roll.kind === 'concentration') &&
        abilityMatches(sel.ability, roll.ability)
      );
    case 'check':
      return (
        (roll.kind === 'check' || roll.kind === 'initiative') &&
        abilityMatches(sel.ability, roll.ability) &&
        (sel.skill === undefined || sel.skill === roll.skill)
      );
    case 'initiative':
    case 'deathSave':
    case 'concentration':
      return roll.kind === sel.roll;
  }
}
