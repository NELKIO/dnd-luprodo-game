import { MapDefSchema } from '@luprodo/content';
import { type CombatantSlot, spawnHints, type TeamSide, validateBattlePlacement } from '@luprodo/game';
import {
  type CompiledMap,
  type ContentBundle,
  canLand,
  compileMap,
  coverBetween,
  type MapDef,
  type MapProp,
  OCCUPANT_RADIUS,
  type Vec3,
} from '@luprodo/rules';
import type { MapEditorKey } from '../i18n/mapEditorLoc';

export const TILE = 1.5;
export const MIN_SIZE = 6;
export const MAX_SIZE = 32;
export const TERRAIN = ['flat', 'rise', 'peak', 'pit', 'water', 'rough', 'blocked'] as const;
export const OBJECTS = [
  'pillar',
  'low',
  'wall',
  'tree',
  'sakura',
  'crate',
  'wagon',
  'brazier',
  'torch',
  'oil',
  'rune',
  'bridge',
] as const;
export const THEMES = ['academy', 'ruins', 'throne', 'road', 'forest'] as const;
export const TIMES = ['day', 'dusk', 'night'] as const;
export const SIDES = ['player', 'enemy'] as const;
export const LIMIT = { player: 6, enemy: 8 };
export type Side = (typeof SIDES)[number];
export type Terrain = (typeof TERRAIN)[number];
export type Feature = (typeof OBJECTS)[number];
export type Brush = Terrain | Feature | Side | 'erase';
export interface Tile {
  terrain: Terrain;
  object?: Feature | 'cartEnd';
  spawn?: Side;
}
export interface EditorMap {
  id: string;
  name: string;
  width: number;
  height: number;
  theme: (typeof THEMES)[number];
  time: (typeof TIMES)[number];
  tiles: Tile[];
}
export interface Mirror {
  x?: boolean;
  y?: boolean;
}
export const newId = () =>
  `custom_${Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('_')}`;
export const validSize = (n: number) => Number.isInteger(n) && n >= MIN_SIZE && n <= MAX_SIZE;
export function emptyTiles(width: number, height: number): Tile[] {
  if (!validSize(width) || !validSize(height)) throw new RangeError('badMap');
  return Array.from({ length: width * height }, () => ({ terrain: 'flat' }));
}
export function emptyMap(name: string, width = 16, height = 12): EditorMap {
  return {
    id: newId(),
    name,
    width,
    height,
    theme: 'academy',
    time: 'day',
    tiles: emptyTiles(width, height),
  };
}
export function resizeMap(map: EditorMap, width: number, height: number): EditorMap {
  if (map.width === width && map.height === height) return map;
  const tiles = emptyTiles(width, height);
  for (let y = 0; y < Math.min(height, map.height); y++)
    for (let x = 0; x < Math.min(width, map.width); x++) {
      const t = map.tiles[x + y * map.width];
      if (t) tiles[x + y * width] = t.object === 'wagon' && x === width - 1 ? { terrain: t.terrain } : t;
    }
  return { ...map, width, height, tiles };
}
export function mirroredCells(map: EditorMap, i: number, mirror: Mirror = {}, span = 1): number[] {
  const x = i % map.width,
    y = Math.floor(i / map.width);
  if (!Number.isInteger(i) || i < 0 || i >= map.tiles.length || x + span > map.width) return [];
  const xs = mirror.x ? [x, map.width - x - span] : [x];
  const ys = mirror.y ? [y, map.height - 1 - y] : [y];
  return [...new Set(ys.flatMap((r) => xs.map((c) => r * map.width + c)))];
}
export const elevation = (t: Tile) =>
  t.object === 'bridge' ? 0 : t.terrain === 'peak' ? 2 : t.terrain === 'rise' ? 1 : 0;
export const openTile = (t: Tile) =>
  t.object === 'bridge' || (!t.object && t.terrain !== 'pit' && t.terrain !== 'blocked');
const baseTerrain = (t: Tile) => (t.terrain === 'pit' || t.terrain === 'blocked' ? 'flat' : t.terrain);
const sameTile = (a: Tile, b: Tile) => a.terrain === b.terrain && a.object === b.object && a.spawn === b.spawn;

