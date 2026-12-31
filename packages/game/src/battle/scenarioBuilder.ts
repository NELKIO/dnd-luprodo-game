import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  BASE_REACH,
  type CompiledMap,
  type ContentBundle,
  canLand,
  compileMap,
  createInitialState,
  type EntityId,
  findPath,
  flatDistance,
  footprintRadius,
  type GameEvent,
  hasLineOfSight,
  type MapDef,
  type MapSpawn,
  type ScenarioDef,
  startCombat,
  type Vec3,
} from '@luprodo/rules';
import { withWallRelease } from '../ai/walls';
import { type CharacterAppearance, inferOutfitStyle } from '../creator/appearance';
import { buildCreatureTemplate, type ValidationResult } from '../creator/builder';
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

class SpawnError extends Error {
  constructor(readonly field: string) {
    super(`battle.noWalkableSpawn: ${field}`);
  }
}

type Footprint = { pos: Vec3; radius: number };

// A creature can reach a legal attack position even if it cannot stand on the target's
// own cell. Probe the entire melee band so a narrow doorway between two rays works too.
function approachCells(map: CompiledMap, radius: number, targets: Footprint[]) {
  const cell = map.def.cell;
  const cells = new Map<number, Vec3>();
  for (const target of targets) {
    const span = Math.ceil((target.radius + radius + BASE_REACH) / cell);
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        const x = target.pos.x + dx * cell,
          z = target.pos.z + dz * cell;
        if (x < 0 || z < 0 || x >= map.def.size.w || z >= map.def.size.d) continue;
        const i = Math.floor(z / cell) * map.cols + Math.floor(x / cell);
        if (!map.walkable[i] || cells.has(i)) continue;
        const pos = { x, z, y: map.height[i] ?? 0 };
        const gap = flatDistance(pos, target.pos) - radius - target.radius;
        const dy = pos.y - target.pos.y;
        if (gap < 0 || gap * gap + dy * dy > BASE_REACH * BASE_REACH) continue;
        if (targets.some((other) => flatDistance(pos, other.pos) < radius + other.radius)) continue;
        if (canLand(map, pos, radius) && hasLineOfSight(map, pos, target.pos)) cells.set(i, pos);
      }
    }
  }
  return [...cells.values()];
}

