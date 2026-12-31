import {
  BASE_REACH,
  type CompiledMap,
  type ContentBundle,
  canLand,
  compileMap,
  createInitialState,
  createRng,
  distanceToPoint,
  type FieldDef,
  flatDistance,
  footprintRadius,
  groundHeightAt,
  MAX_STEP_HEIGHT,
  type MapBrush,
  type MapDef,
  nextU32,
  type ScenarioDef,
  type Vec3,
} from '@luprodo/rules';
import { SPIRE_BIOMES, spireBiome } from './spireBiomes';
import { ALTAR, AWAKEN, curio, SPIRE_PROPS, spireItems } from './spireCurios';

const v = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const sides = [-1, 1] as const;
const huge = footprintRadius('huge');
export interface SpireRoster {
  party: readonly string[];
  guards: readonly string[];
}
const preview: SpireRoster = {
  party: ['kairen', 'ilvera', 'tamir', 'pim'],
  guards: ['stormTempestGiant', 'royalGuard', 'royalGuard', 'royalGuard', 'royalGuard', 'royalGuard'],
};

export function spireScenario(def: MapDef): ScenarioDef {
  const party = def.spawns
    .filter((p) => p.faction === 'party')
    .map((p) => ({ spawnId: p.id, templateId: p.entityTemplate, controller: 'p1' }));
  const npcs = def.spawns
    .filter((p) => p.faction === 'hostile')
    .map((p) => ({ spawnId: p.id, templateId: p.entityTemplate, faction: 'hostile' as const }));
  return {
    id: `battle-sim:${def.id}`,
    mapId: def.id,
    party,
    npcs,
    dialogues: [AWAKEN, ALTAR],
    zoneTriggers: [{ zone: AWAKEN, dialogue: AWAKEN, once: true }],
    encounters: {
      [AWAKEN]: {
        spawnIds: npcs.map((p) => p.spawnId),
        field: { weather: def.field?.weather, ...(def.field?.lair ? { owner: 'guard_0' } : {}) },
      },
    },
  };
}

// Four-neighbour flood: no corner cutting, and a standable disc, not a point, at each step.
function flood(map: CompiledMap, origin: Vec3, radius: number, limitX = Infinity) {
  const { cols, rows, walkable, height } = map;
  const at = (p: Vec3) => Math.floor(p.z * 2) * cols + Math.floor(p.x * 2);
  const point = (i: number) => v((i % cols) * 0.5 + 0.25, Math.floor(i / cols) * 0.5 + 0.25, height[i]);
  const visited = new Uint8Array(cols * rows),
    queue = new Int32Array(cols * rows);
  let tail = 0;
  function visit(i: number) {
    if (visited[i]) return;
    visited[i] = 1;
    if (!walkable[i] || (i % cols) * 0.5 + 0.25 >= limitX || !canLand(map, point(i), radius)) return;
    visited[i] = 2;
    queue[tail++] = i;
  }
  visit(at(origin));
  for (let head = 0; head < tail; head++) {
    const i = queue[head] as number;
    for (const j of [i - 1, i + 1, i - cols, i + cols]) {
      if (
        j < 0 ||
        j >= walkable.length ||
        Math.abs((i % cols) - (j % cols)) > 1 ||
        Math.abs((height[i] ?? 0) - (height[j] ?? 0)) > MAX_STEP_HEIGHT
      )
        continue;
      visit(j);
    }
  }
  return { contains: (p: Vec3) => visited[at(p)] === 2, points: () => Array.from(queue.subarray(0, tail), point) };
}

