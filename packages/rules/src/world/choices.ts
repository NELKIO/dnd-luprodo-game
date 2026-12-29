import type { ContentBundle } from '../types/content';
import type { Ability, DamageType } from '../types/core';
import type { Creature } from '../types/state';

/** The two level-three selections must be first- or second-circle Wizard evocations. */
export function savantOptions(content: ContentBundle, maxLevel = 2, school = 'evocation'): string[] {
  const defaults = ['burningHands', 'scorchingRay'];
  const pool = content.lists.wizardSpells?.items ?? [];
  return [...defaults.filter((id) => pool.includes(id)), ...pool.filter((id) => !defaults.includes(id))].filter(
    (id) => {
      const spell = content.actions[id]?.spell;
      return spell?.school === school && spell.level > 0 && spell.level <= maxLevel;
    },
  );
}

// Shared by the creator and runtime progression; learning two spells does not mean preparing two more.
export const WIZARD_PREPARED = [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25] as const;

export const BOON_ENERGIES: DamageType[] = [
  'acid',
  'cold',
  'fire',
  'lightning',
  'necrotic',
  'poison',
  'psychic',
  'radiant',
  'thunder',
];
export function spellLevel(content: ContentBundle, id: string) {
  const reaction = content.reactions[id];
  const cost = reaction?.cost.find((r) => r.res === 'spellSlot');
  return (
    content.actions[id]?.spell?.level ??
    reaction?.minSlotLevel ??
    (cost ? (typeof cost.level === 'number' ? cost.level : 1) : undefined)
  );
}

export function signatureSpellOptions(content: ContentBundle, book: readonly string[]): string[] {
  return [...new Set(book)].filter((id) => spellLevel(content, id) === 3);
}

/** 2024 Spell Mastery requires a casting time of one action. */
export function spellMasteryOptions(content: ContentBundle, book: readonly string[], circle: 1 | 2): string[] {
  return [...new Set(book)].filter((id) => {
    const action = content.actions[id];
    return action?.spell?.level === circle && action.economy === 'action';
  });
}
export const INVOCATION_MIN_LEVEL: Readonly<Record<string, number>> = {
  agonizingBlast: 2,
  repellingBlast: 2,
  devilsSight: 2,
  fiendishVigor: 2,
  eldritchSpear: 2,
  thirstingBlade: 5,
  eldritchSmite: 5,
  investmentOfTheChainMaster: 5,
  oneWithShadows: 5,
  gazeOfTwoMinds: 5,
  masterOfMyriadForms: 5,
  whispersOfTheGrave: 7,
  lifedrinker: 9,
  visionsOfDistantRealms: 9,
  devouringBlade: 12,
  witchSight: 15,
};
export const INVOCATION_PREREQUISITE: Readonly<Record<string, string>> = {
  thirstingBlade: 'pactOfTheBlade',
  eldritchSmite: 'pactOfTheBlade',
  lifedrinker: 'pactOfTheBlade',
  investmentOfTheChainMaster: 'pactOfTheChain',
  devouringBlade: 'thirstingBlade',
};

const PREFERRED_ARCANUM: Partial<Record<6 | 7 | 8 | 9, string>> = {
  6: 'circleOfDeath',
  7: 'fingerOfDeath',
  8: 'powerWordStun',
  9: 'powerWordKill',
};

/** A separate, slotless action, never a Pact Magic preparation or a reaction. */
export function mysticArcanumOptions(content: ContentBundle, circle: 6 | 7 | 8 | 9): string[] {
  const spells = (content.lists.warlockSpells?.items ?? []).filter(
    (id) => content.actions[id]?.spell?.level === circle,
  );
  const preferred = PREFERRED_ARCANUM[circle];
  // Use an immediate non-concentration spell for automatic picks, even when concentration is already occupied.
  return [...new Set(spells)].sort((a, b) => Number(b === preferred) - Number(a === preferred));
}