/** A whole stroke is immutable. Overlapping mirror cells (notably the eraser) are applied once. */
export function paintCells(map: EditorMap, indices: readonly number[], brush: Brush, mirror: Mirror = {}): EditorMap {
  const cells = new Set(indices.flatMap((i) => mirroredCells(map, i, mirror, brush === 'wagon' ? 2 : 1)));
  const tiles = map.tiles.slice();
  const spawn = brush === 'player' || brush === 'enemy' ? brush : null;
  if (spawn) {
    const count = tiles.filter((t) => t.spawn === spawn).length;
    if (
      count + [...cells].filter((i) => tiles[i]?.spawn !== spawn).length > LIMIT[spawn] ||
      [...cells].some((i) => !openTile(tiles[i] as Tile))
    )
      return map;
  }
  const removeCart = (i: number) => {
    const t = tiles[i];
    if (t?.object !== 'wagon' && t?.object !== 'cartEnd') return;
    const start = t.object === 'wagon' ? i : i - 1;
    tiles[start] = { terrain: t.terrain };
    tiles[start + 1] = { terrain: t.terrain };
  };
  for (const i of cells) {
    const t = tiles[i] as Tile;
    if (spawn) {
      tiles[i] = { ...t, spawn };
      continue;
    }
    if (brush === 'erase') {
      if (t.spawn) tiles[i] = { terrain: t.terrain, object: t.object };
      else if (t.object) {
        removeCart(i);
        tiles[i] = { terrain: t.terrain };
      } else tiles[i] = { terrain: 'flat' };
    } else if (brush === 'wagon') {
      const next = tiles[i + 1];
      if (
        !next ||
        cells.has(i + 1) ||
        t.terrain !== next.terrain ||
        baseTerrain(t) !== t.terrain ||
        t.spawn ||
        next.spawn ||
        t.object ||
        next.object
      )
        return map;
      tiles[i] = { terrain: t.terrain, object: 'wagon' };
      tiles[i + 1] = { terrain: t.terrain, object: 'cartEnd' };
    } else if ((TERRAIN as readonly string[]).includes(brush)) {
      removeCart(i);
      if (brush === 'pit' || brush === 'blocked') tiles[i] = { terrain: brush };
      else
        tiles[i] = {
          ...tiles[i],
          terrain: brush as Terrain,
          object: tiles[i]?.object === 'bridge' ? undefined : tiles[i]?.object,
        };
    } else if (brush === 'bridge') {
      removeCart(i);
      tiles[i] = {
        terrain: t.terrain === 'pit' || t.terrain === 'water' ? t.terrain : 'flat',
        object: 'bridge',
        spawn: t.spawn,
      };
    } else {
      removeCart(i);
      tiles[i] = { terrain: baseTerrain(t), object: brush as Feature };
    }
  }
  return tiles.some((t, i) => !sameTile(t, map.tiles[i] as Tile)) ? { ...map, tiles } : map;
}

export interface History {
  past: EditorMap[];
  present: EditorMap;
  future: EditorMap[];
}
export const historyOf = (present: EditorMap): History => ({ past: [], present, future: [] });
export function commit(h: History, present: EditorMap): History {
  return h.present === present ? h : { past: [...h.past.slice(-49), h.present], present, future: [] };
}
export function undo(h: History): History {
  const present = h.past.at(-1);
  return present ? { past: h.past.slice(0, -1), present, future: [h.present, ...h.future] } : h;
}
export function redo(h: History): History {
  const present = h.future[0];
  return present ? { past: [...h.past, h.present], present, future: h.future.slice(1) } : h;
}

