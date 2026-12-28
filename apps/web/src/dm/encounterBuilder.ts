import { BATTLE_ENEMIES } from '@luprodo/content';
import { listAvailableEnemies } from '@luprodo/game';
import type { ContentBundle } from '@luprodo/rules';
import { MAX_PARTICIPANTS, participant } from './dmTypes';

// SRD 5.2.1, Combat Encounter Difficulty: XP Budget per Character, levels 1–20.
// Wave 4B uses 10,900 moderate at L19 (bundled SRD: 10,700).
const perCharacter = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 9800],
  [4500, 7200, 11700],
  [5000, 8700, 14200],
  [5500, 10900, 17200],
  [6400, 13200, 22000],
] as const;

export const tiers = ['low', 'moderate', 'high'] as const;
export type Difficulty = (typeof tiers)[number] | 'deadly';
export type Encounter = { players: number; level: number; templateIds: string[] };
export function xpBudget(players: number, level: number) {
  const row = perCharacter[level - 1];
  if (!row || !Number.isInteger(players) || players < 1 || players > 8) throw new RangeError('Invalid party');
  return { low: row[0] * players, moderate: row[1] * players, high: row[2] * players };
}

// Deadly is an over-budget warning, not a fourth official budget.
export function difficulty(xp: number, budget: ReturnType<typeof xpBudget>): Difficulty {
  return tiers.find((tier) => xp <= budget[tier]) ?? 'deadly';
}

export function encounterCatalog(content: ContentBundle) {
  const roles = new Map(BATTLE_ENEMIES.map((e) => [e.templateId, e.role]));
  return listAvailableEnemies(content)
    .flatMap(({ template, role, cr, hp, ac, portrait }) => {
      if (!template.xp || cr <= 0 || cr > 20) return [];
      return [
        {
          id: template.id,
          name: template.name,
          type: template.creatureType,
          cr,
          xp: template.xp,
          hp,
          ac,
          portrait,
          dexMod: Math.floor((template.abilities.dex - 10) / 2),
          role: roles.get(template.id) ?? role,
          unique:
            !!template.resources?.legendaryActions ||
            ['caravanCaptain', 'corvinGast', 'lissaMagpie'].includes(template.id),
        },
      ];
    })
    .sort((a, b) => a.cr - b.cr);
}
export type Enemy = ReturnType<typeof encounterCatalog>[number];
export const waveXp = (wave: readonly Enemy[]) => wave.reduce((sum, e) => sum + e.xp, 0);
export const crLabel = (cr: number) => (cr < 1 ? `1/${1 / cr}` : String(cr));

/** Search up to three distinct stat blocks without repeating bosses or exceeding party level.
 * Only an explicit Deadly request may exceed High, by the smallest possible amount. */
export function autoWave(
  pool: readonly Enemy[],
  players: number,
  level: number,
  target: Difficulty,
  slots = MAX_PARTICIPANTS - players,
) {
  const deadly = target === 'deadly';
  const budget = xpBudget(players, level)[deadly ? 'high' : target];
  const limit = Math.min(slots, MAX_PARTICIPANTS - players, 2 * players);
  const options = pool.filter((e) => e.xp > 0 && (deadly || e.xp <= budget) && e.cr <= level);
  let best: Enemy[] = [];
  let score = -Infinity;
  const wave: Enemy[] = [];
  function search(start: number, groups: number, xp: number, weakest: number, strongest: number) {
    for (let i = start; i < options.length; i++) {
      const enemy = options[i];
      if (!enemy) continue;
      const size = wave.length;
      const min = Math.min(weakest, enemy.xp);
      const max = Math.max(strongest, enemy.xp);
      for (let cost = xp + enemy.xp; (deadly || cost <= budget) && wave.length < limit; cost += enemy.xp) {
        wave.push(enemy);
        const penalty = 0.008 * Math.abs(wave.length - players) + (max > min * 8 ? 0.035 : 0);
        const rank = deadly ? (cost > budget ? budget - cost - penalty : -Infinity) : cost / budget - penalty;
        if (rank > score) {
          best = [...wave];
          score = rank;
        }
        if (cost > budget) break;
        if (groups < 3 && wave.length < limit) search(i + 1, groups + 1, cost, min, max);
        if (enemy.role === 'boss' || enemy.unique) break;
      }
      wave.length = size;
    }
  }
  search(0, 1, 0, Infinity, 0);
  return best;
}

export function waveParticipants(wave: readonly Enemy[], name: (key: string) => string, hidden: boolean) {
  const counts = new Map<string, number>();
  return wave.map((e) => {
    const n = (counts.get(e.id) ?? 0) + 1;
    counts.set(e.id, n);
    const suffix = wave.filter((other) => other.id === e.id).length > 1 ? ` ${n}` : '';
    return { ...participant(name(e.name) + suffix, e.hp, e.ac, e.portrait), monster: true, dexMod: e.dexMod, hidden };
  });
}