/** Validate the public definition independently of the builder, including tampered previews. */
export function validateSpireMap(def: MapDef, content: ContentBundle): boolean {
  try {
    const { w, d } = def.size,
      field = def.field;
    if (!(w >= 28 && w <= 36 && d >= 22 && d <= 28 && def.cell === 0.5 && field?.allowed.includes(field.weather)))
      return false;
    const inside = (p: Vec3) => [p.x, p.y, p.z].every(Number.isFinite) && p.x >= 0 && p.x <= w && p.z >= 0 && p.z <= d;
    const box = (a: Vec3, b: Vec3) => inside(a) && inside(b) && a.x < b.x && a.z < b.z && a.y <= b.y;
    const unique = (a: { id: string }[]) => new Set(a.map((x) => x.id)).size === a.length;
    if (![def.brushes, def.spawns, def.props, def.zones, field.anchors, field.patches].every(unique)) return false;
    if (
      def.brushes.some((b) => !box(b.min, b.max)) ||
      def.zones.some((z) => z.poly.some((p) => !inside({ ...p, y: 0 })))
    )
      return false;
    if (def.lighting.sunDir && !Object.values(def.lighting.sunDir).every(Number.isFinite)) return false;
    if (def.lighting.fog !== undefined && !Number.isFinite(def.lighting.fog)) return false;
    if (def.brushes.some((b) => b.rotY !== undefined && ![0, 90, 180, 270].includes(b.rotY))) return false;
    const wake = def.zones.find((z) => z.id === AWAKEN && z.kind === 'trigger')?.poly[0]?.x;
    if (wake === undefined || def.spawns.some((p) => (p.faction === 'party' ? p.pos.x >= wake : p.pos.x < wake + 2)))
      return false;
    if (def.climbLinks?.some((l) => !inside(l.from) || !inside(l.to))) return false;
    if (field.patches.some((p) => !box(v(p.x0, p.z0, p.floorY), v(p.x1, p.z1, p.floorY)))) return false;
    const map = compileMap(def);
    if (map.blockers.some((b) => !box(b.min, b.max))) return false;
    if (field.anchors.some((a) => !inside(a.at) || !canLand(map, a.at, 0))) return false;
    for (const device of field.devices) {
      if (!def.props.some((p) => p.id === device.prop && p.interact?.includes('use'))) return false;
      if (device.kind === 'relay' && (!inside(device.exit) || !canLand(map, device.exit, 0.5))) return false;
      if (device.kind === 'drain' && !field.patches.some((p) => p.id === device.patch && p.disabledBy === device.prop))
        return false;
      if (device.kind === 'quench' && !field.anchors.some((a) => a.id === device.anchor)) return false;
    }
    const start = def.spawns.find((p) => p.faction === 'party');
    if (!start || !def.spawns.some((p) => p.faction === 'hostile') || !inside(start.pos)) return false;
    const walk = flood(map, start.pos, 0.5),
      wide = flood(map, start.pos, huge);
    for (const [i, p] of def.spawns.entries()) {
      const a = p.pos;
      if (
        !Number.isFinite(p.facing) ||
        !inside(a) ||
        a.x % 0.5 !== 0.25 ||
        a.z % 0.5 !== 0.25 ||
        !walk.contains(a) ||
        !wide.contains(a) ||
        !canLand(map, a, huge)
      )
        return false;
      if (def.spawns.slice(0, i).some((b) => flatDistance(a, b.pos) < (p.faction === 'party' ? 1 : 3))) return false;
    }
    const reachable = walk.points();
    // Scouting must not require crossing the trigger and walking back from the enemy side.
    const scout = flood(map, start.pos, 0.5, wake).points();
    for (const p of def.props) {
      if (!inside(p.pos) || !Number.isFinite(p.rotY) || p.pos.x === w || p.pos.z === d) return false;
      if (Math.abs(groundHeightAt(map, p.pos.x, p.pos.z) - p.pos.y) > 0.001) return false;
      if (!p.interact?.length) continue;
      const points = p.kind === 'spireShrine' || p.kind === 'spireChest' ? scout : reachable;
      if (
        !points.some(
          (pos) => Math.abs(pos.y - p.pos.y) <= 0.25 && distanceToPoint({ pos, size: 'medium' }, p.pos) <= BASE_REACH,
        )
      )
        return false;
    }
    const state = createInitialState({
      content: { ...content, ...spireItems(content), props: { ...content.props, ...SPIRE_PROPS } },
      scenario: spireScenario(def),
      seed: def.id,
      map,
    });
    return (
      def.spawns.every((p) => !!state.entities[p.id]) &&
      def.props.some((p) => p.kind === 'spireShrine') &&
      def.props.some((p) => p.kind === 'spireChest')
    );
  } catch {
    return false;
  }
}