export function validLayout(m: EditorMap): boolean {
  if (
    !m ||
    typeof m.id !== 'string' ||
    !/^custom_[A-Za-z0-9_-]{1,56}$/.test(m.id) ||
    !validSize(m.width) ||
    !validSize(m.height) ||
    !THEMES.includes(m.theme) ||
    !TIMES.includes(m.time) ||
    !Array.isArray(m.tiles) ||
    m.tiles.length !== m.width * m.height
  )
    return false;
  const counts = { player: 0, enemy: 0 };
  for (const [i, t] of m.tiles.entries()) {
    if (!t || !TERRAIN.includes(t.terrain)) return false;
    if (t.spawn !== undefined && (!SIDES.includes(t.spawn) || !openTile(t) || ++counts[t.spawn] > LIMIT[t.spawn]))
      return false;
    if (
      t.object === 'wagon' &&
      (i % m.width === m.width - 1 || m.tiles[i + 1]?.object !== 'cartEnd' || m.tiles[i + 1]?.terrain !== t.terrain)
    )
      return false;
    if (t.object === 'cartEnd' && (i % m.width === 0 || m.tiles[i - 1]?.object !== 'wagon')) return false;
    if (t.object === 'bridge' && !['flat', 'pit', 'water'].includes(t.terrain)) return false;
    if (
      t.object !== undefined &&
      t.object !== 'bridge' &&
      ((t.object !== 'cartEnd' && !OBJECTS.includes(t.object)) || baseTerrain(t) !== t.terrain)
    )
      return false;
  }
  return true;
}
export const validName = (s: string) =>
  typeof s === 'string' &&
  !!s.trim() &&
  s.length <= 64 &&
  !Object.hasOwn(Object.prototype, s.trim()) &&
  !/[\p{Cc}\p{Cf}]/u.test(s);
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export function tilePoint(map: EditorMap, i: number): Vec3 {
  const t = map.tiles[i] as Tile;
  const y =
    t.object === 'bridge' ? 0 : t.terrain === 'water' ? -0.15 : t.terrain === 'rough' ? 0.25 : elevation(t) * TILE;
  return v(((i % map.width) + 0.5) * TILE, y, (Math.floor(i / map.width) + 0.5) * TILE);
}
export function neighbours(map: EditorMap, i: number): number[] {
  const w = map.width;
  return [i - w, i + w, ...(i % w ? [i - 1] : []), ...(i % w < w - 1 ? [i + 1] : [])].filter(
    (n) => n >= 0 && n < map.tiles.length,
  );
}
/** Flood fill without diagonal corner cutting. Consecutive levels are connected by bidirectional ladder links. */
export function reachableTiles(map: EditorMap, start: number, pass: boolean[], seen = new Set<number>()) {
  if (!pass[start] || seen.has(start)) return [];
  const queue = [start];
  seen.add(start);
  for (const i of queue)
    for (const n of neighbours(map, i)) {
      if (!pass[n] || seen.has(n) || Math.abs(elevation(map.tiles[i] as Tile) - elevation(map.tiles[n] as Tile)) > 1)
        continue;
      seen.add(n);
      queue.push(n);
    }
  return queue;
}
const themeStyle = {
  academy: ['academy_marble', 'warm-low-sun'],
  ruins: ['astral_marble', 'outdoor-astral'],
  throne: ['royal_marble', 'indoor-throne'],
  road: ['countryside_meadow', 'outdoor-countryside'],
  forest: ['countryside_meadow', 'outdoor-forest'],
} as const;
const propShape = {
  tree: ['tree', 0.5, 3.8, 0.5],
  sakura: ['tree', 0.5, 3.8, 0.5],
  crate: ['crate', 0.5, 1, 0.5],
  wagon: ['wagon', 1.25, 1.8, 0.75],
  brazier: ['brazier', 0.4, 1.1, 0.4],
  oil: ['barrel_oil', 0.25, 1, 0.25],
  rune: ['boulder', 0.65, 1.4, 0.65],
} as const;

