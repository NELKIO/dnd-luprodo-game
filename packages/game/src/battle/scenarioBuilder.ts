import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  type CompiledMap,
  type ContentBundle,
  compileMap,
  createInitialState,
  type EntityId,
  findPath,
  flatDistance,
  footprintRadius,
  type GameEvent,
  type MapDef,
  type MapSpawn,
  type ScenarioDef,
  startCombat,
  type Vec3,
} from '@luprodo/rules';
import { type CharacterAppearance, inferOutfitStyle } from '../creator/appearance';
import { buildCreatureTemplate } from '../creator/builder';
import { createSession, type LiveGameSession } from '../session';
import type { PresentationSink, Transport } from '../types';
import { bellController, bellFlags } from './bellObjective';
import { type BattleConfig, type CombatantSlot, spawnHints, validateBattleConfig } from './config';

export { evaluateBellAtRoundEnd } from './bellObjective';

export interface BattleSessionOptions {
  packs?: readonly string[];
  /** Local editor arenas are never accepted from a remote battle config. */
  customMap?: MapDef;
  autoAi?: boolean;
  clock?: () => number;
  presenter?: PresentationSink;
  transport?: Transport;
}
export type BattleSession = LiveGameSession & {
  config: BattleConfig;
  appearances: Record<EntityId, CharacterAppearance>;
};

function placeTeams(
  map: CompiledMap,
  slots: CombatantSlot[],
  content: ContentBundle,
  templates: Map<string, string>,
  bell: boolean,
) {
  const taken: { pos: Vec3; radius: number }[] = [];
  const hints = { alpha: spawnHints(map.def, 'alpha'), beta: spawnHints(map.def, 'beta') };
  const index = { alpha: 0, beta: 0 };
  const cell = map.def.cell;
  function findCell(origin: Vec3, radius: number) {
    const col = Math.floor(origin.x / cell),
      row = Math.floor(origin.z / cell);
    for (let ring = 0; ring <= Math.max(map.cols, map.rows); ring++) {
      for (let dz = -ring; dz <= ring; dz++)
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const x = col + dx,
            z = row + dz;
          if (x < 0 || x >= map.cols || z < 0 || z >= map.rows) continue;
          const i = z * map.cols + x;
          if (!map.walkable[i]) continue;
          const pos = { x: (x + 0.5) * cell, y: map.height[i] ?? 0, z: (z + 0.5) * cell };
          if (taken.some((other) => flatDistance(pos, other.pos) < radius + other.radius)) continue;
          // Pathfinding checks wall/ledge clearance for the actual creature footprint.
          if (!findPath(map, pos, pos, { radius })) continue;
          const anchor = taken[0];
          // The first hero may stand in a passage too narrow for a Huge boss.
          // Require connectivity for the smaller combatant; the candidate's own
          // clearance was already checked above.
          if (anchor && !findPath(map, anchor.pos, pos, { radius: Math.min(radius, anchor.radius) })) continue;
          taken.push({ pos, radius });
          return pos;
        }
    }
    throw new Error('battle.noWalkableSpawn');
  }
  return slots.map(({ slotId, team }): MapSpawn => {
    const points = hints[team];
    const hint = points.length ? points[index[team]++ % points.length] : undefined;
    const alpha = team === 'alpha';
    // The regular bridge deliberately starts Beta farther back. Mirror the first four
    // lanes for the tournament; retain the two tower slots for larger PvE encounters.
    const opposite = bell && !alpha ? hints.alpha[index.beta - 1]?.pos : undefined;
    const origin = opposite
      ? { ...opposite, x: map.def.size.w - opposite.x, z: map.def.size.d - opposite.z }
      : (hint?.pos ?? { x: map.def.size.w / 2, z: map.def.size.d * (alpha ? 0.15 : 0.85), y: 0 });
    const entityTemplate = templates.get(slotId);
    const template = entityTemplate && content.creatures[entityTemplate];
    if (!template || !entityTemplate) throw new Error('battle.noTemplate');
    return {
      id: slotId,
      entityTemplate,
      faction: alpha ? 'party' : 'hostile',
      facing: hint?.facing ?? (alpha ? 0 : Math.PI),
      pos: findCell(origin, footprintRadius(template.size)),
    };
  });
}

