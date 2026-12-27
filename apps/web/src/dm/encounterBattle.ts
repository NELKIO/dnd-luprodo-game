import { type BattleConfig, MAX_PLAYABLE_LEVEL, PRESET_ACADEMY_HEROES, validateBattleConfig } from '@luprodo/game';
import type { ContentBundle } from '@luprodo/rules';
import type { Translate } from '@luprodo/ui';
import {
  arenaCaps,
  MAX_ALPHA_SLOTS,
  MAX_BETA_SLOTS,
  makeArchetypeSlot,
  makeTemplateSlot,
  randomSeed,
  resolveArenas,
} from '../battle/lobbyModel';
import { type Encounter, encounterCatalog } from './encounterBuilder';

export const exceedsBattleLimits = (players: number, enemies: number) =>
  players > MAX_ALPHA_SLOTS || enemies > MAX_BETA_SLOTS;

/** The tracker has no playable character sheets. Use level-matched Academy heroes and keep the wave intact. */
export function buildEncounterBattleConfig(
  encounter: Encounter,
  content: ContentBundle,
  t: Translate,
): BattleConfig | null {
  if (!encounter) return null;
  const { players, level, templateIds } = encounter;
  if (
    !Number.isInteger(players) ||
    players < 1 ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > MAX_PLAYABLE_LEVEL ||
    !Array.isArray(templateIds) ||
    !templateIds.length ||
    exceedsBattleLimits(players, templateIds.length)
  )
    return null;

  const arena = resolveArenas(content).find((candidate) => {
    const caps = arenaCaps(candidate);
    return players <= caps.alpha && templateIds.length <= caps.beta;
  });
  if (!arena) return null;
  const enemies = new Set(encounterCatalog(content).map((enemy) => enemy.id));
  const config: BattleConfig = {
    arenaId: arena.id,
    preset: arena.defaultAtmosphere,
    mode: 'pve',
    seed: randomSeed(),
    localPlayerId: 'p1',
    alpha: [],
    beta: [],
  };
  for (const id of templateIds) {
    if (!enemies.has(id)) return null;
    config.beta.push(makeTemplateSlot(config, 'beta', id));
  }
  for (const { id } of PRESET_ACADEMY_HEROES.slice(0, players)) {
    config.alpha.push(makeArchetypeSlot(config, 'alpha', id, content, t(`ui.archetype.${id}`), level));
  }
  return config.alpha.length === players && validateBattleConfig(config, content).ok ? config : null;
}
