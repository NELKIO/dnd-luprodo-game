import { type GameState, type RollBreakdown, recomputeOutcome } from '@luprodo/rules';
import type { DecisiveBonusVM } from '../types';

// Only whole content keys. In particular rules.roll.reaction does not identify a bard.
const support = new Set([
  'content.core-srd521.status.bless.name',
  'content.core-srd521.feature.auraOfProtection.name',
  'content.core-srd521.status.bardicInspiration.name',
  'content.core-srd521.feature.bardicInspiration.name',
  'content.core-srd521.reaction.bardicInspiration.name',
  'content.core-srd521.status.guidance.name',
  'content.core-srd521.status.resistanceSpell.name',
  'content.core-srd521.status.shieldOfFaith.name',
  'content.core-srd521.feature.archery.name',
  'content.core-srd521.feature.fightingStyle.name',
  'content.core-srd521.status.sacredWeapon.name',
  'content.extended-2024.status.magicWeapon.name',
  'rules.roll.cover',
]);

/** Caller supplies the final revision of the roll, after its reaction window has closed. */
export function decisiveBonus(state: GameState, roll: RollBreakdown): DecisiveBonusVM | undefined {
  if (
    (roll.kind !== 'attack' && roll.kind !== 'save') ||
    roll.outcome !== 'success' ||
    !roll.target ||
    !Number.isFinite(roll.target.value) ||
    roll.kept === 20 ||
    roll.auto
  )
    return;

  const mods: DecisiveBonusVM['mods'] = [];
  let withoutTotal = roll.total;
  for (const [index, mod] of roll.mods.entries()) {
    if (typeof mod.label !== 'string' || !support.has(mod.label) || !(mod.value > 0)) continue;
    const trial = structuredClone(roll);
    trial.mods.splice(index, 1);
    if (recomputeOutcome(state, trial).outcome !== 'failure') continue;
    mods.push({ label: { key: mod.label }, value: mod.value, ...(mod.dice !== undefined ? { dice: mod.dice } : {}) });
    withoutTotal -= mod.value;
  }
  if (!mods.length) return;
  return {
    withoutTotal,
    withTotal: roll.total,
    target: roll.target.value,
    mods,
    ...(mods.length > 1 ? { allNeeded: true } : {}),
  };
}
