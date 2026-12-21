import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createMockSession } from '@luprodo/game';
import { type ActionDef, compileMap, findPath, type GameEvent, groundHeightAt, type MapDef } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ANIM_STATES,
  Animator,
  actionStyle,
  CHARACTER_DEFS,
  characterDefFor,
  clipMapFor,
  DUNGEON_RECOLOR,
  GRID,
  generateDecor,
  HEROIC_PROPORTIONS,
  horizontalScale,
  KIT_SIZE,
  mapKit,
  modelScaleFor,
  mutePixels,
  recolorPixels,
  SCALE_TOLERANCE,
  segmentRun,
  spawnChangeOf,
  splitActionGroup,
  visualForItem,
} from '../src/index';
import { PROP_MODELS } from '../src/props';

const session = createMockSession('combat');
const map = session.map;
const catalog = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../apps/web/public/assets/catalog.json', import.meta.url)), 'utf8'),
) as { models: Record<string, { animations?: string[] }> };

it('astralBridge: каждый спавн связан с остальными; обе башни проходимы и без центрального пролёта', async () => {
  const { astralBridge: def } = (await import(
    new URL('../../content/packs/campaign-stage0/maps/astralBridge.ts', import.meta.url).href
  )) as { astralBridge: MapDef };
  const { MapDefSchema } = await import(new URL('../../content/src/schemas/world.ts', import.meta.url).href);
  expect(MapDefSchema.parse(def)).toEqual(def);
  const compiled = compileMap(def);
  expect(compiled.blockers.filter((b) => b.propId && b.cover === 'half')).toHaveLength(8);
  const ids = [
    'teamA_1',
    'teamA_2',
    'teamA_3',
    'teamA_4',
    'teamB_1',
    'teamB_2',
    'teamB_3',
    'teamB_4',
    'teamB_5',
    'teamB_6',
  ];
  expect(def.spawns.map((s) => s.id)).toEqual(ids);
  for (const a of def.spawns) {
    for (const b of def.spawns) {
      if (a !== b) expect(findPath(compiled, a.pos, b.pos, { radius: 0.5 }), `${a.id} → ${b.id}`).not.toBeNull();
    }
  }
  const kit = mapKit(compiled);
  for (const b of def.brushes.filter((b) => b.material === 'void')) {
    expect(kit.some((p) => p.brush === b.id)).toBe(false);
    expect(compiled.blockers.some((p) => p.max.y === b.max.y)).toBe(false);
    for (let z = b.min.z; z < b.max.z; z += def.cell) {
      for (let x = b.min.x; x < b.max.x; x += def.cell) {
        if (compiled.walkable[(z * compiled.cols + x) / def.cell]) throw new Error(`${b.id}: ${x}, ${z}`);
      }
    }
  }
  for (const z of [4.25, 29.75]) {
    const path = findPath(compiled, { x: 8.25, y: 0, z }, { x: 35.75, y: 0, z }, { radius: 0.5 });
    // A* string pulling can reduce the entire straight crossing to two endpoints.
    expect(groundHeightAt(compiled, 22.25, z)).toBe(2);
    expect(path?.length).toBeCloseTo(15.5 + 2 * Math.hypot(6, 2), 3);
    expect(path?.points.every((p) => Math.abs(p.z - z) < 2)).toBe(true);
  }
});