/** Pact Magic qualifies for general caster feats, but is not the Spellcasting feature. */
export function featSpellcasting(content: ContentBundle, classes: Creature['classes']) {
  let spellcasting = false;
  for (const { classId, subclassId, level } of classes) {
    if (level < 1) continue;
    const cls = content.classes[classId];
    const sub = subclassId && cls && level >= cls.subclassLevel ? content.subclasses[subclassId] : undefined;
    for (const source of [cls?.spellcasting, sub?.classId === classId ? sub.spellcasting : undefined]) {
      if (!source) continue;
      if (source.progression !== 'pact') return { spellcasting: true, spellcastingFeature: true };
      spellcasting = true;
    }
  }
  return { spellcasting, spellcastingFeature: false };
}

export interface FeatPrerequisite {
  spellcasting?: true;
  requiresSpellcasting?: true;
  armorProf?: 'light' | 'medium' | 'heavy' | 'shield';
  abilityMin?: { abilities: readonly Ability[]; min: number };
}
const mental: Ability[] = ['int', 'wis', 'cha'];
const martial: Ability[] = ['str', 'dex'];
// The extended pack enumerates FEAT_ABILITY_OPTIONS to construct its *general* feat list.
export const BOON_ABILITY_OPTIONS: Record<string, Ability[]> = {
  boonOfIrresistibleOffense: martial,
  boonOfSpellRecall: mental,
};
export const FEAT_ABILITY_OPTIONS: Record<string, Ability[]> = {
  greatWeaponMaster: ['str'],
  sharpshooter: ['dex'],
  warCaster: mental,
  sentinel: martial,
  resilient: ['str', 'dex', 'con', 'int', 'wis', 'cha'],
  defensiveDuelist: ['dex'],
  heavyArmorMaster: ['str', 'con'],
  mediumArmorMaster: martial,
  shieldMaster: ['str'],
  dualWielder: martial,
  polearmMaster: martial,
  crossbowExpert: ['dex'],
  feyTouched: mental,
  shadowTouched: mental,
  spellSniper: mental,
  mageSlayer: martial,
  charger: martial,
  speedy: ['dex', 'con'],
  elementalAdept: mental,
  inspiringLeader: ['wis', 'cha'],
  telekinetic: mental,
  observant: ['int', 'wis'],
};
const min13 = (...abilities: Ability[]): FeatPrerequisite => ({ abilityMin: { abilities, min: 13 } });
export const FEAT_PREREQUISITES: Readonly<Record<string, FeatPrerequisite>> = {
  boonOfSpellRecall: { requiresSpellcasting: true },
  warCaster: { spellcasting: true },
  spellSniper: { spellcasting: true },
  elementalAdept: { spellcasting: true },
  heavyArmorMaster: { armorProf: 'heavy' },
  mediumArmorMaster: { armorProf: 'medium' },
  shieldMaster: { armorProf: 'shield' },
  greatWeaponMaster: min13('str'),
  sharpshooter: min13('dex'),
  defensiveDuelist: min13('dex'),
  crossbowExpert: min13('dex'),
  dualWielder: min13(...martial),
  polearmMaster: min13(...martial),
  sentinel: min13(...martial),
  charger: min13(...martial),
  mageSlayer: min13(...martial),
  speedy: min13('dex', 'con'),
  inspiringLeader: min13('wis', 'cha'),
  observant: min13('int', 'wis'),
};

export function checkFeatPrerequisite(
  featId: string,
  ctx: {
    spellcasting: boolean;
    spellcastingFeature?: boolean;
    armor: readonly string[];
    abilities?: Partial<Record<Ability, number>>;
  },
): boolean {
  const req = FEAT_PREREQUISITES[featId];
  if (!req) return true;
  if (req.spellcasting && !ctx.spellcasting) return false;
  if (req.requiresSpellcasting && !(ctx.spellcastingFeature ?? ctx.spellcasting)) return false;
  if (req.armorProf && !ctx.armor.includes(req.armorProf)) return false;
  if (req.abilityMin && ctx.abilities) {
    const { abilities, min } = req.abilityMin;
    if (!abilities.some((ab) => (ctx.abilities?.[ab] ?? 0) >= min)) return false;
  }
  return true;
}
