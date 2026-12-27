import { loadBundle, MapDefSchema, STAGE0_PACKS } from '@luprodo/content';
import {
  canLand,
  compileMap,
  coverBetween,
  createInitialState,
  findPath,
  hasLineOfSight,
  isDifficultTerrain,
  OCCUPANT_RADIUS,
} from '@luprodo/rules';
import { mapKit } from '@luprodo/scene3d';
import { describe, expect, it } from 'vitest';
import { editorText, mapEditorLoc } from '../i18n/mapEditorLoc';
import {
  CUSTOM_MAPS_KEY,
  deleteCustomMap,
  duplicateCustomMap,
  exportMapJson,
  importMapJson,
  listCustomMaps,
  readCustomMaps,
  saveCustomMap,
} from './customMapsStorage';
import {
  commit,
  compileCustomMap,
  type EditorMap,
  emptyMap,
  historyOf,
  mirroredCells,
  OBJECTS,
  paintCells,
  redo,
  resizeMap,
  tilePoint,
  undo,
  validateCustomMap,
} from './editorModel';
import { copyArena, createTemplate, TEMPLATES } from './templates';

const content = loadBundle(STAGE0_PACKS);
function assertBattleReady(layout: EditorMap) {
  const a = validateCustomMap(layout, content);
  expect(a.errors).toEqual([]);
  const def = MapDefSchema.parse(compileCustomMap(layout));
  const map = compileMap(def);
  expect(map.cols).toBe(layout.width * 3);
  expect(map.rows).toBe(layout.height * 3);
  expect(def.spawns.some((s) => s.id === 'teamA_1')).toBe(true);
  expect(def.spawns.some((s) => s.id === 'teamB_1')).toBe(true);
  const first = def.spawns[0];
  if (!first) throw new Error('needPlayer');
  for (const s of def.spawns) {
    expect(canLand(map, s.pos, OCCUPANT_RADIUS)).toBe(true);
    expect(findPath(map, first.pos, s.pos, { radius: OCCUPANT_RADIUS }), `${layout.name} ${s.id}`).not.toBeNull();
  }
  const party = def.spawns
    .filter((s) => s.faction === 'party')
    .map((s) => ({ spawnId: s.id, templateId: s.entityTemplate, controller: 'p1' }));
  const npcs = def.spawns
    .filter((s) => s.faction === 'hostile')
    .map((s) => ({ spawnId: s.id, templateId: s.entityTemplate, faction: s.faction }));
  const state = createInitialState({
    content,
    map,
    seed: 'arena-test',
    scenario: { id: 'arena', mapId: def.id, party, npcs, encounters: {}, dialogues: [] },
  });
  expect(Object.keys(state.entities)).toHaveLength(def.spawns.length);
  for (const prop of def.props.filter((p) => p.kind === 'barrel_oil'))
    expect(state.props[prop.id]?.hp).toBeGreaterThan(0);
  const kit = mapKit(map);
  expect(kit.length).toBeGreaterThan(0);
  for (const dimension of ['x', 'y', 'z'] as const)
    expect(kit.every((p) => p.box.max[dimension] > p.box.min[dimension])).toBe(true);
}
describe('live maps', () => {
  it.each(TEMPLATES)('compiles, renders kit and initializes %s', (key) => assertBattleReady(createTemplate(key, key)));
  it.each(Object.keys(content.maps))('copies %s without modifying the source', (id) => {
    const source = content.maps[id];
    if (!source) throw new Error(id);
    const before = JSON.stringify(source);
    const copy = copyArena(source, id);
    expect(copy.id).not.toBe(id);
    expect(JSON.stringify(source)).toBe(before);
    assertBattleReady(copy);
  });
  it('uses only registered props and real hazard, difficult terrain, height and cover rules', () => {
    let m = emptyMap('Terrain', 16, 10);
    OBJECTS.forEach((b, i) => {
      m = paintCells(m, [2 * i + 32], b);
    });
    m = paintCells(m, [0], 'player');
    m = paintCells(m, [15], 'enemy');
    m = paintCells(m, [5], 'wall');
    m = paintCells(m, [7], 'water');
    m = paintCells(m, [8], 'rough');
    m = paintCells(m, [9], 'rise');
    m = paintCells(m, [10], 'peak');
    const a = validateCustomMap(m, content);
    expect(a.ok).toBe(true);
    const c = compileMap(compileCustomMap(m));
    expect(c.def.props.some((p) => p.kind === 'barrel_oil' && p.hazardOnBreak === 'fire')).toBe(true);
    expect(coverBetween(c, tilePoint(m, 0), tilePoint(m, 15))).toBe('full');
    expect(hasLineOfSight(c, tilePoint(m, 0), tilePoint(m, 15))).toBe(false);
    for (const i of [7, 8]) expect(isDifficultTerrain(c, tilePoint(m, i))).toBe(true);
    expect(findPath(c, tilePoint(m, 15), tilePoint(m, 10), { radius: 0.5 })).not.toBeNull();
    expect(validateCustomMap(m, { ...content, props: {} }).errors).toContain('badRef');
    assertBattleReady(m);
  });
});
describe('editing', () => {
  it('BFS rejects a disconnected start even if one opposing pair is reachable, and accepts a bridge', () => {
    let m = emptyMap('Pass', 8, 8);
    expect(validateCustomMap(m).errors).toEqual(['needPlayer', 'needEnemy']);
    m = paintCells(m, [0, 7], 'player');
    m = paintCells(m, [16], 'enemy');
    const divider = Array.from({ length: 8 }, (_, i) => i * 8 + 4);
    for (const b of ['wall', 'pit', 'peak'] as const) {
      const split = paintCells(m, divider, b);
      expect(validateCustomMap(split).unreachable).toEqual([7]);
      expect(validateCustomMap(split).errors).toContain('disconnected');
      const joined = paintCells(split, [20], b === 'peak' ? 'rise' : 'bridge');
      expect(validateCustomMap(joined).ok).toBe(true);
      assertBattleReady(joined);
    }
  });
  it('flags asymmetric cover and elevation without blocking a legal fight', () => {
    let m = paintCells(emptyMap('Range', 12, 8), [36], 'player');
    m = paintCells(m, [47], 'enemy');
    expect(validateCustomMap(m).warnings).toContain('exposed');
    const low = paintCells(m, [37], 'low');
    const c = compileMap(compileCustomMap(low));
    expect(coverBetween(c, tilePoint(low, 47), tilePoint(low, 36))).toBe('half');
    expect(hasLineOfSight(c, tilePoint(low, 47), tilePoint(low, 36))).toBe(true);
    expect(validateCustomMap(low).warnings).toContain('coverBias');
    const raised = validateCustomMap(paintCells(m, [36], 'rise'));
    expect(raised.warnings).toContain('uneven');
    expect(raised.ok).toBe(true);
  });
  it('mirrors once per cell, respects spawn limits, and crops two-tile wagons safely', () => {
    const m = emptyMap('Mirror', 9, 9),
      mirror = { x: true, y: true };
    expect(mirroredCells(m, 40, mirror)).toEqual([40]);
    const a = paintCells(m, [0], 'player', mirror);
    expect(validateCustomMap(a).playerSpawns).toEqual([0, 8, 72, 80]);
    expect(paintCells(a, [1], 'player', mirror)).toBe(a);
    const b = paintCells(a, [1, 2], 'enemy', mirror);
    expect(validateCustomMap(b).enemySpawns).toHaveLength(8);
    expect(paintCells(b, [40], 'enemy')).toBe(b);
    const c = paintCells(b, [10], 'wagon', mirror);
    expect(compileCustomMap(c).props).toHaveLength(4);
    expect(compileCustomMap(resizeMap(c, 7, 9)).props).toHaveLength(2);
    expect(paintCells(c, [11], 'erase', mirror)).toEqual(b);
    expect(validateCustomMap({ ...m, id: '__proto__' }).ok).toBe(false);
  });
  it('keeps 50 strokes, supports branches, and erases one layer per stroke', () => {
    let h = historyOf(emptyMap('History'));
    for (let i = 0; i < 55; i++) h = commit(h, paintCells(h.present, [i], 'rise'));
    expect(h.past).toHaveLength(50);
    const next = commit(h, paintCells(h.present, [0, 1, 2], 'pillar'));
    expect(undo(next).present).toBe(h.present);
    expect(redo(undo(next)).present).toBe(next.present);
    expect(commit(undo(next), paintCells(h.present, [1], 'oil')).future).toEqual([]);
    expect(paintCells(next.present, [1, 1], 'erase').tiles[1]).toEqual({ terrain: 'rise' });
  });
});
describe('portable library', () => {
  it('round-trips sparse JSON, rejects invalid data, and never accepts arbitrary engine fields', () => {
    const m = createTemplate('convoy', 'Лес');
    const json = exportMapJson(m);
    expect(importMapJson(json)).toEqual(m);
    expect(json.length).toBeLessThan(JSON.stringify(m).length);
    const raw = JSON.parse(json);
    for (const patch of [
      { v: 2 },
      { id: 'trialCourtyard' },
      { theme: 'none' },
      { width: 1e9 },
      { cells: [[9, 'flat', 'unknown', null]] },
      { cells: [[1, 'flat', 'cartEnd', null]] },
      { cells: [raw.cells[0], raw.cells[0]] },
      { cells: [[1, 'pit', null, 'player']] },
    ])
      expect(() => importMapJson(JSON.stringify({ ...raw, ...patch }))).toThrow();
    expect(importMapJson(JSON.stringify({ ...raw, props: ['unknown'] }))).toEqual(m);
  });
  it('persists, replaces, duplicates and deletes; skips unfinished maps for battle and preserves damaged storage', () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
    const m = createTemplate('duel', 'Map');
    saveCustomMap(m, store);
    expect(data.has(CUSTOM_MAPS_KEY)).toBe(true);
    expect(readCustomMaps(store)).toEqual([m]);
    saveCustomMap({ ...m, name: 'II' }, store);
    expect(readCustomMaps(store)).toHaveLength(1);
    const copy = duplicateCustomMap(m, 'copy', store);
    expect(copy.id).not.toBe(m.id);
    expect(deleteCustomMap(m.id, store)).toEqual([copy]);
    saveCustomMap(emptyMap('Unfinished'), store);
    expect(listCustomMaps(content, store)).toEqual([compileCustomMap(copy)]);
    data.set(CUSTOM_MAPS_KEY, '?');
    expect(readCustomMaps(store)).toBeNull();
    expect(() => saveCustomMap(m, store)).toThrow();
    expect(data.get(CUSTOM_MAPS_KEY)).toBe('?');
  });
  it('provides paired metric labels', () => {
    for (const pair of Object.values(mapEditorLoc)) expect(pair.every(Boolean)).toBe(true);
    expect(editorText('ru')('scale')).toContain('1,5 м');
    expect(editorText('en')('scale')).toContain('1.5 m');
  });
});