describe('kitMapping', () => {
  it('segmentRun укладывает длину целыми модулями в пределах ±10%', () => {
    for (const L of [2, 3.6, 4, 6, 7.5, 9, 12.4, 18, 31]) {
      const seg = segmentRun(L, [4, 2]);
      expect(seg).not.toBeNull();
      const sum = (seg as number[]).reduce((a, b) => a + b, 0);
      expect(Math.abs(L / sum - 1)).toBeLessThanOrEqual(SCALE_TOLERANCE + 1e-9);
    }
    // 1 м не уложить модулями 2/4 без растяжения больше 10%.
    expect(segmentRun(1, [4, 2])).toBeNull();
    expect(segmentRun(0, [4, 2])).toEqual([]);
  });

  it('модульные куски кита масштабируются по длине не больше чем на ±10%', () => {
    const kit = mapKit(map);
    expect(kit.length).toBeGreaterThan(100);
    const modular = kit.filter((p) => p.modular && !p.at && KIT_SIZE[p.piece]);
    expect(modular.length).toBeGreaterThan(50);
    for (const p of modular) {
      const s = horizontalScale(p);
      expect(s, p.piece).not.toBeNull();
      const [len] = s as [number, number];
      expect(Math.abs(len - 1), `${p.piece} @ ${p.brush}: ${len.toFixed(3)}`).toBeLessThanOrEqual(
        SCALE_TOLERANCE + 1e-6,
      );
    }
  });

  it('плиты пола лежат на сетке 2 м и не растягиваются больше чем на 10%', () => {
    const floors = mapKit(map).filter(
      (p) => p.piece.includes('floor_tile_small') || p.piece.includes('floor_dirt_small'),
    );
    expect(floors.length).toBeGreaterThan(50);
    for (const p of floors) {
      const w = p.box.max.x - p.box.min.x;
      const d = p.box.max.z - p.box.min.z;
      expect(Math.abs(w / GRID - 1)).toBeLessThanOrEqual(SCALE_TOLERANCE + 1e-6);
      expect(Math.abs(d / GRID - 1)).toBeLessThanOrEqual(SCALE_TOLERANCE + 1e-6);
    }
  });

  it('кит детерминирован', () => {
    expect(JSON.stringify(mapKit(map))).toBe(JSON.stringify(mapKit(map)));
  });

  it.each(['trialCourtyard', 'academyHall', 'provincialRoad', 'throneHall', 'astralBridge'] as const)(
    'арена %s строится kitMapping и generateDecor без ошибок и в допуске ±10%%',
    async (mapId) => {
      const mod = (await import(
        new URL(`../../content/packs/campaign-stage0/maps/${mapId}.ts`, import.meta.url).href
      )) as Record<string, MapDef>;
      const mapDef = mod[mapId];
      expect(mapDef, mapId).toBeDefined();
      const compiled = compileMap(mapDef as MapDef);
      const kit = mapKit(compiled);
      expect(kit.length).toBeGreaterThan(50);
      for (const p of kit) {
        if (p.piece.startsWith('proc:')) continue;
        expect(catalog.models[p.piece], `${mapId}: ${p.piece}`).toBeDefined();
        if (p.modular && !p.at && KIT_SIZE[p.piece]) {
          const s = horizontalScale(p);
          expect(s, p.piece).not.toBeNull();
          const [len] = s as [number, number];
          expect(Math.abs(len - 1), `${mapId} ${p.piece} @ ${p.brush}: ${len.toFixed(3)}`).toBeLessThanOrEqual(
            SCALE_TOLERANCE + 1e-6,
          );
        }
      }
      const decor = generateDecor(compiled, 1);
      const big = decor.placements.filter((p) => (p.scale ?? 1) > 0.5 && p.kind !== 'foliage');
      for (const s of compiled.def.spawns) {
        const { x, y, z } = s.pos;
        const cell = Math.floor(z / compiled.def.cell) * compiled.cols + Math.floor(x / compiled.def.cell);
        expect(compiled.walkable[cell], `${mapId} ${s.id}`).toBe(1);
        expect(groundHeightAt(compiled, x, z), `${mapId} ${s.id}`).toBeCloseTo(y);
        for (const p of big) {
          const at = p.at ?? p.box.min;
          expect(Math.hypot(at.x - s.pos.x, at.z - s.pos.z), `${mapId} ${p.piece} у спавна ${s.id}`).toBeGreaterThan(
            0.5,
          );
        }
      }
    },
  );

  it('все модели PROP_MODELS присутствуют в catalog.json', () => {
    for (const key of PROP_MODELS) {
      expect(catalog.models[key], key).toBeDefined();
    }
  });
});

describe('decor', () => {
  it('плотность 0 — пусто', () => {
    const d = generateDecor(map, 0);
    expect(d.placements).toHaveLength(0);
    expect(d.grass).toHaveLength(0);
    expect(d.flames).toHaveLength(0);
    expect(d.decals).toHaveLength(0);
    expect(d.pebbles).toHaveLength(0);
  });

  it('детерминирован и растёт с плотностью', () => {
    const a = generateDecor(map, 1);
    expect(JSON.stringify(a)).toBe(JSON.stringify(generateDecor(map, 1)));
    const dense = generateDecor(map, 2);
    expect(dense.grass.length).toBeGreaterThan(a.grass.length);
    expect(dense.decals.length).toBeGreaterThan(a.decals.length);
    expect(a.placements.length).toBeGreaterThan(60);
    expect(a.decals.length).toBeGreaterThan(100);
  });

  it('крупный декор не перекрывает точки появления', () => {
    const big = generateDecor(map, 1).placements.filter((p) => (p.scale ?? 1) > 0.5 && p.kind !== 'foliage');
    for (const s of map.def.spawns) {
      for (const p of big) {
        const at = p.at ?? p.box.min;
        expect(Math.hypot(at.x - s.pos.x, at.z - s.pos.z), `${p.piece} у спавна ${s.id ?? ''}`).toBeGreaterThan(0.5);
      }
    }
  });
});

