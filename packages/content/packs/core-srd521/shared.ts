/**
 * Общие помощники пака `core-srd521` (SRD 5.2.1, CC-BY-4.0): конструкторы записей и частые фрагменты данных.
 */
import type { ActionDef, DurationSpec, Effect } from '@luprodo/rules';
import { authoring, SRD } from '../../src/pack';

export const A = authoring('core-srd521', SRD);
// Source identifies the rules reference; the pack license covers our own data and wording.
export const PHB2024 = authoring('core-srd521', { ...SRD, source: 'PHB2024' });
export const XGE = authoring('core-srd521', { ...SRD, source: 'XGE' });
export const TCE = authoring('core-srd521', { ...SRD, source: 'TCE' });

/** Урон оружием в основной руке: кость оружия + модификатор характеристики атаки. */
export const WEAPON_DAMAGE: Effect = {
  e: 'damage',
  amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }] },
  type: 'weapon',
};

/** Stop at the first matching condition, including conditions implied by another status. */
export function restoreOne(options: (string | { group: string })[]): Effect[] {
  return options.reduceRight<Effect[]>(
    (fallback, status) => [
      {
        e: 'if',
        cond: { p: 'hasStatus', who: 'target', status },
        // biome-ignore lint/suspicious/noThenProperty: effect branch
        then: [{ e: 'removeStatus', from: 'target', status, count: 1 }],
        else: fallback,
      },
    ],
    [],
  );
}

export const SPELL_MOD = { abilityMod: 'spellcasting' } as const;

/** Воинское оружие плута 2024 — со свойством «фехтовальное» или «лёгкое» (все такие виды SRD 5.2.1). */
export const ROGUE_MARTIAL_WEAPONS = ['rapier', 'scimitar', 'shortsword', 'whip', 'handCrossbow'];

/** Ячейка выбранного круга (не ниже круга заклинания). */
export const SLOT: NonNullable<ActionDef['costs']> = [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }];

export const END_OF_MY_TURN: DurationSpec = { until: 'endOfTurn', whose: 'self', which: 'current' };
export const END_OF_MY_NEXT_TURN: DurationSpec = { until: 'endOfTurn', whose: 'self', which: 'next' };
export const START_OF_MY_NEXT_TURN: DurationSpec = { until: 'startOfTurn', whose: 'self', which: 'next' };