/** One non-overlapping surface per tactical tile. The renderer uses tags, not arbitrary material names, for kit variants. */
function surface(map: EditorMap, def: MapDef, i: number, t: Tile, p: Vec3) {
  const { x, y, z } = p;
  const min = v(x - 0.75, -0.4, z - 0.75),
    max = v(x + 0.75, y, z + 0.75);
  const id = `tile_${i}`;
  const [material] = themeStyle[map.theme];
  const bridge = t.object === 'bridge';
  if (!bridge && t.terrain === 'pit') {
    // As on astralBridge: empty space defaults to walkable in rules. A void mask blocks movement but not rays.
    def.brushes.push({ id, kind: 'wall', min, max: { ...max, y: 0.01 }, material: 'void' });
    return;
  }
  const tags: string[] = [];
  if (map.theme === 'throne') tags.push('indoor');
  if (map.theme === 'forest' || map.theme === 'road') tags.push('meadow');
  if (map.theme === 'ruins' || bridge || t.terrain === 'water') tags.push('runic');
  if (bridge) tags.push('bridge');
  if (!bridge && t.terrain === 'water') tags.push('water', 'difficult');
  if (t.terrain === 'rough') tags.push('difficult');
  const raised = elevation(t) > 0;
  const platform = bridge || raised || t.terrain === 'water' || map.theme === 'ruins';
  def.brushes.push({
    id,
    kind: platform ? 'platform' : 'floor',
    material: bridge ? 'astral_marble' : t.terrain === 'water' ? 'shallow_water' : material,
    min: raised ? { ...min, y: 0 } : min,
    max,
    tags,
  });
  if (t.terrain === 'rough') def.props.push({ id: `debris_${i}`, kind: 'debris', pos: p, rotY: 0 });
  if (!platform && Math.abs(z - def.size.d / 2) < 1.6 && (map.theme === 'road' || map.theme === 'throne')) {
    const road = map.theme === 'road';
    def.brushes.push({
      id: `path_${i}`,
      kind: 'floor',
      material: road ? 'cobble_road' : 'royal_carpet',
      min,
      max,
      tags: [road ? 'road' : 'carpet'],
    });
  }
}
function obstacle(def: MapDef, t: Tile, i: number, p: Vec3) {
  const { x, y, z } = p;
  const o = t.object;
  if (t.terrain === 'blocked' || o === 'wall' || o === 'low' || o === 'pillar' || o === 'torch') {
    const pillar = o === 'pillar' || o === 'torch';
    const r = o === 'torch' ? 0.28 : pillar ? 0.5 : 0.75;
    const depth = o === 'low' ? 0.32 : r;
    const h = o === 'low' ? 1.1 : o === 'torch' ? 1.2 : pillar ? 3.8 : 3;
    def.brushes.push({
      id: `stone_${i}`,
      kind: pillar ? 'pillar' : 'wall',
      min: v(x - r, y, z - depth),
      max: v(x + r, y + h, z + depth),
      material: o === 'low' ? 'limestone_balustrade' : 'limestone_blocks',
      tags: o === 'low' ? ['parapet'] : [],
    });
    if (o === 'torch')
      def.props.push({ id: `torch_${i}`, kind: 'torch', pos: v(x, y + h, z), rotY: 0, interact: ['use'] });
  } else if (o && o !== 'bridge' && o !== 'cartEnd') {
    const [kind, w, h, d] = propShape[o];
    const prop: MapProp = {
      id: `${o}_${i}`,
      kind,
      pos: o === 'wagon' ? v(x + 0.75, y, z) : p,
      rotY: o === 'sakura' ? Math.PI / 2 : 0,
      blocks: { min: v(-w, 0, -d), max: v(w, h, d) },
    };
    if (o === 'oil') prop.hazardOnBreak = 'fire';
    def.props.push(prop);
  }
}

/** Unchecked only for the live preview, which also works while the title is empty. */
function definition(map: EditorMap): MapDef {
  const { theme, time } = map;
  const w = map.width * TILE,
    d = map.height * TILE;
  const def: MapDef = {
    id: map.id,
    name: map.name.trim(),
    size: { w, d },
    cell: 0.5,
    brushes: [],
    props: [],
    spawns: [],
    zones: [
      {
        id: 'camera',
        kind: 'cameraBounds',
        poly: [
          { x: 0, z: 0 },
          { x: w, z: 0 },
          { x: w, z: d },
          { x: 0, z: d },
        ],
      },
    ],
    lighting: {
      timeOfDay: time,
      mood: themeStyle[theme][1],
      fog: time === 'night' ? 0.022 : time === 'dusk' ? 0.015 : 0.008,
      sunDir: time === 'day' ? v(-0.6, 0.8, -0.35) : time === 'dusk' ? v(-0.85, 0.21, -0.48) : v(0.65, 0.45, 0.4),
    },
    climbLinks: [],
  };
  const counts = { player: 0, enemy: 0 };
  for (const [i, t] of map.tiles.entries()) {
    const p = tilePoint(map, i);
    surface(map, def, i, t, p);
    obstacle(def, t, i, p);
    if (t.spawn) {
      const a = t.spawn === 'player';
      def.spawns.push({
        id: `team${a ? 'A' : 'B'}_${++counts[t.spawn]}`,
        entityTemplate: a ? 'kairen' : 'goblin',
        pos: p,
        faction: a ? 'party' : 'hostile',
        facing: a ? Math.PI / 2 : -Math.PI / 2,
      });
    }
    if (!openTile(t)) continue;
    for (const n of neighbours(map, i)) {
      const next = map.tiles[n] as Tile;
      if (!openTile(next) || elevation(next) !== elevation(t) + 1) continue;
      const to = tilePoint(map, n);
      def.climbLinks?.push({ from: p, to, kind: 'ladder' });
      def.props.push({
        id: `ladder_${i}_${n}`,
        kind: 'ladder',
        rotY: Math.atan2(p.x - to.x, p.z - to.z),
        pos: v((p.x + to.x) / 2, p.y, (p.z + to.z) / 2),
        interact: ['climb'],
      });
    }
  }
  // Teams may start on any edge, including north/south in copied arenas.
  for (const spawn of def.spawns) {
    const opponents = def.spawns.filter((s) => s.faction !== spawn.faction);
    const dx = opponents.reduce((sum, s) => sum + s.pos.x - spawn.pos.x, 0);
    const dz = opponents.reduce((sum, s) => sum + s.pos.z - spawn.pos.z, 0);
    if (dx || dz) spawn.facing = Math.atan2(dx, dz);
  }
  return def;
}
export function compileCustomMap(map: EditorMap): MapDef {
  if (!validLayout(map) || !validName(map.name)) throw new Error('badMap');
  return MapDefSchema.parse(definition(map));
}