describe('present', () => {
  it('spawnChangeOf: флаги spawned./left. и будущие события', () => {
    expect(spawnChangeOf({ t: 'flag', key: 'spawned.lissa', value: true } as GameEvent)).toEqual({
      id: 'lissa',
      op: 'spawn',
    });
    expect(spawnChangeOf({ t: 'flag', key: 'left.corvin', value: true } as GameEvent)).toEqual({
      id: 'corvin',
      op: 'despawn',
    });
    expect(spawnChangeOf({ t: 'flag', key: 'spawned.lissa', value: false } as GameEvent)).toBeNull();
    expect(spawnChangeOf({ t: 'flag', key: 'talked.horven', value: true } as GameEvent)).toBeNull();
    expect(spawnChangeOf({ t: 'spawned', who: 'skeleton1' } as unknown as GameEvent)).toEqual({
      id: 'skeleton1',
      op: 'spawn',
    });
  });

  it('actionStyle по определению действия', () => {
    const acts = session.content.actions as Record<string, ActionDef>;
    const fireBolt = acts.fireBolt;
    const burning = acts.burningHands;
    expect(fireBolt && actionStyle(fireBolt, false, 8)).toBe('spellAttack');
    expect(burning && actionStyle(burning, false, 3)).toBe('area');
    expect(actionStyle(undefined, true, 10)).toBe('ranged');
    expect(actionStyle(undefined, true, 1.5)).toBe('melee');
  });

  it('splitActionGroup: группа заканчивается на следующем объявлении, ходе или перемещении', () => {
    const ev = [
      { t: 'actionDeclared', actor: 'pim', action: 'fireBolt', targets: {} },
      { t: 'roll' },
      { t: 'damage' },
      { t: 'actionDeclared', actor: 'kairen', action: 'attack', targets: {} },
      { t: 'damage' },
      { t: 'turnEnded' },
    ] as unknown as GameEvent[];
    expect(splitActionGroup(ev, 0)).toBe(3);
    expect(splitActionGroup(ev, 3)).toBe(5);
  });
});

describe('recolor', () => {
  it('ячейка, близкая к `from`, получает средний цвет `to`; остальные не трогаются', () => {
    const w = 64;
    const h = 32;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      const col = Math.floor(x / 8);
      const [r, g, b] = col === 0 ? [0x4b, 0x51, 0x55] : [10, 200, 10];
      data.set([r, g, b, 255], i * 4);
    }
    const n = recolorPixels(data, w, h, DUNGEON_RECOLOR.slice(0, 1));
    expect(n).toBe(4); // столбец 0 во всех четырёх рядах
    const to = [0x9c, 0x7a, 0x52];
    for (let k = 0; k < 3; k++) expect(Math.abs((data[k] as number) - (to[k] as number))).toBeLessThanOrEqual(2);
    expect([data[8 * 4], data[8 * 4 + 1], data[8 * 4 + 2]]).toEqual([10, 200, 10]);
  });
});