function placeTeams(
  map: CompiledMap,
  slots: CombatantSlot[],
  content: ContentBundle,
  templates: Map<string, string>,
  bell: boolean,
  useLadderEdge = false,
) {
  const taken: Footprint[] = [];
  const hints = { alpha: spawnHints(map.def, 'alpha'), beta: spawnHints(map.def, 'beta') };
  const index = { alpha: 0, beta: 0 };
  const cell = map.def.cell;
  // Only permanent geometry and the opposing formation matter: allies may move
  // away or let the mover through. Cache endpoint probes per team and footprint.
  const approaches = { alpha: new Map<number, Vec3[]>(), beta: new Map<number, Vec3[]>() };
  const stranded = new Map<number, Vec3[]>();
  function canEngage(team: CombatantSlot['team'], pos: Vec3, radius: number) {
    let cells = approaches[team].get(radius);
    if (!cells) {
      const targets = team === 'beta' ? taken.slice(0, index.alpha) : taken.slice(index.alpha);
      cells = approachCells(map, radius, targets);
      approaches[team].set(radius, cells);
    }
    if (team === 'alpha') return cells.some((to) => findPath(map, pos, to, { radius }));
    // Avoid rechecking every attack cell from every point of the same stranded
    // island. Link direction matters: a failed origin must be able to reach pos.
    const failed = stranded.get(radius) ?? [];
    if (!cells.length || failed.some((from) => findPath(map, from, pos, { radius }))) return false;
    if (cells.some((to) => findPath(map, pos, to, { radius }))) return true;
    failed.push(pos);
    stranded.set(radius, failed);
    return false;
  }
  function findCell(origin: Vec3, radius: number, team: CombatantSlot['team']) {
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
          if (!canLand(map, pos, radius)) continue;
          if (team === 'beta' && !canEngage(team, pos, radius)) continue;
          taken.push({ pos, radius });
          return pos;
        }
    }
    throw new SpawnError(`${team}.${index[team] - 1}`);
  }
  const spawns = slots.map(({ slotId, team }): MapSpawn => {
    const points = hints[team];
    const ordinal = index[team]++;
    const hint = points.length ? points[ordinal % points.length] : undefined;
    const alpha = team === 'alpha';
    // The regular bridge deliberately starts Beta farther back. Mirror the first four
    // lanes for the tournament; retain the two tower slots for larger PvE encounters.
    const opposite = bell && !alpha ? hints.alpha[index.beta - 1]?.pos : undefined;
    let origin = opposite
      ? { ...opposite, x: map.def.size.w - opposite.x, z: map.def.size.d - opposite.z }
      : (hint?.pos ?? { x: map.def.size.w / 2, z: map.def.size.d * (alpha ? 0.15 : 0.85), y: 0 });
    if (useLadderEdge && hint) {
      // A one-tile platform can be too small to share, even at the top of a
      // working ladder. Stand one cell nearer its foot, on the same platform.
      const ladder = map.def.climbLinks?.find(
        (link) => link.kind === 'ladder' && link.to.y > link.from.y && flatDistance(link.to, origin) === 0,
      );
      if (ladder) {
        origin = {
          x: origin.x + Math.sign(ladder.from.x - origin.x) * cell,
          y: origin.y,
          z: origin.z + Math.sign(ladder.from.z - origin.z) * cell,
        };
      }
    }
    const entityTemplate = templates.get(slotId);
    const template = entityTemplate && content.creatures[entityTemplate];
    if (!template || !entityTemplate) throw new Error('battle.noTemplate');
    const radius = footprintRadius(template.size);
    const caravan = !alpha && radius >= 1 && map.def.id === 'caravanAmbush';
    if (caravan && index.beta === 1) origin = { x: 21.75, y: 0, z: 14.25 };
    if (!alpha && radius >= 1.5) {
      if (map.def.id === 'academyHall' && index.beta === 5) origin = { x: 4.25, y: 3, z: 31.75 };
      // The gallery stairs are only 2 m wide; keep Huge replacements on the court.
      if (map.def.id === 'trialCourtyard' && hint?.id === 'lissa') origin = { x: 16.25, y: 0, z: 23.75 };
      // The oil barrels at both tower exits narrow the stairs below Huge clearance.
      if (map.def.id === 'astralBridge' && index.beta >= 5) {
        origin = { x: 37.25, y: 0, z: index.beta === 5 ? 25.75 : 8.25 };
      }
    }
    return {
      id: slotId,
      entityTemplate,
      faction: alpha ? 'party' : 'hostile',
      facing: hint?.facing ?? (alpha ? 0 : Math.PI),
      pos: findCell(origin, radius, team),
    };
  });
  for (const [i, hero] of taken.slice(0, index.alpha).entries()) {
    if (!canEngage('alpha', hero.pos, hero.radius)) throw new SpawnError(`alpha.${i}`);
  }
  return spawns;
}

function withArena(base: ContentBundle, config: BattleConfig, customMap?: MapDef): ContentBundle | undefined {
  if (!customMap) return base;
  if (customMap.id !== config.arenaId || !customMap.id.startsWith('custom_') || Object.hasOwn(base.maps, customMap.id))
    return;
  return { ...base, maps: { ...base.maps, [customMap.id]: customMap } };
}

