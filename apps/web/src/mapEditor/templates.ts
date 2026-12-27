import { compileMap, groundHeightAt, isDifficultTerrain, type MapDef, type Vec3 } from '@luprodo/rules';
import {
  type Brush,
  type EditorMap,
  emptyMap,
  type Feature,
  LIMIT,
  MAX_SIZE,
  MIN_SIZE,
  openTile,
  paintCells,
  reachableTiles,
  type Side,
  TILE,
} from './editorModel';

export const TEMPLATES = ['duel', 'crossing', 'convoy'] as const;
export type Template = (typeof TEMPLATES)[number];
const sizes = { duel: [12, 10], crossing: [16, 12], convoy: [20, 14] } as const;
export function createTemplate(key: Template, name: string): EditorMap {
  const [w, h] = sizes[key];
  let map = emptyMap(name, w, h);
  const symmetric = (brush: Brush, x: number, y: number) => {
    map = paintCells(map, [x + y * w], brush, { x: true, y: true });
  };
  if (key === 'duel') {
    symmetric('rise', 4, 1);
    symmetric('rise', 5, 1);
    symmetric('sakura', 1, 1);
    symmetric('pillar', 4, 3);
    symmetric('low', 3, 5);
    symmetric('brazier', 5, 1);
  } else if (key === 'crossing') {
    map = { ...map, theme: 'ruins', time: 'dusk' };
    for (let i = 0; i < h / 2; i++) {
      symmetric('pit', 7, i);
      symmetric('water', 6, i);
      if (i === 2 || i === 5) symmetric('bridge', 7, i);
    }
    symmetric('rune', 5, 3);
    symmetric('rise', 3, 1);
    symmetric('peak', 4, 1);
    symmetric('pillar', 4, 4);
    symmetric('torch', 2, 2);
  } else {
    map = { ...map, theme: 'road', time: 'night' };
    for (let x = 6; x < 10; x++) for (let y = 1; y < 4; y++) symmetric('rise', x, y);
    symmetric('tree', 1, 1);
    symmetric('tree', 3, 2);
    symmetric('tree', 5, 1);
    symmetric('tree', 2, 4);
    symmetric('rough', 7, 4);
    symmetric('crate', 5, 6);
    symmetric('oil', 9, 5);
    symmetric('brazier', 4, 3);
    map = paintCells(map, [7 + 6 * w, 11 + 7 * w], 'wagon');
  }
  for (const y of [h / 2 - 2, h / 2 - 1, h / 2, h / 2 + 1]) {
    map = paintCells(map, [1 + y * w], 'player');
    map = paintCells(map, [w - 2 + y * w], 'enemy');
  }
  return map;
}

const propBrush: Record<string, Feature> = {
  boulder: 'rune',
  barrel_oil: 'oil',
  tree: 'tree',
  brazier: 'brazier',
  torch: 'torch',
  crate: 'crate',
  chest: 'crate',
  desk: 'low',
  bookshelf: 'wall',
  throne: 'low',
  wagon: 'wagon',
};
const themes: Record<string, EditorMap['theme']> = {
  astralBridge: 'ruins',
  throneHall: 'throne',
  provincialRoad: 'road',
  caravanAmbush: 'road',
};

/** Quantize a live pack arena, not a second registry of hand-authored lookalikes. Snap thin walls by their centre lines. */
export function copyArena(source: MapDef, name: string): EditorMap {
  const size = (n: number) => Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.ceil(n / TILE)));
  const w = size(source.size.w),
    h = size(source.size.d);
  const map = emptyMap(name.slice(0, 64), w, h);
  map.time = source.lighting.timeOfDay === 'dawn' ? 'day' : source.lighting.timeOfDay;
  map.theme = themes[source.id] ?? 'academy';
  const compiled = compileMap(source);
  const dx = source.size.w / w,
    dz = source.size.d / h;
  const index = (x: number, z: number) =>
    Math.min(w - 1, Math.max(0, Math.floor(x / dx))) + w * Math.min(h - 1, Math.max(0, Math.floor(z / dz)));
  for (const [i, t] of map.tiles.entries()) {
    const x = ((i % w) + 0.5) * dx,
      z = (Math.floor(i / w) + 0.5) * dz;
    const y = groundHeightAt(compiled, x, z);
    t.terrain = y >= 2.25 ? 'peak' : y >= 0.75 ? 'rise' : isDifficultTerrain(compiled, { x, y, z }) ? 'rough' : 'flat';
  }
  for (const b of source.brushes) {
    if (b.kind !== 'wall' && b.kind !== 'pillar') continue;
    const thinX = b.max.x - b.min.x < dx,
      thinZ = b.max.z - b.min.z < dz;
    const middle = index((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2);
    for (const [i, t] of map.tiles.entries()) {
      const x = ((i % w) + 0.5) * dx,
        z = (Math.floor(i / w) + 0.5) * dz;
      if (thinX ? i % w !== middle % w : x < b.min.x || x >= b.max.x) continue;
      if (thinZ ? Math.floor(i / w) !== Math.floor(middle / w) : z < b.min.z || z >= b.max.z) continue;
      if (b.material === 'void') {
        map.tiles[i] = { terrain: 'pit' };
        continue;
      }
      if (b.max.y <= 0) continue;
      t.terrain = b.min.y >= 2.25 ? 'peak' : b.min.y >= 0.75 ? 'rise' : 'flat';
      t.object = b.kind === 'pillar' ? 'pillar' : b.max.y - b.min.y <= 1.2 ? 'low' : 'wall';
    }
  }
  for (const p of source.props) {
    const i = index(p.pos.x, p.pos.z),
      t = map.tiles[i];
    if (!t || !openTile(t) || p.state?.destroyed || p.state?.open) continue;
    const object = propBrush[p.kind];
    if (object === 'wagon') {
      const adjacent = map.tiles[i + 1];
      if ((i + 1) % w !== 0 && adjacent && !adjacent.object && t.terrain === adjacent.terrain) {
        t.object = 'wagon';
        adjacent.object = 'cartEnd';
      } else t.object = 'crate';
    } else if (object) t.object = object;
    else if (p.blocks) t.object = 'wall';
  }
  // Use the largest playable component: rounding a stair or a portcullis can otherwise isolate a whole team.
  const seen = new Set<number>();
  let region: number[] = [];
  const pass = map.tiles.map(openTile);
  for (const i of map.tiles.keys()) {
    const queue = reachableTiles(map, i, pass, seen);
    if (queue.length > region.length) region = queue;
  }
  const counts = { player: 0, enemy: 0 };
  const place = (side: Side, p: Vec3) => {
    if (counts[side] >= LIMIT[side]) return;
    const distance = (i: number) => (((i % w) + 0.5) * dx - p.x) ** 2 + ((Math.floor(i / w) + 0.5) * dz - p.z) ** 2;
    const i = region.filter((i) => !map.tiles[i]?.spawn).sort((a, b) => distance(a) - distance(b))[0];
    const t = i === undefined ? undefined : map.tiles[i];
    if (t) {
      t.spawn = side;
      counts[side]++;
    }
  };
  for (const s of source.spawns) if (s.faction !== 'neutral') place(s.faction === 'party' ? 'player' : 'enemy', s.pos);
  if (!counts.player) place('player', { x: 0, y: 0, z: source.size.d / 2 });
  if (!counts.enemy) place('enemy', { x: source.size.w, y: 0, z: source.size.d / 2 });
  return map;
}