function layout(seed: string, floor: number, attempt: number, roster: SpireRoster): MapDef {
  const biome = spireBiome(floor),
    theme = SPIRE_BIOMES[biome];
  const safe = attempt === MAX_ATTEMPTS;
  const rng = createRng(safe ? 'spire:safe' : `${seed}:plan:${floor}:${attempt}`);
  const roll = (n: number) => (safe ? 0 : Math.floor((nextU32(rng) / 4294967296) * n));
  const flip = () => (roll(2) ? 1 : -1);
  const w = safe ? 36 : 28 + roll(9),
    d = safe ? 28 : 22 + roll(7),
    mid = d / 2;
  const x = safe ? 18 : Math.floor(w / 2) + roll(4) - 2,
    z = safe ? 14 : mid + (roll(5) - 2) * 0.5;
  const flight = flip(),
    wing = flip(),
    style = roll(3);
  const summit = biome === 'spirePinnacle',
    gallery = biome === 'spireCatwalks';
  const field: FieldDef = { weather: 'clear', allowed: ['clear'], devices: [], anchors: [], patches: [] };
  const token = /^[a-zA-Z0-9_-]+$/.test(seed)
    ? seed
    : `u_${Array.from(seed, (c) => c.codePointAt(0)?.toString(16)).join('_')}`;
  const def: MapDef = {
    id: `spire_${theme.slug}_${token}_f${floor}`,
    name: `spire.map.${biome}.name`,
    cell: 0.5,
    size: { w, d },
    // The storm-swept pinnacle is open to the sky; the floors below have a vault.
    ...(!summit ? { ceilingY: gallery ? 9 : 6.5 } : {}),
    lighting: { timeOfDay: summit || gallery ? 'night' : 'dusk', mood: `indoor-${biome}`, fog: 0.005 },
    field,
    brushes: [],
    props: [],
    spawns: [],
    zones: [],
  };
  function brush(
    kind: MapBrush['kind'],
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    h: number,
    material: string,
    rotY?: MapBrush['rotY'],
  ) {
    if (x1 <= x0 || z1 <= z0) return;
    def.brushes.push({
      id: `${kind}_${def.brushes.length}`,
      kind,
      min: v(x0, z0, kind === 'floor' || material === 'void' ? -0.8 : 0),
      max: v(x1, z1, h),
      material,
      ...(rotY !== undefined ? { rotY } : {}),
    });
  }
  const tile = (a: number, b: number, c: number, e: number, m = theme.stone as string) =>
    brush('floor', a, b, c, e, 0, m);
  const gap = (a: number, b: number, c: number, e: number) => brush('wall', a, b, c, e, 0.01, 'void');
  const wall = (a: number, b: number, c: number, e: number) => brush('wall', a, b, c, e, 2.8, 'basalt');
  const prop = (kind: Parameters<typeof curio>[0], at: Vec3) =>
    def.props.push(curio(kind, `${kind}_${def.props.length}`, at));
  const device = (kind: 'drain' | 'quench' | 'relay', id: string, pos: Vec3) =>
    def.props.push({ id, kind, pos, rotY: 0, interact: ['use'] });
  function relay(a: Vec3, b: Vec3) {
    device('relay', 'relayA', a);
    device('relay', 'relayB', b);
    field.devices.push({ kind: 'relay', prop: 'relayA', exit: b }, { kind: 'relay', prop: 'relayB', exit: a });
  }
  function dais(a: number, b: number, c: number, e: number, h: number, len: number, stairs = false) {
    brush('platform', a, b, c, e, h, 'arcaneTile');
    brush(stairs ? 'stairs' : 'ramp', a - len, b, a, e, h, 'brass', 90);
    brush(stairs ? 'stairs' : 'ramp', c, b, c + len, e, h, 'brass', 270);
  }
  const edge = (side: number, inset: number) => (side < 0 ? inset : d - inset);
  let chest = v(4 + roll(3), edge(wing, 2.5)),
    altar = v(4 + roll(3), edge(-wing, 2.5));
  const wake = summit ? x - 4 : gallery ? Math.max(x + 1, 16) : x + 1;
  def.zones.push({
    id: AWAKEN,
    kind: 'trigger',
    poly: [
      { x: wake, z: 0 },
      { x: w, z: 0 },
      { x: w, z: d },
      { x: wake, z: d },
    ],
  });
  if (!summit && !gallery) {
    tile(0, 0, w, d);
    // Wing partitions open either into the vestibule or into the next transverse aisle.
    for (const s of sides) {
      const b = edge(s, 5.5 + roll(3) * 0.5),
        end = Math.min(x - 2, 7 + roll(4)),
        secret = biome === 'spirePrism' && s === wing,
        door = secret ? 3 : roll(2) ? 1 : 4;
      wall(door, b, end, b + 0.5);
      if (door !== 1) wall(end - 0.5, Math.min(b, edge(s, 0)), end, Math.max(b, edge(s, 0)));
      if (secret) {
        // A dog-leg entrance, screened from the main hall even when the crystals shatter.
        wall(0, edge(s, 3.5), 1.5, edge(s, 3.5) + 0.5);
        chest = v(end - 2, edge(s, 2));
      }
      prop('spireBrazier', v(2, edge(s, mid - 3.5)));
    }
  }
  if (biome === 'spireVault') {
    const radius = 3 + roll(4) * 0.5;
    const a = style === 1 ? x - 3 : x - 1,
      c = x + 2 + roll(3);
    dais(a, z - radius, c, z + radius, 1.5, 3 + roll(3) * 0.5, true);
    for (const s of sides) {
      const row = z + s * (radius + 1);
      for (const px of [a - 2, c + 2]) prop('spireObelisk', v(px, row));
      for (const px of [x - 4, x, x + 4]) {
        if (px === x && style === 2) continue;
        const pz = edge(s, 1.5 + roll(4) * 0.5);
        brush('pillar', px - 0.75, pz - 0.75, px + 0.75, pz + 0.75, 3 + roll(4) * 0.5, 'basalt');
      }
      if (style !== 0) wall(w - 8, edge(s, 5), w - 4, edge(s, 5) + 0.5);
    }
    if (style === 0) prop('spireObelisk', v(x + 0.5, z + flight * (radius - 0.75), 1.5));
  } else if (gallery) {
    // Partition both shafts into explicit tiles: there must be no floor underneath a void.
    const west = 7 + roll(3),
      east = w - 7 - roll(2),
      r = 2 + roll(4) * 0.5;
    tile(0, 0, west, d);
    tile(east, 0, w, d);
    tile(west, z - r, east, z + r, 'brass');
    for (const s of sides) {
      const depth = 4 + roll(3) * 0.5,
        b = s < 0 ? 0 : d - depth,
        lo = s < 0 ? depth : z + r,
        hi = s < 0 ? z - r : d - depth;
      const lift = s === flight ? 2 : 1.5,
        span = Math.min(style === 1 ? 4 : 3, (east - west - 4) / 2);
      tile(west, b, east, b + depth);
      dais(west + span, b, east - span, b + depth, lift, span);
      const pier = Math.max(west + span + 2, Math.min(east - span - 2, x + flight * roll(3)));
      if (s !== wing) {
        gap(west, lo, pier - 2, hi);
        gap(pier + 2, lo, east, hi);
        tile(pier - 2, lo, pier + 2, hi);
        brush('ramp', pier - 2, lo, pier + 2, hi, lift, 'brass', s < 0 ? 180 : 0);
      } else {
        // A blind balcony over the shaft, entered only from the upper gallery.
        const left = west + span,
          right = left + 3.5,
          extension = Math.min(3, hi - lo - 0.5);
        const front = s < 0 ? lo + extension : hi - extension;
        gap(west, lo, left, hi);
        gap(right, lo, east, hi);
        gap(left, s < 0 ? front : lo, right, s < 0 ? hi : front);
        brush('platform', left, s < 0 ? lo : front, right, s < 0 ? front : hi, lift, 'arcaneTile');
        chest = v(left + 1.5, front + s * 0.75, lift);
      }
      prop('spireBrazier', v(west - 1, edge(s, depth + 1)));
      prop('spireObelisk', v(east + 1, edge(s, depth + 1)));
    }
    relay(v(3.25, edge(wing, 3.25)), v(west + 4.25, edge(-wing, 2.25), -wing === flight ? 2 : 1.5));
  } else if (biome === 'spireCrucible') {
    field.allowed = ['rain', 'fog'];
    field.weather = roll(2) ? 'rain' : 'fog';
    const n = style === 2 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = x - 5 + i * (n === 2 ? 7 : 4),
        c = a + 2 + roll(3) * 0.5;
      const lane = z + flight * (i % 2 ? 1 : -1) * (1 + roll(4)),
        span = 2 + roll(3) * 0.5;
      const id = `sluice${i}`;
      device('drain', id, v(7.25 + i * 1.5, z + flight * (i % 2 ? -1 : 1) * 2.25));
      for (const s of sides) {
        const z0 = s < 0 ? 0 : lane + span,
          z1 = s < 0 ? lane - span : d;
        field.patches.push({ kind: 'water', id: `pool${i}_${s}`, x0: a, x1: c, z0, z1, floorY: 0, disabledBy: id });
        prop('spireVat', v(a + 1, lane + s * (span + 0.5)));
      }
      field.devices.push({ kind: 'drain', prop: id, patch: `pool${i}_-1` });
      field.patches.push({
        kind: 'exposed',
        id: `vent${i}`,
        x0: c,
        x1: c + 1,
        z0: lane - span,
        z1: lane + span,
        floorY: 0,
        disabledBy: id,
      });
      brush('platform', a, lane - span, c, lane + span, 0.35, 'brass');
    }
    for (const s of sides) {
      const b = edge(s, 3);
      if (style === 0 || s === flight) dais(x - 1, b - 1.5, x + 2, b + 1.5, 1.5, 2.5);
      else wall(x - 2, b, x + 3, b + 1);
    }
  } else if (biome === 'spirePrism') {
    // Stagger alternating crystal teeth, with a second route around their short ends.
    const phase = Math.max(roll(3) - 1, 13 - x);
    for (let i = 0; i < 3; i++) {
      const s = (i % 2 ? 1 : -1) * flight,
        px = x - 4 + i * 4 + phase;
      const offset = style === 0 ? 2.5 : style === 1 ? 0.5 : 1.5;
      const tip = z + s * offset;
      const teeth = 3 + roll(3);
      for (let j = 0; j < teeth; j++) {
        const pz = tip + s * j * 1.5;
        if (pz < 1 || pz > d - 1) break;
        prop('spireCrystal', v(px, pz));
      }
      if (style !== 1) prop('spireCrystal', v(px + 1.5, tip));
      if (i !== 1) prop('spireObelisk', v(px, z - s * 5));
    }
    relay(v(2.25, edge(wing, 4.25)), v(2.25, edge(-wing, 4.25)));
    for (const s of sides) {
      const a = edge(s, 2.5);
      wall(w - 8, Math.min(a, edge(s, 6)), w - 7, Math.max(a, edge(s, 6)));
      prop('spireCrystal', v(w - 6.25, a));
    }
  } else {
    field.allowed = ['eclipse', 'storm'];
    field.weather = roll(2) ? 'storm' : 'eclipse';
    field.stormAction = 'stormBolt';
    const r = 4 + roll(3) * 0.5,
      b = 4 + roll(3) * 0.5;
    tile(0, 0, 7, d);
    tile(w - 7, 0, w, d);
    tile(7, z - b, w - 7, z + b);
    dais(x - r, z - b, x + r, z + b, 1.5, 3, true);
    for (const s of sides) {
      const lo = s < 0 ? 0 : z + b,
        hi = s < 0 ? z - b : d,
        pier = x + s * roll(3);
      const ledge = style === 2 || s === flight ? 4 : 0;
      if (ledge) tile(7, edge(s, s < 0 ? 0 : ledge), w - 7, edge(s, s < 0 ? ledge : 0), 'brass');
      const min = lo + (s < 0 ? ledge : 0),
        max = hi - (s > 0 ? ledge : 0);
      gap(7, min, pier - 2, max);
      gap(pier + 2, min, w - 7, max);
      tile(pier - 2, min, pier + 2, max);
      brush('ramp', pier - 2, min, pier + 2, max, 1.5, 'arcaneTile', s < 0 ? 0 : 180);
      for (const side of sides) prop('spireObelisk', v(x + side * (r - 1), z + s * (b - 1), 1.5));
      const anchor = `sun${s}`;
      field.anchors.push({ id: anchor, at: v(x + 0.25, z + s * 2 + 0.25, 1.5) });
      field.patches.push({
        id: anchor,
        kind: 'light',
        x0: x - r,
        x1: x + r,
        z0: z + s * 2 - 1,
        z1: z + s * 2 + 1,
        floorY: 1.5,
      });
      device('quench', anchor, v(6.25, z + s * 3.25));
      field.devices.push({ kind: 'quench', prop: anchor, anchor });
      prop('spireBrazier', v(1.5, z + s * 4));
    }
    field.lair = {
      ownerTemplate: roster.guards[0] ?? '',
      patterns: [{ id: 'zenith', action: 'meridianStrike', anchors: ['sun-1', 'sun1'] }],
    };
  }
  def.props.push(
    curio('spireChest', 'reliquary', chest, floor >= 4 && roll(2) === 1),
    curio('spireShrine', ALTAR, altar),
  );
  // The shrine is a single-use field seal. Its anchor is not part of the boss's pattern.
  field.anchors.push({ id: 'vow', at: v(4.25, z + 0.25) });
  field.devices.push({ kind: 'quench', prop: ALTAR, anchor: 'vow' });
  const map = compileMap(def),
    origin = v(4.25, z + 0.25);
  const pads = flood(map, origin, huge)
    .points()
    .filter((p) => p.y % 0.5 === 0 && !def.props.some((q) => flatDistance(p, q.pos) < 1.75));
  function deploy(ids: readonly string[], party: boolean) {
    for (const [i, entityTemplate] of ids.entries()) {
      const row = [0, -1, 1, 0, -1, 1][i] ?? 0;
      const target = party
        ? v(i === 3 ? 2.25 : 4.25, z + row * 2.5 + 0.25)
        : summit && !i
          ? v(x + 0.25, z + 0.25)
          : v(w - (i >= 3 ? 2.25 : 5.75), z + row * (4 + roll(4)) + 0.25);
      let pos: Vec3 | undefined,
        best = Infinity;
      for (const p of pads) {
        if (party ? p.x > 6 : p.x < wake + 2) continue;
        const score = (p.x - target.x) ** 2 + (p.z - target.z) ** 2;
        if (score >= best || def.spawns.some((q) => flatDistance(p, q.pos) < (party ? 1.5 : 3.25))) continue;
        pos = p;
        best = score;
      }
      if (!pos) throw new Error('spire.noPad');
      def.spawns.push({
        id: `${party ? 'spire' : 'guard'}_${i}`,
        entityTemplate,
        pos,
        facing: ((party ? 1 : -1) * Math.PI) / 2,
        faction: party ? 'party' : 'hostile',
      });
    }
  }
  deploy(roster.party, true);
  deploy(roster.guards, false);
  return def;
}

const MAX_ATTEMPTS = 8;

/** Fixed, generous geometry for each biome, independent of the failed random stream. */
export function spireReserve(seed: string, floor: number, content: ContentBundle, roster: SpireRoster = preview) {
  const def = layout(seed, floor, MAX_ATTEMPTS, roster);
  if (!validateSpireMap(def, content)) throw new Error('spire.invalidReserve');
  return def;
}

export function generateSpireMap(
  seed: string,
  floor: number,
  content: ContentBundle,
  roster: SpireRoster = preview,
): MapDef {
  spireBiome(floor);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const def = layout(seed, floor, attempt, roster);
      if (validateSpireMap(def, content)) return def;
    } catch (error) {
      if (!(error instanceof Error && error.message === 'spire.noPad')) throw error;
    }
  }
  return spireReserve(seed, floor, content, roster);
}
