import type { BattleConfig } from '@luprodo/game';
import type { ContentBundle, MapDef } from '@luprodo/rules';
import { appContent } from '../content';
import { listCustomMaps } from '../mapEditor/customMapsStorage';
import { createInitialBattleConfig } from './lobbyModel';

// The shared appContent bundle is also the online authority's registry. Never extend it in place.
function withCustomArenas(content: ContentBundle, arenas: readonly MapDef[]): ContentBundle {
  if (!arenas.length) return content;
  const maps = { ...content.maps };
  for (const arena of arenas) {
    if (!arena.id.startsWith('custom_') || Object.hasOwn(maps, arena.id)) throw new Error('battle.invalidCustomMap');
    maps[arena.id] = arena;
  }
  return { ...content, maps };
}

export function localBattleContent(): ContentBundle {
  const content = appContent();
  return withCustomArenas(content, listCustomMaps(content));
}

export function findCustomArena(arenaId: string): MapDef | undefined {
  return arenaId.startsWith('custom_') ? listCustomMaps(appContent()).find((map) => map.id === arenaId) : undefined;
}

export function withCustomArena(content: ContentBundle, arena: MapDef): ContentBundle {
  return withCustomArenas(content, [arena]);
}

/** The editor supplies its validated live definition, which may differ from the saved copy or never have been saved. */
export function createMapPlaytest(map: MapDef): BattleConfig {
  const content = withCustomArena(appContent(), map);
  return createInitialBattleConfig(content, [], map.id);
}