describe('characters', () => {
  it('у каждого существа среза есть вид', () => {
    for (const c of Object.values(session.getState().entities)) {
      const { def } = characterDefFor(c);
      expect(def.base, c.id).toBeTruthy();
      expect(catalog.models[def.base], def.base).toBeDefined();
    }
  });

  it('у каждой ригги есть клипы на все состояния аниматора, и они есть в моделях', () => {
    for (const [key, def] of Object.entries(CHARACTER_DEFS)) {
      const clips = clipMapFor(def.rig);
      const available = new Set(catalog.models[def.base]?.animations ?? []);
      expect(available.size, key).toBeGreaterThan(0);
      for (const s of ANIM_STATES) {
        const spec = clips[s];
        expect(spec, `${key}: ${s}`).toBeDefined();
        const names = Array.isArray(spec?.clip) ? spec.clip : [spec?.clip as string];
        for (const n of names) expect(available.has(n), `${key}: ${s} → ${n}`).toBe(true);
      }
    }
  });

  it('снаряжение героев и врагов имеет визуал', () => {
    expect(visualForItem('longsword', 'kairen', 'mainHand')).toBe('sword');
    expect(visualForItem('greataxe', 'banditBruiser', 'mainHand')).toBe('greataxe');
    expect(visualForItem('mentorShield', 'kairen', 'offHand')).toBe('shield_mentor');
    expect(visualForItem('shield', 'skeleton', 'offHand')).toBe('skeleton_shield');
    expect(visualForItem('shortsword', 'skeletonArcher', 'mainHand')).toBe('skeleton_blade');
    expect(visualForItem('quarterstaff', 'pim', 'mainHand')).toBe('staff');
    expect(visualForItem('chainMail', 'kairen', 'body')).toBeNull();
  });

  it('каждый новый враг бестиария имеет выделенный профиль в CHARACTER_DEFS', () => {
    for (const key of [
      'goblin',
      'goblin-archer',
      'skeleton-archer',
      'dire-wolf',
      'bandit-bruiser',
      'battle-mage',
      'assassin',
    ]) {
      const { key: resolved, def } = characterDefFor({ id: key, modelKey: key });
      expect(resolved, key).toBe(key);
      expect(catalog.models[def.base], def.base).toBeDefined();
    }
  });

  it('Animator с headScale держит масштаб головы ровно 0,78 за 100 кадров без схлопывания (с треком и без)', () => {
    const makeRig = (withScaleTrack: boolean) => {
      const root = new THREE.Group();
      const head = new THREE.Bone();
      head.name = 'head';
      head.scale.set(1, 1, 1);
      root.add(head);
      const tracks = withScaleTrack
        ? [new THREE.VectorKeyframeTrack('head.scale', [0, 0.5, 1], [1, 1, 1, 1.05, 1.05, 1.05, 1, 1, 1])]
        : [new THREE.VectorKeyframeTrack('head.position', [0, 1], [0, 1.2, 0, 0, 1.22, 0])];
      const clip = new THREE.AnimationClip('Idle', 1, tracks);
      const anim = new Animator(root, [clip], { idle: { clip: 'Idle' } }, { headScale: HEROIC_PROPORTIONS.head });
      anim.setBase('idle', { instant: true });
      for (let i = 0; i < 100; i++) anim.update(1 / 60);
      return { head, anim };
    };
    const a = makeRig(false);
    expect(a.head.scale.x).toBeCloseTo(HEROIC_PROPORTIONS.head, 5);
    expect(a.head.scale.y).toBeCloseTo(HEROIC_PROPORTIONS.head, 5);
    a.anim.dispose();

    const b = makeRig(true);
    expect(b.head.scale.x).toBeGreaterThanOrEqual(HEROIC_PROPORTIONS.head - 1e-4);
    expect(b.head.scale.x).toBeLessThanOrEqual(HEROIC_PROPORTIONS.head * 1.05 + 1e-4);
    b.anim.dispose();
  });

  it('modelScaleFor применяет героические пропорции к гуманоидам и оставляет волка без изменений', () => {
    const knight = modelScaleFor(CHARACTER_DEFS['kairen-irsan'] as never);
    expect(knight.headScale).toBe(HEROIC_PROPORTIONS.head);
    expect(knight.y).toBeGreaterThan(knight.x);

    const wolf = modelScaleFor(CHARACTER_DEFS.wolf as never);
    expect(wolf.headScale).toBe(1);
    expect(wolf.x).toBe(wolf.y);

    const px = new Uint8ClampedArray([220, 60, 60, 255]);
    mutePixels(px, 0.5);
    expect(px[0]).toBeLessThan(220);
    expect(px[1]).toBeGreaterThan(60);
    expect(px[3]).toBe(255);
  });
});