// Check the editor's actual default fighters, not hypothetical boss-sized replacements.
function usableStarts(def: MapDef) {
  const team = (side: TeamSide): CombatantSlot[] =>
    spawnHints(def, side).map(({ id, entityTemplate }) => ({
      slotId: id,
      team: side,
      controller: 'ai',
      source: { kind: 'template', templateId: entityTemplate },
    }));
  return validateBattlePlacement(
    { arenaId: def.id, mode: 'spectate', preset: 'sakura', seed: 'editor', alpha: team('alpha'), beta: team('beta') },
    def,
  ).ok;
}

export interface Analysis {
  ok: boolean;
  errors: MapEditorKey[];
  warnings: MapEditorKey[];
  unreachable: number[];
  playerSpawns: number[];
  enemySpawns: number[];
  passable: number;
  cover: number;
  compiled?: CompiledMap;
}
export function validateCustomMap(map: EditorMap, content?: ContentBundle): Analysis {
  const a: Analysis = {
    ok: false,
    errors: [],
    warnings: [],
    unreachable: [],
    playerSpawns: [],
    enemySpawns: [],
    passable: 0,
    cover: 0,
  };
  if (!validLayout(map)) {
    a.errors.push('badMap');
    return a;
  }
  if (!validName(map.name)) a.errors.push('badName');
  const def = definition({ ...map, name: validName(map.name) ? map.name : map.id });
  const ids = new Set<string>();
  for (const { id } of [...def.brushes, ...def.props, ...def.spawns, ...def.zones]) {
    if (ids.has(id) || !/^[a-zA-Z0-9_]+$/.test(id)) {
      a.errors.push('badMap');
      return a;
    }
    ids.add(id);
  }
  if (
    content &&
    (def.spawns.some((s) => !content.creatures[s.entityTemplate]) ||
      def.props.some((p) => !content.props?.[p.kind] || (p.hazardOnBreak && !content.hazards[p.hazardOnBreak])))
  )
    a.errors.push('badRef');
  const compiled = compileMap(def);
  a.compiled = compiled;
  const pass = map.tiles.map((t, i) => openTile(t) && canLand(compiled, tilePoint(map, i), OCCUPANT_RADIUS));
  for (const [i, t] of map.tiles.entries()) {
    if (t.spawn === 'player') a.playerSpawns.push(i);
    if (t.spawn === 'enemy') a.enemySpawns.push(i);
    if (pass[i]) a.passable++;
    else if (t.terrain !== 'pit') a.cover++;
  }
  const { playerSpawns: players, enemySpawns: enemies } = a;
  const first = players[0];
  if (first === undefined) a.errors.push('needPlayer');
  if (!enemies.length) a.errors.push('needEnemy');
  if (first !== undefined && enemies.length) {
    const visited = new Set(reachableTiles(map, first, pass));
    a.unreachable = [...players, ...enemies].filter((i) => !visited.has(i));
    if (a.unreachable.length) a.errors.push('disconnected');
    else if (!a.errors.length && !usableStarts(def)) a.errors.push('unusableStarts');
    const mean = (list: number[], fn: (i: number) => number) => list.reduce((sum, i) => sum + fn(i), 0) / list.length;
    const height = (i: number) => tilePoint(map, i).y;
    if (Math.abs(mean(players, height) - mean(enemies, height)) >= 0.75) a.warnings.push('uneven');
    const protectedRatio = (targets: number[], sources: number[]) =>
      mean(targets, (i) =>
        mean(sources, (j) => Number(coverBetween(compiled, tilePoint(map, j), tilePoint(map, i)) !== 'none')),
      );
    if (Math.abs(protectedRatio(players, enemies) - protectedRatio(enemies, players)) >= 0.3)
      a.warnings.push('coverBias');
  }
  if (a.cover < map.tiles.length * 0.035) a.warnings.push('exposed');
  if (a.passable < map.tiles.length * 0.45) a.warnings.push('crowded');
  a.ok = !a.errors.length;
  return a;
}