function prepareBattle(config: BattleConfig, base: ContentBundle) {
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
      source.kind === 'custom' ? buildCreatureTemplate(source.draft, content) : base.creatures[source.templateId];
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
      content.creatures[id] = {
        ...template,
        id,
        name,
        ...(source.kind === 'template'
          ? { tags: [`sourceTemplate:${source.templateId}`, ...(template.tags ?? [])] }
          : {}),
        ...(appearance ? { portrait: appearance.portraitId } : {}),
      };
      templates.set(slotId, id);
    } else templates.set(slotId, template.id);
  }
  // Spawns do not affect the navigation mesh. Fill the new definition, never the pack's map.
  const def = { ...arena };
  const map = compileMap(def);
  try {
    def.spawns = placeTeams(map, slots, content, templates, !!config.objective);
  } catch (error) {
    if (!(error instanceof SpawnError) || !arena.id.startsWith('custom_') || !arena.climbLinks?.length) throw error;
    def.spawns = placeTeams(map, slots, content, templates, !!config.objective, true);
  }
  content.maps[arena.id] = def;
  return { arena, content, templates, slots, appearances, map };
}

let preflightBase: ContentBundle | undefined;
const placements = new Map<string, ValidationResult>();
const customPlacements = new Map<string, ValidationResult>();

/** Offline lobby/editor preflight. Use the same deterministic placement as launch,
 * without rolling initiative, and invalidate on in-place edits to a custom map. */
export function validateBattlePlacement(config: BattleConfig, customMap?: MapDef): ValidationResult {
  preflightBase ??= withWallRelease(loadBundle(STAGE0_PACKS));
  const base = withArena(preflightBase, config, customMap);
  if (!base) return { ok: false, errors: [{ field: 'arenaId', code: 'invalidCustomMap' }] };
  const validation = validateBattleConfig(config, base);
  if (!validation.ok) return validation;
  // Placement depends on ordered footprints, not on stats, equipment or names.
  // Validate every draft above, but share path probes across equivalent formations.
  const footprint = ({ source }: CombatantSlot) =>
    footprintRadius(
      (source.kind === 'custom'
        ? base.species[source.draft.speciesId]?.size[0]
        : base.creatures[source.templateId]?.size) ?? 'medium',
    );
  const key = JSON.stringify([
    customMap ?? config.arenaId,
    !!config.objective,
    config.alpha.map(footprint),
    config.beta.map(footprint),
  ]);
  const cache = customMap ? customPlacements : placements;
  const cached = cache.get(key);
  if (cached) return structuredClone(cached);
  let result: ValidationResult = { ok: true, errors: [] };
  try {
    // Draft equipment can install additional definitions. Keep those local to this run.
    prepareBattle(config, {
      ...base,
      actions: { ...base.actions },
      items: { ...base.items },
      features: { ...base.features },
    });
  } catch (error) {
    if (error instanceof SpawnError) result = { ok: false, errors: [{ field: error.field, code: 'noWalkableSpawn' }] };
    else if (customMap && error instanceof Error && error.message.startsWith('rules.error.'))
      result = { ok: false, errors: [{ field: 'arenaId', code: 'invalidCustomMap' }] };
    else throw error;
  }
  if (cache.size >= (customMap ? 64 : 1024)) cache.clear();
  cache.set(key, result);
  return structuredClone(result);
}

/** Deterministic setup shared by offline sessions, clients and the authoritative relay. */
export function buildBattleScenario(config: BattleConfig, packs: readonly string[] = STAGE0_PACKS, customMap?: MapDef) {
  const base = withArena(withWallRelease(loadBundle(packs)), config, customMap && structuredClone(customMap));
  if (!base) throw new Error('battle.invalidCustomMap');
  const validation = validateBattleConfig(config, base);
  if (!validation.ok) throw new Error(`battle.invalidConfig: ${JSON.stringify(validation.errors)}`);
  const { arena, content, templates, slots, appearances, map } = prepareBattle(config, base);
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
  const ownerTemplate = arena.field?.lair?.ownerTemplate;
  const owner =
    config.field?.lair && ownerTemplate
      ? config.beta.find(
          (slot) =>
            slot.controller === 'ai' && slot.source.kind === 'template' && slot.source.templateId === ownerTemplate,
        )?.slotId
      : undefined;
  const field = arena.field && { weather: config.field?.weather ?? arena.field.weather, ...(owner ? { owner } : {}) };
  startCombat(state, { participants: slots.map((s) => s.slotId), ...(field ? { field } : {}) }, content, events, map);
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