/** Deterministic setup shared by offline sessions, clients and the authoritative relay. */
export function buildBattleScenario(config: BattleConfig, packs: readonly string[] = STAGE0_PACKS, customMap?: MapDef) {
  const base = loadBundle(packs);
  if (customMap) {
    if (
      customMap.id !== config.arenaId ||
      !customMap.id.startsWith('custom_') ||
      Object.hasOwn(base.maps, customMap.id)
    )
      throw new Error('battle.invalidCustomMap');
    base.maps = { ...base.maps, [customMap.id]: structuredClone(customMap) };
  }
  const validation = validateBattleConfig(config, base);
  if (!validation.ok) throw new Error(`battle.invalidConfig: ${JSON.stringify(validation.errors)}`);
  const arena = base.maps[config.arenaId];
  if (!arena) throw new Error('battle.noArena');
  const content: ContentBundle = {
    ...base,
    creatures: { ...base.creatures },
    maps: { ...base.maps },
    scenarios: { ...base.scenarios },
    loc: { en: { ...base.loc.en }, ru: { ...base.loc.ru } },
  };
  const appearances: Record<EntityId, CharacterAppearance> = {};
  const templates = new Map<string, string>();
  const slots = [...config.alpha, ...config.beta];
  for (const slot of slots) {
    const { slotId, source } = slot;
    const custom = source.kind === 'custom' ? source.draft : undefined;
    const template =
      source.kind === 'custom' ? buildCreatureTemplate(source.draft, base) : base.creatures[source.templateId];
    if (!template) throw new Error('battle.noTemplate');
    const display = slot.displayName ?? custom?.name;
    const rawAppearance = slot.appearance ?? custom?.appearance;
    const appearance = rawAppearance
      ? {
          ...rawAppearance,
          ...(custom
            ? {
                speciesId: custom.speciesId,
                outfitStyle: inferOutfitStyle({
                  bodyItemId: custom.equipment.body,
                  classId: custom.classId,
                  content: base,
                }),
              }
            : {
                ...(rawAppearance.speciesId || template.species
                  ? { speciesId: rawAppearance.speciesId ?? template.species }
                  : {}),
                outfitStyle:
                  rawAppearance.outfitStyle ??
                  inferOutfitStyle({
                    bodyItemId: template.equipment?.body,
                    classId: template.classes?.[0]?.classId,
                    content: base,
                  }),
              }),
        }
      : undefined;
    if (appearance) appearances[slotId] = appearance;
    if (display || appearance) {
      // Namespace per slot: two players may import the same draft or rename the same monster.
      const id = `battle:${slotId}`;
      const name = display ? `battle.${slotId}.name` : template.name;
      if (display) content.loc.en[name] = content.loc.ru[name] = display;
      content.creatures[id] = { ...template, id, name, ...(appearance ? { portrait: appearance.portraitId } : {}) };
      templates.set(slotId, id);
    } else templates.set(slotId, template.id);
  }
  // Spawns do not affect the navigation mesh. Fill the new definition, never the pack's map.
  const def = { ...arena };
  const map = compileMap(def);
  def.spawns = placeTeams(map, slots, content, templates, !!config.objective);
  content.maps[arena.id] = def;
  const scenario: ScenarioDef = {
    id: `battle-sim:${arena.id}`,
    mapId: arena.id,
    party: [],
    npcs: [],
    encounters: {},
    dialogues: [],
    houseRules: config.houseRules,
  };
  for (const { slotId, team, controller } of slots) {
    const templateId = templates.get(slotId);
    if (!templateId) throw new Error('battle.noTemplate');
    const entry = { templateId, spawnId: slotId };
    if (team === 'alpha') scenario.party.push({ ...entry, controller });
    else scenario.npcs.push({ ...entry, faction: 'hostile' });
  }
  content.scenarios[scenario.id] = scenario;
  const state = createInitialState({ content, map, seed: config.seed, scenario });
  for (const s of slots) {
    const entity = state.entities[s.slotId];
    if (!entity) throw new Error('battle.missingSpawn');
    entity.controller = s.controller;
  }
  const events: GameEvent[] = [];
  if (config.aiDifficulty) state.flags['battle.aiDifficulty'] = config.aiDifficulty;
  if (config.objective) Object.assign(state.flags, bellFlags(config.objective, map));
  startCombat(state, { participants: slots.map((s) => s.slotId) }, content, events, map);
  if (config.objective) state.flags['bell.controller'] = bellController(state, content);
  return { state, content, map, events, appearances };
}

export function createBattleSession(input: BattleConfig, opts: BattleSessionOptions = {}): BattleSession {
  const config = structuredClone(input);
  const { state, content, events, appearances } = buildBattleScenario(config, opts.packs, opts.customMap);
  const session = createSession({
    ...opts,
    content,
    saveState: state,
    initialEvents: events,
    localPlayerId: config.localPlayerId,
  });
  return Object.assign(session, { config, appearances });
}