describe('provincialRoad & trialCourtyard geometry fixes', () => {
  it('provincialRoad: стены гряд утоплены ниже пола, земляные плитки согласованы по высоте и не пересекают дорогу', async () => {
    const { provincialRoad } = (await import(
      new URL('../../content/packs/campaign-stage0/maps/provincialRoad.ts', import.meta.url).href
    )) as { provincialRoad: MapDef };
    const compiled = compileMap(provincialRoad);
    const kit = mapKit(compiled);

    const ridgeWalls = kit.filter((p) => (p.brush === 'ridge_n' || p.brush === 'ridge_s') && p.piece.includes('/wall'));
    expect(ridgeWalls.length).toBeGreaterThan(8);
    for (const w of ridgeWalls) {
      expect(w.box.min.y, `${w.brush} wall bottom`).toBeLessThanOrEqual(-0.2);
    }

    const dirtTiles = kit.filter((p) => p.piece.includes('floor_dirt_small'));
    expect(dirtTiles.length).toBeGreaterThan(50);
    const weedTiles = dirtTiles.filter((p) => p.piece.includes('weeds'));
    expect(weedTiles.length).toBeGreaterThan(5);
    for (const d of dirtTiles) {
      expect(d.box.min.y).toBeCloseTo(-0.145, 5);
      // Все 4 варианта (включая weeds) приводят свою кромку (+0.12 от низа модели) к единой высоте -0.0586.
      const nominalH = KIT_SIZE[d.piece]?.[1] ?? 0.19;
      const sy = (d.box.max.y - d.box.min.y) / nominalH;
      expect(d.box.min.y + 0.12 * sy, d.piece).toBeCloseTo(-0.0586, 3);
    }
  });

  it('trialCourtyard: центральная перемычка арки (arch_inner) убрана, но опоры арки сохранены', async () => {
    const { trialCourtyard } = (await import(
      new URL('../../content/packs/campaign-stage0/maps/trialCourtyard.ts', import.meta.url).href
    )) as { trialCourtyard: MapDef };
    expect(trialCourtyard.props.some((p) => p.id === 'arch_inner')).toBe(false);
    expect(trialCourtyard.brushes.some((b) => b.id === 'arch_pier_w')).toBe(true);
    expect(trialCourtyard.brushes.some((b) => b.id === 'arch_pier_e')).toBe(true);
  });

  it('provincialRoad и caravanAmbush: плитки луга имеют kind meadow, caravanAmbush получает roadside, а valley не экстраполирует цвета ниже 0', async () => {
    const { buildArena } = await import('../src/arena');
    const { buildBackdrop } = await import('../src/backdrop');
    const { createMaterialFactory } = await import('../src/materials/palette');
    const { caravanAmbush } = (await import(
      new URL('../../content/packs/campaign-stage0/caravanChapter.ts', import.meta.url).href
    )) as { caravanAmbush: MapDef };
    const compiled = compileMap(caravanAmbush);
    const kit = mapKit(compiled);
    const meadowTiles = kit.filter((p) => p.kind === 'meadow');
    expect(meadowTiles.length).toBeGreaterThan(50);

    const mats = createMaterialFactory('toon');
    const arena = buildArena(compiled, { assets: {} as never, mats, detail: null });
    expect(arena.getObjectByName('road:verges')).toBeDefined();

    const bd = buildBackdrop(compiled, mats);
    const stage = bd.group.getObjectByName('backdrop:caravanAmbush') as THREE.Mesh;
    const colors = stage.geometry.getAttribute('color');
    for (let i = 0; i < colors.count; i++) {
      expect(colors.getX(i)).toBeGreaterThanOrEqual(0);
      expect(colors.getY(i)).toBeGreaterThanOrEqual(0);
      expect(colors.getZ(i)).toBeGreaterThanOrEqual(0);
    }
    bd.dispose();
    mats.dispose();
  });

  it('astralBridge: опорные точки сакур находятся вне проходимых клеток на каменных устоях', async () => {
    const { astralBridge: def } = (await import(
      new URL('../../content/packs/campaign-stage0/maps/astralBridge.ts', import.meta.url).href
    )) as { astralBridge: MapDef };
    const compiled = compileMap(def);
    for (const [x, z] of [
      [0.6, 4.2],
      [0.6, 10.4],
      [0.6, 29.8],
      [43.4, 4.2],
      [43.4, 23.6],
      [43.4, 29.8],
    ] as const) {
      const cell = Math.floor(z / def.cell) * compiled.cols + Math.floor(x / def.cell);
      expect(compiled.walkable[cell], `foothold (${x}, ${z})`).toBe(0);
    }
  });
});
